// Documentos del alta de cliente.
//
// Viven en Vercel Blob con acceso **privado**: no hay ninguna URL que se pueda
// pasar por ahí. Se leen solo a través del panel, con sesión de TQM.
//
// El navegador sube directo al almacén con un token temporal que emite
// este servidor. Así los archivos no pasan por la función, que tiene un tope de
// 4,5 MB por petición y se quedaría corta con un PDF escaneado.
//
// En local, si no hay almacén configurado, se guarda en el almacén en memoria
// para poder probar el circuito entero sin dar de alta nada. Igual que con
// Redis: es un atajo que solo funciona en tu ordenador.

import { get, head, del } from '@vercel/blob'
import { redis, hasStorage } from './store.js'
import { tipoRealDe, TIPOS_ADMITIDOS, TAMANO_MAXIMO } from './validate-cliente.js'

const K = { local: (id) => `tqm:doc:${id}` }

const esLocal = !process.env.VERCEL && process.env.NODE_ENV !== 'production'

// Sin Blob y en local el archivo viaja por la función, así que hay que
// respetar el tope de cuerpo de petición.
export const TAMANO_MAXIMO_LOCAL = 2.5 * 1024 * 1024

export function hayBlob() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN)
}

export function modoAlmacen() {
  if (hayBlob()) return 'blob'
  if (esLocal) return 'memoria'
  return null
}

// Reglas puras compartidas por la autorización de subida, lectura y borrado.
// Un único nombre de archivo evita normalizaciones de URL y rutas relativas.
export function esRutaDeCliente(pathname, clienteId) {
  if (typeof clienteId !== 'string' || !clienteId.startsWith('cli_') || clienteId.length <= 4 || /[^A-Za-z0-9_-]/.test(clienteId)) return false
  if (typeof pathname !== 'string') return false
  const partes = pathname.split('/')
  return partes.length === 3 && partes[0] === 'clientes' && partes[1] === clienteId
    && partes[2].length > 0 && !/[^A-Za-z0-9._-]/.test(partes[2]) && !['.', '..'].includes(partes[2])
}

export function esReferenciaDeCliente(doc, clienteId) {
  if (!doc || !esRutaDeCliente(doc.pathname, clienteId)) return false
  if (doc.almacen === 'memoria') {
    return /^doc_[A-Za-z0-9_-]+$/.test(doc.id) && doc.pathname === `clientes/${clienteId}/${doc.id}`
  }
  if (doc.almacen !== 'blob' || typeof doc.url !== 'string') return false
  try {
    const url = new URL(doc.url)
    return url.protocol === 'https:' && /^[a-z0-9-]+\.private\.blob\.vercel-storage\.com$/.test(url.hostname)
      && !url.username && !url.password && !url.port && !url.search && !url.hash
      && url.pathname === `/${doc.pathname}` && url.href === doc.url
  } catch { return false }
}

function exigirPropiedad(condicion) {
  if (!condicion) throw Object.assign(new Error('Ese archivo no es de esta solicitud'), { code: 'DOCUMENTO_AJENO' })
}

function coincideReferencia(doc, blob, clienteId) {
  return esReferenciaDeCliente({ ...blob, almacen: 'blob' }, clienteId)
    && blob.url === doc.url && blob.pathname === doc.pathname
}

async function metadatosAutorizados(doc, clienteId) {
  exigirPropiedad(esReferenciaDeCliente(doc, clienteId))
  // Consultar por ruta liga la operación al almacén del servidor: nunca se
  // utiliza una URL aportada por el navegador como destino de lectura/borrado.
  const blob = await head(doc.pathname)
  exigirPropiedad(coincideReferencia(doc, blob, clienteId))
  return blob
}

/**
 * Comprueba que el archivo subido existe de verdad, que no se ha colado por
 * encima del tamaño y que por dentro es lo que dice ser.
 *
 * Devuelve null si no se puede validar el contenido; una referencia ajena
 * lanza DOCUMENTO_AJENO. En ninguno de esos casos se borra el objeto.
 */
export async function verificarBlob(doc, clienteId) {
  try {
    const blob = await metadatosAutorizados(doc, clienteId)
    if (!Number.isFinite(blob.size) || blob.size <= 0 || blob.size > TAMANO_MAXIMO) return null

    const res = await get(blob.pathname, { access: 'private', useCache: false })
    if (!res || res.statusCode !== 200) return null
    const reader = res.stream.getReader()
    try {
      exigirPropiedad(coincideReferencia(doc, res.blob, clienteId))
      const { size, contentType } = res.blob
      if (!Number.isFinite(size) || size !== blob.size) return null
      const { value } = await reader.read()
      const tipoReal = tipoRealDe(value || new Uint8Array())
      if (!tipoReal || !TIPOS_ADMITIDOS.includes(tipoReal)) return null
      return { tamano: size, tipo: tipoReal, contentType, url: blob.url, pathname: blob.pathname }
    } finally {
      await reader.cancel().catch(() => {})
    }
  } catch (err) {
    if (err.code === 'DOCUMENTO_AJENO') throw err
    console.error('[documentos] No se ha podido verificar el archivo')
    return null
  }
}

/** Guarda un archivo en el almacén en memoria (solo desarrollo local). */
export async function guardarLocal(id, base64, tipoDeclarado) {
  if (!esLocal || !hasStorage()) return null
  let buffer
  try {
    buffer = Buffer.from(String(base64), 'base64')
  } catch {
    return null
  }
  if (!buffer.length || buffer.length > TAMANO_MAXIMO_LOCAL) return null

  const tipoReal = tipoRealDe(buffer)
  if (!tipoReal || !TIPOS_ADMITIDOS.includes(tipoReal)) return null
  if (tipoDeclarado && tipoDeclarado !== tipoReal) return null

  await redis().set(K.local(id), buffer.toString('base64'))
  return { tamano: buffer.length, tipo: tipoReal }
}

/**
 * Devuelve el contenido de un documento para servirlo desde el panel.
 * `stream` cuando viene de Blob, `buffer` cuando viene del almacén local.
 */
export async function leerDocumento(doc, clienteId) {
  if (!esReferenciaDeCliente(doc, clienteId)) return null
  if (doc.almacen === 'memoria') {
    const base64 = await redis().get(K.local(doc.id))
    if (!base64) return null
    return { buffer: Buffer.from(String(base64), 'base64'), tipo: doc.tipo }
  }
  try {
    const blob = await metadatosAutorizados(doc, clienteId)
    const res = await get(blob.pathname, { access: 'private', useCache: false })
    if (!res || res.statusCode !== 200) return null
    if (!coincideReferencia(doc, res.blob, clienteId)) {
      await res.stream.cancel().catch(() => {})
      return null
    }
    return { stream: res.stream, tipo: res.blob.contentType || doc.tipo }
  } catch (err) {
    if (err.code !== 'DOCUMENTO_AJENO') console.error('[documentos] No se ha podido leer el archivo')
    return null
  }
}

export async function borrarDocumento(doc, clienteId) {
  exigirPropiedad(esReferenciaDeCliente(doc, clienteId))
  if (doc.almacen === 'memoria') {
    await redis().del(K.local(doc.id))
    return
  }
  const blob = await metadatosAutorizados(doc, clienteId)
  // No borrar una versión que haya cambiado desde la comprobación.
  if (!blob.etag) throw new Error('No se ha podido verificar la versión del archivo')
  await del(blob.pathname, { ifMatch: blob.etag })
}
