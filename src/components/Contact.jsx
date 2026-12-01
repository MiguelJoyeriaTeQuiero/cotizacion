import { useEffect, useRef, useState } from 'react'
import {
  ADDRESS,
  EMAILS,
  EMAIL_GENERAL,
  OPEN_CONTACT_FORM_EVENT,
  PHONES,
} from '../contactInfo'
import { VISTA_PREVIA } from '../vistaPrevia'

const IconPin = () => (
  <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
    <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0z" /><circle cx="12" cy="10" r="3" />
  </svg>
)
const IconPhone = () => (
  <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2" />
  </svg>
)
const IconMail = () => (
  <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
    <path d="M22 6l-10 7L2 6" />
  </svg>
)
const IconClock = () => (
  <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" />
  </svg>
)

// Lo que se manda: el formulario va al servidor, que lo guarda (lo ve TQM en
// el panel) y lo envía por correo al buzón elegido, con «responder a» quien lo
// escribe. Antes solo se pintaba «enviado» y el mensaje no iba a ningún sitio.
const VACIO = { nombre: '', empresa: '', telefono: '', email: '', mensaje: '', privacidad: false, web: '' }

async function enviarMensaje(datos) {
  let res
  try {
    res = await fetch('/api/portal/cuenta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ accion: 'contacto', ...datos }),
    })
  } catch {
    return { ok: false, error: null }
  }
  const data = await res.json().catch(() => ({}))
  if (res.ok) return { ok: true }
  const detalle = Array.isArray(data.details) && data.details.length ? `: ${data.details.join(' · ')}` : ''
  return { ok: false, error: `${data.error || 'No se ha podido enviar'}${detalle}` }
}

