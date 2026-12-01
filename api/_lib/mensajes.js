// Mensajes del formulario de contacto de la web.
//
// Cada mensaje se manda por correo al buzón que toca y, además, se guarda aquí
// para que TQM lo vea en el panel («Mensajes de la web»): si el correo falla o
// se pierde en la bandeja, el mensaje sigue ahí. Lo ven los dos papeles del
// personal.
//
// Son datos personales (nombre, teléfono, correo), así que no se guardan para
// siempre: cada mensaje caduca solo a los 6 meses de llegar. La caducidad la
// pone Redis en la propia clave, y la lista del panel descarta lo caducado cada
// vez que se escribe y cada vez que se lee.

import { redis, hasStorage } from './store.js'
import { randomToken } from './crypto.js'
import { conTurno } from './turnos.js'
import { EMAILS } from '../../src/contactInfo.js'

export const CONSERVAR_DIAS = 183
const CONSERVAR_S = CONSERVAR_DIAS * 24 * 3600

const K = {
  mensaje: (id) => `tqm:mensaje:${id}`,
  lista: 'tqm:mensajes:lista',
  turnoLista: 'tqm:mensajes:turno:lista',
  turno: (id) => `tqm:mensajes:turno:${id}`,
}

const OCUPADO = 'Este mensaje se está guardando ahora mismo. Espera unos segundos y vuelve a intentarlo.'

/** Un error con código HTTP y texto para la pantalla. */
export class ErrorMensaje extends Error {
  constructor(status, mensaje) {
    super(mensaje)
    this.status = status
  }
}

// ─── Validación ──────────────────────────────────────────────────────────────

const CORREO_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Fuera caracteres de control (salvo saltos de línea en el mensaje).
const limpio = (v, max, { lineas = false } = {}) =>
  String(v ?? '').replace(lineas ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max)

/**
 * Lo que manda el formulario. Solo se aceptan los buzones de la web como
 * destino: si no, el formulario serviría para mandar correo a quien fuera.
 */
export function validarContacto(input) {
  const errores = []
  const body = input && typeof input === 'object' ? input : {}

  const nombre = limpio(body.nombre, 80)
  if (nombre.length < 2) errores.push('Pon tu nombre')
  const empresa = limpio(body.empresa, 120)

  const telefono = limpio(body.telefono, 30)
  if (!/^\+?\d{6,15}$/.test(telefono.replace(/[\s().-]/g, ''))) errores.push('El teléfono no parece válido')

  const email = limpio(body.email, 120).toLowerCase()
  if (!CORREO_RE.test(email)) errores.push('El correo no parece válido')

  const mensaje = limpio(body.mensaje, 2000, { lineas: true })

  const destino = limpio(body.destino, 120).toLowerCase()
  if (!EMAILS.includes(destino)) errores.push('Destino no válido')

  if (body.privacidad !== true) errores.push('Tienes que aceptar la política de privacidad')

  if (errores.length) return { ok: false, errores }
  return { ok: true, value: { nombre, empresa, telefono, email, mensaje, destino } }
}

// ─── Lista del panel ─────────────────────────────────────────────────────────

const vigente = (m) => Date.now() - new Date(m?.creadoEn).getTime() < CONSERVAR_S * 1000

function resumen(m) {
  return {
    id: m.id,
    creadoEn: m.creadoEn,
    nombre: m.nombre,
    empresa: m.empresa,
    telefono: m.telefono,
    email: m.email,
    destino: m.destino,
    extracto: String(m.mensaje || '').slice(0, 160),
    correo: m.correo ? { enviado: Boolean(m.correo.enviado) } : null,
    atendido: Boolean(m.atendido),
  }
}

async function leerLista() {
  const lista = await redis().get(K.lista)
  return Array.isArray(lista) ? lista.filter(x => x && typeof x === 'object' && vigente(x)) : []
}

async function apuntar(mensaje) {
  await conTurno(K.turnoLista, async () => {
    const lista = (await leerLista()).filter(x => x.id !== mensaje.id)
    lista.push(resumen(mensaje))
    lista.sort((a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime())
    await redis().set(K.lista, lista)
  }, { espera: 5000, mensaje: OCUPADO })
}

/** Los mensajes de los últimos 6 meses, del más reciente al más antiguo. */
export async function listarMensajes() {
  if (!hasStorage()) return []
  try {
    return await leerLista()
  } catch (err) {
    console.error('[mensajes] listarMensajes →', err.message)
    return []
  }
}

export async function getMensaje(id) {
  if (!id || !hasStorage()) return null
  try {
    const m = await redis().get(K.mensaje(String(id)))
    return m && typeof m === 'object' ? m : null
  } catch (err) {
    console.error('[mensajes] getMensaje →', err.message)
    return null
  }
}

// ─── Escritura ───────────────────────────────────────────────────────────────

/** Lo que le queda a un mensaje antes de borrarse, en segundos. */
const segundosRestantes = (m) => Math.max(60, Math.floor(CONSERVAR_S - (Date.now() - new Date(m.creadoEn).getTime()) / 1000))

/** Guarda un mensaje recién llegado. Caduca solo a los 6 meses. */
export async function guardarMensaje(datos) {
  const mensaje = {
    id: `msg_${randomToken(9).replace(/[^a-z0-9]/gi, '').slice(0, 12)}`,
    ...datos,
    creadoEn: new Date().toISOString(),
    correo: null,
    atendido: false,
    atendidoEn: null,
    atendidoPor: null,
  }
  await redis().set(K.mensaje(mensaje.id), mensaje, { ex: CONSERVAR_S })
  await apuntar(mensaje)
  return mensaje
}

/**
 * Cambia un mensaje con su turno y sobre lo último guardado, sin alargarle la
 * vida: conserva la fecha en que caduca.
 */
export async function actualizarMensaje(id, cambio) {
  return conTurno(K.turno(id), async () => {
    const actual = await getMensaje(id)
    if (!actual) throw new ErrorMensaje(404, 'Ese mensaje ya no está: puede que haya caducado')
    const siguiente = cambio(actual)
    await redis().set(K.mensaje(id), siguiente, { ex: segundosRestantes(siguiente) })
    await apuntar(siguiente)
    return siguiente
  }, { mensaje: OCUPADO })
}
