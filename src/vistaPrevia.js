// La web pública vista desde el panel (Resumen → «La web ahora»).
//
// El panel la carga en un marco con ?vista=panel. Solo entonces, y solo si el
// marco está dentro de una página del mismo dominio, la web se comporta como
// vista previa:
//
// - sin banner de cookies (se está mirando la web, no visitándola);
// - el formulario de contacto no envía nada;
// - los enlaces que salen de la portada se abren en otra pestaña, porque el
//   panel y el portal no se dejan meter en un marco.
//
// Quien abra /?vista=panel a mano, fuera de un marco, ve la web de siempre.

export const VISTA_PANEL = 'panel'

export function enVistaPrevia() {
  if (typeof window === 'undefined') return false
  try {
    return window.self !== window.top
      && new URLSearchParams(window.location.search).get('vista') === VISTA_PANEL
      && window.top.location.origin === window.location.origin
  } catch {
    // Un marco de otro dominio no deja leer su dirección: no es el panel.
    return false
  }
}

export const VISTA_PREVIA = enVistaPrevia()

/** En la vista previa, lo que sale de la portada se abre fuera del marco. */
export function abrirFueraDelMarco() {
  const alPulsar = (e) => {
    const enlace = e.target.closest?.('a[href]')
    if (!enlace) return
    const href = enlace.getAttribute('href') || ''
    if (href.startsWith('#') || /^(tel|mailto):/i.test(href)) return
    enlace.setAttribute('target', '_blank')
    enlace.setAttribute('rel', 'noopener')
  }
  document.addEventListener('click', alPulsar, true)
  return () => document.removeEventListener('click', alPulsar, true)
}
