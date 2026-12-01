// Contratos documentales: no importan servicios ni leen variables de entorno.
import { EMAILS } from '../../src/contactInfo.js'

export const ref = name => ({ $ref: `#/components/schemas/${name}` })
export const text = (description, extra = {}) => ({ type: 'string', description, ...extra })
export const number = (description, extra = {}) => ({ type: 'number', description, ...extra })
export const integer = (description, extra = {}) => ({ type: 'integer', description, ...extra })
export const list = (items, extra = {}) => ({ type: 'array', items, ...extra })
export const object = (properties, required = [], extra = {}) => ({
  type: 'object', properties, ...(required.length ? { required } : {}), ...extra,
})
const timestamp = (description, nullable = false) => text(description, { format: 'date-time', nullable })
const nullableText = description => text(description, { nullable: true })
const action = (name, properties = {}, required = [], extra = {}) => object({
  accion: text('Acción del recurso.', { enum: [name] }), ...properties,
}, ['accion', ...required], extra)
const id = text('Identificador opaco del cliente.', { example: 'cli_ejemplo01' })
const docId = text('Identificador opaco del documento.', { example: 'doc_ejemplo1' })
const rutaDocumento = text('Ruta canónica clientes/{id del cliente autenticado}/{archivo}; un nombre ASCII con letras, números, punto, guion y guion bajo. Sin subcarpetas, porcentajes, controles ni segmentos de uno o dos puntos.', { pattern: '^clientes/cli_[A-Za-z0-9_-]+/(?!\\.{1,2}$)[A-Za-z0-9._-]+$(?![\\s\\S])' })
const urlDocumento = text('URL HTTPS privada y canónica del mismo objeto y almacén que pathname, contrastada con los metadatos del servidor. Sin credenciales, puerto explícito, query ni fragmento.', { format: 'uri', pattern: '^https://[a-z0-9-]+\\.private\\.blob\\.vercel-storage\\.com/clientes/cli_[A-Za-z0-9_-]+/(?!\\.{1,2}$)[A-Za-z0-9._-]+$(?![\\s\\S])' })
const cierreRef = text('CIE, el año en dos cifras (Canarias), un número que corre todo el año y una w final que indica que viene de la web: CIE26-1w, CIE26-2w… El contador no caduca y nunca se sobrescribe un cierre: si la referencia está ocupada, se toma la siguiente. Los cierres de las pruebas de antes (TQM-DDMM-NNNN) se quedan fuera: no se listan y su referencia devuelve 404.', { example: 'CIE26-1w' })
const email = text('Correo normalizado en minúsculas.', { format: 'email', maxLength: 120, example: 'tienda@example.test' })
const password = text('Contraseña; nunca devuelta salvo la acción local demo.', { format: 'password', minLength: 8, maxLength: 200, writeOnly: true })
const codigo = text('Código de recuperación: 16 caracteres alfanuméricos, normalmente en cuatro grupos. Ejemplo ficticio.', { example: '2345-6789-ABCD-EFGH' })
const mime = text('Tipo admitido.', { enum: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] })
const leyKey = text('Identificador único dentro de cada metal.', { pattern: '^[a-z][a-z0-9_]{1,23}$', example: 'au18' })
const numInput = (description, min, max) => ({
  description: `${description} Se recomienda JSON numérico; el validador también convierte cadenas con coma decimal.`,
  oneOf: [{ type: 'number', minimum: min, maximum: max }, { type: 'string', example: String(min) }],
})

