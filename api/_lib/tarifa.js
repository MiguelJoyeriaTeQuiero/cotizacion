// La tarifa de este momento: las fórmulas publicadas aplicadas a la cotización.
//
// La piden dos sitios con públicos distintos —la web, que es de todos, y el
// portal, que es de las tiendas aprobadas— y cada uno ve un trozo: la web las
// leyes que se anuncian y el portal las que se pueden cerrar. El cálculo es el
// mismo y se hace aquí, para que una ley no pueda valer una cosa en un sitio y
// otra en el otro.

import { getFormulas } from './store.js'
import { gradePrice, refreshSecondsOf, enWeb, enCierre } from './defaults.js'
import { resolveMarket } from './market.js'

/**
 * Calcula el precio de todas las leyes. Devuelve también las fórmulas y el
 * mercado de los que sale, por si quien lo pide necesita guardar una muestra.
 */
export async function tarifaActual() {
  // Las fórmulas primero: son las que dicen cada cuánto hay que consultar el
  // mercado, así que no se puede pedir todo a la vez.
  const formulas = await getFormulas()
  const refreshSeconds = refreshSecondsOf(formulas)
  const market = await resolveMarket(refreshSeconds)
  const divisor = Number(formulas.divisor) || 31.1

  const build = (grades, fixing) =>
    (Array.isArray(grades) ? grades : []).map(g => ({
      key: g.key,
      label: g.label,
      fineness: g.fineness,
      pricePerGram: gradePrice(fixing, g, divisor),
      enWeb: enWeb(g),
      enCierre: enCierre(g),
    }))

  return {
    formulas,
    market,
    refreshSeconds,
    gold: build(formulas.gold, market.fixing.gold),
    silver: build(formulas.silver, market.fixing.silver),
  }
}

const sinMarcas = ({ enWeb: _w, enCierre: _c, ...ley }) => ley

function respuesta(tarifa, filtro, { conMarcas = false } = {}) {
  const leyes = (lista) => lista.filter(filtro).map(conMarcas ? (l) => l : sinMarcas)
  return {
    fixing: tarifa.market.fixing,
    change: tarifa.market.change,
    fetchedAt: tarifa.market.fetchedAt,
    stale: tarifa.market.stale,
    refreshSeconds: tarifa.refreshSeconds,
    formulasVersion: tarifa.formulas.version ?? null,
    // Las fórmulas publicadas no se han podido leer y los precios salen de las
    // de respaldo. Se sigue sirviendo, pero la web, el portal y el panel lo
    // avisan.
    formulasRespaldo: tarifa.formulas.source === 'fallback',
    gold: leyes(tarifa.gold),
    silver: leyes(tarifa.silver),
  }
}

/** Lo que publica la web: solo las leyes que se anuncian. */
export const tarifaWeb = (tarifa) => respuesta(tarifa, l => l.enWeb)

/** Lo que ve una tienda al cerrar: solo las leyes que se pueden cerrar. */
export const tarifaCierre = (tarifa) => respuesta(tarifa, l => l.enCierre)

/**
 * Lo que ve TQM en el panel: todas las leyes, con sus dos marcas. El panel
 * compara lo publicado con el borrador de fórmulas, y una ley que no sale en
 * la web también tiene precio publicado: el del portal.
 */
export const tarifaCompleta = (tarifa) => respuesta(tarifa, () => true, { conMarcas: true })
