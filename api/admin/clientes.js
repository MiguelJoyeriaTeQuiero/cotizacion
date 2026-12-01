import { Readable } from 'node:stream'
import { json, methodNotAllowed, readJson, isSameOrigin } from '../_lib/http.js'
import { requireSession } from '../_lib/auth.js'
import {
  getCliente, listarClientes, decidirCliente, actualizarCliente, crearCodigoClave, ESTADOS, limitesVigentes,
  ErrorCliente,
} from '../_lib/clientes.js'
import { leerDocumento } from '../_lib/documentos.js'
import { listarMensajes, getMensaje, actualizarMensaje, ErrorMensaje, CONSERVAR_DIAS } from '../_lib/mensajes.js'

// Clientes, desde el lado de TQM: la cola de altas por revisar, el expediente
// completo, sus documentos y la decisión.
//
// Todo esto exige sesión del panel. Un cliente del portal no llega aquí ni por
// equivocación: son cookies y almacenes distintos.
//
// También van aquí los mensajes del formulario de contacto de la web
// (?vista=mensajes, ?mensaje=ID y PUT con accion=mensaje): son contactos de
// posibles clientes, los ven los mismos papeles, y el proyecto está en el tope
// de funciones del plan de Vercel.

const ACCIONES = {
  aprobar: 'aprobado',
  documentacion: 'documentacion',
  rechazar: 'rechazado',
}

// El nombre viaja en una cabecera: fuera comillas, saltos y todo lo que no sea
// ASCII imprimible.
function nombreSeguro(nombre) {
  const limpio = String(nombre || '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_')
    .slice(0, 80)
  return limpio || 'documento'
}

function sinSecretos(cliente) {
  // Ni la contraseña ni la huella del último código de recuperación salen.
  const { password: _p, ultimoCodigo: _u, ...resto } = cliente
  return resto
}

function limitesValidos(input) {
  if (!input || typeof input !== 'object') return null
  // La reserva de precio ya no se limita en minutos: si llega, se ignora.
  const porCierre = Number(input.porCierre)
  const out = {}
  if (Number.isFinite(porCierre) && porCierre >= 0 && porCierre <= 1000000) {
    out.porCierre = Math.round(porCierre)
  }
  return Object.keys(out).length ? out : null
}

// Un cambio de ficha que ya no vale con la ficha al día (ErrorCliente), o una
// ficha que otra petición está guardando en ese instante (turno ocupado), se
// devuelven tal cual en vez de como un error 500.
export default async function handler(req, res) {
  try {
    return await manejar(req, res)
  } catch (err) {
    if (err instanceof ErrorCliente || err instanceof ErrorMensaje) return json(res, err.status, { error: err.message })
    if (err?.code === 'OCUPADO') return json(res, 409, { error: err.message, codigo: 'ocupado' })
    throw err
  }
}

