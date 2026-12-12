-- 0034 — No conformidades y acciones correctivas (ADR 042). Datos de la empresa: todo lleva empresa_id, RLS forzado y claves
-- foráneas compuestas (empresa_id, id). Una NC y sus registros no se borran: se anulan o se cierran. La verificación de eficacia
-- es append-only. Estas tablas NO van a la bitácora desde la base: la aplicación registra los eventos (ADR 028).

create table nc (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references empresa (id),
  -- Correlativo por empresa; el código («NC-001») se deriva y no se reutiliza.
  numero          integer not null check (numero >= 1),
  codigo          text generated always as ('NC-' || lpad(numero::text, 3, '0')) stored,
  origen          text not null check (origen in ('auditoria', 'queja', 'incidente', 'indicador', 'otro')),
  -- Hallazgo de auditoría de donde sale; solo si el origen es «auditoria». Una NC por hallazgo.
  hallazgo_id     uuid,
  gravedad        text not null check (gravedad in ('mayor', 'menor')),
  descripcion     text not null check (char_length(btrim(descripcion)) between 1 and 500),
  -- Causa raíz: obligatoria desde «en_tratamiento» (la regla de transición la comprueba el dominio).
  causa_metodo    text check (causa_metodo is null or causa_metodo in ('5_porques', 'ishikawa', 'otro')),
  causa_texto     text check (causa_texto is null or char_length(btrim(causa_texto)) between 1 and 1000),
  estado          text not null default 'abierta'
                  check (estado in ('abierta', 'en_tratamiento', 'en_verificacion', 'cerrada', 'anulada')),
  anulacion_motivo text check (anulacion_motivo is null or anulacion_motivo in ('duplicado', 'error_de_registro', 'otro')),
  anulado_por     uuid,
  anulado_en      timestamptz,
  -- Responsable del tratamiento; no puede verificarla (lo comprueba el dominio).
  responsable_id  uuid not null,
  registrado_por  uuid not null,
  version         integer not null default 1 check (version >= 1),
  creado_por      uuid not null,
  creado_en       timestamptz not null default now(),
  actualizado_por uuid not null,
  actualizado_en  timestamptz not null default now(),
  unique (empresa_id, id),
  unique (empresa_id, numero),
  constraint nc_origen_hallazgo check ((origen = 'auditoria') = (hallazgo_id is not null)),
  constraint nc_anulacion check ((estado = 'anulada') = (anulado_en is not null)),
  constraint nc_causa_completa check ((causa_metodo is null) = (causa_texto is null)),
  foreign key (empresa_id, hallazgo_id) references hallazgo (empresa_id, id),
  foreign key (empresa_id, responsable_id) references usuario (empresa_id, id),
  foreign key (empresa_id, registrado_por) references usuario (empresa_id, id),
  foreign key (empresa_id, creado_por) references usuario (empresa_id, id),
  foreign key (empresa_id, actualizado_por) references usuario (empresa_id, id),
  foreign key (empresa_id, anulado_por) references usuario (empresa_id, id)
);
create unique index nc_un_hallazgo on nc (empresa_id, hallazgo_id) where hallazgo_id is not null;
create index nc_estado on nc (empresa_id, estado);

create table nc_accion (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references empresa (id),
  nc_id           uuid not null,
  numero          integer not null check (numero >= 1),
  descripcion     text not null check (char_length(btrim(descripcion)) between 1 and 500),
  responsable_id  uuid not null,
  vencimiento     date not null,
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'hecha', 'cancelada')),
  version         integer not null default 1 check (version >= 1),
  creado_por      uuid not null,
  creado_en       timestamptz not null default now(),
  actualizado_por uuid not null,
  actualizado_en  timestamptz not null default now(),
  unique (empresa_id, id),
  unique (empresa_id, nc_id, numero),
  foreign key (empresa_id, nc_id) references nc (empresa_id, id),
  foreign key (empresa_id, responsable_id) references usuario (empresa_id, id),
  foreign key (empresa_id, creado_por) references usuario (empresa_id, id),
  foreign key (empresa_id, actualizado_por) references usuario (empresa_id, id)
);
create index nc_accion_nc on nc_accion (empresa_id, nc_id);

-- Verificación de eficacia: cada intento queda, no se sobrescribe ni se borra.
create table nc_verificacion (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references empresa (id),
  nc_id           uuid not null,
  numero          integer not null check (numero >= 1),
  resultado       text not null check (resultado in ('eficaz', 'ineficaz')),
  nota            text not null check (char_length(btrim(nota)) between 1 and 1000),
  verificado_por  uuid not null,
  verificado_en   timestamptz not null default now(),
  unique (empresa_id, id),
  unique (empresa_id, nc_id, numero),
  foreign key (empresa_id, nc_id) references nc (empresa_id, id),
  foreign key (empresa_id, verificado_por) references usuario (empresa_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['nc', 'nc_accion', 'nc_verificacion']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for all to sigiso_app using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()))', t || '_propio', t);
    execute format('create policy %I on %I for all to sigiso_owner using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()))', t || '_mantenimiento', t);
    execute format('grant select, insert, update, delete on %I to sigiso_owner', t);
  end loop;
end $$;

-- Mínimo privilegio: la aplicación no borra nada y solo cambia columnas de negocio y de versión.
grant select, insert on nc to sigiso_app;
grant update (origen, hallazgo_id, gravedad, descripcion, causa_metodo, causa_texto, estado, anulacion_motivo, anulado_por, anulado_en,
              responsable_id, registrado_por, version, actualizado_por, actualizado_en) on nc to sigiso_app;
grant select, insert on nc_accion to sigiso_app;
grant update (descripcion, responsable_id, vencimiento, estado, version, actualizado_por, actualizado_en) on nc_accion to sigiso_app;
-- La verificación de eficacia es inmutable: solo se lee e inserta.
grant select, insert on nc_verificacion to sigiso_app;
