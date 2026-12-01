import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { fmtDec, fmtDate, sinceText, METALS } from '../lib/formulas'
import { ZONA } from '../../shared/formato'
import { sonar, pedirPermiso, hayNotificaciones } from '../lib/avisos'
import { InterruptorCierres } from '../components/InterruptorCierres'

// Bandeja de cierres: lo que los clientes piden desde el portal y aquí se
// confirma o se rechaza.
//
// Cada solicitud lleva el precio congelado, y ese precio no caduca: vale hasta
// que TQM decide. Es política de la casa.
//
// Antes de confirmar, el lote se puede ajustar: los gramos que diga la báscula
// y, si se ha pactado otra cosa, el precio. Lo que pidió el cliente se guarda
// aparte y cada ajuste queda firmado con quién lo hizo.

const ESTADOS = {
  pendiente: { etiqueta: 'Pendiente', tono: 'warn' },
  confirmado: { etiqueta: 'Confirmado', tono: 'ok' },
  rechazado: { etiqueta: 'Rechazado', tono: 'bad' },
  anulado: { etiqueta: 'Anulado', tono: 'info' },
}
// Las anuladas de antes las anulaba la tienda; ahora solo TQM anula, y solo lo
// que ya estaba confirmado.
const etiquetaDe = (c) => (c.estado === 'anulado' && c.decididoPor === 'cliente' && !c.anuladoPor
  ? 'Anulado por el cliente'
  : (ESTADOS[c.estado] || ESTADOS.pendiente).etiqueta)

// Lo que pide la tienda. Las dos fijan el precio; el adelanto pide además
// cobrar antes, y eso hay que hablarlo al llamar: va destacado.
const MODALIDADES = {
  cierre: { etiqueta: 'Cerrar metal', corta: 'Cierre', clase: 'is-info' },
  adelanto: { etiqueta: 'Pedir adelanto', corta: 'Adelanto', clase: 'is-adelanto' },
}
const modalidadDe = (c) => MODALIDADES[c?.modalidad] || MODALIDADES.cierre

const FILTROS = [
  { valor: 'pendiente', etiqueta: 'Pendientes' },
  { valor: '', etiqueta: 'Todos' },
  { valor: 'confirmado', etiqueta: 'Confirmados' },
  { valor: 'rechazado', etiqueta: 'Rechazados' },
]

// «2026-11» → «noviembre de 2026».
const fmtMes = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', month: 'long', year: 'numeric' })
const nombreMes = (mes) => {
  const [y, m] = String(mes).split('-').map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(m)) return mes
  const texto = fmtMes.format(new Date(Date.UTC(y, m - 1, 1)))
  // Solo la primera letra en mayúscula: «Noviembre de 2026», no «Noviembre De 2026».
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

// Lo tecleado en una casilla del ajuste → número. null es «no es un número».
function num(valor) {
  const texto = String(valor ?? '').trim().replace(',', '.')
  if (!texto) return null
  const n = Number(texto)
  return Number.isFinite(n) ? n : null
}

// Al revés: el número tal y como se escribe aquí, sin separador de miles, que
// si no no se puede volver a leer.
const campo = (n) => (n == null ? '' : String(n).replace('.', ','))

// ─── El lote en modo edición ─────────────────────────────────────────────────
//
// Los gramos y el precio de cada línea, más quitar y añadir leyes. El importe
// se recalcula según se escribe, pero el que vale es el que rehace el servidor
// al guardar: aquí solo se está viendo lo que va a salir.

