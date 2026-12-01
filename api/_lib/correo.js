// Envío de correo, con proveedor enchufable y sin dependencias.
//
// La web manda cuatro cosas: el enlace para volver a entrar cuando alguien
// pierde la contraseña, el resumen de una solicitud de cierre a la tienda (con
// el PDF), el aviso de esa solicitud a TQM y los mensajes del formulario de
// contacto. Con tan poco, un SDK sobra: es una llamada HTTP.
//
// Si no hay proveedor configurado, esto no revienta ni miente: dice que no se
// ha enviado, y el circuito sigue funcionando por el camino de siempre —TQM
// genera el código desde el panel y lo da por teléfono—. Es la diferencia entre
// una función que hace falta contratar y una que hace falta programar.
//
// Configuración (en Vercel o en .env.local):
//
//   RESEND_API_KEY=re_xxxxxxxx
//   CORREO_DESDE=Te Quiero Metales <no-responder@tudominio.com>
//   CORREO_AVISOS=cierres@tudominio.com, otra@tudominio.com
//   CORREO_RESPONDER=contabilidad@tudominio.com
//
// El remitente tiene que ser de un dominio verificado en el proveedor; si no,
// la API lo rechaza y el correo no sale. Puede ser un buzón que no existe
// (avisos@…): por eso CORREO_RESPONDER dice a dónde van las respuestas, para
// que lo que conteste una tienda no rebote. CORREO_AVISOS es a quién de TQM le
// llega cada solicitud de cierre; sin ella, el aviso se queda en el panel.

const TIEMPO_MAXIMO = 8000

/** ¿Hay un proveedor de correo configurado? */
export function hayCorreo() {
  return Boolean(process.env.RESEND_API_KEY && process.env.CORREO_DESDE)
}

const CORREO_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** A dónde van las respuestas por defecto, o null si no está configurado. */
export function correoParaResponder() {
  const valor = String(process.env.CORREO_RESPONDER || '').trim()
  return CORREO_RE.test(valor) ? valor : null
}

/** Las direcciones de TQM que reciben los avisos de cierre. */
export function correosDeAvisos() {
  return String(process.env.CORREO_AVISOS || '')
    .split(',')
    .map(s => s.trim())
    .filter(s => CORREO_RE.test(s))
}

/**
 * Manda un correo. El texto plano va siempre; el HTML y los adjuntos, si los
 * hay. Un adjunto es `{ nombre, contenido }`, con el contenido en un Buffer.
 *
 * Nunca lanza: quien lo llama decide qué contarle al usuario, y un fallo de
 * envío no puede tumbar la petición que lo provocó.
 *
 * @returns {Promise<{enviado: boolean, motivo?: string}>}
 */
export async function enviarCorreo({ para, asunto, texto, html, adjuntos = [], responderA, tiempoMaximo = TIEMPO_MAXIMO }) {
  if (!hayCorreo()) return { enviado: false, motivo: 'sin-proveedor' }

  const destinatarios = (Array.isArray(para) ? para : [para]).filter(Boolean)
  if (!destinatarios.length) return { enviado: false, motivo: 'sin-destinatario' }

  // A quién se responde: el que pida quien envía (el visitante del formulario)
  // o, si no, el de la configuración. Sin ninguno, al remitente.
  const responder = responderA && CORREO_RE.test(responderA) ? responderA : correoParaResponder()

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.CORREO_DESDE,
        to: destinatarios,
        subject: asunto,
        text: texto,
        ...(responder ? { reply_to: responder } : {}),
        ...(html ? { html } : {}),
        ...(adjuntos.length
          ? { attachments: adjuntos.map(a => ({ filename: a.nombre, content: Buffer.from(a.contenido).toString('base64') })) }
          : {}),
      }),
      signal: AbortSignal.timeout(tiempoMaximo),
    })

    if (!res.ok) {
      // El cuerpo del error trae el motivo real (dominio sin verificar, clave
      // caducada…). Va al registro, no a la pantalla del cliente.
      const detalle = await res.text().catch(() => '')
      console.error(`[correo] ${res.status} → ${detalle.slice(0, 200)}`)
      return { enviado: false, motivo: `respuesta ${res.status}` }
    }

    return { enviado: true }
  } catch (err) {
    console.error('[correo] no se ha podido enviar →', err.message)
    return { enviado: false, motivo: err.message }
  }
}
