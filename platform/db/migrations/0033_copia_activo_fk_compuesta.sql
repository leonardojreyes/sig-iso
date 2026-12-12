-- 0033 — La copia congelada de la Declaración liga cada activo con su empresa: la clave foránea compuesta impide que una fila
-- apunte a un activo de otra empresa o inexistente (defensa en profundidad; la aplicación ya lo garantiza). ADR 024.
-- NOT VALID: las filas nuevas se comprueban; validar las anteriores recorre la tabla bajo RLS, sin empresa en el contexto,
-- y falla. Igual que la FK de aceptada_por (0032). `activo` tiene `unique (empresa_id, id)` (0026), así que la clave compuesta es válida. Los activos retirados siguen en la
-- tabla (no se borran), así que la clave no impide el retiro.
alter table declaracion_riesgo_activo
  add constraint declaracion_riesgo_activo_activo_fk
  foreign key (empresa_id, activo_id) references activo (empresa_id, id) not valid;
