# Design

Sistema visual de las dos aplicaciones autenticadas: el portal de clientes
(`/portal`) y el panel de TQM (`/admin`). La web pública (`/`) va aparte y no lo
usa, pero **el portal habla como ella**: misma letra de titulares, mismas cifras,
mismos antetítulos y tablas. Quien pasa de la web al portal no tiene que notar
que ha cambiado de sitio. El panel sigue siendo un instrumento, con su propio
registro.

## Theme

**Claro, siempre.** No es una preferencia estética: las dos superficies se usan
de día, en un despacho o en la trastienda de una joyería, con luz de ventana.
Un panel oscuro ahí es peor de leer y además es el reflejo automático del sector
financiero, que es justo lo que no queremos parecer. No hay modo oscuro.

La metáfora es el **taller de precisión**: papel cálido, tinta fría, reglas
finas, cifras alineadas. Un banco de trabajo donde se mide, no una consola.

## Color

Dos estrategias, una por superficie, que es lo que significa «dos
personalidades»:

- **El panel: Restrained.** Neutros teñidos y un acento por debajo del 10% de la
  superficie. Es una herramienta de ocho horas: el color que no dice nada,
  cansa.
- **El portal: Committed, con la paleta de la web.** El petróleo de la web
  asume superficie de verdad —la barra superior y la banda, con la cuadrícula
  fina de la portada y un filo dorado debajo— y el **oro de la web** marca lo
  importante: el botón *Nuevo cierre* sobre la banda, la raya de los
  antetítulos, el filo de las tarjetas que son un objeto aparte (la cotización,
  la tarifa, la ventana de cierre) y la ley que lleva peso en un lote. Es la
  cara de cliente: tiene que verse desde el otro lado del mostrador y tiene que
  parecerse a la marca, no a un formulario.

En las dos, el resto del color es semántico y aparece solo cuando hay algo que
decir.

Todo en OKLCH. Ningún `#000` ni `#fff`: los neutros del papel van teñidos hacia
el ámbar y los de la tinta hacia el azul, y esa tensión cálido/frío es la que
hace que la pantalla no parezca gris de sistema.

| Rol | Token | Valor | Uso |
|---|---|---|---|
| Papel | `--paper` | `oklch(0.974 0.005 85)` | Fondo de página |
| Superficie | `--surface` | `oklch(0.996 0.002 85)` | Paneles, filas, menús |
| Hundido | `--sunken` | `oklch(0.953 0.006 85)` | Cabeceras de tabla, pozos |
| Raíl | `--rail` | `oklch(0.945 0.005 240)` | Barra lateral y barras de herramientas (neutro más frío que el contenido) |
| Tinta | `--ink` | `oklch(0.24 0.015 240)` | Texto principal |
| Tinta 2 | `--ink-2` | `oklch(0.44 0.012 240)` | Texto secundario, prosa |
| Tinta 3 | `--ink-3` | `oklch(0.53 0.010 240)` | Etiquetas, unidades (AA sobre papel) |
| Tinta 4 | `--ink-4` | `oklch(0.66 0.008 240)` | Marcas de agua, deshabilitado |
| Regla | `--line` | `oklch(0.895 0.006 240)` | Bordes |
| Regla suave | `--line-soft` | `oklch(0.935 0.005 240)` | Separadores dentro de un bloque |
| Regla fuerte | `--line-strong` | `oklch(0.79 0.010 240)` | Bordes de control |
| Acento | `--accent` | `oklch(0.46 0.077 213)` | Acción primaria, selección, foco |
| Acento hundido | `--accent-deep` | `oklch(0.34 0.062 213)` | Texto sobre tinte, estados activos |
| Acento tinte | `--accent-tint` | `oklch(0.958 0.021 213)` | Fondos de selección |
| Oro | `--gold` | `oklch(0.73 0.10 78)` | Pendiente, reservado, sin publicar |
| Oro tinta | `--gold-ink` | `oklch(0.47 0.085 70)` | Texto de aviso |
| Sube | `--up` | `oklch(0.50 0.13 150)` | Mercado al alza |
| Baja | `--down` | `oklch(0.52 0.17 27)` | Mercado a la baja, destructivo |
| Banda | `--band` / `--band-2` | `oklch(0.31 0.055 213)` → `oklch(0.26 0.05 215)` | Superficie de marca del portal: barra y banda |
| Sobre banda | `--on-band` | `oklch(0.965 0.008 85)` | Texto sobre turquesa |
| Ámbar | `--amber` | `oklch(0.78 0.135 62)` | Reserva del panel; el portal ya no lo usa |

**La paleta de la web, en el portal.** Los mismos colores que `src/index.css`,
pasados a OKLCH y declarados en `src/portal/portal.css`. En el portal, el
acento y la banda son estos:

