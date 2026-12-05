-- 0028 — Historial de evaluaciones de riesgos, escenario, próxima revisión y renombre de la decisión «aceptar» → «retener»
-- (Gestión de riesgos completa, ADR 038). Datos «Confidenciales de la empresa»: todo lleva empresa_id y RLS forzado.
-- `riesgo_evaluacion` es un historial APPEND-ONLY: la aplicación solo lee e inserta. `riesgo.probabilidad` e `impacto` siguen siendo el
-- análisis vigente (el de la última evaluación); la coherencia la mantiene el caso de uso en la misma transacción y la comprueba una
-- prueba de integración. Las copias congeladas de la Declaración (`declaracion_*`) NO se tocan: conservan «aceptar» tal como se aprobaron.

create table riesgo_evaluacion (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references empresa (id),
  riesgo_id         uuid not null,
  -- Correlativo por riesgo («E1», «E2»…); el objeto de la bitácora es `evaluacion:R-001.E2`.
  numero            integer not null check (numero >= 1),
  tipo              text not null check (tipo in ('inicial', 'revaluacion', 'revision', 'residual')),
  probabilidad      smallint not null check (probabilidad between 1 and 5),
  impacto           smallint not null check (impacto between 1 and 5),
  -- Solo la revaluación lleva motivo (lista cerrada); el análisis inicial no.
  motivo            text check (motivo is null or motivo in ('periodica', 'cambio_significativo', 'incidente', 'tras_tratamiento', 'cambio_criterios_contexto')),
  nota              text check (nota is null or char_length(btrim(nota)) between 1 and 500),
  -- Con qué versión de criterios se evaluó; nulo = escala «por omisión» de la herramienta (no hay fila que referenciar).
  criterios_version integer check (criterios_version is null or criterios_version >= 1),
  -- Verdadera en las evaluaciones iniciales que creó esta migración para riesgos anteriores a ella.
  migrada           boolean not null default false,
  creado_por        uuid not null,
  creado_en         timestamptz not null default now(),
  check (tipo <> 'revaluacion' or motivo is not null),
  check (tipo <> 'inicial' or motivo is null),
  check (not migrada or tipo = 'inicial'),
  unique (empresa_id, riesgo_id, numero),
  unique (empresa_id, id),
  foreign key (empresa_id, riesgo_id) references riesgo (empresa_id, id),
  foreign key (empresa_id, criterios_version) references criterios_version (empresa_id, version),
  foreign key (empresa_id, creado_por) references usuario (empresa_id, id)
);
create index riesgo_evaluacion_riesgo on riesgo_evaluacion (empresa_id, riesgo_id, numero desc);

alter table riesgo_evaluacion enable row level security;
alter table riesgo_evaluacion force row level security;

create policy riesgo_evaluacion_propia on riesgo_evaluacion for all to sigiso_app
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));
create policy riesgo_evaluacion_mantenimiento on riesgo_evaluacion for all to sigiso_owner
  using (empresa_id = (select app_tenant_id())) with check (empresa_id = (select app_tenant_id()));

-- Inmutable para la aplicación: ni UPDATE ni DELETE.
grant select, insert on riesgo_evaluacion to sigiso_app;
grant select, insert, update, delete on riesgo_evaluacion to sigiso_owner;

-- Escenario y próxima revisión. Nulos para los riesgos anteriores: que el escenario y el responsable sean obligatorios lo decide la
-- aplicación (no `NOT NULL`), y esos riesgos se listan como «incompleto». Sin fecha, la próxima revisión se deriva de la última evaluación.
alter table riesgo
  add column escenario        text check (escenario is null or char_length(btrim(escenario)) between 1 and 500),
  add column proxima_revision date;

grant update (escenario, proxima_revision) on riesgo to sigiso_app;

-- Datos y restricciones se cambian con la RLS suspendida solo durante esta migración (precedente: 0012), y se vuelve a forzar al final.
alter table riesgo no force row level security;
alter table riesgo_evaluacion no force row level security;

-- Renombre «aceptar» → «retener»: «aceptar» se confundía con la ACEPTACIÓN formal del riesgo residual. Solo cambia `riesgo`.
alter table riesgo drop constraint riesgo_decision_check;
alter table riesgo drop constraint riesgo_check;
update riesgo set decision = 'retener' where decision = 'aceptar';
alter table riesgo add constraint riesgo_decision_check check (decision in ('mitigar', 'retener', 'transferir', 'evitar'));
-- Retener un riesgo exige que alguien responda por él (también lo comprueba el dominio).
alter table riesgo add constraint riesgo_retener_exige_responsable check (decision <> 'retener' or responsable_id is not null);

-- La copia congelada solo AMPLÍA su lista: las filas ya aprobadas conservan «aceptar» (no se actualizan), y las copias nuevas
-- congelan «retener». Al leer una versión antigua, el adaptador muestra «aceptar» como «retener».
alter table declaracion_riesgo drop constraint declaracion_riesgo_decision_check;
alter table declaracion_riesgo add constraint declaracion_riesgo_decision_check check (decision in ('mitigar', 'aceptar', 'retener', 'transferir', 'evitar'));

-- Backfill: cada riesgo anterior recibe UNA evaluación inicial «migrada» con el análisis que tenía vigente (el inicial original no se
-- conserva). Solo AGREGA filas, nunca toca otras ni las copias congeladas, y repetirlo no hace nada. La prueba de aislamiento ejecuta este
-- mismo bloque, por eso va delimitado.
-- inicio backfill
insert into riesgo_evaluacion (empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, migrada, creado_por, creado_en)
select r.empresa_id, r.id, 1, 'inicial', r.probabilidad, r.impacto, true, r.creado_por, r.creado_en
from riesgo r
where not exists (select 1 from riesgo_evaluacion e where e.empresa_id = r.empresa_id and e.riesgo_id = r.id);
-- fin backfill

alter table riesgo force row level security;
alter table riesgo_evaluacion force row level security;
