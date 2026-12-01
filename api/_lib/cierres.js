// Cierres: la operación que hasta ahora se cerraba por teléfono.
//
// Un cierre es un compromiso de precio, así que aquí no se cree nada de lo que
// llegue del navegador: el cliente dice qué ley y cuántos gramos, y el precio
// lo pone el servidor con las fórmulas publicadas y la cotización del momento.
//
// En esta fase toda solicitud la confirma una persona de TQM. Mientras espera,
// el precio queda reservado. La reserva no caduca: es política de la casa que
// el precio de la solicitud valga hasta que TQM decida.
//
// Dos personas pueden tocar el mismo cierre a la vez, y dos tiendas pueden
// pedir en el mismo segundo. Por eso cada cambio de un cierre se hace por
// turnos (uno por cierre) y cada cambio de las listas, también (uno para todas):
// sin turno, la segunda escritura pisaba la primera.

import { redis, hasStorage, getFormulas } from './store.js'
import { gradePrice, refreshSecondsOf, enCierre } from './defaults.js'
import { resolveMarket } from './market.js'
import { enCanarias } from './horario.js'
import { conTurno, Ocupado } from './turnos.js'

// Lo que pide la tienda al enviar el lote. Las dos fijan el precio por gramo
// en ese momento; «adelanto» dice además que quiere cobrar antes de que el
// metal llegue o se ensaye. Las condiciones se hablan por teléfono.
export const MODALIDADES = {
  cierre: 'Cerrar metal',
  adelanto: 'Pedir adelanto',
}

/** La modalidad que manda el portal, o null si no es ninguna de las dos. */
export function leerModalidad(valor) {
  const m = String(valor ?? '').trim().toLowerCase()
  return Object.hasOwn(MODALIDADES, m) ? m : null
}

const K = {
  cierre: (ref) => `tqm:cierre:${ref}`,
  // Contador de la referencia: uno por año y sin caducidad.
  serie: (anio) => `tqm:cierres:serie:${anio}`,
  // Turnos: uno por cierre para decidir, y uno para tocar las listas.
  turno: (ref) => `tqm:cierres:turno:${ref}`,
  turnoListas: 'tqm:cierres:turno:listas',
  // Las listas que se pintan. Ninguna se recorta: las pendientes, el
  // histórico de cada mes y lo de cada tienda.
  pendientes: 'tqm:cierres:pendientes',
  mes: (mes) => `tqm:cierres:mes:${mes}`,
  meses: 'tqm:cierres:meses',
  cliente: (id) => `tqm:cierres:cliente:${id}`,
}

// La «w» del final dice que el cierre viene de la web (el portal).
const ORIGEN_WEB = 'w'

// Solo existen los cierres de este sistema: CIE, año, número y la «w». Los de
// las pruebas de antes (TQM-1709-0001, en la lista antigua tqm:cierres:indice)
// se quedan fuera a propósito: no se pasan a las listas, no se listan y no se
// pueden abrir ni decidir aunque se sepa su referencia. Siguen en el almacén,
// sin que nada los lea.
const REF_DE_LA_WEB = /^CIE\d{2}-\d+w$/
export const esReferenciaDeLaWeb = (ref) => REF_DE_LA_WEB.test(String(ref ?? ''))

const MAX_LINEAS = 24
const MAX_GRAMOS = 100000

// Tope del precio por gramo que puede poner una persona a mano. No es una
// política de márgenes: es la red que separa «se ha pactado otro precio» de «se
// ha colado un cero».
const MAX_PRECIO = { gold: 1000, silver: 100 }

const DECIMALES = { gold: 2, silver: 3 }

const redondear = (n, d) => Math.round(n * 10 ** d) / 10 ** d

// ─── Fechas de Canarias ──────────────────────────────────────────────────────

/** El mes de Canarias de un instante, como 'AAAA-MM'. */
export function mesDe(instante = new Date()) {
  const p = enCanarias(new Date(instante))
  return `${p.y}-${String(p.m).padStart(2, '0')}`
}

export const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/

// ─── Turnos ──────────────────────────────────────────────────────────────────
// Los turnos viven en turnos.js, compartidos con las fichas de clientes.