const empresa = object({
  razonSocial: text('Razón social; se limpia y trunca a 120 caracteres.', { minLength: 2, maxLength: 120 }),
  cif: text('Comprobación de formato, sin validación de dígito de control.', { pattern: '^[A-Z0-9][0-9]{7}[A-Z0-9]$', example: 'B12345678' }),
  nombreComercial: text('Opcional; se trunca a 80 caracteres.', { maxLength: 80 }),
  direccion: text('Dirección fiscal.', { minLength: 4, maxLength: 160 }),
  poblacion: text('Población.', { minLength: 2, maxLength: 80 }),
  provincia: text('Provincia.', { minLength: 2, maxLength: 60 }),
  cp: text('Código postal de cinco cifras.', { pattern: '^\\d{5}$', example: '38001' }),
  iae: text('Epígrafe opcional.', { maxLength: 20 }),
  direccionTienda: text('Dirección de la tienda si no es la fiscal; opcional. Cadena vacía si no se indica.', { maxLength: 160 }),
  registro: text('Número de registro de la actividad de compraventa de metales; opcional. Cadena vacía si no se indica.', { maxLength: 40 }),
}, ['razonSocial', 'cif', 'direccion', 'poblacion', 'provincia', 'cp'])
const contacto = object({
  persona: text('Persona de contacto.', { minLength: 2, maxLength: 80 }),
  telefono: text('Formato de teléfono; no se comprueba su existencia.', { maxLength: 20, example: '+34922000000' }),
  telefonoTienda: text('Teléfono adicional opcional.', { maxLength: 20 }), email,
  emailCierres: text('Correo opcional para los resúmenes de cierre. Cadena vacía si no se indica o coincide con email; en ese caso los resúmenes van a email.', { maxLength: 120 }),
}, ['persona', 'telefono', 'email'])
const cargos = ['administrador-unico', 'administrador-solidario', 'administrador-mancomunado', 'consejero-delegado', 'apoderado']
const titularProps = {
  nombre: text('Nombre del administrador/titular.', { minLength: 2, maxLength: 80 }),
  dni: text('7–12 caracteres alfanuméricos, sin validación del dígito de control.', { pattern: '^[A-Z0-9]{7,12}$', example: '00000000T' }),
  cargo: text('Cargo de quien firma por la empresa. Obligatorio en altas nuevas; los expedientes anteriores no lo traen.', { enum: cargos }),
}
const titular = object(titularProps, ['nombre', 'dni'])
const dniTitularReal = text('DNI/NIE: 7–12 caracteres alfanuméricos, sin validación del dígito de control.', { pattern: '^[A-Z0-9]{7,12}$' })
const titularReal = object({
  ninguno: { type: 'boolean', description: 'True si la empresa declara que ninguna persona supera el 25 %.' },
  personas: list(object({
    nombre: text('Nombre y apellidos.', { minLength: 2, maxLength: 80 }), dni: dniTitularReal,
    porcentaje: number('Participación, de más del 25 % a 100 %, con dos decimales.', { minimum: 25, exclusiveMinimum: true, maximum: 100 }),
  }, ['nombre', 'dni', 'porcentaje']), { maxItems: 4 }),
}, ['ninguno', 'personas'], { description: 'Titular real (prevención del blanqueo): las personas con más del 25 % de la empresa. Vacío si ninguno=true. La lista definitiva de datos la valida la asesoría.' })
const prp = object({
  es: { type: 'boolean', description: 'Declaración de persona con responsabilidad pública (o familiar directo) entre administradores y titulares reales.' },
  cargo: text('Qué cargo y quién lo tiene; cadena vacía si es=false.', { maxLength: 120 }),
}, ['es', 'cargo'])
const cobro = object({
  iban: text('IBAN normalizado; se valida formato, no módulo 97.', { pattern: '^[A-Z]{2}\\d{2}[A-Z0-9]{10,30}$', example: 'ES9121000418450200051332' }),
}, ['iban'])
const limites = object({
  porCierre: integer('Umbral informativo actual. No es un rechazo automático del endpoint de cierres.', { minimum: 0, maximum: 1000000, default: 5000 }),
}, [], { description: 'La reserva de precio ya no se limita en minutos: no caduca. Un reservaMinutos recibido se ignora y las fichas antiguas no lo devuelven.' })
const documento = object({
  id: docId, etiqueta: text('Etiqueta visible.', { maxLength: 40 }), nombre: text('Nombre del archivo.', { maxLength: 120 }),
  tipo: mime, tamano: integer('Tamaño en bytes.', { minimum: 1, maximum: 8388608 }), subidoEn: timestamp('Fecha de subida.'),
}, ['id', 'etiqueta', 'nombre', 'tipo', 'tamano', 'subidoEn'])
const cliente = object({
  id, estado: ref('EstadoCliente'), enviadoEn: timestamp('Último envío a revisión; null si no se ha enviado.', true),
  nota: nullableText('Mensaje de revisión visible para el cliente.'), empresa: ref('Empresa'), contacto: ref('Contacto'),
  titular: ref('Titular'),
  titularReal: { ...titularReal, nullable: true, description: `${titularReal.description} null en expedientes anteriores a este dato.` },
  prp: { ...prp, nullable: true, description: 'Declaración de cargo público. null en expedientes anteriores a este dato.' },
  cobro: ref('Cobro'), documentos: list(ref('DocumentoCliente')),
  limites: ref('LimitesCliente'), creadoEn: timestamp('Fecha de alta.'),
}, ['id', 'estado', 'enviadoEn', 'empresa', 'contacto', 'titular', 'cobro', 'documentos', 'limites', 'creadoEn'])
const formulaFields = {
  divisor: number('Divisor de conversión usado por el negocio.', { minimum: 1, maximum: 1000, example: 31.1 }),
  refreshSeconds: integer('Frecuencia de consulta al mercado.', { minimum: 30, maximum: 86400, default: 60 }),
  gold: list(ref('LeyFormula'), { minItems: 1, maxItems: 24 }), silver: list(ref('LeyFormula'), { minItems: 1, maxItems: 24 }),
}
const lineaInput = object({
  metal: text('Metal.', { enum: ['gold', 'silver'] }), key: leyKey,
  gramos: numInput('Gramos: mayor que cero y hasta 100.000 por línea; se redondean a tres decimales.', 0, 100000),
}, ['metal', 'key', 'gramos'])
// La línea que ve la tienda: gramos y precio por gramo. El importe es del
// personal; la API no lo envía al rol cliente.
const lineaCliente = object({
  ...lineaInput.properties, gramos: number('Peso normalizado a tres decimales.'), label: text('Nombre de la ley.'),
  fineness: number('Pureza en milésimas.'), precioGramo: number('EUR/g fijado: dos decimales en oro, tres en plata.'),
  precioTarifa: number('Tarifa usada como referencia en un ajuste.'), precioManual: { type: 'boolean' },
}, ['metal', 'key', 'gramos', 'label', 'fineness', 'precioGramo'])
const lineaValorada = object({
  ...lineaCliente.properties, importe: number('Importe de línea en EUR, redondeado a céntimos. Solo personal.'),
}, [...lineaCliente.required, 'importe'])
const modalidad = text('cierre = cerrar metal; adelanto = fija el precio igual y pide además cobrar por adelantado (las condiciones se hablan por teléfono). Las solicitudes anteriores a este campo se devuelven como cierre.', { enum: ['cierre', 'adelanto'] })
const resultadoCorreo = object({
  enviado: { type: 'boolean' }, motivo: text('Motivo del fallo: sin-proveedor, sin-destinatario o el error del proveedor.'),
  para: nullableText('Destinatario del resumen a la tienda.'), at: timestamp('Momento del intento.'),
}, ['enviado'])
const cierreBase = {
  ref: cierreRef, clienteId: id,
  cliente: object({ razonSocial: text('Razón social al solicitar.'), cif: text('CIF.'), telefono: text('Teléfono.'), telefonoTienda: nullableText('Teléfono de la tienda, si se dio.'), persona: text('Persona de contacto.') }, ['razonSocial', 'cif', 'telefono', 'persona']),
  modalidad, gramos: number('Peso total en gramos.'), fixing: ref('Fixing'),
  estado: text('Estado persistido.', { enum: ['pendiente', 'confirmado', 'rechazado', 'anulado'] }),
  creadoEn: timestamp('Fecha de solicitud. La reserva de precio no caduca: vale hasta que TQM decide.'),
  decididoEn: timestamp('Confirmación o rechazo.', true),
  decididoPor: nullableText('Usuario del personal que confirmó o rechazó; cliente en las anuladas antiguas, cuando la tienda podía anular. Este campo también llega al portal.'),
  nota: nullableText('Nota de la confirmación o motivo del rechazo.'),
  anuladoEn: timestamp('Cuándo anuló TQM el cierre confirmado.'),
  motivoAnulacion: text('Motivo de la anulación; lo lee la tienda.'),
  ajustadoEn: timestamp('Último ajuste, cuando exista.'),
}
const cierreRequeridos = ['ref', 'clienteId', 'cliente', 'modalidad', 'lineas', 'gramos', 'fixing', 'estado', 'creadoEn']
const cierre = object({
  ...cierreBase, lineas: list(ref('LineaCliente')),
  pedido: object({ lineas: list(ref('LineaCliente')), gramos: number('Peso original.') }, ['lineas', 'gramos']),
  correo: object({ enviado: { type: 'boolean', description: 'Si le salió a la tienda el resumen con el PDF.' } }, ['enviado']),
}, cierreRequeridos, { description: 'Vista de la tienda: sin total ni importes. La tienda ve gramos y EUR/g; el importe sale tras pesaje y ensayo y lo confirma TQM.' })
const cierreAdmin = object({
  ...cierreBase, lineas: list(ref('LineaValorada')), total: number('Total en EUR. Solo personal.'),
  pedido: object({ lineas: list(ref('LineaValorada')), total: number('Total original.'), gramos: number('Peso original.') }, ['lineas', 'total', 'gramos']),
  correos: object({ cliente: resultadoCorreo, tqm: resultadoCorreo }, ['cliente', 'tqm'], { description: 'Resultado de los correos al crear la solicitud. Solo en solicitudes creadas tras este campo.' }),
  formulasVersion: { type: 'integer', nullable: true }, ajustadoPor: text('Último autor del ajuste.'),
  anuladoPor: text('Usuario del personal que anuló el cierre confirmado.'),
  formulasRespaldo: { type: 'boolean', enum: [true], description: 'Solo si se valoró o ajustó con las fórmulas de respaldo, porque no se pudieron leer las publicadas. Hay que revisar el precio antes de confirmar.' },
  ajustes: list(object({ at: timestamp('Fecha.'), por: text('Actor.'), motivo: nullableText('Motivo.') }, ['at', 'por', 'motivo'])),
}, [...cierreRequeridos, 'total'])
const horario = object({
  abierto: { type: 'boolean', description: 'Si ahora se pueden pedir cierres.' },
  activos: { type: 'boolean', description: 'El interruptor de los cierres. false: el gerente los tiene desactivados (nacen así); entonces abierto=false, motivo=desactivados y cierraEn y abreEn son null, sea la hora que sea.' },
  motivo: text('Por qué está cerrado; null si está abierto. desactivados: el interruptor está apagado.', { enum: ['antes-de-hora', 'despues-de-hora', 'fin-de-semana', 'festivo', 'forzado', 'desactivados', null], nullable: true }),
  zona: text('Zona horaria del horario.', { enum: ['Atlantic/Canary'] }),
  apertura: text('Hora de apertura local.', { example: '7:00' }), cierre: text('Hora de cierre local; el intervalo es [apertura, cierre).', { example: '17:00' }),
  hoy: text('Día de hoy en Canarias.', { format: 'date' }),
  cierraEn: timestamp('Instante del cierre de hoy si está abierto.', true), abreEn: timestamp('Próxima apertura (un día laborable no festivo).', true),
  forzado: text('Solo en desarrollo local con CIERRES_HORARIO_FORZADO; en Vercel nunca aparece.', { enum: ['abierto', 'cerrado'] }),
}, ['abierto', 'activos', 'motivo', 'zona', 'apertura', 'cierre', 'hoy', 'cierraEn', 'abreEn'], { description: 'Lunes a viernes de 7:00 a 17:00, hora de Canarias, salvo festivos de la lista de TQM, y solo con el interruptor activado. Lo calcula el servidor; el portal solo lo enseña.' })
const interruptor = object({
  activos: { type: 'boolean', description: 'Si las tiendas pueden pedir cierres. Sin tocar nunca, o si no se puede leer, false.' },
  cambiadoEn: timestamp('Último cambio.', true), cambiadoPor: nullableText('Usuario del panel que lo cambió.'),
}, ['activos', 'cambiadoEn', 'cambiadoPor'])
const festivo = object({ fecha: text('Día AAAA-MM-DD real, entre 2020 y 2100.', { format: 'date' }), nombre: text('Nombre opcional; se trunca a 60 caracteres.', { maxLength: 60 }) }, ['fecha'])

