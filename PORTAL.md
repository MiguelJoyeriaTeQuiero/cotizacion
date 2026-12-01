# Portal de clientes — Fase 1

Diseño de la primera fase: **alta con revisión** y **solicitud de cierre**. El
cliente se registra en la web, TQM revisa la documentación y aprueba, y a partir
de ahí la tienda monta su lote y pide el cierre. **Lo confirma siempre una
persona de TQM**, con un clic, desde el panel.

En esta fase no hay autoservicio: nadie compromete un precio sin que alguien de
la casa lo confirme. Lo que sí desaparece es dictar gramos por teléfono y
teclearlos a mano.

El pago y la facturación no se tocan: siguen en el ERP, como hasta ahora.

> **Estado.** La Fase 1 está construida y probada de punta a punta: alta con
> revisión, documentos en Vercel Blob, y solicitud de cierre con su bandeja de
> confirmación. Encima va la ventana de cierre de una sola pantalla —los gramos
> de cada ley, el precio por gramo y cerrar o pedir adelanto—, el horario de
> 7:00 a 17:00 y los correos. Los cierres siguen **aplazados para producción**:
> el código está, pero no se publican hasta resolver lo que señala la guía.

---

## 1. El alta

### Qué se le pide

Datos de la empresa, de contacto y documentación. La lista definitiva de
documentos la fija la asesoría —la compraventa de metales preciosos tiene sus
obligaciones de identificación del cliente—; lo que sigue es la estructura, y
los campos concretos se ajustan sin tocar el resto del circuito.

| Bloque | Campos |
|---|---|
| Empresa | Razón social, CIF, nombre comercial, dirección fiscal, epígrafe de IAE; dirección de la tienda si no es la fiscal y nº de registro de la actividad, los dos opcionales |
| Contacto | Persona de contacto, teléfono, correo, teléfono de la tienda y, si se quiere, otro correo para los resúmenes de cierre |
| Quién firma | Administrador o apoderado, su DNI y su cargo (administrador único, solidario, mancomunado, consejero delegado o apoderado) |
| Titular real | Las personas con más del 25 % de la empresa —nombre, DNI y porcentaje, hasta cuatro— o la casilla de que nadie lo supera |
| Cargo público | Si alguna de esas personas, o el administrador, tiene o ha tenido un cargo público relevante; si es que sí, cuál |
| Cobro | IBAN (solo para preparar el pago en el ERP; el portal no mueve dinero) |
| Documentos | Hasta 10 archivos |
| Condiciones y privacidad | Dos aceptaciones separadas, cada una con su versión, fecha, hora e IP |

El titular real y el cargo público son lo que pide la prevención del blanqueo a
quien compra metales preciosos. Las tiendas que se dieron de alta antes no los
tienen: el portal los enseña como «sin indicar» y el panel los marca para
pedirlos con *Pedir documentación*.

### Los documentos

- **Hasta 10 archivos** por solicitud.
- **PDF, JPG, PNG y WEBP.** Las fotos hechas con el móvil valen: es lo que va a
  pasar la mitad de las veces.
- **8 MB por archivo**, 40 MB en total. Las imágenes grandes se reducen en el
  navegador antes de subirlas, así que una foto de 12 megapíxeles no obliga a
  nadie a esperar.
- Se suben **de una en una y con barra de progreso**, no todas de golpe al
  enviar el formulario: si falla una, no se pierde el resto.
- Cada archivo se puede **renombrar con una etiqueta** (*«CIF»*, *«DNI
  administrador»*, *«Certificado bancario»*) y quitar antes de enviar.
- Se comprueba el **tipo real del archivo** leyendo su cabecera en el servidor,
  no la extensión ni lo que declare el navegador. Un `.pdf` que por dentro no
  empieza por `%PDF` se rechaza.
- Los archivos **no son públicos**. Solo se abren desde el panel, con sesión de
  TQM; no hay ninguna URL que se pueda pasar por ahí.

### Los estados

```
pendiente ──► aprobado
    │  ▲
    │  └── documentación pedida (el cliente añade y vuelve a enviar)
    └────► rechazado (con motivo)
```

El cliente **puede entrar desde el minuto uno**, aunque esté pendiente: ve en
qué estado está su solicitud y, si le piden documentación, la añade ahí mismo.
Lo que cambia al aprobar no es el acceso, es lo que puede hacer dentro.

No hace falta correo de activación ni de aviso: el estado se ve al entrar.

### La cola de revisión, en el panel

Una sección nueva —**Clientes**— con las altas pendientes arriba y su
antigüedad, para que ninguna se quede olvidada. La ficha muestra los datos, los
documentos (se abren en el propio panel) y tres acciones:

- **Aprobar**, asignando de paso el límite por cierre a partir del cual habrá
  que mirar la operación con más calma.