export { Ocupado }

/**
 * Lee el cierre con su turno puesto y se lo pasa a `fn`, que decide y guarda.
 * Lo que se lee dentro es lo último que hay: si otra persona acaba de
 * confirmarlo, aquí ya se ve confirmado.
 */
export async function conCierre(ref, fn) {
  return conTurno(K.turno(ref), async () => fn(await getCierre(ref)), {
    mensaje: 'Otra persona está con este cierre ahora mismo. Espera unos segundos y vuelve a intentarlo.',
  })
}

// ─── Referencia ──────────────────────────────────────────────────────────────

/**
 * Referencia corta, con el año, un número que corre todo el año y una «w» al
 * final que dice que el cierre viene de la web: CIE26-1w, CIE26-2w… En 2027
 * empieza CIE27-1w. El año es el de Canarias.
 *
 * El contador no caduca, y además el cierre se guarda solo si esa referencia
 * está libre: aunque el contador se perdiera, nunca se pisa uno anterior. Los
 * cierres de antes (TQM-1709-0001) se quedan fuera: ver esReferenciaDeLaWeb.
 */
async function guardarNuevo(cierre) {
  const anio = enCanarias(new Date()).y
  const prefijo = `CIE${String(anio).slice(-2)}-`
  let recuperado = false
  for (let intento = 0; intento < 8; intento++) {
    const numero = await redis().incr(K.serie(anio))
    const ref = `${prefijo}${numero}${ORIGEN_WEB}`
    const nuevo = { ...cierre, ref }
    if ((await redis().set(K.cierre(ref), nuevo, { nx: true })) === 'OK') return nuevo
    // Ocupada: el contador se ha quedado atrás (se perdió o se borró). Una vez,
    // se pone al día con el número más alto que ya se ha usado este año.
    if (!recuperado) {
      recuperado = true
      await redis().set(K.serie(anio), await mayorNumeroDelAnio(anio, prefijo))
    }
  }
  throw new Error('No se ha podido dar una referencia libre al cierre')
}

/** El número más alto de las referencias de ese año, mirando sus meses. */
async function mayorNumeroDelAnio(anio, prefijo) {
  const meses = (await leerMeses()).filter(m => m.startsWith(`${anio}-`))
  let mayor = 0
  for (const mes of meses) {
    for (const c of await leerLista(K.mes(mes))) {
      if (typeof c.ref === 'string' && c.ref.startsWith(prefijo)) {
        // El número está entre el guion y la letra del origen.
        const n = Number(c.ref.slice(prefijo.length).replace(/[a-z]+$/i, ''))
        if (Number.isInteger(n) && n > mayor) mayor = n
      }
    }
  }
  return mayor
}

function leerLineas(input, { conPrecio }) {
  const errores = []
  if (!Array.isArray(input) || input.length === 0) {
    return { ok: false, errores: ['El lote está vacío'] }
  }
  if (input.length > MAX_LINEAS) {
    return { ok: false, errores: [`Un cierre no puede tener más de ${MAX_LINEAS} líneas`] }
  }

  const out = []
  input.forEach((linea, i) => {
    const pos = `Línea ${i + 1}`
    if (!linea || typeof linea !== 'object' || Array.isArray(linea)) {
      errores.push(`${pos}: formato no válido`)
      return
    }
    const metal = String(linea.metal ?? '')
    if (metal !== 'gold' && metal !== 'silver') {
      errores.push(`${pos}: metal no válido`)
      return
    }
    const key = String(linea.key ?? '').trim().toLowerCase()
    if (!/^[a-z][a-z0-9_]{1,23}$/.test(key)) {
      errores.push(`${pos}: identificador de ley no válido`)
      return
    }
    const gramos = Number(String(linea.gramos ?? '').toString().replace(',', '.'))
    if (!Number.isFinite(gramos) || gramos <= 0) {
      errores.push(`${pos}: los gramos deben ser un número mayor que cero`)
      return
    }
    if (gramos > MAX_GRAMOS) {
      errores.push(`${pos}: ${gramos} gramos parece un error`)
      return
    }

    const salida = { metal, key, gramos: redondear(gramos, 3) }

    // El precio solo se lee cuando lo manda TQM. Vacío significa «el de la
    // tarifa», que es lo que hay que poder decir para deshacer un ajuste.
    if (conPrecio && linea.precioGramo != null && String(linea.precioGramo).trim() !== '') {
      const precio = Number(String(linea.precioGramo).replace(',', '.'))
      if (!Number.isFinite(precio) || precio <= 0) {
        errores.push(`${pos}: el precio por gramo debe ser un número mayor que cero`)
        return
      }
      if (precio > MAX_PRECIO[metal]) {
        errores.push(`${pos}: ${precio} € por gramo parece un error`)
        return
      }
      salida.precioGramo = redondear(precio, DECIMALES[metal])
    }

    out.push(salida)
  })

  if (errores.length) return { ok: false, errores }
  return { ok: true, value: out }
}

