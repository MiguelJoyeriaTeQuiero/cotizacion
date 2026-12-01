// Cierres de punta a punta, sin red: el cliente pide, TQM ajusta y confirma.
//
// Lo que se está comprobando es lo que duele si se rompe: que un cliente no
// pueda tocar precios, que un precio puesto a mano por una persona no lo pise
// el mercado, y que lo que el cliente pidió no se pierda al ajustarlo.
import { Readable } from 'node:stream'

const BASE = new URL('../../api', import.meta.url).href
delete process.env.UPSTASH_REDIS_REST_URL
delete process.env.UPSTASH_REDIS_REST_TOKEN
delete process.env.VERCEL
delete process.env.GOLDAPI_KEY
delete process.env.RESEND_API_KEY
delete process.env.CORREO_DESDE
delete process.env.CORREO_AVISOS
// La hora de la prueba no puede decidir si pasa: se abre a mano y, más abajo,
// se cierra a mano para ver que el servidor lo respeta.
process.env.CIERRES_HORARIO_FORZADO = 'abierto'

const { hashPassword } = await import(`${BASE}/_lib/crypto.js`)
const PW = 'contrasena-de-prueba-local-2026'
process.env.ADMIN_USERS = JSON.stringify([{ username: 'local', name: 'Local', password: hashPassword(PW) }])

const login = (await import(`${BASE}/admin/login.js`)).default
const cuenta = (await import(`${BASE}/portal/cuenta.js`)).default
const cierres = (await import(`${BASE}/cierres.js`)).default
const store = await import(`${BASE}/_lib/store.js`)
const lib = await import(`${BASE}/_lib/cierres.js`)
const { csvCierre, pdfCierre } = await import(`${BASE}/_lib/justificante.js`)
const prices = (await import(`${BASE}/prices.js`)).default
const { gradePrice } = await import(`${BASE}/_lib/defaults.js`)

function call(h, { method = 'GET', url = '/', body, cookie, portal, origin = 'http://localhost:3000' } = {}) {
  const p = body ? JSON.stringify(body) : ''
  const req = Readable.from(p ? [Buffer.from(p)] : [])
  req.method = method
  req.url = url
  req.headers = { host: 'localhost:3000', 'user-agent': 'x' }
  if (origin) req.headers.origin = origin
  if (cookie) req.headers.cookie = cookie
  if (portal) req.headers['x-tqm-portal'] = '1'
  req.socket = { remoteAddress: '127.0.0.1' }
  const res = {
    statusCode: 200, _h: {},
    setHeader(k, v) { this._h[k.toLowerCase()] = v },
    getHeader(k) { return this._h[k.toLowerCase()] },
    end(x) { this.body = x ? JSON.parse(x) : null; this._d() },
  }
  return new Promise((ok, bad) => { res._d = () => ok(res); Promise.resolve(h(req, res)).catch(bad) })
}

let fails = 0
const check = (n, c, e = '') => { console.log(`${c ? 'OK   ' : 'FALLA'}  ${n}${c ? '' : ` ← ${e}`}`); if (!c) fails++ }
const cerca = (a, b, t = 0.005) => Math.abs(Number(a) - Number(b)) <= t

// Sin clave de mercado no hay cotización fiable y un cierre no se firma con
// una cotización dudosa: se deja una en la caché, como si viniera de la API.
const FIXING = { gold: 3082, silver: 29.92 }
await store.setMarketCache({ fixing: FIXING, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() })

// ─── Sesiones ────────────────────────────────────────────────────────────────

let r = await call(login, { method: 'POST', body: { username: 'local', password: PW } })
check('entra el personal de TQM', r.statusCode === 200, JSON.stringify(r.body))
const admin = String(r.getHeader('set-cookie') || '').split(';')[0]

r = await call(cuenta, { method: 'POST', body: { accion: 'demo' } })
check('hay un cliente aprobado de prueba', r.statusCode === 200, JSON.stringify(r.body))

r = await call(cuenta, { method: 'POST', body: { accion: 'entrar', email: r.body.email, password: r.body.password } })
check('entra el cliente', r.statusCode === 200, JSON.stringify(r.body))
const cliente = String(r.getHeader('set-cookie') || '').split(';')[0]

// ─── El interruptor: los cierres nacen desactivados ─────────────────────────

