-- 0029 — Acciones de tratamiento y aprobación del plan (Gestión de riesgos completa, ADR 038). Datos «Confidenciales de la empresa»:
-- todo lleva empresa_id y RLS forzado, con claves foráneas compuestas. Una acción nunca se borra (se cancela); una aprobación del plan es un
-- hecho inmutable. «Vencida», «plan en borrador o aprobado» y «misma persona» se DERIVAN: no se guardan.

create table accion_tratamiento (
  id                 uuid primary key default gen_random_uuid(),
  empresa_id         uuid not null references empresa (id),
  riesgo_id          uuid not null,
  -- Correlativo por riesgo («T1», «T2»…); el objeto de la bitácora es `accion:R-001.T1`.
  numero             integer not null check (numero >= 1),
  descripcion        text not null check (char_length(btrim(descripcion)) between 1 and 500),
  tipo               text not null check (tipo in ('control_nuevo', 'mejora_control', 'transferencia_seguro', 'eliminacion_actividad', 'otra')),
  responsable_id     uuid not null,
  fecha_objetivo     date not null,
  estado             text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'hecha', 'cancelada')),
  fecha_real         date,
  nota               text check (nota is null or char_length(btrim(nota)) between 1 and 500),
  -- Control de la empresa que la acción implanta (opcional).
  control_id         uuid,
  -- Verificación de la eficacia: solo de una acción hecha, con fecha y nota juntas.
  verificacion_fecha date,
  verificacion_nota  text check (verificacion_nota is null or char_length(btrim(verificacion_nota)) between 1 and 500),
  version            integer not null default 1 check (version >= 1),
  creado_por         uuid not null,
  creado_en          timestamptz not null default now(),
  actualizado_por    uuid not null,
  actualizado_en     timestamptz not null default now(),
  check ((estado = 'hecha') = (fecha_real is not null)),
  check ((verificacion_fecha is null) = (verificacion_nota is null)),
  check (verificacion_fecha is null or estado = 'hecha'),
  unique (empresa_id, riesgo_id, numero),
  unique (empresa_id, id),
  foreign key (empresa_id, riesgo_id) references riesgo (empresa_id, id),
  foreign key (empresa_id, responsable_id) references usuario (empresa_id, id),
  foreign key (empresa_id, control_id) references control (empresa_id, id),
  foreign key (empresa_id, creado_por) references usuario (empresa_id, id),
  foreign key (empresa_id, actualizado_por) references usuario (empresa_id, id)
);
create index accion_tratamiento_responsable on accion_tratamiento (empresa_id, responsable_id);
create index accion_tratamiento_pendiente on accion_tratamiento (empresa_id, fecha_objetivo) where estado in ('pendiente', 'en_curso');
create index accion_tratamiento_control on accion_tratamiento (empresa_id, control_id) where control_id is not null;

-- Aprobación del plan de un riesgo por su responsable, registrada con la constancia de su conformidad. La huella es la del contenido del
-- conjunto de acciones al aprobar: si hoy no coincide (o cambió la decisión o el responsable), el plan está de nuevo en borrador.
create table plan_aprobacion (
  id                    uuid primary key default gen_random_uuid(),
  empresa_id            uuid not null references empresa (id),
  riesgo_id             uuid not null,
  numero                integer not null check (numero >= 1),
  huella                text not null check (huella ~ '^[0-9a-f]{64}$'),
  -- «retener» no lleva plan de tratamiento.
  decision              text not null check (decision in ('mitigar', 'transferir', 'evitar')),
  -- El responsable del riesgo que aprueba; quien lo registra es `creado_por`.
  responsable_id        uuid not null,
  constancia_tipo       text not null check (constancia_tipo in ('acta', 'correo', 'reunion', 'otro')),
  constancia_referencia text not null check (char_length(btrim(constancia_referencia)) between 1 and 200),
  constancia_fecha      date not null,
  creado_por            uuid not null,
  creado_en             timestamptz not null default now(),
  unique (empresa_id, riesgo_id, numero),
  unique (empresa_id, id),
  foreign key (empresa_id, riesgo_id) references riesgo (empresa_id, id),
  foreign key (empresa_id, responsable_id) references usuario (empresa_id, id),
  foreign key (empresa_id, creado_por) references usuario (empresa_id, id)
);

alter table accion_tratamiento enable row level security;
alter table accion_tratamiento force row level security;
alter table plan_aprobacion enable row level security;
alter table plan_aprobacion force row level security;

create policy accion_tratamiento_propia on accion_tratamiento for all to sigiso_app
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));
create policy accion_tratamiento_mantenimiento on accion_tratamiento for all to sigiso_owner
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));
create policy plan_aprobacion_propia on plan_aprobacion for all to sigiso_app
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));
create policy plan_aprobacion_mantenimiento on plan_aprobacion for all to sigiso_owner
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));

-- Sin DELETE de acciones para la aplicación; UPDATE solo por columnas (nunca el riesgo, el correlativo ni la autoría).
grant select, insert on accion_tratamiento to sigiso_app;
grant update (descripcion, tipo, responsable_id, fecha_objetivo, fecha_real, estado, nota, control_id, verificacion_fecha, verificacion_nota, version, actualizado_por, actualizado_en)
  on accion_tratamiento to sigiso_app;
-- La aprobación del plan es inmutable para la aplicación: ni UPDATE ni DELETE.
grant select, insert on plan_aprobacion to sigiso_app;
grant select, insert, update, delete on accion_tratamiento to sigiso_owner;
grant select, insert, update, delete on plan_aprobacion to sigiso_owner;
