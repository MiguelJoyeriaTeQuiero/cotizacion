import { json, methodNotAllowed, readJson, isSameOrigin, clientIp } from '../_lib/http.js'
import { checkPassword, burnPasswordTime, sha256 } from '../_lib/crypto.js'
import { findUser, getUsers, startSession, revisarCambioDeClave } from '../_lib/auth.js'
import { readRate, bumpRate, clearRate, hasStorage } from '../_lib/store.js'

// Acceso en un solo paso: usuario y contraseña. Sin segundo factor.
//
// Dos límites de intentos, en 15 minutos: 20 fallos por IP y 10 por cuenta.
// Entrar bien solo pone a cero el de la propia cuenta, nunca el de la IP: si
// no, alternando una cuenta propia se podría probar contraseñas de otra sin
// freno. Con 10 fallos seguidos la cuenta no admite contraseña durante 15
// minutos; quien la conoce no llega nunca a rozarlo.
const WINDOW = 15 * 60
const MAX_PER_IP = 20
const MAX_PER_CUENTA = 10

// Respuesta única para cualquier fallo: no se revela si el usuario existe o si
// lo que falló fue la contraseña.
const GENERIC = 'Usuario o contraseña incorrectos'

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  if (!isSameOrigin(req)) return json(res, 403, { error: 'Origen no permitido' })

  if (!hasStorage()) {
    console.error('[login] almacenamiento no configurado')
    return json(res, 503, { error: 'El panel no está configurado todavía' })
  }
  if (getUsers().length === 0) {
    console.error('[login] faltan ADMIN_USER y ADMIN_PASSWORD')
    return json(res, 503, { error: 'El panel no está configurado todavía' })
  }

  let body
  try {
    body = await readJson(req)
  } catch {
    return json(res, 400, { error: 'Petición no válida' })
  }

  const username = String(body.username ?? '').trim().toLowerCase().slice(0, 64)
  const password = String(body.password ?? '').slice(0, 256)
  const ip = clientIp(req)
  const ipBucket = `login:ip:${ip}`
  // La cuenta va por huella; vale igual para usuarios que no existen.
  const cuentaBucket = `login:cuenta:${sha256(username)}`

  const [ipRate, cuentaRate] = await Promise.all([readRate(ipBucket), readRate(cuentaBucket)])
  if (ipRate.count >= MAX_PER_IP) {
    return json(res, 429, {
      error: 'Demasiados intentos. Inténtalo de nuevo más tarde.',
      retryAfter: ipRate.ttl,
    })
  }
  if (cuentaRate.count >= MAX_PER_CUENTA) {
    return json(res, 429, {
      error: 'Demasiados intentos con esta cuenta. Prueba dentro de 15 minutos.',
      retryAfter: cuentaRate.ttl,
    })
  }

  const fallo = async () => {
    await Promise.all([bumpRate(ipBucket, WINDOW), bumpRate(cuentaBucket, WINDOW)])
    return json(res, 401, { error: GENERIC })
  }

  if (!username || !password) {
    burnPasswordTime(password)
    return fallo()
  }

  const user = findUser(username)
  if (!user) {
    burnPasswordTime(password) // mismo coste que una verificación real
    return fallo()
  }

  if (!checkPassword(password, user.password)) {
    return fallo()
  }

  await clearRate(cuentaBucket)
  // Si se entra con una contraseña distinta de la última vez, lo que siguiera
  // abierto con la anterior se cierra.
  await revisarCambioDeClave(user.username, password)
  const session = await startSession(res, user, req)

  return json(res, 200, {
    user: { username: session.username, name: session.name, rol: user.rol },
  })
}