function Ajuste({
  ajuste, market, guardando, error,
  onTocar, onQuitar, onAnadir, onMotivo, onGuardar, onCancelar,
}) {
  const [nueva, setNueva] = useState('')

  const importe = (l) => {
    const g = num(l.gramos)
    const p = num(l.precioGramo)
    return g != null && p != null ? g * p : null
  }

  const gramos = ajuste.lineas.reduce((s, l) => s + (num(l.gramos) || 0), 0)
  const total = ajuste.lineas.reduce((s, l) => s + (importe(l) || 0), 0)
  const aTarifa = ajuste.lineas.filter(l => String(l.precioGramo).trim() === '').length

  const leyes = ['gold', 'silver'].flatMap(metal =>
    (market?.[metal] || []).map(g => ({ metal, key: g.key, label: g.label }))
  )

  return (
    <div className="ajuste">
      {error && <div className="alert error" role="alert">{error}</div>}

      <div className="table-scroll">
        <table className="mini">
          <thead>
            <tr>
              <th>Ley</th>
              <th className="right">Gramos</th>
              <th className="right">€ / gramo</th>
              <th className="right">Importe</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ajuste.lineas.map((l, i) => (
              <tr key={`${l.key}-${i}`}>
                <td>
                  <span className={`bead${l.metal === 'silver' ? ' silver' : ''}`} aria-hidden="true" />
                  {l.label}
                </td>
                <td className="right">
                  <input
                    className="input num"
                    type="text"
                    inputMode="decimal"
                    value={l.gramos}
                    aria-label={`Gramos de ${l.label}`}
                    onChange={(e) => onTocar(i, { gramos: e.target.value })}
                  />
                </td>
                <td className="right">
                  <input
                    className="input num"
                    type="text"
                    inputMode="decimal"
                    value={l.precioGramo}
                    placeholder="tarifa"
                    aria-label={`Euros por gramo de ${l.label}`}
                    title="Vacío = el precio de tarifa con la cotización congelada de este cierre"
                    onChange={(e) => onTocar(i, { precioGramo: e.target.value })}
                  />
                </td>
                <td className="right num">
                  {importe(l) == null ? <span className="muted">tarifa</span> : `${fmtDec(importe(l))} €`}
                </td>
                <td className="right">
                  <button
                    className="btn icon danger"
                    onClick={() => onQuitar(i)}
                    aria-label={`Quitar ${l.label}`}
                    title="Quitar esta línea"
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="total">
        <span>
          {fmtDec(gramos, 2)} gramos en total
          {aTarifa > 0 && ` · ${aTarifa} ${aTarifa === 1 ? 'línea va' : 'líneas van'} a tarifa`}
        </span>
        <b>{fmtDec(total)} €</b>
      </div>

      <div className="ajuste__pie">
        <label className="cell">
          <span className="sr-only">Añadir una ley</span>
          <select
            className="select"
            value={nueva}
            onChange={(e) => {
              const [metal, key] = e.target.value.split(':')
              if (key) onAnadir(metal, key)
              setNueva('')
            }}
          >
            <option value="">Añadir una ley…</option>
            {leyes.map(l => (
              <option key={`${l.metal}:${l.key}`} value={`${l.metal}:${l.key}`}>{l.label}</option>
            ))}
          </select>
        </label>

        <label className="cell ajuste__motivo">
          <span className="sr-only">Motivo del ajuste</span>
          <input
            className="input"
            type="text"
            maxLength={200}
            value={ajuste.motivo}
            placeholder="Motivo (queda en el historial, el cliente no lo ve)"
            onChange={(e) => onMotivo(e.target.value)}
          />
        </label>
      </div>

      <p className="note tight">
        Los gramos son los que diga la báscula. El precio vacío es el de tarifa con la
        cotización congelada de este cierre; si escribes otro, queda marcado como puesto a
        mano, también en el justificante.
      </p>

      <div className="ficha__acciones">
        <button className="btn" onClick={onCancelar} disabled={guardando}>Cancelar</button>
        <button className="btn primary" onClick={onGuardar} disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar ajuste'}
        </button>
      </div>
    </div>
  )
}

// ─── El bloque para el ERP ───────────────────────────────────────────────────
//
// Una fila por línea del lote, con la referencia y el cliente repetidos, para
// que cada fila valga por sí sola al pegarla. Lo prepara el servidor: si el
// papel del cliente y lo que entra en contabilidad salieran de sitios
// distintos, algún día no cuadrarían.

function ParaElERP({ refCierre, handleError }) {
  const [csv, setCsv] = useState(null)
  const [estado, setEstado] = useState({ error: null, copiado: false })

  useEffect(() => {
    let vivo = true
    api.csvCierre(refCierre)
      .then(texto => { if (vivo) setCsv(texto) })
      .catch(err => {
        if (handleError(err)) return
        if (vivo) setEstado(s => ({ ...s, error: err.message }))
      })
    return () => { vivo = false }
  }, [refCierre, handleError])

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(csv)
      setEstado(s => ({ ...s, copiado: true, error: null }))
      setTimeout(() => setEstado(s => ({ ...s, copiado: false })), 2500)
    } catch {
      // Algunos navegadores solo dejan copiar sobre HTTPS. El texto está a la
      // vista, así que siempre queda seleccionarlo a mano.
      setEstado(s => ({ ...s, error: 'El navegador no ha dejado copiar. Selecciona el bloque y cópialo a mano.' }))
    }
  }

  return (
    <section className="panel">
      <div className="panel__head">
        <h3 className="panel__title">Para el ERP</h3>
        <div className="panel__botones">
          <button className="btn small" onClick={copiar} disabled={!csv}>
            {estado.copiado ? 'Copiado' : 'Copiar'}
          </button>
          <a className="btn small" href={api.urlCsvCierre(refCierre)}>Descargar CSV</a>
        </div>
      </div>

      {estado.error && <div className="alert error" role="alert">{estado.error}</div>}

      {csv
        ? <pre className="erp">{csv}</pre>
        : <div className="skeleton" style={{ height: 68 }} />}

      <p className="note tight">
        Punto y coma como separador y coma decimal, sin separador de miles: un Excel en
        español lo abre tal cual y una importación no se come ningún cero.
      </p>
    </section>
  )
}

