import { hashPassword, verifyPassword, checkPassword, burnPasswordTime } from '../../api/_lib/crypto.js'
import { validateFormulas } from '../../api/_lib/validate.js'
import { DEFAULT_FORMULAS, gradePrice, refreshSecondsOf } from '../../api/_lib/defaults.js'
import { estadoHorario, textoCerrado, validarFestivos, conInterruptor } from '../../api/_lib/horario.js'
import { ventanasDe, validarFecha, fechaDe, vacio, acumular, resumir, resumenesDe } from '../../api/_lib/precios-dia.js'
import { parsearLote } from '../../src/shared/lote.js'
import { esperaRefresco } from '../../src/shared/refresco.js'
import { leerCifra } from '../../src/shared/cifras.js'
import { readFileSync, readdirSync } from 'node:fs'
import { parseCookies, readJson, origenPublico, ORIGEN_OFICIAL } from '../../api/_lib/http.js'

let fails = 0
const check = (name, cond) => {
  console.log(`${cond ? 'OK  ' : 'FALLA'}  ${name}`)
  if (!cond) fails++
}

// ── Contraseñas ──
const h = hashPassword('una-frase-larga-y-secreta-2026')
check('hash con formato scrypt$', h.startsWith('scrypt$16384$8$1$'))
check('verifica la contraseña correcta', verifyPassword('una-frase-larga-y-secreta-2026', h) === true)
check('rechaza la contraseña incorrecta', verifyPassword('una-frase-larga-y-secreta-2025', h) === false)
check('rechaza hash corrupto', verifyPassword('x', 'basura') === false)
check('rechaza hash vacío', verifyPassword('x', '') === false)
const h2 = hashPassword('una-frase-larga-y-secreta-2026')
check('mismo password → hash distinto (salt aleatoria)', h !== h2 && verifyPassword('una-frase-larga-y-secreta-2026', h2))

const t0 = Date.now(); verifyPassword('nope', h); const tReal = Date.now() - t0
const t1 = Date.now(); burnPasswordTime('nope'); const tFake = Date.now() - t1
check(`tiempos comparables usuario real (${tReal}ms) vs inexistente (${tFake}ms)`, Math.abs(tReal - tFake) < Math.max(60, tReal))

// ── Contraseña en texto plano (modo sencillo) ──
check('acepta la contraseña en texto plano', checkPassword('TeQuiero2026', 'TeQuiero2026') === true)
check('rechaza una contraseña distinta', checkPassword('TeQuiero2025', 'TeQuiero2026') === false)
check('rechaza contraseña vacía', checkPassword('', '') === false)
check('distingue mayúsculas', checkPassword('tequiero2026', 'TeQuiero2026') === false)
check('sigue aceptando hashes scrypt', checkPassword('una-frase-larga-y-secreta-2026', h) === true)
check('rechaza hash scrypt con contraseña mala', checkPassword('otra', h) === false)

// ── Validación ──
const ok = validateFormulas({ divisor: 31.1, gold: DEFAULT_FORMULAS.gold, silver: DEFAULT_FORMULAS.silver })
check('acepta el documento por defecto', ok.ok === true)
check('normaliza a solo campos conocidos', ok.ok && Object.keys(ok.value.gold[0]).sort().join() === 'enCierre,enWeb,f1,f2,f3,fineness,key,label')

// ── Dónde sale cada ley ──
const porClave = (lista, key) => lista.find(g => g.key === key)
check('una ley sin marcas sale en la web y en el cierre',
  ok.ok && porClave(ok.value.gold, 'au18').enWeb === true && porClave(ok.value.gold, 'au18').enCierre === true)
check('el 21k y el 8k no salen en la web pero sí en el cierre',
  ok.ok && ['au21', 'au8'].every(k => porClave(ok.value.gold, k)?.enWeb === false && porClave(ok.value.gold, k)?.enCierre === true))
