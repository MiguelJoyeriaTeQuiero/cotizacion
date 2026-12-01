import { randomToken, sha256, hashPassword, verifyPassword } from './crypto.js'
import { putSession, readSessionRecord, touchSession, deleteSession, redis } from './store.js'
import { json, parseCookies, serializeCookie, clientIp } from './http.js'

export const COOKIE_NAME = 'tqm_admin'

// Caducidad absoluta: aunque se esté trabajando, a las 12 h hay que volver a
// identificarse. Caducidad por inactividad: 45 min sin tocar el panel.
const ABSOLUTE_TTL = 12 * 60 * 60
const IDLE_TTL = 45 * 60

/**
 * Cuentas con acceso al panel. Se leen de variables de entorno (y no de la base
 * de datos) para que ni siquiera alguien con acceso a Redis pueda añadirse una
 * cuenta. Hay dos formas de definirlas, por orden de prioridad:
 *
 * 1. Modo sencillo — una sola cuenta, sin JSON ni scripts:
 *
 *      ADMIN_USER=miguel
 *      ADMIN_PASSWORD=la-contraseña-que-quieras
 *      ADMIN_NAME=Miguel            (opcional, solo el nombre que se muestra)
 *
 * 2. Varias cuentas — array JSON en ADMIN_USERS. El campo `password` acepta
 *    tanto texto plano como un hash `scrypt$...` de `npm run credenciales`:
 *
 *      [{"username":"miguel","name":"Miguel","password":"..."}]
 *
 * Cada cuenta tiene un papel (`rol`). Sin indicarlo es `gerente`, que lo ve
 * todo. `administracion` atiende el día a día: solo los cierres y los clientes;
 * ni ve ni toca las fórmulas, el simulador, los escenarios, el historial, la
 * evolución ni las opciones. Un papel desconocido no da acceso: la cuenta se
 * descarta.
 *
 *      [{"username":"ana","name":"Ana","password":"...","rol":"administracion"}]
 *
 * ADMIN_USER es, por historia, la cuenta del gerente. Para no tener que pasar a
 * JSON solo por esto, la de administración también se puede dar con
 * ADMINISTRACION_USER y ADMINISTRACION_PASSWORD (y ADMINISTRACION_NAME), junto a
 * cualquiera de los dos modos.
 *
 * Sin nada configurado y ejecutando en el propio ordenador se activa una cuenta
 * de desarrollo (admin / admin, gerente) para poder abrir el panel. En Vercel
 * ese atajo nunca se aplica: sin variables no hay acceso.
 */
export const ROLES = ['gerente', 'administracion']

const DEV_USER = { username: 'admin', name: 'Gerente', password: 'admin' }
const isLocalDev = !process.env.VERCEL && process.env.NODE_ENV !== 'production'

function normalize(user) {
  const rol = user.rol ?? 'gerente'
  if (!ROLES.includes(rol)) {
    console.error(`[auth] La cuenta «${String(user.username).trim()}» tiene un rol desconocido: no tendrá acceso`)
    return null
  }
  return {
    username: String(user.username).trim().toLowerCase(),
    name: typeof user.name === 'string' && user.name.trim() ? user.name.trim() : String(user.username).trim(),
    password: String(user.password),
    rol,
  }
}

function cuentasConfiguradas() {
  const simpleUser = String(process.env.ADMIN_USER ?? '').trim()
  const simplePassword = String(process.env.ADMIN_PASSWORD ?? '')
  if (simpleUser && simplePassword) {
    return [normalize({
      username: simpleUser,
      name: process.env.ADMIN_NAME,
      password: simplePassword,
    })]
  }

  const raw = process.env.ADMIN_USERS
  if (!raw) return []
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    console.error('[auth] ADMIN_USERS no es un JSON válido')
    return []
  }
  if (!Array.isArray(parsed)) {
    console.error('[auth] ADMIN_USERS debe ser un array')
    return []
  }
  return parsed
    .filter(u => u && typeof u.username === 'string' && typeof u.password === 'string' && u.password)
    .map(normalize)
    .filter(Boolean)
}

function cuentaAdministracion() {
  const username = String(process.env.ADMINISTRACION_USER ?? '').trim()
  const password = String(process.env.ADMINISTRACION_PASSWORD ?? '')
  if (!username || !password) return null
  return normalize({ username, name: process.env.ADMINISTRACION_NAME, password, rol: 'administracion' })
}

export function getUsers() {
  const users = cuentasConfiguradas()

  // Si coincide con una cuenta ya definida se ignora: un mismo usuario no puede
  // tener dos contraseñas ni dos papeles.
  const administracion = cuentaAdministracion()
  if (administracion) {
    if (users.some(u => u.username === administracion.username)) {
      console.error('[auth] ADMINISTRACION_USER coincide con otra cuenta del panel: se ignora')
    } else {
      users.push(administracion)
    }
  }
  if (users.length) return users

  if (isLocalDev) {
    console.warn(
      '[auth] Sin ADMIN_USER/ADMIN_PASSWORD configurados: usando la cuenta de\n' +
      '       desarrollo admin / admin (solo en local, nunca en Vercel).'
    )
    return [normalize(DEV_USER)]
  }
  return []
}

export function findUser(username) {
  const target = String(username ?? '').trim().toLowerCase()
  if (!target) return null
  return getUsers().find(u => u.username === target) || null
}

