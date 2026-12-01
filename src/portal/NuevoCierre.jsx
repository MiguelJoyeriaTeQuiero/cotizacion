import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import { usePrecios, useHorario } from './usePrecios'
import { fecha, porGramo, cifra } from '../shared/formato'
import { PHONES } from '../contactInfo'

// La ventana de un cierre nuevo.
//
// Una sola pantalla, como se dicta por teléfono: el peso de cada ley, el precio
// por gramo que se va a pagar al lado, y al final qué se quiere hacer —cerrar
// el metal o pedir un adelanto—. No hay importes ni total: el importe sale del
// pesaje y el ensayo en la casa, y la tienda lo que necesita saber aquí es a
// cuánto se le paga el gramo.
//
// El precio que se ve es el de la tarifa de este momento; el que vale es el que
// fija el servidor al enviar, y es el que se enseña después en la confirmación.

const METALES = [
  // El oro se pesa de gramo en gramo y la plata de cien en cien: los botones
  // mueven lo que se movería a mano.
  { id: 'gold', etiqueta: 'Oro', simbolo: 'XAU', paso: 1 },
  { id: 'silver', etiqueta: 'Plata', simbolo: 'XAG', paso: 100 },
]

const MODALIDADES = [
  {
    id: 'cierre',
    titulo: 'Cerrar metal',
    texto: 'Fijamos el precio por gramo y lo liquidamos como siempre.',
  },
  {
    id: 'adelanto',
    titulo: 'Pedir adelanto',
    texto: 'Fijamos el precio por gramo y te adelantamos el pago. Las condiciones las hablamos por teléfono.',
  },
]

export const NOMBRE_MODALIDAD = Object.fromEntries(MODALIDADES.map(m => [m.id, m.titulo]))

// Más de 100 kg en una sola ley es un dedo torcido, no un lote.
const TOPE_GRAMOS = 100000

// Lo tecleado → gramos. Devuelve null si lo escrito no es un peso: la casilla
// se marca y el envío espera, en vez de tragarse el número a medias.
function pesar(valor) {
  const texto = String(valor ?? '').trim().replace(',', '.')
  if (!texto) return 0
  const n = Number(texto)
  if (!Number.isFinite(n) || n < 0 || n > TOPE_GRAMOS) return null
  return Math.round(n * 1000) / 1000
}

const escribir = (n) => (n ? String(n).replace('.', ',') : '')

// Dentro del bloque «Oro» se lee «24k», no «Oro 24k».
const leyCorta = (label) => String(label || '').replace(/^(oro|plata)\s+/i, '') || label

// ─── Una ley ─────────────────────────────────────────────────────────────────

function FilaLey({ ley, metal, valor, onCambio }) {
  const gramos = pesar(valor)
  const id = `nc-${ley.key}`

  const ajustar = (signo) => {
    const base = gramos ?? 0
    onCambio(escribir(Math.max(0, Math.round((base + signo * metal.paso) * 1000) / 1000)))
  }

  // Las flechas del teclado hacen lo mismo que los botones.
  const teclas = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    ajustar(e.key === 'ArrowUp' ? 1 : -1)
  }

  return (
    <tr className={`nc-ley${gramos ? ' is-on' : ''}${gramos === null ? ' is-bad' : ''}`}>
      <th scope="row">
        <label htmlFor={id}>{leyCorta(ley.label)}</label>
      </th>
      <td>
        <div className="stepper">
          <button
            type="button"
            className="stepper__btn"
            onClick={() => ajustar(-1)}
            disabled={!gramos}
            aria-label={`Quitar ${metal.paso} gramos de ${ley.label}`}
          >
            −
          </button>
          <input
            id={id}
            className="stepper__campo num"
            inputMode="decimal"
            autoComplete="off"
            maxLength={9}
            value={valor ?? ''}
            placeholder="0"
            aria-label={`Gramos de ${ley.label}`}
            aria-invalid={gramos === null || undefined}
            aria-describedby={gramos === null ? `${id}-error` : undefined}
            onChange={(e) => onCambio(e.target.value)}
            onKeyDown={teclas}
            onFocus={(e) => e.target.select()}
          />
          <span className="stepper__u" aria-hidden="true">g</span>
          <button
            type="button"
            className="stepper__btn"
            onClick={() => ajustar(1)}
            aria-label={`Añadir ${metal.paso} gramos de ${ley.label}`}
          >
            +
          </button>
        </div>
        {gramos === null && <span id={`${id}-error`} className="nc-ley__error">No es un peso</span>}
      </td>
      <td className="nc-ley__precio num">{porGramo(ley.pricePerGram, metal.id)}</td>
    </tr>
  )
}

