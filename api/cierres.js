import { json, methodNotAllowed, readJson, isSameOrigin, clientIp, parseCookies, origenPublico } from './_lib/http.js'
import { readSession } from './_lib/auth.js'
import { leerSesionCliente, getCliente } from './_lib/clientes.js'
import { hasStorage } from './_lib/store.js'
import {
  validarLineas, validarAjuste, valorar, crearCierre, getCierre, guardarCierre, ajustarCierre,
  leerModalidad, conCierre, listarPendientes, listarMes, listarMeses, listarDeCliente, mesDe, MES_RE,
} from './_lib/cierres.js'
import { pdfCierre, csvCierre } from './_lib/justificante.js'
import { horarioActual, textoCerrado, validarFestivos, getFestivos, guardarFestivos, getInterruptor, guardarInterruptor } from './_lib/horario.js'
import { tarifaActual, tarifaCierre, tarifaCompleta } from './_lib/tarifa.js'
import { avisarSolicitud } from './_lib/avisos.js'
import { COOKIE_CLIENTE } from './portal/cuenta.js'
import { PHONES } from '../src/contactInfo.js'

// Cierres. Un mismo recurso con dos públicos:
//
//   · el cliente pide un cierre y ve los suyos (no puede anularlos: si se
//     arrepiente, llama, y TQM rechaza la solicitud);
//   · TQM ve la bandeja entera, ajusta, confirma o rechaza, y puede anular un
//     cierre ya confirmado si hubo un error.
//
// La reserva de precio no caduca: vale hasta que TQM decide.
//
// Están en la misma función porque son el mismo dato y así el permiso se decide
// en un solo sitio, que es donde conviene tenerlo a la vista. La sesión del
// panel se mira primero; si no la hay, se prueba la del portal. Un cliente
// nunca ve un cierre que no sea suyo, y no puede confirmar nada.
//
// Aquí viven también las dos cosas que necesita el portal para cerrar y que no
// son un cierre: la tarifa de las leyes que se pueden cerrar y el horario
// (GET ?vista=tarifa, ?vista=horario). Y los festivos, que los lleva el panel
// (PUT con accion=festivos), y el interruptor que activa o desactiva los
// cierres, que solo toca el gerente (PUT con accion=interruptor). Van en esta función y no en otras nuevas porque el
// proyecto está en el tope de funciones del plan de Vercel.

const MAX_PENDIENTES = 10

// Lo que puede hacer TQM con un cierre (además de los festivos).
const ACCIONES = new Set(['ajustar', 'confirmar', 'rechazar', 'anular'])

// La tienda ve gramos y precio por gramo, nunca importes ni totales: el
// importe sale del pesaje y el ensayo, y lo confirma TQM por teléfono. No basta
// con no pintarlos en pantalla; no salen de aquí.
const sinImportes = (lineas) => (Array.isArray(lineas) ? lineas.map(({ importe: _i, ...l }) => l) : lineas)

function vista(cierre, { paraCliente }) {
  const { ip, ...resto } = cierre

  // Al cliente le llega el lote ajustado y lo que él pidió, para que pueda
  // comparar los dos. Quién lo tocó y por qué es cosa de casa.
  if (paraCliente) {
    delete resto.ajustes
    delete resto.ajustadoPor
    delete resto.anuladoPor
    delete resto.formulasRespaldo
    delete resto.total
    resto.lineas = sinImportes(resto.lineas)
    if (resto.pedido) resto.pedido = { gramos: resto.pedido.gramos, lineas: sinImportes(resto.pedido.lineas) }
    // De los correos, a la tienda solo le importa si le llegó el suyo.
    if (resto.correos?.cliente) resto.correo = { enviado: Boolean(resto.correos.cliente.enviado) }
    delete resto.correos
  }

  // Lo que quedaba de cuando la reserva caducaba no se enseña: ya no significa
  // nada.
  delete resto.reservaMinutos
  delete resto.expiraEn
  delete resto.revalorizadoEn

  return {
    ...resto,
    modalidad: resto.modalidad || 'cierre',
    // Al cliente no le sirve de nada saber con qué versión de fórmulas se
    // calculó; a TQM sí, para cuadrarlo con el historial.
    formulasVersion: paraCliente ? undefined : resto.formulasVersion,
  }
}

