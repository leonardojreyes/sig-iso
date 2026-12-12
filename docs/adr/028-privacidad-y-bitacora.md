# ADR 028 — Privacidad y bitácora: identificador opaco, retención y derechos de las personas

- **Estado:** Aprobado como **provisional** (2026-11-08) por el responsable; **pendiente de validación por un asesor legal**. Lo que afirma sobre bases de tratamiento, plazos y derechos sigue siendo una hipótesis de trabajo; los puntos de «No resuelto» bloquean el uso con datos de personas reales (incluido el personal de SynapTech) y, en todo caso, al primer cliente externo.
- **Fecha:** 2026-11-05
- **Decide:** Ing. Leonardo J. Reyes B.

## Contexto

La bitácora es **inmutable** (P15): nada se edita ni se borra. La Ley Orgánica de Protección de Datos Personales (LOPDP) de Ecuador reconoce a las personas derechos sobre sus datos. Se asume que entre ellos está el de supresión, pero **no se ha verificado su alcance exacto**. Ambas exigencias chocan si la bitácora guarda datos que identifican a una persona.

Este ADR fija cómo se diseña para que la tensión sea mínima y deja explícito lo que **no** está resuelto. **No es asesoría legal:** todo lo que afirma sobre bases de tratamiento, plazos, derechos y obligaciones de registro es una **hipótesis de trabajo** que debe validar un asesor legal (spec del corte 0.6, §5 y preguntas Q5, Q9, Q10 y Q11).

## Decisión

### 1. La bitácora no guarda datos que identifiquen a la persona

- Cada registro lleva: el **identificador opaco** de la cuenta (UUID del sistema de identidad), el tipo de actor, la empresa, la acción, el objeto, la versión o huella del objeto, el resultado, un **código de motivo**, un identificador de correlación y un identificador de origen (para no repetir eventos).
- Casos sin identificador de persona: un `login.fallido` de una cuenta que no existe (no hay identificador) y los hechos de plataforma o de procesos automáticos. El tipo de actor puede ser usuario, sistema, proceso de sincronización o personal de plataforma.
- **Nunca** se guardan: nombre, correo, contraseña, dirección de red (Q3), nombre de usuario tecleado ni los detalles de eventos del sistema de identidad.
- **Lista blanca de claves y de valores.** `antes` y `despues` admiten solo claves permitidas por acción, y los valores son de tipo cerrado (números, estados, identificadores o códigos), nunca texto libre. El `motivo` es un **código de una lista cerrada**, no un texto. Una clave o un valor fuera de la lista se **rechaza al escribir** (requisito para la tarea 3.4).
- La lista concreta de claves permitidas por acción se define en la tarea 3.4 y se entrega al asesor legal.
- El nombre y el correo viven únicamente en la tabla `usuario` (mutable, por empresa, con RLS).

### 2. Pseudonimización con destrucción del enlace (diseño previsto)

- El identificador opaco **pseudonimiza**; no anonimiza. Mientras exista un enlace entre el identificador y la persona sigue siendo dato personal.
- **Previsto, no existe en el corte 0.6:** al dar de baja a una persona se eliminaría su cuenta en el sistema de identidad y se anonimizaría su fila de `usuario`, conservando el identificador para la integridad referencial. Con el enlace destruido, se **pretende** que el identificador deje de identificar a alguien. Que lo logre es una hipótesis, no un hecho.
- Los valores de anonimización **no pueden ser derivables** de los datos originales (por ejemplo, un resumen criptográfico del correo permitiría reconstruir el enlace por fuerza bruta).
- **Ubicaciones donde puede subsistir el enlace** (cada una necesita una decisión antes de datos reales):

