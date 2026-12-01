// Prueba de extremo a extremo de los endpoints, contra un Redis simulado que
// habla el protocolo REST de Upstash. No toca la red ni servicios externos.
import http from 'node:http'
import { Readable } from 'node:stream'

const BASE = new URL('../../api', import.meta.url).href

// ─── Redis simulado ──────────────────────────────────────────────────────────
const store = new Map()
const expiry = new Map()

const alive = (k) => {
  const e = expiry.get(k)
  if (e != null && Date.now() > e) { store.delete(k); expiry.delete(k); return false }
  return store.has(k)
}
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64')

function exec(cmd) {
  const op = String(cmd[0]).toLowerCase()
  const key = cmd[1]
  switch (op) {
    case 'set': {
      const value = cmd[2]
      const rest = cmd.slice(3).map(x => String(x).toLowerCase())
      const nx = rest.includes('nx')
      if (nx && alive(key)) return null
      const exIdx = rest.indexOf('ex')
      store.set(key, value)
      if (exIdx >= 0) expiry.set(key, Date.now() + Number(rest[exIdx + 1]) * 1000)
      else expiry.delete(key)
      return 'OK'
    }
    case 'get': return alive(key) ? b64(store.get(key)) : null
    case 'del': { const had = alive(key); store.delete(key); expiry.delete(key); return had ? 1 : 0 }
    case 'incr': { const n = (alive(key) ? Number(store.get(key)) : 0) + 1; store.set(key, String(n)); return n }
    case 'expire': { if (!alive(key)) return 0; expiry.set(key, Date.now() + Number(cmd[2]) * 1000); return 1 }
    case 'ttl': { if (!alive(key)) return -2; const e = expiry.get(key); return e == null ? -1 : Math.ceil((e - Date.now()) / 1000) }
    case 'lpush': { const list = alive(key) ? JSON.parse(store.get(key)) : []; list.unshift(...cmd.slice(2)); store.set(key, JSON.stringify(list)); return list.length }
    case 'ltrim': { const list = alive(key) ? JSON.parse(store.get(key)) : []; store.set(key, JSON.stringify(list.slice(Number(cmd[2]), Number(cmd[3]) + 1))); return 'OK' }
    case 'lrange': { const list = alive(key) ? JSON.parse(store.get(key)) : []; const stop = Number(cmd[3]); return list.slice(Number(cmd[2]), stop === -1 ? undefined : stop + 1).map(b64) }
    default: throw new Error(`comando no soportado: ${op}`)
  }
}

const server = http.createServer((req, res) => {
  let raw = ''
  req.on('data', c => { raw += c })
  req.on('end', () => {
    try {
      const parsed = JSON.parse(raw)
      res.setHeader('Content-Type', 'application/json')
      // El cliente agrupa comandos (auto-pipeline): el cuerpo puede ser una
      // sola orden ["get", k] o una lista de órdenes [["get", k], ...].
      if (Array.isArray(parsed[0])) {
        res.end(JSON.stringify(parsed.map(c => ({ result: exec(c) }))))
      } else {
        res.end(JSON.stringify({ result: exec(parsed) }))
      }
    } catch (err) {
      res.statusCode = 400
      res.end(JSON.stringify({ error: err.message }))
    }
  })
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port

// ─── Entorno ─────────────────────────────────────────────────────────────────
process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${port}`
process.env.UPSTASH_REDIS_REST_TOKEN = 'token-de-prueba'
delete process.env.GOLDAPI_KEY // fuerza el camino de respaldo, sin salir a Internet
delete process.env.RESEND_API_KEY // sin proveedor de correo: nada sale a Internet
delete process.env.CORREO_DESDE
// Las pruebas no pueden depender de la hora a la que se lancen. El horario se
// prueba aparte, con el reloj en la mano (unidad.mjs y cierres.mjs).
process.env.CIERRES_HORARIO_FORZADO = 'abierto'

const { hashPassword } = await import(`${BASE}/_lib/crypto.js`)
const PASSWORD = 'contrasena-larga-de-prueba-2026'
process.env.ADMIN_USERS = JSON.stringify([
  { username: 'miguel', name: 'Miguel', password: hashPassword(PASSWORD) },
])

const login = (await import(`${BASE}/admin/login.js`)).default
const logout = (await import(`${BASE}/admin/logout.js`)).default
const session = (await import(`${BASE}/admin/session.js`)).default
const formulas = (await import(`${BASE}/admin/formulas.js`)).default
const history = (await import(`${BASE}/admin/history.js`)).default
const scenarios = (await import(`${BASE}/admin/scenarios.js`)).default
const seriesEndpoint = (await import(`${BASE}/admin/series.js`)).default
const { setMarketCache } = await import(`${BASE}/_lib/store.js`)
const cuenta = (await import(`${BASE}/portal/cuenta.js`)).default
const docsPortal = (await import(`${BASE}/portal/documentos.js`)).default
const clientesAdmin = (await import(`${BASE}/admin/clientes.js`)).default
const cierres = (await import(`${BASE}/cierres.js`)).default
const prices = (await import(`${BASE}/prices.js`)).default

// ─── Harness de req/res ──────────────────────────────────────────────────────
function call(handler, { method = 'GET', body, origin = 'https://www.oroalmayor.com', cookie, url = '', ip = '203.0.113.9', host = 'www.oroalmayor.com' } = {}) {
  const payload = body ? JSON.stringify(body) : ''
  const req = Readable.from(payload ? [Buffer.from(payload)] : [])
  req.method = method
  // Los endpoints que leen parámetros de consulta necesitan una URL.
  req.url = `/api/prueba${url}`
  req.headers = { host, 'user-agent': 'prueba' }
  if (origin) req.headers.origin = origin
  if (cookie) req.headers.cookie = cookie
  if (payload) req.headers['content-type'] = 'application/json'
  req.socket = { remoteAddress: ip }

  const res = {
    statusCode: 200,
    _headers: {},
    setHeader(k, v) { this._headers[k.toLowerCase()] = v },
    getHeader(k) { return this._headers[k.toLowerCase()] },
    end(payload) { this.body = payload ? JSON.parse(payload) : null; this._done() },
  }
  return new Promise((resolve, reject) => {
    res._done = () => resolve(res)
    Promise.resolve(handler(req, res)).catch(reject)
  })
}

const cookieFrom = (res) => String(res.getHeader('set-cookie') || '').split(';')[0]

let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'OK   ' : 'FALLA'}  ${name}${cond ? '' : ` ← ${extra}`}`)
  if (!cond) fails++
}

// ─── 1. CSRF: sin cabecera Origin no se entra ────────────────────────────────
let r = await call(login, { method: 'POST', body: { username: 'miguel', password: PASSWORD }, origin: null })
check('login sin Origin → 403 (defensa CSRF)', r.statusCode === 403, r.statusCode)

// ─── 2. Método incorrecto ────────────────────────────────────────────────────
r = await call(login, { method: 'GET' })
check('login por GET → 405', r.statusCode === 405, r.statusCode)

// ─── 3. Contraseña incorrecta ────────────────────────────────────────────────
r = await call(login, { method: 'POST', body: { username: 'miguel', password: 'mala' } })
check('contraseña incorrecta → 401', r.statusCode === 401, r.statusCode)
check('el error no revela la causa', r.body.error === 'Usuario o contraseña incorrectos', r.body.error)

// ─── 4. Usuario inexistente da el mismo mensaje ──────────────────────────────
r = await call(login, { method: 'POST', body: { username: 'fantasma', password: 'mala' } })
check('usuario inexistente → mismo mensaje (sin enumeración)', r.body.error === 'Usuario o contraseña incorrectos', r.body.error)

// ─── 5. Login: usuario + contraseña, en un solo paso ─────────────────────────
r = await call(login, { method: 'POST', body: { username: 'miguel', password: PASSWORD } })
check('usuario + contraseña → 200 (sin segundo factor)', r.statusCode === 200, JSON.stringify(r.body))
const setCookie = String(r.getHeader('set-cookie') || '')
check('la cookie es HttpOnly', setCookie.includes('HttpOnly'), setCookie)
check('la cookie es SameSite=Strict', setCookie.includes('SameSite=Strict'), setCookie)
const cookie = cookieFrom(r)
check('el token de sesión no se guarda en claro en Redis', ![...store.keys()].some(k => k.includes(cookie.split('=')[1])))

// ─── 6. El mayúsculas/minúsculas del usuario da igual ────────────────────────
r = await call(login, { method: 'POST', body: { username: '  MIGUEL ', password: PASSWORD } })
check('el usuario no distingue mayúsculas ni espacios sobrantes', r.statusCode === 200, r.statusCode)

// ─── 7. Contraseña en texto plano en las variables de entorno ────────────────
// Modo sencillo: ADMIN_USER + ADMIN_PASSWORD, sin hash ni JSON.
process.env.ADMIN_USER = 'tienda'
process.env.ADMIN_NAME = 'Tienda'
process.env.ADMIN_PASSWORD = 'clave-en-texto-plano-2026'
r = await call(login, { method: 'POST', body: { username: 'tienda', password: 'clave-en-texto-plano-2026' } })
check('ADMIN_USER + ADMIN_PASSWORD en texto plano → 200', r.statusCode === 200, JSON.stringify(r.body))
check('usa el nombre visible de ADMIN_NAME', r.body.user?.name === 'Tienda', JSON.stringify(r.body))
r = await call(login, { method: 'POST', body: { username: 'tienda', password: 'otra-cosa' } })
check('modo sencillo: contraseña mala → 401', r.statusCode === 401, r.statusCode)
delete process.env.ADMIN_USER
delete process.env.ADMIN_NAME
delete process.env.ADMIN_PASSWORD

// ─── 8. Acceso a las fórmulas ────────────────────────────────────────────────
r = await call(formulas, { method: 'GET' })
check('fórmulas sin sesión → 401', r.statusCode === 401, r.statusCode)