- **Pedir documentación**, con una nota que el cliente lee tal cual.
- **Rechazar**, con motivo.

Todo queda registrado: quién aprobó, cuándo y desde dónde.

---

## 2. La solicitud de cierre

### Lo que ve el cliente

El panel de la tienda tiene dos sitios, en la barra de arriba: **Cierres**, que
es a lo que se viene, y **Tu cuenta**, con sus datos y la documentación.

En *Cierres*, la banda dice si ahora se puede cerrar («Cierres abiertos hasta las
17:00 · hora de Canarias», o cuándo se abre), el botón **Nuevo cierre** y la
cotización del 18k. Debajo, el historial de sus cierres y, al lado, la tarifa
de hoy por ley, con el 21k y el 8k, que la web no anuncia.

**Nuevo cierre** abre una ventana encima del panel —a pantalla completa en el
móvil— con dos tablas, oro y plata, en este orden:

- Oro: 24k, 22k, 21,6k, 21k, 18k, 14k, 10k, 9k, 8k
- Plata: 1000, 925, 900, 835, 800

Cada ley lleva su casilla de gramos —con **−** y **+**: el oro de gramo en gramo
y la plata de cien en cien— y, al lado, **el precio por gramo que se le va a
pagar**. Ni importe por línea ni total: el importe sale del pesaje y el ensayo
en la casa, y un total en pantalla se toma por lo que se va a cobrar. La ley que
lleva peso se marca; lo que no es un peso se marca en rojo y no deja enviar.

Al final, **¿Qué quieres hacer?**: *Cerrar metal* o *Pedir adelanto*. Las dos
fijan el precio por gramo; el adelanto pide además cobrar por adelantado, y las
condiciones se hablan por teléfono. No hay ninguna marcada de antemano.

**Finalizar y enviar** solo se enciende con al menos una ley con peso, la
modalidad elegida y dentro del horario. Al enviar:

1. El servidor fija el precio por gramo de ese instante y **lo reserva hasta
   que TQM decida**: la reserva no caduca.
2. A la tienda le llega **un correo con el resumen y el PDF**, sin importes. No
   hay más correos: TQM la llama para confirmarlo.
3. La ventana enseña la referencia (`CIE26-841w`), las leyes con el precio
   fijado, la modalidad y si el correo salió; si no, el PDF se descarga ahí
   mismo.

**Cierres desactivados.** TQM puede desactivar los cierres desde el panel (y
empiezan desactivados). Entonces la banda dice «Ahora mismo no se pueden pedir
cierres desde aquí», el botón se apaga y la ventana pide que llamen; si alguien
envía igualmente, el servidor lo rechaza. Lo ya pedido se sigue viendo.

**Horario.** De lunes a viernes, de 7:00 a 17:00, hora de Canarias, salvo los
festivos que apunta TQM. Fuera de él el botón se apaga y, si alguien envía a las
17:00:30 una ventana abierta a las 16:58, el servidor lo rechaza, la ventana lo
explica y conserva lo escrito. Quince minutos antes del cierre, la ventana avisa.

**La tienda no anula.** Si se arrepiente o quiere cambiar algo, llama: TQM
rechaza la solicitud o la ajusta. Si TQM anula un cierre ya confirmado (por un
error), la tienda lo ve anulado con el motivo.

**Tarifa de respaldo.** Si en algún momento no se pueden leer las fórmulas
publicadas, el portal y la ventana de cierre lo avisan: «Ahora mismo calculamos
con nuestra tarifa de respaldo. Puedes pedir el cierre igualmente: lo
revisaremos al confirmarlo».

### Lo que ve TQM

Un **correo** con cada solicitud (a `CORREO_AVISOS`): la tienda, sus
teléfonos, la modalidad y el lote con importes (y un aviso si se valoró con la
tarifa de respaldo). Y en el panel, aunque no se haya visto el correo, una **franja dorada
en todas las secciones** mientras quede alguna pendiente, el contador en el
título de la pestaña y, si se activa en *Opciones*, un sonido y un aviso del
navegador al entrar una nueva.

La **bandeja** trae el cliente, la modalidad —el adelanto, destacado—, el
desglose con importes, el precio congelado y el total; las pendientes siempre,
y el histórico por meses. La ficha tiene el botón **Llamar** y dice si salieron
los correos. Dos botones: **confirmar** o **rechazar** (con motivo); y un cierre
confirmado se puede **anular** si hubo un error, también con motivo.

Antes de decidir, el lote **se puede ajustar**: los gramos que diga la báscula,
el precio por gramo si se ha pactado otro, quitar líneas y añadir leyes que no
se habían dicho. Lo que pidió el cliente se guarda y se sigue viendo al lado, y
el cliente ve las dos cosas —lo suyo y lo ajustado, en gramos y precio por
gramo— cuando abre su cierre. El apartado *Cierres* de [PANEL.md](PANEL.md) lo
cuenta entero.