const unaLinea = [{ metal: 'gold', key: 'au18', gramos: 1 }]
r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=horario', cookie: admin })
check('sin tocar nada, los cierres están desactivados', r.body.interruptor?.activos === false && r.body.horario?.motivo === 'desactivados', JSON.stringify(r.body))
r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: unaLinea } })
check('desactivados, la tienda no puede pedir → 409', r.statusCode === 409 && r.body.codigo === 'cierres-desactivados', JSON.stringify(r.body))
check('aunque el horario esté forzado a abierto', process.env.CIERRES_HORARIO_FORZADO === 'abierto')
check('y se le dice que llame', /llámanos al \d{3} \d{3} \d{3}/.test(r.body.error || ''), r.body.error)
r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=tarifa', cookie: cliente, portal: true })
check('el portal sigue viendo la tarifa, marcada como desactivada', r.statusCode === 200 && r.body.horario?.activos === false && r.body.horario?.abierto === false && r.body.horario?.abreEn === null, JSON.stringify(r.body.horario))
r = await call(cierres, { method: 'PUT', cookie: cliente, portal: true, body: { accion: 'interruptor', activos: true } })
check('la tienda no puede activarlos → 403', r.statusCode === 403, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { accion: 'interruptor', activos: 'si' } })
check('activar sin decir sí o no → 422', r.statusCode === 422, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { accion: 'interruptor', activos: true }, origin: null })
check('activar sin Origin → 403', r.statusCode === 403, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { accion: 'interruptor', activos: true } })
check('el gerente los activa → 200', r.statusCode === 200 && r.body.interruptor?.activos === true && r.body.interruptor?.cambiadoPor === 'local' && r.body.horario?.activos === true, JSON.stringify(r.body))

// ─── El cliente pide ─────────────────────────────────────────────────────────

r = await call(cierres, {
  method: 'POST', cookie: cliente,
  body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'au18', gramos: 100 }, { metal: 'gold', key: 'au9', gramos: 50 }] },
})
check('el cliente pide un cierre', r.statusCode === 201, JSON.stringify(r.body).slice(0, 160))
const ref = r.body.cierre?.ref
// La tienda no recibe importes; lo que pidió, con sus importes, está en la
// ficha de TQM.
const pedidoTienda = r.body.cierre
r = await call(cierres, { method: 'GET', url: `/api/cierres?ref=${ref}`, cookie: admin })
const pedido = r.body.cierre
check('la tienda no recibe importes al pedir',
  pedidoTienda?.total === undefined && pedidoTienda?.lineas?.every(l => l.importe === undefined), JSON.stringify(pedidoTienda?.lineas?.[0]))
check('nace con la modalidad elegida', pedidoTienda?.modalidad === 'cierre' && pedido?.modalidad === 'cierre', pedidoTienda?.modalidad)

const formulas = await store.getFormulas()
const tarifa = (metal, key) => {
  const ley = formulas[metal].find(g => g.key === key)
  const dec = metal === 'silver' ? 3 : 2
  return Math.round(gradePrice(FIXING[metal], ley, Number(formulas.divisor) || 31.1) * 10 ** dec) / 10 ** dec
}

check('el precio lo pone el servidor, no el navegador',
  cerca(pedido.lineas[0].precioGramo, tarifa('gold', 'au18')), JSON.stringify(pedido.lineas[0]))

// ─── Las dos sesiones en el mismo navegador ──────────────────────────────────
//
// La tienda que además tiene el panel abierto, o alguien de TQM probando el
// portal: las dos cookies viajan a la misma URL y hay que saber a quién se está
// atendiendo.

const ambas = `${admin}; ${cliente}`
const otroLote = { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'au18', gramos: 10 }] }

r = await call(cierres, { method: 'POST', cookie: ambas, body: otroLote })
check('con las dos sesiones y sin decir quién eres, manda la del panel', r.statusCode === 403, r.statusCode)

r = await call(cierres, { method: 'POST', cookie: ambas, portal: true, body: otroLote })
check('el portal se identifica y pide su cierre igual', r.statusCode === 201, JSON.stringify(r.body).slice(0, 160))

r = await call(cierres, { method: 'GET', url: '/api/cierres', cookie: ambas, portal: true })
check('y sigue viendo solo los suyos',
  r.body.cierres?.length > 0 && r.body.cierres.every(c => c.clienteId === pedido.clienteId),
  JSON.stringify(r.body.cierres).slice(0, 160))

// ─── Ajustar: quién puede y quién no ─────────────────────────────────────────

r = await call(cierres, {
  method: 'PUT', cookie: cliente,
  body: { ref, accion: 'ajustar', lineas: [{ metal: 'gold', key: 'au18', gramos: 100, precioGramo: 999 }] },
})
check('un cliente no puede ajustar su propio cierre', r.statusCode === 403, r.statusCode)

r = await call(cierres, {
  method: 'PUT', cookie: admin,
  body: { ref, accion: 'ajustar', lineas: [{ metal: 'gold', key: 'au18', gramos: 98.4, precioGramo: -3 }] },
})
check('un precio negativo se rechaza', r.statusCode === 422, r.statusCode)

r = await call(cierres, {
  method: 'PUT', cookie: admin,
  body: { ref, accion: 'ajustar', lineas: [{ metal: 'gold', key: 'au18', gramos: 98.4, precioGramo: 99999 }] },
})
check('un precio disparatado se rechaza', r.statusCode === 422, r.statusCode)