r = await call(formulas, { method: 'GET', cookie: 'tqm_admin=token-inventado-1234567890' })
check('fórmulas con cookie falsificada → 401', r.statusCode === 401, r.statusCode)

r = await call(formulas, { method: 'GET', cookie })
check('fórmulas con sesión → 200', r.statusCode === 200, r.statusCode)
check('incluye los factores comerciales', r.body.gold?.[0]?.f1 != null, JSON.stringify(r.body).slice(0, 120))

// ─── 9. Guardado ─────────────────────────────────────────────────────────────
const valid = { divisor: 31.1, gold: r.body.gold, silver: r.body.silver, expectedVersion: r.body.version ?? 0 }

let bad = JSON.parse(JSON.stringify(valid))
bad.gold[0].f1 = 99
r = await call(formulas, { method: 'PUT', cookie, body: bad })
check('factor fuera de rango → 422', r.statusCode === 422, r.statusCode)

r = await call(formulas, { method: 'PUT', cookie, body: valid, origin: null })
check('guardar sin Origin → 403', r.statusCode === 403, r.statusCode)

r = await call(formulas, { method: 'PUT', body: valid })
check('guardar sin sesión → 401', r.statusCode === 401, r.statusCode)

const edited = JSON.parse(JSON.stringify(valid))
edited.gold[0].f1 = 0.985
r = await call(formulas, { method: 'PUT', cookie, body: edited })
check('guardado válido → 200', r.statusCode === 200, JSON.stringify(r.body).slice(0, 160))
check('la versión se incrementa', r.body.version === (valid.expectedVersion + 1), `${valid.expectedVersion} → ${r.body.version}`)
check('queda registrado quién guardó', r.body.updatedBy === 'miguel', r.body.updatedBy)

// ─── 10. Bloqueo optimista ───────────────────────────────────────────────────
r = await call(formulas, { method: 'PUT', cookie, body: edited }) // expectedVersion sigue siendo 0
check('guardado con versión obsoleta → 409 (no pisa a la otra persona)', r.statusCode === 409, r.statusCode)

// ─── 11. Historial ───────────────────────────────────────────────────────────
r = await call(history, { method: 'GET', cookie })
check('historial accesible con sesión', r.statusCode === 200 && r.body.entries.length === 1, JSON.stringify(r.body).slice(0, 120))
check('el historial guarda la instantánea', r.body.entries[0].snapshot?.gold?.[0]?.f1 === 0.985, JSON.stringify(r.body.entries[0]).slice(0, 160))
r = await call(history, { method: 'GET' })
check('historial sin sesión → 401', r.statusCode === 401, r.statusCode)

// ─── 12. Endpoint público ────────────────────────────────────────────────────
r = await call(prices, { method: 'GET', origin: null })
check('precios públicos accesibles sin sesión', r.statusCode === 200, r.statusCode)
const publicJson = JSON.stringify(r.body)
check('el precio por gramo llega calculado', typeof r.body.gold[0].pricePerGram === 'number', publicJson.slice(0, 120))
check('NO expone f1 ni f2', !publicJson.includes('"f1"') && !publicJson.includes('"f2"'))
check('NO expone el divisor', !publicJson.includes('divisor'))
check('refleja la fórmula recién guardada', Math.abs(r.body.gold[0].pricePerGram - (999.9 / 1000) * r.body.fixing.gold * 0.985 * 0.99 / 31.1) < 1e-9)

// ─── 12ter. Factor 3: descuento fijo por gramo ───────────────────────────────
r = await call(formulas, { method: 'GET', cookie })
const sinAjuste = r.body.gold[0]
check('las fórmulas traen el factor 3', sinAjuste.f3 === 0, JSON.stringify(sinAjuste))

const conAjuste = JSON.parse(JSON.stringify({
  divisor: r.body.divisor,
  gold: r.body.gold,
  silver: r.body.silver,
  expectedVersion: r.body.version,
}))
conAjuste.gold[0].f3 = -0.05
r = await call(formulas, { method: 'PUT', cookie, body: conAjuste })
check('se guarda un factor 3 negativo', r.statusCode === 200 && r.body.gold[0].f3 === -0.05, JSON.stringify(r.body).slice(0, 160))

r = await call(prices, { method: 'GET', origin: null })
const conDescuento = r.body.gold[0].pricePerGram
const esperado = (999.9 / 1000) * r.body.fixing.gold * 0.985 * 0.99 / 31.1 - 0.05
check('el factor 3 resta del precio público', Math.abs(conDescuento - esperado) < 1e-9, `${conDescuento} vs ${esperado}`)
check('el endpoint público NO expone el factor 3', !JSON.stringify(r.body).includes('"f3"'))

r = await call(formulas, { method: 'GET', cookie })
const fuera = JSON.parse(JSON.stringify({ divisor: r.body.divisor, gold: r.body.gold, silver: r.body.silver, expectedVersion: r.body.version }))
fuera.gold[0].f3 = -9999
r = await call(formulas, { method: 'PUT', cookie, body: fuera })
check('factor 3 desproporcionado → 422', r.statusCode === 422, r.statusCode)

// Se deja a 0 para que las comprobaciones siguientes partan de un precio limpio.
r = await call(formulas, { method: 'GET', cookie })
const limpio = JSON.parse(JSON.stringify({ divisor: r.body.divisor, gold: r.body.gold, silver: r.body.silver, expectedVersion: r.body.version }))
limpio.gold[0].f3 = 0
r = await call(formulas, { method: 'PUT', cookie, body: limpio })
check('se puede volver a dejar el factor 3 en cero', r.statusCode === 200 && r.body.gold[0].f3 === 0, r.statusCode)

// ─── 12bis. Frecuencia de consulta de precios ────────────────────────────────
r = await call(formulas, { method: 'GET', cookie })
check('las fórmulas traen la frecuencia de consulta', r.body.refreshSeconds === 60, r.body.refreshSeconds)

const conFrecuencia = {
  divisor: r.body.divisor,
  refreshSeconds: 300,
  gold: r.body.gold,
  silver: r.body.silver,
  expectedVersion: r.body.version,
}
r = await call(formulas, { method: 'PUT', cookie, body: conFrecuencia })
check('se guarda la frecuencia elegida en el panel', r.statusCode === 200 && r.body.refreshSeconds === 300, JSON.stringify(r.body).slice(0, 160))

r = await call(prices, { method: 'GET', origin: null })
check('el endpoint público publica la frecuencia vigente', r.body.refreshSeconds === 300, r.body.refreshSeconds)

r = await call(formulas, { method: 'GET', cookie })
r = await call(formulas, {
  method: 'PUT',
  cookie,
  body: { ...conFrecuencia, refreshSeconds: 2, expectedVersion: r.body.version },
})
check('frecuencia fuera de rango → 422', r.statusCode === 422, r.statusCode)

r = await call(history, { method: 'GET', cookie })
check('el historial guarda la frecuencia de cada versión', r.body.entries[0]?.snapshot?.refreshSeconds === 300, JSON.stringify(r.body.entries[0]?.snapshot).slice(0, 120))

// ─── 12.5. Escenarios (borradores con nombre) ───────────────────────────────
r = await call(scenarios, { method: 'GET' })
check('escenarios sin sesión → 401', r.statusCode === 401, r.statusCode)

r = await call(formulas, { method: 'GET', cookie })
const snapshot = { divisor: 31.1, refreshSeconds: 300, gold: r.body.gold, silver: r.body.silver }
const versionAntes = r.body.version

r = await call(scenarios, { method: 'PUT', cookie, body: { name: 'Verano', snapshot }, origin: null })
check('guardar escenario sin Origin → 403', r.statusCode === 403, r.statusCode)

r = await call(scenarios, { method: 'PUT', cookie, body: { name: '   ', snapshot } })
check('escenario sin nombre → 422', r.statusCode === 422, r.statusCode)

const roto = JSON.parse(JSON.stringify(snapshot))
roto.gold[0].f1 = 99
r = await call(scenarios, { method: 'PUT', cookie, body: { name: 'Roto', snapshot: roto } })
check('escenario con valores inválidos → 422', r.statusCode === 422, r.statusCode)

r = await call(scenarios, { method: 'PUT', cookie, body: { name: '  Verano 2026  ', snapshot } })
check('guardar escenario válido → 200', r.statusCode === 200, JSON.stringify(r.body).slice(0, 140))
check('el nombre se limpia de espacios sobrantes', r.body.scenarios?.[0]?.name === 'Verano 2026', r.body.scenarios?.[0]?.name)

r = await call(formulas, { method: 'GET', cookie })
check('guardar un escenario NO publica nada', r.body.version === versionAntes, `${versionAntes} → ${r.body.version}`)

r = await call(scenarios, { method: 'PUT', cookie, body: { name: 'Verano 2026', snapshot } })
check('repetir el nombre reemplaza en vez de duplicar', r.body.scenarios?.length === 1, r.body.scenarios?.length)

r = await call(scenarios, { method: 'GET', cookie })
check('la lista devuelve el escenario guardado', r.body.scenarios?.[0]?.snapshot?.gold?.length > 0, JSON.stringify(r.body).slice(0, 140))
check('el escenario guarda quién lo creó', r.body.scenarios?.[0]?.savedBy === 'miguel', r.body.scenarios?.[0]?.savedBy)

r = await call(scenarios, { method: 'DELETE', cookie, body: { name: 'Verano 2026' } })
check('eliminar escenario → lista vacía', r.body.scenarios?.length === 0, r.body.scenarios?.length)

// ─── 12.6. Evolución de precios ─────────────────────────────────────────────
r = await call(seriesEndpoint, { method: 'GET' })
check('serie sin sesión → 401', r.statusCode === 401, r.statusCode)

r = await call(seriesEndpoint, { method: 'POST', cookie })
check('serie por POST → 405', r.statusCode === 405, r.statusCode)