// ─── De dónde sale el precio ─────────────────────────────────────────────────
//
// Una línea discreta bajo el titular: hasta cuándo se puede cerrar hoy y la
// cotización de la que salen los precios. Es contexto, no lo que se viene a
// hacer, así que no lleva caja ni fondo.

function Contexto({ precios, horario }) {
  return (
    <p className="nc-contexto">
      {horario.conocido && (
        <span className={`nc-contexto__hora${horario.aviso ? ' is-aviso' : ''}`}>
          <span className={`dot${horario.abierto ? ' live' : ' stale'}`} aria-hidden="true" />
          {horario.abierto
            ? (horario.aviso ? `Quedan ${horario.quedanMin} min para el cierre de hoy` : `Abierto hasta las ${horario.cierre}`)
            : 'Cerrado ahora'}
        </span>
      )}
      {precios?.fixing && (
        <span>
          Oro <b>{cifra(precios.fixing.gold)} €</b> · Plata <b>{cifra(precios.fixing.silver)} €</b> la onza
          {precios.fetchedAt ? `, a las ${fecha(precios.fetchedAt, 'hora')}` : ''}
        </span>
      )}
    </p>
  )
}

// ─── Un metal ────────────────────────────────────────────────────────────────

function TablaMetal({ metal, leyes, cantidades, onCambio }) {
  if (!leyes.length) return null
  return (
    <section className="nc-metal" aria-labelledby={`nc-metal-${metal.id}`}>
      <table className="nc-tabla">
        <caption id={`nc-metal-${metal.id}`} className="nc-metal__titulo">
          <span className={`insignia${metal.id === 'silver' ? ' plata' : ''}`}>{metal.simbolo}</span>
          <b>{metal.etiqueta}</b>
        </caption>
        <thead>
          <tr>
            <th scope="col">Ley</th>
            <th scope="col">Gramos</th>
            <th scope="col" className="right">€ / gramo</th>
          </tr>
        </thead>
        <tbody>
          {leyes.map(ley => (
            <FilaLey
              key={ley.key}
              ley={ley}
              metal={metal}
              valor={cantidades[ley.key]}
              onCambio={(v) => onCambio(ley.key, v)}
            />
          ))}
        </tbody>
      </table>
    </section>
  )
}

// ─── Hecho ───────────────────────────────────────────────────────────────────