r = await call(cierres, {
  method: 'PUT', cookie: admin,
  body: { ref, accion: 'ajustar', lineas: [{ metal: 'gold', key: 'au18', gramos: 0 }] },
})
check('unos gramos a cero se rechazan', r.statusCode === 422, r.statusCode)

// ─── El ajuste bueno ─────────────────────────────────────────────────────────
//
// La báscula dice 98,4 gramos en vez de 100, se ha pactado 60 € el gramo, el 9k
// no venía en el paquete y aparece plata que no se había dicho.

r = await call(cierres, {
  method: 'PUT', cookie: admin,
  body: {
    ref, accion: 'ajustar', motivo: 'Pesado en tienda',
    lineas: [
      { metal: 'gold', key: 'au18', gramos: 98.4, precioGramo: 60 },
      { metal: 'silver', key: 'ag925', gramos: 1000 },
    ],
  },
})
check('TQM ajusta gramos, precio y líneas', r.statusCode === 200, JSON.stringify(r.body).slice(0, 200))

const ajustado = r.body.cierre
const esperado = Math.round((98.4 * 60 + 1000 * tarifa('silver', 'ag925')) * 100) / 100

check('el total sale de los números nuevos', cerca(ajustado?.total, esperado), `${ajustado?.total} ≠ ${esperado}`)
check('los gramos son los de la báscula', cerca(ajustado?.gramos, 1098.4), ajustado?.gramos)
check('el precio puesto a mano queda marcado', ajustado?.lineas[0]?.precioManual === true, JSON.stringify(ajustado?.lineas[0]))
check('y se guarda cuál era la tarifa', cerca(ajustado?.lineas[0]?.precioTarifa, tarifa('gold', 'au18')), ajustado?.lineas[0]?.precioTarifa)
check('la línea sin precio va a tarifa', ajustado?.lineas[1]?.precioManual === undefined && cerca(ajustado?.lineas[1]?.precioGramo, tarifa('silver', 'ag925')), JSON.stringify(ajustado?.lineas[1]))
check('lo que pidió el cliente no se pierde', cerca(ajustado?.pedido?.total, pedido.total), JSON.stringify(ajustado?.pedido).slice(0, 120))
check('el ajuste queda firmado', ajustado?.ajustadoPor === 'local' && ajustado?.ajustes?.at(-1)?.motivo === 'Pesado en tienda', JSON.stringify(ajustado?.ajustes))

// Al cliente le llega el lote y lo que pidió, pero no quién lo tocó.
r = await call(cierres, { method: 'GET', url: `/api/cierres?ref=${ref}`, cookie: cliente })
check('el cliente ve el lote ajustado, en gramos y €/g',
  cerca(r.body.cierre?.gramos, 1098.4) && cerca(r.body.cierre?.lineas?.[0]?.precioGramo, 60), JSON.stringify(r.body.cierre?.lineas?.[0]))
check('el cliente ve lo que él pidió', cerca(r.body.cierre?.pedido?.gramos, pedido.gramos) && r.body.cierre?.pedido?.lineas?.length === 2, JSON.stringify(r.body.cierre?.pedido))
check('sin un solo importe, ni del ajuste ni de lo pedido',
  r.body.cierre?.total === undefined && r.body.cierre?.pedido?.total === undefined &&
  [...(r.body.cierre?.lineas || []), ...(r.body.cierre?.pedido?.lineas || [])].every(l => l.importe === undefined),
  JSON.stringify(r.body.cierre).slice(0, 200))
check('pero no quién lo ajustó', r.body.cierre?.ajustadoPor === undefined && r.body.cierre?.ajustes === undefined, JSON.stringify(r.body.cierre?.ajustes))

// ─── Un segundo ajuste no pisa el original ───────────────────────────────────

r = await call(cierres, {
  method: 'PUT', cookie: admin,
  body: { ref, accion: 'ajustar', lineas: [{ metal: 'gold', key: 'au18', gramos: 98.4, precioGramo: 61 }] },
})
check('el segundo ajuste mantiene el pedido original',
  cerca(r.body.cierre?.pedido?.total, pedido.total) && r.body.cierre.ajustes.length === 2,
  JSON.stringify(r.body.cierre?.pedido).slice(0, 120))

// ─── La reserva no caduca ────────────────────────────────────────────────────
// Un cierre de antes llevaba fecha de caducidad. Aunque esté pasada y el
// mercado se haya movido, se confirma al precio que tiene: es política de la
// casa que la reserva valga hasta que TQM decida.

const doc = await lib.getCierre(ref)
await lib.guardarCierre({ ...doc, expiraEn: new Date(Date.now() - 86400000).toISOString(), reservaMinutos: 60 })
await store.setMarketCache({ fixing: { gold: 3900, silver: 40 }, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() })