// Con cotización fresca en caché, el endpoint público registra una muestra.
await setMarketCache({ fixing: { gold: 3400, silver: 34 }, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() })
await call(prices, { method: 'GET', origin: null })
r = await call(seriesEndpoint, { method: 'GET', cookie })
check('el endpoint público registra una muestra', r.body.samples?.length === 1, JSON.stringify(r.body).slice(0, 160))
check('la muestra guarda el fixing', r.body.samples?.[0]?.fixing?.gold === 3400, JSON.stringify(r.body.samples?.[0]).slice(0, 140))
check('la muestra guarda el precio publicado de cada ley', Object.keys(r.body.samples?.[0]?.gold || {}).length > 0, JSON.stringify(r.body.samples?.[0]?.gold).slice(0, 120))

await call(prices, { method: 'GET', origin: null })
r = await call(seriesEndpoint, { method: 'GET', cookie })
check('no se apunta una muestra por visita (hueco mínimo de una hora)', r.body.samples?.length === 1, r.body.samples?.length)

// ─── 12.6b. Media de un día ─────────────────────────────────────────────────
const { redis: redisPrueba } = await import(`${BASE}/_lib/store.js`)
const hoyCanarias = new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Canary', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const resumenHoy = await redisPrueba().get(`tqm:prices:dia:${hoyCanarias}`)
check('la muestra apuntada se suma al resumen de su día', resumenHoy?.dia?.n === 1, JSON.stringify(resumenHoy).slice(0, 140))

r = await call(seriesEndpoint, { method: 'GET', cookie, url: `?fecha=${hoyCanarias}` })
check('media de hoy → 200', r.statusCode === 200, r.statusCode)
check('la media dice el día, la zona y el horario de cierres',
  r.body.fecha === hoyCanarias && r.body.zona === 'Atlantic/Canary' && r.body.apertura === '7:00' && r.body.cierre === '17:00', JSON.stringify(r.body).slice(0, 200))
check('la media de hoy cuenta solo lo que cae de 7:00 a 17:00',
  resumenHoy?.horario?.n === 1 ? r.body.media?.n === 1 : r.body.media === null, JSON.stringify(r.body.media).slice(0, 140))

for (const mala of ['2026-02-30', '03/11/2026', 'ayer', '2999-01-01', '']) {
  r = await call(seriesEndpoint, { method: 'GET', cookie, url: `?fecha=${encodeURIComponent(mala)}` })
  check(`fecha «${mala}» → 400`, r.statusCode === 400 && typeof r.body.error === 'string', `${r.statusCode} ${JSON.stringify(r.body)}`)
}
r = await call(seriesEndpoint, { method: 'GET', url: `?fecha=${hoyCanarias}` })
check('media del día sin sesión → 401', r.statusCode === 401, r.statusCode)
r = await call(seriesEndpoint, { method: 'GET', cookie })
check('sin fecha, la serie sigue igual', Array.isArray(r.body.samples) && r.body.days === 30 && r.body.samples.length === 1, JSON.stringify(r.body).slice(0, 140))

// ─── 12.7. El fixing del momento de publicar ────────────────────────────────
r = await call(formulas, { method: 'GET', cookie })
r = await call(formulas, {
  method: 'PUT',
  cookie,
  body: { divisor: 31.1, refreshSeconds: 300, gold: r.body.gold, silver: r.body.silver, expectedVersion: r.body.version },
})
check('al publicar se congela la cotización de ese momento', r.body.fixingAtPublish?.gold === 3400, JSON.stringify(r.body.fixingAtPublish))

r = await call(formulas, { method: 'GET', cookie })
check('la cotización congelada se devuelve al panel', r.body.fixingAtPublish?.silver === 34, JSON.stringify(r.body.fixingAtPublish))

// ─── 12.8. Portal de clientes: alta ─────────────────────────────────────────
const ALTA = {
  accion: 'alta',
  empresa: {
    razonSocial: 'Joyería Ejemplo SL', cif: 'B12345678', nombreComercial: 'Oro Sur',
    direccion: 'Calle del Castillo 12', poblacion: 'Santa Cruz de Tenerife',
    provincia: 'Santa Cruz de Tenerife', cp: '38002', iae: '491.1',
  },
  contacto: { persona: 'Ana Pérez', telefono: '922000111', telefonoTienda: '', email: 'Ana@Joyeria.example ' },
  titular: { nombre: 'Ana Pérez', dni: '12345678Z', cargo: 'administrador-unico' },
  titularReal: { personas: [{ nombre: 'Ana Pérez', dni: '12345678Z', porcentaje: '60' }] },
  prp: { es: false },
  cobro: { iban: 'ES91 2100 0418 4502 0005 1332' },
  password: 'una-clave-larga-2026',
  condiciones: true,
  privacidad: true,
}

// Un PNG y un PDF de verdad, aunque diminutos: la comprobación mira la firma.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PDF = Buffer.from('%PDF-1.4 1 0 obj endobj', 'utf8').toString('base64')
const NO_ES_IMAGEN = Buffer.from('esto es texto plano, no una imagen', 'utf8').toString('base64')

r = await call(cuenta, { method: 'POST', body: ALTA, origin: null })
check('alta sin Origin → 403', r.statusCode === 403, r.statusCode)

r = await call(cuenta, { method: 'POST', body: { ...ALTA, empresa: { ...ALTA.empresa, cif: 'X' } } })
check('alta con CIF inválido → 422', r.statusCode === 422, r.statusCode)
check('el error dice qué corregir', (r.body.details || []).some(d => d.includes('CIF')), JSON.stringify(r.body.details))

r = await call(cuenta, { method: 'POST', body: { ...ALTA, condiciones: false } })
check('alta sin aceptar condiciones → 422', r.statusCode === 422, r.statusCode)

r = await call(cuenta, { method: 'POST', body: { ...ALTA, privacidad: undefined } })
check('alta sin aceptar la privacidad, aparte → 422', r.statusCode === 422, r.statusCode)

r = await call(cuenta, { method: 'POST', body: { ...ALTA, prp: undefined } })
check('alta sin la declaración de cargo público → 422',
  r.statusCode === 422 && (r.body.details || []).some(d => d.includes('cargo público')), JSON.stringify(r.body.details))

r = await call(cuenta, { method: 'POST', body: { ...ALTA, titularReal: { personas: [{ nombre: 'Ana Pérez', dni: '12345678Z', porcentaje: 20 }] } } })
check('un titular real del 20 % no lo es → 422', r.statusCode === 422, r.statusCode)

r = await call(cuenta, { method: 'POST', body: { ...ALTA, titularReal: {} } })
check('sin titular real ni la casilla de «nadie» → 422', r.statusCode === 422, r.statusCode)

r = await call(cuenta, { method: 'POST', body: { ...ALTA, titular: { ...ALTA.titular, cargo: 'jefe' } } })
check('un cargo que no está en la lista → 422', r.statusCode === 422, r.statusCode)

r = await call(cuenta, { method: 'POST', body: ALTA })
check('alta correcta → 201', r.statusCode === 201, JSON.stringify(r.body).slice(0, 160))
const cookieCliente = cookieFrom(r)
check('la sesión del cliente es HttpOnly', String(r.getHeader('set-cookie')).includes('HttpOnly'))
check('el correo se normaliza', r.body.cliente?.contacto?.email === 'ana@joyeria.example', r.body.cliente?.contacto?.email)
check('la solicitud nace sin enviar', r.body.cliente?.enviadoEn === null, r.body.cliente?.enviadoEn)
check('guarda el titular real y la declaración de cargo público',
  r.body.cliente?.titularReal?.personas?.[0]?.porcentaje === 60 && r.body.cliente?.prp?.es === false,
  JSON.stringify([r.body.cliente?.titularReal, r.body.cliente?.prp]))
const clienteId = r.body.cliente.id

r = await call(cuenta, { method: 'POST', body: { ...ALTA, empresa: { ...ALTA.empresa, cif: 'B87654321' } } })
check('mismo correo → 409', r.statusCode === 409, r.statusCode)
r = await call(cuenta, { method: 'POST', body: { ...ALTA, contacto: { ...ALTA.contacto, email: 'otra@joyeria.example' } } })
check('mismo CIF → 409', r.statusCode === 409, r.statusCode)

r = await call(cuenta, { method: 'GET', cookie: cookieCliente })
check('el cliente ve su expediente', r.body.cliente?.empresa?.cif === 'B12345678', JSON.stringify(r.body).slice(0, 120))
check('el expediente no lleva la contraseña', !JSON.stringify(r.body).includes('scrypt'), 'aparece el hash')
check('el portal informa del almacén disponible', r.body.almacen === 'memoria', r.body.almacen)

r = await call(cuenta, { method: 'POST', body: { accion: 'entrar', email: 'ana@joyeria.example', password: 'mala' } })
check('contraseña incorrecta → 401', r.statusCode === 401, r.statusCode)
check('no se revela si la cuenta existe', r.body.error === 'Correo o contraseña incorrectos', r.body.error)

r = await call(cuenta, { method: 'POST', body: { accion: 'entrar', email: 'ana@joyeria.example', password: ALTA.password } })
check('entrar con la contraseña correcta → 200', r.statusCode === 200, r.statusCode)

// ─── 12.9. Portal y panel son dos mundos ────────────────────────────────────
r = await call(formulas, { method: 'GET', cookie: cookieCliente })
check('una sesión de cliente NO abre el panel', r.statusCode === 401, r.statusCode)
r = await call(cuenta, { method: 'GET', cookie })
check('una sesión del panel NO abre el portal', r.statusCode === 401, r.statusCode)
r = await call(clientesAdmin, { method: 'GET', cookie: cookieCliente })
check('un cliente no puede listar clientes', r.statusCode === 401, r.statusCode)

