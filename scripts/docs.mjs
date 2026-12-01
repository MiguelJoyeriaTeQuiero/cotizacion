import { generate, documents, recordReview, validateDocuments } from './docs-core.mjs'

const command = process.argv[2] || 'serve'
try {
  if (command === 'generate') {
    const docs = await generate()
    const pending = docs.complete['x-documentation'].pendingReview.length
    console.log(`[docs] OpenAPI regenerado${pending ? `; ${pending} fuentes pendientes de revisión` : '; contrato revisado'}.`)
  } else if (command === 'check') {
    // Vercel altera vercel.json al preparar el build y la huella deja de
    // coincidir. El CI de GitHub ya hace esta comprobación en cada push.
    if (process.env.VERCEL) {
      console.log('[docs] Comprobación omitida en Vercel: la hace el CI.')
      process.exit(0)
    }
    const result = await validateDocuments(await documents())
    console.log(`[docs] Válido: ${result.routes} rutas, ${result.operations} operaciones; ejemplos, cobertura y revisión sincronizados.`)
  } else if (command === 'review') {
    await recordReview()
    console.log('[docs] Revisión registrada. Comprueba el diff de los contratos y ejecuta npm run docs:check.')
  } else if (command === 'baseline') {
    const { acceptBaseline } = await import('./contracts/runner.mjs')
    const index = process.argv.indexOf('--reason')
    await acceptBaseline(index < 0 ? '' : process.argv[index + 1])
    console.log('[docs] Referencia de compatibilidad actualizada explícitamente. Revisa su diff y ejecuta npm run docs:verify.')
  } else if (command === 'verify' || command === 'refresh') {
    // En Vercel no: el CI de GitHub ya pasa estas pruebas en cada push, y un
    // fallo del entorno de compilación no debe bloquear una publicación.
    if (command === 'verify' && process.env.VERCEL) {
      console.log('[docs] Verificación omitida en Vercel: la hace el CI.')
      process.exit(0)
    }
    if (command === 'refresh') await generate()
    const { verifyContracts } = await import('./contracts/runner.mjs')
    const report = await verifyContracts()
    console.log(`[docs] Verificación: ${report.summary.passed}/${report.summary.total} pruebas; ${report.summary.covered}/${report.summary.operations} operaciones con éxito validado.`)
    for (const row of report.results.filter(row => row.status === 'failed')) console.error(`[docs] ${row.method?.toUpperCase() || ''} ${row.path || ''}: ${row.name} — ${row.detail}`)
    if (report.status !== 'passed') process.exitCode = 1
    if (command === 'refresh') console.log('[docs:verification-complete]')
  } else if (command === 'serve') {
    const { startDocs } = await import('./docs-server.mjs')
    const index = process.argv.indexOf('--port')
    const port = index < 0 ? 3001 : Number(process.argv[index + 1])
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Puerto no válido.')
    await generate()
    await startDocs({ port })
  } else throw new Error(`Comando desconocido: ${command}`)
} catch (err) {
  console.error(`[docs] ${err.message}`)
  process.exitCode = 1
}
