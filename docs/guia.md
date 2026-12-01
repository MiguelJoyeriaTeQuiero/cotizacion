# TQM · Guía del proyecto

La web reúne una portada comercial, un panel administrativo y un portal de clientes. Esta guía describe el código existente y sus límites; las mejoras de la auditoría siguen pendientes salvo cambios posteriores verificados.

**Decisión de lanzamiento:** los cierres no se publican en producción por ahora. El explorador muestra por defecto la API sin sus endpoints y permite cambiar a la vista completa para documentar el trabajo futuro. Filtrar Swagger no desactiva el módulo: su exclusión efectiva del despliegue sigue siendo una tarea separada.

## Abrir y mantener la documentación

```text
npm ci
npm run docs
```

Abre [Swagger local](http://127.0.0.1:3001/docs/). El puerto se puede cambiar con `npm run docs -- --port 3002`. El servidor escucha solo en la máquina local, no carga archivos `.env` y sirve sus recursos desde las dependencias instaladas, sin CDN. El explorador permite buscar operaciones, abrir esquemas, elegir ejemplos y descargar OpenAPI. Las peticiones del navegador son de consulta; no existe un proxy a la API. Las pruebas automáticas invocan los handlers reales exclusivamente en un proceso hijo aislado con datos sintéticos, sin servicios externos.

Con `npm run dev`, la misma documentación también está disponible en `/docs/` dentro del servidor de desarrollo. No se añade a las entradas de compilación ni a `public`, y no se publica con la compilación normal.

Toda la documentación usa tema claro, independiente del tema del sistema: Swagger, ejemplos de código, guías, auditoría y verificación. Comparte el azul petróleo `#0b4b5c`, el dorado `#c9a55a` y los fondos cálidos de la web pública. Las fuentes Plex Sans y Plex Mono se sirven localmente desde los archivos ya incluidos en el proyecto.

| Comando | Función |
|---|---|
| `npm run docs` | Abre servidor documental con vigilancia de archivos y recarga automática |
| `npm run docs:generate` | Regenera los dos JSON OpenAPI y la información del código inventariado |
| `npm run docs:check` | Valida OpenAPI, cobertura, ejemplos, revisión del código y archivos generados |
| `npm run docs:review` | Registra la revisión del contrato frente al código actual; usar después de actualizarlo y comprobarlo |
| `npm run docs:verify` | Ejecuta escenarios sobre handlers reales, compara respuestas con OpenAPI y comprueba compatibilidad |
| `npm run docs:baseline -- --reason "Justificación de la migración revisada"` | Acepta explícitamente una nueva referencia tras revisar consumidores y contratos; nunca se ejecuta automáticamente |
| `npm run test:docs` | Comprueba generación, verificador, detección de cambios y servidor documental |
| `npm run build` | Regenera y comprueba documentación y comportamiento del contrato antes de compilar |

**Actualización automática y revisión:** guardar código o documentación activa la regeneración y recarga cuando está abierto el servidor de desarrollo o `npm run docs`. Un cambio en API, validadores, librerías internas, clientes HTTP, paquetes o configuración relevante se compara con la revisión registrada. Si falta revisar el contrato, Swagger lo indica y la comprobación impide dar la compilación por válida. Añadir un endpoint, método, acción o código de respuesta sin documentarlo también falla. La automatización detecta cambios; una explicación nueva de permisos o de una regla comercial debe escribirse en el contrato. No se oculta esa necesidad confirmando automáticamente las revisiones.

El contrato fuente vive en `docs/api/`: `schemas.mjs` define modelos; `paths.mjs`, operaciones/permisos/errores; `examples.mjs`, datos ficticios; `openapi.mjs`, perfiles. Se escriben allí los cambios. Los archivos `docs/openapi.json` y `docs/openapi.actual.json` son generados y no deben editarse a mano. Las huellas revisadas están en `docs/reviewed-sources.json`; no contienen secretos.

Flujo al cambiar la API:

1. Modificar código, contrato, ejemplos y guía afectados.
2. Ejecutar pruebas del comportamiento, no solo del esquema.
3. Revisar el contrato contra el cambio, ejecutar `npm run docs:review` y luego `npm run docs:check`.
4. Incorporar al mismo cambio los contratos y archivos generados. CI repetirá las comprobaciones sin aprobar revisiones por su cuenta.

Cambios de UI también actualizan el inventario; si cambian un flujo descrito aquí, actualizar su explicación. Un formateo de un archivo protegido también requiere confirmar revisión: el control utiliza huellas del archivo completo para evitar pasar por alto modificaciones.

## Verificación automática del contrato

Abrir [Verificación](/docs/verificacion). Al arrancar `npm run docs` o `npm run dev`, y al guardar un archivo observado, se regenera OpenAPI y se repiten las pruebas. Se agrupan los cambios próximos y solo se ejecuta una verificación automática a la vez por servidor. También se pueden lanzar manualmente con `npm run docs:verify`.

El panel muestra el estado, la hora de ejecución, cuántas comprobaciones pasan o fallan y las operaciones con al menos un escenario de éxito validado. Cada fila permite localizar la operación en Swagger; hay filtros por estado y tipo y descarga del informe JSON. Si los archivos difieren de los comprobados, el informe aparece **desactualizado**. Un informe ausente, ilegible o un timeout nunca se presentan como un resultado correcto.

La suite verifica:

- Estados HTTP, tipos de contenido, campos, tipos y formatos de respuestas reales contra los esquemas OpenAPI. No modifica ni convierte los datos para validarlos.
- Acceso sin sesión, cookie inventada, cookie del rol ajeno, Origin ausente o ajeno, aislamiento de documentos entre clientes y restricciones de expedientes aprobados.
- SEC-01: URL ajena con ruta propia, rutas no canónicas, almacén distinto y referencias antiguas inconsistentes. Usa el SDK real de Blob sobre transporte simulado para comprobar metadatos, confirmación, lectura administrativa y borrado condicional del archivo propio, conservación del ajeno y errores sin borrado automático.
- Registro, credenciales, recuperación secuencial, versiones obsoletas, límites de fórmulas, tamaños de archivos, JSON malformado y cuerpos excesivos recibidos por stream. Los contadores de cuota se preparan en memoria para comprobar su umbral sin repetir hashes de contraseña innecesariamente.
- Al menos un éxito comprobado por operación. Cada acción documentada necesita un escenario, salvo las exclusiones explícitas `demo` y `limites`, vinculadas al trabajo aplazado. Una comprobación de rechazo no demuestra todas las variantes de éxito de una acción.
- Compatibilidad estructural con `docs/api/compatibility-baseline.json`: rutas/métodos/acciones eliminados, cambios de permisos, campos eliminados, cambios de tipos, obligatoriedad y restricciones. Se siguen referencias a esquemas compartidos. Cambios en composiciones o restricciones no clasificables se tratan conservadoramente como pendientes de revisión. Los textos descriptivos y nuevos campos opcionales no bloquean por sí solos.

Las pruebas se definen en `scripts/contracts/cases.mjs`; la comparación y validación son funciones separadas del proceso que ejecuta handlers. El hijo recibe una lista mínima de variables de sistema, sin credenciales, `NODE_OPTIONS`, proxies ni configuración de producción; usa los adaptadores de memoria del proyecto. Se bloquean fetch y conexiones TCP/TLS/HTTP/UDP; un intento de red también falla aunque el handler capture el error. Ningún informe guarda cuerpos, tokens o cookies.

**Límites de cobertura:** no ejecuta `/api/cierres`, su configuración `limites` ni el atajo `demo`. No certifica Redis, Blob, correo, GoldAPI, CDN o transporte Vercel. Blob se simula sin red; no verifica una subida completa contra un almacén real ni su configuración. No cubre todas las carreras, caducidades o ramas de negocio. SEC-01 está corregido en código y cubierto por regresiones locales; el bypass de `req.body` ya preprocesado y los demás hallazgos no corregidos siguen pendientes. La comparación no puede deducir reglas descritas solamente en texto.

`docs/verification.json` es generado e ignorado por Git; CI lo conserva como artefacto, incluso si falla la verificación. `prebuild` vuelve a ejecutar las pruebas y falla cuando el resultado no es correcto; no depende de un informe previo ni de la variable `VERCEL`. El control de revisión documental conserva su excepción existente en Vercel, donde se confía en CI para las huellas de código.

Si una incompatibilidad es deliberada, adaptar y revisar los consumidores, actualizar contrato, ejemplos y escenarios, ejecutar `docs:review` y `docs:check`, y registrar la razón con `docs:baseline -- --reason "…"`. El comando exige documentación válida y pruebas de comportamiento correctas, pero la revisión de los consumidores sigue siendo responsabilidad de quien acepta la migración. Revisar y versionar el diff de la referencia; ejecutar de nuevo `docs:verify`. Generación, vigilancia, `docs:review`, build y CI nunca actualizan esta referencia automáticamente.

## Arquitectura y recorrido de una petición

| Zona | Entrada | Responsabilidad |
|---|---|---|
| Web pública | `/`, `src/App.jsx` | Presentación, contacto, precios y páginas legales por hash |
| Panel | `/admin/`, `src/admin/AdminApp.jsx` | Sesión de personal, fórmulas, escenarios, clientes e histórico |
| Portal | `/portal/`, `src/portal/PortalApp.jsx` | Cuenta del cliente, documentación y seguimiento |
| API | `api/*.js`, `api/admin/`, `api/portal/` | Autenticación, permisos, validación y respuestas |
| Dominio/adaptadores | `api/_lib/` | Cálculo, sesiones, Redis, Blob, mercado, correo y exportación |
| Compartido UI | `src/shared/` | Estilos y utilidades de lotes |

Los componentes llaman a `src/admin/api.js` o `src/portal/api.js`. La cookie viaja con la petición, el handler verifica permisos y entradas, las librerías realizan lecturas/cálculos/escrituras y el resultado se transforma para su destinatario. El navegador no conoce las credenciales de Redis, Blob, GoldAPI o correo.

Tecnologías: React 18, Vite, funciones Node/Vercel, Upstash Redis y Vercel Blob. No hay servidor Express ni base SQL en esta implementación. Vite ejecuta los handlers mediante un adaptador propio solo en desarrollo; `vite preview` sirve la compilación estática y no equivale a un despliegue completo de API.

## Desarrollo local

```text
npm ci
npm run dev
npm test
npm run build
```

La aplicación intenta usar el puerto 3000. Vite puede elegir otro si está ocupado; consultar la dirección mostrada. `npm run dev` arranca Vite con `node --max-http-header-size=1048576` (1 MB de cabeceras, frente a los 16 KB de Node por defecto): el navegador manda a `localhost:3000` las cookies de cualquier otro proyecto abierto en `localhost`, en cualquier puerto, y con muchas de ellas Node rechazaba la petición con 431 antes de llegar a la aplicación. Solo afecta al servidor de desarrollo; la compilación y Vercel no cambian. Además, `npm run dev` aplica las cabeceras de `vercel.json`, salvo HSTS y `X-Frame-Options`, y la política de seguridad (CSP) en modo `Content-Security-Policy-Report-Only`: aplicada tal cual bloquearía el script en línea con el que Vite recarga al guardar. Lo que producción bloquearía sale como aviso en la consola del navegador (en local siempre aparece el de ese script de Vite). Crear `.env.local` a partir de las variables de `.env.example`, usando credenciales del entorno apropiado. No incorporar secretos al repositorio ni usar prefijo `VITE_` para secretos: las variables cliente se exponen al navegador.

Sin Redis y fuera de producción, el proyecto utiliza memoria que desaparece al reiniciar. Si se configuran credenciales Redis, se usa ese Redis incluso desde desarrollo. Por ello, las demos y pruebas deben apuntar a memoria o a un almacén de pruebas separado. El servidor Swagger independiente no inicializa esos servicios.

`npm run credenciales` genera hashes administrativos. `npm run demo` y la acción `demo` del portal son herramientas de desarrollo: pueden crear, cambiar y aprobar una cuenta; no utilizarlas contra datos reales. El alta normal necesita revisión administrativa.

## Configuración

| Variable | Uso actual | Disponibilidad |
|---|---|---|
| `ADMIN_USER`, `ADMIN_PASSWORD` | La cuenta del gerente (el nombre `ADMIN_` es histórico); admite contraseña o formato hash soportado | Necesarios para ese modo en producción |
| `ADMIN_NAME` | Nombre visible | Opcional |
| `ADMIN_USERS` | Lista JSON de cuentas; alternativa al modo anterior. Cada cuenta admite `rol`: `gerente` (por defecto) o `administracion`; un valor desconocido descarta la cuenta, también los antiguos `admin` y `tramitador` | Opcional; el par simple tiene prioridad |
| `ADMINISTRACION_USER`, `ADMINISTRACION_PASSWORD` | Una cuenta con papel `administracion`, junto a cualquiera de los dos modos anteriores; se ignora si el usuario coincide con otra cuenta. Las antiguas `TRAMITADOR_*` ya no se leen | Opcionales |
| `ADMINISTRACION_NAME` | Nombre visible de esa cuenta | Opcional |
| `GOLDAPI_KEY` | Consulta XAU/EUR y XAG/EUR | Necesaria para cotización del proveedor |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Persistencia y sesiones | Necesarias en producción, o alias KV |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Alias de las variables Redis | Alternativa |
| `BLOB_READ_WRITE_TOKEN` | Archivos privados del portal | Necesaria para documentos en Blob |
| `RESEND_API_KEY`, `CORREO_DESDE` | Enlace de recuperación y, en el módulo de cierres aplazado, el resumen de cada solicitud a la tienda (con su PDF) y el aviso a TQM | Opcionales; sin ellos queda la vía asistida y la solicitud se guarda igual |
| `CORREO_AVISOS` | Direcciones de TQM, separadas por comas, que reciben el aviso de cada solicitud de cierre | Opcional; sin ella el aviso queda en el panel |
| `CORREO_RESPONDER` | Dirección a la que van las respuestas de los correos de TQM (recuperación y cierres), porque `CORREO_DESDE` puede no tener buzón | Opcional; el formulario de contacto pone siempre como «responder a» a quien escribe |
| `APP_ORIGIN` | Dirección de la web en los enlaces de los correos (recuperación y cierres). Nunca se toma de la petición: sin ella, `https://www.tequierometales.es` en producción, la de la copia en Preview (`VERCEL_URL`) y `http://localhost:3000` en local | Opcional; para cambiar de dominio o de puerto local |
| `CLIENTE_DEMO` | Preparar cuenta local `correo:contraseña` | Solo desarrollo aislado |
| `CIERRES_HORARIO_FORZADO` | `abierto` o `cerrado`: probar el portal a cualquier hora | Solo desarrollo local; en Vercel se ignora |
| `VERCEL`, `VERCEL_ENV`, `NODE_ENV` | Detección de entorno y comportamiento de cookies/memoria | Proporcionadas por runtime/herramientas |

No se necesita ninguna variable para abrir Swagger. Las URLs internas alternativas del SDK Blob no forman parte de la configuración normal recomendada. El control documental lee nombres/código/huellas de archivos autorizados, nunca `.env` ni contenido de una base de datos.

## Sesiones, permisos y convenciones

| Actor | Cookie | Alcance |
|---|---|---|
| Visitante | Ninguna | Cotizaciones públicas y acciones anónimas de cuenta |
| Personal TQM, papel `gerente` | `tqm_admin` | Todo el panel: fórmulas, historial, escenarios, series, clientes, mensajes de la web, cierres y opciones; sesiones de 12 h absolutas y 45 min de inactividad |
| Personal TQM, papel `administracion` | `tqm_admin` | Solo clientes, mensajes de la web y cierres (con importes, CSV y festivos) y la tarifa sin factores; 403 en fórmulas, historial, escenarios y series. Mismas caducidades |
| Cliente | `tqm_cliente` | Su cuenta y documentos; sesiones de 30 días absolutos y 12 h de inactividad |

Se usa `HttpOnly`, `SameSite=Strict` y `Secure` según el entorno actual. Los tokens aleatorios se guardan por huella.

**Enlaces de los correos (SEC-11).** El enlace para recuperar la contraseña y los de los correos de un cierre se arman con una dirección fija (`origenPublico()` en `api/_lib/http.js`), nunca con el `Origin` o el `Host` de la petición: una petición con la dirección falseada no puede hacer que a una tienda le llegue un correo auténtico con el enlace apuntando a otra web. Una prueba de extremo a extremo lo comprueba con Host y Origin falsos. La comprobación de origen de las peticiones que cambian datos sigue comparando el host que entrega Vercel; en otra plataforma habría que revisarla.

**Intentos de acceso.** Panel y portal tienen dos frenos en 15 minutos: 20 fallos por IP y 10 por cuenta (por huella del usuario o del correo, también si no existe, para no revelar cuáles existen). Con 10 fallos la cuenta no admite contraseña durante 15 minutos aunque llegue la buena; en el portal, «He olvidado la contraseña» sigue funcionando. Entrar bien solo pone a cero el contador de la propia cuenta, nunca el de la IP, para que alternar una cuenta propia no deje probar contraseñas de otra. El contador nace ya con su caducidad, en un solo paso. Si toda la oficina sale por la misma IP, 20 fallos entre todos en 15 minutos la frenan.

**Cerrar sesiones del panel.** Cada cuenta tiene una generación (`tqm:admin:generacion:USUARIO`) que cada sesión apunta al abrirse; si sube, las sesiones anteriores dejan de valer en su siguiente petición. Sube con «Cerrar todas mis sesiones» (menú de usuario; `POST /api/admin/logout` con `{ "todas": true }`) y la primera vez que se entra con una contraseña distinta de la anterior: cambiarla es cambiar la variable de Vercel y volver a publicar, y al entrar con la nueva se cierra lo que siguiera abierto con la vieja. Para detectarlo se guarda una huella scrypt con sal (`tqm:admin:huella:USUARIO`), nunca la contraseña. Hasta ese primer acceso, o hasta pulsar el botón, las sesiones abiertas con la anterior siguen valiendo. En el portal, cambiar la contraseña ya cerraba las sesiones abiertas.

**Turnos en las fichas.** Cada cambio de una ficha de cliente (alta, documentos, envío, decisiones, límites, códigos, contraseña) se aplica con el turno de esa ficha (`tqm:clientes:turno:ID`) y sobre lo último guardado, y la lista del panel se escribe con su propio turno: dos altas o dos documentos a la vez se quedan los dos, y una comprobación (editable, tope de 10 documentos, no aprobada) se repite con la ficha al día. Si el turno sigue ocupado tras unos segundos, 409 con `codigo=ocupado`. El correo y el CIF se reservan de forma única antes de crear la ficha: de dos altas a la vez con el mismo correo entra una. Las peticiones que modifican estado requieren `Origin` aceptado. No hay OAuth, JWT Bearer, segundo factor ni API key pública de TQM. La cabecera `X-TQM-Portal: 1` selecciona la identidad del cliente en cierres cuando coexisten ambas cookies; no otorga permisos.

El papel del personal se lee de la configuración en cada petición, no de la sesión: cambiarlo o retirarlo vale desde la siguiente, sin cerrar sesión. El panel solo le enseña a administración las secciones Cierres y Clientes: ni Resumen, Fórmulas, Simulador, Escenarios, Historial y Evolución, ni Opciones. Los avisos de cierres (sonido y aviso del navegador) están en la propia sección de Cierres, para las dos cuentas. Ocultar secciones es comodidad: la barrera es el 403 del servidor, y en el contrato esas operaciones llevan `x-roles: [gerente]`. Opciones no tiene endpoint propio: sus preferencias son del navegador y sus ajustes de la web se publican con las fórmulas.

Swagger documenta cookies como esquemas de seguridad, pero un campo de autorización no puede escribir una cookie HttpOnly. Los clientes HTTP de pruebas deben conservar `Set-Cookie` y reenviar la cookie; los navegadores lo hacen desde una sesión real en el mismo origen. Referencia: [autenticación por cookies en Swagger](https://swagger.io/docs/specification/v3_0/authentication/cookie-authentication/).

Respuestas normalmente JSON, con errores `{ "error": "mensaje", "details": ["detalle"] }`. `details` es opcional. Los límites pueden añadir `retryAfter` al JSON; no se garantiza una cabecera homónima. Los handlers no centralizan todos los errores inesperados: la plataforma puede producir un 500 no JSON. Estado inexistente y servicio caído pueden confundirse en algunas lecturas; consultar auditoría.

El cuerpo JSON tiene límite por endpoint, también cuando la plataforma ya lo ha leído. Una cookie mal codificada, aunque sea de otro proyecto en el mismo dominio (pasa en `localhost`), se ignora en vez de hacer fallar la petición.

Unidades: fixing en EUR/onza; precio en EUR/gramo; peso en gramos. Fechas de negocio en ISO 8601, y muestras/recepción/cambio de credenciales en milisegundos Unix. No confundir la hora de recepción con la hora original del proveedor.

## Precios, fórmulas, escenarios e histórico

La fórmula actual es `max(0, (ley / 1000) × fixing × f1 × f2 / divisor + f3)`. El endpoint público entrega el resultado, no los factores. El panel sí recibe fórmulas completas. Divisor permitido: 1–1000; pureza: 1–1000; f1/f2: 0,01–2; f3: −100–100 EUR/g. Cada metal admite 1–24 leyes.

Cada ley lleva dos marcas: `enWeb` (sale en `/api/prices` y en la tabla de la web) y `enCierre` (se puede cerrar desde el portal). Sin marca valen las dos `true`, así que las tablas guardadas antes de que existieran no cambian. Los valores de partida incluyen 21k (875 ‰) y 8k (333,3 ‰) con `enWeb: false`: se compran pero no se anuncian. Sus factores son provisionales y hay que revisarlos en el panel. En producción las fórmulas viven en Redis y no se tocan solas: el 21k y el 8k se añaden desde Fórmulas (con «Añadir ley», colocándolos en su sitio con las flechas, porque el orden de la tabla es el orden en que salen) y se les apaga «Web». El panel lee la tarifa completa, con todas las leyes y sus marcas, en `GET /api/cierres?vista=tarifa`; la gráfica de evolución guarda también las leyes que no se anuncian.

El refresco de mercado se configura entre 30 y 86.400 segundos; por defecto 60. No es una tarea programada: GoldAPI se consulta cuando llega una petición de precios (web, portal o cierre) y la cotización guardada es más antigua que esa frecuencia; sin visitas no se consulta. GoldAPI tiene un timeout de seis segundos y oro/plata se solicitan en paralelo. Redis conserva último mercado con fecha. Solo consulta una petición a la vez (un turno en Redis); las que llegan mientras tanto reciben la caché, que se da por vigente si no supera la frecuencia en más de 10 segundos. Ante fallo se devuelve último dato o fixing de emergencia con `stale=true`, y no se reintenta hasta pasados `min(refreshSeconds, 60)` segundos.

La CDN guarda `/api/prices` lo que le queda de vida a la cotización, con un máximo de 30 segundos (5 si el dato está retrasado), y sin `stale-while-revalidate`: nunca sirve una cotización que Redis ya ha renovado, y un cambio de fórmulas tarda como mucho 30 segundos en llegar a la CDN. La web y el portal vuelven a pedir la tarifa en cuanto caduca la cotización recibida (`fetchedAt` + frecuencia, más 2–5 segundos de margen repartidos al azar), con un máximo de 10 minutos entre peticiones; con la pestaña oculta no piden y, si venció mientras tanto, piden al volver. Con una frecuencia de un minuto y la pestaña a la vista, el precio cambia cada minuto. La web ya no aplica la oscilación sintética de ±0,5 % que mostraba entre peticiones, y su «Actualizado» es la hora de la cotización; el sparkline de la tarjeta de portada todavía arranca con una serie inventada, así que INT-08 sigue abierto en esa parte.

Publicar guarda una nueva versión y una entrada de histórico. expectedVersion es opcional y todavía no protege atómicamente frente a dos publicaciones. Hay hasta 50 publicaciones, 12 escenarios y 1.000 muestras históricas con intervalo mínimo previsto de una hora. Los escenarios no publican automáticamente; se cargan y se publican mediante fórmulas. Un escenario nuevo al superar 12 elimina de la lista el más antiguo. Las series ofrecen ventanas de 7/30/90 días y reducen la respuesta a 240 puntos.

Con `fecha=AAAA-MM-DD`, `GET /api/admin/series` devuelve la **media del día** que usa el simulador: la media aritmética de lo que se publicó ese día de 7:00 a 17:00 en hora de Canarias —la misma ventana que el horario de cierres, calculada en `horario.js`—, con mínimo, máximo y número de registros de la cotización y del EUR/g de cada ley. No pondera por tiempo: como solo se apunta una muestra cuando alguien pide precios, si faltan horas sin visitas pesan más las que tienen registro. Cada muestra nueva se suma también a un resumen diario (`tqm:prices:dia:AAAA-MM-DD`, con sumas, mínimo y máximo de las ventanas 7–17 y día entero), que no caduca; así la media sigue disponible cuando las 1.000 muestras se recortan. Mientras las muestras tengan el día entero se calcula con ellas y, después, con el resumen. La primera lectura de la serie resume una sola vez los días que las muestras ya tenían enteros (`tqm:prices:dias:relleno` marca que se ha hecho). Los días anteriores a que existieran las muestras no tienen media. Fines de semana y festivos se calculan igual y se marcan con `laborable=false`. Una fecha mal formada, inexistente, anterior a 2020 o posterior a hoy devuelve 400.

En el simulador, con un día pasado, la base es esa media: la columna del día es lo publicado de verdad, y el simulado le suma lo que movería la variación con las fórmulas del borrador, de modo que con 0 % coincide con el precio de ese día. Con gramos, los importes se calculan como en un cierre: EUR/g redondeado a 2 decimales en oro y 3 en plata, y después por los gramos, a céntimos. Hoy sigue usando la cotización en directo y enseña aparte la media que lleva el día.

## Alta, revisión y documentación de clientes

1. `alta`: valida empresa, contacto, titular con su cargo, titular real, declaración de cargo público, cobro, contraseña y dos aceptaciones separadas (condiciones y privacidad, cada una con versión, fecha e IP). Crea expediente pendiente con `enviadoEn=null` y abre sesión.
2. El cliente sube documentos. En Blob: autorizar token → SDK sube archivo → confirmar referencia. En memoria: enviar JSON base64.
3. `enviar`: exige al menos un documento y expediente no aprobado; registra envío y estado pendiente.
4. El administrador aprueba, rechaza o pide documentación. Estas dos últimas decisiones necesitan nota visible para el cliente.
5. Recuperación: `olvide` devuelve respuesta genérica; correo si está configurado o código emitido por personal tras verificar identidad. `restablecer` consume código, cambia contraseña y abre sesión. El código es de un solo uso de verdad (de dos peticiones a la vez con el mismo, solo sigue la que consigue borrarlo), **solo vale el último** que se pidió o generó TQM, y ninguno anterior a un cambio de contraseña.

Estados: pendiente, documentacion, aprobado y rechazado. El código actual permite editar documentos siempre que no esté aprobado, incluso en estado rechazado. El índice administrativo incluye borradores todavía no enviados. Son comportamientos actuales que difieren de algunas notas históricas del producto.

Archivos: PDF, JPEG, PNG y WEBP; 8 MiB por objeto Blob, 2,5 MiB en memoria, máximo 10 documentos asociados. No hay límite agregado efectivo de 40 MB ni cupo atómico de subidas pendientes. La firma inicial se comprueba; esto no equivale a análisis estructural o antimalware. El propietario no recibe las URL privadas en la vista de su expediente. Personal accede al contenido por `GET /api/admin/clientes?id=...&doc=...`, con respuesta aislada mediante CSP/sandbox.

**Propiedad de documentos (SEC-01, corregido en código):** las rutas deben ser `clientes/{id autenticado}/{archivo}`, con un único nombre ASCII formado por letras, números, punto, guion o guion bajo; se rechazan `.` y `..`, subcarpetas y codificaciones alternativas. El portal ya genera nombres compatibles. El token de subida dura diez minutos, añade un sufijo aleatorio y prohíbe sobrescribir. La confirmación exige URL HTTPS privada canónica, sin credenciales, puerto explícito, consulta ni fragmento; debe coincidir exactamente con la ruta y con los metadatos del objeto en el almacén configurado. El servidor consulta por ruta, nunca descarga la URL aportada como destino libre, y guarda la referencia verificada. No se introduce una reserva de subidas: esa cuota sigue pendiente en SEC-09.

Una referencia ajena o inconsistente devuelve 403 al confirmar/borrar; una ruta inválida al pedir token, 400. Un archivo no verificable o contenido inválido devuelve 422 al confirmar **sin borrarlo automáticamente**. La lectura administrativa revalida el cliente del expediente y devuelve 404 si la referencia es inconsistente. Esto protege también frente a referencias antiguas contaminadas, que requieren revisión y no se reasignan automáticamente.

El borrado comprueba de nuevo los metadatos y usa la versión ETag obtenida. Si falla, falta el objeto o cambia de versión, devuelve 503 y mantiene la referencia para reintentar. Las subidas abandonadas, limpieza de huérfanos y concurrencia del expediente siguen pendientes; no se afirma atomicidad entre Blob y el guardado del cliente. Referencia del SDK: [metadatos y borrado condicional de Blob](https://vercel.com/docs/vercel-blob/using-blob-sdk).

**Datos de prevención del blanqueo.** Titular real: o la casilla «ninguna persona supera el 25 %», o de una a cuatro personas con nombre, DNI/NIE y una participación de más del 25 % hasta el 100 %. Cargo público: sí o no, y si es sí, qué cargo y quién. Opcionales: dirección de la tienda (si no es la fiscal), nº de registro de la actividad de compraventa de metales y un correo para los resúmenes de cierre. Los expedientes anteriores no traen estos datos: el portal y el panel los enseñan como «sin indicar» y el panel los marca para pedirlos con «Pedir documentación». La lista definitiva de datos la valida la asesoría; el circuito no depende de un campo concreto.

CIF, DNI, teléfono e IBAN se comprueban por formato, no por existencia ni dígitos de control completos. Los textos se limpian/truncan según campo. El modelo de entrada documenta formas normales; algunas conversiones permisivas del código no son una recomendación para nuevos clientes.

## Formulario de contacto de la web

«Envíanos un mensaje» (`src/components/Contact.jsx`) manda `POST /api/portal/cuenta` con `accion=contacto`, sin sesión. Va en esa ruta porque el proyecto está en el tope de funciones del plan de Vercel.

1. **Comprobaciones.** Nombre (2–80), teléfono (6 a 15 cifras; se admiten espacios y guiones), correo, mensaje opcional de hasta 2.000 caracteres y la **casilla obligatoria** de la política de privacidad (`privacidad=true`). El destino tiene que ser uno de los buzones publicados en `src/contactInfo.js` (`contabilidad@`, `herramientas@`): si no, el formulario serviría para mandar correo a cualquiera. Un campo trampa oculto (`web`) relleno recibe 200 sin que se guarde ni se mande nada. Freno: 5 mensajes válidos por hora e IP (`tqm:rl:portal:contacto:IP`).
2. **Se guarda** en `tqm:mensaje:ID` con la versión, fecha e IP de la aceptación, y un resumen en la lista `tqm:mensajes:lista`, escrita por turnos (`tqm:mensajes:turno:*`). Cada mensaje **caduca solo a los 183 días** (6 meses): la caducidad la pone Redis en la clave, y la lista descarta lo caducado al leerla y al escribirla. Marcarlo como atendido no le alarga la vida.
3. **Se manda por correo** al buzón elegido, en texto plano, con «responder a» la persona que escribe, así que contestar desde el correo le llega a ella. Se espera al proveedor 8 s como mucho; el resultado queda apuntado en el mensaje.
4. **Respuesta.** 200 si se ha guardado o se ha mandado (sin proveedor de correo, queda solo en el panel y el panel lo dice). Si fallan las dos cosas, 503 con el teléfono y el correo de la empresa. El formulario dice lo que ha pasado y, si falla, conserva lo escrito.

En el panel, **Mensajes** (gerente y administración) lista los de los últimos 6 meses con filtros Pendientes, Todos y Atendidos y un contador en el menú que se renueva cada minuto. Al abrir uno se ve el texto entero, si salió el correo, cuándo se aceptó la privacidad (sin la IP) y quién lo marcó como atendido; desde ahí se responde por correo o se llama. `GET /api/admin/clientes?vista=mensajes`, `?mensaje=ID` y `PUT` con `accion=mensaje`.

El texto de la política de privacidad sobre estos mensajes (finalidad, plazo de 6 meses, derechos) lo debe revisar la asesoría; el código no depende de él.

## Cierres: documentados para más adelante

Esta funcionalidad no forma parte de la salida actual. La vista completa de Swagger conserva GET/POST/PUT/DELETE de `/api/cierres`, sus cuerpos y permisos para trabajar en el futuro.

El cliente aprobado abre «Nuevo cierre», pone los gramos de cada ley y elige la modalidad: **cerrar metal** o **pedir adelanto** (las dos fijan el EUR/g; el adelanto pide además cobrar antes, y las condiciones se hablan por teléfono). TQM ajusta, confirma o rechaza las pendientes y puede **anular un cierre ya confirmado**, con motivo que lee la tienda, si hubo un error. La tienda no puede anular: si se arrepiente, llama y TQM rechaza la solicitud. Estados: pendiente, confirmado, rechazado y anulado. **La reserva de precio no caduca:** vale hasta que TQM decide, por política de la casa; no hay revalorización. Las solicitudes anteriores a la modalidad se devuelven como cierre, y las anuladas por la tienda antes de este cambio siguen diciéndolo.

**Referencias.** `CIE`, el año en dos cifras (de Canarias), un número que corre todo el año y una `w` final que indica que el cierre viene de la web: `CIE26-1w`, `CIE26-2w`… En 2027 empieza `CIE27-1w`. El contador (`tqm:cierres:serie:AAAA`) no caduca y el cierre se guarda solo si la referencia está libre; si estuviera ocupada (por ejemplo, porque se perdió el contador), se pone al día con el número más alto usado ese año y sigue. Los cierres de las pruebas de antes, con referencias como `TQM-1709-0001`, se quedan fuera: no se listan ni se pueden abrir, descargar ni decidir (404), aunque se sepa su referencia. Siguen en el almacén, sin que nada los lea.

**Turnos.** Cada acción del personal sobre un cierre (ajustar, confirmar, rechazar, anular) se hace con el turno de ese cierre puesto (`tqm:cierres:turno:REF`, 10 s como mucho) y sobre lo último guardado: si dos personas actúan a la vez, la segunda ve lo que hizo la primera y recibe 409; si el turno sigue ocupado tras unos 3 s, 409 con `codigo=ocupado` y no se toca nada. Las listas también se escriben por turnos, para que dos solicitudes simultáneas no se pisen.

**Listas.** Hay tres, y ninguna se recorta: todas las pendientes (`tqm:cierres:pendientes`), lo pedido en cada mes (`tqm:cierres:mes:AAAA-MM`, con `tqm:cierres:meses`) y lo de cada tienda (`tqm:cierres:cliente:ID`). El panel ve siempre todas las pendientes, sean del mes que sean, y el histórico del mes elegido; la tienda, todo lo suyo; el tope de 10 pendientes se cuenta sobre su lista. La lista antigua de los 300 últimos (`tqm:cierres:indice`, con los cierres TQM-… de las pruebas de antes) no se pasa a las nuevas ni se lee: el sistema nuevo empieza de cero.

**Fórmulas de respaldo.** Si no se pueden leer las fórmulas publicadas, se calcula con las de respaldo (como antes) y se avisa: `formulasRespaldo: true` en `/api/prices` y en la tarifa, un aviso junto a la tabla de la web («Precios orientativos…»), en el portal y en la ventana de cierre, y en el panel (Resumen y Fórmulas, que pide no publicar encima). Las tiendas pueden pedir igualmente: el cierre queda marcado (solo lo ve el personal, en la bandeja, la ficha y el correo a TQM) para revisar el precio al confirmar. Sin nada publicado todavía se usan las de partida sin aviso.

**Lo que ve la tienda.** Solo gramos y EUR/g: ni importes ni totales, en la ventana, el historial, el correo ni el PDF. La API no los envía al rol cliente (listado, detalle y lo pedido antes de un ajuste); el personal los sigue viendo. El PDF de la tienda va sin importes y el del personal con ellos, los dos con las horas en Canarias. CSV/ERP solo personal.

**Interruptor.** Por encima del horario, el gerente activa o desactiva que las tiendas pidan cierres, desde Opciones en el panel (`PUT /api/cierres` con `accion=interruptor` y `activos` booleano; la cuenta de administración recibe 403). Se guarda en `tqm:cierres:interruptor` con quién y cuándo, y vale al instante. **Nace apagado**: si no se ha tocado nunca, o no se puede leer, los cierres están desactivados, así que publicar el código no los abre. Apagado, el horario sale con `activos=false`, `abierto=false` y `motivo=desactivados` (sin próxima apertura), la creación responde 409 con `codigo=cierres-desactivados` y un texto para que llamen, también con `CIERRES_HORARIO_FORZADO=abierto`, y el portal lo dice y apaga el botón. Lo pendiente se puede seguir confirmando, rechazando o ajustando, y la bandeja enseña un aviso mientras estén apagados. Es el bloqueo real del módulo aplazado: la marca de Swagger no bloquea nada.

**Horario.** Las solicitudes se aceptan de lunes a viernes, de 7:00 a 17:00, hora de Canarias (`Atlantic/Canary`, con su cambio de hora), salvo los festivos de la lista que lleva el panel (`PUT /api/cierres` con `accion=festivos`, hasta 80 fechas). Fuera de horario la creación responde 409 con `codigo=fuera-de-horario`, el texto de la próxima apertura y el horario. Lo decide el servidor; el portal solo lo enseña y apaga el botón. Consultar, descargar, anular y las acciones del personal no tienen horario. En local, `CIERRES_HORARIO_FORZADO` permite probar a cualquier hora; en Vercel se ignora.

**Tarifa del portal.** Con la cuenta aprobada, el portal no lee `/api/prices` sino `GET /api/cierres?vista=tarifa`: las leyes con `enCierre` (también las que no se anuncian, como 21k y 8k) y el horario. Un cliente sin aprobar recibe 403. Las leyes con `enCierre: false` no se pueden pedir (422).

**Correos.** Al crear la solicitud, si hay proveedor, salen dos a la vez (cada uno con 4,5 s como mucho, dentro de los 10 s de la función): a la tienda, el resumen con el PDF sin importes, a `contacto.emailCierres` o, si no hay, a `contacto.email`; a TQM (`CORREO_AVISOS`), el aviso con importes, teléfonos y la hora de caducidad de la reserva. No hay más correos: tras la decisión, TQM llama. Un fallo de envío no deshace la solicitud; el portal le dice a la tienda si le llegó y el panel guarda el resultado de cada uno. En el panel, una franja avisa en todas las secciones mientras haya pendientes, el título de la pestaña lleva el contador y, si se activa en la sección de Cierres, suena y sale una notificación del navegador al entrar uno nuevo.

**Exportaciones.** El CSV antepone un apóstrofo a cualquier texto que empiece por `=`, `+`, `-` o `@` (o un tabulador o retorno), para que Excel no lo ejecute como fórmula; los números no cambian. El PDF sigue en otra hoja si el lote no cabe: cada hoja repite la referencia y la cabecera de la tabla, y lleva el pie con «Página X de N»; las notas largas se parten en renglones. Dice si el cierre está pendiente, rechazado o anulado (con el motivo).

Límites actuales: 24 líneas, 100.000 g por línea y diez solicitudes pendientes por tienda. `porCierre` es informativo en esta implementación; la ficha ya no tiene minutos de reserva (un `reservaMinutos` recibido se ignora). Oro se redondea a dos decimales por gramo, plata a tres y los importes de línea a céntimos; la ventana enseña el EUR/g con esos mismos decimales y la confirmación, el que fija el servidor. **Comportamientos aceptados**, que no son fallos pendientes: el redondeo del resumen del portal puede diferir del servidor (INT-07; la tienda no ve importes), un peso positivo muy pequeño se guarda redondeado a 3 decimales (INT-13) y un ajuste se valora con las fórmulas actuales sobre el fixing congelado (INT-06). No considerar la existencia de Swagger como validación de este flujo para producción.

## Persistencia e integraciones

| Grupo Redis | Datos |
|---|---|
| `tqm:formulas`, `tqm:formulas:history`, `tqm:formulas:scenarios` | Publicación vigente, histórico y borradores |
| `tqm:prices:cache`, `tqm:prices:series`, `tqm:prices:dia:*`, `tqm:prices:dias:relleno` | Mercado, muestras, resumen de cada día y la marca del relleno inicial |
| `tqm:session:*`, `tqm:rl:*`, `tqm:admin:generacion:*`, `tqm:admin:huella:*` | Sesiones administrativas, contadores de intentos y lo necesario para cerrar todas las sesiones de una cuenta |
| `tqm:clientes:turno:*` | Turnos de las fichas y de la lista de clientes |
| `tqm:cliente:*` | Expedientes, índice, búsquedas email/CIF, sesiones y códigos de recuperación |
| `tqm:doc:*` | Base64 del adaptador de documentos local |
| `tqm:mensaje:*`, `tqm:mensajes:*` | Mensajes del formulario de contacto (cada uno caduca a los 183 días), su lista y sus turnos |
| `tqm:cierre:*`, `tqm:cierres:*` | Registros, contador anual de referencias, turnos, listas (pendientes, por mes y por tienda) y festivos (`tqm:cierres:festivos`) del módulo aplazado |

Las escrituras actuales no forman una transacción global. Las listas de clientes, de cierres y de mensajes se escriben por turnos. Blob contiene documentos privados y Redis sus referencias. Resend se usa para la recuperación, para los mensajes del formulario de contacto y, en el módulo de cierres aplazado, para el resumen a la tienda y el aviso a TQM.

## Compilación y despliegue

Vite genera tres entradas en `dist`: portada, administración y portal. Vercel sirve archivos y funciones de `api`, con rewrites para `/admin` y `/portal`, límites de función y cabeceras en `vercel.json`. Swagger es una herramienta local separada y sus recursos no se incorporan a `dist`.

**No indexar.** Por decisión del negocio, la web no debe salir en los buscadores. Lo dicen la cabecera `X-Robots-Tag: noindex, nofollow` en todas las rutas (la primera regla de `vercel.json`, la misma que ya había en producción) y la etiqueta `<meta name="robots" content="noindex, nofollow">` de `index.html`. `robots.txt` deja rastrear a propósito y no anuncia el sitemap: si bloqueara el rastreo, el buscador no llegaría a leer el «no indexar». Una prueba de `npm test` avisa si alguna de las tres cosas cambia. El panel y el portal llevan además su propia cabecera más estricta.

**Marcos.** La web pública solo se deja meter en un marco desde su propio dominio (`Content-Security-Policy: frame-ancestors 'self'` en todo lo que no es `/admin`, `/portal` ni `/api`); el panel y el portal siguen con `frame-ancestors 'none'` y `X-Frame-Options: DENY`. Así el Resumen del panel, que es la web entera («La web ahora»), puede enseñarla y otra web no puede meterla en un marco suyo. La web la carga con `/?vista=panel`, y solo si de verdad está dentro de una página del mismo dominio se comporta como vista previa (`src/vistaPrevia.js`): sin banner de cookies, sin enviar el formulario de contacto y abriendo en otra pestaña los enlaces que salen de la portada. Cada carga pide `/api/prices` como una visita normal. Una prueba de `npm test` comprueba estas reglas en `vercel.json`, y `npm run dev` también las aplica (la CSP, en modo solo avisar).

El proyecto está en el tope de 12 funciones del plan Hobby de Vercel: la tarifa del portal, el horario y los festivos van como vistas y acciones de `/api/cierres` en lugar de archivos nuevos en `api/`. Añadir una función más exige plan Pro o agrupar rutas.

Antes de publicar: comprobar alcance real sin cierres, configurar servicios aislados por entorno, resolver bloqueantes de las funciones publicadas y ejecutar pruebas con las cabeceras reales. La CSP del portal permite la API de subida del SDK de Blob instalado (`https://vercel.com/api/blob/`), y una prueba de `npm test` comprueba que siga siendo así si se actualiza la librería. En producción sigue la CSP anterior, que la bloquea, hasta que se publique este cambio. El build correcto no comprueba una subida real ni los permisos del proveedor: eso se prueba con un almacén Blob de pruebas, nunca con el de producción.

La compilación incorpora automáticamente generación y control de documentación. El flujo CI comprueba instalación reproducible, contrato, pruebas documentales, pruebas existentes y compilación. Un cambio de API sin revisión documental bloquea el flujo; aprobarlo es una revisión del contrato, no una certificación de seguridad del código.

## Pruebas, auditoría y mantenimiento

Las suites existentes viven en `scripts/pruebas`: unidad, endpoints, memoria, cierres y clave. El diagnóstico adicional de auditoría está separado y comprueba la presencia de fallos; **no es una suite que deba seguir pasando cuando se corrigen**. Los tests documentales incluyen generación, cobertura y pruebas del verificador; los escenarios del contrato comprueban respuestas y permisos concretos. No reemplazan pruebas adicionales de concurrencia ni pruebas con servicios reales aislados.

Consultar [auditoría del 17/09/2026](/docs/auditoria): 42 puntos de seguridad, integridad, rendimiento y mantenibilidad, con el alcance de cierres actualizado. Prioridades actuales: documentos/cuentas si se publican, expedientes/fórmulas consistentes, precios reales, contacto operativo y bloqueo efectivo del módulo aplazado.

La dirección recomendada es un núcleo de funciones puras para validación/cálculo/transiciones, con repositorios, reloj, correo y mercado como dependencias explícitas; tipos de resultados y operaciones atómicas en persistencia. Esta separación es una propuesta de evolución, no una arquitectura ya implantada por esta documentación.

## Documentos de referencia y fuentes

- [Producto](/docs/producto), [panel](/docs/panel), [portal](/docs/portal) y [diseño](/docs/diseno): notas existentes. Pueden contener planes o afirmaciones anteriores; contrastar con el contrato, esta guía y la auditoría.
- [OpenAPI 3.0.3](https://spec.openapis.org/oas/v3.0.3.html): formato del contrato exportado.
- [Configuración oficial de Swagger UI](https://swagger.io/docs/open-source-tools/swagger-ui/usage/configuration/): explorador sin ejecución y validación remota desactivada.
- [Cookies en Swagger](https://swagger.io/docs/specification/v3_0/authentication/cookie-authentication/): limitaciones del navegador con autenticación por cookies.

Los ejemplos, nombres, teléfonos, correos y documentos del contrato son ficticios. La documentación se obtiene del repositorio, sin consultar ni copiar datos de clientes.