// ─── Cerrar todas las sesiones de una cuenta ──────────────────────────────────
//
// Cada cuenta tiene una «generación»: un número en Redis que cada sesión apunta
// al abrirse. Subirlo deja sin valor todas las sesiones abiertas de esa cuenta
// en su siguiente petición. Sube en dos casos:
//
//   · al pulsar «Cerrar todas mis sesiones»;
//   · la primera vez que se entra con una contraseña distinta de la de la vez
//     anterior. Las contraseñas del panel viven en las variables de Vercel:
//     cambiarla es cambiar la variable y volver a publicar, y en cuanto alguien
//     entra con la nueva, lo que siguiera abierto con la vieja se cierra.
//
// Para saber si la contraseña ha cambiado se guarda su huella scrypt, lenta y
// con sal (la misma que usa ADMIN_USERS), nunca la contraseña.

const KA = {
  generacion: (username) => `tqm:admin:generacion:${username}`,
  huella: (username) => `tqm:admin:huella:${username}`,
}

async function generacionDe(username) {
  try {
    return Number(await redis().get(KA.generacion(username))) || 0
  } catch {
    return 0
  }
}

/** Deja sin valor todas las sesiones abiertas de esa cuenta. */
export async function cerrarTodasLasSesiones(username) {
  return redis().incr(KA.generacion(username))
}

/**
 * Tras comprobar la contraseña al entrar: si no es la misma que la última vez,
 * se cierran las sesiones anteriores de esa cuenta. Devuelve true si las cerró.
 * Nunca lanza: si falla, se entra igual.
 */
export async function revisarCambioDeClave(username, password) {
  try {
    const anterior = await redis().get(KA.huella(username))
    if (typeof anterior === 'string' && verifyPassword(password, anterior)) return false
    if (typeof anterior === 'string') await cerrarTodasLasSesiones(username)
    await redis().set(KA.huella(username), hashPassword(password))
    return typeof anterior === 'string'
  } catch (err) {
    console.warn('[auth] revisarCambioDeClave →', err.message)
    return false
  }
}

export async function startSession(res, user, req) {
  const token = randomToken(32)
  const record = {
    username: user.username,
    name: user.name,
    ip: clientIp(req),
    ua: String(req.headers['user-agent'] || '').slice(0, 180),
    createdAt: Date.now(),
    expiresAt: Date.now() + ABSOLUTE_TTL * 1000,
    generacion: await generacionDe(user.username),
  }
  await putSession(sha256(token), record, IDLE_TTL)
  res.setHeader('Set-Cookie', serializeCookie(COOKIE_NAME, token, { maxAge: ABSOLUTE_TTL }))
  return record
}

export async function endSession(req, res) {
  const token = parseCookies(req)[COOKIE_NAME]
  if (token) await deleteSession(sha256(token))
  res.setHeader('Set-Cookie', serializeCookie(COOKIE_NAME, '', { maxAge: 0 }))
}

/**
 * Devuelve la sesión válida o null. Comprueba además que la cuenta siga
 * existiendo en ADMIN_USERS: si se retira a alguien de la variable de entorno,
 * su sesión abierta deja de funcionar en la siguiente petición.
 */
export async function readSession(req) {
  const token = parseCookies(req)[COOKIE_NAME]
  if (!token || typeof token !== 'string' || token.length < 20) return null

  const hash = sha256(token)
  const record = await readSessionRecord(hash)
  if (!record || typeof record !== 'object') return null

  if (!record.expiresAt || Date.now() > record.expiresAt) {
    await deleteSession(hash)
    return null
  }
  const user = findUser(record.username)
  if (!user) {
    await deleteSession(hash)
    return null
  }
  // Una sesión de una generación anterior se cerró con «Cerrar todas mis
  // sesiones» o al entrar con una contraseña nueva. Las de antes de que
  // existiera la generación cuentan como la 0.
  if ((Number(record.generacion) || 0) !== (await generacionDe(record.username))) {
    await deleteSession(hash)
    return null
  }

  // Renueva la ventana de inactividad sin pasarse de la caducidad absoluta.
  const remaining = Math.floor((record.expiresAt - Date.now()) / 1000)
  await touchSession(hash, Math.min(IDLE_TTL, Math.max(remaining, 1)))
  // El papel se lee de la configuración en cada petición, no de la sesión: si
  // se le cambia a alguien, vale desde su siguiente clic.
  return { ...record, rol: user.rol }
}

/**
 * Guardia para los endpoints del panel. Si no hay sesión responde 401 y
 * devuelve null; el llamante solo tiene que hacer `if (!session) return`.
 */
export async function requireSession(req, res) {
  const session = await readSession(req)
  if (!session) {
    res.setHeader('Set-Cookie', serializeCookie(COOKIE_NAME, '', { maxAge: 0 }))
    json(res, 401, { error: 'Sesión no válida o caducada' })
    return null
  }
  return session
}

/**
 * Lo mismo, solo para el gerente: las fórmulas y todo lo que sale de ellas
 * (historial, escenarios, evolución). La cuenta de administración recibe 403.
 * Esta es la barrera de verdad; que el panel no le enseñe esas secciones es
 * comodidad.
 */
export async function requireGerente(req, res) {
  const session = await requireSession(req, res)
  if (!session) return null
  if (session.rol !== 'gerente') {
    json(res, 403, { error: 'Esta parte del panel es solo del gerente' })
    return null
  }
  return session
}
