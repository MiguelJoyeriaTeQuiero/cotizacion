// Los correos de una solicitud de cierre recién hecha.
//
// Salen dos, a la vez:
//
//   · a la tienda, el resumen de lo que ha pedido con el PDF adjunto. Gramos y
//     precio por gramo, sin importes: el importe sale tras el pesaje y el
//     ensayo, y la confirmación es una llamada de TQM. No hay más correos.
//   · a TQM, el aviso para llamar: quién es, sus teléfonos, la modalidad y el
//     lote con importes. La reserva no caduca: vale hasta que TQM decida.
//
// Ninguno de los dos es imprescindible. Si no hay proveedor de correo o el
// envío falla, la solicitud queda hecha igual, el portal se lo dice a la
// tienda y el panel lo enseña en la bandeja.

import { enviarCorreo, correosDeAvisos } from './correo.js'
import { pdfCierre } from './justificante.js'
import { MODALIDADES } from './cierres.js'

const ZONA = 'Atlantic/Canary'

// Dos correos en paralelo dentro de una función de diez segundos: cada uno
// tiene como mucho cuatro y medio.
const TIEMPO_MAXIMO = 4500

const DECIMALES = { gold: 2, silver: 3 }
const nf = (dec) => new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: 'always',
})
const num = (v, dec = 2) => (Number.isFinite(Number(v)) ? nf(dec).format(Number(v)) : '—')
const euros = (v, dec = 2) => `${num(v, dec)} €`
const porGramo = (l) => euros(l.precioGramo, DECIMALES[l.metal] ?? 2)

const fechaHora = (iso) => new Intl.DateTimeFormat('es-ES', {
  timeZone: ZONA, dateStyle: 'long', timeStyle: 'short',
}).format(new Date(iso))
const hora = (iso) => new Intl.DateTimeFormat('es-ES', {
  timeZone: ZONA, hour: '2-digit', minute: '2-digit',
}).format(new Date(iso))

const escapar = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]))

// ─── A la tienda ─────────────────────────────────────────────────────────────

function correoTienda(cierre, { portal, telefono }) {
  const modalidad = MODALIDADES[cierre.modalidad] || MODALIDADES.cierre
  const anchoLey = Math.max(...cierre.lineas.map(l => l.label.length), 8)

  const texto = [
    `Hola${cierre.cliente.persona ? `, ${cierre.cliente.persona}` : ''}:`,
    '',
    `Hemos recibido tu solicitud ${cierre.ref} del ${fechaHora(cierre.creadoEn)} (hora de Canarias).`,
    '',
    `Modalidad: ${modalidad}`,
    '',
    ...cierre.lineas.map(l => `  ${l.label.padEnd(anchoLey)}  ${num(l.gramos, 2).padStart(10)} g   a ${porGramo(l)} el gramo`),
    '',
    `El precio por gramo queda reservado mientras lo revisamos. Te llamaremos para confirmarlo.`,
    '',
    `Tienes el resumen en el PDF adjunto, y también en el portal: ${portal}`,
    '',
    `Te Quiero Metales · ${telefono}`,
  ].join('\n')

  const filas = cierre.lineas.map(l => `
        <tr>
          <td style="padding:8px 0;border-bottom:1px solid #e4e2dc">${escapar(l.label)}</td>
          <td style="padding:8px 0;border-bottom:1px solid #e4e2dc;text-align:right;font-variant-numeric:tabular-nums">${num(l.gramos, 2)} g</td>
          <td style="padding:8px 0;border-bottom:1px solid #e4e2dc;text-align:right;font-weight:600;font-variant-numeric:tabular-nums">${porGramo(l)}</td>
        </tr>`).join('')

  const html = `<!doctype html>
<html lang="es"><body style="margin:0;padding:24px;background:#f4f2ee;font-family:Arial,Helvetica,sans-serif;color:#1f2a33">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e2dc;border-radius:10px;padding:28px">
    <p style="margin:0;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#8a6a2f">Te Quiero Metales</p>
    <h1 style="margin:10px 0 4px;font-size:22px;font-weight:600">Solicitud ${escapar(cierre.ref)} recibida</h1>
    <p style="margin:0 0 18px;font-size:13px;color:#5b6670">${escapar(fechaHora(cierre.creadoEn))} · hora de Canarias</p>
    <p style="margin:0 0 6px;font-size:14px">Modalidad: <strong>${escapar(modalidad)}</strong></p>
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin:12px 0 18px">
      <thead><tr>
        <th style="text-align:left;font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:#6b7680;padding-bottom:6px;border-bottom:1px solid #c9ccd0">Ley</th>
        <th style="text-align:right;font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:#6b7680;padding-bottom:6px;border-bottom:1px solid #c9ccd0">Gramos</th>
        <th style="text-align:right;font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:#6b7680;padding-bottom:6px;border-bottom:1px solid #c9ccd0">€ / gramo</th>
      </tr></thead>
      <tbody>${filas}
      </tbody>
    </table>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6">El precio por gramo queda reservado mientras lo revisamos. <strong>Te llamaremos para confirmarlo.</strong></p>
    <p style="margin:0 0 20px;font-size:13px;line-height:1.6;color:#5b6670">Tienes el resumen en el PDF adjunto y también en el <a href="${escapar(portal)}" style="color:#1d5f6e">portal de clientes</a>.</p>
    <p style="margin:0;font-size:12px;color:#6b7680">Te Quiero Metales · ${escapar(telefono)}</p>
  </div>
</body></html>`

  return {
    asunto: `Solicitud de cierre ${cierre.ref} recibida`,
    texto,
    html,
  }
}

