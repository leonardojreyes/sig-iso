# STRIDE — Gestión de riesgos completa (hito C: activos, criterios, plan, residual, aceptación y Declaración ampliada)

Fecha: 2026-12-11. Alcance: los flujos nuevos de los ADR 038 (gestión de riesgos completa) y 037 (riesgos mínimos y motivos): activos vinculados a riesgos, criterios de evaluación, revaluación, acciones de tratamiento y su estado, aprobación del plan con constancia, riesgo residual, aceptación normal y **excepcional** (autorizada por la alta dirección), resumen para la dirección y la copia ampliada congelada en la Declaración.

Categorías: **S** suplantación · **T** manipulación · **R** repudio · **I** divulgación de información · **D** denegación de servicio · **E** elevación de privilegios.

Este documento describe el diseño y lo que la verificación de extremo a extremo (`pnpm web:verify-riesgos-completos`) comprueba con datos reales. **No es asesoría legal**: lo que afirma sobre bases de tratamiento y plazos sigue siendo una hipótesis hasta que el asesor legal valide el ADR 028.

## Clasificación de los datos nuevos

Todo es **«Confidencial de la empresa»**, con `empresa_id` y RLS forzada. Son **solo datos de prueba** hasta que el asesor legal valide el ADR 028.

| Dato                                                                                                          | Clasificación                                                | Dónde vive                                | Límite de tamaño                               |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------- |
| Activo: nombre, tipo, clasificación, descripción                                                              | Confidencial de la empresa                                   | `activo`                                  | Nombre 120; descripción 500                    |
| Activo: responsable                                                                                           | Personal, **identificador opaco**                            | `activo.responsable_id`                   | UUID                                           |
| Vínculo riesgo–activo                                                                                         | Confidencial de la empresa                                   | tabla de vínculo                          | Sin tope propio (lo acota el riesgo)           |
| Criterios de evaluación (escala 1 a 5 y nivel)                                                                | Confidencial de la empresa                                   | `criterios`                               | Descripción de cada nivel acotada              |
| Acción de tratamiento: descripción, responsable, fecha                                                        | Confidencial de la empresa; responsable opaco                | `accion_tratamiento`                      | Descripción 500                                |
| Nota de la acción (verificación)                                                                              | Confidencial de la empresa                                   | `accion_tratamiento`                      | 500                                            |
| Constancia (tipo, referencia, fecha) del plan y de la aceptación                                              | Confidencial de la empresa, **puede traer nombres**          | `aprobacion_plan`, `aceptacion`           | Referencia 200                                 |
| Nota de la aceptación del residual                                                                            | Confidencial de la empresa, **puede traer datos personales** | `aceptacion`                              | 1000                                           |
| Autorización excepcional: quien autoriza, vencimiento y constancia del autorizador                            | Personal (identificador opaco) + confidencial                | `aceptacion`                              | Vencimiento ≤ 12 meses desde hoy               |
| Copia ampliada congelada en una versión aprobada                                                              | Confidencial, **inmutable**                                  | `declaracion_riesgo` y columnas ampliadas | Solo identificadores, enums, números y conteos |
| Resumen para la dirección                                                                                     | Confidencial de la empresa                                   | No se guarda: se calcula al leer          | —                                              |
| Documento Word                                                                                                | Confidencial de la empresa                                   | No se guarda: solo su huella SHA-256      | —                                              |
| Hechos de bitácora (`activo.*`, `accion.*`, `plan.*`, `residual.*`, `riesgo.aceptado`, `criterios.cambiados`) | Interno, inmutable                                           | `bitacora`                                | Ver ADR 028                                    |

**Regla que se mantiene:** la bitácora **nunca** recibe el nombre del activo, la descripción, la nota, la referencia de la constancia ni el nombre de quien autoriza. La copia congelada **no** incluye nombres de activos: en el Word, los activos aparecen solo por su clasificación.

## Activos y vínculos con riesgos