/**
 * Lo que llega del cliente: qué ley y cuántos gramos. Nada más.
 * El precio no se acepta ni se mira: se calcula aquí.
 */
export function validarLineas(input) {
  return leerLineas(input, { conPrecio: false })
}

/**
 * Lo que manda TQM al ajustar: lo mismo, y además el precio por gramo. Aquí sí
 * se acepta un precio de fuera porque lo pone una persona identificada, queda
 * firmado con su nombre y el cliente ve el número final antes de cobrar.
 */
export function validarAjuste(input) {
  return leerLineas(input, { conPrecio: true })
}

/**
 * Pone precio a las líneas con las fórmulas publicadas y la cotización de este
 * momento. Devuelve también el fixing usado, que es lo que queda congelado.
 *
 * `soloCierre` es para lo que pide una tienda: solo vale una ley que se pueda
 * cerrar desde el portal. Al revalorizar una solicitud ya hecha no se mira,
 * para que quitar una ley del portal no deje colgadas las que ya la llevaban.
 */
export async function valorar(lineas, { soloCierre = false } = {}) {
  const formulas = await getFormulas()
  const market = await resolveMarket(refreshSecondsOf(formulas))
  const divisor = Number(formulas.divisor) || 31.1

  const valoradas = []
  for (const linea of lineas) {
    const ley = (formulas[linea.metal] || []).find(g => g.key === linea.key)
    if (!ley || (soloCierre && !enCierre(ley))) {
      return { ok: false, error: 'Alguna ley del lote ya no está en la tabla. Vuelve a montarlo.' }
    }
    const decimales = DECIMALES[linea.metal]
    const precioGramo = redondear(gradePrice(market.fixing[linea.metal], ley, divisor), decimales)
    valoradas.push({
      metal: linea.metal,
      key: ley.key,
      label: ley.label,
      fineness: ley.fineness,
      gramos: linea.gramos,
      precioGramo,
      importe: redondear(linea.gramos * precioGramo, 2),
    })
  }

  return {
    ok: true,
    lineas: valoradas,
    total: redondear(valoradas.reduce((s, l) => s + l.importe, 0), 2),
    gramos: redondear(valoradas.reduce((s, l) => s + l.gramos, 0), 3),
    fixing: market.fixing,
    stale: market.stale,
    formulasVersion: formulas.version ?? null,
    // Las fórmulas publicadas no se han podido leer y se ha valorado con las
    // de respaldo. Se permite pedir igual, pero queda marcado para TQM.
    formulasRespaldo: formulas.source === 'fallback',
  }
}

// ─── Lectura ─────────────────────────────────────────────────────────────────

export async function getCierre(ref) {
  if (!esReferenciaDeLaWeb(ref) || !hasStorage()) return null
  try {
    const doc = await redis().get(K.cierre(ref))
    return doc && typeof doc === 'object' ? doc : null
  } catch (err) {
    console.error('[cierres] getCierre →', err.message)
    return null
  }
}

// ─── Listas ──────────────────────────────────────────────────────────────────
//
// Cada cierre vive en su clave. Las listas son resúmenes para pintar, y hay
// tres: las pendientes (las ve TQM siempre, sean del mes que sean), el
// histórico de cada mes y lo de cada tienda (su portal y el tope de pendientes).
// Ninguna se recorta: antes había una sola con los 300 últimos de todas las
// tiendas, y lo que salía de ahí dejaba de verse aunque siguiera pendiente.

