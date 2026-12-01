import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { fmtDate, sinceText } from '../lib/formulas'

// Mensajes del formulario de contacto de la web.
//
// Cada uno llega también por correo al buzón elegido; aquí quedan todos, con
// lo que pasó con ese correo, para que no se pierda ninguno aunque el correo
// falle o se borre. Se marcan como atendidos cuando alguien ha contestado.
//
// Son datos personales: se borran solos a los 6 meses de llegar.

const FILTROS = [
  { valor: 'pendientes', etiqueta: 'Pendientes' },
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'atendidos', etiqueta: 'Atendidos' },
]

// Del buzón, la parte que dice a qué va: «contabilidad», «herramientas».
const buzon = (correo) => String(correo || '').split('@')[0]

function Detalle({ id, onCambio, handleError }) {
  const [mensaje, setMensaje] = useState(null)
  const [estado, setEstado] = useState({ cargando: true, guardando: false, error: null })

  useEffect(() => {
    let vigente = true
    api.mensaje(id)
      .then(data => { if (vigente) { setMensaje(data.mensaje); setEstado({ cargando: false, guardando: false, error: null }) } })
      .catch(err => { if (!vigente || handleError(err)) return; setEstado({ cargando: false, guardando: false, error: err.message }) })
    return () => { vigente = false }
  }, [id, handleError])

  const marcar = async (atendido) => {
    setEstado(s => ({ ...s, guardando: true, error: null }))
    try {
      const data = await api.marcarMensaje(id, atendido)
      setMensaje(data.mensaje)
      setEstado({ cargando: false, guardando: false, error: null })
      onCambio()
    } catch (err) {
      if (handleError(err)) return
      setEstado(s => ({ ...s, guardando: false, error: err.message }))
    }
  }

  if (estado.cargando) return <div className="skeleton" style={{ height: 90 }} />
  if (!mensaje) return <p className="note tight">{estado.error || 'Ese mensaje ya no está.'}</p>

  const asunto = encodeURIComponent('Tu mensaje a Te Quiero Metales')
  return (
    <div className="mensaje__detalle">
      {estado.error && <div className="alert error" role="alert">{estado.error}</div>}
      <p className="mensaje__texto">{mensaje.mensaje || <span className="muted">Sin mensaje: solo dejó sus datos para que le contactéis.</span>}</p>
      <dl className="datos">
        <div><dt>Recibido</dt><dd>{fmtDate(mensaje.creadoEn)} · {sinceText(mensaje.creadoEn)}</dd></div>
        <div>
          <dt>Correo a {buzon(mensaje.destino)}</dt>
          <dd>
            {mensaje.correo?.enviado
              ? 'Salió bien'
              : <span className="warn">No salió{mensaje.correo?.motivo === 'sin-proveedor' ? ': no hay proveedor de correo configurado' : ''}. Solo está aquí.</span>}
          </dd>
        </div>
        {mensaje.privacidad && (
          <div><dt>Privacidad</dt><dd>Aceptada el {fmtDate(mensaje.privacidad.aceptadoEn)} (versión {mensaje.privacidad.version})</dd></div>
        )}
        {mensaje.atendido && (
          <div><dt>Atendido</dt><dd>{fmtDate(mensaje.atendidoEn)} · {mensaje.atendidoPor}</dd></div>
        )}
      </dl>
      <div className="ficha__acciones">
        <a className="btn small" href={`mailto:${mensaje.email}?subject=${asunto}`}>Responder por correo</a>
        <a className="btn small" href={`tel:${String(mensaje.telefono).replace(/[^\d+]/g, '')}`}>Llamar · {mensaje.telefono}</a>
        {mensaje.atendido ? (
          <button className="btn small" onClick={() => marcar(false)} disabled={estado.guardando}>Volver a pendiente</button>
        ) : (
          <button className="btn small primary" onClick={() => marcar(true)} disabled={estado.guardando}>
            {estado.guardando ? 'Guardando…' : 'Marcar como atendido'}
          </button>
        )}
      </div>
    </div>
  )
}