// ─── 12.10. Documentos ──────────────────────────────────────────────────────
r = await call(docsPortal, { method: 'POST', body: { accion: 'local', base64: PNG, nombre: 'cif.png', tipo: 'image/png', etiqueta: 'CIF' } })
check('subir documento sin sesión → 401', r.statusCode === 401, r.statusCode)

r = await call(docsPortal, {
  method: 'POST', cookie: cookieCliente,
  body: { accion: 'local', base64: NO_ES_IMAGEN, nombre: 'trampa.png', tipo: 'image/png', etiqueta: 'Trampa' },
})
check('un archivo que no es lo que dice → 422', r.statusCode === 422, r.statusCode)

r = await call(docsPortal, {
  method: 'POST', cookie: cookieCliente,
  body: { accion: 'local', base64: PNG, nombre: 'cif.png', tipo: 'image/png', etiqueta: '  CIF de la empresa  ' },
})
check('subir un PNG → 200', r.statusCode === 200, JSON.stringify(r.body).slice(0, 140))
check('el documento queda en el expediente', r.body.cliente?.documentos?.length === 1, r.body.cliente?.documentos?.length)
check('la etiqueta se limpia', r.body.cliente?.documentos?.[0]?.etiqueta === 'CIF de la empresa', r.body.cliente?.documentos?.[0]?.etiqueta)
const docId = r.body.cliente.documentos[0].id

r = await call(docsPortal, {
  method: 'POST', cookie: cookieCliente,
  body: { accion: 'local', base64: PDF, nombre: 'escritura.pdf', tipo: 'application/pdf', etiqueta: 'Escritura' },
})
check('subir un PDF → 200', r.statusCode === 200, r.statusCode)

r = await call(docsPortal, { method: 'POST', cookie: cookieCliente, body: { accion: 'etiqueta', id: docId, etiqueta: 'CIF actualizado' } })
check('renombrar la etiqueta → 200', r.body.cliente?.documentos?.find(d => d.id === docId)?.etiqueta === 'CIF actualizado', r.statusCode)

for (let i = 0; i < 8; i++) {
  await call(docsPortal, { method: 'POST', cookie: cookieCliente, body: { accion: 'local', base64: PNG, nombre: `extra${i}.png`, tipo: 'image/png', etiqueta: `Extra ${i}` } })
}
r = await call(docsPortal, { method: 'POST', cookie: cookieCliente, body: { accion: 'local', base64: PNG, nombre: 'once.png', tipo: 'image/png', etiqueta: 'De más' } })
check('el documento número once → 409', r.statusCode === 409, r.statusCode)

r = await call(docsPortal, { method: 'DELETE', cookie: cookieCliente, body: { id: docId } })
check('quitar un documento → 200', r.body.cliente?.documentos?.length === 9, r.body.cliente?.documentos?.length)

// ─── 12.11. Enviar a revisión ───────────────────────────────────────────────
r = await call(cuenta, { method: 'POST', cookie: cookieCliente, body: { accion: 'enviar' } })
check('enviar a revisión → 200', r.statusCode === 200, JSON.stringify(r.body).slice(0, 120))
check('queda constancia de cuándo se envió', Boolean(r.body.cliente?.enviadoEn), r.body.cliente?.enviadoEn)

// ─── 12.12. Revisión desde el panel ─────────────────────────────────────────
r = await call(clientesAdmin, { method: 'GET' })
check('la lista de clientes sin sesión → 401', r.statusCode === 401, r.statusCode)

r = await call(clientesAdmin, { method: 'GET', cookie })
check('la solicitud aparece en la cola', r.body.clientes?.some(c => c.id === clienteId), JSON.stringify(r.body).slice(0, 140))
check('la cola cuenta las pendientes', r.body.pendientes >= 1, r.body.pendientes)

r = await call(clientesAdmin, { method: 'GET', cookie, url: `?id=${clienteId}` })
check('la ficha completa se abre', r.body.cliente?.id === clienteId, r.statusCode)
check('la ficha no expone la contraseña', r.body.cliente?.password === undefined, 'viene el hash')

r = await call(clientesAdmin, { method: 'PUT', cookie, body: { id: clienteId, accion: 'rechazar' } })
check('rechazar sin motivo → 422', r.statusCode === 422, r.statusCode)

r = await call(clientesAdmin, { method: 'PUT', cookie, body: { id: clienteId, accion: 'documentacion', nota: 'Falta el certificado bancario' }, origin: null })
check('decidir sin Origin → 403', r.statusCode === 403, r.statusCode)

r = await call(clientesAdmin, { method: 'PUT', cookie, body: { id: clienteId, accion: 'documentacion', nota: 'Falta el certificado bancario' } })
check('pedir documentación → 200', r.body.cliente?.estado === 'documentacion', r.statusCode)

r = await call(cuenta, { method: 'GET', cookie: cookieCliente })
check('el cliente lee la nota tal cual', r.body.cliente?.nota === 'Falta el certificado bancario', r.body.cliente?.nota)

r = await call(clientesAdmin, {
  method: 'PUT', cookie,
  body: { id: clienteId, accion: 'aprobar', limites: { porCierre: 8000, reservaMinutos: 60 } },
})
check('aprobar → 200', r.body.cliente?.estado === 'aprobado', r.statusCode)
check('se guardan los límites de la ficha', r.body.cliente?.limites?.porCierre === 8000, JSON.stringify(r.body.cliente?.limites))
check('la reserva en minutos ya no existe: se ignora', r.body.cliente?.limites?.reservaMinutos === undefined, JSON.stringify(r.body.cliente?.limites))
check('la decisión queda firmada', r.body.cliente?.historial?.[0]?.por === 'miguel', JSON.stringify(r.body.cliente?.historial?.[0]))

r = await call(docsPortal, { method: 'POST', cookie: cookieCliente, body: { accion: 'local', base64: PNG, nombre: 'tarde.png', tipo: 'image/png', etiqueta: 'Tarde' } })
check('un expediente aprobado ya no se toca → 409', r.statusCode === 409, r.statusCode)

// ─── 12.13. Cierres ─────────────────────────────────────────────────────────
// El cliente de las pruebas anteriores ya está aprobado con reserva de 60 min.
// Los cierres nacen desactivados: el gerente los activa antes de nada.

r = await call(cierres, { method: 'PUT', cookie, body: { accion: 'interruptor', activos: true } })
check('el gerente activa los cierres', r.statusCode === 200 && r.body.interruptor?.activos === true, JSON.stringify(r.body))

r = await call(formulas, { method: 'GET', cookie })
const LEY_ORO = r.body.gold[0].key
const LEY_PLATA = r.body.silver[0].key

r = await call(cierres, { method: 'POST', body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: LEY_ORO, gramos: 100 }] } })
check('pedir un cierre sin sesión → 401', r.statusCode === 401, r.statusCode)

r = await call(cierres, {
  method: 'POST', cookie: cookieCliente,
  body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: LEY_ORO, gramos: 100 }] }, origin: null,
})
check('pedir un cierre sin Origin → 403', r.statusCode === 403, r.statusCode)

r = await call(cierres, { method: 'POST', cookie: cookieCliente, body: { modalidad: 'cierre', lineas: [] } })
check('un lote vacío → 422', r.statusCode === 422, r.statusCode)

r = await call(cierres, {
  method: 'POST', cookie: cookieCliente,
  body: { modalidad: 'cierre', lineas: [{ metal: 'oro', key: LEY_ORO, gramos: 100 }] },
})
check('un metal inventado → 422', r.statusCode === 422, r.statusCode)

r = await call(cierres, {
  method: 'POST', cookie: cookieCliente,
  body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: LEY_ORO, gramos: -5 }] },
})
check('gramos negativos → 422', r.statusCode === 422, r.statusCode)

r = await call(cierres, {
  method: 'POST', cookie: cookieCliente,
  body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: 'no_existe', gramos: 10 }] },
})
check('una ley que no está en la tabla → 422', r.statusCode === 422, r.statusCode)

// El precio lo pone el servidor: lo que mande el navegador da igual.
r = await call(cierres, {
  method: 'POST', cookie: cookieCliente,
  body: {
    modalidad: 'cierre',
    lineas: [
      { metal: 'gold', key: LEY_ORO, gramos: 100, precioGramo: 999999, importe: 1 },
      { metal: 'silver', key: LEY_PLATA, gramos: 250 },
    ],
  },
})
check('pedir un cierre → 201', r.statusCode === 201, JSON.stringify(r.body).slice(0, 200))
const deLaTienda = r.body.cierre
check('la referencia tiene forma de referencia (CIE26-1w)', /^CIE\d{2}-[1-9]\d*w$/.test(deLaTienda?.ref || ''), deLaTienda?.ref)
check('el precio que mande el cliente se ignora', deLaTienda.lineas[0].precioGramo !== 999999, deLaTienda.lineas[0].precioGramo)
check('a la tienda no le llega ningún importe',
  deLaTienda.total === undefined && deLaTienda.lineas.every(l => l.importe === undefined), JSON.stringify(deLaTienda.lineas[0]))
check('pero sí el precio por gramo', deLaTienda.lineas.every(l => Number.isFinite(l.precioGramo)), JSON.stringify(deLaTienda.lineas))

// Los importes se miran donde se ven: en la ficha de TQM.
r = await call(cierres, { method: 'GET', cookie, url: `?ref=${deLaTienda.ref}` })
const cierre = r.body.cierre
check('el importe se recalcula en el servidor',
  Math.abs(cierre.lineas[0].importe - 100 * cierre.lineas[0].precioGramo) < 0.01,
  `${cierre.lineas[0].importe} vs ${100 * cierre.lineas[0].precioGramo}`)
check('el total es la suma de los importes',
  Math.abs(cierre.total - (cierre.lineas[0].importe + cierre.lineas[1].importe)) < 0.01, cierre.total)
