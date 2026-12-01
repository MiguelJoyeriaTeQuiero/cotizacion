import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { ZONA, fecha } from '../shared/formato'
import { useRefresco } from '../shared/refresco'

// Tarifa del portal. Antes se pedía una sola vez al abrir la pantalla, así que
// un cambio de fórmulas en el panel no llegaba al cliente hasta que recargaba.
// Ahora se vuelve a pedir en cuanto caduca la cotización, igual que en la web
// pública (ver shared/refresco.js); con la pestaña oculta se espera a que
// vuelva. Pedirla no consume cuota de la API de mercado: responde la caché del
// servidor.
//
// Hay una sola tarifa para todo el portal. Cuando cada pieza pedía la suya, la
// cabecera, la banda, la tarifa lateral y la tabla del cierre se refrescaban a
// destiempo y en la misma pantalla convivían dos precios para el 18k: justo lo
// que no puede pasar en un sitio cuyo valor es que la cifra sea de fiar.

const TarifaContexto = createContext(null)

function useSondeo(paraCerrar) {
  const [precios, setPrecios] = useState(null)
  const [error, setError] = useState(null)
  const [ronda, setRonda] = useState(0)
  const hayTarifa = useRef(false)

  const recargar = useCallback(async () => {
    try {
      setPrecios(await (paraCerrar ? api.tarifa() : api.precios()))
      hayTarifa.current = true
      setError(null)
    } catch (err) {
      // Se conserva la última tarifa buena en lugar de dejar la tabla vacía, y
      // un fallo puntual de un refresco no se le enseña al cliente.
      if (!hayTarifa.current) setError(err.message || 'No se ha podido cargar la tarifa')
    } finally {
      setRonda(n => n + 1)
    }
  }, [paraCerrar])

  // Al entrar o salir cambia de tarifa: la de la web no trae las leyes que
  // solo se cierran desde el portal, así que no se mezclan.
  useEffect(() => {
    hayTarifa.current = false
    setPrecios(null)
    recargar()
  }, [recargar])

  useRefresco(recargar, precios, ronda)

  return { precios, error, recargar }
}

/**
 * Mantiene la tarifa del portal. Va una sola vez, en la raíz. Con
 * `paraCerrar` (cuenta aprobada) trae las leyes que se pueden cerrar y el
 * horario; sin él, la tarifa pública de la web.
 */
export function TarifaProvider({ paraCerrar = false, children }) {
  return createElement(TarifaContexto.Provider, { value: useSondeo(paraCerrar) }, children)
}

/**
 * La tarifa compartida. `onError` se llama si todavía no hay ninguna tarifa
 * buena y la petición falla; los fallos de un refresco posterior se callan.
 */
export function usePrecios({ onError } = {}) {
  const tarifa = useContext(TarifaContexto)
  if (!tarifa) throw new Error('usePrecios necesita un <TarifaProvider> por encima')

  const avisar = useRef(onError)
  avisar.current = onError

  useEffect(() => {
    if (tarifa.error) avisar.current?.(tarifa.error)
  }, [tarifa.error])

  return tarifa
}

// ─── El horario de cierres ───────────────────────────────────────────────────
//
// Lo decide el servidor y llega con la tarifa. Entre un refresco y el
// siguiente pueden dar las cinco, así que aquí se lleva la cuenta con el reloj
// del navegador: al pasar la hora de cierre el botón se apaga sin esperar, y se
// vuelve a preguntar al servidor, que es quien manda.

const AVISO_MIN = 15

const fmtDia = new Intl.DateTimeFormat('es-ES', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' })
const fmtSemana = new Intl.DateTimeFormat('es-ES', { timeZone: ZONA, weekday: 'long', day: 'numeric' })

function cuandoAbre(abreEn, ahora) {
  if (!abreEn) return null
  const abre = new Date(abreEn)
  const hoy = fmtDia.format(ahora)
  const manana = fmtDia.format(new Date(ahora.getTime() + 24 * 3600 * 1000))
  const dia = fmtDia.format(abre)
  const hora = fecha(abreEn, 'hora').replace(/^0/, '')
  if (dia === hoy) return `hoy a las ${hora}`
  if (dia === manana) return `mañana a las ${hora}`
  return `el ${fmtSemana.format(abre)} a las ${hora}`
}

/**
 * El horario de este momento, ya en palabras.
 * @returns {{ conocido: boolean, abierto: boolean, quedanMin: number|null,
 *             aviso: boolean, texto: string, desactivados: boolean, forzado?: string }}
 *
 * «desactivados»: TQM ha apagado los cierres desde el panel. No hay hora de
 * apertura que dar; se dice que ahora no se puede y que llamen.
 */
export function useHorario() {
  const { precios, recargar } = usePrecios()
  const horario = precios?.horario
  const [ahora, setAhora] = useState(() => new Date())

  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 15_000)
    return () => clearInterval(t)
  }, [])

  const cierra = horario?.cierraEn ? new Date(horario.cierraEn).getTime() : null
  const abre = horario?.abreEn ? new Date(horario.abreEn).getTime() : null
  const pasoElCierre = Boolean(horario?.abierto && cierra && ahora.getTime() >= cierra)
  const llegoLaApertura = Boolean(horario && !horario.abierto && abre && ahora.getTime() >= abre)

  // Cuando el reloj cruza una frontera, se pregunta otra vez al servidor.
  useEffect(() => {
    if (pasoElCierre || llegoLaApertura) recargar()
  }, [pasoElCierre, llegoLaApertura, recargar])

  if (!horario) return { conocido: false, abierto: false, quedanMin: null, aviso: false, texto: '', desactivados: false }

  const abierto = horario.abierto && !pasoElCierre
  const quedanMin = abierto && cierra ? Math.max(0, Math.ceil((cierra - ahora.getTime()) / 60000)) : null
  const aviso = abierto && quedanMin !== null && quedanMin <= AVISO_MIN
  const cuando = cuandoAbre(horario.abreEn, ahora)

  const desactivados = horario.motivo === 'desactivados'
  const texto = desactivados
    ? 'Ahora mismo no se pueden pedir cierres desde aquí'
    : abierto
      ? `Cierres abiertos hasta las ${horario.cierre}${aviso ? ` · quedan ${quedanMin} min` : ''}`
      : `Cierres cerrados${cuando ? ` · abrimos ${cuando}` : ''}`

  return { conocido: true, abierto, quedanMin, aviso, texto, desactivados, cierre: horario.cierre, forzado: horario.forzado }
}
