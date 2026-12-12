# ADR 042 — No conformidades y acciones correctivas (CAPA)

- **Estado:** Propuesto (2026-12-12). Pasa a «Aprobado» al integrar el PR del módulo.
- **Fecha:** 2026-12-12
- **Decide:** Ing. Leonardo J. Reyes B.

## Contexto

La Etapa A necesita que cada no conformidad (NC) tenga origen, causa raíz, acciones y verificación de eficacia. La auditoría interna (ADR 040) ya registra NC como hallazgos y los deja **abiertos**, y dice que su tratamiento es de otro módulo. Hace falta fijar ese módulo antes de codificarlo.

Restricciones: multiempresa (regla 2), bitácora de cada cambio (regla 4), sin texto de normas (regla 3), contrato primero (regla 6).

## Decisión

1. **Origen.** Una NC nace de un hallazgo de auditoría (`nc_mayor` o `nc_menor` abierto) o de forma directa con origen `queja`, `incidente`, `indicador` u `otro`. Si viene de un hallazgo, se enlaza y no se copia su texto.
2. **Gravedad.** `mayor` o `menor`. Una NC de origen auditoría toma la gravedad del hallazgo; la gravedad no cambia después.
3. **Estados.** `abierta` → `en_tratamiento` → `en_verificacion` → `cerrada`. Una NC puede `anularse` con motivo (`duplicado`, `error_de_registro`, `otro`), igual que un hallazgo: nunca se borra.
4. **Condiciones de cada paso.**
   - Pasar a `en_tratamiento`: tener causa raíz (método `5_porques`, `ishikawa` u `otro`, y texto de hasta 1000 caracteres).
   - Pasar a `en_verificacion`: tener al menos una acción correctiva y que todas estén `hecha` o `canceladas`.
   - Cerrar: una verificación de eficacia `eficaz`. Una `ineficaz` devuelve la NC a `en_tratamiento`.
5. **Verificación de eficacia.** La firma quien verifica, que **no** puede ser el responsable de la NC ni quien la registró. Es un registro inmutable: cada intento queda, no se sobrescribe.
6. **Acciones.** Cada acción tiene responsable, vencimiento (no pasado al crearla) y estado `pendiente`, `en_curso`, `hecha` o `cancelada`. Las acciones de una NC son independientes de las acciones de tratamiento de riesgos (ADR 038).
7. **Bitácora.** Cada creación, cambio de estado, acción, causa raíz y verificación va a la bitácora, con conteos y estados, sin texto libre (ADR 028).

## Alternativas

- **Reusar la tabla de acciones de riesgos.** Mezcla dos procesos con reglas distintas (una NC se cierra con verificación de eficacia; un riesgo, con aceptación). Se descarta.
- **Cerrar la NC sin verificación.** No cumple el requisito de verificar la eficacia de la acción. Se descarta.

## Consecuencias

- La auditoría interna sigue dejando los hallazgos abiertos; el módulo de NC los toma desde ahí.
- Los indicadores (siguiente módulo de la Etapa A) podrán abrir NC de origen `indicador`.
- Límite conocido: el responsable de la NC es una persona de la empresa; no hay todavía permiso por objeto (ADR 029, pospuesto).