check('queda congelada la cotización', cierre.fixing?.gold === 3400, JSON.stringify(cierre.fixing))
check('nace pendiente de confirmar', cierre.estado === 'pendiente', cierre.estado)
check('la solicitud no lleva caducidad', cierre.reservaMinutos === undefined && cierre.expiraEn === undefined && cierre.vencido === undefined, JSON.stringify(cierre).slice(0, 120))
check('al cliente no se le devuelve su IP', cierre.ip === undefined, 'viene la IP')

// ─── 12.14. Cada uno ve lo suyo ─────────────────────────────────────────────
r = await call(cierres, { method: 'GET', cookie: cookieCliente })
check('el cliente ve sus cierres', r.body.cierres?.length === 1, r.body.cierres?.length)
check('y en su lista tampoco hay totales', r.body.cierres?.every(c => c.total === undefined), JSON.stringify(r.body.cierres?.[0]))

r = await call(cierres, { method: 'GET', cookie })
check('TQM ve la bandeja', r.body.cierres?.some(c => c.ref === cierre.ref), JSON.stringify(r.body).slice(0, 140))
check('la bandeja cuenta los pendientes', r.body.pendientes >= 1, r.body.pendientes)

// Un segundo cliente no puede ver el cierre del primero.
const OTRA = {
  accion: 'alta',
  empresa: {
    razonSocial: 'Oro Sur SL', cif: 'B10101010', nombreComercial: '',
    direccion: 'Avenida de los Reyes 3', poblacion: 'Arona',
    provincia: 'Santa Cruz de Tenerife', cp: '38640', iae: '',
  },
  contacto: { persona: 'Luis Ramos', telefono: '922333444', telefonoTienda: '', email: 'luis@orosur.example' },
  titular: { nombre: 'Luis Ramos', dni: '11223344X', cargo: 'apoderado' },
  titularReal: { ninguno: true },
  prp: { es: false },
  cobro: { iban: 'ES9121000418450200051332' },
  password: 'otra-clave-larga-2026',
  condiciones: true,
  privacidad: true,
}
r = await call(cuenta, { method: 'POST', body: OTRA })
const cookieOtra = cookieFrom(r)
r = await call(cierres, { method: 'GET', cookie: cookieOtra, url: `?ref=${cierre.ref}` })
check('otro cliente no puede abrir un cierre ajeno → 404', r.statusCode === 404, r.statusCode)
r = await call(cierres, { method: 'GET', cookie: cookieOtra })
check('otro cliente no ve cierres que no son suyos', (r.body.cierres || []).length === 0, r.body.cierres?.length)

r = await call(cierres, {
  method: 'POST', cookie: cookieOtra,
  body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: LEY_ORO, gramos: 10 }] },
})
check('un cliente sin aprobar no puede cerrar → 403', r.statusCode === 403, r.statusCode)
r = await call(cierres, { method: 'GET', cookie: cookieOtra, url: '?vista=tarifa' })
check('ni ver la tarifa para cerrar → 403', r.statusCode === 403, r.statusCode)

// ─── 12.15. Confirmar y rechazar ────────────────────────────────────────────
r = await call(cierres, { method: 'PUT', cookie: cookieCliente, body: { ref: cierre.ref, accion: 'confirmar' } })
check('un cliente no puede confirmar su propio cierre → 403', r.statusCode === 403, r.statusCode)

r = await call(cierres, { method: 'PUT', cookie, body: { ref: cierre.ref, accion: 'rechazar' } })
check('rechazar sin motivo → 422', r.statusCode === 422, r.statusCode)

r = await call(cierres, {
  method: 'PUT', cookie,
  body: { ref: cierre.ref, accion: 'confirmar', totalVisto: cierre.total + 100 },
})
check('confirmar un total distinto del que se ve → 409', r.statusCode === 409, r.statusCode)

r = await call(cierres, {
  method: 'PUT', cookie,
  body: { ref: cierre.ref, accion: 'confirmar', totalVisto: cierre.total },
})
check('confirmar → 200', r.body.cierre?.estado === 'confirmado', r.statusCode)
check('la confirmación queda firmada', r.body.cierre?.decididoPor === 'miguel', r.body.cierre?.decididoPor)

r = await call(cierres, { method: 'PUT', cookie, body: { ref: cierre.ref, accion: 'confirmar' } })
check('no se confirma dos veces → 409', r.statusCode === 409, r.statusCode)

r = await call(cierres, { method: 'DELETE', cookie: cookieCliente, body: { ref: cierre.ref } })
check('la tienda ya no puede anular → 405', r.statusCode === 405, r.statusCode)

// ─── 12.16. La reserva no caduca ────────────────────────────────────────────
// Aunque pase el tiempo y se mueva el mercado, se confirma al precio de la
// solicitud. Es política de la casa.
r = await call(cierres, {
  method: 'POST', cookie: cookieCliente,
  body: { modalidad: 'cierre', lineas: [{ metal: 'gold', key: LEY_ORO, gramos: 50 }] },
})
const antiguo = r.body.cierre
const totalAntes = (await call(cierres, { method: 'GET', cookie, url: `?ref=${antiguo.ref}` })).body.cierre.total

// Un cierre de antes llevaba fecha de caducidad; se le pone una ya pasada y se
// cambia el mercado, que es lo que antes obligaba a revalorizar.
const { getCierre, guardarCierre } = await import(`${BASE}/_lib/cierres.js`)
await guardarCierre({ ...(await getCierre(antiguo.ref)), expiraEn: new Date(Date.now() - 86400000).toISOString() })
await setMarketCache({ fixing: { gold: 3800, silver: 34 }, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() })

r = await call(cierres, { method: 'PUT', cookie, body: { ref: antiguo.ref, accion: 'confirmar', totalVisto: totalAntes } })
check('una solicitud de hace un día se confirma → 200', r.body.cierre?.estado === 'confirmado', `${r.statusCode} ${JSON.stringify(r.body).slice(0, 120)}`)
check('al precio de la solicitud, no al del mercado de ahora', r.body.cierre?.total === totalAntes && r.body.cierre?.fixing?.gold === 3400, `${totalAntes} → ${r.body.cierre?.total}`)
check('y sin rastro de la caducidad', r.body.cierre?.expiraEn === undefined && r.body.cierre?.revalorizado === undefined, JSON.stringify(r.body.cierre).slice(0, 120))

// ─── 12.17. La tienda no anula ──────────────────────────────────────────────
r = await call(cierres, {
  method: 'POST', cookie: cookieCliente,
  body: { modalidad: 'cierre', lineas: [{ metal: 'silver', key: LEY_PLATA, gramos: 1000 }] },
})
const pendiente = r.body.cierre
r = await call(cierres, { method: 'DELETE', cookie: cookieOtra, body: { ref: pendiente.ref } })
check('nadie anula desde el portal, ni lo de otro → 405', r.statusCode === 405, r.statusCode)
r = await call(cierres, { method: 'DELETE', cookie: cookieCliente, body: { ref: pendiente.ref } })
check('ni lo propio → 405', r.statusCode === 405, r.statusCode)
r = await call(cierres, { method: 'GET', cookie: cookieCliente, url: `?ref=${pendiente.ref}` })
check('y la solicitud sigue pendiente', r.body.cierre?.estado === 'pendiente', r.body.cierre?.estado)

// ─── 13. Fuerza bruta ────────────────────────────────────────────────────────
let blocked = false
let intentos = 0
for (let i = 0; i < 30; i++) {
  intentos++
  const attempt = await call(login, { method: 'POST', body: { username: 'miguel', password: `intento${i}` } })
  if (attempt.statusCode === 429) { blocked = true; break }
}
check('muchos intentos fallidos se bloquean → 429', blocked, `${intentos} intentos`)
check('el margen es amplio (no bloquea por unos pocos errores)', intentos > 10, `${intentos} intentos`)

// ─── 14. Cierre de sesión ────────────────────────────────────────────────────
r = await call(session, { method: 'GET', cookie })
check('la sesión sigue viva antes de salir', r.statusCode === 200, r.statusCode)
r = await call(logout, { method: 'POST', cookie })
check('logout → 200', r.statusCode === 200, r.statusCode)
check('la cookie se borra', String(r.getHeader('set-cookie')).includes('Max-Age=0'))
r = await call(session, { method: 'GET', cookie })
check('la sesión ya no vale tras salir', r.statusCode === 401, r.statusCode)

// ─── 15. Retirar la cuenta invalida las sesiones abiertas ────────────────────
process.env.ADMIN_USERS = JSON.stringify([{ username: 'miguel', name: 'Miguel', password: hashPassword(PASSWORD) }])
// Se vacía el almacén: tras la fuerza bruta, la cuenta y la IP quedaron frenadas.
store.clear(); expiry.clear()
r = await call(login, { method: 'POST', body: { username: 'miguel', password: PASSWORD } })
const cookie2 = cookieFrom(r)
check('nueva sesión creada', r.statusCode === 200, r.statusCode)
process.env.ADMIN_USERS = '[]' // se retira la cuenta
r = await call(session, { method: 'GET', cookie: cookie2 })
check('quitar la cuenta corta la sesión abierta al instante', r.statusCode === 401, r.statusCode)

// ─── 16. Dos papeles: gerente (todo) y administración (cierres y clientes) ───
store.clear(); expiry.clear()
process.env.ADMIN_USERS = JSON.stringify([
  { username: 'miguel', name: 'Miguel', password: hashPassword(PASSWORD) },
  { username: 'ana', name: 'Ana', password: hashPassword(PASSWORD), rol: 'administracion' },
  { username: 'raro', name: 'Raro', password: hashPassword(PASSWORD), rol: 'jefe' },
  // Los nombres de antes no valen: un papel que no existe no da acceso.
  { username: 'viejo', name: 'Viejo', password: hashPassword(PASSWORD), rol: 'tramitador' },
  { username: 'antiguo', name: 'Antiguo', password: hashPassword(PASSWORD), rol: 'admin' },
])
r = await call(login, { method: 'POST', body: { username: 'ana', password: PASSWORD } })
check('la cuenta de administración entra', r.statusCode === 200, r.statusCode)
check('el acceso dice su papel', r.body?.user?.rol === 'administracion', JSON.stringify(r.body))
const cookieAdministracion = cookieFrom(r)