| Cat. | Amenaza y mitigación                                                                                                                                                 |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S    | La empresa sale del token. Un activo de otra empresa responde **404 indistinguible** de uno inexistente; la verificación lo comprueba con la sesión de la empresa B. |
| T    | Solo `activos.gestionar` crea, cambia o retira activos. El tipo y la clasificación son listas cerradas.                                                              |
| R    | `activo.creado`, `activo.cambiado`, `activo.retirado`, `activo.ligado` y `activo.desligado`, sin el nombre ni la descripción en la bitácora.                         |
| I    | El activo solo se ve con `activos.ver`. En la Declaración y el Word **sale solo su clasificación**: el nombre y el código no llegan al documento.                    |
| D    | Tope de tamaño en nombre y descripción. Un activo retirado conserva su historia.                                                                |
| E    | `activos.gestionar` es del administrador SIG. El colaborador ve la lista y no el formulario (comprobado en extremo a extremo).                                       |

## Criterios de evaluación

| Cat. | Amenaza y mitigación                                                                                                                                        |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S    | `criterios.gestionar` es el único permiso que guarda; la empresa sale del token.                                                                            |
| T    | Guardar exige la versión vista (concurrencia optimista): si otra persona cambió antes, responde 409. Cada escala tiene que tener 5 descripciones no vacías. |
| R    | `criterios.cambiados` en la misma transacción. Guardar sin cambios crea una versión nueva, que queda registrada.                                            |
| I    | Sin datos personales por diseño: son textos de la empresa sobre niveles de probabilidad e impacto.                                                          |
| D    | Límite de frecuencia por persona (variable `RATE_LIMIT_PERSONA`).                                                                                           |
| E    | El colaborador no ve el formulario ni puede enviarlo por otra vía (comprobado).                                                                             |

## Revaluación, acciones y plan de tratamiento

| Cat. | Amenaza y mitigación                                                                                                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S    | Acciones y planes solo para la empresa de la sesión; un riesgo de B responde 404 a la sesión de A.                                                                                                                                     |
| T    | La revaluación exige la versión vista y un motivo de lista cerrada. La aprobación del plan exige la **huella** del contenido que se vio: si el plan cambió, responde 409 (`plan_cambio`). Una acción cancelada no cuenta para el plan. |
| R    | `riesgo.cambiado` para la revaluación, `accion.creada`, `accion.estado_cambiado`, `plan.aprobado` y `plan.devuelto_a_borrador`. La aprobación guarda quién, cuándo y con qué constancia.                                               |
| I    | La descripción de la acción y la nota son **textos libres** de la empresa; la pantalla advierte que no se escriban datos personales. El Word no las incluye.                                                                           |
| D    | El plan tiene un tope de aprobaciones por riesgo (100). Repetir una aprobación con la misma huella responde 409 (`aprobacion_repetida` o `ya_aprobado`).                                                                               |
| E    | `riesgos.gestionar` crea y cambia; `riesgos.aceptar` aprueba el plan. El responsable no se autoaprueba: lo comprueba el dominio.                                                                                                       |

**Reglas del dominio que se verifican:** el plan exige responsable, decisión distinta de «retener», al menos una acción no cancelada y una constancia con fecha que no sea futura (hora de Ecuador).

## Residual y aceptación (normal y excepcional)

| Cat. | Amenaza y mitigación                                                                                                                                                                                                                                                 |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S    | `riesgos.gestionar` para el residual y `riesgos.aceptar` para la aceptación.                                                                                                                                                                                         |
| T    | El residual **no puede superar el análisis vigente** en ningún eje (400 si lo supera). La aceptación sin residual responde 409 (`sin_residual`); con aceptación vigente, 409 (`ya_aceptado`).                                                                        |
| R    | `residual.registrado` y `riesgo.aceptado` con la constancia del responsable y, si aplica, la del autorizador.                                                                                                                                                        |
| I    | La nota de la aceptación puede traer datos personales por descuido: la pantalla lo advierte; el límite es 1000 caracteres.                                                                                                                                           |
| D    | La aceptación excepcional exige una nota y una constancia; el vencimiento no puede ser pasado ni pasar de **12 meses** desde hoy.                                                                                                                                    |
| E    | **Sin autoaprobación:** quien registra no puede ser quien autoriza (400 `autorizaId`, comprobado en el dominio). La autorización la da la **alta dirección** (rol `alta_direccion`). Una aceptación normal con autorización, o una excepcional sin ella, se rechaza. |