| Ubicación                                    | Qué conserva                                                       | Qué hacer (a decidir)                                            |
| -------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Almacén de usuarios del sistema de identidad | Nombre, correo, identificador                                      | Se elimina la cuenta al dar de baja                              |
| Eventos del sistema de identidad             | Identificador, y posiblemente nombre de usuario y dirección de red | Limitar su conservación; la bitácora copia solo una lista blanca |
| Tuplas de autorización                       | Identificador y rol                                                | Se eliminan al dar de baja                                       |
| `empresa_libreria.adoptada_por`              | Identificador                                                      | Queda con el enlace ya destruido                                 |
| Respaldos de la base                         | Todo lo anterior                                                   | Definir el plazo de los respaldos                                |
| Trazas técnicas                              | Sin datos personales por diseño                                    | Verificar                                                        |

- **Riesgo de reidentificación:** en una empresa con pocas personas, la combinación de empresa, fecha y acción podría identificar a alguien aunque el identificador no tenga enlace.

### 3. Bases de tratamiento (hipótesis a validar)

Se desconoce si la LOPDP prevé el «interés legítimo» como base de tratamiento y con qué requisitos (por ejemplo, una ponderación). La columna de base es una **propuesta**, no una afirmación.

| Tratamiento                                                | Base propuesta                               | Observación                                                                |
| ---------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------- |
| Cuenta, nombre y correo                                    | Relación con la empresa cliente              | Si SynapTech es **encargada**, la base la fija la empresa cliente          |
| Datos del token y cookie de sesión                         | Relación con la empresa cliente              | Solo mientras dura la sesión                                               |
| Bitácora con identificador opaco                           | Interés legítimo de seguridad y trazabilidad | P15 es un requisito del producto, **no** una obligación legal identificada |
| `antes` y `despues` de la bitácora                         | Interés legítimo de trazabilidad             | Sin datos personales por diseño                                            |
| Eventos de seguridad del sistema de identidad              | Interés legítimo de seguridad                | Solo se copian tipo, fecha, código de error e identificador                |
| Identidad del personal de plataforma que carga el catálogo | Relación laboral o contractual con SynapTech | Dato personal de personal de SynapTech                                     |
| Trazas técnicas                                            | Interés legítimo                             | Sin datos personales por diseño                                            |

El **rol de SynapTech** frente a cada empresa cliente (responsable o encargada del tratamiento) queda **por definir** y condiciona toda la tabla.

### 4. Retención (sin plazo propuesto)

No se propone un plazo para la bitácora: no existe respaldo normativo verificado y el spec lo deja «por definir» (Q5).

| Dato            | Plazo                                                                                |
| --------------- | ------------------------------------------------------------------------------------ |
| Bitácora        | **Sin plazo propuesto** (hipótesis de trabajo por validar)                           |
| Nombre y correo | Mientras la cuenta esté activa; tras la baja, por definir                            |
| Sesión          | 30 minutos de inactividad (Q4, provisional)                                          |
| Trazas técnicas | 14 días, provisional, sin dirección de red, credenciales, tokens, nombres ni correos |

**Incompatibilidad del diseño actual:** la bitácora es solo de añadir, sin borrado ni truncado, con secuencia sin huecos y encadenada por huellas. Con ese diseño **no puede cumplir ningún plazo de retención**: no hay forma de expirar registros antiguos sin romper la verificación. Cumplir un plazo exigiría un mecanismo que hoy no existe (por ejemplo, particiones con cortes de cadena y ancla). Tampoco está definido qué ocurre con los registros de una empresa que deja de ser cliente.

### 5. Derechos de las personas (asumidos, a validar)

La lista de derechos se **asume** y debe contrastarse con la ley. El spec (Q11) nombra acceso, rectificación, supresión y oposición; «suspensión» y «portabilidad» no están confirmados.

| Derecho                       | Propuesta, pendiente de dictamen                                                                                                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Acceso                        | Copia de los datos de `usuario` y de los registros de bitácora ligados a su identificador. Tras la anonimización ya no se podrá ligar a la persona con su identificador                                        |
| Rectificación y actualización | Se corrigen nombre y correo en `usuario`                                                                                                                                                                       |
| Supresión                     | Se anonimizaría `usuario` y se eliminaría la cuenta; la bitácora se conservaría con el identificador ya sin enlace, por seguridad y trazabilidad. **Si el asesor lo rechaza, no hay alternativa implementada** |
| Oposición                     | Caso por caso; no hay tratamiento automatizado con efectos sobre la persona en este corte (supuesto)                                                                                                           |
| Suspensión, portabilidad      | No confirmados; se evaluarán con el asesor                                                                                                                                                                     |