r = await call(session, { method: 'GET', cookie: cookieAdministracion })
check('la sesión dice su papel', r.body?.user?.rol === 'administracion', JSON.stringify(r.body))

r = await call(formulas, { method: 'GET', cookie: cookieAdministracion })
check('administración no lee fórmulas → 403', r.statusCode === 403, r.statusCode)
check('el 403 no deja ver ningún factor', !JSON.stringify(r.body).includes('f1'), JSON.stringify(r.body))
r = await call(formulas, { method: 'PUT', cookie: cookieAdministracion, body: valid })
check('administración no publica fórmulas → 403', r.statusCode === 403, r.statusCode)
r = await call(history, { method: 'GET', cookie: cookieAdministracion })
check('administración no ve el historial → 403', r.statusCode === 403, r.statusCode)
r = await call(scenarios, { method: 'GET', cookie: cookieAdministracion })
check('administración no ve los escenarios → 403', r.statusCode === 403, r.statusCode)
r = await call(scenarios, { method: 'PUT', cookie: cookieAdministracion, body: { name: 'Intruso', snapshot } })
check('administración no guarda escenarios → 403', r.statusCode === 403, r.statusCode)
r = await call(seriesEndpoint, { method: 'GET', cookie: cookieAdministracion })
check('administración no ve la evolución → 403', r.statusCode === 403, r.statusCode)
r = await call(seriesEndpoint, { method: 'GET', cookie: cookieAdministracion, url: '?fecha=2026-11-03' })
check('administración no ve la media de un día → 403', r.statusCode === 403, r.statusCode)

r = await call(clientesAdmin, { method: 'GET', cookie: cookieAdministracion })
check('administración ve las altas de clientes', r.statusCode === 200, r.statusCode)
r = await call(cierres, { method: 'GET', cookie: cookieAdministracion })
check('administración ve los cierres', r.statusCode === 200, r.statusCode)
r = await call(cierres, { method: 'PUT', cookie: cookieAdministracion, body: { accion: 'interruptor', activos: false } })
check('administración no activa ni desactiva los cierres → 403', r.statusCode === 403, r.statusCode)
r = await call(cierres, { method: 'GET', cookie: cookieAdministracion, url: '?vista=horario' })
check('pero ve si están activados', r.statusCode === 200 && typeof r.body.interruptor?.activos === 'boolean', JSON.stringify(r.body))
r = await call(cierres, { method: 'GET', cookie: cookieAdministracion, url: '?vista=tarifa' })
check('administración lee la tarifa para ajustar cierres', r.statusCode === 200, r.statusCode)
check('la tarifa no lleva los factores de las fórmulas', !['f1', 'f2', 'f3'].some(k => k in (r.body?.gold?.[0] || {})), JSON.stringify(r.body?.gold?.[0]))

r = await call(login, { method: 'POST', body: { username: 'miguel', password: PASSWORD } })
check('sin rol, la cuenta es de gerente', r.body?.user?.rol === 'gerente', JSON.stringify(r.body))
const cookieGerente = cookieFrom(r)
r = await call(formulas, { method: 'GET', cookie: cookieGerente })
check('el gerente lee fórmulas', r.statusCode === 200, r.statusCode)
r = await call(history, { method: 'GET', cookie: cookieGerente })
check('el gerente ve el historial', r.statusCode === 200, r.statusCode)
r = await call(scenarios, { method: 'GET', cookie: cookieGerente })
check('el gerente ve los escenarios', r.statusCode === 200, r.statusCode)
r = await call(seriesEndpoint, { method: 'GET', cookie: cookieGerente })
check('el gerente ve la evolución', r.statusCode === 200, r.statusCode)
r = await call(clientesAdmin, { method: 'GET', cookie: cookieGerente })
check('el gerente ve las altas de clientes', r.statusCode === 200, r.statusCode)
r = await call(cierres, { method: 'GET', cookie: cookieGerente })
check('el gerente ve los cierres', r.statusCode === 200, r.statusCode)

r = await call(login, { method: 'POST', body: { username: 'raro', password: PASSWORD } })
check('un rol desconocido no da acceso', r.statusCode === 401, r.statusCode)
r = await call(login, { method: 'POST', body: { username: 'viejo', password: PASSWORD } })
check('el papel antiguo «tramitador» ya no da acceso', r.statusCode === 401, r.statusCode)
r = await call(login, { method: 'POST', body: { username: 'antiguo', password: PASSWORD } })
check('el papel antiguo «admin» ya no da acceso', r.statusCode === 401, r.statusCode)

// Cambiarle el papel a alguien vale desde su siguiente petición.
process.env.ADMIN_USERS = JSON.stringify([
  { username: 'ana', name: 'Ana', password: hashPassword(PASSWORD), rol: 'gerente' },
])
r = await call(formulas, { method: 'GET', cookie: cookieAdministracion })
check('pasar a gerente vale sin volver a entrar', r.statusCode === 200, r.statusCode)
process.env.ADMIN_USERS = JSON.stringify([
  { username: 'ana', name: 'Ana', password: hashPassword(PASSWORD), rol: 'administracion' },
])
r = await call(formulas, { method: 'GET', cookie: cookieAdministracion })
check('volver a administración también, al siguiente clic', r.statusCode === 403, r.statusCode)

// Modo sencillo: el gerente por ADMIN_USER y administración aparte.
store.clear(); expiry.clear()
process.env.ADMIN_USER = 'miguel'
process.env.ADMIN_PASSWORD = 'clave-del-gerente-2026'
process.env.ADMINISTRACION_USER = 'Ana'
process.env.ADMINISTRACION_PASSWORD = 'clave-de-administracion-2026'
r = await call(login, { method: 'POST', body: { username: 'ana', password: 'clave-de-administracion-2026' } })
check('ADMINISTRACION_USER entra junto a ADMIN_USER', r.statusCode === 200 && r.body?.user?.rol === 'administracion', JSON.stringify(r.body))
r = await call(formulas, { method: 'GET', cookie: cookieFrom(r) })
check('ADMINISTRACION_USER tampoco lee fórmulas → 403', r.statusCode === 403, r.statusCode)
r = await call(login, { method: 'POST', body: { username: 'miguel', password: 'clave-del-gerente-2026' } })
check('ADMIN_USER es el gerente', r.body?.user?.rol === 'gerente', JSON.stringify(r.body))

process.env.ADMINISTRACION_USER = 'miguel'
process.env.ADMINISTRACION_PASSWORD = 'otra-clave-cualquiera-2026'
r = await call(login, { method: 'POST', body: { username: 'miguel', password: 'otra-clave-cualquiera-2026' } })
check('ADMINISTRACION_USER no puede pisar al gerente', r.statusCode === 401, r.statusCode)

// Las variables de antes ya no crean ninguna cuenta.
delete process.env.ADMINISTRACION_USER
delete process.env.ADMINISTRACION_PASSWORD
process.env.TRAMITADOR_USER = 'pepe'
process.env.TRAMITADOR_PASSWORD = 'clave-de-antes-2026'
r = await call(login, { method: 'POST', body: { username: 'pepe', password: 'clave-de-antes-2026' } })
check('TRAMITADOR_USER ya no crea ninguna cuenta', r.statusCode === 401, r.statusCode)
for (const k of ['ADMIN_USER', 'ADMIN_PASSWORD', 'ADMINISTRACION_USER', 'ADMINISTRACION_PASSWORD', 'TRAMITADOR_USER', 'TRAMITADOR_PASSWORD']) delete process.env[k]

