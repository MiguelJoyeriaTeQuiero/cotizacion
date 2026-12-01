import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { fmtDate } from '../lib/formulas'

// El interruptor de los cierres: si las tiendas pueden pedir cierres desde el
// portal. Lo cambia solo el gerente (el servidor responde 403 a cualquier
// otra cuenta) y vale al instante, sin publicar nada.
//
// Nace apagado: publicar el código no abre los cierres. Apagado, en el portal
// se ve un aviso para que llamen y el servidor rechaza cualquier cierre nuevo;
// los pendientes siguen en la bandeja y se pueden decidir igual.
//
// Dos formas: la completa, en Opciones, y la corta, en Cierres, que solo
// aparece mientras están desactivados.

const PREGUNTA = {
  true: 'Las tiendas aprobadas podrán pedir cierres desde el portal, de lunes a viernes de 7:00 a 17:00 (hora de Canarias), salvo festivos.\n\n¿Activar los cierres?',
  false: 'Las tiendas no podrán pedir cierres nuevos hasta que los vuelvas a activar. Los pendientes siguen en la bandeja.\n\n¿Desactivar los cierres?',
}

export function InterruptorCierres({ p, compacto = false, onCambio }) {
  const { handleError, notify, esGerente } = p
  const [interruptor, setInterruptor] = useState(null)
  const [estado, setEstado] = useState({ guardando: false, error: null })

  const cargar = useCallback(async () => {
    try {
      const data = await api.horario()
      setInterruptor(data.interruptor || { activos: false })
    } catch (err) {
      if (handleError(err)) return
      setEstado(s => ({ ...s, error: err.message }))
    }
  }, [handleError])

  useEffect(() => { cargar() }, [cargar])

  const cambiar = async (activos) => {
    if (!window.confirm(PREGUNTA[activos])) return
    setEstado({ guardando: true, error: null })
    try {
      const data = await api.interruptorCierres(activos)
      setInterruptor(data.interruptor)
      setEstado({ guardando: false, error: null })
      notify(activos ? 'Cierres activados: las tiendas ya pueden pedirlos.' : 'Cierres desactivados: las tiendas no pueden pedir nuevos.')
      onCambio?.(data.interruptor)
    } catch (err) {
      if (handleError(err)) return
      setEstado({ guardando: false, error: err.message })
    }
  }

  if (!interruptor) {
    if (compacto) return null
    return (
      <section className="panel">
        <h3 className="panel__title">Cierres desde el portal</h3>
        {estado.error ? <div className="alert error" role="alert">{estado.error}</div> : <div className="skeleton" style={{ height: 70 }} />}
      </section>
    )
  }

  const { activos } = interruptor
  const boton = esGerente && (
    <button
      className={`btn${activos ? '' : ' primary'}${compacto ? ' small' : ''}`}
      onClick={() => cambiar(!activos)}
      disabled={estado.guardando}
    >
      {estado.guardando ? 'Guardando…' : activos ? 'Desactivar los cierres' : 'Activar los cierres'}
    </button>
  )

  // En Cierres, solo mientras están apagados: es lo que hay que saber al abrir la bandeja.
  if (compacto) {
    if (activos) return null
    return (
      <div className="alert warn interruptor__aviso" role="status">
        <span>
          <b>Los cierres están desactivados.</b> Las tiendas no pueden pedir cierres nuevos desde el
          portal; los pendientes se pueden decidir igual.
          {!esGerente && ' Los activa el gerente.'}
        </span>
        {boton}
        {estado.error && <span className="interruptor__error">{estado.error}</span>}
      </div>
    )
  }

  return (
    <section className="panel interruptor">
      <div className="panel__head">
        <h3 className="panel__title">Cierres desde el portal</h3>
        <span className={`marca ${activos ? 'is-ok' : 'is-warn'}`}>{activos ? 'Activados' : 'Desactivados'}</span>
      </div>
      <p className="note tight">
        {activos
          ? 'Las tiendas aprobadas pueden pedir cierres desde el portal, de lunes a viernes de 7:00 a 17:00 (hora de Canarias), salvo festivos.'
          : 'Las tiendas no pueden pedir cierres nuevos: en el portal ven un aviso para que llamen. Los que ya estén pendientes siguen en la bandeja y se pueden confirmar o rechazar.'}
        {' '}El cambio vale al instante, sin publicar nada.
      </p>
      {estado.error && <div className="alert error" role="alert">{estado.error}</div>}
      <div className="interruptor__acciones">
        {boton}
        <span className="note tight">
          {interruptor.cambiadoEn
            ? <>Último cambio: {fmtDate(interruptor.cambiadoEn)}{interruptor.cambiadoPor && <> por {interruptor.cambiadoPor}</>}.</>
            : 'Todavía no se han activado nunca.'}
        </span>
      </div>
    </section>
  )
}
