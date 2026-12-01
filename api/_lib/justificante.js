// El justificante de un cierre: en PDF para el cliente y en CSV para el ERP.
//
// Los dos salen del mismo sitio a propósito. Es el documento que acredita a
// cuánto se cerró y por cuántos gramos, así que si algún día el papel y lo que
// entra en contabilidad no cuadran, no puede ser porque se calcularan en dos
// lados distintos.
//
// No es una factura y lo dice él mismo: la factura la sigue emitiendo el ERP.
//
// El PDF tiene dos lecturas. La de la tienda lleva los gramos y el precio por
// gramo de cada ley, sin importes ni totales: el importe sale después del
// pesaje y el ensayo, y un total en un papel se toma por lo que se va a cobrar.
// La de TQM lleva además los importes, que es con lo que se cuadra el ERP.

import { Pagina, documento, ancho } from './pdf.js'
import { MODALIDADES } from './cierres.js'

// Las horas del papel son las de Canarias, que es donde está la casa y la que
// manda en el horario de cierres. En Vercel el reloj del servidor va en UTC.
const ZONA = 'Atlantic/Canary'

const DECIMALES = { gold: 2, silver: 3 }

const nf = (dec) => new Intl.NumberFormat('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec })

// Para el papel, con separador de miles; para el ERP, sin él: un punto de más
// en «113.724,40» es lo que hace que una importación se coma un cero.
const nfPlano = (dec) => new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: false,
})

const num = (v, dec = 2) => (Number.isFinite(Number(v)) ? nf(dec).format(Number(v)) : '—')
const plano = (v, dec = 2) => (Number.isFinite(Number(v)) ? nfPlano(dec).format(Number(v)) : '')
const euros = (v, dec = 2) => `${num(v, dec)} €`

function fecha(iso, conHora = true) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const dia = new Intl.DateTimeFormat('es-ES', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)
  if (!conHora) return dia
  const hora = new Intl.DateTimeFormat('es-ES', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' }).format(d)
  return `${dia} · ${hora}`
}

// Lo que se le llama a cada estado en un papel que se guarda. Las anuladas de
// antes las anulaba la tienda; ahora solo TQM anula, y solo lo ya confirmado.
const ESTADOS = {
  confirmado: 'Cierre confirmado',
  pendiente: 'Solicitud pendiente de confirmar',
  rechazado: 'Solicitud rechazada',
  anulado: 'Cierre anulado',
}
const estadoDe = (cierre) =>
  cierre.estado === 'anulado' && !cierre.anuladoPor ? 'Solicitud anulada por el cliente' : (ESTADOS[cierre.estado] || 'Cierre')

const MARGEN = 48
const ANCHO = 595.28
const DERECHA = ANCHO - MARGEN

// Lo más abajo que puede llegar el contenido: por debajo va el pie.
const LIMITE = 742
const PIE = 780

/** Parte un texto en líneas que quepan en `maximo` puntos de ancho. */
function partir(texto, maximo, tamano) {
  const lineas = []
  let actual = ''
  for (const palabra of String(texto).split(/\s+/).filter(Boolean)) {
    const prueba = actual ? `${actual} ${palabra}` : palabra
    if (actual && ancho(prueba, tamano) > maximo) {
      lineas.push(actual)
      actual = palabra
    } else {
      actual = prueba
    }
  }
  if (actual) lineas.push(actual)
  return lineas
}

/**
 * @param {object} cierre    El cierre tal y como está guardado.
 * @param {object} [empresa] La ficha del cliente, si se tiene: aporta la
 *                           dirección fiscal, que en el cierre no se guarda.
 * @param {object} [opciones]
 * @param {boolean} [opciones.conImportes] Importes y total. Solo para TQM.
 *
 * Si el lote no cabe en una hoja, sigue en la siguiente: cada hoja repite la
 * referencia y la cabecera de la tabla, y todas llevan el pie con «Página X de
 * N». Nada se escribe por debajo del pie.
 */
