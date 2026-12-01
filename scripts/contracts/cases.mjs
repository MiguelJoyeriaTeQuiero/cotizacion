import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { createSpec } from '../../docs/api/openapi.mjs'
import { alta, snapshot, contacto } from '../../docs/api/examples.mjs'
import { operations, responseValidator, coverageFailures } from './contract.mjs'
import { invoke, cookieFrom } from './harness.mjs'
import { checkDocumentOwnership } from './document-cases.mjs'

export async function runCases() {
  const spec = createSpec(), validate = responseValidator(spec), results = [], handlers = new Map(), cookies = {}
  const { setMarketCache, bumpRate } = await import('../../api/_lib/store.js')
  const { hashPassword } = await import('../../api/_lib/crypto.js')
  process.env.ADMIN_USERS = JSON.stringify([
    { username: 'contrato', name: 'Operador sintético', password: hashPassword(alta.password) },
    { username: 'administracion', name: 'Administración sintética', password: hashPassword(alta.password), rol: 'administracion' },
  ])
  await setMarketCache({ fixing: { gold: 3110, silver: 31.1 }, change: { gold: 0, silver: 0 }, fetchedAt: Date.now() })
  async function check(name, path, method, { status = 200, category = 'responses', verify, role, ...request } = {}) {
    const route = path.split('?')[0], op = spec.paths[route]?.[method], started = performance.now()
    const row = { name, path: route, method, category, operationId: op?.operationId, tag: op?.tags[0], expectedStatus: status, action: request.body?.accion }
    let response
    try {
      if (!op) throw new Error('El escenario no corresponde a una operación del perfil actual')
      if (!handlers.has(route)) handlers.set(route, (await import(new URL(`../../${op['x-source-file']}`, import.meta.url))).default)
      response = await invoke(handlers.get(route), { path, method, cookie: cookies[role], ...request })
      row.actualStatus = response.statusCode
      const errors = validate(route, method, response)
      if (response.statusCode !== status) errors.unshift(`Se esperaba HTTP ${status}; recibido ${response.statusCode}`)
      assert.equal(errors.length, 0, errors.join('; '))
      if (verify) await verify(response)
      row.status = 'passed'
    } catch (error) { row.status = 'failed'; row.detail = error.message.slice(0, 1200) }
    row.durationMs = Math.round(performance.now() - started)
    results.push(row)
    return response || { headers: {}, body: {} }
  }
  const admin = '/api/admin/', account = '/api/portal/cuenta', documents = '/api/portal/documentos'
  const login = await check('Acceso administrativo y cookie HttpOnly', admin + 'login', 'post', {
    body: { username: 'contrato', password: alta.password }, verify: r => assert.match(r.headers['set-cookie'], /HttpOnly.*SameSite=Strict/),
  })
  cookies.admin = cookieFrom(login)
  const administracion = await check('Acceso de una cuenta de administración', admin + 'login', 'post', {
    body: { username: 'administracion', password: alta.password }, verify: r => assert.equal(r.body.user.rol, 'administracion'),
  })
  cookies.administracion = cookieFrom(administracion)
  const registered = await check('Alta válida y datos públicos del expediente', account, 'post', { body: alta, status: 201,
    verify: r => assert.equal('password' in r.body.cliente, false, 'El portal expone password') })
  cookies.client = cookieFrom(registered)
  const clientId = registered.body?.cliente?.id
  const second = await check('Alta de un segundo cliente aislado', account, 'post', {
    body: { ...alta, empresa: { ...alta.empresa, cif: 'B87654321' }, contacto: { ...alta.contacto, email: 'otra@example.test' } }, status: 201,
  })
  cookies.other = cookieFrom(second)
  cookies.invalid = 'tqm_admin=sesion-inventada-1234567890; tqm_cliente=sesion-inventada-1234567890'

  // Matriz obtenida de OpenAPI: cada operación privada debe rechazar ausencia,
  // cookie inventada y cookie del otro rol. Las acciones mixtas se cubren abajo.
  for (const op of operations(spec)) {
    const secured = op.security?.length && !op.security.some(requirement => Object.keys(requirement).length === 0)
    if (secured) {
      const adminOnly = op.security.every(requirement => requirement.AdminCookie)
      for (const [role, label] of [[undefined, 'Sin sesión'], ['invalid', 'Sesión inventada'], [adminOnly ? 'client' : 'admin', 'Rol ajeno']]) {
        await check(`${label}: acceso rechazado`, op.path, op.method, { role, status: 401, category: 'permissions', body: {} })
      }
    }
    if (op.parameters?.some(p => p.name === 'Origin' && p.required)) {
      for (const origin of [null, 'https://ajeno.example.test']) await check(origin ? 'Origen ajeno rechazado' : 'Origin obligatorio', op.path, op.method, {
        role: op.path.startsWith(admin) ? 'admin' : 'client', origin, body: {}, status: 403, category: 'permissions',
      })
    }
  }
  // Las operaciones marcadas x-roles: [gerente] (fórmulas y lo que sale de ellas)
  // rechazan a la cuenta de administración aunque su sesión sea válida.
  for (const op of operations(spec).filter(op => op['x-roles']?.length && !op['x-roles'].includes('administracion'))) {
    await check('Administración: sin acceso a fórmulas', op.path, op.method, { role: 'administracion', status: 403, category: 'permissions', body: {} })
  }
  await check('Sesión de administración con su papel', admin + 'session', 'get', { role: 'administracion', verify: r => assert.equal(r.body.user.rol, 'administracion') })
  await check('Acción enviar requiere cliente', account, 'post', { body: { accion: 'enviar' }, status: 401, category: 'permissions' })
  await check('Cookie administrativa no autoriza enviar', account, 'post', { role: 'admin', body: { accion: 'enviar' }, status: 401, category: 'permissions' })
  await check('Sesión administrativa vigente', admin + 'session', 'get', { role: 'admin' })
  await check('Expediente propio y almacén en memoria', account, 'get', { role: 'client', verify: r => assert.equal(r.body.almacen, 'memoria') })
  await check('Cotización pública sin factores privados', '/api/prices', 'get', { origin: null, verify: r => {
    assert.equal(r.body.stale, false)
    for (const grade of [...r.body.gold, ...r.body.silver]) for (const key of ['f1', 'f2', 'f3']) assert.equal(key in grade, false, `Se expone ${key}`)
  } })
  await check('HEAD conserva cabeceras y omite cuerpo', '/api/prices', 'head', { verify: r => { assert.equal(r.raw.length, 0); assert.match(r.headers['cache-control'], /s-maxage=30/) } })
  const initial = await check('Lectura de fórmulas', admin + 'formulas', 'get', { role: 'admin' })
  const initialVersion = initial.body?.version ?? 0
  await check('Publicación y nueva versión', admin + 'formulas', 'put', { role: 'admin', body: { ...snapshot, expectedVersion: initialVersion }, verify: r => assert.equal(r.body.version, initialVersion + 1) })
  await check('Versión antigua rechazada', admin + 'formulas', 'put', { role: 'admin', body: { ...snapshot, expectedVersion: initialVersion }, status: 409, category: 'validation' })
  for (const [field, value] of [['divisor', 0], ['divisor', 1001], ['refreshSeconds', 29], ['refreshSeconds', 86401], ['gold', []], ['silver', Array(25).fill(snapshot.silver[0])]]) {
    await check(`Límite de ${field}: entrada fuera de rango`, admin + 'formulas', 'put', { role: 'admin', body: { ...snapshot, [field]: value }, status: 422, category: 'validation' })
  }
  await check('Factor comercial fuera de rango', admin + 'formulas', 'put', { role: 'admin', body: { ...snapshot, gold: [{ ...snapshot.gold[0], f1: 3 }] }, status: 422, category: 'validation' })
  await check('Historial de publicación con snapshot', admin + 'history', 'get', { role: 'admin', verify: r => assert.equal(r.body.entries.length, 1) })
  await check('Serie con muestras reales del escenario', admin + 'series', 'get', { role: 'admin', verify: r => assert.ok(r.body.samples.length > 0) })
  await check('Ventana desconocida normalizada a 30', admin + 'series?days=123', 'get', { role: 'admin', category: 'validation', verify: r => assert.equal(r.body.days, 30) })
  await check('Media de un día pasado sin registros', admin + 'series?fecha=2026-01-05', 'get', { role: 'admin', verify: r => { assert.equal(r.body.fecha, '2026-01-05'); assert.equal(r.body.media, null) } })
  await check('Fecha imposible rechazada', admin + 'series?fecha=2026-02-30', 'get', { role: 'admin', status: 400, category: 'validation' })
  await check('Escenario guardado sin publicar', admin + 'scenarios', 'put', { role: 'admin', body: { name: 'Contrato', snapshot } })
  await check('Lista de escenarios', admin + 'scenarios', 'get', { role: 'admin', verify: r => assert.equal(r.body.scenarios.length, 1) })
  await check('Escenario eliminado', admin + 'scenarios', 'delete', { role: 'admin', body: { name: 'Contrato' }, verify: r => assert.equal(r.body.scenarios.length, 0) })
  for (const method of ['put', 'delete']) await check('Nombre de escenario demasiado largo', admin + 'scenarios', method, { role: 'admin', body: { name: 'x'.repeat(41), snapshot }, status: 422, category: 'validation' })

  await check('Alta incompleta rechazada', account, 'post', { body: { accion: 'alta' }, status: 422, category: 'validation' })
  await check('Alta duplicada rechazada', account, 'post', { body: alta, status: 409, category: 'validation' })
  await check('Acceso administrativo incorrecto rechazado', admin + 'login', 'post', { body: { username: 'contrato', password: 'incorrecta' }, status: 401, category: 'permissions' })
  await check('Acceso de cliente incorrecto rechazado', account, 'post', { body: { accion: 'entrar', email: alta.contacto.email, password: 'incorrecta' }, status: 401, category: 'permissions' })
  await check('Acceso de cliente válido', account, 'post', { body: { accion: 'entrar', email: alta.contacto.email, password: alta.password } })
  await check('Recuperación desconocida devuelve respuesta genérica', account, 'post', { body: { accion: 'olvide', email: 'inexistente@example.test' }, verify: r => assert.equal(r.body.ok, true) })
  await check('Mensaje de la web guardado', account, 'post', { body: contacto, verify: r => assert.equal(r.body.ok, true) })
  await check('Mensaje sin aceptar la privacidad rechazado', account, 'post', { body: { ...contacto, privacidad: false }, status: 422, category: 'validation' })
  await check('Mensaje a un buzón que no es de la web rechazado', account, 'post', { body: { ...contacto, destino: 'otro@example.test' }, status: 422, category: 'validation' })
  await check('Código inválido rechazado', account, 'post', { body: { accion: 'restablecer', token: 'INVALIDO', password: alta.password }, status: 400, category: 'validation' })
  for (const password of ['corta', 'x'.repeat(201)]) await check('Longitud de contraseña rechazada', account, 'post', { body: { accion: 'restablecer', token: 'INVALIDO', password }, status: 422, category: 'validation' })
  await check('Envío sin documentos rechazado', account, 'post', { role: 'client', body: { accion: 'enviar' }, status: 422, category: 'validation' })
  const documentBody = { accion: 'local', nombre: 'sintetico.pdf', tipo: 'application/pdf', base64: 'JVBERi0xLjQK' }
  const uploaded = await check('Documento sintético subido en memoria', documents, 'post', { role: 'client', body: documentBody })
  const docId = uploaded.body?.cliente?.documentos?.[0]?.id
  await check('Otro cliente no puede borrar el documento', documents, 'delete', { role: 'other', body: { id: docId }, status: 404, category: 'permissions' })
  await check('Otro cliente no puede renombrar el documento', documents, 'post', { role: 'other', body: { accion: 'etiqueta', id: docId, etiqueta: 'Ajeno' }, status: 404, category: 'permissions' })
  await check('Confirmar ruta ajena se rechaza antes de Blob', documents, 'post', { role: 'client', body: { accion: 'confirmar', url: 'https://example.test/falso', pathname: 'clientes/ajeno/falso' }, status: 403, category: 'permissions' })
  await check('Token Blob sin proveedor configurado', documents, 'post', { role: 'client', body: { type: 'blob.generate-client-token', payload: { pathname: `clientes/${clientId}/sintetico.pdf`, multipart: false, clientPayload: null } }, status: 501, category: 'validation' })
  await checkDocumentOwnership({ check, clientId, otherId: second.body?.cliente?.id })
  await check('Firma de archivo incorrecta rechazada', documents, 'post', { role: 'client', body: { ...documentBody, base64: Buffer.from('texto plano').toString('base64') }, status: 422, category: 'validation' })
  const oversized = Buffer.alloc(2.5 * 1024 * 1024 + 1); oversized.write('%PDF-1.4\n')
  await check('Archivo superior a 2,5 MiB rechazado', documents, 'post', { role: 'client', body: { ...documentBody, base64: oversized.toString('base64') }, status: 422, category: 'validation' })
  await check('Etiqueta modificada', documents, 'post', { role: 'client', body: { accion: 'etiqueta', id: docId, etiqueta: 'Documento de prueba' } })
  await check('Bandeja administrativa', admin + 'clientes', 'get', { role: 'admin', verify: r => assert.equal(r.body.clientes.length, 2) })
  await check('Expediente administrativo sin contraseña', admin + `clientes?id=${clientId}`, 'get', { role: 'admin', verify: r => assert.equal('password' in r.body.cliente, false, 'Expediente expone password') })
  await check('Descarga binaria y cabeceras de aislamiento', admin + `clientes?id=${clientId}&doc=${docId}`, 'get', { role: 'admin', verify: r => {
    assert.match(r.headers['content-security-policy'], /sandbox/)
    assert.equal(r.headers['x-content-type-options'], 'nosniff')
    assert.equal(r.raw.toString(), '%PDF-1.4\n')
  } })
  const bandeja = await check('Mensajes de la web en el panel', admin + 'clientes?vista=mensajes', 'get', { role: 'administracion', verify: r => assert.equal(r.body.mensajes.length, 1) })
  const mensajeId = bandeja.body?.mensajes?.[0]?.id
  await check('Mensaje entero sin la IP de la aceptación', admin + `clientes?mensaje=${mensajeId}`, 'get', { role: 'administracion', verify: r => assert.equal('ip' in r.body.mensaje.privacidad, false, 'Se expone la IP') })
  await check('Vista desconocida rechazada', admin + 'clientes?vista=otra', 'get', { role: 'admin', status: 400, category: 'validation' })
  await check('Mensaje marcado como atendido', admin + 'clientes', 'put', { role: 'administracion', body: { accion: 'mensaje', id: mensajeId, atendido: true }, verify: r => assert.equal(r.body.mensaje.atendidoPor, 'administracion') })
  await check('Marcar sin sí o no rechazado', admin + 'clientes', 'put', { role: 'admin', body: { accion: 'mensaje', id: mensajeId, atendido: 'si' }, status: 422, category: 'validation' })
  await check('Cliente no puede descargar mediante administración', admin + `clientes?id=${clientId}&doc=${docId}`, 'get', { role: 'client', status: 401, category: 'permissions' })
  await check('Solicitud enviada con documento', account, 'post', { role: 'client', body: { accion: 'enviar' } })
  await check('Rechazo administrativo requiere motivo', admin + 'clientes', 'put', { role: 'admin', body: { accion: 'rechazar', id: clientId }, status: 422, category: 'validation' })
  for (const accion of ['documentacion', 'rechazar']) await check(`Decisión: ${accion}`, admin + 'clientes', 'put', { role: 'admin', body: { accion, id: clientId, nota: 'Motivo sintético' } })
  await check('Documento eliminado por su propietario', documents, 'delete', { role: 'client', body: { id: docId }, verify: r => assert.equal(r.body.cliente.documentos.length, 0) })
  await check('Documento de respaldo para aprobación', documents, 'post', { role: 'client', body: documentBody })
  await check('Expediente aprobado', admin + 'clientes', 'put', { role: 'admin', body: { accion: 'aprobar', id: clientId }, verify: r => assert.equal(r.body.cliente.estado, 'aprobado') })
  await check('Expediente aprobado no admite subir archivos', documents, 'post', { role: 'client', body: documentBody, status: 409, category: 'permissions' })
  await check('Expediente aprobado no admite borrar archivos', documents, 'delete', { role: 'client', body: { id: docId }, status: 409, category: 'permissions' })
  await check('Expediente aprobado no puede reenviarse', account, 'post', { role: 'client', body: { accion: 'enviar' }, status: 409, category: 'validation' })
  const code = await check('Recuperación asistida por administrador', admin + 'clientes', 'put', { role: 'admin', body: { accion: 'clave', id: clientId } })
  const recovered = await check('Código válido cambia contraseña y abre sesión', account, 'post', { body: { accion: 'restablecer', token: code.body?.codigo, password: 'Nueva-sintetica-2026' } })
  cookies.recovered = cookieFrom(recovered)
  await check('Código consumido no se reutiliza secuencialmente', account, 'post', { body: { accion: 'restablecer', token: code.body?.codigo, password: 'Nueva-sintetica-2026' }, status: 400, category: 'permissions' })
  await check('Salida de cliente', account, 'post', { role: 'recovered', body: { accion: 'salir' } })
  await check('Sesión cerrada de cliente rechazada', account, 'get', { role: 'recovered', status: 401, category: 'permissions' })
  // Cuerpos malformados y límites del lector de streams. El bypass de req.body
  // ya parseado sigue documentado como fallo pendiente; no se presenta corregido.
  for (const [path, method, role] of [[admin + 'login', 'post', undefined], [admin + 'formulas', 'put', 'admin'], [admin + 'scenarios', 'put', 'admin'], [admin + 'clientes', 'put', 'admin'], [account, 'post', undefined], [documents, 'post', 'other']]) {
    await check('JSON malformado rechazado', path, method, { role, raw: '{', status: 400, category: 'validation' })
    await check('Cuerpo por stream excesivo rechazado', path, method, { role, raw: ' '.repeat(path === documents ? 5 * 1024 * 1024 + 1 : 64 * 1024 + 1), status: 400, category: 'validation' })
  }
  // Precarga de contador sintético: verifica el umbral sin gastar 20 hashes.
  for (const [bucket, count, path, body] of [
    ['login:ip:', 20, admin + 'login', { username: 'contrato', password: alta.password }],
    ['portal:login:', 20, account, { accion: 'entrar', email: alta.contacto.email, password: alta.password }],
    ['portal:alta:', 5, account, alta], ['portal:clave:', 5, account, { accion: 'olvide', email: alta.contacto.email }],
    ['portal:restablecer:', 20, account, { accion: 'restablecer', token: 'INVALIDO', password: alta.password }],
    ['portal:contacto:', 5, account, contacto],
  ]) {
    const ip = '192.0.2.99'
    for (let i = 0; i < count; i++) await bumpRate(bucket + ip, 3600)
    await check(`Cuota agotada: ${bucket}`, path, 'post', { ip, body, status: 429, category: 'validation', verify: r => assert.ok(r.body.retryAfter > 0) })
  }
  await check('Salida administrativa', admin + 'logout', 'post', { role: 'admin' })
  await check('Sesión administrativa cerrada rechazada', admin + 'session', 'get', { role: 'admin', status: 401, category: 'permissions' })
  results.push(...coverageFailures(spec, results))
  return results
}
