// Validación del alta de cliente.
//
// Misma regla de oro que en las fórmulas: no se copia nada del cuerpo de la
// petición. Se construye un objeto nuevo campo a campo, con su longitud y su
// forma comprobadas, así que lo que llegue de más se queda fuera solo.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i
const CIF_RE = /^[A-Z0-9][0-9]{7}[A-Z0-9]$/
const CP_RE = /^\d{5}$/
const TEL_RE = /^\+?[\d\s.-]{7,20}$/
const DNI_RE = /^[A-Z0-9]{7,12}$/
const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/

export const PASSWORD_MIN = 8
export const CONDICIONES_VERSION = '2026-08'
export const PRIVACIDAD_VERSION = '2026-10'

// Quién firma por la empresa. Lo que diga la escritura o el poder; con estas
// opciones se cubre lo que llega a un mostrador.
export const CARGOS = {
  'administrador-unico': 'Administrador único',
  'administrador-solidario': 'Administrador solidario',
  'administrador-mancomunado': 'Administrador mancomunado',
  'consejero-delegado': 'Consejero delegado',
  apoderado: 'Apoderado',
}

// Titular real: las personas que tienen, directa o indirectamente, más del
// 25 % de la empresa. Es lo que pide la normativa de prevención del blanqueo
// a quien compra metales preciosos; la lista definitiva la valida la asesoría.
const MAX_TITULARES_REALES = 4
const UMBRAL_TITULAR_REAL = 25

// Se limpia lo que llega antes de mirarlo: espacios de sobra y caracteres de
// control que no pintan nada en un nombre ni en un CIF.
function limpio(valor, max) {
  return String(valor ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function texto(errores, valor, { campo, etiqueta, min = 2, max = 120, obligatorio = true }) {
  const v = limpio(valor, max)
  if (!v) {
    if (obligatorio) errores.push(`Falta ${etiqueta}`)
    return ''
  }
  if (v.length < min) errores.push(`${etiqueta}: demasiado corto`)
  return v
}

export function validarAlta(input) {
  const errores = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errores: ['El formulario no ha llegado completo'] }
  }

  const e = input.empresa || {}
  const c = input.contacto || {}
  const t = input.titular || {}
  const b = input.cobro || {}

  const empresa = {
    razonSocial: texto(errores, e.razonSocial, { etiqueta: 'la razón social' }),
    cif: limpio(e.cif, 12).toUpperCase().replace(/[\s-]/g, ''),
    nombreComercial: texto(errores, e.nombreComercial, { etiqueta: 'el nombre comercial', max: 80, obligatorio: false }),
    direccion: texto(errores, e.direccion, { etiqueta: 'la dirección fiscal', min: 4, max: 160 }),
    poblacion: texto(errores, e.poblacion, { etiqueta: 'la población', max: 80 }),
    provincia: texto(errores, e.provincia, { etiqueta: 'la provincia', max: 60 }),
    cp: limpio(e.cp, 5),
    iae: texto(errores, e.iae, { etiqueta: 'el epígrafe de IAE', max: 20, obligatorio: false }),
    // Si la tienda no está donde el domicilio fiscal, que es lo habitual en
    // una sociedad con varios locales.
    direccionTienda: texto(errores, e.direccionTienda, { etiqueta: 'la dirección de la tienda', min: 4, max: 160, obligatorio: false }),
    // Nº de inscripción de la actividad de compraventa de metales, si la
    // tienda lo tiene (no todas las comunidades lo piden igual).
    registro: texto(errores, e.registro, { etiqueta: 'el número de registro', min: 1, max: 40, obligatorio: false }),
  }
  if (!CIF_RE.test(empresa.cif)) errores.push('El CIF no tiene el formato esperado (por ejemplo B12345678)')
  if (!CP_RE.test(empresa.cp)) errores.push('El código postal debe tener cinco cifras')

  const contacto = {
    persona: texto(errores, c.persona, { etiqueta: 'la persona de contacto', max: 80 }),
    telefono: limpio(c.telefono, 20),
    telefonoTienda: limpio(c.telefonoTienda, 20),
    email: limpio(c.email, 120).toLowerCase(),
    // A dónde mandar los resúmenes de cierre, si no es el correo de entrar.
    emailCierres: limpio(c.emailCierres, 120).toLowerCase(),
  }
  if (!TEL_RE.test(contacto.telefono)) errores.push('El teléfono no parece correcto')
  if (contacto.telefonoTienda && !TEL_RE.test(contacto.telefonoTienda)) {
    errores.push('El teléfono de la tienda no parece correcto')
  }
  if (!EMAIL_RE.test(contacto.email)) errores.push('El correo no parece correcto')
  if (contacto.emailCierres && !EMAIL_RE.test(contacto.emailCierres)) {
    errores.push('El correo para los cierres no parece correcto')
  }
  if (contacto.emailCierres === contacto.email) contacto.emailCierres = ''

  const titular = {
    nombre: texto(errores, t.nombre, { etiqueta: 'el nombre del administrador', max: 80 }),
    dni: limpio(t.dni, 12).toUpperCase().replace(/[\s-]/g, ''),
    cargo: limpio(t.cargo, 40),
  }
  if (!DNI_RE.test(titular.dni)) errores.push('El DNI del administrador no tiene el formato esperado')
  if (!Object.hasOwn(CARGOS, titular.cargo)) errores.push('Falta el cargo de quien firma por la empresa')

  // ── Titular real ──────────────────────────────────────────────────────────
  const tr = input.titularReal && typeof input.titularReal === 'object' ? input.titularReal : {}
  const titularReal = { ninguno: tr.ninguno === true, personas: [] }
  if (!titularReal.ninguno) {
    const personas = Array.isArray(tr.personas) ? tr.personas : []
    if (!personas.length) {
      errores.push('Indica quién tiene más del 25 % de la empresa, o marca que nadie lo tiene')
    } else if (personas.length > MAX_TITULARES_REALES) {
      errores.push(`Como mucho ${MAX_TITULARES_REALES} titulares reales: con más del 25 % no caben más`)
    } else {
      personas.forEach((p, i) => {
        const pos = `Titular real ${i + 1}`
        const persona = {
          nombre: limpio(p?.nombre, 80),
          dni: limpio(p?.dni, 12).toUpperCase().replace(/[\s-]/g, ''),
          porcentaje: Number(String(p?.porcentaje ?? '').replace(',', '.')),
        }
        if (persona.nombre.length < 2) errores.push(`${pos}: falta el nombre`)
        if (!DNI_RE.test(persona.dni)) errores.push(`${pos}: el DNI no tiene el formato esperado`)
        if (!Number.isFinite(persona.porcentaje) || persona.porcentaje <= UMBRAL_TITULAR_REAL || persona.porcentaje > 100) {
          errores.push(`${pos}: el porcentaje debe ser de más del ${UMBRAL_TITULAR_REAL} % y como mucho 100 %`)
        } else {
          persona.porcentaje = Math.round(persona.porcentaje * 100) / 100
        }
        titularReal.personas.push(persona)
      })
    }
  }

  // ── Persona con responsabilidad pública ───────────────────────────────────
  const prpIn = input.prp && typeof input.prp === 'object' ? input.prp : {}
  if (typeof prpIn.es !== 'boolean') errores.push('Falta decir si alguna persona tiene o ha tenido un cargo público relevante')
  const prp = { es: prpIn.es === true, cargo: prpIn.es === true ? limpio(prpIn.cargo, 120) : '' }
  if (prp.es && prp.cargo.length < 2) errores.push('Indica qué cargo público y quién lo tiene')

  const cobro = { iban: limpio(b.iban, 40).toUpperCase().replace(/[\s-]/g, '') }
  if (!IBAN_RE.test(cobro.iban)) errores.push('El IBAN no tiene el formato esperado')

  const password = String(input.password ?? '')
  if (password.length < PASSWORD_MIN) {
    errores.push(`La contraseña debe tener al menos ${PASSWORD_MIN} caracteres`)
  }
  if (password.length > 200) errores.push('La contraseña es demasiado larga')

  if (input.condiciones !== true) errores.push('Hay que aceptar las condiciones')
  if (input.privacidad !== true) errores.push('Hay que aceptar la política de privacidad')

  if (errores.length) return { ok: false, errores }
  return { ok: true, value: { empresa, contacto, titular, titularReal, prp, cobro }, password }
}

