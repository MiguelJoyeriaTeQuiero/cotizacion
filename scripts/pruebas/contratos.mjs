import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createSpec } from '../../docs/api/openapi.mjs'
import { baselineOf, compatibilityIssues, responseValidator, coverageFailures } from '../contracts/contract.mjs'
import { isolatedEnvironment } from '../contracts/isolation.mjs'
import { reportState, runWorker } from '../contracts/runner.mjs'
import { precios } from '../../docs/api/examples.mjs'
import { isDocumentationInput, ROOT } from '../docs-core.mjs'

test('una respuesta real debe cumplir estado, Content-Type y esquema sin coerción', () => {
  const validate = responseValidator(createSpec())
  const response = { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: structuredClone(precios) }
  assert.deepEqual(validate('/api/prices', 'get', response), [])
  delete response.body.fixing
  assert.match(validate('/api/prices', 'get', response).join(), /required/)
  response.body = { ...precios, refreshSeconds: '60' }
  assert.match(validate('/api/prices', 'get', response).join(), /integer/)
  assert.equal(typeof response.body.refreshSeconds, 'string')
  response.statusCode = 418
  assert.match(validate('/api/prices', 'get', response).join(), /no documentado/)
  response.statusCode = 200; response.headers['content-type'] = 'text/html'
  assert.match(validate('/api/prices', 'get', response).join(), /Tipo de respuesta/)
})

test('valida variantes de cuenta, nullable, fechas y respuestas binarias', () => {
  const validate = responseValidator(createSpec())
  const response = { statusCode: 200, headers: { 'content-type': 'application/json' }, body: { ok: true } }
  assert.deepEqual(validate('/api/portal/cuenta', 'post', response), [])
  response.body = { ...precios, fetchedAt: null }
  assert.deepEqual(validate('/api/prices', 'get', response), [])
  response.headers['content-type'] = 'application/pdf'; response.raw = Buffer.from('%PDF-1.4\n')
  assert.deepEqual(validate('/api/admin/clientes', 'get', response), [])
  response.raw = Buffer.alloc(0)
  assert.match(validate('/api/admin/clientes', 'get', response).join(), /vacío/)
})

test('compatibilidad ignora textos y admite campos opcionales nuevos', () => {
  const spec = createSpec(), baseline = baselineOf(spec)
  spec.paths['/api/prices'].get.description = 'Explicación nueva'
  spec.components.schemas.Precios.properties.etiqueta = { type: 'string' }
  assert.deepEqual(compatibilityIssues(baseline, spec), [])
})

test('los campos de negocio llamados description o title no se confunden con anotaciones', () => {
  const spec = createSpec()
  spec.components.schemas.Precios.properties.description = { type: 'string', description: 'Texto de negocio' }
  spec.components.schemas.Precios.properties.title = { type: 'string' }
  const baseline = baselineOf(spec)
  assert.deepEqual(baseline.components.schemas.Precios.properties.description, { type: 'string' })
  delete spec.components.schemas.Precios.properties.description
  delete spec.components.schemas.Precios.properties.title
  const errors = compatibilityIssues(baseline, spec).map(issue => issue.detail).join('\n')
  assert.match(errors, /description: campo eliminado/)
  assert.match(errors, /title: campo eliminado/)
})

test('detecta supresiones de rutas, campos, acciones, estados y permisos', () => {
  const spec = createSpec(), baseline = baselineOf(spec)
  delete spec.paths['/api/admin/history']
  delete spec.components.schemas.Precios.properties.fixing
  spec.paths['/api/admin/formulas'].get.security = []
  spec.paths['/api/portal/cuenta'].post['x-actions'] = ['alta']
  delete spec.paths['/api/admin/login'].post.responses[401]
  const text = compatibilityIssues(baseline, spec).map(issue => issue.detail).join('\n')
  assert.match(text, /Ruta o método eliminado/)
  assert.match(text, /fixing: campo eliminado/)
  assert.match(text, /permisos/)
  assert.match(text, /Acción eliminada: entrar/)
  assert.match(text, /Respuesta 401 eliminada/)
})

test('detecta cambios anidados de tipo, entrada obligatoria y límites más restrictivos', () => {
  const spec = createSpec(), baseline = baselineOf(spec)
  spec.components.schemas.Fixing.properties.gold.type = 'string'
  spec.components.schemas.PublicarFormulas.required.push('expectedVersion')
  spec.components.schemas.LeyFormula.properties.f1.maximum = 1
  const text = compatibilityIssues(baseline, spec).map(issue => issue.detail).join('\n')
  assert.match(text, /fixing.gold: cambia type/)
  assert.match(text, /obligatoriedad de expectedVersion/)
  assert.match(text, /cambian límites/)
})