r = await call(cierres, { method: 'GET', url: `/api/cierres?ref=${ref}`, cookie: admin })
check('lo que quedaba de la caducidad no se enseña',
  r.body.cierre?.expiraEn === undefined && r.body.cierre?.reservaMinutos === undefined && r.body.cierre?.vencido === undefined,
  JSON.stringify(r.body.cierre).slice(0, 160))

// ─── Confirmar ───────────────────────────────────────────────────────────────

r = await call(cierres, { method: 'PUT', cookie: admin, body: { ref, accion: 'confirmar', totalVisto: 1 } })
check('confirmar un total distinto del que hay → 409', r.statusCode === 409 && r.body.cierre?.estado === 'pendiente', r.statusCode)

const total = doc.total
r = await call(cierres, { method: 'PUT', cookie: admin, body: { ref, accion: 'confirmar', totalVisto: total } })
check('con la reserva «vencida» se confirma igual', r.statusCode === 200 && r.body.cierre.estado === 'confirmado', JSON.stringify(r.body).slice(0, 160))
check('al precio pactado, no al del mercado de ahora',
  cerca(r.body.cierre?.lineas[0]?.precioGramo, 61) && cerca(r.body.cierre?.total, total) && r.body.cierre?.fixing?.gold === FIXING.gold,
  JSON.stringify(r.body.cierre?.lineas[0]))
await store.setMarketCache({ fixing: FIXING, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() })

r = await call(cierres, {
  method: 'PUT', cookie: admin,
  body: { ref, accion: 'ajustar', lineas: [{ metal: 'gold', key: 'au18', gramos: 1 }] },
})
check('un cierre confirmado ya no se ajusta', r.statusCode === 409, r.statusCode)

// ─── La modalidad ────────────────────────────────────────────────────────────

const unGramo = [{ metal: 'gold', key: 'au18', gramos: 1 }]

r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { lineas: unGramo } })
check('sin decir si cierra o pide adelanto no se acepta → 422', r.statusCode === 422, r.statusCode)
r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'regalo', lineas: unGramo } })
check('una modalidad inventada tampoco → 422', r.statusCode === 422, r.statusCode)

// ─── El horario manda en el servidor ─────────────────────────────────────────

process.env.CIERRES_HORARIO_FORZADO = 'cerrado'
r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: unGramo } })
check('fuera de horario no se pide nada → 409', r.statusCode === 409 && r.body.codigo === 'fuera-de-horario', JSON.stringify(r.body))
check('y se dice cuándo se puede', /lunes a viernes, de 7:00 a 17:00/.test(r.body.error || ''), r.body.error)
r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=tarifa', cookie: cliente, portal: true })
check('la tarifa del portal dice que está cerrado', r.body.horario?.abierto === false, JSON.stringify(r.body.horario))
process.env.CIERRES_HORARIO_FORZADO = 'abierto'

// Apagarlos con cierres pendientes: no se pide nada nuevo, lo pendiente sigue.
r = await call(cierres, { method: 'PUT', cookie: admin, body: { accion: 'interruptor', activos: false } })
check('el gerente los desactiva → 200', r.statusCode === 200 && r.body.horario?.abierto === false && r.body.horario?.motivo === 'desactivados', JSON.stringify(r.body))
r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: unGramo } })
check('ya no se pide nada', r.statusCode === 409 && r.body.codigo === 'cierres-desactivados', JSON.stringify(r.body))
r = await call(cierres, { method: 'GET', cookie: admin })
check('y la bandeja sigue ahí', r.statusCode === 200 && Array.isArray(r.body.cierres), r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { accion: 'interruptor', activos: true } })
check('se vuelven a activar', r.statusCode === 200 && r.body.horario?.activos === true, JSON.stringify(r.body))

// ─── Qué leyes ve cada uno ───────────────────────────────────────────────────

const claves = (lista) => (lista || []).map(l => l.key)

r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=tarifa', cookie: cliente, portal: true })
check('la tienda ve el 21k y el 8k al cerrar', ['au21', 'au8'].every(k => claves(r.body.gold).includes(k)), claves(r.body.gold).join())
check('con el horario abierto', r.body.horario?.abierto === true, JSON.stringify(r.body.horario))
check('y sin las marcas internas de cada ley', r.body.gold?.every(l => l.enWeb === undefined && l.enCierre === undefined), JSON.stringify(r.body.gold?.[0]))

r = await call(prices, { method: 'GET', url: '/api/prices' })
check('la web pública no enseña ni el 21k ni el 8k',
  !claves(r.body.gold).includes('au21') && !claves(r.body.gold).includes('au8') && claves(r.body.gold).includes('au18'),
  claves(r.body.gold).join())