const marcaRara = validateFormulas({ divisor: 31.1, gold: [{ key: 'au24', label: 'Oro', fineness: 999, f1: 1, f2: 1, enWeb: 'no' }], silver: DEFAULT_FORMULAS.silver })
check('rechaza una marca que no es verdadero o falso', marcaRara.ok === false)

const inject = validateFormulas({
  divisor: 31.1,
  gold: [{ key: 'au24', label: 'Oro', fineness: 999, f1: 1, f2: 1, __proto__: { pwned: true }, extra: 'x' }],
  silver: DEFAULT_FORMULAS.silver,
})
check('descarta campos extra', inject.ok && inject.value.gold[0].extra === undefined)
check('no contamina Object.prototype', ({}).pwned === undefined)

check('rechaza factor absurdo', validateFormulas({ divisor: 31.1, gold: [{ key: 'a1', label: 'x', fineness: 999, f1: 99, f2: 1 }], silver: DEFAULT_FORMULAS.silver }).ok === false)
check('rechaza ley negativa', validateFormulas({ divisor: 31.1, gold: [{ key: 'a1', label: 'x', fineness: -5, f1: 1, f2: 1 }], silver: DEFAULT_FORMULAS.silver }).ok === false)
check('rechaza divisor 0', validateFormulas({ divisor: 0, gold: DEFAULT_FORMULAS.gold, silver: DEFAULT_FORMULAS.silver }).ok === false)
check('rechaza tabla vacía', validateFormulas({ divisor: 31.1, gold: [], silver: DEFAULT_FORMULAS.silver }).ok === false)
check('rechaza claves duplicadas', validateFormulas({ divisor: 31.1, gold: [{ key: 'a1', label: 'x', fineness: 999, f1: 1, f2: 1 }, { key: 'a1', label: 'y', fineness: 900, f1: 1, f2: 1 }], silver: DEFAULT_FORMULAS.silver }).ok === false)
check('rechaza nombre gigante', validateFormulas({ divisor: 31.1, gold: [{ key: 'a1', label: 'x'.repeat(500), fineness: 999, f1: 1, f2: 1 }], silver: DEFAULT_FORMULAS.silver }).ok === false)
check('rechaza más de 24 filas', validateFormulas({ divisor: 31.1, gold: Array.from({length:25},(_,i)=>({key:`a${i}b`,label:'x',fineness:999,f1:1,f2:1})), silver: DEFAULT_FORMULAS.silver }).ok === false)
check('rechaza cuerpo no objeto', validateFormulas('hola').ok === false)

// ── Frecuencia de consulta de precios ──
const base = { divisor: 31.1, gold: DEFAULT_FORMULAS.gold, silver: DEFAULT_FORMULAS.silver }
check('acepta una frecuencia válida', validateFormulas({ ...base, refreshSeconds: 300 }).value?.refreshSeconds === 300)
check('sin frecuencia usa el valor por defecto', validateFormulas(base).value?.refreshSeconds === 60)
check('rechaza frecuencia demasiado corta', validateFormulas({ ...base, refreshSeconds: 5 }).ok === false)
check('rechaza frecuencia de más de un día', validateFormulas({ ...base, refreshSeconds: 90000 }).ok === false)
check('rechaza frecuencia no numérica', validateFormulas({ ...base, refreshSeconds: 'a ratos' }).ok === false)
check('acepta el mínimo y el máximo exactos',
  validateFormulas({ ...base, refreshSeconds: 30 }).value?.refreshSeconds === 30 &&
  validateFormulas({ ...base, refreshSeconds: 86400 }).value?.refreshSeconds === 86400)
check('documento antiguo sin el ajuste → valor por defecto', refreshSecondsOf({ divisor: 31.1 }) === 60)
check('acota un valor guardado fuera de rango', refreshSecondsOf({ refreshSeconds: 1 }) === 30)

