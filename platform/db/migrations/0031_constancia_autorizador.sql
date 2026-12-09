-- 0031 — Constancia del autorizador de la aceptación excepcional (Gestión de riesgos completa, ajuste 7 y decisión del responsable).
-- La alta dirección que autoriza una excepción deja su propia constancia (tipo, referencia y fecha), además de la de la aceptación.
-- La tabla sigue siendo inmutable: solo se añaden columnas nuevas. Una aceptación excepcional exige la constancia del autorizador; una
-- no excepcional no la lleva.

alter table riesgo_aceptacion
  add column autoriza_constancia_tipo       text check (autoriza_constancia_tipo is null or autoriza_constancia_tipo in ('acta', 'correo', 'reunion', 'otro')),
  add column autoriza_constancia_referencia text check (autoriza_constancia_referencia is null or char_length(btrim(autoriza_constancia_referencia)) between 1 and 200),
  add column autoriza_constancia_fecha      date,
  add constraint riesgo_aceptacion_constancia_autoriza check (
    (not excepcional and autoriza_constancia_tipo is null and autoriza_constancia_referencia is null and autoriza_constancia_fecha is null)
    or
    (excepcional and autoriza_constancia_tipo is not null and autoriza_constancia_referencia is not null and autoriza_constancia_fecha is not null)
  );