### El precio, sin trampa para ninguno

- El precio que se fija al enviar **no caduca**: TQM confirma a ese precio (o
  al del ajuste, si se corrigió el peso o se pactó otro) cuando sea. Es política
  de la casa.
- Confirmado el cierre, el precio es ese. Lo que pase después en el mercado da
  igual.

### Después de confirmar

El cliente ve el cierre confirmado con su desglose y **se descarga el
justificante en PDF**: una hoja con el lote, los gramos y el precio por gramo
de cada ley, la modalidad, la cotización que quedó congelada y, si el lote se
ajustó, cuántos gramos había pedido. Sin importes ni total, y con las horas en
Canarias. No es una factura y el propio documento lo dice; mientras está
pendiente, dice que aún no es un cierre.

TQM tiene la operación cuadrada y lista para pasar al ERP: su PDF sí lleva
importes y total, y en la ficha del cierre hay un **bloque de datos** con una
fila por línea del lote —punto y coma y coma decimal, sin separador de miles—
que se copia de un botón o se descarga en CSV. El PDF y el CSV salen del mismo
sitio, así que el papel y lo que entra en contabilidad no pueden discrepar.

Lo que llegue después —recepción, pesaje, ensayo y pago— sigue como hasta ahora.
La conciliación de *cerrado contra recibido* es Fase 3.

---

## 3. Cómo encaja con lo que ya hay

| Pieza | Estado |
|---|---|
| Precios y fórmulas | Ya está. El portal usa el mismo endpoint público que la web. |
| Serie histórica | Ya está. Da el precio exacto de cualquier momento si hay discusión. |
| Panel | Se le añaden dos secciones: **Clientes** y **Solicitudes**. |
| Acceso de clientes | Nuevo, y **separado del de TQM**: otra cookie, otras sesiones, otros permisos. Un cliente no puede tocar nada del panel. |
| Documentos | Nuevo. Almacenamiento de archivos aparte de Redis. |
| ERP | Sin cambios. Recibe la operación ya cerrada. |

### Datos que se guardan

- **Cliente**: datos fiscales y de contacto, estado, documentos, límites,
  historial de decisiones (quién aprobó y cuándo) y aceptación de condiciones
  con su versión.
- **Cierre**: referencia, cliente, líneas (ley, gramos, € por gramo aplicado),
  total, cotización congelada, versión de fórmulas aplicada, estados con sus
  horas y quién confirmó.

### El precio lo pone el servidor

Del navegador solo se acepta **qué ley y cuántos gramos**. El precio por gramo y
el importe se calculan en el servidor con las fórmulas publicadas y la
cotización del momento, y lo que venga en la petición se ignora. Hay una prueba
que envía un precio disparatado y comprueba que no se cuela.

Si en ese instante la cotización no es fiable —la API de mercado no responde y
solo hay un dato viejo— **no se acepta la solicitud**: un compromiso de precio
no se firma con un dato dudoso.

### Protección

Lo mismo que ya protege el panel, aplicado al portal: contraseñas con hash
scrypt, cookie `HttpOnly` propia, límite de intentos por IP y por cuenta (10 fallos
en 15 minutos bloquean esa cuenta ese rato; *He olvidado la contraseña* sigue
funcionando), comprobación de
origen en todo lo que modifica datos, y validación campo a campo de lo que
llega. Los documentos, privados y servidos solo con sesión.

**Contraseñas olvidadas**: hay dos caminos y son el mismo mecanismo, un código
de un solo uso que caduca en una hora. Solo vale el último que se pidió (o que
generó TQM), y ninguno anterior a un cambio de contraseña.

- **Solo**: en el acceso, *He olvidado la contraseña*. Se pide el correo y sale
  un enlace. La respuesta es idéntica exista la cuenta o no, para que esto no
  sirva para averiguar qué tiendas trabajan con TQM.
- **Por teléfono**: si el correo no llega —o si no hay proveedor contratado—, la
  tienda llama y TQM genera el código desde su ficha y se lo dicta. La petición
  del cliente queda marcada en la ficha, para que se sepa que ha llamado.

El código son cuatro grupos de cuatro (`F8BN-9SZN-QJCW-5NKP`), con un alfabeto
sin caracteres que se confundan al leerlos en voz alta —ni O ni 0, ni I ni L ni
1— porque la mitad de las veces se va a dictar por teléfono. Al teclearlo da
igual mayúsculas, guiones o espacios.

Al cambiarla se cierran las sesiones que hubiera abiertas: si alguien se había
metido dentro, restablecerla lo echa. El código se guarda solo como huella, se
gasta al usarlo y nunca se enseña dos veces.

El envío de correo es **opcional y enchufable** (`RESEND_API_KEY` y
`CORREO_DESDE`). Sin configurar, no se rompe nada: queda la vía del teléfono.