r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'au21', gramos: 5 }] } })
check('se puede cerrar 21k', r.statusCode === 201, JSON.stringify(r.body).slice(0, 120))

// Una ley que el panel quita del portal deja de poder cerrarse.
const actuales = await store.getFormulas()
await store.saveFormulas({
  ...actuales,
  gold: actuales.gold.map(g => (g.key === 'au9' ? { ...g, enCierre: false } : g)),
}, { username: 'local', ip: '127.0.0.1' })
r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'au9', gramos: 5 }] } })
check('una ley fuera del portal no se cierra → 422', r.statusCode === 422, r.statusCode)
r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=tarifa', cookie: cliente, portal: true })
check('ni aparece en la tarifa del portal', !claves(r.body.gold).includes('au9'), claves(r.body.gold).join())

r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=tarifa', cookie: admin })
const leyDe = (key) => r.body.gold?.find(l => l.key === key)
check('el panel ve todas las leyes, con dónde sale cada una',
  leyDe('au9')?.enCierre === false && leyDe('au21')?.enWeb === false && leyDe('au18')?.enWeb === true &&
  Number.isFinite(leyDe('au21')?.pricePerGram),
  JSON.stringify([leyDe('au9'), leyDe('au21')]))

// ─── Los correos ─────────────────────────────────────────────────────────────
//
// Con proveedor, salen dos: el resumen a la tienda, con su PDF y sin importes,
// y el aviso a TQM, con importes. La llamada al proveedor se intercepta: nada
// sale a Internet.

const enviados = []
const fetchReal = globalThis.fetch
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    enviados.push(JSON.parse(init.body))
    return new Response('{"id":"prueba"}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return fetchReal(url, init)
}
process.env.RESEND_API_KEY = 're_prueba'
process.env.CORREO_DESDE = 'Te Quiero Metales <no-responder@ejemplo.es>'
process.env.CORREO_AVISOS = 'avisos@ejemplo.es'

r = await call(cierres, {
  method: 'POST', cookie: cliente, portal: true,
  body: { modalidad: 'adelanto', lineas: [{ metal: 'gold', key: 'au18', gramos: 40 }, { metal: 'silver', key: 'ag925', gramos: 500 }] },
})
const adelanto = r.body.cierre
check('se pide un adelanto', r.statusCode === 201 && adelanto?.modalidad === 'adelanto', JSON.stringify(r.body).slice(0, 120))
check('y a la tienda se le dice que le ha llegado el correo', adelanto?.correo?.enviado === true, JSON.stringify(adelanto?.correo))
check('salen dos correos', enviados.length === 2, enviados.length)

const aTienda = enviados.find(c => !c.to.includes('avisos@ejemplo.es'))
const aTQM = enviados.find(c => c.to.includes('avisos@ejemplo.es'))
const pdfTienda = Buffer.from(aTienda?.attachments?.[0]?.content || '', 'base64')
check('el de la tienda lleva el PDF', aTienda?.attachments?.[0]?.filename === `${adelanto?.ref}.pdf` && pdfTienda.subarray(0, 5).toString('latin1') === '%PDF-',
  JSON.stringify(aTienda?.attachments?.map(a => a.filename)))
check('con la modalidad y el precio por gramo', /Pedir adelanto/.test(aTienda?.text) && /el gramo/.test(aTienda?.text), aTienda?.text?.slice(0, 200))
check('y sin importes ni totales, ni en el correo ni en el PDF',
  !/total|importe/i.test(aTienda?.text) && !/importe/i.test(aTienda?.html) && !pdfTienda.toString('latin1').includes('IMPORTE'),
  aTienda?.text)
check('el de TQM avisa de la modalidad con los importes', /PEDIR ADELANTO/.test(aTQM?.text) && /Total/.test(aTQM?.text) && aTQM?.subject?.includes(adelanto?.ref),
  aTQM?.subject)

r = await call(cierres, { method: 'GET', url: `/api/cierres?ref=${adelanto?.ref}`, cookie: admin })
check('TQM ve en la ficha qué pasó con cada correo', r.body.cierre?.correos?.cliente?.enviado === true && r.body.cierre?.correos?.tqm?.enviado === true,
  JSON.stringify(r.body.cierre?.correos))

globalThis.fetch = fetchReal
delete process.env.RESEND_API_KEY
delete process.env.CORREO_DESDE
delete process.env.CORREO_AVISOS

r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: unGramo } })
check('sin proveedor de correo la solicitud se hace igual', r.statusCode === 201, r.statusCode)
check('y se le dice a la tienda que no le ha llegado', r.body.cierre?.correo?.enviado === false, JSON.stringify(r.body.cierre?.correo))

// ─── Festivos ────────────────────────────────────────────────────────────────

