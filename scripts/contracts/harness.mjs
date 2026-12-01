import { Readable, Writable } from 'node:stream'
import { finished } from 'node:stream/promises'

/** Invoca el handler real con transporte sintético, sin servidor HTTP ni datos reales. */
export async function invoke(handler, { path, method, body, raw, cookie, origin = 'http://contract.test', ip = '192.0.2.10' }) {
  const payload = raw !== undefined ? Buffer.from(raw) : body === undefined ? null : Buffer.from(JSON.stringify(body))
  const req = Readable.from(payload ? [payload] : [])
  req.method = method.toUpperCase()
  req.url = path
  req.headers = { host: 'contract.test', 'user-agent': 'TQM-contract-tests' }
  if (origin) req.headers.origin = origin
  if (cookie) req.headers.cookie = cookie
  if (payload) req.headers['content-type'] = 'application/json'
  req.socket = { remoteAddress: ip }
  const chunks = []
  const res = new Writable({ write(chunk, encoding, callback) { chunks.push(Buffer.from(chunk)); callback() } })
  res.statusCode = 200
  res.headers = {}
  res.setHeader = (name, value) => { res.headers[name.toLowerCase()] = value }
  res.getHeader = name => res.headers[name.toLowerCase()]
  const completion = finished(res)
  await handler(req, res)
  await completion
  res.raw = req.method === 'HEAD' ? Buffer.alloc(0) : Buffer.concat(chunks)
  if (res.headers['content-type']?.includes('application/json') && res.raw.length) res.body = JSON.parse(res.raw.toString())
  return res
}

export const cookieFrom = response => String(response.headers['set-cookie'] || '').split(';')[0]