---

## 4. Decisiones tomadas

| Asunto | Decisión |
|---|---|
| Dónde viven los documentos | **Vercel Blob**, con acceso privado. El navegador sube directo al almacén, así que un PDF escaneado no choca con el tope de 4,5 MB por petición de las funciones. |
| Orden de entrega | Primero el alta con revisión —ya está—, después la solicitud de cierre. |
| Reserva de precio | No caduca: el precio vale hasta que TQM confirma o rechaza. |
| Límite por cierre | 5.000 € de partida, también por cliente. En esta fase es informativo: todo lo confirma una persona. |
| Horario | De lunes a viernes, de 7:00 a 17:00, hora de Canarias, salvo festivos, y solo con los cierres activados desde el panel. Lo decide el servidor. |
| Qué ve la tienda | Gramos y precio por gramo. Ni importes ni totales, tampoco en la API, el correo ni el PDF. |
| Modalidad | *Cerrar metal* o *Pedir adelanto*, obligatoria y sin opción por defecto. |
| Correos | A la tienda, solo al enviar, con el PDF; a TQM, el aviso. La confirmación es una llamada. |
| 21k y 8k | Se compran y salen en el portal, pero no en la web pública. |

Los campos exactos del alta y qué documentos son obligatorios los fija la
asesoría; el circuito no cambia por eso.

## 5. Puesta en marcha

1. **Activar el almacén de documentos.** En Vercel: *Storage → Create Database
   → Blob*, y vincularlo con el proyecto. Eso inyecta `BLOB_READ_WRITE_TOKEN`.
   Después hay que **volver a desplegar** para que la función la lea.
2. **Desplegar.** El portal queda en `https://<tu-dominio>/portal`.
3. **Probar el circuito** con una tienda de confianza: que se registre, suba dos
   documentos y los envíe. En el panel aparecerá en **Clientes**, con el aviso
   en el menú.
4. **Correo.** Para que salgan los resúmenes y los avisos de cierre:
   `RESEND_API_KEY` y `CORREO_DESDE` (de un dominio verificado en Resend), y
   `CORREO_AVISOS` con las direcciones de TQM. Sin ellas, las solicitudes se
   guardan igual y el aviso se ve en el panel.
5. **Fórmulas del 21k y el 8k.** En producción las fórmulas viven en Redis: se
   añaden desde *Fórmulas* con «Añadir ley», se colocan en su sitio con las
   flechas y se les apaga «Web». Los factores de partida son provisionales.

Sin el token de Blob, en Vercel la subida avisa de que falta configurar el
almacén en lugar de improvisar. En local, sin token, los documentos se guardan
en el almacén en memoria: se puede probar todo el circuito, pero se pierden al
reiniciar y no se admiten archivos de más de 2,5 MB.

### Para probarlo en local

En una terminal, el servidor. En otra, la cuenta de prueba:

```bash
npm run dev
```

```bash
npm run demo
```

El segundo comando deja **una cuenta de cliente ya aprobada** y escribe sus
credenciales en pantalla, para poder entrar en <http://localhost:3000/portal> y
pedir cierres sin tener que registrarse y aprobarse a mano.

Si prefieres unas credenciales tuyas, se pasan detrás —el correo y la
contraseña, de ocho caracteres o más—:

```bash
npm run demo -- correo@tienda.es contraseña
```

La cuenta se crea aprobada igual; si ya existía, se le pone esa contraseña.

Y para no tener que acordarse de nada, en `.env.local`:

```
CLIENTE_DEMO=correo@tienda.es:contraseña
```

Con esa línea, el servidor de desarrollo crea esa cuenta —aprobada— cada vez que
arranca, y lo dice al levantarse. En Vercel no hace nada.

Solo funciona en local, y solo con el servidor levantado: la cuenta vive en el
almacén en memoria, que es del propio proceso. Al reiniciar el servidor se
pierde y basta con volver a ejecutarlo. Si Vite eligió otro puerto:
`npm run demo -- 3001`.

Para probar el circuito completo tal y como lo verá un cliente de verdad
—registro, documentación, revisión y aprobación— el registro es público: se crea
la cuenta desde el portal y se aprueba desde `/admin`, con las credenciales de
`ADMIN_USER` y `ADMIN_PASSWORD`.

## 6. Lo que queda

Publicar los cierres. Está todo construido y probado, pero sigue **aplazado
para producción** hasta resolver lo que señala la guía (la auditoría del
17/09/2026, probar una subida real de documentos con un almacén de pruebas y
configurar el correo). La política de seguridad del portal ya permite la subida
en local; en producción sigue la anterior hasta que se publique.

Para probarlo a cualquier hora en local: `CIERRES_HORARIO_FORZADO=abierto` (o
`cerrado`) en `.env.local`. En Vercel esa variable no hace nada.