r = await call(cierres, { method: 'PUT', cookie: cliente, portal: true, body: { accion: 'festivos', festivos: [] } })
check('una tienda no toca los festivos → 403', r.statusCode === 403, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { accion: 'festivos', festivos: [{ fecha: '2026-02-30' }] } })
check('un día que no existe no se guarda → 422', r.statusCode === 422, r.statusCode)
r = await call(cierres, {
  method: 'PUT', cookie: admin,
  body: { accion: 'festivos', festivos: [{ fecha: '2026-12-25', nombre: 'Navidad' }, { fecha: '2026-05-30', nombre: 'Día de Canarias' }] },
})
check('TQM guarda los festivos, ordenados', r.statusCode === 200 && r.body.festivos?.map(f => f.fecha).join() === '2026-05-30,2026-12-25', JSON.stringify(r.body))
r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=horario', cookie: admin })
check('y los vuelve a leer', r.body.festivos?.length === 2, JSON.stringify(r.body))
r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=horario', cookie: cliente, portal: true })
check('la tienda ve el horario pero no la lista', r.body.horario && r.body.festivos === undefined, JSON.stringify(r.body))

// ─── Referencias: CIE26-1w, CIE26-2w… ──────────────────────────────────────────

const anio = lib.mesDe().slice(0, 4)
const corta = anio.slice(-2)
const numeroDe = (ref) => Number(String(ref).split('-')[1].replace(/w$/, ''))
r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'au18', gramos: 2 }] } })
const ref1 = r.body.cierre?.ref
r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'au18', gramos: 3 }] } })
const ref2 = r.body.cierre?.ref
check(`la referencia lleva el año y la w de la web: CIE${corta}-Nw`, new RegExp(`^CIE${corta}-[1-9]\\d*w$`).test(ref1 || ''), ref1)
check('y el número sigue al anterior', numeroDe(ref2) === numeroDe(ref1) + 1, `${ref1} → ${ref2}`)

// Si el contador se perdiera, la siguiente referencia no puede pisar una que
// ya existe: se salta las ocupadas.
const antesDePerderlo = await lib.getCierre(ref)
await store.redis().del(`tqm:cierres:serie:${anio}`)
r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'au18', gramos: 4 }] } })
const ref3 = r.body.cierre?.ref
check('sin contador se crea igual → 201', r.statusCode === 201, r.statusCode)
check('con una referencia que no existía', ![ref, ref1, ref2].includes(ref3), `${ref3} ya existía`)
const despues = await lib.getCierre(ref)
check('y el cierre de esa referencia sigue intacto',
  despues?.estado === antesDePerderlo?.estado && despues?.creadoEn === antesDePerderlo?.creadoEn && cerca(despues?.total, antesDePerderlo?.total),
  JSON.stringify(despues).slice(0, 120))

// ─── Turnos: dos personas a la vez ───────────────────────────────────────────

const [a, b] = await Promise.all([
  call(cierres, { method: 'PUT', cookie: admin, body: { ref: ref1, accion: 'confirmar' } }),
  call(cierres, { method: 'PUT', cookie: admin, body: { ref: ref1, accion: 'rechazar', nota: 'Duplicada' } }),
])
const estados = [a.statusCode, b.statusCode].sort().join()
check('confirmar y rechazar a la vez: una entra y la otra no', estados === '200,409', estados)
const ganador = a.statusCode === 200 ? 'confirmado' : 'rechazado'
check('y lo guardado es lo de la que entró', (await lib.getCierre(ref1))?.estado === ganador, (await lib.getCierre(ref1))?.estado)

// Con el turno ocupado por otra persona, se espera un poco y se avisa.
await store.redis().set(`tqm:cierres:turno:${ref2}`, 'otra-persona', { ex: 10 })
r = await call(cierres, { method: 'PUT', cookie: admin, body: { ref: ref2, accion: 'confirmar' } })
check('si otra persona está con el cierre → 409 «ocupado»', r.statusCode === 409 && r.body.codigo === 'ocupado', JSON.stringify(r.body))
check('y no se ha tocado', (await lib.getCierre(ref2))?.estado === 'pendiente', (await lib.getCierre(ref2))?.estado)
await store.redis().del(`tqm:cierres:turno:${ref2}`)

// ─── Anular: solo TQM, solo lo confirmado ───────────────────────────────────

