# Documentación de TQM

Ejecutar `npm run docs` y abrir http://127.0.0.1:3001/docs/. También disponible en `/docs/` con `npm run dev`.

- `guia.md`: arquitectura, configuración, desarrollo, permisos, flujos, persistencia, pruebas y despliegue.
- `api/`: contrato fuente con esquemas, operaciones y ejemplos sintéticos.
- `openapi.actual.json`: API del alcance actual, sin endpoints de cierres.
- `openapi.json`: API completa del código, incluidos cierres aplazados.
- `reviewed-sources.json`: huellas de las fuentes contrastadas con el contrato.
- `/docs/verificacion`: panel de respuestas, validaciones, permisos, compatibilidad y cobertura, con filtros y enlaces a Swagger.
- `api/compatibility-baseline.json`: referencia versionada para detectar cambios incompatibles; no se regenera automáticamente.
- `verification.json`: informe local generado por `npm run docs:verify`, excluido de Git. CI lo conserva como artefacto.

La documentación se regenera al guardar y antes de compilar. `npm run docs:check` y CI detectan cambios sin revisión, contratos incompletos y artefactos desactualizados. Actualizar la fuente, revisar el cambio y ejecutar `npm run docs:review`; no aprobar huellas para ocultar documentación pendiente.

Los cierres quedan fuera de producción por decisión de producto. El filtro documental no implementa su desactivación. Swagger se sirve solo en desarrollo y no forma parte de `dist`.

Al abrir docs y al guardar cambios se repiten las pruebas de contrato en un proceso separado, sin heredar credenciales ni permitir conexiones de red. `npm run docs:verify` devuelve código de error si falla un escenario, falta cobertura o se detecta un cambio incompatible. Se ejecuta también en CI y antes de compilar. `npm run test:docs` prueba el propio verificador.

El informe identifica sus fuentes mediante una huella: si cambia el código, se muestra como desactualizado. No contiene cuerpos de petición, contraseñas ni cookies. Las 18 operaciones del perfil actual tienen escenarios de éxito, pero eso no significa cobertura de todas sus ramas ni corrección de los fallos auditados. El panel indica las exclusiones.

La regresión de SEC-01 comprueba el SDK real de Blob con transporte simulado y dos clientes: URL/ruta/almacén coherentes, lectura y borrado autorizados, rechazo de referencias antiguas ajenas y conservación del expediente ante errores de borrado. Estas pruebas se repiten con `docs:verify`, CI y antes de compilar; no utilizan un almacén real.

Para un cambio incompatible deliberado, revisar y adaptar primero los consumidores, contrato, ejemplos y escenarios; después registrar la revisión y validar docs. Solo entonces ejecutar `npm run docs:baseline -- --reason "Justificación de la migración revisada"` y `npm run docs:verify`. Revisar el diff de la referencia y versionarlo. La aceptación no demuestra por sí misma que los consumidores externos se hayan migrado.
