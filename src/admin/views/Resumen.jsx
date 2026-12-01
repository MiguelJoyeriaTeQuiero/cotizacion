import { useMemo } from 'react'
import { VistaWeb } from '../components/VistaWeb'
import { fmtDec, priceOf, marginPct } from '../lib/formulas'

// Pantalla de entrada: la web pública entera, tal como la ve un visitante.
//
// Encima, solo si algo va mal, una franja con lo que no puede esperar: las
// fórmulas de respaldo, una cotización que no se refresca, cambios sin
// publicar o una ley que se paga por encima de lo que vale el metal. Si todo
// está bien, no hay nada más que la web.

export function Resumen({ p }) {
  const { draft, market, docMeta, dirty, changes, goTo } = p

  const avisos = useMemo(() => {
    const list = []
    if (market?.formulasRespaldo || docMeta?.source === 'fallback') {
      list.push({
        tone: 'bad',
        text: 'No se han podido leer las fórmulas publicadas: la web y el portal calculan con las de respaldo. No publiques nada hasta revisarlo.',
      })
    }
    if (market?.stale) {
      list.push({
        tone: 'warn',
        text: 'La cotización no se ha podido refrescar: se está publicando con el último dato conocido.',
      })
    }
    if (dirty) {
      list.push({
        tone: 'warn',
        text: `Tienes ${changes} ${changes === 1 ? 'cambio' : 'cambios'} sin publicar: la web todavía no los enseña.`,
        action: { label: 'Ir a fórmulas', to: 'formulas' },
      })
    }
    for (const metal of ['gold', 'silver']) {
      const fixing = market?.fixing?.[metal] ?? null
      for (const row of draft[metal]) {
        const label = row.label || row.key
        const margin = marginPct(row, draft.divisor, fixing)
        if (margin != null && margin < 0) {
          list.push({
            tone: 'bad',
            text: `${label}: estás pagando ${fmtDec(-margin, 1)} % por encima de lo que vale el metal.`,
            action: { label: 'Revisar', to: 'formulas' },
          })
        } else if (fixing != null && priceOf(row, draft.divisor, fixing) === 0) {
          list.push({ tone: 'bad', text: `${label} publicaría 0 € por gramo.`, action: { label: 'Revisar', to: 'formulas' } })
        }
      }
    }
    return list.slice(0, 4)
  }, [market, docMeta?.source, dirty, changes, draft])

  return (
    <div className="view">
      {avisos.length > 0 && (
        <ul className="notices web-vista__avisos">
          {avisos.map((a, i) => (
            <li className={`notice is-${a.tone}`} key={i}>
              <span className="dot" aria-hidden="true" />
              <span>{a.text}</span>
              {a.action && (
                <button className="btn small" onClick={() => goTo(a.action.to)}>{a.action.label}</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <VistaWeb version={docMeta.version} />
    </div>
  )
}