// ─── 17. La consulta al mercado: un turno, espera tras un fallo y CDN ────────
// GoldAPI se sustituye por un doble que cuenta las llamadas; el resto de
// peticiones (el Redis simulado) siguen su camino.
store.clear(); expiry.clear()
const { resolveMarket } = await import(`${BASE}/_lib/market.js`)
const fetchReal = globalThis.fetch
let llamadasMercado = 0
let mercadoCaido = false
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith('https://www.goldapi.io/')) return fetchReal(url, options)
  llamadasMercado++
  await new Promise(r => setTimeout(r, 30))
  if (mercadoCaido) return new Response('{}', { status: 500 })
  return new Response(JSON.stringify({ price: 3500, chp: 0.4 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
process.env.GOLDAPI_KEY = 'clave-de-prueba'
const vencida = () => setMarketCache({ fixing: { gold: 3400, silver: 34 }, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() - 120_000 })

await vencida()
const aLaVez = await Promise.all([resolveMarket(60), resolveMarket(60), resolveMarket(60)])
check('tres peticiones a la vez consultan el mercado una sola vez (oro y plata)', llamadasMercado === 2, llamadasMercado)
check('la que se lleva el turno trae la cotización nueva', aLaVez.filter(m => m.fixing.gold === 3500 && !m.stale).length === 1, JSON.stringify(aLaVez.map(m => [m.fixing.gold, m.stale])))
check('las demás sirven la vieja, marcada como retrasada', aLaVez.filter(m => m.fixing.gold === 3400 && m.stale).length === 2, JSON.stringify(aLaVez.map(m => [m.fixing.gold, m.stale])))
const despues = await resolveMarket(60)
check('después responde la caché, sin volver a consultar', llamadasMercado === 2 && despues.fixing.gold === 3500 && !despues.stale, `${llamadasMercado} ${JSON.stringify(despues.fixing)}`)

await vencida()
mercadoCaido = true
llamadasMercado = 0
const fallo = await resolveMarket(60)
check('si el mercado falla, último dato retrasado', fallo.stale && fallo.fixing.gold === 3400, JSON.stringify(fallo))
const trasFallo = await resolveMarket(60)
check('tras un fallo no se reintenta en la petición siguiente', llamadasMercado === 2 && trasFallo.stale, llamadasMercado)

r = await call(prices, { method: 'GET', origin: null })
let cacheCdn = String(r.getHeader('cache-control'))
check('con el dato retrasado la CDN lo guarda solo 5 s', /s-maxage=5\b/.test(cacheCdn), cacheCdn)

mercadoCaido = false
await setMarketCache({ fixing: { gold: 3500, silver: 35 }, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() - 48_000 })
r = await call(prices, { method: 'GET', origin: null })
cacheCdn = String(r.getHeader('cache-control'))
const sMaxAge = Number(/s-maxage=(\d+)/.exec(cacheCdn)?.[1])
check('la CDN guarda la respuesta lo que le queda a la cotización', r.body.stale === false && sMaxAge >= 11 && sMaxAge <= 12, cacheCdn)
check('sin stale-while-revalidate: la CDN no sirve una cotización ya renovada', !cacheCdn.includes('stale-while-revalidate'), cacheCdn)

await setMarketCache({ fixing: { gold: 3500, silver: 35 }, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() })
r = await call(prices, { method: 'GET', origin: null })
check('con la cotización recién consultada, el tope de 30 s', /s-maxage=30\b/.test(String(r.getHeader('cache-control'))), r.getHeader('cache-control'))

globalThis.fetch = fetchReal
delete process.env.GOLDAPI_KEY

// ─── 17. El freno de intentos: por IP y por cuenta ──────────────────────────
// 20 fallos por IP y 10 por cuenta, en 15 minutos. Entrar bien solo pone a cero
// el de la propia cuenta: alternar una cuenta propia ya no deja probar
// contraseñas de otra sin freno.
const { readRate: leerIntentos } = await import(`${BASE}/_lib/store.js`)
store.clear(); expiry.clear()
process.env.ADMIN_USERS = JSON.stringify([
  { username: 'miguel', name: 'Miguel', password: hashPassword(PASSWORD) },
  { username: 'ana', name: 'Ana', password: hashPassword(PASSWORD), rol: 'administracion' },
])
for (let i = 0; i < 10; i++) {
  await call(login, { method: 'POST', ip: `198.51.100.${i}`, body: { username: 'miguel', password: `mala${i}` } })
}
r = await call(login, { method: 'POST', ip: '198.51.100.200', body: { username: 'miguel', password: PASSWORD } })
check('10 fallos contra una cuenta, aunque sea desde IP distintas, la bloquean → 429',
  r.statusCode === 429 && /esta cuenta/.test(r.body?.error || ''), `${r.statusCode} ${JSON.stringify(r.body)}`)
check('y no entra ni con la contraseña buena', !String(r.getHeader('set-cookie') || '').includes('tqm_admin='))
r = await call(login, { method: 'POST', ip: '198.51.100.200', body: { username: 'ana', password: PASSWORD } })
check('otra cuenta desde la misma IP entra sin problema', r.statusCode === 200, r.statusCode)
for (let i = 0; i < 10; i++) {
  await call(login, { method: 'POST', ip: `198.51.100.${50 + i}`, body: { username: 'nadie', password: 'x' } })
}
r = await call(login, { method: 'POST', ip: '198.51.100.201', body: { username: 'nadie', password: 'x' } })
check('un usuario que no existe se bloquea igual: no sirve para saber quién existe',
  r.statusCode === 429 && /esta cuenta/.test(r.body?.error || ''), r.statusCode)

store.clear(); expiry.clear()
const IP_TRUCO = '192.0.2.77'
for (let i = 0; i < 5; i++) {
  await call(login, { method: 'POST', ip: IP_TRUCO, body: { username: 'ana', password: `mala${i}` } })
}
r = await call(login, { method: 'POST', ip: IP_TRUCO, body: { username: 'miguel', password: PASSWORD } })
check('entrar bien con otra cuenta funciona', r.statusCode === 200, r.statusCode)
check('pero no borra los fallos de la IP', (await leerIntentos(`login:ip:${IP_TRUCO}`)).count === 5,
  (await leerIntentos(`login:ip:${IP_TRUCO}`)).count)
for (let i = 0; i < 15; i++) {
  await call(login, { method: 'POST', ip: IP_TRUCO, body: { username: `otra${i}`, password: 'x' } })
}
r = await call(login, { method: 'POST', ip: IP_TRUCO, body: { username: 'miguel', password: PASSWORD } })
check('con 20 fallos desde la IP se frena la IP entera → 429', r.statusCode === 429 && !/esta cuenta/.test(r.body?.error || ''), r.statusCode)

// En el portal, lo mismo.
store.clear(); expiry.clear()
for (let i = 0; i < 10; i++) {
  await call(cuenta, { method: 'POST', ip: `198.51.100.${100 + i}`, body: { accion: 'entrar', email: 'nadie@ejemplo.test', password: 'mala-contrasena' } })
}
r = await call(cuenta, { method: 'POST', ip: '198.51.100.150', body: { accion: 'entrar', email: 'nadie@ejemplo.test', password: 'mala-contrasena' } })
check('portal: 10 fallos contra una cuenta la bloquean → 429', r.statusCode === 429 && /esta cuenta/.test(r.body?.error || ''), r.statusCode)
check('y se ofrece «He olvidado la contraseña»', /olvidado la contraseña/.test(r.body?.error || ''), r.body?.error)
r = await call(cuenta, { method: 'POST', ip: '198.51.100.150', body: { accion: 'olvide', email: 'nadie@ejemplo.test' } })
check('«He olvidado la contraseña» sigue funcionando', r.statusCode === 200, r.statusCode)

// ─── 18. Cerrar todas las sesiones del panel ────────────────────────────────
store.clear(); expiry.clear()
process.env.ADMIN_USERS = JSON.stringify([{ username: 'miguel', name: 'Miguel', password: hashPassword(PASSWORD) }])
const sesionA = cookieFrom(await call(login, { method: 'POST', body: { username: 'miguel', password: PASSWORD } }))
const sesionB = cookieFrom(await call(login, { method: 'POST', ip: '192.0.2.1', body: { username: 'miguel', password: PASSWORD } }))
r = await call(session, { method: 'GET', cookie: sesionA })
check('entrar dos veces con la misma contraseña no cierra la otra sesión', r.statusCode === 200, r.statusCode)

const NUEVA = 'otra-contrasena-larga-de-prueba-2026'
process.env.ADMIN_USERS = JSON.stringify([{ username: 'miguel', name: 'Miguel', password: hashPassword(NUEVA) }])
r = await call(login, { method: 'POST', ip: '192.0.2.2', body: { username: 'miguel', password: NUEVA } })
const sesionC = cookieFrom(r)
check('se entra con la contraseña nueva', r.statusCode === 200, r.statusCode)
r = await call(session, { method: 'GET', cookie: sesionA })
check('y las sesiones abiertas con la anterior se cierran', r.statusCode === 401, r.statusCode)
r = await call(session, { method: 'GET', cookie: sesionB })
check('todas', r.statusCode === 401, r.statusCode)
r = await call(session, { method: 'GET', cookie: sesionC })
check('la nueva sigue viva', r.statusCode === 200, r.statusCode)

const sesionD = cookieFrom(await call(login, { method: 'POST', ip: '192.0.2.3', body: { username: 'miguel', password: NUEVA } }))
r = await call(logout, { method: 'POST', cookie: sesionC, body: { todas: true } })
check('«Cerrar todas mis sesiones» → 200', r.statusCode === 200 && r.body?.todas === true, JSON.stringify(r.body))
r = await call(session, { method: 'GET', cookie: sesionD })
check('cierra también la abierta en otro navegador', r.statusCode === 401, r.statusCode)
r = await call(session, { method: 'GET', cookie: sesionC })
check('y la propia', r.statusCode === 401, r.statusCode)
r = await call(login, { method: 'POST', ip: '192.0.2.4', body: { username: 'miguel', password: NUEVA } })
check('después se puede volver a entrar', r.statusCode === 200, r.statusCode)

// ─── 19. Cookies y tamaño ───────────────────────────────────────────────────
r = await call(session, { method: 'GET', cookie: `ajena=%E0%A4%A; ${cookieFrom(r)}` })
check('una cookie ajena mal codificada no tumba la petición', r.statusCode === 200, r.statusCode)

// ─── 20. Formulario de contacto de la web y «Mensajes» del panel ────────────
store.clear(); expiry.clear()
process.env.ADMIN_USERS = JSON.stringify([
  { username: 'miguel', name: 'Miguel', password: hashPassword(PASSWORD) },
  { username: 'ana', name: 'Ana', password: hashPassword(PASSWORD), rol: 'administracion' },
])
const contacto = (extra = {}) => ({
  accion: 'contacto', nombre: 'Persona de Prueba', empresa: 'Joyería Ejemplo',
  telefono: '922 000 000', email: 'Prueba@Ejemplo.test', mensaje: 'Tengo unos 200 g\nde oro de 18k.',
  destino: 'contabilidad@tequierometales.com', privacidad: true, web: '', ...extra,
})

r = await call(cuenta, { method: 'POST', ip: '198.51.100.20', body: contacto({ privacidad: false }) })
check('contacto sin aceptar la privacidad → 422', r.statusCode === 422 && r.body?.details?.some(d => /privacidad/.test(d)), JSON.stringify(r.body))
r = await call(cuenta, { method: 'POST', ip: '198.51.100.20', body: contacto({ privacidad: 'true' }) })
check('la privacidad tiene que ser un sí de verdad, no un texto', r.statusCode === 422, r.statusCode)
r = await call(cuenta, { method: 'POST', ip: '198.51.100.20', body: contacto({ destino: 'alguien@ajeno.test' }) })
check('contacto a un buzón que no es de la web → 422', r.statusCode === 422 && r.body?.details?.includes('Destino no válido'), JSON.stringify(r.body))
r = await call(cuenta, { method: 'POST', ip: '198.51.100.20', body: contacto({ telefono: 'llámame', email: 'no-es-correo', nombre: 'A' }) })
check('teléfono, correo y nombre se revisan', r.statusCode === 422 && r.body?.details?.length === 3, JSON.stringify(r.body))
r = await call(cuenta, { method: 'POST', ip: '198.51.100.20', body: contacto(), origin: 'https://otra-web.test' })
check('contacto desde otra web → 403', r.statusCode === 403, r.statusCode)

r = await call(cuenta, { method: 'POST', ip: '198.51.100.21', body: contacto({ web: 'https://spam.test' }) })
check('el campo trampa relleno responde como si nada', r.statusCode === 200 && r.body?.ok === true, JSON.stringify(r.body))
check('pero no guarda nada', !store.has('tqm:mensajes:lista'), [...store.keys()].join(','))

r = await call(cuenta, { method: 'POST', ip: '198.51.100.22', body: contacto() })
check('contacto válido → 200', r.statusCode === 200 && r.body?.ok === true, JSON.stringify(r.body))
const claveMensaje = [...store.keys()].find(k => /^tqm:mensaje:msg_/.test(k))
check('el mensaje se guarda', Boolean(claveMensaje), [...store.keys()].join(','))
const ttlMensaje = (expiry.get(claveMensaje) - Date.now()) / 86400000
check('y caduca solo a los 6 meses', ttlMensaje > 182 && ttlMensaje <= 183, ttlMensaje)
const guardado = JSON.parse(store.get(claveMensaje))
check('con el correo en minúsculas y la privacidad aceptada', guardado.email === 'prueba@ejemplo.test' && guardado.privacidad?.version && guardado.privacidad?.ip === '198.51.100.22', JSON.stringify(guardado))
check('sin proveedor de correo, queda apuntado que el correo no salió', guardado.correo?.enviado === false, JSON.stringify(guardado.correo))

// El freno: 5 por hora desde la misma IP (los rechazados no cuentan).
for (let i = 0; i < 4; i++) await call(cuenta, { method: 'POST', ip: '198.51.100.22', body: contacto() })
r = await call(cuenta, { method: 'POST', ip: '198.51.100.22', body: contacto() })
check('el sexto mensaje en una hora desde la misma IP → 429', r.statusCode === 429 && /llámanos/.test(r.body?.error || ''), JSON.stringify(r.body))
r = await call(cuenta, { method: 'POST', ip: '198.51.100.23', body: contacto({ destino: 'herramientas@tequierometales.com', mensaje: '' }) })
check('otra IP sí puede, y el mensaje puede ir vacío', r.statusCode === 200, r.statusCode)

// El panel.
r = await call(clientesAdmin, { method: 'GET', url: '?vista=mensajes' })
check('los mensajes sin sesión → 401', r.statusCode === 401, r.statusCode)
const cookieAna = cookieFrom(await call(login, { method: 'POST', body: { username: 'ana', password: PASSWORD } }))
r = await call(clientesAdmin, { method: 'GET', cookie: cookieAna, url: '?vista=mensajes' })
check('administración ve los mensajes', r.statusCode === 200 && r.body?.mensajes?.length === 6, JSON.stringify(r.body).slice(0, 200))
check('6 pendientes y se conservan 183 días', r.body?.pendientes === 6 && r.body?.conservarDias === 183, JSON.stringify(r.body).slice(0, 200))
const fechas = (r.body?.mensajes || []).map(m => new Date(m.creadoEn).getTime())
check('del más reciente al más antiguo', fechas.every((t, i) => i === 0 || fechas[i - 1] >= t), fechas.join(','))
check('la lista no lleva la IP ni el texto entero', !JSON.stringify(r.body).includes('198.51.100') && !('mensaje' in (r.body?.mensajes?.[0] || {})), JSON.stringify(r.body?.mensajes?.[0]))
const idMensaje = r.body?.mensajes?.find(m => m.destino === 'contabilidad@tequierometales.com')?.id
r = await call(clientesAdmin, { method: 'GET', cookie: cookieAna, url: '?vista=otra' })
check('una vista que no existe → 400', r.statusCode === 400, r.statusCode)

r = await call(clientesAdmin, { method: 'GET', cookie: cookieAna, url: `?mensaje=${idMensaje}` })
check('se abre un mensaje con su texto', r.statusCode === 200 && r.body?.mensaje?.mensaje === 'Tengo unos 200 g\nde oro de 18k.', JSON.stringify(r.body))
check('la privacidad se ve sin la IP', r.body?.mensaje?.privacidad?.aceptadoEn && !('ip' in r.body.mensaje.privacidad), JSON.stringify(r.body?.mensaje?.privacidad))
r = await call(clientesAdmin, { method: 'GET', cookie: cookieAna, url: '?mensaje=msg_noexiste' })
check('un mensaje que no está → 404', r.statusCode === 404, r.statusCode)

const ttlAntes = expiry.get(`tqm:mensaje:${idMensaje}`)
r = await call(clientesAdmin, { method: 'PUT', cookie: cookieAna, body: { accion: 'mensaje', id: idMensaje, atendido: 'si' } })
check('marcar sin decir sí o no → 422', r.statusCode === 422, r.statusCode)
r = await call(clientesAdmin, { method: 'PUT', cookie: cookieAna, body: { accion: 'mensaje', id: idMensaje, atendido: true }, origin: null })
check('marcar sin Origin → 403', r.statusCode === 403, r.statusCode)
r = await call(clientesAdmin, { method: 'PUT', cookie: cookieAna, body: { accion: 'mensaje', id: idMensaje, atendido: true } })
check('marcar como atendido → 200', r.statusCode === 200 && r.body?.mensaje?.atendido === true && r.body?.mensaje?.atendidoPor === 'ana', JSON.stringify(r.body))
check('marcarlo no le alarga la vida', Math.abs(expiry.get(`tqm:mensaje:${idMensaje}`) - ttlAntes) < 5000, expiry.get(`tqm:mensaje:${idMensaje}`) - ttlAntes)
r = await call(clientesAdmin, { method: 'GET', cookie: cookieAna, url: '?vista=mensajes' })
check('y la lista baja a 5 pendientes', r.body?.pendientes === 5 && r.body?.mensajes?.find(m => m.id === idMensaje)?.atendido === true, JSON.stringify(r.body).slice(0, 200))

const cookieMiguel = cookieFrom(await call(login, { method: 'POST', body: { username: 'miguel', password: PASSWORD } }))
r = await call(clientesAdmin, { method: 'PUT', cookie: cookieMiguel, body: { accion: 'mensaje', id: idMensaje, atendido: false } })
check('el gerente también lo ve y lo devuelve a pendiente', r.statusCode === 200 && r.body?.mensaje?.atendido === false && r.body?.mensaje?.atendidoPor === null, JSON.stringify(r.body))
r = await call(clientesAdmin, { method: 'PUT', cookie: cookieMiguel, body: { accion: 'mensaje', id: 'msg_noexiste', atendido: true } })
check('marcar uno que no está → 404', r.statusCode === 404, r.statusCode)

// Lo caducado desaparece de la lista aunque la lista siga.
const lista = JSON.parse(store.get('tqm:mensajes:lista'))
lista[0].creadoEn = new Date(Date.now() - 184 * 86400000).toISOString()
store.set('tqm:mensajes:lista', JSON.stringify(lista))
r = await call(clientesAdmin, { method: 'GET', cookie: cookieMiguel, url: '?vista=mensajes' })
check('un mensaje de hace más de 6 meses ya no sale', r.body?.mensajes?.length === 5, r.body?.mensajes?.length)

// ─── 21. Los enlaces de los correos no salen de la petición (SEC-11) ────────
// Una petición con la dirección falseada (Host y Origin de otra web, que
// cuadran entre sí) pide recuperar la clave de una tienda. El correo tiene que
// salir con el enlace en la dirección oficial. Resend se simula: no sale nada.
store.clear(); expiry.clear()
const fetchSinCorreo = globalThis.fetch
const correosEnviados = []
globalThis.fetch = async (url, opciones) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    correosEnviados.push(JSON.parse(opciones.body))
    return new Response(JSON.stringify({ id: 'correo-de-prueba' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return fetchSinCorreo(url, opciones)
}
process.env.RESEND_API_KEY = 're_prueba_sintetica'
process.env.CORREO_DESDE = 'Pruebas <avisos@example.test>'
r = await call(cuenta, { method: 'POST', body: { accion: 'demo', email: 'tienda-sec11@example.test', password: 'Ejemplo-sintetico-2026' } })
check('hay una tienda de prueba', r.statusCode === 200, JSON.stringify(r.body))
process.env.VERCEL_ENV = 'production'
r = await call(cuenta, {
  method: 'POST', host: 'web-falsa.example', origin: 'https://web-falsa.example', ip: '198.51.100.60',
  body: { accion: 'olvide', email: 'tienda-sec11@example.test' },
})
check('pedir la clave con la dirección falseada responde como siempre', r.statusCode === 200, r.statusCode)
const enlaceClave = String(correosEnviados.at(-1)?.text || '').match(/https?:\/\/\S+\/portal\/\?clave=\S+/)?.[0] || ''
check('el correo sale', correosEnviados.length === 1, correosEnviados.length)
check('con el enlace en la dirección oficial', enlaceClave.startsWith('https://www.tequierometales.es/portal/?clave='), enlaceClave)
check('y sin rastro de la dirección falseada', !JSON.stringify(correosEnviados).includes('web-falsa.example'), JSON.stringify(correosEnviados).slice(0, 200))
delete process.env.VERCEL_ENV
delete process.env.RESEND_API_KEY
delete process.env.CORREO_DESDE
globalThis.fetch = fetchSinCorreo

server.close()
console.log(fails === 0 ? '\nTodas las comprobaciones de extremo a extremo pasan.' : `\n${fails} COMPROBACIONES FALLIDAS`)
process.exit(fails === 0 ? 0 : 1)
