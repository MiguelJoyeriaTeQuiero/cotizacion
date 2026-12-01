// Avisar de que ha llegado un cierre, aunque no se esté mirando el panel.
//
// Dos maneras, las dos opcionales desde Opciones:
//
//   · un sonido corto, generado aquí mismo (dos notas), sin archivo de audio
//     que la CSP tenga que permitir;
//   · la notificación del navegador, que se ve aunque el panel esté en otra
//     pestaña o minimizado. Pide permiso la primera vez.
//
// Ninguna sustituye al aviso de la pantalla ni al correo: si el navegador no
// deja sonar o no hay permiso, no pasa nada.

let contexto = null

function audio() {
  if (contexto) return contexto
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return null
  contexto = new Ctx()
  return contexto
}

// Los navegadores no dejan sonar nada hasta que se ha tocado la página. El
// primer clic en el panel deja el audio listo para cuando haga falta.
export function prepararSonido() {
  const desbloquear = () => {
    const ctx = audio()
    if (ctx?.state === 'suspended') ctx.resume().catch(() => {})
  }
  window.addEventListener('pointerdown', desbloquear, { once: true })
  window.addEventListener('keydown', desbloquear, { once: true })
}

/** Dos notas suaves, de mostrador. */
export function sonar() {
  const ctx = audio()
  if (!ctx) return
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  const ahora = ctx.currentTime
  ;[[880, 0], [1320, 0.16]].forEach(([frecuencia, retraso]) => {
    const osc = ctx.createOscillator()
    const vol = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = frecuencia
    vol.gain.setValueAtTime(0.0001, ahora + retraso)
    vol.gain.exponentialRampToValueAtTime(0.18, ahora + retraso + 0.02)
    vol.gain.exponentialRampToValueAtTime(0.0001, ahora + retraso + 0.45)
    osc.connect(vol).connect(ctx.destination)
    osc.start(ahora + retraso)
    osc.stop(ahora + retraso + 0.5)
  })
}

export const hayNotificaciones = () => typeof window !== 'undefined' && 'Notification' in window

/** Pide permiso para las notificaciones. Devuelve si quedan permitidas. */
export async function pedirPermiso() {
  if (!hayNotificaciones()) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  try {
    return (await Notification.requestPermission()) === 'granted'
  } catch {
    return false
  }
}

export function notificar(titulo, cuerpo) {
  if (!hayNotificaciones() || Notification.permission !== 'granted') return
  try {
    const n = new Notification(titulo, { body: cuerpo, tag: 'tqm-cierres', renotify: true })
    n.onclick = () => { window.focus(); window.location.hash = '#/cierres'; n.close() }
  } catch {
    /* algunos navegadores solo notifican desde un service worker */
  }
}
