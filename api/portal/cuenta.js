import { json, methodNotAllowed, readJson, isSameOrigin, clientIp, parseCookies, serializeCookie, origenPublico } from '../_lib/http.js'
import { hashPassword, checkPassword, burnPasswordTime, sha256 } from '../_lib/crypto.js'
import { readRate, bumpRate, clearRate, hasStorage, esDesarrolloLocal } from '../_lib/store.js'
import { validarAlta, CONDICIONES_VERSION, PRIVACIDAD_VERSION, PASSWORD_MIN } from '../_lib/validate-cliente.js'
import {
  crearCliente, getClientePorEmail, cifOcupado, decidirCliente,
  abrirSesionCliente, leerSesionCliente, cerrarSesionCliente, vistaCliente,
  crearCodigoClave, consumirCodigoClave, cambiarClave,
  actualizarCliente, ErrorCliente,
} from '../_lib/clientes.js'
import { enviarCorreo } from '../_lib/correo.js'
import { validarContacto, guardarMensaje, actualizarMensaje } from '../_lib/mensajes.js'
import { PHONES, EMAIL_GENERAL } from '../../src/contactInfo.js'
import { modoAlmacen } from '../_lib/documentos.js'

// Cuenta del portal de clientes: alta, entrada, salida y estado.
//
// Las tres acciones viven en la misma función a propósito: son el mismo
// recurso, comparten validación y limitación de intentos, y así el proyecto no
// se llena de funciones de doce líneas.
//
// Nada de esto tiene que ver con el panel de TQM: otra cookie, otras sesiones y
// ningún permiso sobre las fórmulas.

export const COOKIE_CLIENTE = 'tqm_cliente'

// Dos frenos para entrar: por IP (20 fallos) y por cuenta (10 fallos), los dos
// en 15 minutos. Entrar bien solo pone a cero el de la propia cuenta: si
// también borrase el de la IP, bastaría con alternar la cuenta propia para
// probar contraseñas de otras tiendas sin freno.
const LOGIN_MAX = 20
const LOGIN_CUENTA_MAX = 10
const LOGIN_VENTANA = 15 * 60
// La cuenta va por huella: en las claves de Redis no queda ningún correo.
const cubetaCuenta = (email) => `portal:login:cuenta:${sha256(String(email).trim().toLowerCase())}`
const ALTA_MAX = 5
const ALTA_VENTANA = 60 * 60
const CLAVE_MAX = 5
const CLAVE_VENTANA = 60 * 60
// Formulario de contacto de la web: 5 mensajes por hora y por IP.
const CONTACTO_MAX = 5
const CONTACTO_VENTANA = 60 * 60

const MISMO_ERROR = 'Correo o contraseña incorrectos'

function ponerCookie(res, token, maxAge) {
  res.setHeader('Set-Cookie', serializeCookie(COOKIE_CLIENTE, token, { maxAge }))
}

// Un CIF distinto por cada cuenta de prueba: el índice por CIF es único, así
// que dos cuentas con el mismo se pisarían. Sale del propio correo para que la
// misma cuenta salga siempre igual. La de siempre conserva el suyo.
function cifDePrueba(email) {
  if (email === 'demo@tequierometales.test') return 'B00000000'
  let n = 0
  for (const c of email) n = (n * 31 + c.charCodeAt(0)) % 100000000
  return `B${String(n).padStart(8, '0')}`
}

// Un cambio de ficha que ya no vale con la ficha al día (ErrorCliente), o una
// ficha que otra petición está guardando en ese instante (turno ocupado), se
// devuelven tal cual en vez de como un error 500.
export default async function handler(req, res) {
  try {
    return await manejar(req, res)
  } catch (err) {
    if (err instanceof ErrorCliente) return json(res, err.status, { error: err.message })
    if (err?.code === 'OCUPADO') return json(res, 409, { error: err.message, codigo: 'ocupado' })
    throw err
  }
}