function Detalle({ refCierre, onCerrar, onCambio, handleError, market }) {
  const [cierre, setCierre] = useState(null)
  const [nota, setNota] = useState('')
  const [motivoAnular, setMotivoAnular] = useState('')
  // null mientras no se está ajustando: el lote se enseña, no se edita.
  const [ajuste, setAjuste] = useState(null)
  const [estado, setEstado] = useState({ cargando: true, guardando: false, error: null, aviso: null })

  const cargar = useCallback(async () => {
    setEstado(s => ({ ...s, cargando: true, error: null }))
    try {
      const data = await api.cierre(refCierre)
      setCierre(data.cierre)
      setEstado({ cargando: false, guardando: false, error: null, aviso: null })
    } catch (err) {
      if (handleError(err)) return
      setEstado({ cargando: false, guardando: false, error: err.message, aviso: null })
    }
  }, [refCierre, handleError])

  useEffect(() => { cargar() }, [cargar])

  const decidir = async (accion) => {
    if (accion === 'rechazar' && !nota.trim()) {
      setEstado(s => ({ ...s, error: 'Escribe el motivo: el cliente lo va a leer.' }))
      return
    }
    if (accion === 'confirmar' &&
        !window.confirm(`¿Confirmar ${cierre.ref} por ${fmtDec(cierre.total)} €? A partir de ahí, ese es el precio.`)) return

    setEstado(s => ({ ...s, guardando: true, error: null, aviso: null }))
    try {
      const data = await api.decidirCierre({
        ref: cierre.ref,
        accion,
        nota,
        // Se envía el total que se está viendo: si por lo que sea ya no es ese,
        // el servidor lo para en vez de confirmar otra cosa.
        totalVisto: accion === 'confirmar' ? cierre.total : undefined,
      })
      setCierre(data.cierre)
      setNota('')
      setEstado({ cargando: false, guardando: false, error: null, aviso: null })
      onCambio()
    } catch (err) {
      if (handleError(err)) return
      // 409 con el cierre como está ahora: otra persona lo ha decidido, o el
      // total ya no es el que se veía. Se enseña lo último y se avisa.
      if (err.payload?.cierre) {
        setCierre(err.payload.cierre)
        setEstado({ cargando: false, guardando: false, error: null, aviso: err.message })
        onCambio()
        return
      }
      setEstado(s => ({ ...s, guardando: false, error: err.message }))
    }
  }

  // ── Anular un cierre confirmado ──────────────────────────────────────────
  const anular = async () => {
    if (!motivoAnular.trim()) {
      setEstado(s => ({ ...s, error: 'Escribe el motivo: la tienda lo va a leer.' }))
      return
    }
    if (!window.confirm(`¿Anular el cierre ${cierre.ref}? Deja de valer el precio cerrado y la tienda lo verá anulado.`)) return
    setEstado(s => ({ ...s, guardando: true, error: null, aviso: null }))
    try {
      const data = await api.anularCierre(cierre.ref, motivoAnular.trim())
      setCierre(data.cierre)
      setMotivoAnular('')
      setEstado({ cargando: false, guardando: false, error: null, aviso: null })
      onCambio()
    } catch (err) {
      if (handleError(err)) return
      if (err.payload?.cierre) setCierre(err.payload.cierre)
      setEstado(s => ({ ...s, guardando: false, error: err.message }))
    }
  }

  // ── Ajuste del lote ───────────────────────────────────────────────────────

  const abrirAjuste = () => {
    setEstado(s => ({ ...s, error: null, aviso: null }))
    setAjuste({
      motivo: '',
      lineas: cierre.lineas.map(l => ({
        metal: l.metal,
        key: l.key,
        label: l.label,
        gramos: campo(l.gramos),
        // El precio se enseña para poder cambiarlo; vaciarlo devuelve la línea
        // a la tarifa.
        precioGramo: campo(l.precioGramo),
      })),
    })
  }

  const tocarLinea = (i, cambio) => setAjuste(a => ({
    ...a,
    lineas: a.lineas.map((l, j) => (j === i ? { ...l, ...cambio } : l)),
  }))

  const quitarLinea = (i) => setAjuste(a => ({ ...a, lineas: a.lineas.filter((_, j) => j !== i) }))

  const anadirLinea = (metal, key) => {
    const ley = (market?.[metal] || []).find(g => g.key === key)
    if (!ley) return
    setAjuste(a => ({
      ...a,
      // Sin precio: lo pone el servidor con la tarifa del fixing congelado de
      // este cierre, que no es el de ahora mismo.
      lineas: [...a.lineas, { metal, key: ley.key, label: ley.label, gramos: '', precioGramo: '' }],
    }))
  }

  const guardarAjuste = async () => {
    const lineas = ajuste.lineas.map(l => ({
      metal: l.metal,
      key: l.key,
      gramos: num(l.gramos),
      precioGramo: String(l.precioGramo).trim() === '' ? null : num(l.precioGramo),
    }))

    if (!lineas.length) {
      setEstado(s => ({ ...s, error: 'Un cierre no puede quedarse sin líneas. Si no vale, recházalo.' }))
      return
    }
    if (lineas.some(l => l.gramos == null || l.gramos <= 0)) {
      setEstado(s => ({ ...s, error: 'Hay gramos sin poner o mal escritos.' }))
      return
    }
    if (lineas.some(l => l.precioGramo !== null && (l.precioGramo == null || l.precioGramo <= 0))) {
      setEstado(s => ({ ...s, error: 'Hay algún precio mal escrito. Déjalo vacío para usar la tarifa.' }))
      return
    }

    setEstado(s => ({ ...s, guardando: true, error: null, aviso: null }))
    try {
      const data = await api.ajustarCierre({ ref: cierre.ref, motivo: ajuste.motivo, lineas })
      setCierre(data.cierre)
      setAjuste(null)
      setEstado({ cargando: false, guardando: false, error: null, aviso: null })
      onCambio()
    } catch (err) {
      if (handleError(err)) return
      const details = err.payload?.details
      setEstado(s => ({
        ...s,
        guardando: false,
        error: details?.length ? `${err.message}: ${details.join(' · ')}` : err.message,
      }))
    }
  }

  if (estado.cargando) return <div className="skeleton" style={{ height: 260 }} />
  if (!cierre) {
    return (
      <section className="panel">
        <p className="note">{estado.error || 'No se ha encontrado el cierre.'}</p>
        <button className="btn" onClick={onCerrar}>Volver a la bandeja</button>
      </section>
    )
  }

  const cfg = ESTADOS[cierre.estado] || ESTADOS.pendiente
  const modalidad = modalidadDe(cierre)
  const correos = cierre.correos

  return (
    <div className="view">
      <div className="ficha__top">
        <button className="linky" onClick={onCerrar}>← Todos los cierres</button>
        <span className={`marca is-${cfg.tono}`}>{etiquetaDe(cierre)}</span>
        {/* La confirmación es una llamada: el teléfono, a un clic. */}
        {cierre.estado === 'pendiente' && cierre.cliente.telefono && (
          <a className="btn small primary ficha__llamar" href={`tel:${cierre.cliente.telefono}`}>
            Llamar a {cierre.cliente.persona || 'la tienda'} · {cierre.cliente.telefono}
          </a>
        )}
      </div>

      {cierre.formulasRespaldo && (
        <div className="alert warn" role="alert">
          <strong>Valorado con las fórmulas de respaldo.</strong> Cuando se pidió (o se ajustó) no se
          pudieron leer las fórmulas publicadas. Revisa el precio por gramo antes de confirmarlo.
        </div>
      )}

      <section className="panel">
        <h3 className="panel__title ref">{cierre.ref}</h3>
        <dl className="datos">
          <div>
            <dt>Modalidad</dt>
            <dd>
              <span className={`marca ${modalidad.clase}`}>{modalidad.etiqueta}</span>
              {cierre.modalidad === 'adelanto' && (
                <small>Quiere cobrar por adelantado, antes de que llegue o se ensaye el metal. Las condiciones se hablan al llamar.</small>
              )}
            </dd>
          </div>
          <div><dt>Cliente</dt><dd>{cierre.cliente.razonSocial} · <span className="ref">{cierre.cliente.cif}</span></dd></div>
          <div>
            <dt>Contacto</dt>
            <dd>
              {cierre.cliente.persona} · <a href={`tel:${cierre.cliente.telefono}`}>{cierre.cliente.telefono}</a>
              {cierre.cliente.telefonoTienda && (
                <> · tienda <a href={`tel:${cierre.cliente.telefonoTienda}`}>{cierre.cliente.telefonoTienda}</a></>
              )}
            </dd>
          </div>
          <div><dt>Pedido</dt><dd>{fmtDate(cierre.creadoEn)} · {sinceText(cierre.creadoEn)}</dd></div>
          {correos && (
            <div>
              <dt>Correos</dt>
              <dd>
                {correos.cliente?.enviado
                  ? <>Resumen enviado a la tienda{correos.cliente.para ? ` (${correos.cliente.para})` : ''}</>
                  : <span className="warn">No le salió el resumen a la tienda{correos.cliente?.motivo === 'sin-proveedor' ? ': no hay proveedor de correo' : ''}</span>}
                <small>
                  {correos.tqm?.enviado
                    ? 'El aviso a TQM salió.'
                    : correos.tqm?.motivo === 'sin-destinatario'
                      ? 'Sin aviso por correo a TQM: falta CORREO_AVISOS.'
                      : correos.tqm?.motivo === 'sin-proveedor'
                        ? 'Tampoco salió el aviso a TQM.'
                        : 'El aviso a TQM no salió.'}
                </small>
              </dd>
            </div>
          )}
          {cierre.estado === 'pendiente' && (
            <div>
              <dt>Reserva de precio</dt>
              <dd>Sin caducidad: vale hasta que se decida</dd>
            </div>
          )}
          <div>
            <dt>Cotización congelada</dt>
            <dd className="num">
              Oro {fmtDec(cierre.fixing?.gold)} € · Plata {fmtDec(cierre.fixing?.silver)} € la onza
              {cierre.formulasVersion != null && <small>Fórmulas versión {cierre.formulasVersion}</small>}
            </dd>
          </div>
          {cierre.decididoEn && (
            <div>
              <dt>{cierre.estado === 'rechazado' ? 'Rechazado' : cierre.decididoPor === 'cliente' ? 'Anulado' : 'Confirmado'}</dt>
              <dd>{fmtDate(cierre.decididoEn)} · {cierre.decididoPor}</dd>
            </div>
          )}
          {cierre.anuladoEn && (
            <div>
              <dt>Anulado</dt>
              <dd>{fmtDate(cierre.anuladoEn)} · {cierre.anuladoPor}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="panel">
        <div className="panel__head">
          <h3 className="panel__title">El lote</h3>
          <div className="panel__botones">
            {cierre.estado === 'pendiente' && !ajuste && (
              <button className="btn small" onClick={abrirAjuste}>Ajustar el lote</button>
            )}
            <a className="btn small" href={api.urlJustificante(cierre.ref)}>Justificante PDF</a>
          </div>
        </div>

        {ajuste ? (
          <Ajuste
            ajuste={ajuste}
            market={market}
            guardando={estado.guardando}
            onTocar={tocarLinea}
            onQuitar={quitarLinea}
            onAnadir={anadirLinea}
            onMotivo={(motivo) => setAjuste(a => ({ ...a, motivo }))}
            onGuardar={guardarAjuste}
            onCancelar={() => setAjuste(null)}
            error={estado.error}
          />
        ) : (
          <>
            <div className="table-scroll">
              <table className="mini">
                <thead>
                  <tr>
                    <th>Ley</th>
                    <th className="right">Gramos</th>
                    <th className="right">€ / gramo</th>
                    <th className="right">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {cierre.lineas.map((l, i) => (
                    <tr key={i}>
                      <td>
                        <span className={`bead${l.metal === 'silver' ? ' silver' : ''}`} aria-hidden="true" />
                        {l.label}
                      </td>
                      <td className="right num">{fmtDec(l.gramos, 2)}</td>
                      <td className="right num">
                        {fmtDec(l.precioGramo, METALS[l.metal].decimals)} €
                        {l.precioManual && (
                          <small className="warn">
                            a mano · tarifa {fmtDec(l.precioTarifa, METALS[l.metal].decimals)} €
                          </small>
                        )}
                      </td>
                      <td className="right num">{fmtDec(l.importe)} €</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="total">
              <span>{fmtDec(cierre.gramos, 2)} gramos en total</span>
              <b>{fmtDec(cierre.total)} €</b>
            </div>

            {cierre.pedido && (
              <p className="note tight">
                El cliente pidió <b>{fmtDec(cierre.pedido.gramos, 2)} gramos</b> por{' '}
                <b>{fmtDec(cierre.pedido.total)} €</b>
                {cierre.ajustadoPor && <> · ajustado por {cierre.ajustadoPor} el {fmtDate(cierre.ajustadoEn)}</>}
                {cierre.ajustes?.at(-1)?.motivo && <> · {cierre.ajustes.at(-1).motivo}</>}
              </p>
            )}
          </>
        )}
      </section>

      {/* Se vuelve a pedir cuando el cierre cambia (ajuste, confirmación,
          anulación): el bloque tiene que decir el estado y el lote de ahora. */}
      <ParaElERP
        key={`${cierre.ref}·${cierre.estado}·${cierre.total}·${cierre.ajustadoEn || ''}`}
        refCierre={cierre.ref}
        handleError={handleError}
      />

      {cierre.estado === 'pendiente' && (
        <section className="panel">
          <h3 className="panel__title">Decisión</h3>

          {estado.aviso && <div className="alert warn" role="alert">{estado.aviso}</div>}
          {estado.error && <div className="alert error" role="alert">{estado.error}</div>}

          <label className="label" htmlFor="nota-cierre">Nota para el cliente</label>
          <textarea
            id="nota-cierre"
            className="input"
            rows={2}
            maxLength={400}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Obligatoria si lo rechazas. El cliente la lee tal cual."
          />

          <div className="ficha__acciones">
            <button className="btn small danger" onClick={() => decidir('rechazar')} disabled={estado.guardando}>
              Rechazar
            </button>
            <button className="btn primary" onClick={() => decidir('confirmar')} disabled={estado.guardando}>
              {estado.guardando ? 'Guardando…' : `Confirmar ${fmtDec(cierre.total)} €`}
            </button>
          </div>
        </section>
      )}

      {cierre.nota && cierre.estado !== 'pendiente' && (
        <section className="panel">
          <h3 className="panel__title">Nota</h3>
          <p className="note tight">{cierre.nota}</p>
        </section>
      )}

      {cierre.motivoAnulacion && (
        <section className="panel">
          <h3 className="panel__title">Motivo de la anulación</h3>
          <p className="note tight">{cierre.motivoAnulacion}</p>
        </section>
      )}

      {/* Un cierre confirmado es definitivo, salvo error: entonces lo anula
          TQM, con motivo, y la tienda lo ve. */}
      {cierre.estado === 'confirmado' && (
        <section className="panel">
          <h3 className="panel__title">Anular el cierre</h3>
          <p className="note tight">
            Solo si hubo un error. El cierre deja de valer, la tienda lo ve anulado con este motivo y
            queda firmado con tu nombre.
          </p>
          {estado.aviso && <div className="alert warn" role="alert">{estado.aviso}</div>}
          {estado.error && <div className="alert error" role="alert">{estado.error}</div>}
          <label className="label" htmlFor="motivo-anular">Motivo para la tienda</label>
          <textarea
            id="motivo-anular"
            className="input"
            rows={2}
            maxLength={400}
            value={motivoAnular}
            onChange={(e) => setMotivoAnular(e.target.value)}
            placeholder="Obligatorio. La tienda lo lee tal cual."
          />
          <div className="ficha__acciones">
            <button className="btn small danger" onClick={anular} disabled={estado.guardando}>
              {estado.guardando ? 'Guardando…' : 'Anular el cierre'}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}

// ─── Horario y festivos ──────────────────────────────────────────────────────
//
// Cuándo pueden pedir cierres las tiendas: de lunes a viernes, de 7:00 a
// 17:00, hora de Canarias. Los festivos los apunta TQM aquí, uno a uno; en un
// festivo el portal no deja enviar nada. Se guarda la lista entera de una vez.

const fmtFestivo = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
})
const fmtApertura = new Intl.DateTimeFormat('es-ES', {
  timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
})

function Horario({ handleError, notify }) {
  const [datos, setDatos] = useState(null)
  const [lista, setLista] = useState([])
  const [nuevo, setNuevo] = useState({ fecha: '', nombre: '' })
  const [estado, setEstado] = useState({ guardando: false, error: null })

  const cargar = useCallback(async () => {
    try {
      const data = await api.horario()
      setDatos(data)
      setLista(data.festivos || [])
    } catch (err) {
      if (handleError(err)) return
      setEstado(s => ({ ...s, error: err.message }))
    }
  }, [handleError])

  useEffect(() => { cargar() }, [cargar])

  const sinGuardar = datos && JSON.stringify(lista) !== JSON.stringify(datos.festivos || [])

  const anadir = (e) => {
    e.preventDefault()
    if (!nuevo.fecha) return
    const siguiente = [...lista.filter(f => f.fecha !== nuevo.fecha), { fecha: nuevo.fecha, nombre: nuevo.nombre.trim() }]
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
    setLista(siguiente)
    setNuevo({ fecha: '', nombre: '' })
  }

  const guardar = async () => {
    setEstado({ guardando: true, error: null })
    try {
      const data = await api.guardarFestivos(lista)
      setDatos(d => ({ ...d, festivos: data.festivos, horario: data.horario }))
      setLista(data.festivos)
      setEstado({ guardando: false, error: null })
      notify('Festivos guardados.')
    } catch (err) {
      if (handleError(err)) return
      const details = err.payload?.details
      setEstado({ guardando: false, error: details?.length ? `${err.message}: ${details.join(' · ')}` : err.message })
    }
  }

  const h = datos?.horario
  const hoy = h?.hoy || ''

  return (
    <section className="panel">
      <div className="panel__head">
        <h3 className="panel__title">Horario de cierres</h3>
        {h && (
          <span className={`marca ${h.abierto ? 'is-ok' : h.motivo === 'desactivados' ? 'is-warn' : 'is-info'}`}>
            {h.abierto ? `Abierto hasta las ${h.cierre}` : h.motivo === 'desactivados' ? 'Desactivados' : 'Cerrado ahora'}
          </span>
        )}
      </div>

      <p className="note tight">
        Las tiendas piden cierres de lunes a viernes, de 7:00 a 17:00, hora de Canarias. Fuera de
        ese horario y en los festivos de esta lista, el portal no deja enviar nada; la bandeja y
        las confirmaciones siguen abiertas a cualquier hora.
        {h && !h.abierto && h.abreEn && <> Próxima apertura: <b>{fmtApertura.format(new Date(h.abreEn))}</b>.</>}
        {h?.motivo === 'desactivados' && <> <span className="warn">Ahora mismo los cierres están desactivados: el gerente los activa en Opciones.</span></>}
        {h?.forzado && <> <span className="warn">Horario forzado en desarrollo ({h.forzado}).</span></>}
      </p>

      {estado.error && <div className="alert error" role="alert">{estado.error}</div>}

      {lista.length > 0 ? (
        <ul className="festivos">
          {lista.map(f => (
            <li key={f.fecha} className={f.fecha < hoy ? 'is-pasado' : undefined}>
              <span className="festivos__fecha">{fmtFestivo.format(new Date(`${f.fecha}T12:00:00Z`))}</span>
              <span className="festivos__nombre">{f.nombre || <span className="muted">sin nombre</span>}</span>
              <button
                className="btn icon danger"
                aria-label={`Quitar el festivo del ${f.fecha}`}
                onClick={() => setLista(l => l.filter(x => x.fecha !== f.fecha))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="note">Todavía no hay festivos apuntados.</p>
      )}

      <form className="festivos__nuevo" onSubmit={anadir}>
        <label className="cell">
          <span className="sr-only">Fecha del festivo</span>
          <input
            className="input"
            type="date"
            value={nuevo.fecha}
            onChange={(e) => setNuevo(n => ({ ...n, fecha: e.target.value }))}
            required
          />
        </label>
        <label className="cell festivos__campo-nombre">
          <span className="sr-only">Nombre</span>
          <input
            className="input"
            type="text"
            maxLength={60}
            value={nuevo.nombre}
            placeholder="Día de Canarias, Navidad…"
            onChange={(e) => setNuevo(n => ({ ...n, nombre: e.target.value }))}
          />
        </label>
        <button className="btn" type="submit">Añadir</button>
        <button
          className={`btn primary${sinGuardar ? ' armed' : ''}`}
          type="button"
          onClick={guardar}
          disabled={!sinGuardar || estado.guardando}
        >
          {estado.guardando ? 'Guardando…' : 'Guardar festivos'}
        </button>
      </form>
    </section>
  )
}

// ─── Avisos de cierres ───────────────────────────────────────────────────────
//
// Están aquí y no en Opciones porque les sirven a las dos cuentas del panel, y
// la de administración no tiene Opciones. Son de este navegador: no se publican.

function Avisos({ prefs, setPrefs }) {
  const set = (key) => (value) => setPrefs(x => ({ ...x, [key]: value }))

  // La notificación del navegador necesita permiso: se pide al activarla, y si
  // se deniega, la casilla no se queda marcada fingiendo que funciona.
  const [permiso, setPermiso] = useState(() => (hayNotificaciones() ? Notification.permission : 'no-disponible'))
  const cambiarNavegador = async (activar) => {
    if (!activar) { set('avisoNavegador')(false); return }
    const ok = await pedirPermiso()
    setPermiso(hayNotificaciones() ? Notification.permission : 'no-disponible')
    set('avisoNavegador')(ok)
  }

  return (
    <section className="panel">
      <h3 className="panel__title">Avisos de cierres</h3>
      <p className="note tight">
        Cuando una tienda manda un cierre, te llega el correo y sale una franja arriba en todas
        las secciones del panel hasta que lo confirmes o lo rechaces. Esto es además, y solo en
        este navegador.
      </p>

      <label className="option option--check">
        <input
          type="checkbox"
          checked={prefs.avisoSonido}
          onChange={(e) => set('avisoSonido')(e.target.checked)}
        />
        <span className="option__text">
          <span className="label">Sonar cuando entra un cierre nuevo</span>
          <span className="note tight">
            Dos notas cortas. El navegador solo deja sonar después de haber tocado el panel una vez.{' '}
            <button type="button" className="linky" onClick={sonar}>Probar el sonido</button>
          </span>
        </span>
      </label>

      <label className="option option--check">
        <input
          type="checkbox"
          checked={prefs.avisoNavegador && permiso === 'granted'}
          disabled={permiso === 'no-disponible'}
          onChange={(e) => cambiarNavegador(e.target.checked)}
        />
        <span className="option__text">
          <span className="label">Aviso del navegador</span>
          <span className="note tight">
            {permiso === 'denied'
              ? 'El navegador tiene bloqueados los avisos de esta web. Se cambia en los permisos del sitio, junto a la dirección.'
              : permiso === 'no-disponible'
                ? 'Este navegador no admite avisos.'
                : 'Sale aunque el panel esté en otra pestaña o minimizado. Al activarlo, el navegador te pedirá permiso.'}
          </span>
        </span>
      </label>
    </section>
  )
}

export function Cierres({ p }) {
  const { handleError, cierres, cargarCierres, abrirCierre, cierreAbierto } = p
  const [filtro, setFiltro] = useState('pendiente')
  // Al activar o desactivar desde el aviso, el bloque del horario se vuelve a leer.
  const [cambiosInterruptor, setCambiosInterruptor] = useState(0)

  useEffect(() => { cargarCierres() }, [cargarCierres])

  // Al volver de una ficha se pide la bandeja otra vez, sin esqueleto: puede
  // que otra persona haya tocado algo mientras se miraba el cierre.
  const volverABandeja = useCallback(() => {
    abrirCierre(null)
    cargarCierres({ silencioso: true })
  }, [abrirCierre, cargarCierres])

  if (cierreAbierto) {
    return (
      <Detalle
        refCierre={cierreAbierto}
        onCerrar={volverABandeja}
        onCambio={cargarCierres}
        handleError={handleError}
        market={p.market}
      />
    )
  }

  const lista = filtro ? cierres.lista.filter(c => c.estado === filtro) : cierres.lista
  const meses = cierres.meses || []

  return (
    <div className="view">
      <InterruptorCierres p={p} compacto onCambio={() => setCambiosInterruptor(n => n + 1)} />
      <section className="panel">
        <div className="filtros">
          {FILTROS.map(f => (
            <button
              key={f.valor || 'todos'}
              className={`chip${filtro === f.valor ? ' on' : ''}`}
              onClick={() => setFiltro(f.valor)}
            >
              {f.etiqueta}
              {f.valor === 'pendiente' && cierres.pendientes > 0 && ` · ${cierres.pendientes}`}
            </button>
          ))}
          {/* El histórico va por meses. Las pendientes salen siempre, sean del
              mes que sean: ninguna se queda sin ver. */}
          {meses.length > 0 && (
            <label className="field-inline cierres__mes">
              <span>Mes</span>
              <select
                className="select"
                value={cierres.mes || meses[0]}
                onChange={(e) => cargarCierres({ mes: e.target.value })}
              >
                {meses.map(m => <option key={m} value={m}>{nombreMes(m)}</option>)}
              </select>
            </label>
          )}
        </div>
        {filtro !== 'pendiente' && cierres.mes && (
          <p className="note tight">
            Lo pedido en {nombreMes(cierres.mes)}, y además todo lo que sigue pendiente.
          </p>
        )}

        {cierres.cargando ? (
          <div className="skeleton" style={{ height: 160, marginTop: 16 }} />
        ) : lista.length === 0 ? (
          <div className="empty-block">
            <h4>No hay cierres {filtro ? 'en este estado' : 'todavía'}</h4>
            <p>
              Los piden los clientes aprobados desde el portal. Cuando llegue uno, aparecerá
              aquí con su precio reservado, que vale hasta que lo decidáis.
            </p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="mini wide">
              <thead>
                <tr>
                  <th>Referencia</th>
                  <th>Cliente</th>
                  <th>Modalidad</th>
                  <th className="right">Gramos</th>
                  <th className="right">Total</th>
                  <th>Pedido</th>
                  <th>Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lista.map(c => {
                  return (
                    <tr key={c.ref}>
                      <td>
                        <button className="linky ref" onClick={() => abrirCierre(c.ref)}>{c.ref}</button>
                        {c.formulasRespaldo && (
                          <small className="warn" title="Valorado con las fórmulas de respaldo: revisa el precio">respaldo</small>
                        )}
                      </td>
                      <td>{c.razonSocial}</td>
                      <td><span className={`marca ${modalidadDe(c).clase}`}>{modalidadDe(c).corta}</span></td>
                      <td className="right num">{fmtDec(c.gramos, 2)}</td>
                      <td className="right num"><b>{fmtDec(c.total)} €</b></td>
                      <td>{sinceText(c.creadoEn)}</td>
                      <td><span className={`marca is-${(ESTADOS[c.estado] || ESTADOS.pendiente).tono}`}>
                        {etiquetaDe(c)}
                      </span></td>
                      <td className="right">
                        <button className="btn small" onClick={() => abrirCierre(c.ref)}>Abrir</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Horario key={cambiosInterruptor} handleError={handleError} notify={p.notify} />
      <Avisos prefs={p.prefs} setPrefs={p.setPrefs} />
    </div>
  )
}