// El portal se identifica en cada petición. Hace falta porque un mismo
// navegador puede llevar las dos sesiones a la vez —alguien de TQM que además
// entra al portal para probarlo— y las dos cookies viajan a esta misma URL: sin
// esto contestaría el panel, y el portal se quedaría sin poder pedir un cierre.
const CABECERA_PORTAL = 'x-tqm-portal'

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost')
  // La cabecera no viaja en una descarga —un enlace no lleva cabeceras—, así
  // que para eso vale también el parámetro. Solo sirve para pedir menos
  // permisos de los que se tienen, nunca más.
  const desdeElPortal = String(req.headers[CABECERA_PORTAL] || '') === '1' ||
    url.searchParams.get('portal') === '1'
  const admin = desdeElPortal ? null : await readSession(req)
  const portal = admin ? null : await leerSesionCliente(parseCookies(req)[COOKIE_CLIENTE])

  if (!admin && !portal) return json(res, 401, { error: 'Sin sesión' })
  const cliente = portal?.cliente ?? null

  // ─── Consulta ──────────────────────────────────────────────────────────────
  if (req.method === 'GET') {
    const ref = url.searchParams.get('ref')
    const formato = url.searchParams.get('formato')
    const pedida = url.searchParams.get('vista')

    // ── La tarifa para cerrar ─────────────────────────────────────────────────
    //
    // Las leyes que se pueden cerrar, con su precio de este momento, y el
    // horario. Es lo que pinta el portal de una tienda aprobada; incluye las
    // leyes que no se anuncian en la web (21k, 8k). Al panel le llegan todas,
    // con sus marcas de dónde sale cada una.
    if (pedida === 'tarifa') {
      if (cliente && cliente.estado !== 'aprobado') {
        return json(res, 403, { error: 'Tu cuenta todavía no está aprobada' })
      }
      try {
        const [tarifa, horario] = await Promise.all([tarifaActual(), horarioActual()])
        const vistaTarifa = admin ? tarifaCompleta(tarifa) : tarifaCierre(tarifa)
        return json(res, 200, { ...vistaTarifa, horario })
      } catch (err) {
        console.error('[cierres] tarifa →', err.message)
        return json(res, 503, { error: 'Cotización no disponible temporalmente' })
      }
    }

    // ── El horario ────────────────────────────────────────────────────────────
    if (pedida === 'horario') {
      const horario = await horarioActual()
      if (!admin) return json(res, 200, { horario })
      const [festivos, interruptor] = await Promise.all([getFestivos(), getInterruptor()])
      return json(res, 200, { horario, festivos, interruptor })
    }

    if (pedida) return json(res, 400, { error: 'Vista no reconocida' })

    // ── El justificante ──────────────────────────────────────────────────────
    //
    // El PDF lo puede descargar el cliente del cierre y cualquiera de TQM; el
    // bloque para el ERP es solo de casa.
    if (ref && formato) {
      const cierre = await getCierre(ref)
      if (!cierre || (cliente && cierre.clienteId !== cliente.id)) {
        return json(res, 404, { error: 'No existe ese cierre' })
      }

      if (formato === 'pdf') {
        // La dirección fiscal no se guarda en el cierre, se lee de la ficha: en
        // un papel que se archiva, el cliente va entero. Los importes, solo en
        // el papel de casa.
        const ficha = await getCliente(cierre.clienteId)
        const pdf = pdfCierre(cierre, ficha, { conImportes: Boolean(admin) })
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader('Content-Disposition', `attachment; filename="${cierre.ref}.pdf"`)
        res.setHeader('Content-Length', pdf.length)
        res.setHeader('Cache-Control', 'private, no-store')
        return res.end(pdf)
      }

      if (formato === 'csv') {
        if (!admin) return json(res, 403, { error: 'El bloque para el ERP es del panel' })
        // El BOM es lo que hace que Excel en español abra el archivo con los
        // acentos bien sin preguntar nada.
        const csv = `﻿${csvCierre(cierre)}`
        res.statusCode = 200
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${cierre.ref}.csv"`)
        res.setHeader('Cache-Control', 'private, no-store')
        return res.end(csv)
      }

      return json(res, 400, { error: 'Formato no reconocido' })
    }

    if (ref) {
      const cierre = await getCierre(ref)
      if (!cierre) return json(res, 404, { error: 'No existe ese cierre' })
      if (cliente && cierre.clienteId !== cliente.id) {
        // Mismo mensaje que si no existiera: desde fuera no se puede tantear
        // qué referencias hay.
        return json(res, 404, { error: 'No existe ese cierre' })
      }
      return json(res, 200, { cierre: vista(cierre, { paraCliente: Boolean(cliente) }) })
    }

    const estado = url.searchParams.get('estado')
    const conModalidad = (c) => ({ ...c, modalidad: c.modalidad || 'cierre' })

    // La tienda ve todo lo suyo, sin totales.
    if (cliente) {
      const mios = await listarDeCliente(cliente.id)
      const filtrada = estado ? mios.filter(c => c.estado === estado) : mios
      return json(res, 200, {
        cierres: filtrada.map(({ total: _t, formulasRespaldo: _r, ...c }) => conModalidad(c)),
        pendientes: mios.filter(c => c.estado === 'pendiente').length,
      })
    }

    // TQM ve siempre todas las pendientes, sean del mes que sean, y el
    // histórico del mes que elija (por defecto, el actual en Canarias).
    const mesPedido = url.searchParams.get('mes')
    if (mesPedido != null && !MES_RE.test(mesPedido)) return json(res, 400, { error: 'Mes no válido' })
    const mes = mesPedido || mesDe()
    const [pendientes, delMes, meses] = await Promise.all([listarPendientes(), listarMes(mes), listarMeses()])
    const vistos = new Set()
    const juntos = [...pendientes, ...delMes]
      .filter(c => !vistos.has(c.ref) && vistos.add(c.ref))
      .sort((a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime())
    const filtrada = estado ? juntos.filter(c => c.estado === estado) : juntos

    return json(res, 200, {
      cierres: filtrada.map(conModalidad),
      pendientes: pendientes.length,
      mes,
      meses: meses.includes(mes) ? meses : [mes, ...meses].sort().reverse(),
    })
  }

  if (!isSameOrigin(req)) return json(res, 403, { error: 'Origen no permitido' })
  if (!hasStorage()) return json(res, 503, { error: 'El servicio no está disponible ahora mismo' })

  let body
  try {
    body = await readJson(req)
  } catch {
    return json(res, 400, { error: 'Petición no válida' })
  }

  // ─── Pedir un cierre (solo clientes) ───────────────────────────────────────
  if (req.method === 'POST') {
    if (!cliente) return json(res, 403, { error: 'Los cierres los piden los clientes desde el portal' })
    if (cliente.estado !== 'aprobado') {
      return json(res, 403, { error: 'Tu cuenta todavía no está aprobada' })
    }

    // El horario lo decide el servidor, no el botón del portal: una ventana
    // abierta a las 16:58 y enviada a las 17:00:30 llega fuera de hora.
    const horario = await horarioActual()
    if (!horario.abierto) {
      const codigo = horario.motivo === 'desactivados' ? 'cierres-desactivados' : 'fuera-de-horario'
      return json(res, 409, { error: textoCerrado(horario), codigo, horario })
    }

    const modalidad = leerModalidad(body.modalidad)
    if (!modalidad) {
      return json(res, 422, { error: 'Elige si quieres cerrar el metal o pedir un adelanto' })
    }

    const pendientes = (await listarDeCliente(cliente.id)).filter(c => c.estado === 'pendiente').length
    if (pendientes >= MAX_PENDIENTES) {
      return json(res, 429, { error: 'Tienes demasiadas solicitudes pendientes de confirmar. Llámanos y las resolvemos.' })
    }

    const validadas = validarLineas(body.lineas)
    if (!validadas.ok) return json(res, 422, { error: 'El lote no es válido', details: validadas.errores })

    const valoracion = await valorar(validadas.value, { soloCierre: true })
    if (!valoracion.ok) return json(res, 422, { error: valoracion.error })

    // Un compromiso de precio no se firma con una cotización dudosa.
    if (valoracion.stale) {
      return json(res, 503, {
        error: 'Ahora mismo no tenemos cotización fiable del mercado. Inténtalo en unos minutos o llámanos.',
      })
    }

    // Sin cotización fiable no se firma nada (arriba); con las fórmulas de
    // respaldo sí se deja pedir, pero el cierre queda marcado para que TQM lo
    // revise al confirmar.
    const cierre = await crearCierre({ cliente, valoracion, modalidad, ip: clientIp(req) })

    // El resumen a la tienda y el aviso a TQM. La solicitud ya está hecha: si
    // el correo no sale, se dice, pero no se deshace nada. Se guarda con el
    // turno del cierre, por si TQM ya lo está mirando.
    // Los enlaces de los correos, con la dirección fija (SEC-11).
    const base = origenPublico()
    const correos = await avisarSolicitud(cierre, cliente, {
      portal: `${base}/portal`,
      panel: `${base}/admin#/cierres`,
      telefono: PHONES[0].label,
    })
    let guardado = { ...cierre, correos }
    try {
      guardado = await conCierre(cierre.ref, async (actual) => guardarCierre({ ...(actual || cierre), correos }))
    } catch (err) {
      // Que no se apunte el resultado del correo no deshace la solicitud.
      console.warn('[cierres] no se ha podido apuntar el correo →', err.message)
    }
    return json(res, 201, { cierre: vista(guardado, { paraCliente: true }) })
  }

  // ─── Decisiones de TQM ─────────────────────────────────────────────────────
  //
  // La tienda ya no puede anular: el DELETE de antes no existe.
  if (req.method !== 'PUT') return methodNotAllowed(res, ['GET', 'POST', 'PUT'])
  if (!admin) return json(res, 403, { error: 'Solo el personal de TQM confirma cierres' })

  const accion = String(body.accion || '')

  // ─── Festivos (solo TQM) ───────────────────────────────────────────────────
  //
  // La lista entera cada vez: son unas pocas fechas al año y así no hay forma
  // de que dos pestañas del panel se pisen a medias.
  if (accion === 'festivos') {
    const festivos = validarFestivos(body.festivos)
    if (!festivos.ok) return json(res, 422, { error: 'La lista de festivos no es válida', details: festivos.errores })
    await guardarFestivos(festivos.value)
    return json(res, 200, { festivos: festivos.value, horario: await horarioActual() })
  }

  // ─── Activar o desactivar los cierres (solo el gerente) ───────────────────
  //
  // Apagado, ninguna tienda puede pedir un cierre nuevo. Los pendientes siguen
  // en la bandeja: se pueden confirmar o rechazar igual.
  if (accion === 'interruptor') {
    if (admin.rol !== 'gerente') return json(res, 403, { error: 'Activar o desactivar los cierres es cosa del gerente' })
    if (typeof body.activos !== 'boolean') return json(res, 422, { error: 'Falta decir si los cierres quedan activados' })
    const interruptor = await guardarInterruptor({ activos: body.activos, por: admin.username })
    return json(res, 200, { interruptor, horario: await horarioActual() })
  }

  if (!ACCIONES.has(accion)) return json(res, 400, { error: 'Acción no reconocida' })

  const ref = String(body.ref || '')
  const nota = String(body.nota || '').trim().slice(0, 400)

  // Lo que no depende del cierre se comprueba antes de pedir el turno.
  let validadas = null
  if (accion === 'ajustar') {
    validadas = validarAjuste(body.lineas)
    if (!validadas.ok) return json(res, 422, { error: 'El lote no es válido', details: validadas.errores })
  }
  if ((accion === 'rechazar' || accion === 'anular') && !nota) {
    return json(res, 422, { error: 'Hace falta un motivo: el cliente lo va a leer' })
  }

  // Cada decisión se toma con el turno del cierre puesto y sobre lo último que
  // hay guardado: si dos personas actúan a la vez, la segunda ve lo que hizo
  // la primera y no lo pisa.
  let respuesta
  try {
    respuesta = await conCierre(ref, async (cierre) => {
      if (!cierre) return [404, { error: 'No existe ese cierre' }]

      // Anular es solo para lo ya confirmado; todo lo demás, para lo pendiente.
      const estadoNecesario = accion === 'anular' ? 'confirmado' : 'pendiente'
      if (cierre.estado !== estadoNecesario) {
        const error = accion === 'anular'
          ? `Solo se anula un cierre confirmado, y este está ${cierre.estado}`
          : `Ese cierre ya está ${cierre.estado}`
        return [409, { error, cierre: vista(cierre, { paraCliente: false }) }]
      }

      // ─── Ajustar el lote ─────────────────────────────────────────────────────
      //
      // Lo que dice el cliente por teléfono y lo que dice la báscula no siempre
      // es lo mismo, y a veces se pacta otro precio. Quien revisa el cierre
      // corrige los gramos y el precio de cada línea antes de confirmar; el
      // ajuste queda firmado y el cliente ve el número final.
      if (accion === 'ajustar') {
        const ajustado = await ajustarCierre(cierre, validadas.value, {
          por: admin.username,
          motivo: String(body.motivo || '').trim().slice(0, 200),
        })
        if (!ajustado.ok) return [422, { error: ajustado.error }]
        return [200, { cierre: vista(ajustado.cierre, { paraCliente: false }) }]
      }

      const ahora = new Date().toISOString()

      if (accion === 'rechazar') {
        const siguiente = await guardarCierre({
          ...cierre, estado: 'rechazado', nota, decididoEn: ahora, decididoPor: admin.username,
        })
        return [200, { cierre: vista(siguiente, { paraCliente: false }) }]
      }

      // ─── Anular un cierre confirmado ─────────────────────────────────────────
      //
      // Para cuando hubo un error. Se conserva quién lo confirmó y cuándo, y se
      // apunta aparte quién lo anula y por qué; el motivo lo lee la tienda.
      if (accion === 'anular') {
        const siguiente = await guardarCierre({
          ...cierre, estado: 'anulado', motivoAnulacion: nota, anuladoEn: ahora, anuladoPor: admin.username,
        })
        return [200, { cierre: vista(siguiente, { paraCliente: false }) }]
      }

      // ─── Confirmar ───────────────────────────────────────────────────────────
      // La reserva no caduca: se confirma al precio de la solicitud (o al del
      // ajuste). Solo se comprueba que el total sea el que se está viendo.
      if (accion === 'confirmar') {
        if (body.totalVisto != null && Math.abs(Number(body.totalVisto) - cierre.total) > 0.005) {
          return [409, {
            error: 'El total ha cambiado desde que abriste la solicitud. Revísalo y confirma otra vez.',
            cierre: vista(cierre, { paraCliente: false }),
          }]
        }
        const siguiente = await guardarCierre({
          ...cierre, estado: 'confirmado', nota: nota || null, decididoEn: ahora, decididoPor: admin.username,
        })
        return [200, { cierre: vista(siguiente, { paraCliente: false }) }]
      }

      return [400, { error: 'Acción no reconocida' }]
    })
  } catch (err) {
    if (err?.code === 'OCUPADO') return json(res, 409, { error: err.message, codigo: 'ocupado' })
    throw err
  }

  return json(res, respuesta[0], respuesta[1])
}
