import net from 'node:net'
import tls from 'node:tls'
import http from 'node:http'
import https from 'node:https'
import dgram from 'node:dgram'
import { syncBuiltinESMExports } from 'node:module'

/** Lista positiva: tampoco hereda NODE_OPTIONS, proxies o credenciales nuevas. */
export function isolatedEnvironment(environment = process.env) {
  const keep = new Set(['systemroot', 'windir', 'temp', 'tmp', 'tmpdir'])
  return { ...Object.fromEntries(Object.entries(environment).filter(([key]) => keep.has(key.toLowerCase()))), NODE_ENV: 'development' }
}

/** Solo en el hijo de pruebas. Un intento de red hace fallar incluso si el handler lo captura. */
export function blockNetwork() {
  let attempts = 0
  const blocked = () => { attempts++; throw new Error('Red bloqueada en las pruebas de contrato') }
  globalThis.fetch = async () => blocked()
  net.connect = net.createConnection = net.Socket.prototype.connect = blocked
  tls.connect = blocked
  http.request = http.get = https.request = https.get = blocked
  dgram.createSocket = blocked
  syncBuiltinESMExports()
  return () => attempts
}
