import { readFile, writeFile, rename } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { ROOT, filesUnder, fingerprints, serialize } from '../docs-core.mjs'
import { createSpec } from '../../docs/api/openapi.mjs'
import { baselineOf, compatibilityIssues, operations, excludedActions } from './contract.mjs'
import { isolatedEnvironment } from './isolation.mjs'

export const REPORT_FILE = 'docs/verification.json'
export const BASELINE_FILE = 'docs/api/compatibility-baseline.json'
export async function verificationFingerprint() {
  const files = [...await filesUnder('api'), ...await filesUnder('docs/api'), ...await filesUnder('scripts/contracts'),
    'src/admin/api.js', 'src/portal/api.js', 'package.json', 'package-lock.json', 'scripts/docs-core.mjs',
    'scripts/docs.mjs', 'scripts/docs-server.mjs', 'scripts/docs-vite.mjs', 'vite.config.js', 'vercel.json']
  return createHash('sha256').update(serialize(await fingerprints(files.sort()))).digest('hex')
}

export function reportState(report, fingerprint) {
  if (!report) return 'pending'
  if (report.fingerprint !== fingerprint || report.status === 'stale') return 'stale'
  return report.status
}

export async function readReport() {
  let report
  try {
    report = JSON.parse(await readFile(resolve(ROOT, REPORT_FILE), 'utf8'))
    if (!report || report.version !== 1 || !Array.isArray(report.results) || typeof report.fingerprint !== 'string'
      || !['passed', 'failed', 'stale'].includes(report.status) || !report.summary) throw new Error('Formato de informe no válido')
  }
  catch (error) {
    if (error.code === 'ENOENT') return { state: 'pending', results: [] }
    return { state: 'failed', results: [], message: 'Informe ilegible; vuelve a ejecutar npm run docs:verify.' }
  }
  return { ...report, state: reportState(report, await verificationFingerprint()) }
}

export function runWorker({ signal, timeoutMs = 30000 } = {}) {
  return new Promise(resolveResult => {
    let results, failure, timedOut = false
    const child = spawn(process.execPath, [resolve(ROOT, 'scripts/contracts/worker.mjs')], {
      cwd: ROOT, env: isolatedEnvironment(), windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], signal,
    })
    const timer = setTimeout(() => { timedOut = true; child.kill() }, timeoutMs)
    child.on('message', message => { if (Array.isArray(message.results)) results = message.results })
    child.on('error', error => { failure = error.name === 'AbortError' ? 'Ejecución cancelada' : 'No se pudo iniciar el proceso aislado' })
    child.on('close', code => {
      clearTimeout(timer)
      if (timedOut) failure = 'Tiempo máximo de ejecución agotado'
      if (code !== 0 && !failure) failure = 'El proceso de pruebas terminó con un error'
      resolveResult(failure || !results ? [{ name: 'Proceso de pruebas', category: 'isolation', status: 'failed', detail: failure || 'Proceso sin resultados' }] : results)
    })
  })
}

export async function verifyContracts({ signal } = {}) {
  const startedAt = new Date().toISOString(), fingerprint = await verificationFingerprint()
  const spec = createSpec(), results = await runWorker({ signal })
  try {
    const baseline = JSON.parse(await readFile(resolve(ROOT, BASELINE_FILE), 'utf8'))
    if (!baseline.paths || !Object.keys(baseline.paths).length) throw new Error('Base de compatibilidad vacía')
    const issues = compatibilityIssues(baseline, spec)
    if (!issues.length) results.push({ name: 'Compatibilidad con el contrato de referencia', category: 'compatibility', status: 'passed' })
    for (const issue of issues) results.push({ ...issue, tag: spec.paths[issue.path]?.[issue.method]?.tags?.[0], name: 'Cambio de contrato que requiere revisión', category: 'compatibility', status: 'failed' })
  } catch (error) { results.push({ name: 'Base de compatibilidad', category: 'compatibility', status: 'failed', detail: error.message }) }
  const failed = results.filter(row => row.status === 'failed').length
  const status = await verificationFingerprint() !== fingerprint ? 'stale' : failed ? 'failed' : 'passed'
  const report = {
    version: 1, profile: 'current-release', status, fingerprint, startedAt, finishedAt: new Date().toISOString(),
    summary: { total: results.length, passed: results.length - failed, failed, operations: operations(spec).length,
      covered: operations(spec).filter(op => results.some(row => row.path === op.path && row.method === op.method && row.status === 'passed' && row.expectedStatus < 300)).length },
    excludedActions, limitations: [
      'Solo perfil actual. /api/cierres queda aplazado; esta exclusión no bloquea su despliegue.',
      'Handlers reales con peticiones sintéticas y almacenes en memoria. No certifica Redis, Blob, correo, CDN ni Vercel.',
      'Cobertura por escenarios, no todas las ramas: sin subida real a Blob, acción demo, límites de cierres ni carreras concurrentes.',
      'SEC-01 corregido y comprobado con SDK Blob sobre transporte simulado. Los demás hallazgos no corregidos siguen pendientes; el bypass de req.body preprocesado no está cubierto.',
      'La comparación de compatibilidad es conservadora; reglas descritas solo en texto requieren revisión manual.',
    ], results,
  }
  // Nombre exclusivo y reemplazo atómico para no servir informes escritos a medias.
  const temporary = resolve(ROOT, `docs/.verification-${randomUUID()}.tmp`)
  await writeFile(temporary, serialize(report))
  await rename(temporary, resolve(ROOT, REPORT_FILE))
  return report
}

/** Acción explícita, nunca llamada por watcher, generate, review, CI o build. */
export async function acceptBaseline(reason) {
  if (typeof reason !== 'string' || reason.trim().length < 20) throw new Error('Indica --reason con la justificación de la migración revisada (mínimo 20 caracteres).')
  const { documents, validateDocuments } = await import('../docs-core.mjs')
  await validateDocuments(await documents())
  const rows = await runWorker()
  if (rows.some(row => row.status === 'failed')) throw new Error('No se puede aceptar una referencia mientras fallen pruebas de comportamiento.')
  const baseline = { ...baselineOf(createSpec()), 'x-baseline-review': { reason: reason.trim() } }
  await writeFile(resolve(ROOT, BASELINE_FILE), serialize(baseline))
}