- **Verificación de identidad:** quien solicita debe acreditar su identidad antes de entregar o modificar nada; el procedimiento se define con el asesor.
- **Quién ejecuta la consulta:** el acceso a la bitácora lo hace de forma manual el responsable de plataforma con el rol dueño de la base de datos, y se registra. No hay pantalla de consulta para personas usuarias en 0.6.
- **Canal y plazo de respuesta:** por definir. No se afirma aquí un plazo legal.
- **Responsable de atenderlos:** a designar. Se debe preguntar si la ley exige a SynapTech la figura de delegado de protección de datos. Mientras no exista, el responsable del proyecto recibe las solicitudes y las escala.

### 6. Otros puntos abiertos

- **Transferencia internacional (Q9):** en el corte 0.6 el desarrollo es local y el CI usa solo datos de prueba. El despliegue, y cualquier servicio fuera de Ecuador (nube, IA externa), exigen evaluación previa. Falta decidir **dónde se guarda el ancla** de la cadena de la bitácora, porque si está en un tercero o fuera de Ecuador afecta a este punto.
- **Registro de actividades de tratamiento y notificación de brechas (Q10):** pendientes; no se afirma qué exige la ley.
- **Datos sensibles:** se asume que el producto no los trata en este corte; es un supuesto sin otro respaldo en el spec.
- **Transparencia:** falta definir cómo se informa a las personas del tratamiento de sus datos (aviso de privacidad).

## No resuelto

1. Si anonimizar `usuario` y eliminar la cuenta basta para atender la supresión cuando la bitácora conserva el identificador, considerando las copias de la tabla anterior y el riesgo de reidentificación.
2. Si conservar la bitácora tiene una base jurídica sólida (interés legítimo o una obligación legal) y por cuánto tiempo.
3. Cómo expirar registros de una bitácora inmutable y encadenada sin romper su verificación.
4. El rol de SynapTech (responsable o encargada) y quién decide cada base.
5. Plazos legales para responder a las personas y para notificar brechas.
6. Si hace falta una evaluación de impacto o consultar a la autoridad (se pregunta, no se afirma).

**Ventana barata para cambiar el esquema.** Si el asesor exige un seudónimo distinto (por ejemplo, un identificador con clave por persona, o cifrado con destrucción de la clave), conviene decidirlo **antes de escribir datos reales**: los registros ya escritos con el identificador en claro no se pueden reconvertir sin romper la cadena. Mientras la bitácora solo contenga datos de prueba o de siembra, el cambio es barato.

**Cuándo bloquean.** Estos puntos bloquean el **uso con datos de personas reales**, incluido el personal de SynapTech, y en todo caso al primer cliente externo. Hasta entonces el sistema se usa únicamente con datos de prueba.

## Insumos para el asesor legal

Preguntas que el asesor necesita poder responder, y qué se le entregará:

1. ¿Qué flujos y proveedores intervienen? Se entregará el inventario: sistema de identidad, base de datos, autorización, respaldos, ubicación y roles con acceso a la bitácora.
2. ¿Es suficiente el diseño de identificador opaco con tabla `usuario` anonimizable? Se entregará la lista de claves permitidas por acción (tarea 3.4).
3. ¿Qué base de tratamiento corresponde a cada tratamiento y quién la fija según el rol de SynapTech?
4. ¿Cuánto tiempo puede o debe conservarse la bitácora y cómo se expira?
5. ¿Qué debe informarse a las personas y cómo?
6. ¿Es obligatoria la figura del delegado, el registro de actividades y una evaluación de impacto?
7. ¿Qué plazos aplican a las solicitudes de las personas y a las brechas?
8. **Una persona en varias empresas (ADR 035, añadido en la revisión del hito H3):** el identificador opaco es el mismo en todas las empresas de un consultor, lo que permite correlacionarlo entre empresas (solo la plataforma). ¿Es aceptable, o debe haber un identificador de bitácora por empresa?
9. **Evidencias con datos personales (ADR 032):** los archivos pueden contener datos personales y hoy solo se clasifican como confidenciales; eliminar una evidencia cambia su estado, no borra el archivo. ¿Qué retención, marca de «contiene datos personales» y borrado físico se exigen antes del primer cliente? Hasta entonces, solo datos de prueba.
10. **Librerías propias subidas por las empresas (ADR 034):** la empresa responde por el contenido (derechos de autor sobre texto de normas); ¿qué declaración de responsabilidad y qué cláusula contractual corresponden?
11. **Personas y solicitudes de acceso (ADR 036):** (a) el administrador SIG escribe el **nombre y el correo** de una persona al aprobar su acceso (datos de un tercero); (b) una **baja conserva nombre y correo sin plazo y sin anonimizar** (el §2 de este ADR preveía anonimizar `usuario` y eliminar la cuenta de Keycloak; M7 no lo hace: la cuenta de Keycloak no se toca y no hay supresión implementada); (c) `solicitud_acceso` guarda sin plazo el identificador opaco y el código de quienes pidieron acceso y **nunca fueron aprobados**; (d) no hay pantalla para **rectificar** el nombre o el correo de una persona aprobada (un error se arregla con baja y una solicitud nueva); (e) la pantalla del código **no informa** a quien pide acceso de que se guarda su identificador y su solicitud. Preguntas: base de tratamiento, plazo de retención de bajas y de solicitudes, supresión y rectificación, y el aviso de privacidad.
12. **Riesgos, motivos de inclusión y referencias al tratamiento (ADR 037):** (a) el **título y la descripción** de un riesgo, la **nota** de un motivo y el **título, la versión y la ubicación** de una referencia son textos libres de la empresa y pueden traer **datos personales por descuido** (no hay detección automática; solo una advertencia fija en pantalla); (b) el **responsable** de un riesgo es un identificador opaco de una persona de la empresa; (c) al aprobar la Declaración esos textos se **copian en tablas inmutables** de la versión, de modo que un dato personal escrito por descuido **no se puede rectificar ni suprimir** sin romper la inmutabilidad; (d) los riesgos y las referencias quitadas o retiradas se conservan sin plazo (un riesgo no se borra: se retira). Preguntas: base de tratamiento de estos textos, qué aviso debe verse junto a cada campo libre, si es aceptable la copia inmutable o hace falta una vía de supresión (por ejemplo, cifrar por versión y destruir la clave), plazo de conservación de lo retirado, y si el Word exportado debe mostrar el nombre del responsable (hoy solo «Asignado»).
13. **Control documental (ADR 039):** (a) los **archivos** de las versiones pueden contener datos personales (mismo reparo que las evidencias, insumo 9); una versión aprobada u obsoleta **no se puede cambiar** y la **disposición** (borrado del archivo) quedó diferida, así que hoy no hay vía de supresión ni de rectificación de un dato personal dentro de un archivo; (b) las **lecturas confirmadas** (identificador opaco de la persona, versión y fecha y hora) son datos personales seudonimizados que se conservan sin plazo, incluso tras la baja de la persona; (c) el **directorio de personas** que ve cualquier rol con permiso de consulta muestra **nombre** y si la persona está activa y si aprueba, sin correo (lo lee de `usuario` de la empresa de la sesión; no lo guarda en otra parte ni lo envía a la bitácora); (d) los textos libres (título, área, emisor, nota de cambios, **motivo de la excepción** del único administrador, nota de devolución y motivo de retención) pueden traer datos personales por descuido y no hay detección automática. Preguntas: base de tratamiento de las lecturas y plazo de conservación, si es aceptable mostrar el nombre en el directorio con ese fin, qué aviso debe verse junto a cada campo libre y al subir un archivo, y qué retención y qué vía de supresión se exigen antes del primer cliente; y (e) la **clasificación** de un documento (pública, interna, confidencial, restringida) es solo informativa y no limita quién lee: ¿es aceptable con datos reales?
14. **Auditoría interna (ADR 040):** (a) las **notas con la evidencia**, los enunciados y la evidencia de los hallazgos, los motivos de exclusión y de excepción de independencia y la conclusión del informe son **textos libres** de la empresa que pueden contener datos personales por descuido y no tienen vía de supresión; (b) el **informe emitido es inmutable** por diseño (copia congelada con huella): ¿qué plazo de conservación y qué procedimiento de supresión caben frente a la LOPDP?; (c) las **relaciones persona–proceso** y el **equipo auditor** son identificadores opacos que permiten reconstruir quién hizo qué en cada auditoría, y ese identificador **también va a la bitácora** (inmutable): ¿qué base de tratamiento corresponde y quién la fija? Para (a) y (b) también se pide la base de tratamiento. Ver `docs/security/stride-auditoria-interna.md`.
15. **Gestión de riesgos completa (ADR 038, hito C):** (a) las **notas** de la acción (500) y de la aceptación (1000), y la **referencia de cada constancia** (200) del plan y de la aceptación pueden traer datos personales por descuido; se conservan sin plazo en la base y **no** llegan a la bitácora ni al Word. (b) La **aceptación excepcional** registra quién autoriza (identificador opaco) y su constancia; la copia congelada de la Declaración guarda `aceptada_por` y `aceptada_en`, una relación persona–riesgo inmutable: al dar de baja a una persona, esa relación subsiste en la copia (no hay vía de supresión). (c) Los **activos** y su responsable son textos y un identificador de la empresa. Ver `docs/security/stride-gestion-riesgos.md`. Lo mismo que en los insumos 9 y 12: hasta que el asesor valide, no se usan datos de personas reales.