export function pdfCierre(cierre, empresa = null, { conImportes = true } = {}) {
  const dec = (l) => DECIMALES[l.metal] ?? 2
  const paginas = [new Pagina()]
  let p = paginas[0]
  let y = 64

  // Sin la columna de importe, el precio por gramo pasa al borde derecho: es
  // la cifra que manda en el papel de la tienda.
  const xGramos = conImportes ? 300 : 380
  const xPrecio = conImportes ? 410 : DERECHA - 6

  function cabeceraTabla() {
    p.rectangulo(MARGEN, y - 10, DERECHA - MARGEN, 18, { gris: 0.94 })
    p.texto(MARGEN + 6, y, 'LEY', { tamano: 7.5, negrita: true, gris: 0.4 })
    p.texto(xGramos, y, 'GRAMOS', { tamano: 7.5, negrita: true, gris: 0.4, derecha: true })
    p.texto(xPrecio, y, '€ / GRAMO', { tamano: 7.5, negrita: true, gris: 0.4, derecha: true })
    if (conImportes) p.texto(DERECHA - 6, y, 'IMPORTE', { tamano: 7.5, negrita: true, gris: 0.4, derecha: true })
    y += 12
  }

  /** Pasa a una hoja nueva si lo que viene (`alto` puntos) no cabe. */
  function sitio(alto, { conTabla = false } = {}) {
    if (y + alto <= LIMITE) return
    p = new Pagina()
    paginas.push(p)
    y = 64
    p.texto(MARGEN, y, 'TE QUIERO METALES', { tamano: 11, negrita: true })
    p.texto(DERECHA, y, `${cierre.ref} · continuación`, { tamano: 11, negrita: true, derecha: true })
    y += 12
    p.regla(MARGEN, y, DERECHA, { grosor: 1, gris: 0.2 })
    y += 24
    if (conTabla) cabeceraTabla()
  }

  // ── Cabecera ──────────────────────────────────────────────────────────────
  p.texto(MARGEN, y, 'TE QUIERO METALES', { tamano: 13, negrita: true })
  p.texto(DERECHA, y, estadoDe(cierre).toUpperCase(), {
    tamano: 8, negrita: true, gris: 0.45, derecha: true,
  })
  y += 14
  p.texto(MARGEN, y, 'Compra de oro, plata y brillantes al por mayor', { tamano: 8.5, gris: 0.45 })
  p.texto(DERECHA, y, cierre.ref, { tamano: 13, negrita: true, derecha: true })

  y += 16
  p.regla(MARGEN, y, DERECHA, { grosor: 1, gris: 0.2 })

  // ── Cliente y operación, a dos columnas ───────────────────────────────────
  y += 26
  const col2 = 320
  p.texto(MARGEN, y, 'CLIENTE', { tamano: 7.5, negrita: true, gris: 0.5 })
  p.texto(col2, y, 'LA OPERACIÓN · HORA DE CANARIAS', { tamano: 7.5, negrita: true, gris: 0.5 })

  y += 15
  const izquierda = [
    [cierre.cliente?.razonSocial, true],
    [cierre.cliente?.cif],
    [empresa?.empresa?.direccion],
    [[empresa?.empresa?.cp, empresa?.empresa?.poblacion].filter(Boolean).join(' ')],
    [empresa?.empresa?.provincia],
    [[cierre.cliente?.persona, cierre.cliente?.telefono].filter(Boolean).join(' · ')],
  ].filter(([t]) => t)

  const decidido = cierre.estado === 'rechazado' ? 'Rechazado' : 'Confirmado'
  const derecha = [
    ['Modalidad', MODALIDADES[cierre.modalidad] || MODALIDADES.cierre],
    ['Solicitado', fecha(cierre.creadoEn)],
    ...(cierre.decididoEn ? [[decidido, fecha(cierre.decididoEn)]] : []),
    ...(cierre.anuladoEn ? [['Anulado', fecha(cierre.anuladoEn)]] : []),
    ['Cotización congelada', ''],
    ['   Oro', `${num(cierre.fixing?.gold)} € la onza`],
    ['   Plata', `${num(cierre.fixing?.silver)} € la onza`],
    ...(cierre.ajustadoEn ? [['Lote ajustado', fecha(cierre.ajustadoEn)]] : []),
  ]

  const filas = Math.max(izquierda.length, derecha.length)
  for (let i = 0; i < filas; i++) {
    const linea = y + i * 13
    if (izquierda[i]) {
      p.texto(MARGEN, linea, izquierda[i][0], { tamano: 9.5, negrita: Boolean(izquierda[i][1]) })
    }
    if (derecha[i]) {
      p.texto(col2, linea, derecha[i][0], { tamano: 9.5, gris: 0.4 })
      p.texto(DERECHA, linea, derecha[i][1], { tamano: 9.5, derecha: true })
    }
  }
  y += filas * 13 + 18

  // ── El lote ───────────────────────────────────────────────────────────────
  p.texto(MARGEN, y, 'EL LOTE', { tamano: 7.5, negrita: true, gris: 0.5 })
  y += 16
  cabeceraTabla()

  for (const l of cierre.lineas || []) {
    sitio(l.precioManual ? 30 : 20, { conTabla: true })
    y += 15
    p.texto(MARGEN + 6, y, l.label, { tamano: 10 })
    p.texto(xGramos, y, num(l.gramos, 2), { tamano: 10, derecha: true })
    p.texto(xPrecio, y, euros(l.precioGramo, dec(l)), { tamano: 10, derecha: true, negrita: !conImportes })
    if (conImportes) p.texto(DERECHA - 6, y, euros(l.importe), { tamano: 10, derecha: true })
    if (l.precioManual) {
      y += 10
      p.texto(xPrecio, y, `precio acordado · tarifa ${euros(l.precioTarifa, dec(l))}`, {
        tamano: 7.5, gris: 0.5, derecha: true,
      })
    }
    p.regla(MARGEN, y + 5, DERECHA, { gris: 0.85 })
  }

  // ── Total ─────────────────────────────────────────────────────────────────
  if (conImportes) {
    sitio(40)
    y += 26
    p.texto(MARGEN + 6, y, `${num(cierre.gramos, 2)} gramos en total`, { tamano: 10, gris: 0.35 })
    p.texto(DERECHA - 6, y, euros(cierre.total), { tamano: 17, negrita: true, derecha: true })
    y += 10
  } else {
    sitio(16)
    y += 14
  }
  p.regla(MARGEN, y, DERECHA, { grosor: 1, gris: 0.2 })

  // ── Notas: lo pedido si se ajustó, la nota y el motivo de la anulación ────
  const notas = []
  if (cierre.pedido) {
    notas.push(conImportes
      ? `Lote ajustado al revisarlo. Lo solicitado fueron ${num(cierre.pedido.gramos, 2)} gramos por ${euros(cierre.pedido.total)}.`
      : `Lote ajustado al revisarlo. Lo solicitado fueron ${num(cierre.pedido.gramos, 2)} gramos; el detalle está en el portal.`)
  }
  if (cierre.nota) notas.push(`Nota: ${cierre.nota}`)
  if (cierre.motivoAnulacion) notas.push(`Motivo de la anulación: ${cierre.motivoAnulacion}`)

  for (const texto of notas) {
    const renglones = partir(texto, DERECHA - MARGEN, 8.5)
    sitio(6 + renglones.length * 11)
    y += 6
    for (const r of renglones) {
      y += 11
      p.texto(MARGEN, y, r, { tamano: 8.5, gris: 0.4 })
    }
  }

  // ── Pie, en todas las hojas ───────────────────────────────────────────────
  // Una solicitud pendiente todavía no es un cierre, y uno rechazado o anulado
  // no lo es: el papel lo dice, para que nadie lo archive como lo que no es.
  const pies = {
    pendiente: ['Recoge la solicitud y el precio por gramo reservado. Aún no es un cierre: TQM lo confirma',
      'por teléfono. No es una factura.'],
    rechazado: ['Solicitud rechazada: este documento no acredita ningún cierre.', 'No es una factura.'],
    anulado: ['Anulado: este documento ya no acredita el precio ni los gramos.', 'No es una factura.'],
  }
  const [pie1, pie2] = pies[cierre.estado] || [
    'Este documento acredita el precio cerrado y los gramos acordados. No es una factura:',
    'la factura y el pago siguen su curso habitual.',
  ]
  const emitido = `Emitido el ${fecha(new Date().toISOString())}`

  paginas.forEach((hoja, i) => {
    hoja.regla(MARGEN, PIE - 14, DERECHA, { gris: 0.85 })
    hoja.texto(MARGEN, PIE, pie1, { tamano: 8, gris: 0.45 })
    hoja.texto(MARGEN, PIE + 11, pie2, { tamano: 8, gris: 0.45 })
    hoja.texto(DERECHA, PIE, emitido, { tamano: 8, gris: 0.45, derecha: true })
    if (cierre.formulasVersion != null) {
      hoja.texto(DERECHA, PIE + 11, `Tarifa versión ${cierre.formulasVersion}`, { tamano: 8, gris: 0.45, derecha: true })
    }
    if (paginas.length > 1) {
      hoja.texto(DERECHA, PIE + 22, `Página ${i + 1} de ${paginas.length}`, { tamano: 8, gris: 0.45, derecha: true })
    }
  })

  return documento(paginas, { titulo: `${cierre.ref} · Justificante de cierre`, autor: 'Te Quiero Metales' })
}

