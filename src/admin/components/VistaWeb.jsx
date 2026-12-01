import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// La web pública tal como la ve un visitante: es la sección Resumen entera.
//
// Es la web de verdad, no una copia: se carga en un marco con ?vista=panel
// (sin banner de cookies y sin enviar el formulario; ver src/vistaPrevia.js),
// así que enseña los precios publicados y cualquier cambio de la web sin tocar
// el panel.
//
// Para que se vea como en una pantalla real se pinta a su ancho (1.280 px el
// escritorio, 390 el móvil) y se reduce a escala hasta que cabe. Un marco
// estrecho sin más la pondría en su versión de móvil. El alto se estira hasta
// el final de la ventana, para que la web ocupe toda la sección.

const DIRECCION = '/?vista=panel'
const ANCHO = { escritorio: 1280, movil: 390 }
const ALTO_MOVIL = 844
const BARRA_NAVEGADOR = 34
const BISEL_MOVIL = 10
const ALTO_MINIMO = 460
// El margen interior del fondo en el que van las pantallas (ver admin.css).
const RELLENO = 16

const MODOS = [
  { id: 'escritorio', etiqueta: 'Escritorio' },
  { id: 'movil', etiqueta: 'Móvil' },
  { id: 'ambos', etiqueta: 'Los dos' },
]

const SECCIONES = [
  { id: 'inicio', etiqueta: 'Inicio' },
  { id: 'precios', etiqueta: 'Precios' },
  { id: 'joyas', etiqueta: 'Joyas' },
  { id: 'contacto', etiqueta: 'Contacto' },
]

/** Lo que queda de ventana desde el elemento hasta abajo, sin la barra de publicar. */
function altoDisponible(el) {
  const arriba = el.getBoundingClientRect().top + window.scrollY
  const barra = document.querySelector('.actionbar')?.offsetHeight || 0
  return Math.max(ALTO_MINIMO, Math.floor(window.innerHeight - arriba - barra - 20))
}

function Marco({ tipo, alto, marcos }) {
  const cajaRef = useRef(null)
  const [ancho, setAncho] = useState(0)
  const [cargada, setCargada] = useState(false)

  // El ancho que le deja la sección: al abrir el menú o girar la tableta, la
  // web se reajusta sola.
  useEffect(() => {
    const caja = cajaRef.current
    if (!caja) return undefined
    const medir = () => setAncho(caja.clientWidth)
    medir()
    const observador = new ResizeObserver(medir)
    observador.observe(caja)
    return () => observador.disconnect()
  }, [])

  let pantalla
  if (tipo === 'escritorio') {
    // Todo el ancho, y la web ve una ventana tan alta como quepa a esa escala.
    const escala = ancho / ANCHO.escritorio
    const altoPantalla = Math.max(0, alto - BARRA_NAVEGADOR - 2)
    pantalla = { ancho, alto: altoPantalla, escala, altoWeb: escala ? altoPantalla / escala : 0 }
  } else {
    // Un móvil entero, tan alto como quepa; si no cabe a lo ancho, más pequeño.
    const altoMax = Math.max(0, alto - 2 * BISEL_MOVIL)
    const anchoPantalla = Math.min(Math.max(0, ancho - 2 * BISEL_MOVIL), (altoMax * ANCHO.movil) / ALTO_MOVIL)
    const escala = anchoPantalla / ANCHO.movil
    pantalla = { ancho: anchoPantalla, alto: ALTO_MOVIL * escala, escala, altoWeb: ALTO_MOVIL }
  }

  return (
    <div className={`web-vista__equipo is-${tipo}`} ref={cajaRef}>
      <div className="web-vista__marco">
        {tipo === 'escritorio' && (
          <div className="web-vista__barra" aria-hidden="true">
            <span className="web-vista__puntos"><i /><i /><i /></span>
            <span className="web-vista__url">{window.location.host}</span>
          </div>
        )}
        <div className="web-vista__pantalla" style={{ width: pantalla.ancho || undefined, height: pantalla.alto || undefined }}>
          {!cargada && <div className="web-vista__cargando">Cargando la web…</div>}
          <iframe
            ref={(el) => { marcos.current[tipo] = el }}
            src={DIRECCION}
            title={`La web pública en ${tipo === 'escritorio' ? 'escritorio' : 'móvil'}`}
            onLoad={() => setCargada(true)}
            style={{
              width: ANCHO[tipo],
              height: pantalla.altoWeb || ALTO_MOVIL,
              transform: `scale(${pantalla.escala || 0})`,
            }}
          />
        </div>
      </div>
    </div>
  )
}

export function VistaWeb({ version }) {
  const [modo, setModo] = useState(() => (window.innerWidth < 900 ? 'movil' : 'escritorio'))
  const [recarga, setRecarga] = useState(0)
  const [alto, setAlto] = useState(ALTO_MINIMO)
  const escenaRef = useRef(null)
  const marcos = useRef({})

  useLayoutEffect(() => {
    const escena = escenaRef.current
    if (!escena) return undefined
    const medir = () => setAlto(altoDisponible(escena))
    medir()
    window.addEventListener('resize', medir)
    return () => window.removeEventListener('resize', medir)
  }, [])

  // Llevar las pantallas a la misma sección, sin tocar el historial del
  // navegador (el botón «Atrás» del panel no se queda dentro de la web).
  const irA = (id) => {
    for (const marco of Object.values(marcos.current)) {
      try {
        marco?.contentDocument?.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      } catch {
        // Si aún no ha cargado, no hay nada que mover.
      }
    }
  }

  // Al publicar sube la versión y la web se recarga con los precios nuevos.
  const clave = `${version ?? 'sin'}-${recarga}`
  const ver = (tipo) => modo === 'ambos' || modo === tipo

  return (
    <section className="web-vista" aria-label="La web pública, como la ve un visitante">
      <div className="web-vista__controles">
        <div className="segmented small" role="tablist" aria-label="Pantalla">
          {MODOS.map(m => (
            <button key={m.id} role="tab" aria-selected={modo === m.id} onClick={() => setModo(m.id)}>
              {m.etiqueta}
            </button>
          ))}
        </div>
        <div className="web-vista__secciones" aria-label="Ir a una sección de la web">
          {SECCIONES.map(s => (
            <button key={s.id} className="chip" onClick={() => irA(s.id)}>{s.etiqueta}</button>
          ))}
        </div>
        <div className="panel__botones">
          <button className="btn small" onClick={() => setRecarga(n => n + 1)}>Recargar</button>
          <a className="btn small" href="/" target="_blank" rel="noopener">Abrir la web</a>
        </div>
      </div>

      <div className={`web-vista__escena is-${modo}`} ref={escenaRef} style={{ height: alto }} key={clave}>
        {ver('escritorio') && <Marco tipo="escritorio" alto={alto - 2 * RELLENO} marcos={marcos} />}
        {ver('movil') && <Marco tipo="movil" alto={alto - 2 * RELLENO} marcos={marcos} />}
      </div>
    </section>
  )
}
