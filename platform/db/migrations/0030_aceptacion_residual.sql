-- 0030 — Riesgo residual y su aceptación (Gestión de riesgos completa, ADR 038). Datos «Confidenciales de la empresa» con evidencia: todo
-- lleva empresa_id y RLS forzado, con claves foráneas compuestas. Una aceptación NUNCA se edita ni se borra: si cambia algo que la
-- sostiene, queda sin vigencia (eso se DERIVA en el dominio, no se guarda). «Vigente», «esperado o confirmado» del residual y
-- «misma persona» se derivan: no se guardan. Lo que sí se guarda es el hecho en el momento de registrarlo.

create table riesgo_aceptacion (
  id                        uuid primary key default gen_random_uuid(),
  empresa_id                uuid not null references empresa (id),
  riesgo_id                 uuid not null,
  -- Correlativo por riesgo («A1», «A2»…): cada aceptación o confirmación es un hecho nuevo.
  numero                    integer not null check (numero >= 1),
  -- `aceptacion`: aceptación formal del residual (o de lo que queda, si la decisión es «retener»). `evitar_confirmado`: la actividad se eliminó.
  tipo                      text not null check (tipo in ('aceptacion', 'evitar_confirmado')),
  -- Decisión de tratamiento vigente al registrar (se compara después para saber si la aceptación sigue valiendo).
  decision                  text not null check (decision in ('mitigar', 'retener', 'transferir', 'evitar')),
  -- Análisis vigente y residual con los que se registró (la evaluación inicial o una revaluación; el residual solo si la decisión no es «retener»).
  analisis_id               uuid not null,
  residual_id               uuid,
  -- Si el residual estaba confirmado (acciones «hechas» y verificadas) al aceptar; si no, se aceptó con el residual esperado.
  residual_confirmado       boolean not null default false,
  -- Nivel de aceptación de la empresa vigente al aceptar (valor cerrado: bajo, medio, alto, crítico) y el nivel residual aceptado.
  nivel_aceptacion          text check (nivel_aceptacion is null or nivel_aceptacion in ('bajo', 'medio', 'alto', 'critico')),
  nivel_residual_aceptado   text check (nivel_residual_aceptado is null or nivel_residual_aceptado in ('bajo', 'medio', 'alto', 'critico')),
  -- Responsable del riesgo que acepta y constancia de cómo se constató su conformidad (tres datos separados: responsable, quien registra, constancia).
  responsable_id            uuid,
  constancia_tipo           text check (constancia_tipo is null or constancia_tipo in ('acta', 'correo', 'reunion', 'otro')),
  constancia_referencia     text check (constancia_referencia is null or char_length(btrim(constancia_referencia)) between 1 and 200),
  constancia_fecha          date,
  -- Aceptación excepcional: residual por encima del nivel de aceptación, con quien lo autoriza de la alta dirección y vencimiento.
  excepcional               boolean not null default false,
  autoriza_id               uuid,
  vencimiento               date,
  -- Justificación obligatoria. En «evitar_confirmado» es la razón por la que la actividad ya no aplica.
  nota                      text not null check (char_length(btrim(nota)) between 1 and 1000),
  -- Acción de eliminación que se confirmó hecha (solo «evitar_confirmado»).
  accion_id                 uuid,
  creado_por                uuid not null,
  creado_en                 timestamptz not null default now(),
  -- Una aceptación lleva todos sus datos; un «evitar confirmado» no lleva nivel, constancia ni residual, y sí la acción hecha.
  check (
    (tipo = 'evitar_confirmado' and decision = 'evitar' and accion_id is not null and residual_id is null and nivel_aceptacion is null
      and nivel_residual_aceptado is null and responsable_id is null and constancia_tipo is null and not excepcional and autoriza_id is null and vencimiento is null)
    or
    (tipo = 'aceptacion' and accion_id is null and nivel_aceptacion is not null and nivel_residual_aceptado is not null and responsable_id is not null
      and constancia_tipo is not null and constancia_referencia is not null and constancia_fecha is not null
      and (decision = 'retener' or residual_id is not null))
  ),
  -- Excepcional exige autorización nombrada y vencimiento; no excepcional no los lleva.
  check ((not excepcional and autoriza_id is null and vencimiento is null) or (excepcional and autoriza_id is not null and vencimiento is not null)),
  unique (empresa_id, riesgo_id, numero),
  unique (empresa_id, id),
  foreign key (empresa_id, riesgo_id) references riesgo (empresa_id, id),
  foreign key (empresa_id, analisis_id) references riesgo_evaluacion (empresa_id, id),
  foreign key (empresa_id, residual_id) references riesgo_evaluacion (empresa_id, id),
  foreign key (empresa_id, responsable_id) references usuario (empresa_id, id),
  foreign key (empresa_id, autoriza_id) references usuario (empresa_id, id),
  foreign key (empresa_id, accion_id) references accion_tratamiento (empresa_id, id),
  foreign key (empresa_id, creado_por) references usuario (empresa_id, id)
);
create index riesgo_aceptacion_riesgo on riesgo_aceptacion (empresa_id, riesgo_id, numero desc);

alter table riesgo_aceptacion enable row level security;
alter table riesgo_aceptacion force row level security;

create policy riesgo_aceptacion_propia on riesgo_aceptacion for all to sigiso_app
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));
create policy riesgo_aceptacion_mantenimiento on riesgo_aceptacion for all to sigiso_owner
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));

-- Inmutable para la aplicación: ni UPDATE ni DELETE (una aceptación nueva reemplaza a la anterior sin borrarla).
grant select, insert on riesgo_aceptacion to sigiso_app;
grant select, insert, update, delete on riesgo_aceptacion to sigiso_owner;