// ── Factor 3: ajuste fijo en € por gramo ──
const conF3 = (f3) => validateFormulas({
  divisor: 31.1,
  gold: [{ key: 'au24', label: 'Oro 24k', fineness: 999.9, f1: 1, f2: 1, f3 }],
  silver: DEFAULT_FORMULAS.silver,
})
check('acepta un factor 3 negativo', conF3(-0.05).value?.gold[0].f3 === -0.05)
check('acepta un factor 3 positivo', conF3(0.1).value?.gold[0].f3 === 0.1)
check('acepta el factor 3 con coma española', conF3('-0,05').value?.gold[0].f3 === -0.05)
check('sin factor 3 vale 0', validateFormulas({
  divisor: 31.1,
  gold: [{ key: 'au24', label: 'Oro 24k', fineness: 999.9, f1: 1, f2: 1 }],
  silver: DEFAULT_FORMULAS.silver,
}).value?.gold[0].f3 === 0)
check('rechaza un factor 3 desproporcionado', conF3(-500).ok === false)
check('rechaza un factor 3 no numérico', conF3('un poco menos').ok === false)

// El factor 3 resta del precio final, no del fixing ni de los multiplicadores.
const filaF3 = { key: 'au24', label: 'Oro 24k', fineness: 1000, f1: 1, f2: 1, f3: -0.05 }
const sinF3 = { ...filaF3, f3: 0 }
check('el factor 3 resta del € / gramo final',
  Math.abs((gradePrice(3110, sinF3, 31.1) - gradePrice(3110, filaF3, 31.1)) - 0.05) < 1e-12)
check('un factor 3 positivo suma',
  Math.abs((gradePrice(3110, { ...filaF3, f3: 0.2 }, 31.1) - gradePrice(3110, sinF3, 31.1)) - 0.2) < 1e-12)
check('una fila sin factor 3 calcula como siempre', gradePrice(3110, { key: 'x', fineness: 1000, f1: 1, f2: 1 }, 31.1) === 100)
check('el precio nunca sale negativo', gradePrice(3110, { ...filaF3, f3: -100 }, 31.1) === 0)
check('rechaza NaN', validateFormulas({ divisor: 'abc', gold: DEFAULT_FORMULAS.gold, silver: DEFAULT_FORMULAS.silver }).ok === false)
check('acepta coma decimal española', validateFormulas({ divisor: '31,1', gold: [{ key: 'a1', label: 'x', fineness: '999,9', f1: '0,993', f2: '0,99' }], silver: DEFAULT_FORMULAS.silver }).value?.gold[0].f1 === 0.993)

// ── Cálculo idéntico al de la web anterior ──
// ── Intérprete de lotes ──
//
// Es lo que traduce lo que se dicta por teléfono. Cada caso de aquí es una
// forma real de decirlo.
const TABLAS = {
  gold: [
    { key: 'au24', label: 'Oro 24k', fineness: 999.9, pricePerGram: 108.14 },
    { key: 'au22', label: 'Oro 22k', fineness: 916.7, pricePerGram: 98.1 },
    { key: 'au216', label: 'Oro 21,6k', fineness: 900, pricePerGram: 96.8 },
    { key: 'au18', label: 'Oro 18k', fineness: 750, pricePerGram: 78.55 },
    { key: 'au14', label: 'Oro 14k', fineness: 585, pricePerGram: 60.68 },
    { key: 'au9', label: 'Oro 9k', fineness: 375, pricePerGram: 38.9 },
  ],
  silver: [
    { key: 'ag1000', label: 'Plata 1000', fineness: 1000, pricePerGram: 0.83 },
    { key: 'ag925', label: 'Plata 925', fineness: 925, pricePerGram: 0.719 },
    { key: 'ag900', label: 'Plata 900', fineness: 900, pricePerGram: 0.661 },
  ],
}
const lote = (texto) => parsearLote(texto, TABLAS)