export const schemas = {
  Error: object({
    error: text('Mensaje visible del error.'), details: list(text('Error de validación.')),
    retryAfter: integer('Segundos de espera cuando el limitador los incluye; viaja en JSON, no se garantiza cabecera Retry-After.'),
    currentVersion: { type: 'integer', nullable: true }, updatedAt: timestamp('Última modificación.', true), updatedBy: nullableText('Autor.'),
    cierre: ref('CierreAdmin'),
    codigo: text('Código estable del error cuando existe. ocupado: otra persona está decidiendo ese cierre en este momento. cierres-desactivados: el gerente tiene los cierres desactivados.', { enum: ['fuera-de-horario', 'cierres-desactivados', 'ocupado'] }), horario: ref('Horario'),
  }, ['error']),
  Ok: object({ ok: { type: 'boolean', enum: [true] } }, ['ok']),
  SalirAdmin: object({ todas: { type: 'boolean', description: 'true: cerrar también las demás sesiones abiertas de esta cuenta.' } }),
  SalidaAdmin: object({ ok: { type: 'boolean', enum: [true] }, todas: { type: 'boolean', enum: [true], description: 'Solo si se cerraron todas las sesiones de la cuenta.' } }, ['ok']),
  UsuarioAdmin: object({
    username: text('Identificador administrativo.'), name: text('Nombre visible.'),
    rol: { type: 'string', enum: ['gerente', 'administracion'], description: 'gerente: todo el panel. administracion: solo cierres y clientes; 403 en fórmulas, historial, escenarios y series. Sin rol configurado, gerente.' },
  }, ['username', 'name', 'rol']),
  SesionAdmin: object({ user: ref('UsuarioAdmin') }, ['user']),
  LoginAdmin: object({ username: text('Se normaliza y trunca a 64 caracteres.', { maxLength: 64 }), password: text('Se trunca a 256 caracteres.', { format: 'password', maxLength: 256, writeOnly: true }) }, ['username', 'password']),
  Fixing: object({ gold: number('EUR por onza de oro.', { example: 3000 }), silver: number('EUR por onza de plata.', { example: 30 }) }, ['gold', 'silver']),
  FixingPublicacion: object({ gold: number('EUR/oz de oro.'), silver: number('EUR/oz de plata.'), at: { type: 'integer', format: 'int64', nullable: true } }, ['gold', 'silver'], { nullable: true }),
  LeyPublica: object({ key: leyKey, label: text('Nombre de la ley.'), fineness: number('Pureza en milésimas.'), pricePerGram: number('Precio calculado en EUR/g, sin redondeo contractual de cierres.') }, ['key', 'label', 'fineness', 'pricePerGram']),
  LeyTarifa: object({
    key: leyKey, label: text('Nombre de la ley.'), fineness: number('Pureza en milésimas.'), pricePerGram: number('Precio calculado en EUR/g; el de un cierre se redondea a 2 decimales en oro y 3 en plata al fijarlo.'),
    enWeb: { type: 'boolean', description: 'Solo en la vista del panel: si la ley sale en la web pública.' },
    enCierre: { type: 'boolean', description: 'Solo en la vista del panel: si la ley se puede cerrar desde el portal.' },
  }, ['key', 'label', 'fineness', 'pricePerGram']),
  Tarifa: object({
    fixing: ref('Fixing'), change: object({ gold: number('Variación porcentual.'), silver: number('Variación porcentual.') }, ['gold', 'silver']),
    fetchedAt: { type: 'integer', format: 'int64', nullable: true, description: 'Recepción del proveedor en milisegundos Unix.' },
    stale: { type: 'boolean', description: 'True si la consulta de esta petición ha fallado, si la caché supera la frecuencia en más de 10 segundos mientras otra petición la renueva o se espera tras un fallo, o si se entrega el fixing de emergencia.' },
    refreshSeconds: integer('Frecuencia configurada, en segundos.'), formulasVersion: { type: 'integer', nullable: true },
    formulasRespaldo: { type: 'boolean', description: 'True si no se han podido leer las fórmulas publicadas y los precios salen de las de respaldo. Se puede pedir igual; el cierre queda marcado.' },
    gold: list(ref('LeyTarifa')), silver: list(ref('LeyTarifa')), horario: ref('Horario'),
  }, ['fixing', 'change', 'fetchedAt', 'stale', 'refreshSeconds', 'formulasVersion', 'formulasRespaldo', 'gold', 'silver', 'horario'], { description: 'Cliente aprobado: las leyes con enCierre, sin marcas (incluye las que no se anuncian en la web, como 21k u 8k). Personal: todas las leyes, con enWeb y enCierre.' }),
  Horario: horario, Festivo: festivo,
  RespuestaHorario: object({ horario: ref('Horario'), festivos: list(ref('Festivo'), { maxItems: 80, description: 'Solo para el personal.' }), interruptor: ref('Interruptor') }, ['horario']),
  Interruptor: interruptor,
  CambiarInterruptor: action('interruptor', { activos: { type: 'boolean', description: 'true activa los cierres; false los desactiva. Otro valor devuelve 422.' } }, ['activos'], { description: 'Solo el papel gerente; la cuenta de administración recibe 403. Vale al instante, sin publicar. Desactivados, los pendientes se pueden seguir decidiendo.' }),
  RespuestaInterruptor: object({ interruptor: ref('Interruptor'), horario: ref('Horario') }, ['interruptor', 'horario']),
  GuardarFestivos: action('festivos', { festivos: list(ref('Festivo'), { maxItems: 80 }) }, ['festivos'], { description: 'Reemplaza la lista entera. Las fechas repetidas se quedan una vez y la lista se guarda ordenada.' }),
  RespuestaFestivos: object({ festivos: list(ref('Festivo'), { maxItems: 80 }), horario: ref('Horario') }, ['festivos', 'horario']),
  Precios: object({
    fixing: ref('Fixing'), change: object({ gold: number('Variación porcentual.'), silver: number('Variación porcentual.') }, ['gold', 'silver']),
    fetchedAt: { type: 'integer', format: 'int64', nullable: true, description: 'Recepción del proveedor en milisegundos Unix; null para respaldo sin caché.' },
    stale: { type: 'boolean', description: 'True si la consulta de esta petición ha fallado, si la caché supera la frecuencia en más de 10 segundos mientras otra petición la renueva o se espera tras un fallo, o si se entrega el fixing de emergencia.' },
    refreshSeconds: integer('Frecuencia configurada, en segundos.'), formulasVersion: { type: 'integer', nullable: true },
    formulasRespaldo: { type: 'boolean', description: 'True si no se han podido leer las fórmulas publicadas y los precios salen de las de respaldo. La web lo avisa junto a la tabla.' },
    gold: list(ref('LeyPublica')), silver: list(ref('LeyPublica')),
  }, ['fixing', 'change', 'fetchedAt', 'stale', 'refreshSeconds', 'formulasVersion', 'formulasRespaldo', 'gold', 'silver']),
  LeyFormula: object({
    key: leyKey, label: text('Nombre de la ley.', { minLength: 1, maxLength: 48 }), fineness: number('Pureza; se redondea a dos decimales.', { minimum: 1, maximum: 1000 }),
    f1: number('Factor multiplicativo.', { minimum: 0.01, maximum: 2 }), f2: number('Segundo factor multiplicativo.', { minimum: 0.01, maximum: 2 }),
    f3: number('Ajuste aditivo en EUR/g; predeterminado cero.', { minimum: -100, maximum: 100, default: 0 }),
    enWeb: { type: 'boolean', default: true, description: 'Sale en la tabla de la web pública (/api/prices). Sin la marca, true.' },
    enCierre: { type: 'boolean', default: true, description: 'Se puede cerrar desde el portal. Sin la marca, true.' },
  }, ['key', 'label', 'fineness', 'f1', 'f2']),
  FormulaSnapshot: object(formulaFields, ['divisor', 'gold', 'silver'], { description: 'Valores normalizados. También se aceptan cadenas numéricas en el servidor, aunque aquí se recomienda JSON numérico.' }),
  PublicarFormulas: object({ ...formulaFields, expectedVersion: { type: 'integer', nullable: true, description: 'Opcional en la implementación actual. Comparación no atómica; ver auditoría INT-01.' } }, ['divisor', 'gold', 'silver']),
  Formulas: object({
    ...formulaFields, version: { type: 'integer', nullable: true }, updatedAt: timestamp('Fecha de publicación.', true), updatedBy: nullableText('Autor.'),
    fixingAtPublish: ref('FixingPublicacion'), source: text('Solo GET: store, defaults o fallback.', { enum: ['store', 'defaults', 'fallback'] }),
  }, ['divisor', 'refreshSeconds', 'gold', 'silver', 'version', 'updatedAt', 'updatedBy', 'fixingAtPublish']),
  Publicacion: object({ version: integer('Versión.'), at: timestamp('Publicación.'), by: text('Autor.'), ip: text('IP registrada.'), fixing: ref('FixingPublicacion'), snapshot: ref('FormulaSnapshot') }, ['version', 'at', 'by', 'ip', 'fixing', 'snapshot']),
  Historial: object({ entries: list(ref('Publicacion'), { maxItems: 50 }) }, ['entries']),
  Muestra: object({ t: { type: 'integer', format: 'int64', description: 'Milisegundos Unix.' }, fixing: ref('Fixing'), version: { type: 'integer', nullable: true }, gold: { type: 'object', additionalProperties: { type: 'number' } }, silver: { type: 'object', additionalProperties: { type: 'number' } } }, ['t', 'fixing', 'version', 'gold', 'silver']),
  Serie: object({ days: integer('Ventana efectiva.', { enum: [7, 30, 90] }), total: integer('Total almacenado antes de filtrar, no el número de puntos devueltos.'), samples: list(ref('Muestra'), { maxItems: 240 }) }, ['days', 'total', 'samples']),
  EstadisticaDia: object({ media: number('Media aritmética de los registros, redondeada a 4 decimales.'), min: number('Valor más bajo registrado.'), max: number('Valor más alto registrado.'), n: integer('Registros que la forman; una ley creada a mitad del día puede tener menos que el total.', { minimum: 1 }) }, ['media', 'min', 'max', 'n']),
  ResumenDia: object({
    n: integer('Registros del día dentro de la ventana; como mucho uno por hora.', { minimum: 1 }),
    desde: timestamp('Primer registro de la ventana.'), hasta: timestamp('Último registro de la ventana.'),
    fixing: object({ gold: ref('EstadisticaDia'), silver: ref('EstadisticaDia') }, [], { description: 'Cotización EUR/oz.' }),
    gold: { type: 'object', additionalProperties: ref('EstadisticaDia'), description: 'EUR/g publicado por clave de ley, incluidas las que no se anuncian en la web.' },
    silver: { type: 'object', additionalProperties: ref('EstadisticaDia'), description: 'EUR/g publicado por clave de ley.' },
  }, ['n', 'desde', 'hasta', 'fixing', 'gold', 'silver'], { nullable: true, description: 'Media de lo publicado en la ventana; null si no hay registros.' }),
  MediaDia: object({
    fecha: text('Día pedido, en Canarias.', { format: 'date', example: '2026-11-03' }),
    zona: text('Zona horaria de la ventana.', { enum: ['Atlantic/Canary'] }),
    apertura: text('Inicio de la ventana, igual que el horario de cierres.', { example: '7:00' }),
    cierre: text('Fin de la ventana, excluido.', { example: '17:00' }),
    ventana: object({ desde: timestamp('7:00 de ese día en Canarias.'), hasta: timestamp('17:00 de ese día en Canarias.') }, ['desde', 'hasta']),
    laborable: { type: 'boolean', description: 'De lunes a viernes y no festivo según la lista del panel. Solo informa: la media se calcula igual.' },
    festivo: nullableText('Nombre del festivo de la lista; null si no lo es.'),
    enCurso: { type: 'boolean', description: 'Cierto si es hoy y aún no son las 17:00: la media puede cambiar.' },
    fuente: text('muestras si las muestras por hora tienen el día entero; resumen si ya se han recortado y se lee el resumen diario; null sin datos.', { enum: ['muestras', 'resumen', null], nullable: true }),
    media: ref('ResumenDia'),
  }, ['fecha', 'zona', 'apertura', 'cierre', 'ventana', 'laborable', 'festivo', 'enCurso', 'fuente', 'media']),
  Escenario: object({ name: text('Nombre exacto del escenario.', { maxLength: 40 }), snapshot: ref('FormulaSnapshot'), savedAt: timestamp('Fecha de guardado.'), savedBy: text('Autor.') }, ['name', 'snapshot', 'savedAt', 'savedBy']),
  Escenarios: object({ scenarios: list(ref('Escenario'), { maxItems: 12 }), max: integer('Capacidad de la lista.', { enum: [12] }) }, ['scenarios', 'max']),
  GuardarEscenario: object({ name: text('Nombre; se limpian controles/espacios.', { minLength: 1, maxLength: 40 }), snapshot: ref('FormulaSnapshot') }, ['name', 'snapshot']),
  BorrarEscenario: object({ name: text('Nombre exacto.', { minLength: 1, maxLength: 40 }) }, ['name']),
  Empresa: empresa, Contacto: contacto, Titular: titular, Cobro: cobro, LimitesCliente: limites,
  TitularAlta: object(titularProps, ['nombre', 'dni', 'cargo']),
  TitularRealAlta: object({
    ninguno: { type: 'boolean', description: 'true si ninguna persona supera el 25 %; entonces personas se ignora.' },
    personas: list(object({
      nombre: text('Nombre y apellidos.', { minLength: 2, maxLength: 80 }), dni: dniTitularReal,
      porcentaje: numInput('Participación: más del 25 % y como mucho 100 %.', 25, 100),
    }, ['nombre', 'dni', 'porcentaje']), { minItems: 1, maxItems: 4 }),
  }, [], { description: 'O ninguno=true, o de 1 a 4 personas con más del 25 %.' }),
  DeclaracionPRPAlta: object({ es: { type: 'boolean' }, cargo: text('Obligatorio si es=true.', { maxLength: 120 }) }, ['es']),
  EstadoCliente: text('Estado del expediente.', { enum: ['pendiente', 'documentacion', 'aprobado', 'rechazado'] }),
  DocumentoCliente: documento,
  DocumentoAdmin: object({ ...documento.properties, almacen: text('Backend.', { enum: ['blob', 'memoria'] }), pathname: text('Ruta registrada.'), url: text('Referencia privada de Blob; null en memoria.', { nullable: true }) }, [...documento.required, 'almacen', 'pathname', 'url']),
  Cliente: cliente,
  ClienteAdmin: object({
    ...cliente.properties, documentos: list(ref('DocumentoAdmin')),
    condiciones: object({ version: text('Versión aceptada.', { example: '2026-08' }), aceptadoEn: timestamp('Aceptación.'), ip: text('IP registrada.') }, ['version', 'aceptadoEn', 'ip']),
    privacidad: object({ version: text('Versión aceptada.', { example: '2026-10' }), aceptadoEn: timestamp('Aceptación.'), ip: text('IP registrada.') }, ['version', 'aceptadoEn', 'ip'], { nullable: true, description: 'Aceptación de la política de privacidad, aparte de las condiciones. null o ausente en altas anteriores.' }),
    historial: list(object({ at: timestamp('Fecha.'), por: text('Actor.'), accion: text('Acción.'), nota: nullableText('Nota.') }, ['at', 'por', 'accion', 'nota'])),
    actualizadoEn: timestamp('Último guardado.'), credencialesEn: { type: 'integer', format: 'int64', description: 'Marca de cambio de contraseña, cuando exista.' },
    claveSolicitadaEn: timestamp('Última solicitud de recuperación, si existe.', true),
  }, [...cliente.required, 'condiciones', 'historial', 'actualizadoEn'], { description: 'Documento administrativo actual sin password. Incluye datos personales y referencias privadas; nunca publicar como API anónima.' }),
  ClienteResumen: object({ id, razonSocial: text('Razón social.'), nombreComercial: text('Nombre comercial.'), cif: text('CIF.'), poblacion: text('Población.'), email, telefono: text('Teléfono.'), estado: ref('EstadoCliente'), enviadoEn: timestamp('Envío a revisión.', true), documentos: integer('Número de documentos.'), creadoEn: timestamp('Alta.'), actualizadoEn: timestamp('Actualización.') }, ['id', 'razonSocial', 'nombreComercial', 'cif', 'poblacion', 'email', 'telefono', 'estado', 'enviadoEn', 'documentos', 'creadoEn', 'actualizadoEn']),
  Clientes: object({ clientes: list(ref('ClienteResumen')), pendientes: integer('Pendientes de todo el índice, antes del filtro por estado.') }, ['clientes', 'pendientes']),
  RespuestaCliente: object({ cliente: ref('Cliente') }, ['cliente']),
  Cuenta: object({ cliente: ref('Cliente'), almacen: text('Disponibilidad de archivos.', { enum: ['blob', 'memoria', null], nullable: true }) }, ['cliente', 'almacen']),
  RespuestaClienteAdmin: object({ cliente: ref('ClienteAdmin') }, ['cliente']),
  Alta: action('alta', {
    empresa: ref('Empresa'), contacto: ref('Contacto'), titular: ref('TitularAlta'), titularReal: ref('TitularRealAlta'), prp: ref('DeclaracionPRPAlta'),
    cobro: ref('Cobro'), password, condiciones: { type: 'boolean', enum: [true] },
    privacidad: { type: 'boolean', enum: [true], description: 'Política de privacidad, aceptada aparte de las condiciones.' },
  }, ['empresa', 'contacto', 'titular', 'titularReal', 'prp', 'cobro', 'password', 'condiciones', 'privacidad']),
  Entrar: action('entrar', { email, password: text('Contraseña.', { format: 'password', writeOnly: true }) }, ['email', 'password']),
  Salir: action('salir'), EnviarSolicitud: action('enviar'), Olvide: action('olvide', { email }, ['email']),
  Restablecer: action('restablecer', { token: codigo, password }, ['token', 'password']),
  Demo: action('demo', { email, password, razonSocial: text('Razón social sintética opcional.') }, [], { description: 'Solo desarrollo; crea o cambia una cuenta y la aprueba. No usar con Redis compartido o productivo. No abre sesión.' }),
  RespuestaDemo: object({ email, password: text('Contraseña de prueba devuelta solo por demo.'), cliente: ref('Cliente') }, ['email', 'password', 'cliente']),
  AprobarCliente: action('aprobar', { id, limites: ref('LimitesCliente') }, ['id']),
  PedirDocumentacion: action('documentacion', { id, nota: text('Motivo visible al cliente.', { minLength: 1, maxLength: 400 }), limites: ref('LimitesCliente') }, ['id', 'nota']),
  RechazarCliente: action('rechazar', { id, nota: text('Motivo visible al cliente.', { minLength: 1, maxLength: 400 }), limites: ref('LimitesCliente') }, ['id', 'nota']),
  CambiarLimites: action('limites', { id, limites: ref('LimitesCliente') }, ['id', 'limites'], { description: 'Debe contener al menos un límite válido; los valores inválidos se omiten. Se usa en el módulo de cierres aplazado.' }),
  GenerarCodigo: action('clave', { id }, ['id']),
  CodigoGenerado: object({ codigo, minutos: integer('Vigencia.', { enum: [60] }) }, ['codigo', 'minutos']),
  ContactoWeb: action('contacto', {
    nombre: text('Nombre; se limpian controles y se trunca a 80. Al menos 2 caracteres.', { minLength: 2, maxLength: 80 }),
    empresa: text('Opcional; se trunca a 120.', { maxLength: 120 }),
    telefono: text('De 6 a 15 cifras con + inicial opcional; se admiten espacios, puntos, guiones y paréntesis. Se guarda como llega.', { maxLength: 30, example: '922 000 000' }),
    email: text('Correo de quien escribe; se guarda en minúsculas y es el «responder a» del correo.', { format: 'email', maxLength: 120, example: 'persona@example.test' }),
    mensaje: text('Opcional; hasta 2.000 caracteres, con saltos de línea.', { maxLength: 2000 }),
    destino: text('Buzón de la web al que va. Solo los publicados en la sección de contacto: otro valor devuelve 422.', { enum: EMAILS }),
    privacidad: { type: 'boolean', enum: [true], description: 'Casilla obligatoria de la política de privacidad: true literal; un texto o false devuelve 422. Se guarda con versión, fecha e IP.' },
    web: text('Campo trampa: el formulario lo deja vacío y oculto. Relleno, la respuesta es 200 sin guardar ni enviar nada.', { maxLength: 200 }),
  }, ['nombre', 'telefono', 'email', 'destino', 'privacidad'], { description: 'Sin sesión. 5 mensajes válidos por hora e IP; los rechazados por validación no cuentan.' }),
  CorreoMensaje: object({ enviado: { type: 'boolean' }, motivo: text('Motivo del fallo: sin-proveedor, sin-destinatario o el error del proveedor.'), at: timestamp('Momento del intento.') }, ['enviado'], { nullable: true, description: 'null mientras no se ha intentado.' }),
  MensajeResumen: object({
    id: text('Identificador opaco.', { example: 'msg_ejemplo0001' }), creadoEn: timestamp('Llegada.'),
    nombre: text('Nombre.'), empresa: text('Empresa; puede ir vacía.'), telefono: text('Teléfono tal como se escribió.'),
    email: text('Correo de quien escribe.', { format: 'email' }), destino: text('Buzón al que fue.', { enum: EMAILS }),
    extracto: text('Primeros 160 caracteres del mensaje.', { maxLength: 160 }),
    correo: object({ enviado: { type: 'boolean' } }, ['enviado'], { nullable: true }),
    atendido: { type: 'boolean' },
  }, ['id', 'creadoEn', 'nombre', 'empresa', 'telefono', 'email', 'destino', 'extracto', 'correo', 'atendido']),
  Mensajes: object({
    mensajes: list(ref('MensajeResumen'), { description: 'Los de los últimos 6 meses, del más reciente al más antiguo.' }),
    pendientes: integer('Los no atendidos.'), conservarDias: integer('Días que se conserva cada mensaje.', { enum: [183] }),
  }, ['mensajes', 'pendientes', 'conservarDias']),
  MensajeContacto: object({
    id: text('Identificador opaco.', { example: 'msg_ejemplo0001' }), creadoEn: timestamp('Llegada.'),
    nombre: text('Nombre.'), empresa: text('Empresa.'), telefono: text('Teléfono.'), email: text('Correo.', { format: 'email' }),
    mensaje: text('Texto completo; puede ir vacío.', { maxLength: 2000 }), destino: text('Buzón al que fue.', { enum: EMAILS }),
    privacidad: object({ version: text('Versión de la política aceptada.'), aceptadoEn: timestamp('Aceptación.') }, ['version', 'aceptadoEn'], { nullable: true, description: 'Sin la IP: se guarda como prueba, pero no se devuelve.' }),
    correo: ref('CorreoMensaje'), atendido: { type: 'boolean' },
    atendidoEn: timestamp('Cuándo se marcó como atendido.', true), atendidoPor: nullableText('Usuario del panel que lo marcó.'),
  }, ['id', 'creadoEn', 'nombre', 'empresa', 'telefono', 'email', 'mensaje', 'destino', 'privacidad', 'correo', 'atendido', 'atendidoEn', 'atendidoPor']),
  RespuestaMensaje: object({ mensaje: ref('MensajeContacto') }, ['mensaje']),
  MarcarMensaje: action('mensaje', { id: text('Identificador del mensaje.', { example: 'msg_ejemplo0001' }), atendido: { type: 'boolean', description: 'true: atendido; false: vuelve a pendiente. Otro valor devuelve 422.' } }, ['id', 'atendido'], { description: 'Mensajes del formulario de contacto de la web. No alarga su conservación.' }),
  ConfirmarDocumento: action('confirmar', { url: urlDocumento, pathname: rutaDocumento, nombre: text('Nombre; por defecto documento.', { maxLength: 120 }), etiqueta: text('Etiqueta opcional.', { maxLength: 40 }) }, ['url', 'pathname'], { description: 'URL y pathname deben identificar el mismo objeto del cliente autenticado en el almacén configurado. Una referencia inconsistente devuelve 403; contenido inválido o archivo no verificable, 422. Nunca borra archivos al validar.' }),
  DocumentoLocal: action('local', { base64: text('Archivo codificado en base64; bytes decodificados <= 2,5 MiB.', { format: 'byte' }), tipo: mime, nombre: text('Nombre opcional.', { maxLength: 120 }), etiqueta: text('Etiqueta opcional.', { maxLength: 40 }) }, ['base64'], { description: 'Solo con modo de documentos memoria; no es multipart/form-data.' }),
  EtiquetarDocumento: action('etiqueta', { id: docId, etiqueta: text('Si está vacía se recupera el nombre del documento.', { maxLength: 40 }) }, ['id']),
  BorrarDocumento: object({ id: docId }, ['id'], { description: 'Identificador dentro del expediente propio editable. El servidor revalida propietario y objeto antes del borrado; 403 si la referencia es inconsistente, 503 si no se puede completar. En ambos casos mantiene la referencia.' }),
  BlobToken: object({ type: text('Evento del SDK.', { enum: ['blob.generate-client-token'] }), payload: object({ pathname: rutaDocumento, multipart: { type: 'boolean' }, clientPayload: { type: 'string', nullable: true } }, ['pathname', 'multipart', 'clientPayload']) }, ['type', 'payload'], { description: 'Protocolo de @vercel/blob 2.8.0. Token temporal de 10 minutos limitado a una ruta propia, sufijo aleatorio y sin sobrescritura. Una ruta inválida devuelve 400. El SDK gestiona estos mensajes; no subir bytes del archivo a esta operación.' }),
  BlobUploaded: object({ type: text('Evento del SDK.', { enum: ['blob.upload-completed'] }), payload: object({ blob: object({ url: text('URL del objeto.'), downloadUrl: text('URL de descarga.'), pathname: text('Ruta.'), contentType: text('Tipo.'), contentDisposition: text('Disposición.') }, ['url', 'downloadUrl', 'pathname', 'contentType', 'contentDisposition']), tokenPayload: { type: 'string', nullable: true } }, ['blob']) }, ['type', 'payload'], { description: 'Evento interno del SDK. Este handler exige además cookie de cliente y Origin antes de delegar, por lo que no equivale a un webhook público de Blob.' }),
  BlobTokenRespuesta: object({ type: text('Evento.', { enum: ['blob.generate-client-token'] }), clientToken: text('Token efímero; no registrar ni compartir.') }, ['type', 'clientToken']),
  BlobUploadedRespuesta: object({ type: text('Evento.', { enum: ['blob.upload-completed'] }), response: text('Acuse del SDK.', { enum: ['ok'] }) }, ['type', 'response']),
  LineaCierre: lineaInput,
  LineaAjuste: object({ ...lineaInput.properties, precioGramo: { oneOf: [{ type: 'number', minimum: 0, exclusiveMinimum: true, maximum: 1000, nullable: true }, { type: 'string' }], description: 'Opcional. Vacío o null usa tarifa. Debe ser > 0; máximo 1.000 EUR/g oro y 100 plata. Se redondea a 2/3 decimales.' } }, lineaInput.required),
  LineaCliente: lineaCliente, LineaValorada: lineaValorada, Cierre: cierre, CierreAdmin: cierreAdmin,
  CierreResumen: object({ ref: cierreRef, clienteId: id, razonSocial: text('Razón social.'), total: number('EUR. Solo en la bandeja del personal; la tienda no lo recibe.'), gramos: number('Gramos.'), numLineas: integer('Número de líneas.'), modalidad, estado: cierreBase.estado, creadoEn: timestamp('Solicitud.'),
    formulasRespaldo: { type: 'boolean', enum: [true], description: 'Solo en la bandeja del personal y solo si se valoró con las fórmulas de respaldo.' },
    decididoPor: text('Solo en las anuladas antiguas: cliente.', { enum: ['cliente'] }),
  }, ['ref', 'clienteId', 'razonSocial', 'gramos', 'numLineas', 'modalidad', 'estado', 'creadoEn']),
  Cierres: object({
    cierres: list(ref('CierreResumen'), { description: 'Tienda: todos los suyos. Personal: todas las pendientes, sean del mes que sean, y lo pedido en el mes elegido; de lo más reciente a lo más antiguo. Ninguna lista se recorta.' }),
    pendientes: integer('Pendientes de este actor (todas, de cualquier mes), antes del filtro por estado.'),
    mes: text('Solo personal: el mes mostrado, AAAA-MM en Canarias.', { pattern: '^\\d{4}-(0[1-9]|1[0-2])$', example: '2026-11' }),
    meses: list(text('AAAA-MM.'), { description: 'Solo personal: los meses con algún cierre, del más reciente al más antiguo, para el selector del panel.' }),
  }, ['cierres', 'pendientes']),
  RespuestaCierre: object({ cierre: ref('Cierre') }, ['cierre']), RespuestaCierreAdmin: object({ cierre: ref('CierreAdmin') }, ['cierre']),
  PedirCierre: object({ modalidad, lineas: list(ref('LineaCierre'), { minItems: 1, maxItems: 24 }) }, ['modalidad', 'lineas']),
  AnularCierre: action('anular', { ref: cierreRef, nota: text('Motivo obligatorio; lo lee la tienda.', { minLength: 1, maxLength: 400 }) }, ['ref', 'nota'], { description: 'Solo un cierre confirmado. Conserva quién lo confirmó y apunta aparte quién lo anula, cuándo y por qué.' }),
  ConfirmarCierre: action('confirmar', { ref: cierreRef, totalVisto: number('Opcional en el código actual. Diferencia > 0,005 EUR genera conflicto.'), nota: text('Nota opcional.', { maxLength: 400 }) }, ['ref'], { description: 'Se confirma al precio de la solicitud (o del ajuste): la reserva no caduca y no se revaloriza.' }),
  RechazarCierre: action('rechazar', { ref: cierreRef, nota: text('Motivo obligatorio.', { minLength: 1, maxLength: 400 }) }, ['ref', 'nota']),
  AjustarCierre: action('ajustar', { ref: cierreRef, lineas: list(ref('LineaAjuste'), { minItems: 1, maxItems: 24 }), motivo: text('Motivo opcional.', { maxLength: 200 }) }, ['ref', 'lineas']),
}
