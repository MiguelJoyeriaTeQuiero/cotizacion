import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { exampleSchema } from '../docs-core.mjs'

export const METHODS = ['get', 'head', 'post', 'put', 'patch', 'delete', 'options']
export const operations = spec => Object.entries(spec.paths).flatMap(([path, item]) =>
  METHODS.filter(method => item[method]).map(method => ({ path, method, ...item[method] })))

export const excludedActions = [
  { path: '/api/portal/cuenta', method: 'post', action: 'demo', reason: 'Atajo local para preparar cierres; fuera de estos escenarios.' },
  { path: '/api/admin/clientes', method: 'put', action: 'limites', reason: 'Configuración del módulo de cierres aplazado.' },
]
export function coverageFailures(spec, results) {
  return operations(spec).flatMap(op => {
    const rows = results.filter(row => row.path === op.path && row.method === op.method && row.status === 'passed')
    const missing = []
    if (!rows.some(row => row.expectedStatus < 300)) missing.push('Falta un escenario de éxito con respuesta validada')
    for (const action of op['x-actions'] || []) {
      if (!rows.some(row => row.action === action) && !excludedActions.some(item => item.path === op.path && item.method === op.method && item.action === action)) missing.push(`Acción sin escenario: ${action}`)
    }
    return missing.map(detail => ({ name: 'Cobertura incompleta', category: 'coverage', path: op.path, method: op.method, operationId: op.operationId, tag: op.tags[0], status: 'failed', detail }))
  })
}

/** Compilación por esquema y proceso; nunca modifica la respuesta para hacerla válida. */
export function responseValidator(spec) {
  const ajv = new Ajv({ strict: false, allErrors: true, validateFormats: true })
  addFormats(ajv)
  for (const format of ['password', 'binary', 'byte', 'int32', 'int64', 'float', 'double']) ajv.addFormat(format, true)
  const cache = new Map()
  return (path, method, response) => {
    const op = spec.paths[path]?.[method.toLowerCase()]
    if (!op) return ['Operación no documentada']
    const contract = op.responses[response.statusCode] || op.responses.default
    if (!contract) return [`Estado HTTP ${response.statusCode} no documentado`]
    // HTTP HEAD no transmite cuerpo, aunque el handler lo calcule.
    if (method.toLowerCase() === 'head') return []
    const mime = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
    const media = contract.content?.[mime] || contract.content?.['*/*']
    if (!media?.schema) return [`Tipo de respuesta no documentado: ${mime || '(sin Content-Type)'}`]
    if (media.schema.format === 'binary') return Buffer.isBuffer(response.raw) && response.raw.length ? [] : ['Archivo vacío o no binario']
    const key = `${path}:${method}:${response.statusCode}:${mime}`
    if (!cache.has(key)) cache.set(key, ajv.compile(exampleSchema({ ...media.schema, components: spec.components })))
    const validate = cache.get(key)
    if (validate(response.body)) return []
    // Solo ubicaciones y reglas: nunca vuelca cuerpos, cookies ni credenciales.
    return validate.errors.slice(0, 8).map(error => `${error.instancePath || '/'}: ${error.message}`)
  }
}

const ignored = new Set(['description', 'summary', 'example', 'examples', 'title', 'externalDocs'])
export function structural(value, namedEntries = false) {
  if (Array.isArray(value)) return value.map(child => structural(child))
  if (!value || typeof value !== 'object') return value
  const dictionaries = new Set(['properties', 'schemas', 'paths', 'responses', 'headers', 'content', 'securitySchemes', 'mapping'])
  return Object.fromEntries(Object.keys(value).sort().filter(key => namedEntries || !ignored.has(key)).map(key => [key, structural(value[key], dictionaries.has(key))]))
}
const same = (a, b) => JSON.stringify(structural(a)) === JSON.stringify(structural(b))

export function baselineOf(spec) {
  return structural({ openapi: spec.openapi, paths: Object.fromEntries(Object.entries(spec.paths).map(([path, item]) =>
    [path, Object.fromEntries(METHODS.filter(method => item[method]).map(method => {
      const op = item[method]
      return [method, { operationId: op.operationId, security: op.security ?? spec.security ?? [], parameters: [...(item.parameters || []), ...(op.parameters || [])],
        requestBody: op.requestBody, responses: op.responses, 'x-actions': op['x-actions'] || [] }]
    }))])), components: spec.components })
}

const dereference = (value, spec) => {
  if (!value?.$ref) return value
  if (!value.$ref.startsWith('#/components/')) throw new Error('La comparación solo admite referencias locales a components')
  const resolved = value.$ref.slice(2).split('/').reduce((node, key) => node?.[key], spec)
  if (!resolved) throw new Error(`Referencia inexistente: ${value.$ref}`)
  return resolved
}

