# ADR 041 — Reglas de la aceptación excepcional de riesgos

- **Estado:** Aprobado (2026-12-11, al cerrar el hito C). Recoge las reglas del spec `docs/specs/gestion-riesgos-completa/` ya implementadas. Completa el ADR 038.
- **Fecha:** 2026-12-11
- **Decide:** Ing. Leonardo J. Reyes B.

## Contexto

Un riesgo puede quedar aceptado con un residual por encima del nivel de aceptación de la empresa. Eso solo debe pasar como **excepción** y con un responsable que lo asuma. El ADR 038 dejó la regla de la excepción en el spec; el cierre del hito C la fija aquí para que no dependa de leer el código.

## Decisión

1. **Solo la alta dirección autoriza.** Quien autoriza debe ser una persona activa de la empresa con rol `alta_direccion`.
2. **Sin autoaprobación.** Quien autoriza no puede ser quien registra la aceptación ni el responsable del riesgo. Si coincide con el registrante, la API lo rechaza; si coincide con el responsable, también.
3. **Vencimiento acotado.** La excepción vence entre hoy y 12 meses (`MESES_MAX_EXCEPCION`). Una fecha pasada o más lejana se rechaza. Al vencer, el estado pasa a «sin aceptar» (`domain/aceptacion.ts`) y el resumen lo cuenta como sin aceptación vigente.
4. **Constancia del autorizador.** La autorización lleva constancia propia (acta, correo, reunión u otro), con referencia de hasta 200 caracteres y fecha no futura.
5. **Coherencia del tipo.** Una aceptación excepcional exige autorización; una normal no puede llevarla.
6. **Avisos, no bloqueos.** Si el responsable y el registrante o el autorizador coinciden en un caso permitido, la respuesta lleva el aviso `roles_coincidentes`.
7. **Bitácora sin nombres.** El evento `riesgo.aceptado` registra que la aceptación es excepcional y si hubo autorización, sin identificar a la persona ni incluir texto libre (ADR 028).

Implementación: `modules/certificacion/src/application/aceptacion.use-cases.ts` y `modules/certificacion/src/domain/aceptacion.ts`.

## Alternativas

- **Que el responsable del riesgo autorice su propia excepción.** Es autoaprobación. Se descarta.
- **Excepción sin vencimiento.** Una excepción permanente no se revisa. Se descarta; el tope es de 12 meses.
- **Permiso por objeto (quién autoriza qué riesgo) con OpenFGA.** Queda para cuando haya permisos por objeto (ADR 029, pospuesto). Hoy la regla es por rol.

## Consecuencias

- Una excepción caduca y obliga a volver a decidir.
- La regla depende del rol registrado de la persona autorizadora.
- Límite conocido: no hay todavía control por riesgo concreto sobre quién autoriza. Se revisa con OpenFGA.