// ─── Documentos ──────────────────────────────────────────────────────────────

export const TIPOS_ADMITIDOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const TAMANO_MAXIMO = 8 * 1024 * 1024

// Firma real del archivo, que es lo que de verdad dice qué es. La extensión y
// el tipo declarado por el navegador los pone quien sube.
const FIRMAS = [
  { tipo: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46] },                 // %PDF
  { tipo: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { tipo: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
]

export function tipoRealDe(buffer) {
  for (const firma of FIRMAS) {
    if (firma.bytes.every((b, i) => buffer[i] === b)) return firma.tipo
  }
  // WEBP: "RIFF" .... "WEBP"
  const riff = [0x52, 0x49, 0x46, 0x46]
  const webp = [0x57, 0x45, 0x42, 0x50]
  if (riff.every((b, i) => buffer[i] === b) && webp.every((b, i) => buffer[8 + i] === b)) {
    return 'image/webp'
  }
  return null
}

export function validarDocumento({ etiqueta, nombre, tipo, tamano }) {
  const errores = []
  const limpioNombre = limpio(nombre, 120) || 'documento'
  const limpiaEtiqueta = limpio(etiqueta, 40)

  if (!TIPOS_ADMITIDOS.includes(tipo)) errores.push('Solo se admiten PDF, JPG, PNG y WEBP')
  const bytes = Number(tamano)
  if (!Number.isFinite(bytes) || bytes <= 0) errores.push('El archivo parece vacío')
  if (bytes > TAMANO_MAXIMO) errores.push('El archivo pasa de 8 MB')

  if (errores.length) return { ok: false, errores }
  return {
    ok: true,
    value: {
      etiqueta: limpiaEtiqueta || limpioNombre,
      nombre: limpioNombre,
      tipo,
      tamano: Math.round(bytes),
    },
  }
}