/** Comparación conservadora: una diferencia no clasificable exige revisión explícita. */
export function compatibilityIssues(before, after) {
  const issues = []
  const emit = (op, detail) => issues.push({ path: op.path, method: op.method, operationId: op.operationId, detail })
  const compareSchema = (oldValue, newValue, direction, where, op, visited = new Set()) => {
    if (!oldValue && !newValue) return
    const marker = `${oldValue?.$ref}|${newValue?.$ref}|${direction}`
    if (oldValue?.$ref && newValue?.$ref) {
      if (visited.has(marker)) return
      visited = new Set([...visited, marker])
    }
    const old = dereference(oldValue, before), next = dereference(newValue, after)
    if (!old || !next || typeof old !== 'object' || typeof next !== 'object') {
      if (!same(old, next)) emit(op, `${where}: cambia el esquema`)
      return
    }
    for (const key of ['type', 'format', 'pattern', 'nullable', 'readOnly', 'writeOnly', 'multipleOf', 'additionalProperties', 'discriminator', 'not']) {
      if (!same(old[key], next[key])) emit(op, `${where}: cambia ${key}`)
    }
    const oldRequired = old.required || [], nextRequired = next.required || []
    const lost = direction === 'request' ? nextRequired.filter(k => !oldRequired.includes(k)) : oldRequired.filter(k => !nextRequired.includes(k))
    if (lost.length) emit(op, `${where}: cambia obligatoriedad de ${lost.join(', ')}`)
    if (old.enum || next.enum) {
      const incompatible = direction === 'request'
        ? next.enum && (!old.enum || old.enum.some(v => !next.enum.includes(v)))
        : old.enum && (!next.enum || next.enum.some(v => !old.enum.includes(v)))
      if (incompatible) emit(op, `${where}: cambia el conjunto de valores admitidos`)
    }
    for (const [min, max] of [['minimum', 'maximum'], ['minLength', 'maxLength'], ['minItems', 'maxItems'], ['minProperties', 'maxProperties']]) {
      const stricter = (next[min] ?? -Infinity) > (old[min] ?? -Infinity) || (next[max] ?? Infinity) < (old[max] ?? Infinity)
      const wider = (next[min] ?? -Infinity) < (old[min] ?? -Infinity) || (next[max] ?? Infinity) > (old[max] ?? Infinity)
      if (direction === 'request' ? stricter : wider) emit(op, `${where}: cambian límites ${min}/${max}`)
    }
    for (const key of ['exclusiveMinimum', 'exclusiveMaximum', 'uniqueItems']) if (!same(old[key], next[key])) emit(op, `${where}: cambia ${key}`)
    for (const [key, child] of Object.entries(old.properties || {})) {
      if (!next.properties?.[key]) emit(op, `${where}.${key}: campo eliminado`)
      else compareSchema(child, next.properties[key], direction, `${where}.${key}`, op, visited)
    }
    if (old.items || next.items) compareSchema(old.items, next.items, direction, `${where}[]`, op, visited)
    for (const key of ['oneOf', 'anyOf', 'allOf']) {
      const oldList = old[key] || [], nextList = next[key] || []
      if (oldList.length !== nextList.length) emit(op, `${where}: cambian variantes ${key}`)
      oldList.forEach((child, index) => compareSchema(child, nextList[index], direction, `${where}.${key}[${index}]`, op, visited))
    }
  }
  for (const op of operations(before)) {
    const next = after.paths[op.path]?.[op.method]
    if (!next) { emit(op, 'Ruta o método eliminado'); continue }
    if (!same(op.security, next.security ?? after.security ?? [])) emit(op, 'Cambian permisos de acceso documentados')
    if (op.operationId !== next.operationId) emit(op, 'Cambia el identificador de operación')
    for (const action of op['x-actions'] || []) if (!(next['x-actions'] || []).includes(action)) emit(op, `Acción eliminada: ${action}`)
    const oldParams = op.parameters || [], nextParams = [...(after.paths[op.path].parameters || []), ...(next.parameters || [])]
    for (const param of oldParams) {
      const other = nextParams.find(p => p.name === param.name && p.in === param.in)
      if (!other) emit(op, `Parámetro eliminado: ${param.name}`)
      else {
        if (!param.required && other.required) emit(op, `Parámetro ahora obligatorio: ${param.name}`)
        compareSchema(param.schema, other.schema, 'request', param.name, op)
      }
    }
    for (const param of nextParams) if (param.required && !oldParams.some(p => p.in === param.in && p.name === param.name)) emit(op, `Nuevo parámetro obligatorio: ${param.name}`)
    if (!op.requestBody?.required && next.requestBody?.required) emit(op, 'Cuerpo ahora obligatorio')
    const compareContent = (oldContent, newContent, direction, where) => {
      for (const [mime, media] of Object.entries(oldContent || {})) {
        if (!newContent?.[mime]) emit(op, `${where}: formato eliminado ${mime}`)
        else compareSchema(media.schema, newContent[mime].schema, direction, `${where} ${mime}`, op)
      }
    }
    compareContent(op.requestBody?.content, next.requestBody?.content, 'request', 'Petición')
    for (const [status, res] of Object.entries(op.responses)) {
      if (!next.responses[status]) emit(op, `Respuesta ${status} eliminada`)
      else {
        compareContent(res.content, next.responses[status].content, 'response', `Respuesta ${status}`)
        for (const [name, header] of Object.entries(res.headers || {})) {
          if (!next.responses[status].headers?.[name]) emit(op, `Cabecera eliminada: ${name}`)
          else compareSchema(header.schema, next.responses[status].headers[name].schema, 'response', `Cabecera ${name}`, op)
        }
      }
    }
  }
  if (!same(before.components?.securitySchemes, structural(after.components?.securitySchemes))) issues.push({ detail: 'Cambian los mecanismos de autenticación', path: null, method: null })
  return issues
}
