import { isolatedEnvironment, blockNetwork } from './isolation.mjs'

const clean = isolatedEnvironment()
for (const key of Object.keys(process.env)) delete process.env[key]
Object.assign(process.env, clean)
const networkAttempts = blockNetwork()
if (process.send) process.once('disconnect', () => process.exit())
// Importaciones de aplicación solo después de limpiar el entorno y bloquear red.
try {
  const { runCases } = await import('./cases.mjs')
  const results = await runCases()
  results.push({ name: 'Aislamiento de servicios externos', category: 'isolation', status: networkAttempts() ? 'failed' : 'passed',
    detail: networkAttempts() ? `${networkAttempts()} intentos de red bloqueados` : 'Almacenes en memoria; ninguna conexión de red solicitada' })
  process.send?.({ results }, () => process.disconnect())
} catch (error) {
  process.send?.({ results: [{ name: 'Ejecución del verificador', category: 'isolation', status: 'failed', detail: error.message.slice(0, 1200) }] }, () => process.disconnect())
  process.exitCode = 1
}