export default function Contact() {
  const [sent, setSent] = useState(false)
  const [destino, setDestino] = useState(EMAIL_GENERAL)
  const [datos, setDatos] = useState(VACIO)
  const [estado, setEstado] = useState({ enviando: false, error: null })
  const primerCampo = useRef(null)
  const campo = (nombre) => (e) => {
    const valor = e.target.type === 'checkbox' ? e.target.checked : e.target.value
    setDatos(d => ({ ...d, [nombre]: valor }))
  }

  // Otra sección puede abrir el formulario apuntando a un correo concreto
  // (por ejemplo, la tarjeta de herramientas).
  useEffect(() => {
    const handler = e => {
      setDestino(e.detail?.destino || EMAIL_GENERAL)
      setSent(false)
      setEstado({ enviando: false, error: null })
      // En el fotograma siguiente, cuando el formulario ya está pintado.
      requestAnimationFrame(() => primerCampo.current?.focus({ preventScroll: true }))
    }
    window.addEventListener(OPEN_CONTACT_FORM_EVENT, handler)
    return () => window.removeEventListener(OPEN_CONTACT_FORM_EVENT, handler)
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (estado.enviando) return
    // Desde la vista previa del panel no se manda nada de verdad.
    if (VISTA_PREVIA) {
      setEstado({ enviando: false, error: 'Esto es la vista previa del panel: desde aquí el formulario no envía nada.' })
      return
    }
    setEstado({ enviando: true, error: null })
    const resultado = await enviarMensaje({ ...datos, destino })
    if (resultado.ok) {
      setSent(true)
      setDatos(VACIO)
      setEstado({ enviando: false, error: null })
      return
    }
    // Si no ha salido, se dice, y lo escrito se queda en el formulario.
    setEstado({
      enviando: false,
      error: resultado.error ||
        `No hemos podido enviar tu mensaje. Llámanos al ${PHONES[0].label} o escríbenos a ${EMAIL_GENERAL}.`,
    })
  }

  return (
    <section className="contact" id="contacto">
      <div className="contact-inner">
        {/* Info */}
        <div>
          <div className="section-tag fade-up">Contacto</div>
          <h2 className="section-title fade-up" style={{ marginBottom: 36 }}>
            Hablemos de<br /><em>tu operación</em>
          </h2>

          <div className="contact-info-item fade-up">
            <div className="contact-icon"><IconPin /></div>
            <div>
              <div className="contact-info-label">Dirección</div>
              <div className="contact-info-value">
                {ADDRESS.street}<br />
                {ADDRESS.city}
              </div>
            </div>
          </div>

          <div className="contact-info-item fade-up d1">
            <div className="contact-icon"><IconPhone /></div>
            <div>
              <div className="contact-info-label">Teléfono</div>
              <div className="contact-info-value">
                {PHONES.map((p, i) => (
                  <span key={p.tel}>
                    {i > 0 && <br />}
                    <a href={`tel:${p.tel}`}>{p.label}</a>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="contact-info-item fade-up d2">
            <div className="contact-icon"><IconMail /></div>
            <div>
              <div className="contact-info-label">Email</div>
              <div className="contact-info-value">
                {EMAILS.map((email, i) => (
                  <span key={email}>
                    {i > 0 && <br />}
                    <a href={`mailto:${email}`}>{email}</a>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="contact-info-item fade-up d3">
            <div className="contact-icon"><IconClock /></div>
            <div>
              <div className="contact-info-label">Horario de atención</div>
              <div>
                <div className="hours-row"><span>Lunes – Jueves</span><strong>08:00 – 15:00</strong></div>
                <div className="hours-row"><span>Viernes</span><strong>08:00 – 14:00</strong></div>
                <div className="hours-row" style={{ color: '#DC2626', fontSize: 13 }}>
                  <span>Sábado – Domingo</span><span>Cerrado</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Form */}
        <div className="fade-up d1">
          <h3 className="form-title">Envíanos un mensaje</h3>
          <p className="form-sub">
            Tu mensaje va dirigido a <a href={`mailto:${destino}`}>{destino}</a>.
          </p>

          {sent ? (
            <div style={{
              padding: 32, background: '#F0FDF4', borderRadius: 10,
              border: '1px solid #BBF7D0', textAlign: 'center'
            }}>
              <div style={{ fontSize: 32, marginBottom: 12 }}>✅</div>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#15803D', marginBottom: 6 }}>
                Mensaje enviado correctamente
              </div>
              <div style={{ fontSize: 14, color: '#166534' }}>
                Nos pondremos en contacto contigo lo antes posible.
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <div className="form-row">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="contacto-nombre">Nombre *</label>
                  <input
                    ref={primerCampo} id="contacto-nombre" type="text" className="form-input" placeholder="Tu nombre"
                    autoComplete="name" maxLength={80} required value={datos.nombre} onChange={campo('nombre')}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="contacto-empresa">Empresa</label>
                  <input
                    id="contacto-empresa" type="text" className="form-input" placeholder="Nombre del negocio"
                    autoComplete="organization" maxLength={120} value={datos.empresa} onChange={campo('empresa')}
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="contacto-telefono">Teléfono *</label>
                  <input
                    id="contacto-telefono" type="tel" className="form-input" placeholder="Ej. 922 000 000"
                    autoComplete="tel" maxLength={30} required value={datos.telefono} onChange={campo('telefono')}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="contacto-email">Email *</label>
                  <input
                    id="contacto-email" type="email" className="form-input" placeholder="tu@empresa.com"
                    autoComplete="email" maxLength={120} required value={datos.email} onChange={campo('email')}
                  />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="contacto-mensaje">Mensaje</label>
                <textarea
                  id="contacto-mensaje"
                  className="form-textarea"
                  placeholder="Describe brevemente el material, cantidad aproximada y cualquier detalle relevante..."
                  maxLength={2000}
                  value={datos.mensaje}
                  onChange={campo('mensaje')}
                />
              </div>

              {/* Campo trampa: no se ve ni se llega a él con el tabulador; solo
                  lo rellenan los robots, y entonces el servidor no hace nada. */}
              <div className="form-trampa" aria-hidden="true">
                <label htmlFor="contacto-web">Web</label>
                <input id="contacto-web" type="text" tabIndex={-1} autoComplete="off" value={datos.web} onChange={campo('web')} />
              </div>

              <label className="form-check">
                <input type="checkbox" required checked={datos.privacidad} onChange={campo('privacidad')} />
                <span>
                  He leído y acepto la <a href="#/politica-de-privacidad">política de privacidad</a>. *
                </span>
              </label>

              {estado.error && <p className="form-error" role="alert">{estado.error}</p>}

              <button type="submit" className="form-submit" disabled={estado.enviando}>
                {estado.enviando ? 'Enviando…' : 'Enviar mensaje'}
                {!estado.enviando && (
                  <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                    <path d="M5 12h14M12 5l7 7-7 7" />
                  </svg>
                )}
              </button>
              <p className="form-privacy">
                Guardamos tu mensaje 6 meses para poder atenderlo; después se borra.
              </p>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