function resumen(cierre) {
  return {
    ref: cierre.ref,
    clienteId: cierre.clienteId,
    razonSocial: cierre.cliente?.razonSocial ?? cierre.razonSocial ?? '',
    total: cierre.total,
    gramos: cierre.gramos,
    numLineas: Array.isArray(cierre.lineas) ? cierre.lineas.length : (cierre.numLineas ?? 0),
    // Las solicitudes anteriores a la modalidad eran todas cierres.
    modalidad: cierre.modalidad || 'cierre',
    estado: cierre.estado,
    creadoEn: cierre.creadoEn,
    ...(cierre.formulasRespaldo ? { formulasRespaldo: true } : {}),
    // Las anuladas de antes las anuló la tienda; la bandeja lo dice así.
    ...(cierre.estado === 'anulado' && cierre.decididoPor === 'cliente' ? { decididoPor: 'cliente' } : {}),
  }
}

const recientesPrimero = (a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime()
const sinEste = (lista, ref) => lista.filter(x => x?.ref !== ref)

async function leerLista(clave) {
  const lista = await redis().get(clave)
  return Array.isArray(lista) ? lista.filter(x => x && typeof x === 'object') : []
}

async function leerMeses() {
  const lista = await redis().get(K.meses)
  return Array.isArray(lista) ? lista.filter(m => typeof m === 'string' && MES_RE.test(m)) : []
}

/** Pone (o quita) el resumen del cierre en las tres listas. Con el turno puesto. */
async function apuntar(cierres) {
  const pendientes = await leerLista(K.pendientes)
  const meses = new Set(await leerMeses())
  const porMes = new Map()
  const porCliente = new Map()
  let nuevasPendientes = pendientes

  for (const cierre of cierres) {
    const r = resumen(cierre)
    nuevasPendientes = sinEste(nuevasPendientes, r.ref)
    if (r.estado === 'pendiente') nuevasPendientes.push(r)

    const mes = mesDe(r.creadoEn)
    if (!porMes.has(mes)) porMes.set(mes, await leerLista(K.mes(mes)))
    porMes.set(mes, [r, ...sinEste(porMes.get(mes), r.ref)])
    meses.add(mes)

    if (r.clienteId) {
      if (!porCliente.has(r.clienteId)) porCliente.set(r.clienteId, await leerLista(K.cliente(r.clienteId)))
      porCliente.set(r.clienteId, [r, ...sinEste(porCliente.get(r.clienteId), r.ref)])
    }
  }

  await Promise.all([
    redis().set(K.pendientes, nuevasPendientes.sort(recientesPrimero)),
    redis().set(K.meses, [...meses].sort().reverse()),
    ...[...porMes].map(([mes, lista]) => redis().set(K.mes(mes), lista.sort(recientesPrimero))),
    ...[...porCliente].map(([id, lista]) => redis().set(K.cliente(id), lista.sort(recientesPrimero))),
  ])
}

async function reindexar(cierre) {
  await conTurno(K.turnoListas, () => apuntar([cierre]), { espera: 5000 })
}

async function leerSeguro(nombre, fn) {
  if (!hasStorage()) return []
  try {
    return await fn()
  } catch (err) {
    console.error(`[cierres] ${nombre} →`, err.message)
    return []
  }
}

/** Todas las pendientes de todas las tiendas, sin tope. */
export const listarPendientes = () => leerSeguro('listarPendientes', () => leerLista(K.pendientes))

/** Lo pedido en un mes ('AAAA-MM', hora de Canarias), en cualquier estado. */
export const listarMes = (mes) => leerSeguro('listarMes', () => leerLista(K.mes(mes)))

/** Los meses que tienen algún cierre, del más reciente al más antiguo. */
export const listarMeses = () => leerSeguro('listarMeses', leerMeses)

/** Todo lo de una tienda. */
export const listarDeCliente = (id) => leerSeguro('listarDeCliente', () => leerLista(K.cliente(id)))

// ─── Escritura ───────────────────────────────────────────────────────────────

export async function crearCierre({ cliente, valoracion, modalidad = 'cierre', ip }) {
  const ahora = new Date()
  const borrador = {
    clienteId: cliente.id,
    cliente: {
      razonSocial: cliente.empresa.razonSocial,
      cif: cliente.empresa.cif,
      telefono: cliente.contacto.telefono,
      telefonoTienda: cliente.contacto.telefonoTienda || null,
      persona: cliente.contacto.persona,
    },
    modalidad,
    lineas: valoracion.lineas,
    total: valoracion.total,
    gramos: valoracion.gramos,
    fixing: valoracion.fixing,
    formulasVersion: valoracion.formulasVersion,
    ...(valoracion.formulasRespaldo ? { formulasRespaldo: true } : {}),
    estado: 'pendiente',
    creadoEn: ahora.toISOString(),
    decididoEn: null,
    decididoPor: null,
    nota: null,
    ip,
  }
  const cierre = await guardarNuevo(borrador)
  await reindexar(cierre)
  return cierre
}

/** Guarda un cierre que ya existe. Quien lo llame ha de tener su turno. */
export async function guardarCierre(cierre) {
  await redis().set(K.cierre(cierre.ref), cierre)
  await reindexar(cierre)
  return cierre
}

/**
 * Ajuste de TQM sobre una solicitud pendiente: los gramos de verdad —los de la
 * báscula, no los que se dijeron— y, si se ha pactado otra cosa, el precio que
 * se va a pagar.
 *
 * Se valora contra el fixing congelado del propio cierre, no contra el mercado
 * de este momento: la reserva es la que es, y corregir un peso no la reabre.
 * Lo que pidió el cliente se guarda aparte para que se pueda comparar, y cada
 * ajuste queda firmado con quién lo hizo.
 */
export async function ajustarCierre(cierre, lineas, { por, motivo }) {
  const formulas = await getFormulas()
  const divisor = Number(formulas.divisor) || 31.1

  const salida = []
  for (const linea of lineas) {
    const ley = (formulas[linea.metal] || []).find(g => g.key === linea.key)
    if (!ley) {
      return { ok: false, error: 'Alguna ley del lote ya no está en la tabla. Revísala antes de ajustar.' }
    }
    const decimales = DECIMALES[linea.metal]
    const tarifa = redondear(gradePrice(cierre.fixing?.[linea.metal], ley, divisor), decimales)
    if (!Number.isFinite(tarifa)) {
      return { ok: false, error: 'Este cierre no tiene cotización congelada: no se puede ajustar.' }
    }

    // Un precio igual al de la tarifa no se marca como puesto a mano: así,
    // borrarlo o volver a escribir el de siempre deshace el ajuste del todo.
    const pedido = linea.precioGramo
    const manual = pedido != null && Math.abs(pedido - tarifa) >= 10 ** -decimales
    const precioGramo = manual ? pedido : tarifa

    salida.push({
      metal: linea.metal,
      key: ley.key,
      label: ley.label,
      fineness: ley.fineness,
      gramos: linea.gramos,
      precioGramo,
      importe: redondear(linea.gramos * precioGramo, 2),
      // El precio que tocaría por tarifa se guarda siempre: es contra lo que se
      // compara un precio puesto a mano.
      precioTarifa: tarifa,
      precioManual: manual || undefined,
    })
  }

  const ahora = new Date().toISOString()
  const siguiente = await guardarCierre({
    ...cierre,
    // Lo que pidió el cliente se congela la primera vez que se toca; los
    // ajustes siguientes ya no lo pisan.
    pedido: cierre.pedido || { lineas: cierre.lineas, total: cierre.total, gramos: cierre.gramos },
    lineas: salida,
    total: redondear(salida.reduce((s, l) => s + l.importe, 0), 2),
    gramos: redondear(salida.reduce((s, l) => s + l.gramos, 0), 3),
    ajustadoEn: ahora,
    ajustadoPor: por,
    ajustes: [...(cierre.ajustes || []), { at: ahora, por, motivo: motivo || null }],
    // Ajustado mientras no se podían leer las fórmulas publicadas.
    ...(formulas.source === 'fallback' ? { formulasRespaldo: true } : {}),
  })
  return { ok: true, cierre: siguiente }
}
