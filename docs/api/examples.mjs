// Datos exclusivamente sintéticos. No leer .env ni expedientes para documentar.
export const snapshot = {
  divisor: 31.1, refreshSeconds: 60,
  gold: [{ key: 'au18', label: 'Oro 18k', fineness: 750, f1: 1, f2: 1, f3: 0, enWeb: true, enCierre: true }],
  silver: [{ key: 'ag925', label: 'Plata 925', fineness: 925, f1: 1, f2: 1, f3: 0, enWeb: true, enCierre: true }],
}
export const empresa = { razonSocial: 'Joyería Ejemplo SL', cif: 'B12345678', nombreComercial: 'Joyería Ejemplo', direccion: 'Calle de Ejemplo 10', poblacion: 'Santa Cruz de Tenerife', provincia: 'Santa Cruz de Tenerife', cp: '38001', iae: '491.1', direccionTienda: '', registro: '' }
export const cliente = {
  id: 'cli_ejemplo01', estado: 'pendiente', enviadoEn: null, nota: null, empresa,
  contacto: { persona: 'Persona de ejemplo', telefono: '+34922000000', telefonoTienda: '', email: 'tienda@example.test', emailCierres: '' },
  titular: { nombre: 'Persona de ejemplo', dni: '00000000T', cargo: 'administrador-unico' },
  titularReal: { ninguno: false, personas: [{ nombre: 'Persona de ejemplo', dni: '00000000T', porcentaje: 60 }] },
  prp: { es: false, cargo: '' },
  cobro: { iban: 'ES9121000418450200051332' },
  documentos: [], limites: { porCierre: 5000 }, creadoEn: '2026-09-17T09:00:00.000Z',
}
export const alta = {
  accion: 'alta', empresa, contacto: cliente.contacto, titular: cliente.titular,
  titularReal: { personas: [{ nombre: 'Persona de ejemplo', dni: '00000000T', porcentaje: 60 }] }, prp: { es: false },
  cobro: cliente.cobro, password: 'Ejemplo-sintetico-2026', condiciones: true, privacidad: true,
}
// URL ficticia: en uso real URL y pathname deben ser exactamente los devueltos
// por el mismo objeto del almacén configurado y la carpeta del cliente conectado.
export const confirmarDocumento = {
  accion: 'confirmar', pathname: `clientes/${cliente.id}/archivo-ejemplo.pdf`,
  url: `https://example.private.blob.vercel-storage.com/clientes/${cliente.id}/archivo-ejemplo.pdf`,
  nombre: 'identificacion.pdf', etiqueta: 'Identificación',
}
export const precios = {
  fixing: { gold: 3110, silver: 31.1 }, change: { gold: 0.5, silver: -0.2 }, fetchedAt: 1789635600000,
  stale: false, refreshSeconds: 60, formulasVersion: 2, formulasRespaldo: false,
  gold: [{ key: 'au18', label: 'Oro 18k', fineness: 750, pricePerGram: 75 }],
  silver: [{ key: 'ag925', label: 'Plata 925', fineness: 925, pricePerGram: 0.925 }],
}
// Un martes cualquiera a media mañana, hora de Canarias (UTC+1 en verano).
export const horario = {
  abierto: true, activos: true, motivo: null, zona: 'Atlantic/Canary', apertura: '7:00', cierre: '17:00', hoy: '2026-09-15',
  cierraEn: '2026-09-15T16:00:00.000Z', abreEn: '2026-09-16T06:00:00.000Z',
}
export const horarioCerrado = {
  abierto: false, activos: true, motivo: 'despues-de-hora', zona: 'Atlantic/Canary', apertura: '7:00', cierre: '17:00', hoy: '2026-09-18',
  cierraEn: null, abreEn: '2026-09-21T06:00:00.000Z',
}
export const horarioDesactivado = {
  abierto: false, activos: false, motivo: 'desactivados', zona: 'Atlantic/Canary', apertura: '7:00', cierre: '17:00', hoy: '2026-09-15',
  cierraEn: null, abreEn: null,
}
export const interruptor = { activos: true, cambiadoEn: '2026-09-15T07:30:00.000Z', cambiadoPor: 'operador' }
// El portal ve también el 21k, que la web no anuncia.
export const tarifa = {
  ...precios,
  gold: [...precios.gold, { key: 'au21', label: 'Oro 21k', fineness: 875, pricePerGram: 87.5 }],
  horario,
}
// Martes 3 de noviembre de 2026: 10 registros entre las 7:00 y las 17:00.
export const mediaDia = {
  fecha: '2026-11-03', zona: 'Atlantic/Canary', apertura: '7:00', cierre: '17:00',
  ventana: { desde: '2026-11-03T07:00:00.000Z', hasta: '2026-11-03T17:00:00.000Z' },
  laborable: true, festivo: null, enCurso: false, fuente: 'muestras',
  media: {
    n: 10, desde: '2026-11-03T07:00:00.000Z', hasta: '2026-11-03T16:00:00.000Z',
    fixing: { gold: { media: 3010.5, min: 3002, max: 3018, n: 10 }, silver: { media: 30.1, min: 30, max: 30.2, n: 10 } },
    gold: { au18: { media: 72.5997, min: 72.3955, max: 72.7814, n: 10 } },
    silver: { ag925: { media: 0.8953, min: 0.8923, max: 0.8982, n: 10 } },
  },
}
// Formulario de contacto: datos inventados; el buzón es uno de los publicados.
export const contacto = {
  accion: 'contacto', nombre: 'Persona de Ejemplo', empresa: 'Joyería Ejemplo', telefono: '922 000 000',
  email: 'persona@example.test', mensaje: 'Tengo unos 200 g de oro de 18k para fundir.',
  destino: 'contabilidad@tequierometales.com', privacidad: true, web: '',
}
export const mensaje = {
  id: 'msg_ejemplo0001', creadoEn: '2026-11-24T10:15:00.000Z', nombre: contacto.nombre, empresa: contacto.empresa,
  telefono: contacto.telefono, email: contacto.email, mensaje: contacto.mensaje, destino: contacto.destino,
  privacidad: { version: '2026-10', aceptadoEn: '2026-11-24T10:15:00.000Z' },
  correo: { enviado: true, at: '2026-11-24T10:15:01.000Z' }, atendido: false, atendidoEn: null, atendidoPor: null,
}
export const mensajes = {
  mensajes: [{
    id: mensaje.id, creadoEn: mensaje.creadoEn, nombre: mensaje.nombre, empresa: mensaje.empresa, telefono: mensaje.telefono,
    email: mensaje.email, destino: mensaje.destino, extracto: mensaje.mensaje, correo: { enviado: true }, atendido: false,
  }],
  pendientes: 1, conservarDias: 183,
}
export const festivos = [{ fecha: '2026-05-30', nombre: 'Día de Canarias' }, { fecha: '2026-12-25', nombre: 'Navidad' }]
export const formulas = { ...snapshot, version: 2, updatedAt: '2026-09-17T09:00:00.000Z', updatedBy: 'operador', fixingAtPublish: { ...precios.fixing, at: precios.fetchedAt }, source: 'store' }
const cierreComun = {
  ref: 'CIE26-1w', clienteId: cliente.id,
  cliente: { razonSocial: empresa.razonSocial, cif: empresa.cif, telefono: cliente.contacto.telefono, telefonoTienda: null, persona: cliente.contacto.persona },
  modalidad: 'cierre', gramos: 10, fixing: precios.fixing, estado: 'pendiente',
  creadoEn: '2026-09-17T09:00:00.000Z', decididoEn: null, decididoPor: null, nota: null,
}
// Lo que recibe la tienda: gramos y EUR/g, sin importes.
export const cierre = {
  ...cierreComun,
  lineas: [{ metal: 'gold', key: 'au18', gramos: 10, label: 'Oro 18k', fineness: 750, precioGramo: 75 }],
  correo: { enviado: true },
}
// Lo que ve el personal: con importes y el resultado de los correos.
export const cierreAdmin = {
  ...cierreComun,
  lineas: [{ ...cierre.lineas[0], importe: 750 }], total: 750, formulasVersion: 2,
  correos: {
    cliente: { enviado: true, para: 'tienda@example.test', at: '2026-09-17T09:00:02.000Z' },
    tqm: { enviado: true, at: '2026-09-17T09:00:02.000Z' },
  },
}