let r = lote('100 18k, 20 14k, 300 9k')
check('el dictado de siempre se entiende entero', r.validas.length === 3 && r.errores.length === 0)
check('cada línea lleva su ley y su peso',
  r.validas[0].key === 'au18' && r.validas[0].gramos === 100 &&
  r.validas[1].key === 'au14' && r.validas[1].gramos === 20 &&
  r.validas[2].key === 'au9' && r.validas[2].gramos === 300)
check('el total suma lo que debe', Math.abs(r.total - (100 * 78.55 + 20 * 60.68 + 300 * 38.9)) < 1e-9)

check('«100gr de 18kts»', lote('100gr de 18kts').validas[0]?.key === 'au18')
check('«300 de 9 kilates»', lote('300 de 9 kilates').validas[0]?.key === 'au9')
check('«20 quilates» no está en la tabla', lote('50 de 20 quilates').errores.length === 1)

// La coma hace dos trabajos: separar líneas y marcar decimales.
r = lote('100,5 de 18k, 20 de 14k')
check('la coma decimal no parte la línea', r.validas.length === 2 && r.validas[0].gramos === 100.5)

check('los kilos se pasan a gramos', lote('0,5 kg de plata 925').validas[0]?.gramos === 500)
check('«2 kilos»', lote('2 kilos de 18k').validas[0]?.gramos === 2000)
check('la «y» también separa', lote('100 18K y 20 14k').validas.length === 2)
check('el signo + también separa', lote('100 18k + 20 14k').validas.length === 2)

// Milésimas dichas a secas, con el redondeo de la tabla.
check('«999» es el 24k de la tabla (999,9)', lote('50 de 999').validas[0]?.key === 'au24')
check('«916» es el 22k de la tabla (916,7)', lote('100 de 916').validas[0]?.key === 'au22')
check('«925» sin decir el metal se entiende como plata', lote('1,2kg de 925').validas[0]?.key === 'ag925')
check('decir «plata 900» no lo confunde con el oro de 900',
  lote('300 de plata 900').validas[0]?.key === 'ag900')

// Lo que no se entiende se dice, no se traga.
check('sin ley no hay línea válida', lote('cien gramos de oro').errores.length === 1)
check('una ley que no compramos se avisa', lote('20 de 12k').errores[0]?.error.includes('12k'))
check('un peso disparatado se rechaza', lote('500 kilos de 18k').errores.length === 1)
check('el texto vacío no da líneas', lote('   ').lineas.length === 0)

const legacy = (fix, g) => (g.fineness / 1000) * fix * g.f1 * g.f2 / 31.1
let sameMath = true
for (const g of [...DEFAULT_FORMULAS.gold, ...DEFAULT_FORMULAS.silver]) {
  const fix = g.key.startsWith('au') ? 3082 : 29.92
  if (Math.abs(gradePrice(fix, g, 31.1) - legacy(fix, g)) > 1e-12) sameMath = false
}
check('los precios coinciden exactamente con la fórmula anterior', sameMath)
console.log('\n  Oro 24k @ fixing 3082 €/oz →', gradePrice(3082, DEFAULT_FORMULAS.gold[0], 31.1).toFixed(2), '€/g')
console.log('  Plata 925 @ fixing 29,92 €/oz →', gradePrice(29.92, DEFAULT_FORMULAS.silver[1], 31.1).toFixed(3), '€/g')