function Enviado({ cierre, onCerrar }) {
  const pdf = `/api/cierres?ref=${encodeURIComponent(cierre.ref)}&formato=pdf&portal=1`
  const correoOk = cierre.correo?.enviado === true

  return (
    <div className="modal__marco">
      <header className="modal__cab">
        <div>
          <span className="antetitulo">Solicitud enviada</span>
          <h2 id="nc-titulo" className="modal__titulo titulo">Lote <em>recibido</em></h2>
          <span className="nc-hecho-ref">{cierre.ref}</span>
          <p className="modal__sub">
            Llegó a las {fecha(cierre.creadoEn, 'hora')} con el precio por gramo fijado.{' '}
            <strong>Te llamaremos para confirmarlo.</strong>
          </p>
        </div>
        <button type="button" className="btn icon modal__cerrar" onClick={onCerrar} aria-label="Cerrar">×</button>
      </header>

      <div className="modal__cuerpo">
        <p className="nc-modalidad-hecha">
          <span className="antetitulo">Modalidad</span>
          <b>{NOMBRE_MODALIDAD[cierre.modalidad] || NOMBRE_MODALIDAD.cierre}</b>
        </p>

        <div className="nc-resumen">
          <table className="nc-tabla">
            <thead>
              <tr>
                <th scope="col">Ley</th>
                <th scope="col" className="right">Gramos</th>
                <th scope="col" className="right">€ / gramo fijado</th>
              </tr>
            </thead>
            <tbody>
              {cierre.lineas.map(l => (
                <tr key={l.key}>
                  <td>{l.label}</td>
                  <td className="right">{cifra(l.gramos, 2)} g</td>
                  <td className="right">{porGramo(l.precioGramo, l.metal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {correoOk ? (
          <p className="note">Te hemos mandado el resumen por correo, con el PDF.</p>
        ) : (
          <div className="alert warn" role="status">
            No hemos podido mandarte el correo. Descarga el resumen en PDF aquí mismo; también lo tienes en tu
            lista de cierres.
          </div>
        )}
      </div>

      <footer className="modal__pie">
        <span className="modal__estado" />
        <a className="btn secundario" href={pdf}>Descargar PDF</a>
        <button type="button" className="btn primary" onClick={onCerrar} autoFocus>Hecho</button>
      </footer>
    </div>
  )
}

// ─── La ventana ──────────────────────────────────────────────────────────────

export function NuevoCierre({ abierto, onCerrar, onEnviado }) {
  const dialogo = useRef(null)
  const { precios, recargar } = usePrecios()
  const horario = useHorario()
  const [cantidades, setCantidades] = useState({})
  const [modalidad, setModalidad] = useState(null)
  const [estado, setEstado] = useState({ enviando: false, error: null })
  const [hecho, setHecho] = useState(null)

  // Cada vez que se abre, se empieza de cero.
  useEffect(() => {
    if (!abierto) return
    setCantidades({})
    setModalidad(null)
    setEstado({ enviando: false, error: null })
    setHecho(null)
  }, [abierto])

  useEffect(() => {
    const d = dialogo.current
    if (!d) return
    if (abierto && !d.open) {
      d.showModal()
      // A lo que se viene es a escribir gramos: el foco, en el primero.
      d.querySelector('.stepper__campo')?.focus()
    }
    if (!abierto && d.open) d.close()
  }, [abierto])

  const tablas = useMemo(
    () => ({ gold: precios?.gold || [], silver: precios?.silver || [] }),
    [precios]
  )

  // El lote se rearma en cada tecla: son catorce leyes.
  const lote = useMemo(() => {
    const lineas = []
    let malEscrito = 0
    for (const metal of METALES) {
      for (const ley of tablas[metal.id]) {
        const gramos = pesar(cantidades[ley.key])
        if (gramos === null) { malEscrito++; continue }
        if (gramos) lineas.push({ metal: metal.id, key: ley.key, gramos })
      }
    }
    return { lineas, malEscrito }
  }, [cantidades, tablas])

  const ponerGramos = (key, valor) => setCantidades(prev => ({ ...prev, [key]: valor }))

  const hayPeso = lote.lineas.length > 0
  const escrito = Object.values(cantidades).some(v => String(v ?? '').trim()) || modalidad !== null
  const listo = hayPeso && !lote.malEscrito && modalidad && horario.abierto && !estado.enviando

  const falta = !horario.conocido ? 'Cargando la tarifa…'
    : !horario.abierto ? (horario.desactivados ? 'Ahora mismo no se pueden pedir cierres desde aquí.' : 'Fuera de horario: no se puede enviar ahora.')
    : !hayPeso ? 'Pon el peso de al menos una ley.'
    : lote.malEscrito ? 'Hay un peso que no se entiende: revisa lo marcado en rojo.'
    : !modalidad ? 'Elige si cierras el metal o pides un adelanto.'
    : null

  const cerrar = () => {
    if (estado.enviando) return
    if (hecho || !escrito || window.confirm('¿Descartar este cierre? Se pierde lo que has escrito.')) onCerrar()
  }

  // Esc llega como «cancel»: se trata igual que la ×, para no perder un lote a
  // medias por una tecla.
  const cerrarRef = useRef(cerrar)
  cerrarRef.current = cerrar
  useEffect(() => {
    const d = dialogo.current
    const alCancelar = (e) => { e.preventDefault(); cerrarRef.current() }
    d?.addEventListener('cancel', alCancelar)
    return () => d?.removeEventListener('cancel', alCancelar)
  }, [])

  const enviar = async (e) => {
    e?.preventDefault()
    if (!listo) return
    setEstado({ enviando: true, error: null })
    try {
      const data = await api.pedirCierre(lote.lineas, modalidad)
      setHecho(data.cierre)
      setEstado({ enviando: false, error: null })
      onEnviado?.(data.cierre)
    } catch (err) {
      setEstado({ enviando: false, error: err.message || 'No se ha podido enviar el cierre' })
      // Si el servidor dice que ya es tarde, la pantalla se pone al día.
      if (err.payload?.codigo === 'fuera-de-horario' || err.payload?.codigo === 'cierres-desactivados') recargar()
    }
  }

  const numLeyes = lote.lineas.length

  return (
    <dialog ref={dialogo} className={`modal${hecho ? ' is-hecho' : ''}`} aria-labelledby="nc-titulo">
      {!abierto ? null : hecho ? (
        <Enviado cierre={hecho} onCerrar={onCerrar} />
      ) : (
        <form className="modal__marco" onSubmit={enviar} noValidate>
          <header className="modal__cab">
            <div>
              <span className="antetitulo">Nuevo cierre</span>
              <h2 id="nc-titulo" className="modal__titulo titulo">Tu lote, <em>ley a ley</em></h2>
              <p className="modal__sub">
                Pon los gramos de cada ley. Te pagamos el precio por gramo que ves al lado, y queda
                fijado en el momento de enviar.
              </p>
              <Contexto precios={precios} horario={horario} />
            </div>
            <button type="button" className="btn icon modal__cerrar" onClick={cerrar} aria-label="Cerrar sin enviar">×</button>
          </header>

          <div className="modal__cuerpo">
            {/* Sin las fórmulas publicadas se calcula con las de respaldo. Se
                puede pedir igual: TQM lo revisa al confirmar. */}
            {precios?.formulasRespaldo && (
              <div className="alert warn" role="status">
                Ahora mismo calculamos con nuestra tarifa de respaldo. Puedes pedir el cierre igualmente:
                lo revisaremos al confirmarlo.
              </div>
            )}
            {horario.conocido && (!horario.abierto || horario.aviso) && (
              <div className={`alert ${horario.abierto ? 'warn' : 'error'}`} role="status">
                {horario.abierto
                  ? `Quedan ${horario.quedanMin} min para el cierre de hoy: a las 17:00 ya no se puede enviar.`
                  : horario.desactivados
                    ? `${horario.texto}. Si necesitas cerrar, llámanos al ${PHONES[0].label}.`
                    : `${horario.texto}. Puedes preparar el lote, pero no enviarlo hasta entonces.`}
              </div>
            )}

            {!precios ? (
              <div className="skeleton" style={{ height: 320 }} />
            ) : (
              // Oro y plata uno al lado del otro; en el móvil, uno debajo del otro.
              <div className="nc-lote">
                <TablaMetal metal={METALES[0]} leyes={tablas.gold} cantidades={cantidades} onCambio={ponerGramos} />
                <TablaMetal metal={METALES[1]} leyes={tablas.silver} cantidades={cantidades} onCambio={ponerGramos} />
              </div>
            )}

            {/* Lo que se quiere hacer va al final y a todo lo ancho: es lo último
                que se decide, con el lote ya puesto. */}
            <fieldset className="nc-modalidad">
              <legend className="antetitulo">¿Qué quieres hacer?</legend>
              <div className="nc-modalidad__opciones">
                {MODALIDADES.map(m => (
                  <label key={m.id} className={`nc-opcion${modalidad === m.id ? ' on' : ''}`}>
                    <input
                      type="radio"
                      name="modalidad"
                      value={m.id}
                      checked={modalidad === m.id}
                      onChange={() => setModalidad(m.id)}
                    />
                    <span>
                      <b>{m.titulo}</b>
                      <small>{m.texto}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {estado.error && <div className="alert error" role="alert">{estado.error}</div>}
          </div>

          <footer className="modal__pie">
            <p className={`modal__estado${falta ? '' : ' listo'}`} aria-live="polite">
              {falta || `${numLeyes} ${numLeyes === 1 ? 'ley' : 'leyes'} con peso · ${NOMBRE_MODALIDAD[modalidad]}`}
            </p>
            <button type="button" className="btn ghost" onClick={cerrar} disabled={estado.enviando}>Cancelar</button>
            <button type="submit" className="btn primary" disabled={!listo}>
              {estado.enviando ? 'Enviando…' : <>Finalizar y enviar <span className="flecha" aria-hidden="true">→</span></>}
            </button>
          </footer>
        </form>
      )}
    </dialog>
  )
}
