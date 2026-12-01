import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { NOMBRE_MODALIDAD } from './NuevoCierre'
import { cifra, fecha, porGramo } from '../shared/formato'

// Los cierres de la tienda: lo que ha pedido, en qué está y el papel de cada
// uno. Gramos y precio por gramo; los importes los lleva TQM, que es quien pesa
// y ensaya, y no salen del servidor hacia aquí.
//
// La tienda no anula: si se arrepiente, llama y TQM rechaza la solicitud. Y el
// precio reservado no caduca: vale hasta que TQM decide.

const ESTADOS = {
  pendiente: { etiqueta: 'Pendiente de confirmar', tono: 'warn' },
  confirmado: { etiqueta: 'Confirmado', tono: 'ok' },
  rechazado: { etiqueta: 'Rechazado', tono: 'bad' },
  anulado: { etiqueta: 'Anulado', tono: 'info' },
}

// ─── Un cierre ───────────────────────────────────────────────────────────────

function Cierre({ cierre, nuevo, onError }) {
  const [abierto, setAbierto] = useState(false)
  const [detalle, setDetalle] = useState(null)
  const estado = ESTADOS[cierre.estado] || ESTADOS.pendiente
  const idDetalle = `detalle-${cierre.ref}`

  // El desglose solo se pide cuando se abre: la lista se mantiene ligera.
  const alternar = async () => {
    const siguiente = !abierto
    setAbierto(siguiente)
    if (siguiente && !detalle) {
      try {
        const data = await api.cierre(cierre.ref)
        setDetalle(data.cierre)
      } catch (err) {
        onError(err.message)
        setAbierto(false)
      }
    }
  }

  return (
    <li className={`hc${abierto ? ' is-open' : ''}${nuevo ? ' is-nuevo' : ''}`}>
      <button
        type="button"
        className="hc__fila"
        onClick={alternar}
        aria-expanded={abierto}
        aria-controls={idDetalle}
      >
        <span className="hc__ref ref">{cierre.ref}</span>
        {/* En el móvil la fila se parte en dos renglones por aquí. */}
        <span className="hc__salto" aria-hidden="true" />
        <span className="hc__fecha">{fecha(cierre.creadoEn, 'corta')}</span>
        <span className="hc__modalidad">{NOMBRE_MODALIDAD[cierre.modalidad] || NOMBRE_MODALIDAD.cierre}</span>
        <span className="hc__leyes">{cierre.numLineas} {cierre.numLineas === 1 ? 'ley' : 'leyes'}</span>
        <span className="hc__estado"><span className={`marca is-${estado.tono}`}>{estado.etiqueta}</span></span>
        <span className="hc__abrir" aria-hidden="true">{abierto ? '−' : '+'}</span>
      </button>

      {abierto && (
        <div className="hc__detalle" id={idDetalle}>
          {!detalle ? (
            <div className="skeleton" style={{ height: 72 }} />
          ) : (
            <>
              <table className="mini">
                <thead>
                  <tr>
                    <th>Ley</th>
                    <th className="right">Gramos</th>
                    <th className="right">€ / gramo</th>
                  </tr>
                </thead>
                <tbody>
                  {detalle.lineas.map((l, i) => (
                    <tr key={i}>
                      <td>
                        {l.label}
                        {l.precioManual && <small>precio acordado con TQM</small>}
                      </td>
                      <td className="right num">{cifra(l.gramos, 2)}</td>
                      <td className="right num"><b>{porGramo(l.precioGramo, l.metal)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Si TQM lo ha tocado al revisarlo, se dice y se enseña lo que se
                  pidió, para que se pueda comparar. */}
              {detalle.pedido && (
                <div className="hc__pedido">
                  <p>Lo hemos ajustado al revisarlo. Esto es lo que pediste:</p>
                  <ul>
                    {detalle.pedido.lineas.map((l, i) => (
                      <li key={i}>
                        {l.label} · {cifra(l.gramos, 2)} g a {porGramo(l.precioGramo, l.metal)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {detalle.nota && <p className="hc__nota">{detalle.nota}</p>}
              {detalle.motivoAnulacion && (
                <p className="hc__nota">Lo hemos anulado: {detalle.motivoAnulacion}</p>
              )}
            </>
          )}

          {cierre.estado === 'pendiente' && (
            <p className="hc__aviso">
              Precio por gramo reservado. Te llamaremos para confirmarlo; si quieres cambiar algo o
              anularlo, llámanos.
            </p>
          )}

          <div className="hc__acciones">
            {/* El papel se descarga en cualquier estado: el propio documento
                dice si está confirmado o solo pedido. */}
            <a className="linky" href={`/api/cierres?ref=${encodeURIComponent(cierre.ref)}&formato=pdf&portal=1`}>
              Descargar el PDF
            </a>
          </div>
        </div>
      )}
    </li>
  )
}

// ─── La lista ────────────────────────────────────────────────────────────────

/**
 * @param {number} version  Sube cuando hay un cierre nuevo: la lista se recarga.
 * @param {string} nuevo    La referencia recién pedida, para señalarla.
 */
export function Cierres({ version = 0, nuevo = null, puedeCerrar, onNuevo, onError }) {
  const [cierres, setCierres] = useState([])
  const [cargando, setCargando] = useState(true)

  const cargar = useCallback(async () => {
    try {
      const mios = await api.cierres()
      setCierres(mios.cierres || [])
    } catch (err) {
      onError(err.message)
    } finally {
      setCargando(false)
    }
  }, [onError])

  useEffect(() => { cargar() }, [cargar, version])

  const pendientes = cierres.filter(c => c.estado === 'pendiente').length

  return (
    <section className="panel historial" aria-labelledby="historial-titulo">
      <div className="panel__cab">
        <div>
          <span className="antetitulo">Historial</span>
          <h2 className="titulo" id="historial-titulo">Tus <em>cierres</em></h2>
        </div>
        {pendientes > 0 && (
          <span className="marca is-warn">{pendientes} {pendientes === 1 ? 'pendiente' : 'pendientes'}</span>
        )}
      </div>

      {cargando ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : cierres.length === 0 ? (
        <div className="historial__vacio">
          <h3 className="titulo">Aún no nos has mandado <em>ningún cierre</em></h3>
          <p>
            Con «Nuevo cierre» pones los gramos de cada ley, eliges si cierras el metal o pides un
            adelanto, y te fijamos el precio por gramo al enviarlo. Aquí verás cada uno, con su PDF.
          </p>
          {puedeCerrar && (
            <button type="button" className="btn primary" onClick={onNuevo}>
              Nuevo cierre <span className="flecha" aria-hidden="true">→</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="hc__cabecera" aria-hidden="true">
            <span>Referencia</span>
            <span>Fecha</span>
            <span>Modalidad</span>
            <span>Leyes</span>
            <span>Estado</span>
          </div>
          <ul className="historial__lista">
            {cierres.map(c => (
              <Cierre
                key={c.ref}
                cierre={c}
                nuevo={c.ref === nuevo}
                onError={onError}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