test('nuevos parámetros obligatorios y respuestas menos garantizadas bloquean compatibilidad', () => {
  const spec = createSpec(), baseline = baselineOf(spec)
  spec.paths['/api/prices'].get.parameters = [{ in: 'query', name: 'nuevo', required: true, schema: { type: 'string' } }]
  spec.components.schemas.Precios.required = spec.components.schemas.Precios.required.filter(key => key !== 'fixing')
  const text = compatibilityIssues(baseline, spec).map(issue => issue.detail).join('\n')
  assert.match(text, /Nuevo parámetro obligatorio: nuevo/)
  assert.match(text, /obligatoriedad de fixing/)
})

test('una nueva acción documentada necesita escenario aunque la operación ya tenga éxito', () => {
  const spec = createSpec()
  spec.paths = { '/api/portal/cuenta': { post: spec.paths['/api/portal/cuenta'].post } }
  spec.paths['/api/portal/cuenta'].post['x-actions'] = ['entrar', 'nueva']
  const errors = coverageFailures(spec, [{ path: '/api/portal/cuenta', method: 'post', action: 'entrar', status: 'passed', expectedStatus: 200 }])
  assert.equal(errors.length, 1)
  assert.match(errors[0].detail, /Acción sin escenario: nueva/)
})

test('un informe anterior nunca valida una huella nueva', () => {
  assert.equal(reportState(null, 'actual'), 'pending')
  assert.equal(reportState({ status: 'passed', fingerprint: 'anterior' }, 'actual'), 'stale')
  assert.equal(reportState({ status: 'failed', fingerprint: 'actual' }, 'actual'), 'failed')
  assert.equal(reportState({ status: 'stale', fingerprint: 'actual' }, 'actual'), 'stale')
  assert.equal(reportState({ status: 'passed', fingerprint: 'actual' }, 'actual'), 'passed')
})

test('el entorno aislado no hereda credenciales, variables de producción ni opciones Node', () => {
  assert.deepEqual(isolatedEnvironment({ SystemRoot: 'C:\\Windows', UPSTASH_REDIS_REST_TOKEN: 'ficticio', BLOB_READ_WRITE_TOKEN: 'ficticio', GOLDAPI_KEY: 'ficticio', RESEND_API_KEY: 'ficticio', VERCEL: '1', NODE_ENV: 'production', NODE_OPTIONS: '--import=algo', HTTP_PROXY: 'https://example.test', FUTURO_SECRETO: 'ficticio' }), { SystemRoot: 'C:\\Windows', NODE_ENV: 'development' })
})

test('el bloqueo de red funciona también para errores capturados por el código', async () => {
  const script = `
    import { blockNetwork } from './scripts/contracts/isolation.mjs';
    import net from 'node:net'; import https from 'node:https'; import tls from 'node:tls'; import dgram from 'node:dgram';
    const attempts = blockNetwork();
    for (const action of [() => fetch('https://example.test'), () => net.connect(443, 'example.test'), () => https.get('https://example.test'), () => tls.connect(443, 'example.test'), () => dgram.createSocket('udp4')]) {
      try { await action() } catch {}
    }
    process.stdout.write(String(attempts()));
  `
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, env: isolatedEnvironment(), windowsHide: true, timeout: 10000 })
  assert.equal(stdout, '5')
})

test('el verificador completo cubre las 18 operaciones sin ejecutar cierres', async () => {
  const results = await runWorker()
  assert.deepEqual(results.filter(row => row.status === 'failed'), [])
  const success = results.filter(row => row.expectedStatus < 300 && row.status === 'passed')
  assert.equal(new Set(success.map(row => `${row.method} ${row.path}`)).size, 18)
  assert.ok(results.filter(row => row.category === 'permissions').length >= 30)
  assert.equal(results.some(row => row.path === '/api/cierres'), false)
  assert.equal(results.find(row => row.category === 'isolation').status, 'passed')
})

test('un proceso que supera el tiempo permitido falla, no reutiliza resultados previos', async () => {
  const rows = await runWorker({ timeoutMs: 1 })
  assert.equal(rows[0].status, 'failed')
  assert.match(rows[0].detail, /Tiempo máximo/)
})

test('observa escenarios y base de comparación sin crear bucles por informes generados', () => {
  for (const path of ['scripts/contracts/cases.mjs', 'docs/api/compatibility-baseline.json', 'scripts/docs-server.mjs']) assert.ok(isDocumentationInput(path), path)
  for (const path of ['docs/verification.json', 'docs/.verification-prueba.tmp']) assert.equal(isDocumentationInput(path), false, path)
})