// ─── A TQM ───────────────────────────────────────────────────────────────────

function correoTQM(cierre, ficha, { panel }) {
  const modalidad = MODALIDADES[cierre.modalidad] || MODALIDADES.cierre
  const c = cierre.cliente
  const telefonos = [c.telefono, c.telefonoTienda && `tienda ${c.telefonoTienda}`].filter(Boolean).join(' · ')
  const anchoLey = Math.max(...cierre.lineas.map(l => l.label.length), 8)

  const texto = [
    `${modalidad.toUpperCase()} · ${cierre.ref}`,
    '',
    `${c.razonSocial} (${c.cif})`,
    `${c.persona || ''}${telefonos ? ` · ${telefonos}` : ''}`,
    ficha?.contacto?.email ? `Correo: ${ficha.contacto.email}` : null,
    '',
    ...cierre.lineas.map(l =>
      `  ${l.label.padEnd(anchoLey)}  ${num(l.gramos, 2).padStart(10)} g × ${porGramo(l).padStart(10)} = ${euros(l.importe).padStart(13)}`),
    '',
    `  Total ${euros(cierre.total)} por ${num(cierre.gramos, 2)} g`,
    '',
    `Solicitado a las ${hora(cierre.creadoEn)} (hora de Canarias). El precio queda reservado hasta que lo decidáis.`,
    cierre.formulasRespaldo
      ? 'OJO: valorado con las fórmulas de respaldo, porque no se pudieron leer las publicadas. Revisa el precio antes de confirmar.'
      : null,
    `Hay que llamar a la tienda para confirmarlo.`,
    '',
    `Abrir en el panel: ${panel}`,
  ].filter(l => l !== null).join('\n')

  return {
    asunto: `${modalidad} · ${cierre.ref} · ${c.razonSocial}`,
    texto,
  }
}

/**
 * Manda los dos correos de una solicitud nueva. Nunca lanza.
 *
 * @param {object} cierre  La solicitud recién creada.
 * @param {object} ficha   La ficha completa del cliente.
 * @param {object} enlaces `{ portal, panel }`, direcciones absolutas.
 * @param {string} telefono El teléfono de TQM que se pone al pie.
 * @returns {Promise<{cliente: object, tqm: object}>} Lo que pasó con cada uno.
 */
export async function avisarSolicitud(cierre, ficha, { portal, panel, telefono }) {
  const para = ficha?.contacto?.emailCierres || ficha?.contacto?.email
  const tienda = correoTienda(cierre, { portal, telefono })
  const tqm = correoTQM(cierre, ficha, { panel })
  const avisos = correosDeAvisos()

  let adjuntos = []
  try {
    adjuntos = [{ nombre: `${cierre.ref}.pdf`, contenido: pdfCierre(cierre, ficha, { conImportes: false }) }]
  } catch (err) {
    console.error('[avisos] no se ha podido montar el PDF →', err.message)
  }

  const [cliente, interno] = await Promise.all([
    enviarCorreo({ para, ...tienda, adjuntos, tiempoMaximo: TIEMPO_MAXIMO }),
    avisos.length
      ? enviarCorreo({ para: avisos, ...tqm, tiempoMaximo: TIEMPO_MAXIMO })
      : Promise.resolve({ enviado: false, motivo: 'sin-destinatario' }),
  ])

  const at = new Date().toISOString()
  return {
    cliente: { ...cliente, para: para || null, at },
    tqm: { ...interno, at },
  }
}