// ── Horario de cierres: de lunes a viernes, de 7:00 a 17:00, hora de Canarias ──
// Octubre de 2026: hasta el domingo 25 Canarias va en verano (UTC+1); desde
// el lunes 26, en invierno (UTC+0). El lunes 19 a las 06:00Z son las 7:00.
const h0 = (iso, festivos = []) => estadoHorario({ ahora: new Date(iso), festivos })
check('a las 6:59:59 todavía no se puede', h0('2026-10-19T05:59:59Z').abierto === false && h0('2026-10-19T05:59:59Z').motivo === 'antes-de-hora')
check('a las 7:00 en punto, sí', h0('2026-10-19T06:00:00Z').abierto === true)
check('a las 16:59:59, todavía', h0('2026-10-19T15:59:59Z').abierto === true)
check('a las 17:00 en punto, ya no', h0('2026-10-19T16:00:00Z').abierto === false && h0('2026-10-19T16:00:00Z').motivo === 'despues-de-hora')
check('abierto, dice a qué hora cierra', h0('2026-10-19T10:00:00Z').cierraEn === '2026-10-19T16:00:00.000Z')
check('el sábado está cerrado', h0('2026-10-24T10:00:00Z').motivo === 'fin-de-semana')
check('el domingo también', h0('2026-10-25T10:00:00Z').motivo === 'fin-de-semana')
check('un festivo entre semana, cerrado', h0('2026-10-20T10:00:00Z', ['2026-10-20']).motivo === 'festivo')
check('el viernes por la tarde abre el lunes a las 7:00, ya en hora de invierno',
  h0('2026-10-23T16:30:00Z').abreEn === '2026-10-26T07:00:00.000Z')
check('y al revés en marzo: el lunes 30 a las 7:00 ya es verano',
  h0('2026-03-27T17:00:00Z').abreEn === '2026-03-30T06:00:00.000Z')
check('un festivo se salta al buscar la siguiente apertura',
  h0('2026-10-19T16:30:00Z', ['2026-10-20']).abreEn === '2026-10-21T06:00:00.000Z')
check('el aviso nombra el día en que se abre',
  /Abrimos el lunes 26 de octubre a las 7:00/.test(textoCerrado(h0('2026-10-23T16:30:00Z'))))
check('antes de las 7 dice que se abre hoy', /Hoy abrimos a las 7:00/.test(textoCerrado(h0('2026-10-19T05:00:00Z'))))
check('el forzado solo cambia lo que se le pide',
  estadoHorario({ ahora: new Date('2026-10-24T10:00:00Z'), forzado: 'abierto' }).abierto === true &&
  estadoHorario({ ahora: new Date('2026-10-19T10:00:00Z'), forzado: 'cerrado' }).abierto === false)

const fest = validarFestivos([{ fecha: '2026-12-25', nombre: 'Navidad' }, { fecha: '2026-01-06' }, { fecha: '2026-12-25' }])
check('los festivos se ordenan y no se repiten', fest.ok && fest.value.map(f => f.fecha).join() === '2026-01-06,2026-12-25')
check('un 30 de febrero no es un festivo', validarFestivos([{ fecha: '2026-02-30' }]).ok === false)
check('ni una fecha mal escrita', validarFestivos([{ fecha: '25/12/2026' }]).ok === false)

// ── Media del día: de 7:00 a 17:00, hora de Canarias ──
// El martes 3 de noviembre de 2026 Canarias va en invierno (UTC+0); el 15 de
// julio, en verano (UTC+1). El domingo 25 de octubre se cambia la hora.
check('en invierno la ventana va de 07:00Z a 17:00Z',
  ventanasDe('2026-11-03').horario.desde === Date.UTC(2026, 10, 3, 7) && ventanasDe('2026-11-03').horario.hasta === Date.UTC(2026, 10, 3, 17))
check('en verano, de 06:00Z a 16:00Z',
  ventanasDe('2026-07-15').horario.desde === Date.UTC(2026, 6, 15, 6) && ventanasDe('2026-07-15').horario.hasta === Date.UTC(2026, 6, 15, 16))
check('el día del cambio de hora dura 25 horas',
  ventanasDe('2026-10-25').dia.hasta - ventanasDe('2026-10-25').dia.desde === 25 * 3600e3)
check('el día de una muestra es el de Canarias, no el de UTC', fechaDe(Date.UTC(2026, 6, 15, 23, 30)) === '2026-07-16')