| Rol | Token | Valor (hex de la web) | Uso |
|---|---|---|---|
| Petróleo | `--web-teal` | `oklch(0.384 0.066 221)` (#0b4b5c) | Acción, banda, cabecera de tablas, insignia XAU |
| Petróleo hondo | `--web-teal-dark` | `oklch(0.284 0.046 221)` (#082f3a) | Barra superior, fin del degradado de la banda |
| Petróleo medio | `--web-teal-mid` | `oklch(0.467 0.079 219)` (#126478) | Hover del botón primario |
| Petróleo claro | `--web-teal-light` | `oklch(0.961 0.010 220)` (#ebf4f7) | Hover de fila, opción elegida |
| Oro | `--web-gold` | `oklch(0.739 0.103 84)` (#c9a55a) | Botón sobre la banda, rayas y filos; nunca texto |
| Oro texto | `--web-gold-ink` | `oklch(0.50 0.09 80)` | Antetítulos: el oro de la web no llega a 4,5:1 como texto |
| Crema | `--web-gold-pale` | `oklch(0.974 0.011 85)` (#faf6ee) | La ley que lleva peso, la ley destacada |
| Plata | `--web-silver` | `oklch(0.530 0.029 233)` (#5c6f7a) | Insignia XAG |

Reglas de uso:

- El **oro es semántico**: dice «esto está a medias» (reserva corriendo, cambios
  sin publicar, expediente pendiente). Nunca es adorno ni gradiente.
- **Verde y rojo solo son mercado** o acción destructiva, y siempre acompañados
  de signo o palabra, nunca solos.
- El acento no pinta superficies grandes: botón primario, fila seleccionada,
  anillo de foco, indicador de sección activa.

## Typography

Autoalojadas en `/fonts` (la CSP solo permite `font-src 'self'`), subconjunto
latino. La web pública las pide a Google; el portal no puede, así que las lleva
consigo.

- **`--font-ui`: IBM Plex Sans** (OFL). Toda la interfaz: títulos, etiquetas,
  botones, tablas, prosa. Es un tipo de ingeniería, con esqueleto técnico y
  numerales inequívocos, y no es la fuente por defecto de todo el software (que
  es lo que hace que algo parezca hecho con plantilla).
- **`--font-mono`: IBM Plex Mono** (OFL). Solo marcas técnicas: referencias de
  cierre (`TQM-2608-0001`), versión de fórmulas, CIF, IBAN. Nunca cifras de
  dinero: eso es lenguaje de terminal de trading.
- **Portal: Cormorant Garamond** (OFL, `--font-display`), la de los titulares de
  la web, variable en redonda y cursiva. Titulares en seminegrita con una frase
  en cursiva de color —«Tu lote, *ley a ley*», «Cerrar *con nosotros*»—, el
  nombre de cada ley y las opciones de la ventana. Donde hay una ley, cifras
  alineadas (`lining-nums`): con las de estilo antiguo «1000» se lee «IOOO».
- **Portal: DM Mono** (OFL, `--font-cifra`), la de las cifras de la web: precios
  por gramo, gramos, fixing, referencias, teléfonos. En el portal **sí** van en
  mono las cifras de dinero, como en la web; en el panel, no.
- El texto corrido del portal sigue en IBM Plex Sans. La web usa Outfit, que no
  está alojada; si se quiere igualar también la prosa, es la siguiente.

Escala fija en rem, razón ≈1.2, sin `clamp` en producto:

`11 · 12 · 13 · 14 (base) · 15 · 17 · 20 · 24 · 30 · 38`

- **Cifras**: `font-variant-numeric: tabular-nums` en todo número, y
  `--tracking-num: -0.01em`. Las columnas de importe se alinean a la derecha.
- **Etiqueta técnica** (`.eyebrow`): 11px, peso 500, `letter-spacing: 0.09em`,
  versalitas. Es la firma tipográfica del panel y aparece en cada cabecera.
- **Antetítulo** (`.antetitulo`, portal): 11px, peso 700, `letter-spacing:
  0.2em`, versalitas en `--web-gold-ink` con una raya de 22px en oro delante.
  Es el «— COTIZACIÓN EN VIVO» de la web; en el portal encabeza cada bloque y
  sustituye a `.eyebrow`.
- Prosa a 65–75ch. Tablas pueden ir más anchas.

## Layout

- **Portal**: ancho completo hasta 1360px. Barra pegajosa en petróleo hondo con
  el menú (*Cierres* y *Tu cuenta*), **banda** de lado a lado con la tienda, el
  horario, el botón *Nuevo cierre* y la tarjeta de la cotización a la derecha, y
  debajo una mesa de dos columnas: el historial con todo el ancho que quepa y la
  tarifa en una columna pegajosa de 360px. Por debajo de 1100px la tarifa baja
  debajo. *Tu cuenta* va en una columna de 760px. Sin sesión, la página se parte
  en dos: el tablón de precios y el acceso.
- **La ventana de cierre** es un `<dialog>` de 1080px como mucho, con aire: el
  cuerpo se desplaza si hace falta y el pie con *Finalizar y enviar* queda fijo.
  En el móvil ocupa la pantalla entera.
- Las superficies del portal llevan la sombra de la web, teñida de petróleo y
  apenas visible: allí se entra a hacer una cosa y hay que ver dónde.
- **Panel**: raíl lateral fijo de 220px sobre `--rail`, barra superior con la
  cotización en vivo, contenido a 1220px máximo, y barra de acción inferior
  cuando hay cambios sin publicar.
- Ritmo de espaciado variado, escala de 4: `4 8 12 16 20 24 32 40 56 72`. El
  mismo relleno en todo es monotonía; los bloques importantes respiran más.
- **Reglas antes que tarjetas.** Las listas y las tablas se separan con líneas
  de 1px, no con cajas apiladas. Nada de tarjetas anidadas.

## Components

Vocabulario único en las dos aplicaciones: mismo botón, mismo campo, mismo
estado. Cada control tiene sus siete estados (normal, hover, foco, activo,
deshabilitado, cargando, error).

- **Botón**: radio 6px, altura 34px (`.small` 28px), primario en acento sólido,
  secundario con borde, `ghost` sin borde. La pulsación baja 1px.
- **Campo**: radio 6px, borde `--line-strong`, foco con anillo de 3px al 22% del
  acento. Los numéricos van a la derecha con cifras tabulares.
- **Panel**: superficie, borde de 1px, radio 10px, sombra mínima; cabecera con
  `.eyebrow` y acciones a la derecha.
- **Marca de estado** (`.marca`): píldora con texto, tono por estado.
- **Tabla** (`.mini`): cabecera en versalitas sobre `--sunken`, filas separadas
  por `--line-soft`, hover de fila, importes a la derecha.
- **Carga**: esqueletos con la forma del contenido, nunca un spinner centrado.
- **Vacío**: enseñan qué es esa pantalla y qué hacer, no dicen «no hay datos».
- **Rejilla editable** (`.ledger .row`, fórmulas): las casillas no se dibujan
  hasta que el ratón entra en la fila o algo recibe el foco. Con ocho columnas
  de recuadros lo que se lee son los recuadros, no las cifras, y aquí las cifras
  son el sujeto. La fila entera reacciona al ratón, así que la afordancia no se
  pierde. En un **modo de edición** puntual —ajustar el lote de un cierre— las
  casillas sí se dibujan desde el principio: ahí el recuadro es la señal de que
  se ha entrado a editar.
- **Matrícula** (`.ref`): referencias, CIF, versiones y demás identificadores van
  en la mono. No son prosa ni son dinero. Cuando una referencia titula una ficha
  (`.panel__title.ref`) deja de ser etiqueta y pasa a tinta plena.
- **La puerta** (portal, sin sesión): el precio del día a la izquierda, el acceso
  a la derecha, una regla entre medias y ninguna tarjeta. El precio es público,
  así que se enseña antes de pedir nada: quien llega, llega a eso.

Lo propio del portal, sacado de la web:

- **Titular** (`.titulo`): Cormorant seminegrita y una frase en `<em>`, en
  cursiva y petróleo (en la banda, en oro claro).
- **Insignia** (`.insignia`): XAU en petróleo, XAG en plata, en la mono. Delante
  del nombre del metal, como en las pestañas de la tabla de la web.
- **Variación** (`.delta`): pastilla con signo y color de mercado.
- **Botones**: esquina de 5px y peso 600. Primario en petróleo con su sombra y
  una flecha (`.flecha`) que se adelanta al pasar el ratón; secundario
  (`.secundario`) con filo dorado. Sobre la banda, el botón es oro macizo.
- **Tabla de la web** (historial): cabecera en petróleo con las versalitas en
  blanco al 72 %, filas con hover en petróleo claro. En la ventana de cierre
  la cabecera es una línea fina, sin fondo: ahí manda el aire.
- **Tarjeta con filo** (cotización, tarifa, ventana): blanca, con 3px de oro
  arriba, como la de «Cotización en vivo» de la portada.
- **Opción** (`.nc-opcion`, `.si-no__op`): una elección grande, sin nada marcado
  de antemano; la elegida se rodea de petróleo.

## Motion

- `--fast: 140ms`, `--base: 200ms`. Nada por encima de 260ms en producto.
- Curva única de salida: `--ease: cubic-bezier(0.16, 1, 0.3, 1)`. Sin rebote.
- Solo se anima lo que comunica: aparición de menú, cambio de sección, latido
  del indicador «en vivo», entrada de una fila nueva. No hay coreografía de
  carga de página.
- Nunca se animan propiedades de layout. Solo `opacity`, `transform`, `color`,
  `background`, `border-color`.
- Todo se apaga bajo `prefers-reduced-motion: reduce`.