r = await call(cierres, { method: 'DELETE', cookie: cliente, portal: true, body: { ref: ref2 } })
check('la tienda ya no puede anular → 405', r.statusCode === 405, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: cliente, portal: true, body: { ref, accion: 'anular', nota: 'x' } })
check('ni por la puerta de TQM → 403', r.statusCode === 403, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { ref: ref2, accion: 'anular', nota: 'Error' } })
check('una solicitud pendiente no se anula, se rechaza → 409', r.statusCode === 409, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { ref, accion: 'anular' } })
check('anular sin motivo → 422', r.statusCode === 422, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { ref, accion: 'anular', nota: 'Se confirmó por error: el lote era de otra tienda' } })
check('TQM anula un cierre confirmado → 200', r.statusCode === 200 && r.body.cierre?.estado === 'anulado', JSON.stringify(r.body).slice(0, 160))
check('queda quién lo confirmó y quién lo anuló',
  r.body.cierre?.decididoPor === 'local' && r.body.cierre?.anuladoPor === 'local' && Boolean(r.body.cierre?.anuladoEn),
  JSON.stringify(r.body.cierre).slice(0, 200))
r = await call(cierres, { method: 'PUT', cookie: admin, body: { ref, accion: 'anular', nota: 'Otra vez' } })
check('no se anula dos veces → 409', r.statusCode === 409, r.statusCode)
r = await call(cierres, { method: 'GET', url: `/api/cierres?ref=${ref}`, cookie: cliente, portal: true })
check('la tienda ve el motivo', /otra tienda/.test(r.body.cierre?.motivoAnulacion || ''), JSON.stringify(r.body.cierre).slice(0, 200))
check('pero no quién lo anuló', r.body.cierre?.anuladoPor === undefined, r.body.cierre?.anuladoPor)
const pdfAnulado = pdfCierre(await lib.getCierre(ref), null, { conImportes: true }).toString('latin1')
check('el PDF dice que está anulado y por qué', /CIERRE ANULADO/.test(pdfAnulado) && /Motivo de la anulaci/.test(pdfAnulado), pdfAnulado.slice(0, 80))

// ─── Las listas ──────────────────────────────────────────────────────────────

r = await call(cierres, { method: 'GET', url: '/api/cierres', cookie: admin })
check('TQM ve el mes actual y la lista de meses', r.body.mes === lib.mesDe() && r.body.meses?.includes(lib.mesDe()), JSON.stringify({ mes: r.body.mes, meses: r.body.meses }))
check('con las pendientes contadas', r.body.pendientes === r.body.cierres.filter(c => c.estado === 'pendiente').length, r.body.pendientes)
r = await call(cierres, { method: 'GET', url: '/api/cierres?mes=2020-01', cookie: admin })
check('en un mes pasado siguen saliendo todas las pendientes',
  r.body.cierres.length > 0 && r.body.cierres.every(c => c.estado === 'pendiente'), JSON.stringify(r.body.cierres.map(c => c.estado)))
r = await call(cierres, { method: 'GET', url: '/api/cierres?mes=2026-13', cookie: admin })
check('un mes que no existe → 400', r.statusCode === 400, r.statusCode)
r = await call(cierres, { method: 'GET', url: '/api/cierres', cookie: cliente, portal: true })
check('la tienda ve todo lo suyo', [ref1, ref2, ref3].every(x => r.body.cierres.some(c => c.ref === x)), JSON.stringify(r.body.cierres.map(c => c.ref)))

// Los cierres de las pruebas de antes (TQM-…) se quedan fuera: ni la lista
// antigua pasa a las nuevas, ni se pueden abrir o decidir por su referencia.
const antiguo = {
  ref: 'TQM-0101-0001', clienteId: 'cli_antiguo', razonSocial: 'Antigua SL', total: 10, gramos: 1, numLineas: 1,
  modalidad: 'cierre', estado: 'pendiente', creadoEn: '2026-01-01T10:00:00.000Z', expiraEn: '2026-01-01T11:00:00.000Z',
}
await store.redis().set('tqm:cierres:indice', [antiguo])
await store.redis().set('tqm:cierre:TQM-0101-0001', { ...antiguo, lineas: [], cliente: { razonSocial: 'Antigua SL' } })
const pendientesConAntiguos = await lib.listarPendientes()
check('un cierre de la lista antigua no aparece en las pendientes', !pendientesConAntiguos.some(c => c.ref === 'TQM-0101-0001') && pendientesConAntiguos.length > 0, JSON.stringify(pendientesConAntiguos.map(c => c.ref)))
check('ni en su mes', !(await lib.listarMes('2026-01')).some(c => c.ref === 'TQM-0101-0001'))
r = await call(cierres, { method: 'GET', url: '/api/cierres?ref=TQM-0101-0001', cookie: admin })
check('ni se puede abrir por su referencia → 404', r.statusCode === 404, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: admin, body: { accion: 'confirmar', ref: 'TQM-0101-0001' } })
check('ni confirmar → 404', r.statusCode === 404, JSON.stringify(r.body))
check('las referencias de este sistema sí valen', lib.esReferenciaDeLaWeb('CIE26-1w') && lib.esReferenciaDeLaWeb('CIE27-123w') && !lib.esReferenciaDeLaWeb('TQM-0101-0001') && !lib.esReferenciaDeLaWeb('CIE26-1'))