const ahoraFecha = Date.UTC(2026, 10, 18, 12)
check('acepta un día real', validarFecha('2026-11-03', { ahora: ahoraFecha }).ok === true)
check('acepta hoy', validarFecha('2026-11-18', { ahora: ahoraFecha }).ok === true)
check('rechaza mañana', validarFecha('2026-11-19', { ahora: ahoraFecha }).ok === false)
check('rechaza un 30 de febrero', validarFecha('2026-02-30', { ahora: ahoraFecha }).ok === false)
check('rechaza otro formato', validarFecha('03/11/2026', { ahora: ahoraFecha }).ok === false)
check('rechaza antes de 2020', validarFecha('2019-12-31', { ahora: ahoraFecha }).ok === false)

// Una muestra cada hora de 05:00 a 18:00 (invierno): diez caen de 7:00 a 17:00.
const muestrasDia = Array.from({ length: 14 }, (_, i) => ({
  t: Date.UTC(2026, 10, 3, 5 + i),
  fixing: { gold: 3000 + i, silver: 30 },
  version: 1,
  gold: { au18: 70 + i / 10 },
  silver: { ag925: 0.9 },
}))
const resDia = resumenesDe(muestrasDia).get('2026-11-03')
check('el día entero cuenta las 14 muestras', resDia.dia.n === 14)
check('la ventana de cierres, solo las 10 de 7:00 a 16:00', resDia.horario.n === 10)
const medDia = resumir(resDia.horario)
check('la media de la cotización es la de esas 10', medDia.fixing.gold.media === 3006.5 && medDia.fixing.gold.min === 3002 && medDia.fixing.gold.max === 3011)
check('la media de cada ley, también', medDia.gold.au18.media === 70.65 && medDia.gold.au18.n === 10)
check('dice cuándo empieza y acaba lo registrado', medDia.desde === '2026-11-03T07:00:00.000Z' && medDia.hasta === '2026-11-03T16:00:00.000Z')
check('sin muestras no hay media', resumir(vacio()) === null)
const conNueva = acumular(acumular(vacio(), muestrasDia[0]), { ...muestrasDia[1], gold: { au18: 71, au21: 80 } })
check('una ley que aparece a mitad del día cuenta solo sus registros', conNueva.gold.au21.n === 1 && conNueva.gold.au18.n === 2)
const antes = vacio()
acumular(antes, muestrasDia[0])
check('acumular no modifica el acumulado de entrada', antes.n === 0)

// ── Cuándo vuelve a pedir la tarifa el navegador ──
// Una cotización de las 10:00:00 con frecuencia de un minuto caduca a las 10:01:00.
const consulta = Date.UTC(2026, 9, 29, 10, 0, 0)
const vigente = { fetchedAt: consulta, refreshSeconds: 60, stale: false }
check('pide justo después de que caduque la cotización, con 2 s de margen',
  esperaRefresco(vigente, consulta + 20_000, 0) === 42_000)
check('el reparto al azar añade como mucho 3 s', esperaRefresco(vigente, consulta + 20_000, 1) === 45_000)
check('si llega ya caducada, vuelve a mirar a los 5 s', esperaRefresco(vigente, consulta + 90_000, 0) === 5_000)
check('con el dato retrasado pregunta cada periodo', esperaRefresco({ ...vigente, stale: true }, consulta + 20_000, 0) === 60_000)
check('sin hora de consulta, también cada periodo', esperaRefresco({ ...vigente, fetchedAt: null }, consulta, 0) === 60_000)
check('con una frecuencia de horas no espera más de 10 min',
  esperaRefresco({ ...vigente, refreshSeconds: 3600 }, consulta, 0) === 600_000)
check('una frecuencia que no es un número no deja el refresco a cero',
  esperaRefresco({ ...vigente, refreshSeconds: 'a ratos' }, consulta, 0) === 60_000)