/**
 * El bloque para el ERP: una línea del lote por fila, con la referencia y el
 * cliente repetidos para que cada fila valga por sí sola.
 *
 * Punto y coma y coma decimal, que es lo que espera un Excel en español sin
 * tener que tocar nada al abrirlo.
 */
export function csvCierre(cierre) {
  const dec = (l) => DECIMALES[l.metal] ?? 2
  const campos = [
    'referencia', 'estado', 'fecha_solicitud', 'fecha_confirmacion', 'cif', 'razon_social',
    'metal', 'ley', 'milesimas', 'gramos', 'precio_gramo', 'importe', 'precio_acordado',
  ]

  // Un texto que empieza por =, +, -, @ (o un tabulador o retorno) Excel lo
  // toma por una fórmula y la ejecuta al abrir el archivo. Se le pone un
  // apóstrofo delante, que es como Excel entiende «esto es texto». Los
  // números los escribe este mismo archivo y nunca empiezan así.
  const neutraliza = (t) => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t)
  const escapa = (v) => {
    const t = neutraliza(String(v ?? ''))
    return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }

  const filas = (cierre.lineas || []).map(l => [
    cierre.ref,
    cierre.estado,
    cierre.creadoEn ?? '',
    cierre.decididoEn ?? '',
    cierre.cliente?.cif ?? '',
    cierre.cliente?.razonSocial ?? '',
    l.metal === 'silver' ? 'plata' : 'oro',
    l.label,
    l.fineness ?? '',
    plano(l.gramos, 3),
    plano(l.precioGramo, dec(l)),
    plano(l.importe, 2),
    l.precioManual ? 'si' : 'no',
  ].map(escapa).join(';'))

  return [campos.join(';'), ...filas].join('\r\n') + '\r\n'
}