export function Mensajes({ p }) {
  const { handleError, mensajes, cargarMensajes } = p
  const [filtro, setFiltro] = useState('pendientes')
  const [abierto, setAbierto] = useState(null)

  useEffect(() => { cargarMensajes() }, [cargarMensajes])

  const lista = useMemo(() => {
    if (filtro === 'pendientes') return mensajes.lista.filter(m => !m.atendido)
    if (filtro === 'atendidos') return mensajes.lista.filter(m => m.atendido)
    return mensajes.lista
  }, [mensajes.lista, filtro])

  return (
    <div className="view">
      <section className="panel">
        <div className="filtros">
          {FILTROS.map(f => (
            <button
              key={f.valor}
              className={`chip${filtro === f.valor ? ' on' : ''}`}
              onClick={() => setFiltro(f.valor)}
            >
              {f.etiqueta}
              {f.valor === 'pendientes' && mensajes.pendientes > 0 && ` · ${mensajes.pendientes}`}
            </button>
          ))}
        </div>

        {mensajes.cargando && !mensajes.lista.length ? (
          <div className="skeleton" style={{ height: 160, marginTop: 16 }} />
        ) : lista.length === 0 ? (
          <div className="empty-block">
            <h4>{filtro === 'pendientes' ? 'No hay mensajes por atender' : 'No hay mensajes'}</h4>
            <p>
              Aquí llegan los mensajes del formulario «Envíanos un mensaje» de la web. Cada uno os llega
              también por correo, con «responder a» la persona que lo escribió.
            </p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="mini wide mensajes">
              <thead>
                <tr>
                  <th>Recibido</th>
                  <th>De</th>
                  <th>Contacto</th>
                  <th>Mensaje</th>
                  <th>Para</th>
                  <th>Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lista.map(m => (
                  <MensajeFila
                    key={m.id}
                    m={m}
                    abierto={abierto === m.id}
                    onAbrir={() => setAbierto(a => (a === m.id ? null : m.id))}
                    onCambio={() => cargarMensajes({ silencioso: true })}
                    handleError={handleError}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="note">
          Los mensajes se borran solos a los {Math.round((mensajes.conservarDias || 183) / 30.5)} meses de llegar,
          porque llevan datos personales. Los correos que os hayan llegado no se tocan.
        </p>
      </section>
    </div>
  )
}

function MensajeFila({ m, abierto, onAbrir, onCambio, handleError }) {
  return (
    <>
      <tr className={abierto ? 'is-open' : ''}>
        <td>
          {fmtDate(m.creadoEn)}
          <small>{sinceText(m.creadoEn)}</small>
        </td>
        <td>
          <b>{m.nombre}</b>
          {m.empresa && <small>{m.empresa}</small>}
        </td>
        <td>
          <a href={`tel:${String(m.telefono).replace(/[^\d+]/g, '')}`}>{m.telefono}</a>
          <small><a href={`mailto:${m.email}`}>{m.email}</a></small>
        </td>
        <td className="mensajes__extracto">
          {m.extracto || <span className="muted">Sin mensaje</span>}
        </td>
        <td>
          {buzon(m.destino)}
          {m.correo && !m.correo.enviado && <small className="warn">el correo no salió</small>}
        </td>
        <td>
          <span className={`marca ${m.atendido ? 'is-ok' : 'is-warn'}`}>{m.atendido ? 'Atendido' : 'Pendiente'}</span>
        </td>
        <td className="right">
          <button className="btn small" onClick={onAbrir} aria-expanded={abierto}>{abierto ? 'Cerrar' : 'Abrir'}</button>
        </td>
      </tr>
      {abierto && (
        <tr className="mensajes__fila-detalle">
          <td colSpan={7}>
            <Detalle id={m.id} onCambio={onCambio} handleError={handleError} />
          </td>
        </tr>
      )}
    </>
  )
}