// ── La política de seguridad del portal deja subir documentos ──
// La librería de Blob sube a su propia API (hoy https://vercel.com/api/blob).
// Si la política del portal no la permite, el navegador corta la subida y
// ninguna tienda puede completar el alta. Si se actualiza la librería y cambia
// esa dirección, esta prueba avisa antes de publicar.
const vercelJson = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))
const cspPortal = vercelJson.headers.find(h => h.source === '/portal/:path*')
  ?.headers.find(x => x.key === 'Content-Security-Policy')?.value || ''
const connectSrc = (cspPortal.match(/connect-src ([^;]+)/)?.[1] || '').trim().split(/\s+/)
const distBlob = new URL('../../node_modules/@vercel/blob/dist/', import.meta.url)
const apiBlob = readdirSync(distBlob)
  .filter(f => /\.(c?js|mjs)$/.test(f))
  .map(f => readFileSync(new URL(f, distBlob), 'utf8').match(/defaultVercelBlobApiUrl = "([^"]+)"/)?.[1])
  .find(Boolean)
const cubre = (fuente, url) => (fuente.endsWith('/') ? `${url}/`.startsWith(fuente) : url === fuente)
check('se sabe a qué dirección sube la librería de Blob', Boolean(apiBlob))
check(`la política del portal deja subir a ${apiBlob}`, connectSrc.some(f => cubre(f, apiBlob)))
check('y sin comodines para todo', !connectSrc.includes('*') && !connectSrc.includes('https:') && !connectSrc.includes('https://vercel.com'))

// ── El interruptor de los cierres manda sobre el horario ──
const enHora = estadoHorario({ ahora: new Date('2026-09-16T09:00:00Z'), forzado: 'abierto' })
const apagado = conInterruptor(enHora, false)
check('con el interruptor apagado no se puede pedir aunque sea hora', enHora.abierto && !apagado.abierto && apagado.motivo === 'desactivados' && apagado.activos === false)
check('y no se anuncia ninguna apertura', apagado.abreEn === null && apagado.cierraEn === null)
check('el texto pide que llamen', /llámanos al/.test(textoCerrado(apagado)))
check('encendido, el horario queda como estaba', JSON.stringify(conInterruptor(enHora, true)) === JSON.stringify({ ...enHora, activos: true }))

// ── La web pública solo se deja meter en un marco desde el propio dominio ──
// El panel la enseña en el Resumen («La web ahora»); otra web no puede
// meterla en un marco suyo. El panel y el portal siguen sin dejarse embeber.
const cspDe = (fuente) => vercelJson.headers.find(h => h.source === fuente)
  ?.headers.find(x => x.key === 'Content-Security-Policy')?.value || ''
const reglaMarco = vercelJson.headers.find(h => h.headers.some(x => x.key === 'Content-Security-Policy' && x.value === "frame-ancestors 'self'"))
const casaMarco = (ruta) => Boolean(reglaMarco) && new RegExp(`^${reglaMarco.source}$`).test(ruta)
check('la web pública solo se deja embeber desde su propio dominio', casaMarco('/') && casaMarco('/assets/index.js'))
check('esa regla no toca el panel, el portal ni la API', ['/admin', '/admin/', '/portal/', '/api/prices'].every(r => !casaMarco(r)))
check('el panel y el portal siguen sin dejarse embeber', ["/admin/:path*", '/portal/:path*'].every(f => /frame-ancestors 'none'/.test(cspDe(f))))
check('el panel puede enseñar la web en un marco', /default-src 'self'/.test(cspDe('/admin/:path*')) && !/frame-src/.test(cspDe('/admin/:path*')))

