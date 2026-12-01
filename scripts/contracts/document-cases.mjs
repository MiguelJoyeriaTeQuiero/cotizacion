import assert from 'node:assert/strict'
import { MockAgent, getGlobalDispatcher, setGlobalDispatcher } from 'undici'

// SDK real sobre transporte Blob simulado, dentro del hijo sin credenciales ni
// red. No se sustituye ninguna función de autorización de la aplicación.
export async function checkDocumentOwnership({ check, clientId, otherId }) {
  const { getCliente, guardarCliente } = await import('../../api/_lib/clientes.js')
  const documents = '/api/portal/documentos', admin = '/api/admin/clientes'
  const origin = 'https://ownership.private.blob.vercel-storage.com'
  const apiOrigin = 'https://blob-api.example.test'
  const previousDispatcher = getGlobalDispatcher(), network = new MockAgent()
  network.disableNetConnect()
  setGlobalDispatcher(network)
  process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_ownership_synthetic'
  process.env.VERCEL_BLOB_API_URL = apiOrigin
  const objects = new Map(), calls = [], unexpected = []
  let metadataOverride = null, refuseDelete = false
  const add = (id, name, content = '%PDF-1.4\narchivo sintetico', extra = {}) => {
    const pathname = `clientes/${id}/${name}`, bytes = Buffer.from(content)
    const blob = { pathname, url: `${origin}/${pathname}`, downloadUrl: `${origin}/${pathname}?download=1`,
      size: bytes.length, contentType: 'application/pdf', contentDisposition: 'attachment',
      cacheControl: 'private', uploadedAt: '2026-09-18T09:00:00.000Z', etag: '"version-1"', ...extra }
    objects.set(pathname, { blob, bytes })
    return blob
  }
  const missing = { statusCode: 404, data: { error: { code: 'not_found', message: 'Objeto sintético inexistente' } } }
  network.get(/.*/).intercept({ path: /.*/, method: /.*/ }).reply(options => {
    const url = new URL(options.path, options.origin)
    calls.push({ method: options.method, url: url.href, body: options.body })
    if (url.origin === apiOrigin && options.method === 'GET' && url.pathname === '/') {
      const object = objects.get(url.searchParams.get('url'))
      return object ? { statusCode: 200, data: metadataOverride || object.blob } : missing
    }
    if (url.origin === origin && options.method === 'GET') {
      const object = objects.get(url.pathname.slice(1))
      if (!object) return missing
      return { statusCode: 200, data: object.bytes, responseOptions: { headers: {
        'content-type': object.blob.contentType, 'content-length': String(object.bytes.length), etag: object.blob.etag,
      } } }
    }
    if (url.origin === apiOrigin && options.method === 'POST' && url.pathname === '/delete') {
      const { urls } = JSON.parse(options.body)
      const headers = new Headers(options.headers)
      const object = objects.get(urls[0])
      if (refuseDelete || !object || headers.get('x-if-match') !== object.blob.etag) {
        return { statusCode: 412, data: { error: { code: 'precondition_failed', message: 'Versión distinta' } } }
      }
      objects.delete(urls[0])
      return { statusCode: 200, data: {} }
    }
    unexpected.push(`${options.method} ${url.href}`)
    return { statusCode: 403, data: { error: { code: 'forbidden', message: 'Petición no prevista' } } }
  }).persist()
  const confirm = blob => ({ accion: 'confirmar', url: blob.url, pathname: blob.pathname, nombre: 'sintetico.pdf' })
  const own = add(clientId, 'propio-aleatorio.pdf'), foreign = add(otherId, 'ajeno-aleatorio.pdf')
  const initial = await getCliente(clientId)
  const preserveForeign = () => assert.ok(objects.has(foreign.pathname), 'Se alteró el archivo de otra cuenta')
  const assertNoIO = start => { assert.equal(calls.length, start, 'Una referencia rechazada llegó al almacén'); preserveForeign() }
  try {
    for (const [name, body] of [
      ['URL ajena con ruta propia', { ...confirm(own), url: foreign.url }],
      ['Ruta y URL de otra cuenta', confirm(foreign)],
      ['URL local arbitraria', { ...confirm(own), url: 'http://127.0.0.1/privado' }],
      ['URL con consulta', { ...confirm(own), url: own.url + '?download=1' }],
      ['URL con fragmento', { ...confirm(own), url: own.url + '#falso' }],
      ['URL con credenciales', { ...confirm(own), url: own.url.replace('https://', 'https://usuario@') }],
    ]) {
      const start = calls.length
      await check(`SEC-01: ${name}`, documents, 'post', { role: 'client', body, status: 403, category: 'permissions', verify: () => assertNoIO(start) })
    }
    for (const suffix of ['../ajeno.pdf', '%2e%2e/ajeno.pdf', 'subcarpeta/archivo.pdf', 'archivo%2fajeno.pdf', 'archivo\\ajeno.pdf', 'archivo.pdf\n', '.', '..', '']) {
      const pathname = `clientes/${clientId}/${suffix}`, start = calls.length
      await check(`SEC-01: ruta no canónica (${JSON.stringify(suffix)})`, documents, 'post', { role: 'client',
        body: { accion: 'confirmar', pathname, url: `${origin}/${pathname}` }, status: 403, category: 'permissions', verify: () => assertNoIO(start) })
      await check('Token de subida rechaza ruta no canónica', documents, 'post', { role: 'client',
        body: { type: 'blob.generate-client-token', payload: { pathname, multipart: false, clientPayload: null } },
        status: 400, category: 'permissions', verify: () => assertNoIO(start) })
    }
    await check('Token de subida autorizado solo en la carpeta propia', documents, 'post', { role: 'client',
      body: { type: 'blob.generate-client-token', payload: { pathname: own.pathname, multipart: false, clientPayload: null } }, verify: response => {
        const signed = Buffer.from(response.body.clientToken.slice('vercel_blob_client_ownership_'.length), 'base64').toString()
        const policy = JSON.parse(Buffer.from(signed.slice(signed.indexOf('.') + 1), 'base64').toString())
        assert.equal(policy.pathname, own.pathname)
        assert.equal(policy.allowOverwrite, false)
        assert.equal(policy.addRandomSuffix, true)
        assert.equal(policy.tokenPayload, clientId)
      } })
    await check('Token de subida rechaza la carpeta de otra cuenta', documents, 'post', { role: 'client',
      body: { type: 'blob.generate-client-token', payload: { pathname: foreign.pathname, multipart: false, clientPayload: null } },
      status: 400, category: 'permissions' })

    const startOtherStore = calls.length
    await check('SEC-01: mismo pathname en otro almacén', documents, 'post', { role: 'client',
      body: { ...confirm(own), url: own.url.replace('ownership.', 'otro-almacen.') }, status: 403, category: 'permissions', verify: () => {
        assert.equal(calls.length, startOtherStore + 1)
        assert.equal(new URL(calls.at(-1).url).origin, apiOrigin)
      } })
    metadataOverride = foreign
    await check('SEC-01: metadatos de propietario distinto rechazados', documents, 'post', { role: 'client', body: confirm(own), status: 403, category: 'permissions', verify: preserveForeign })
    metadataOverride = null

    for (const blob of [add(clientId, 'invalido.pdf', 'contenido sin firma'), add(clientId, 'grande.pdf', '%PDF-1.4\n', { size: 8 * 1024 * 1024 + 1 })]) {
      const deletes = calls.filter(c => c.method === 'POST').length
      await check('Validación de contenido no borra archivos', documents, 'post', { role: 'client', body: confirm(blob), status: 422, category: 'validation', verify: () => {
        assert.equal(calls.filter(c => c.method === 'POST').length, deletes)
        assert.ok(objects.has(blob.pathname))
      } })
    }
    const attached = await check('Blob propio confirmado con metadatos del almacén', documents, 'post', { role: 'client', body: confirm(own), verify: async response => {
      const saved = await getCliente(clientId), doc = saved.documentos.at(-1)
      assert.equal(doc.url, own.url); assert.equal(doc.pathname, own.pathname)
      assert.equal('url' in response.body.cliente.documentos.at(-1), false)
    } })
    const docId = attached.body?.cliente?.documentos?.at(-1)?.id
    await check('Blob propio legible desde el expediente administrativo', `${admin}?id=${clientId}&doc=${docId}`, 'get', { role: 'admin', verify: response => {
      assert.equal(response.raw.toString(), '%PDF-1.4\narchivo sintetico')
      assert.match(response.headers['content-security-policy'], /sandbox/)
    } })
    await check('Otro cliente no borra un Blob confirmado', documents, 'delete', { role: 'other', body: { id: docId }, status: 404, category: 'permissions', verify: preserveForeign })

    // Simula referencias antiguas contaminadas: no basta con proteger nuevas altas.
    const valid = await getCliente(clientId)
    for (const forged of [
      { ...foreign, id: 'doc_inyectado', almacen: 'blob' },
      { ...own, url: foreign.url, id: 'doc_inyectado', almacen: 'blob' },
      { ...own, url: own.url.replace('ownership.', 'otro-almacen.'), id: 'doc_inyectado', almacen: 'blob' },
      { id: 'doc_ajeno', pathname: `clientes/${otherId}/doc_ajeno`, almacen: 'memoria', url: null },
    ]) {
      await guardarCliente({ ...valid, documentos: [...valid.documentos, forged] })
      await check('SEC-01: referencia antigua ajena no permite lectura indirecta', `${admin}?id=${clientId}&doc=${forged.id}`, 'get', {
        role: 'admin', status: 404, category: 'permissions', verify: preserveForeign,
      })
      await check('SEC-01: referencia antigua ajena no permite borrado', documents, 'delete', {
        role: 'client', body: { id: forged.id }, status: 403, category: 'permissions', verify: preserveForeign,
      })
    }
    await guardarCliente(valid)
    refuseDelete = true
    await check('Borrado con versión cambiada conserva el expediente para reintentar', documents, 'delete', { role: 'client', body: { id: docId }, status: 503, category: 'validation', verify: async () => {
      assert.ok((await getCliente(clientId)).documentos.some(doc => doc.id === docId))
      assert.ok(objects.has(own.pathname))
    } })
    refuseDelete = false
    await check('Propietario borra solo la versión autorizada del Blob', documents, 'delete', { role: 'client', body: { id: docId }, verify: () => {
      assert.equal(objects.has(own.pathname), false); preserveForeign()
      assert.deepEqual(JSON.parse(calls.at(-1).body).urls, [own.pathname])
    } })
    await check('Aislamiento de los accesos Blob y conservación del archivo ajeno', '/api/portal/cuenta', 'get', { role: 'client', category: 'permissions', verify: () => {
      assert.deepEqual(unexpected, []); preserveForeign()
      assert.equal(calls.some(c => c.url.startsWith(foreign.url)), false)
      assert.equal(calls.filter(c => c.method === 'POST').length, 2)
    } })
  } finally {
    await guardarCliente(initial)
    delete process.env.BLOB_READ_WRITE_TOKEN
    delete process.env.VERCEL_BLOB_API_URL
    setGlobalDispatcher(previousDispatcher)
    await network.close()
  }
}
