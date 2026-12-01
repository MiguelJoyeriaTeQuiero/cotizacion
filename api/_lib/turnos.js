// Turnos: que dos peticiones no escriban lo mismo a la vez.
//
// Un turno es una clave que solo puede poner uno a la vez y que caduca sola,
// por si la función se corta a medias. Quien no lo consigue espera un poco y,
// si sigue ocupado, se le dice: nunca se escribe sin turno.
//
// Lo usan los cierres (uno por cierre y otro para sus listas) y las fichas de
// clientes (uno por ficha y otro para la lista del panel). Sin turno, dos
// escrituras casi a la vez leían lo mismo y la segunda pisaba a la primera.

import { randomUUID } from 'node:crypto'
import { redis } from './store.js'

export class Ocupado extends Error {
  constructor(mensaje = 'Otra persona está con esto ahora mismo. Espera unos segundos y vuelve a intentarlo.') {
    super(mensaje)
    this.code = 'OCUPADO'
  }
}

const dormir = (ms) => new Promise(r => setTimeout(r, ms))

/**
 * Ejecuta `fn` con el turno `clave` puesto.
 *
 * @param {string}   clave  La clave del turno.
 * @param {Function} fn     Lo que se hace con el turno puesto.
 * @param {object}   [opciones]
 * @param {number}   [opciones.espera]  Cuánto se espera a que se libere, en ms.
 * @param {number}   [opciones.dura]    Cuánto dura como mucho, en segundos.
 * @param {string}   [opciones.mensaje] El texto si no se consigue.
 */
export async function conTurno(clave, fn, { espera = 3000, dura = 10, mensaje } = {}) {
  // El prefijo hace que la ficha nunca se lea como un número o un JSON.
  const ficha = `turno-${randomUUID()}`
  const limite = Date.now() + espera
  for (;;) {
    if ((await redis().set(clave, ficha, { nx: true, ex: dura })) === 'OK') break
    if (Date.now() >= limite) throw new Ocupado(mensaje)
    await dormir(100)
  }
  try {
    return await fn()
  } finally {
    // Solo se suelta si sigue siendo nuestro: si ha caducado y lo tiene otro,
    // no se le quita.
    try {
      if ((await redis().get(clave)) === ficha) await redis().del(clave)
    } catch { /* caduca solo */ }
  }
}