async function manejar(req, res) {
  const session = await requireSession(req, res)
  if (!session) return

  // ─── Consulta ──────────────────────────────────────────────────────────────
  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://localhost')
    const id = url.searchParams.get('id')
    const docId = url.searchParams.get('doc')

    // ── Mensajes del formulario de contacto ──────────────────────────────────
    const vista = url.searchParams.get('vista')
    if (vista === 'mensajes') {
      const mensajes = await listarMensajes()
      return json(res, 200, {
        mensajes,
        pendientes: mensajes.filter(m => !m.atendido).length,
        conservarDias: CONSERVAR_DIAS,
      })
    }
    if (vista) return json(res, 400, { error: 'Vista no reconocida' })

    const mensajeId = url.searchParams.get('mensaje')
    if (mensajeId) {
      const mensaje = await getMensaje(mensajeId)
      if (!mensaje) return json(res, 404, { error: 'Ese mensaje ya no está: puede que haya caducado' })
      // La IP con la que se aceptó la privacidad es prueba del consentimiento,
      // no algo que haga falta ver para contestar.
      const { privacidad, ...resto } = mensaje
      return json(res, 200, { mensaje: { ...resto, privacidad: privacidad ? { version: privacidad.version, aceptadoEn: privacidad.aceptadoEn } : null } })
    }

    if (id && docId) {
      const cliente = await getCliente(id)
      const doc = (cliente?.documentos || []).find(d => d.id === docId)
      if (!doc) return json(res, 404, { error: 'Documento no encontrado' })

      const contenido = await leerDocumento(doc, cliente.id)
      if (!contenido) return json(res, 404, { error: 'El archivo ya no está disponible' })

      res.statusCode = 200
      res.setHeader('Content-Type', contenido.tipo || 'application/octet-stream')
      res.setHeader('Content-Disposition', `inline; filename="${nombreSeguro(doc.nombre)}"`)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
      res.setHeader('Cache-Control', 'no-store')

      if (contenido.buffer) return res.end(contenido.buffer)
      return Readable.fromWeb(contenido.stream).pipe(res)
    }

    if (id) {
      const cliente = await getCliente(id)
      if (!cliente) return json(res, 404, { error: 'Cliente no encontrado' })
      return json(res, 200, { cliente: sinSecretos(cliente) })
    }

    const estado = url.searchParams.get('estado')
    const lista = await listarClientes()
    const filtrada = ESTADOS.includes(estado) ? lista.filter(c => c.estado === estado) : lista
    return json(res, 200, {
      clientes: filtrada,
      pendientes: lista.filter(c => c.estado === 'pendiente').length,
    })
  }

  // ─── Decisión ──────────────────────────────────────────────────────────────
  if (req.method !== 'PUT') return methodNotAllowed(res, ['GET', 'PUT'])
  if (!isSameOrigin(req)) return json(res, 403, { error: 'Origen no permitido' })

  let body
  try {
    body = await readJson(req)
  } catch {
    return json(res, 400, { error: 'Petición no válida' })
  }

  // ─── Marcar un mensaje de la web como atendido (o devolverlo a pendiente) ──
  if (body.accion === 'mensaje') {
    if (typeof body.atendido !== 'boolean') return json(res, 422, { error: 'Falta decir si está atendido' })
    const siguiente = await actualizarMensaje(String(body.id || ''), (m) => ({
      ...m,
      atendido: body.atendido,
      atendidoEn: body.atendido ? new Date().toISOString() : null,
      atendidoPor: body.atendido ? session.username : null,
    }))
    const { privacidad, ...resto } = siguiente
    return json(res, 200, { mensaje: { ...resto, privacidad: privacidad ? { version: privacidad.version, aceptadoEn: privacidad.aceptadoEn } : null } })
  }

  const cliente = await getCliente(String(body.id || ''))
  if (!cliente) return json(res, 404, { error: 'Cliente no encontrado' })

  const accion = String(body.accion || '')
  const nota = String(body.nota || '').trim().slice(0, 400)
  const limites = limitesValidos(body.limites)

  // ─── Código para volver a entrar ───────────────────────────────────────────
  //
  // La vía de siempre: la tienda llama, se comprueba con quién se habla y se le
  // dicta un código. Es el mismo mecanismo que el del enlace por correo —de un
  // solo uso y con caducidad—, así que no hay una puerta de atrás distinta.
  //
  // El código se enseña una vez y no se guarda en claro en ningún sitio: si se
  // pierde, se genera otro.
  if (accion === 'clave') {
    const { token, minutos } = await crearCodigoClave(cliente, { por: session.username })
    return json(res, 200, { codigo: token, minutos })
  }

  // Cambiar solo los límites de la ficha, sin tocar el estado.
  if (accion === 'limites') {
    if (!limites) return json(res, 422, { error: 'Los límites no son válidos' })
    const siguiente = await actualizarCliente(cliente.id, (actual) => ({
      ...actual, limites: { ...limitesVigentes(actual.limites), ...limites },
    }))
    return json(res, 200, { cliente: sinSecretos(siguiente) })
  }

  const estado = ACCIONES[accion]
  if (!estado) return json(res, 400, { error: 'Acción no reconocida' })

  // Pedir documentación o rechazar sin decir por qué deja al cliente mirando
  // una pantalla que no le explica nada.
  if ((estado === 'documentacion' || estado === 'rechazado') && !nota) {
    return json(res, 422, { error: 'Hace falta explicar el motivo: el cliente lo va a leer tal cual' })
  }

  const siguiente = await decidirCliente(cliente, {
    estado,
    nota: estado === 'aprobado' ? '' : nota,
    por: session.username,
    limites,
  })
  return json(res, 200, { cliente: sinSecretos(siguiente) })
}
