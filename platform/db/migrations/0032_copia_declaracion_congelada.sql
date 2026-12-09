-- 0032 — Copia congelada ampliada de la Declaración aprobada (H6.2, tarea 31). Solo identificadores, enums, números y conteos:
-- ninguna columna de texto libre nueva. Todo INMUTABLE para la aplicación (solo lee e inserta, como 0019): cambiar una evaluación,
-- una aceptación, una acción o un activo después NO altera una versión ya aprobada.
-- Las versiones aprobadas antes de esta migración quedan con las columnas nuevas en nulo: se siguen leyendo como estaban y lo dicen.

-- Evaluación inicial y residual del riesgo, estado de aceptación (quién y cuándo), conteo de acciones por estado y criterios usados.
alter table declaracion_riesgo
  add column evaluacion_inicial_probabilidad smallint check (evaluacion_inicial_probabilidad between 1 and 5),
  add column evaluacion_inicial_impacto      smallint check (evaluacion_inicial_impacto between 1 and 5),
  add column evaluacion_inicial_nivel        text check (evaluacion_inicial_nivel in ('bajo', 'medio', 'alto', 'critico')),
  add column residual_probabilidad           smallint check (residual_probabilidad between 1 and 5),
  add column residual_impacto                smallint check (residual_impacto between 1 and 5),
  add column residual_nivel                  text check (residual_nivel in ('bajo', 'medio', 'alto', 'critico')),
  add column aceptacion_estado               text check (aceptacion_estado in
    ('sin_evaluar', 'sin_aceptar', 'vigente', 'vencida_por_cambios', 'excepcional', 'no_requiere')),
  add column aceptada_por                    uuid,
  add column aceptada_en                     timestamptz,
  add column acciones_pendientes             integer check (acciones_pendientes >= 0),
  add column acciones_en_curso               integer check (acciones_en_curso >= 0),
  add column acciones_hechas                 integer check (acciones_hechas >= 0),
  add column acciones_canceladas             integer check (acciones_canceladas >= 0),
  add column criterios_version                integer check (criterios_version >= 1),
  -- Todo o nada: o la versión trae esta copia ampliada o es una anterior a esta migración.
  add check ((evaluacion_inicial_nivel is null) = (evaluacion_inicial_probabilidad is null)
         and (evaluacion_inicial_nivel is null) = (evaluacion_inicial_impacto is null)
         and (evaluacion_inicial_nivel is null) = (aceptacion_estado is null)
         and (evaluacion_inicial_nivel is null) = (acciones_pendientes is null)
         and (evaluacion_inicial_nivel is null) = (acciones_en_curso is null)
         and (evaluacion_inicial_nivel is null) = (acciones_hechas is null)
         and (evaluacion_inicial_nivel is null) = (acciones_canceladas is null)),
  -- El residual solo existe si hay evaluación inicial, y sus tres campos van juntos.
  add check ((residual_nivel is null) = (residual_probabilidad is null)
         and (residual_nivel is null) = (residual_impacto is null)),
  add check (residual_nivel is null or evaluacion_inicial_nivel is not null),
  -- Quién y cuándo aceptó van juntos y solo si hay estado de aceptación.
  add check ((aceptada_por is null) = (aceptada_en is null)),
  add check (aceptada_por is null or aceptacion_estado is not null),
  -- NOT VALID: no valida filas existentes (todas nulas en esta columna) y así no consulta `usuario` con RLS al migrar (el rol
  -- propietario no tiene empresa en el contexto). Las inserciones nuevas sí se comprueban.
  add constraint declaracion_riesgo_aceptada_por_fk foreign key (empresa_id, aceptada_por) references usuario (empresa_id, id) not valid;

-- Activos ligados al riesgo al aprobar: identificador y clasificación. El código y el nombre no se copian (texto libre):
-- se leen de la tabla viva; la clasificación se congela porque es el valor que la Declaración justificaba.
create table declaracion_riesgo_activo (
  empresa_id     uuid not null references empresa (id),
  version_id     uuid not null,
  riesgo_codigo  text not null check (riesgo_codigo ~ '^R-[0-9]{3,6}$'),
  activo_id      uuid not null,
  clasificacion  text not null check (clasificacion in ('publica', 'interna', 'confidencial', 'restringida')),
  primary key (empresa_id, version_id, riesgo_codigo, activo_id),
  foreign key (empresa_id, version_id, riesgo_codigo) references declaracion_riesgo (empresa_id, version_id, codigo)
);

alter table declaracion_riesgo_activo enable row level security;
alter table declaracion_riesgo_activo force row level security;

create policy declaracion_riesgo_activo_propio on declaracion_riesgo_activo for all to sigiso_app
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));
create policy declaracion_riesgo_activo_mantenimiento on declaracion_riesgo_activo for all to sigiso_owner
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));

-- Inmutable para la aplicación: solo leer e insertar. El dueño conserva todo para mantenimiento y pruebas.
grant select, insert on declaracion_riesgo_activo to sigiso_app;
grant select, insert, update, delete on declaracion_riesgo_activo to sigiso_owner;
