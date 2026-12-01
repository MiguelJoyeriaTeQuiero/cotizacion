// Cómo se escriben las cifras, las fechas y los identificadores en el portal y
// en el panel. En un solo sitio para que «3.716,81 €» no salga en una pantalla
// como «3716,81 €» y en la de al lado con su punto.
//
// El formato español del navegador no agrupa los miles cuando el número tiene
// cuatro cifras (es la norma de la RAE para texto corrido), pero en una tabla
// de importes eso descuadra las columnas: «1468,18» debajo de «19.634,04». Por
// eso se pide la agrupación siempre. Un navegador antiguo que no entienda
// 'always' lo trata como `true` y vuelve al comportamiento de siempre, que es
// peor pero no rompe nada.

const LOCALE = 'es-ES'

// Toda hora que se enseña es la de Canarias, que es la que vale para el horario
// de cierres. Así una tienda que mire el portal desde la Península ve la misma
// hora que TQM y que el justificante.
export const ZONA = 'Atlantic/Canary'

// El €/g de la plata va con tres decimales: es lo que congela el servidor al
// pedir un cierre (oro 2, plata 3), y lo que se enseña tiene que ser lo que se
// paga.
export const DECIMALES = { gold: 2, silver: 3 }

const cache = new Map()

function formateador(dec) {
  if (!cache.has(dec)) {
    cache.set(dec, new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
      useGrouping: 'always',
    }))
  }
  return cache.get(dec)
}

/** 3716.8 → «3.716,80». Lo que no es un número sale como raya. */
export function cifra(valor, dec = 2) {
  const n = Number(valor)
  return valor !== null && valor !== '' && Number.isFinite(n) ? formateador(dec).format(n) : '—'
}

/** Importe en euros con su símbolo. */
export function euros(valor, dec = 2) {
  const texto = cifra(valor, dec)
  return texto === '—' ? texto : `${texto} €`
}

/** Metal de una ley a partir de su clave (`au18`, `ag925`). */
export function metalDe(key) {
  return String(key || '').startsWith('ag') ? 'silver' : 'gold'
}

/** Decimales del €/g de una ley o de un metal. */
export function decimalesDe(keyOMetal) {
  const metal = keyOMetal === 'gold' || keyOMetal === 'silver' ? keyOMetal : metalDe(keyOMetal)
  return DECIMALES[metal]
}

/** Precio por gramo con los decimales de su metal: «85,38 €», «1,083 €». */
export function porGramo(valor, keyOMetal) {
  return euros(valor, decimalesDe(keyOMetal))
}

const fechas = {
  corta: new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA, dateStyle: 'short', timeStyle: 'short' }),
  larga: new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA, dateStyle: 'long', timeStyle: 'short' }),
  hora: new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA, hour: '2-digit', minute: '2-digit' }),
}

/** Fecha y hora de Canarias. `estilo`: 'corta' (19/10/26, 12:31), 'larga' o 'hora'. */
export function fecha(iso, estilo = 'corta') {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : (fechas[estilo] || fechas.corta).format(d)
}

/** IBAN en grupos de cuatro, como viene impreso en un certificado bancario. */
export function iban(valor) {
  const limpio = String(valor || '').replace(/\s+/g, '').toUpperCase()
  return limpio.replace(/(.{4})(?=.)/g, '$1 ')
}