**Verificado de extremo a extremo:** la aceptación normal de un residual dentro del criterio, y la excepcional con autorización de la alta dirección y vencimiento dentro de 12 meses. La alta dirección ve la lista de riesgos sin poder crear nada.

## Declaración y Word con la copia ampliada

| Cat. | Amenaza y mitigación                                                                                                                                                                                            |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S    | La versión se descarga solo con la sesión de su empresa (404 para B).                                                                                                                                           |
| T    | La copia ampliada se congela al aprobar; cambiar el riesgo después **no** altera la versión aprobada (comprobado).                                                                                              |
| R    | `declaracion.aprobada` y `version.descargada`, con la huella del documento.                                                                                                                                     |
| I    | La copia ampliada y el Word solo llevan identificadores, enums, números y conteos. **Nunca** nombres de activos, notas ni referencias de constancias. Las advertencias de la Declaración son conteos, no texto. |
| D    | Descargar el Word pasa por el mismo límite de frecuencia por persona que el resto de la API (`RATE_LIMIT_PERSONA`).                                                                                                                      |
| E    | `declaracion.aprobar` y `declaracion.justificar` son del administrador SIG; el colaborador consulta la Declaración con `declaracion.ver`.                                                                      |

## Resumen para la dirección

| Cat. | Amenaza y mitigación                                                                        |
| ---- | ------------------------------------------------------------------------------------------- |
| S    | `riesgos.ver`; la empresa sale del token.                                                   |
| I    | Solo conteos y niveles, sin nombres. El filtro «desde» es una fecha de formulario validada. |
| D    | Se calcula al leer, por empresa y con el mismo límite de frecuencia.                                    |

## Insumos del ADR 028 que este flujo añade

Esto es lo que el asesor legal debe revisar antes de usar datos de personas reales:

1. **Nombres en el directorio:** el nombre y el correo de quien es responsable de un activo o un riesgo viven en `usuario` (mutable, con RLS). La bitácora solo guarda el identificador opaco.
2. **Constancias:** la referencia de una constancia es texto libre (hasta 200) y puede contener un nombre o un correo. Se conserva en la aprobación y en la aceptación, pero **no** llega a la bitácora ni al Word.
3. **Notas:** la nota de la aceptación (1000) y la de la acción (500) pueden traer datos personales. La pantalla lo advierte; no hay detección automática (decisión Q7 del spec).
4. **Quien autoriza:** la alta dirección queda registrada por identificador y con su constancia. Al dar de baja a una persona, aplica la misma tabla de enlaces del ADR 028.
5. **Riesgo de reidentificación:** en una empresa con pocas personas, la combinación de empresa, fecha y acción puede identificar a alguien aunque el identificador no tenga enlace.

## Guía de ejecución de la verificación

Requisitos: Keycloak (`pnpm keycloak:start`), API y web (`pnpm dev`), `pnpm db:migrate`, `pnpm db:seed`, `pnpm keycloak:cuentas` (incluye `alta-direccion-a`) y el Anexo A de 27001 adoptado por la empresa A (`pnpm libraries:load`).

```
pnpm web:verify-riesgos-completos
```

- **Escribe en tu base local de desarrollo.** Al terminar retira los riesgos y el activo de prueba.
- **Lo que queda por diseño:** la historia de los riesgos retirados, el activo retirado y las versiones aprobadas de la Declaración (inmutables).
- **Límite de peticiones:** la API limita las peticiones por persona; el script espacia las peticiones web 2,5 segundos. Si ves 429 o un 500 de «No se pudo cargar…», es el límite, no un fallo del flujo.
- **Fechas:** el script usa la fecha de Ecuador, no la UTC.