## Alternativas consideradas

- **Bitácora con nombre y correo y borrado selectivo:** rompe la inmutabilidad y la cadena de huellas. Descartada.
- **Cifrado por persona con destrucción de la clave:** hace irrecuperables los datos de una persona sin tocar la bitácora. Es más fuerte, pero añade gestión de claves; queda como opción a evaluar **antes de datos reales** (ver «Ventana barata»).
- **Bitácora sin identificador de la persona:** elimina el problema, pero pierde la trazabilidad de quién hizo qué (P15). Descartada.

## Estándar y licencia

- Marco: LOPDP de Ecuador. Referencia de buenas prácticas: ISO/IEC 27701 (solo como orientación; sin reproducir su texto).
- Licencia: no aplica (decisión de diseño).

## Consecuencias

- Las tareas de la bitácora (3.2 a 3.6) implementan la lista blanca de claves y valores, el motivo codificado y la ausencia de datos personales; el identificador es el único dato de persona que se escribe.
- Implementado (migraciones 0003 y 0004): bitácora de solo añadir con encadenado por huellas por empresa, secuencia sin huecos y anclas en una tabla aparte. **Límite:** lo borrado o reescrito entre dos anclas no se detecta, y las anclas están en la misma base de datos; falta decidir un lugar externo para copiarlas (ver «Otros puntos abiertos»).
- Falta construir la anonimización de `usuario`, la exportación de datos y un mecanismo de expiración; no entran en el corte 0.6 y quedan como pendientes registrados.
- Con el diseño actual la bitácora no cumple ningún plazo de retención; hay que decidir el mecanismo antes de usar datos reales.
- Antes de cualquier dato de personas reales hay que cerrar los puntos de «No resuelto» con un asesor legal.
- Esta decisión se revisa si cambia el rol de SynapTech o la normativa.

## Criterio de tecnología mayoritaria (P12)

Se prioriza tecnología con soporte largo y talento disponible; las excepciones se justifican arriba.
