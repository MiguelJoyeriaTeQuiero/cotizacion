import { json, methodNotAllowed, isSameOrigin, readJson } from '../_lib/http.js'
import { endSession, readSession, cerrarTodasLasSesiones } from '../_lib/auth.js'

// Cerrar sesión. Con { todas: true }, además se cierran todas las sesiones
// abiertas de esa cuenta en cualquier navegador: es lo que se hace si se
// sospecha que alguien más tiene la contraseña, o tras cambiarla.
export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  if (!isSameOrigin(req)) return json(res, 403, { error: 'Origen no permitido' })

  let body = {}
  try {
    body = await readJson(req, 1024)
  } catch {
    body = {}
  }

  let todas = false
  if (body?.todas === true) {
    const session = await readSession(req)
    if (session) {
      await cerrarTodasLasSesiones(session.username)
      todas = true
    }
  }

  await endSession(req, res)
  return json(res, 200, { ok: true, ...(todas ? { todas: true } : {}) })
}