// ─── CSV: nada se ejecuta como fórmula ──────────────────────────────────────

const csv = csvCierre({
  ref: 'CIE26-99w', estado: 'confirmado', creadoEn: '2026-11-24T09:00:00.000Z', decididoEn: null,
  cliente: { cif: 'B00000000', razonSocial: '=HIPERVINCULO("x")' },
  lineas: [{ metal: 'gold', label: '+Oro 18k', fineness: 750, gramos: 10, precioGramo: 75, importe: 750 },
    { metal: 'silver', label: '@Plata', fineness: 925, gramos: 1, precioGramo: 0.9, importe: 0.9 }],
})
check('un texto que empieza por = va con apóstrofo', csv.includes(`"'=HIPERVINCULO(""x"")"`), csv.split('\r\n')[1])
check('también + y @', csv.includes("'+Oro 18k") && csv.includes("'@Plata"), csv)
check('y los números no cambian', csv.includes(';10,000;75,00;750,00;'), csv.split('\r\n')[1])

// ─── PDF: con 24 líneas sigue en otra hoja ──────────────────────────────────

const lote = Array.from({ length: 24 }, (_, i) => ({
  metal: 'gold', key: 'au18', label: `Oro 18k ${i + 1}`, fineness: 750, gramos: 10 + i,
  precioGramo: 75, importe: (10 + i) * 75, precioManual: true, precioTarifa: 74,
}))
const grande = { ...(await lib.getCierre(ref2)), lineas: lote, nota: 'Una nota larga '.repeat(20) }
for (const conImportes of [true, false]) {
  const bytes = pdfCierre(grande, null, { conImportes }).toString('latin1')
  const hojas = (bytes.match(/\/Type \/Page\b(?!s)/g) || []).length
  const alturas = [...bytes.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm/g)].map(m => Number(m[1]))
  const quien = conImportes ? 'TQM' : 'la tienda'
  check(`el PDF de ${quien} con 24 líneas ocupa dos hojas`, hojas === 2 && /\/Count 2/.test(bytes), hojas)
  check(`y nada se sale de la hoja (${quien})`, Math.min(...alturas) > 20, Math.min(...alturas))
  check(`cada hoja dice cuál es (${quien})`, /P\xe1gina 1 de 2/.test(bytes) && /P\xe1gina 2 de 2/.test(bytes))
}
const corto = pdfCierre(await lib.getCierre(ref2), null).toString('latin1')
check('un lote corto sigue en una hoja, sin numerar', /\/Count 1/.test(corto) && !/P\xe1gina 1 de/.test(corto))

// ─── Fórmulas de respaldo ────────────────────────────────────────────────────
// Si no se pueden leer las fórmulas publicadas, se sigue con las de respaldo:
// la web lo avisa, la tienda puede pedir y el cierre queda marcado para TQM.

const almacen = store.redis()
const leerOriginal = almacen.get
almacen.get = async (clave) => {
  if (clave === 'tqm:formulas') throw new Error('fallo sintético de fórmulas')
  return leerOriginal.call(almacen, clave)
}
try {
  r = await call(prices, { method: 'GET', origin: null })
  check('la web lo sabe: formulasRespaldo', r.statusCode === 200 && r.body.formulasRespaldo === true, JSON.stringify(r.body).slice(0, 160))
  r = await call(cierres, { method: 'GET', url: '/api/cierres?vista=tarifa', cookie: cliente, portal: true })
  check('el portal también', r.body.formulasRespaldo === true, r.body.formulasRespaldo)
  r = await call(cierres, { method: 'POST', cookie: cliente, portal: true, body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'au18', gramos: 5 }] } })
  check('con fórmulas de respaldo se puede pedir → 201', r.statusCode === 201, r.statusCode)
  check('la tienda no ve la marca', r.body.cierre?.formulasRespaldo === undefined, JSON.stringify(r.body.cierre).slice(0, 120))
  const conRespaldo = r.body.cierre?.ref
  r = await call(cierres, { method: 'GET', url: `/api/cierres?ref=${conRespaldo}`, cookie: admin })
  check('TQM sí: el cierre queda marcado', r.body.cierre?.formulasRespaldo === true, r.body.cierre?.formulasRespaldo)
  r = await call(cierres, { method: 'GET', url: '/api/cierres', cookie: admin })
  check('también en la bandeja', r.body.cierres.find(c => c.ref === conRespaldo)?.formulasRespaldo === true)
} finally {
  almacen.get = leerOriginal
}
r = await call(prices, { method: 'GET', origin: null })
check('con las fórmulas de vuelta, sin aviso', r.body.formulasRespaldo === false, r.body.formulasRespaldo)

console.log(fails ? `\n${fails} comprobación(es) fallan.\n` : '\nCierres correctos.\n')
process.exit(fails ? 1 : 0)