// ── La dirección de los enlaces de los correos no sale de la petición (SEC-11) ──
check('en producción, la dirección oficial', origenPublico({ VERCEL_ENV: 'production', VERCEL_URL: 'cotizacion-abc.vercel.app' }) === ORIGEN_OFICIAL)
check('que es www.tequierometales.es', ORIGEN_OFICIAL === 'https://www.tequierometales.es')
check('en una copia de prueba de Vercel, la suya', origenPublico({ VERCEL_ENV: 'preview', VERCEL_URL: 'cotizacion-abc.vercel.app' }) === 'https://cotizacion-abc.vercel.app')
check('en el ordenador, localhost', origenPublico({}) === 'http://localhost:3000')
check('APP_ORIGIN manda, sin la barra final', origenPublico({ APP_ORIGIN: 'https://nueva.example/', VERCEL_ENV: 'production' }) === 'https://nueva.example')
check('una APP_ORIGIN con ruta o rara no se usa', origenPublico({ APP_ORIGIN: 'https://otra.example/ruta', VERCEL_ENV: 'production' }) === ORIGEN_OFICIAL &&
  origenPublico({ APP_ORIGIN: 'javascript:alert(1)' }) === 'http://localhost:3000')
check('una VERCEL_URL rara tampoco', origenPublico({ VERCEL_URL: 'otra.example/ruta' }) === 'http://localhost:3000')

// ── La web no se indexa (decisión del negocio) ──
// Lo dicen la cabecera de vercel.json y la etiqueta de la página. robots.txt
// no bloquea el rastreo: si lo hiciera, Google no leería el «no indexar».
const reglaIndexar = vercelJson.headers.find(h => h.source === '/(.*)' && h.headers.some(x => x.key === 'X-Robots-Tag'))
check('la cabecera dice que no se indexe ninguna página', /noindex/.test(reglaIndexar?.headers.find(x => x.key === 'X-Robots-Tag')?.value || ''))
const portada = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
check('la portada dice lo mismo', /<meta name="robots" content="noindex, nofollow"/.test(portada) && !/content="index/.test(portada))
const robotsTxt = readFileSync(new URL('../../public/robots.txt', import.meta.url), 'utf8')
check('robots.txt no bloquea el rastreo, para que se lea el «no indexar»', !/^\s*Disallow:\s*\/\s*$/m.test(robotsTxt) && !/^\s*Sitemap:/mi.test(robotsTxt))

// ── Cookies y tamaño de las peticiones ──
const conCookies = (cabecera) => parseCookies({ headers: { cookie: cabecera } })
check('una cookie mal codificada no tumba la lectura', conCookies('ajena=%E0%A4%A; tqm_cliente=abc').tqm_cliente === 'abc')
check('las demás se leen bien', conCookies('a=uno%20dos; b=tres').a === 'uno dos')
let demasiado = false
try { await readJson({ body: { texto: 'x'.repeat(5000) } }, 1024) } catch (err) { demasiado = err.code === 'BODY_TOO_LARGE' }
check('un cuerpo ya leído por Vercel también respeta el límite', demasiado)
check('y uno pequeño pasa', (await readJson({ body: { a: 1 } }, 1024)).a === 1)

// ── Cifras tecleadas (el fixing del simulador) ──
for (const [texto, esperado] of [
  ['3950', 3950], ['3.950', 3950], ['3950,5', 3950.5], ['3.950,50', 3950.5], ['3950.50', 3950.5],
  ['3 950', 3950], ['1.234.567', 1234567], ['31,25', 31.25], ['31.25', 31.25], ['0,5', 0.5], ['0.5', 0.5],
  ['3,950.50', 3950.5], [' 4100 ', 4100],
]) check(`«${texto}» se lee como ${esperado}`, leerCifra(texto) === esperado)
for (const texto of ['', '   ', 'abc', '3.95.0', '3,9,5', '3.950,5,0', '12a', '3..950', '1,234,567', '0.500.000'])
  check(`«${texto}» no se entiende`, leerCifra(texto) === null)

console.log(fails === 0 ? '\nTodas las comprobaciones pasan.' : `\n${fails} COMPROBACIONES FALLIDAS`)
process.exit(fails === 0 ? 0 : 1)