async function manejar(req, res) {
  // Estado de la sesión: lo primero que pregunta el portal al cargar.
  if (req.method === 'GET') {
    const sesion = await leerSesionCliente(parseCookies(req)[COOKIE_CLIENTE])
    if (!sesion) {
      ponerCookie(res, '', 0)
      return json(res, 401, { error: 'Sin sesión' })
    }
    return json(res, 200, { cliente: vistaCliente(sesion.cliente), almacen: modoAlmacen() })
  }

  if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST'])
  if (!isSameOrigin(req)) return json(res, 403, { error: 'Origen no permitido' })

  let body
  try {
    body = await readJson(req)
  } catch (err) {
    const msg = err.code === 'BODY_TOO_LARGE' ? 'Los datos enviados son demasiado grandes' : 'Petición no válida'
    return json(res, 400, { error: msg })
  }

  const accion = String(body.accion || '')
  const ip = clientIp(req)

  // ─── Salir ─────────────────────────────────────────────────────────────────
  if (accion === 'salir') {
    await cerrarSesionCliente(parseCookies(req)[COOKIE_CLIENTE])
    ponerCookie(res, '', 0)
    return json(res, 200, { ok: true })
  }

  if (!hasStorage()) return json(res, 503, { error: 'El registro no está disponible ahora mismo' })

  // ─── Formulario de contacto de la web ──────────────────────────────────────
  //
  // No necesita cuenta. Va aquí, con las demás acciones sin sesión, porque el
  // proyecto está en el tope de funciones del plan de Vercel.
  //
  // El mensaje se guarda (lo ve TQM en el panel, «Mensajes de la web») y se
  // manda por correo al buzón elegido, con «responder a» el visitante. Se le
  // dice «enviado» si ha quedado guardado o ha salido el correo: con una de las
  // dos, TQM lo tiene. Solo si fallan las dos se le pide que llame.
  if (accion === 'contacto') {
    // Campo trampa: invisible para una persona, los robots lo rellenan. Se les
    // responde como si nada, sin guardar ni mandar nada.
    if (String(body.web ?? '').trim()) return json(res, 200, { ok: true })

    const bucket = `portal:contacto:${ip}`
    const previo = await readRate(bucket)
    if (previo.count >= CONTACTO_MAX) {
      return json(res, 429, {
        error: `Has enviado varios mensajes seguidos. Si es urgente, llámanos al ${PHONES[0].label}.`,
        retryAfter: previo.ttl,
      })
    }

    const validado = validarContacto(body)
    if (!validado.ok) return json(res, 422, { error: 'Revisa el formulario', details: validado.errores })
    await bumpRate(bucket, CONTACTO_VENTANA)

    const datos = validado.value
    let guardado = null
    try {
      guardado = await guardarMensaje({
        ...datos,
        privacidad: { version: PRIVACIDAD_VERSION, aceptadoEn: new Date().toISOString(), ip },
      })
    } catch (err) {
      console.error('[contacto] no se ha podido guardar →', err.message)
    }

    const correo = await enviarCorreo({
      para: datos.destino,
      responderA: datos.email,
      asunto: `Mensaje de la web · ${datos.nombre}${datos.empresa ? ` · ${datos.empresa}` : ''}`,
      texto: [
        'Mensaje desde el formulario de contacto de la web.',
        '',
        `Nombre: ${datos.nombre}`,
        datos.empresa ? `Empresa: ${datos.empresa}` : null,
        `Teléfono: ${datos.telefono}`,
        `Correo: ${datos.email}`,
        '',
        datos.mensaje ? `Mensaje:\n${datos.mensaje}` : '(Sin mensaje: solo ha dejado sus datos.)',
        '',
        `Responde a este correo para contestar a ${datos.nombre} directamente.`,
        guardado ? 'También está en el panel, en «Mensajes de la web».' : null,
      ].filter(l => l !== null).join('\n'),
    })

    if (guardado) {
      try {
        await actualizarMensaje(guardado.id, (m) => ({ ...m, correo: { ...correo, at: new Date().toISOString() } }))
      } catch (err) {
        console.warn('[contacto] no se ha podido apuntar el correo →', err.message)
      }
    }

    if (!guardado && !correo.enviado) {
      return json(res, 503, {
        error: `No hemos podido enviar tu mensaje. Llámanos al ${PHONES[0].label} o escríbenos a ${EMAIL_GENERAL}.`,
      })
    }
    return json(res, 200, { ok: true })
  }

  // ─── Entrar ────────────────────────────────────────────────────────────────
  if (accion === 'entrar') {
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')
    const porIp = `portal:login:${ip}`
    const porCuenta = cubetaCuenta(email)

    const [previoIp, previoCuenta] = await Promise.all([readRate(porIp), readRate(porCuenta)])
    if (previoIp.count >= LOGIN_MAX) {
      return json(res, 429, { error: 'Demasiados intentos. Prueba dentro de un rato.', retryAfter: previoIp.ttl })
    }
    // El bloqueo de la cuenta vale igual para correos que no existen: así no
    // sirve para averiguar quién está dado de alta.
    if (previoCuenta.count >= LOGIN_CUENTA_MAX) {
      return json(res, 429, {
        error: 'Demasiados intentos con esta cuenta. Prueba dentro de 15 minutos o usa «He olvidado la contraseña».',
        retryAfter: previoCuenta.ttl,
      })
    }

    const fallo = async () => {
      await Promise.all([bumpRate(porIp, LOGIN_VENTANA), bumpRate(porCuenta, LOGIN_VENTANA)])
      return json(res, 401, { error: MISMO_ERROR })
    }

    const cliente = await getClientePorEmail(email)

    // Cuenta inexistente y contraseña incorrecta responden lo mismo y tardan lo
    // mismo: desde fuera no se puede averiguar quién está dado de alta.
    if (!cliente) {
      burnPasswordTime(password)
      return fallo()
    }
    if (!checkPassword(password, cliente.password)) return fallo()

    await clearRate(porCuenta)
    const { token, maxAge } = await abrirSesionCliente(cliente, req)
    ponerCookie(res, token, maxAge)
    return json(res, 200, { cliente: vistaCliente(cliente), almacen: modoAlmacen() })
  }

  // ─── Contraseña olvidada ───────────────────────────────────────────────────
  //
  // Se responde siempre lo mismo, exista la cuenta o no: si no, esto sería una
  // forma cómoda de averiguar qué tiendas trabajan con TQM.
  //
  // Si hay proveedor de correo configurado, sale un enlace. Si no lo hay, la
  // solicitud queda marcada en la ficha y TQM da el código por teléfono, que es
  // como se hace hoy. En los dos casos el cliente lee lo mismo.
  if (accion === 'olvide') {
    const bucket = `portal:clave:${ip}`
    const previo = await readRate(bucket)
    if (previo.count >= CLAVE_MAX) {
      return json(res, 429, { error: 'Demasiadas peticiones. Prueba dentro de un rato.', retryAfter: previo.ttl })
    }
    await bumpRate(bucket, CLAVE_VENTANA)

    const email = String(body.email || '').trim().toLowerCase()
    const cliente = email ? await getClientePorEmail(email) : null

    if (cliente) {
      const { token, minutos } = await crearCodigoClave(cliente, { por: 'cliente' })
      // Nunca de la petición: ver origenPublico (SEC-11).
      const base = origenPublico()
      await enviarCorreo({
        para: email,
        asunto: 'Volver a entrar en el portal de Te Quiero Metales',
        texto: [
          `Hola, ${cliente.contacto.persona || cliente.empresa.razonSocial}:`,
          '',
          'Has pedido volver a entrar en el portal. Abre este enlace y elige una',
          `contraseña nueva. Caduca en ${minutos} minutos y solo sirve una vez:`,
          '',
          `${base}/portal/?clave=${token}`,
          '',
          'Si no has sido tú, no hace falta que hagas nada: mientras no se abra ese',
          'enlace, tu contraseña sigue siendo la de siempre.',
          '',
          'Te Quiero Metales',
        ].join('\n'),
      })
    }

    return json(res, 200, { ok: true })
  }

  // ─── Contraseña nueva ──────────────────────────────────────────────────────
  if (accion === 'restablecer') {
    const bucket = `portal:restablecer:${ip}`
    const previo = await readRate(bucket)
    if (previo.count >= CLAVE_MAX * 4) {
      return json(res, 429, { error: 'Demasiados intentos. Prueba dentro de un rato.', retryAfter: previo.ttl })
    }
    await bumpRate(bucket, CLAVE_VENTANA)

    const password = String(body.password || '')
    if (password.length < PASSWORD_MIN) {
      return json(res, 422, { error: `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres` })
    }
    if (password.length > 200) return json(res, 422, { error: 'La contraseña es demasiado larga' })

    // El código se gasta antes de tocar nada: si algo falla después, no queda
    // un código vivo por ahí.
    const cliente = await consumirCodigoClave(String(body.token || ''))
    if (!cliente) {
      return json(res, 400, { error: 'Ese código ya no vale. Pide otro o llámanos.' })
    }

    const siguiente = await cambiarClave(cliente, hashPassword(password))
    // Con la contraseña nueva, la cuenta vuelve a poder entrar.
    await clearRate(cubetaCuenta(siguiente.contacto?.email || ''))

    // Se entra directamente: quien acaba de demostrar que tiene el correo no
    // necesita escribir la contraseña que acaba de elegir.
    const { token, maxAge } = await abrirSesionCliente(siguiente, req)
    ponerCookie(res, token, maxAge)
    return json(res, 200, { cliente: vistaCliente(siguiente), almacen: modoAlmacen() })
  }

  // ─── Cliente de prueba (solo en local) ─────────────────────────────────────
  //
  // Deja una cuenta aprobada y lista para probar el circuito de cierres sin
  // tener que registrarse y aprobarse a mano cada vez que se reinicia el
  // servidor. Igual que el almacén en memoria: es un atajo que SOLO existe en
  // tu ordenador. En Vercel esta acción no responde.
  if (accion === 'demo') {
    if (!esDesarrolloLocal()) return json(res, 404, { error: 'Acción no reconocida' })

    // Sin nada, la cuenta de siempre. Con correo y contraseña, una a medida:
    // así se prueba con las credenciales que uno quiera sin pasar por el alta y
    // la aprobación a mano. Si la cuenta ya existe, se le pone la contraseña
    // pedida: es de prueba, y lo que hace falta es poder entrar.
    const email = String(body.email || 'demo@tequierometales.test').trim().toLowerCase()
    const password = String(body.password || 'demo1234')
    const razonSocial = String(body.razonSocial || 'Joyería de Prueba SL').trim()

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 8) {
      return json(res, 422, { error: 'Correo no válido o contraseña de menos de 8 caracteres' })
    }

    let cliente = await getClientePorEmail(email)

    if (!cliente) {
      cliente = await crearCliente({
        empresa: {
          razonSocial, cif: cifDePrueba(email), nombreComercial: 'Compro Oro Demo',
          direccion: 'Calle de Prueba 1', poblacion: 'Santa Cruz de Tenerife',
          provincia: 'Santa Cruz de Tenerife', cp: '38001', iae: '491.1',
        },
        contacto: { persona: 'Cliente de prueba', telefono: '922000000', telefonoTienda: '', email },
        titular: { nombre: 'Cliente de prueba', dni: '00000000T' },
        cobro: { iban: 'ES9121000418450200051332' },
      }, { passwordHash: hashPassword(password), ip, condicionesVersion: CONDICIONES_VERSION })
    } else if (!checkPassword(password, cliente.password)) {
      cliente = await actualizarCliente(cliente.id, (actual) => ({ ...actual, password: hashPassword(password) }))
    }

    if (cliente.estado !== 'aprobado') {
      cliente = await decidirCliente(cliente, {
        estado: 'aprobado',
        nota: '',
        por: 'demo',
        limites: { porCierre: 5000 },
      })
    }

    return json(res, 200, { email, password, cliente: vistaCliente(cliente) })
  }

  // ─── Enviar a revisión ─────────────────────────────────────────────────────
  if (accion === 'enviar') {
    const sesion = await leerSesionCliente(parseCookies(req)[COOKIE_CLIENTE])
    if (!sesion) return json(res, 401, { error: 'Sin sesión' })

    // Se comprueba sobre la ficha al día: si TQM la acaba de aprobar, no se
    // vuelve a mandar a la cola.
    const siguiente = await actualizarCliente(sesion.cliente.id, (cliente) => {
      if (cliente.estado === 'aprobado') throw new ErrorCliente(409, 'La solicitud ya está aprobada')
      if (!(cliente.documentos || []).length) {
        throw new ErrorCliente(422, 'Sube al menos un documento antes de enviar la solicitud')
      }
      return {
        ...cliente,
        // Volver a enviar tras una petición de documentación devuelve el
        // expediente a la cola con el reloj a cero.
        estado: 'pendiente',
        nota: cliente.estado === 'documentacion' ? null : cliente.nota,
        enviadoEn: new Date().toISOString(),
      }
    })
    return json(res, 200, { cliente: vistaCliente(siguiente), almacen: modoAlmacen() })
  }

  // ─── Alta ──────────────────────────────────────────────────────────────────
  if (accion === 'alta') {
    const bucket = `portal:alta:${ip}`
    const previo = await readRate(bucket)
    if (previo.count >= ALTA_MAX) {
      return json(res, 429, { error: 'Demasiadas solicitudes desde esta conexión.', retryAfter: previo.ttl })
    }

    const resultado = validarAlta(body)
    if (!resultado.ok) {
      return json(res, 422, { error: 'Revisa el formulario', details: resultado.errores })
    }

    const { value, password } = resultado
    if (await getClientePorEmail(value.contacto.email)) {
      return json(res, 409, { error: 'Ya hay una cuenta con ese correo. Entra con ella o usa otro.' })
    }
    if (await cifOcupado(value.empresa.cif)) {
      return json(res, 409, { error: 'Ya hay una solicitud con ese CIF. Si es tuya, entra con su correo.' })
    }

    await bumpRate(bucket, ALTA_VENTANA)

    const cliente = await crearCliente(value, {
      passwordHash: hashPassword(password),
      ip,
      condicionesVersion: CONDICIONES_VERSION,
      privacidadVersion: PRIVACIDAD_VERSION,
    })

    // Se entra directamente: los documentos se suben ya con la sesión abierta,
    // y el estado de la solicitud se consulta desde el primer momento.
    const { token, maxAge } = await abrirSesionCliente(cliente, req)
    ponerCookie(res, token, maxAge)
    return json(res, 201, { cliente: vistaCliente(cliente), almacen: modoAlmacen() })
  }

  return json(res, 400, { error: 'Acción no reconocida' })
}
