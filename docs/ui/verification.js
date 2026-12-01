const element = id => document.getElementById(id)
const categories = { responses: 'Respuestas', permissions: 'Permisos', validation: 'Validaciones', compatibility: 'Compatibilidad', coverage: 'Cobertura', isolation: 'Aislamiento' }
let report = { results: [] }, checking = false
const node = (tag, text, className) => {
  const result = document.createElement(tag)
  result.textContent = text
  if (className) result.className = className
  return result
}
function renderRows() {
  const rows = report.results.filter(row => (element('result-filter').value === 'all' || row.status === element('result-filter').value)
    && (element('category-filter').value === 'all' || row.category === element('category-filter').value))
  const fragment = document.createDocumentFragment()
  for (const row of rows) {
    const tr = document.createElement('tr'), state = node('td', '')
    state.append(node('span', row.status === 'passed' ? 'Correcta' : 'Fallo', `result-badge ${row.status}`))
    const title = node('td', row.name)
    title.append(node('small', categories[row.category] || row.category))
    const operation = node('td', '')
    if (row.path) {
      const label = `${(row.method || '').toUpperCase()} ${row.path}`
      if (row.operationId && row.tag) {
        const link = node('a', label)
        link.href = `/docs/#/${encodeURIComponent(row.tag)}/${encodeURIComponent(row.operationId)}`
        operation.append(link)
      } else operation.textContent = label
    } else operation.textContent = 'Comprobación general'
    const detail = row.detail || (row.actualStatus ? `HTTP ${row.actualStatus} · esquema y expectativas comprobados` : 'Sin diferencias detectadas')
    tr.append(state, title, operation, node('td', detail))
    fragment.append(tr)
  }
  element('verification-results').replaceChildren(fragment)
  element('result-count').textContent = rows.length ? `${rows.length} de ${report.results.length} comprobaciones` : 'No hay comprobaciones para este filtro.'
}
function render() {
  const state = checking ? 'checking' : report.state
  const titles = { passed: 'Comprobaciones correctas', failed: 'Hay comprobaciones fallidas', stale: 'Resultados desactualizados', pending: 'Aún no hay resultados', checking: 'Verificación en curso', unavailable: 'No se pudo consultar el informe' }
  element('verification-title').textContent = titles[state] || titles.unavailable
  element('verification-state').dataset.state = state
  const date = report.finishedAt ? new Date(report.finishedAt).toLocaleString('es-ES') : ''
  element('verification-description').textContent = state === 'stale'
    ? `El código o el contrato ha cambiado. La ejecución anterior (${date}) ya no valida estos archivos. Las pruebas se repetirán al guardar con el servidor abierto; también puedes ejecutar npm run docs:verify.`
    : state === 'pending' ? 'Las pruebas se ejecutan al abrir docs. También puedes iniciarlas con npm run docs:verify.'
      : state === 'checking' ? 'Ejecutando sobre un almacén nuevo en memoria. La tabla conserva la ejecución anterior hasta terminar.'
        : state === 'unavailable' ? 'Revisa que el servidor de documentación siga abierto.'
          : report.message || `Última ejecución: ${date}. ${report.state === 'failed' ? 'Los fallos bloquean las comprobaciones del proyecto.' : 'Datos sintéticos; servicios externos sin conexión.'}`
  element('verification-metrics').hidden = !report.summary
  if (report.summary) {
    element('verification-metrics').replaceChildren(...[
      ['Correctas', report.summary.passed], ['Fallos', report.summary.failed], ['Operaciones con éxito validado', `${report.summary.covered}/${report.summary.operations}`],
    ].map(([label, value]) => { const item = node('div', ''); item.append(node('dt', label), node('dd', String(value))); return item }))
  }
  element('verification-limitations').replaceChildren(...(report.limitations || ['Sin informe disponible.']).map(text => node('li', text)))
  renderRows()
}
async function refresh() {
  try {
    const response = await fetch('/docs/verification.json', { cache: 'no-store' })
    if (!response.ok) throw new Error('Informe no disponible')
    report = await response.json()
  } catch { report = { state: 'unavailable', results: [] } }
  render()
}
for (const id of ['result-filter', 'category-filter']) element(id).addEventListener('change', renderRows)
addEventListener('verification-start', () => { checking = true; render() })
addEventListener('verification-error', () => { checking = false; void refresh() })
void refresh()
// Detecta también ejecuciones manuales, sin depender de que se edite un archivo.
const timer = setInterval(() => { if (!document.hidden) void refresh() }, 4000)
addEventListener('pagehide', () => clearInterval(timer))
