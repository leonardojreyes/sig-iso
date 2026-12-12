import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conTenant } from './con-tenant';
import { leerUrls, ROLES_BD } from './configuracion';
import { GestorPools } from './pools';

// AISLAMIENTO ENTRE EMPRESAS (regla 2) e INMUTABILIDAD de la copia congelada ampliada (0032, tarea 31): evaluación inicial y residual,
// aceptación, conteo de acciones, criterios usados y activos ligados. Además comprueba que lo nuevo no tiene columnas de texto libre.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-0000000000f8');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-0000000000f9');
const UA = 'a1a1a1a1-0000-4000-8000-0000000000f8';
const UB = 'b1b1b1b1-0000-4000-8000-0000000000f9';
const VA = 'da000000-0000-4000-8000-0000000000f8';
const VB = 'db000000-0000-4000-8000-0000000000f9';
const ACT_A = 'ac000000-0000-4000-8000-0000000000f8';
const ACT_B = 'ac000000-0000-4000-8000-0000000000f9';

const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('copia congelada ampliada de la Declaración (0032, PostgreSQL real)', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 5 });
  const app = () => pools.db('app');
  const owner = () => pools.db('owner');

  const sembrar = async (id: typeof A, slug: string, usuario: string, ver: string, activo: string) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42') on conflict do nothing`.execute(
        trx,
      );
      await sql`insert into usuario (id, empresa_id, nombre, correo) values (${usuario}, ${id}, ${'Persona ' + slug}, ${slug + '@example.test'}) on conflict do nothing`.execute(
        trx,
      );
      await sql`insert into declaracion_version (id, empresa_id, numero, total, aplican, no_aplican, sin_control, aprobada_por, escala_max, corte_medio, corte_alto, corte_critico, con_motivo, riesgos_vigentes)
        values (${ver}, ${id}, 1, 1, 1, 0, 0, ${usuario}, 5, 5, 10, 16, 1, 1)`.execute(trx);
      await sql`insert into declaracion_riesgo (empresa_id, version_id, codigo, titulo, probabilidad, impacto, nivel, decision, responsable_id,
          evaluacion_inicial_probabilidad, evaluacion_inicial_impacto, evaluacion_inicial_nivel, residual_probabilidad, residual_impacto, residual_nivel,
          aceptacion_estado, aceptada_por, aceptada_en, acciones_pendientes, acciones_en_curso, acciones_hechas, acciones_canceladas, criterios_version)
        values (${id}, ${ver}, 'R-001', ${'Riesgo de ' + slug}, 3, 4, 'alto', 'mitigar', ${usuario},
          3, 4, 'alto', 2, 2, 'bajo', 'vigente', ${usuario}, now(), 1, 1, 2, 0, 1)`.execute(trx);
      await sql`insert into activo (id, empresa_id, numero, nombre, tipo, clasificacion, responsable_id, creado_por, actualizado_por)
        values (${activo}, ${id}, 1, ${'Activo de ' + slug}, 'informacion', 'confidencial', ${usuario}, ${usuario}, ${usuario})`.execute(trx);
      await sql`insert into declaracion_riesgo_activo (empresa_id, version_id, riesgo_codigo, activo_id, clasificacion)
        values (${id}, ${ver}, 'R-001', ${activo}, 'confidencial')`.execute(trx);
    });
  };
  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const t of ['declaracion_riesgo_activo', 'declaracion_riesgo', 'declaracion_version', 'activo', 'usuario'])
        await sql`delete from ${sql.table(t)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'cc-a', UA, VA, ACT_A);
    await sembrar(B, 'cc-b', UB, VB, ACT_B);
  });
  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  it('riesgo_activo: A solo ve lo suyo y no puede leer lo de B', async () => {
    const r = await conTenant(app(), A, (trx) =>
      sql<{ empresa_id: string }>`select empresa_id from declaracion_riesgo_activo`.execute(trx),
    );
    expect(r.rows.map((f) => f.empresa_id)).toEqual([A]);
    const cruce = await conTenant(app(), A, (trx) =>
      sql`select 1 from declaracion_riesgo_activo where empresa_id = ${B} or version_id = ${VB}`.execute(trx),
    );
    expect(cruce.rows).toEqual([]);
  });

  it('riesgo_activo es inmutable para la aplicación: no modifica ni borra, ni lo propio ni lo de B', async () => {
    await expect(
      conTenant(app(), A, (trx) =>
        sql`update declaracion_riesgo_activo set clasificacion = 'publica' where empresa_id = ${A}`.execute(trx),
      ),
    ).rejects.toThrow();
    await expect(
      conTenant(app(), A, (trx) => sql`delete from declaracion_riesgo_activo where empresa_id = ${A}`.execute(trx)),
    ).rejects.toThrow();
    await expect(
      conTenant(app(), A, (trx) => sql`delete from declaracion_riesgo_activo where empresa_id = ${B}`.execute(trx)),
    ).rejects.toThrow();
    const quedan = await conTenant(app(), B, (trx) => sql`select 1 from declaracion_riesgo_activo`.execute(trx));
    expect(quedan.rows).toHaveLength(1);
  });

  it('no se puede escribir en la copia de otra empresa, ni apuntando a un activo ajeno o inexistente', async () => {
    await expect(
      conTenant(app(), A, (trx) =>
        sql`insert into declaracion_riesgo_activo (empresa_id, version_id, riesgo_codigo, activo_id, clasificacion)
          values (${B}, ${VB}, 'R-001', ${ACT_B}, 'publica')`.execute(trx),
      ),
    ).rejects.toThrow();
    await expect(
      conTenant(owner(), A, (trx) =>
        sql`insert into declaracion_riesgo_activo (empresa_id, version_id, riesgo_codigo, activo_id, clasificacion)
          values (${A}, ${VA}, 'R-001', ${ACT_B}, 'publica')`.execute(trx),
      ),
    ).rejects.toThrow();
    await expect(
      conTenant(owner(), A, (trx) =>
        sql`insert into declaracion_riesgo_activo (empresa_id, version_id, riesgo_codigo, activo_id, clasificacion)
          values (${A}, ${VA}, 'R-001', 'ffffffff-0000-4000-8000-0000000000f8', 'publica')`.execute(trx),
      ),
    ).rejects.toThrow();
  });

  it('la aceptación de un riesgo de A no puede apuntar a una persona de B', async () => {
    await expect(
      conTenant(owner(), A, (trx) =>
        sql`insert into declaracion_riesgo (empresa_id, version_id, codigo, titulo, probabilidad, impacto, nivel, decision, responsable_id,
          evaluacion_inicial_probabilidad, evaluacion_inicial_impacto, evaluacion_inicial_nivel, residual_probabilidad, residual_impacto, residual_nivel,
          aceptacion_estado, aceptada_por, aceptada_en, criterios_version)
        values (${A}, ${VA}, 'R-011', 'Ajena', 2, 2, 'bajo', 'mitigar', ${UA}, 2, 2, 'bajo', 1, 1, 'bajo', 'vigente', ${UB}, now(), 1)`.execute(trx),
      ),
    ).rejects.toThrow();
  });

  it('la copia ampliada de riesgos no deja modificar ni borrar la evaluación congelada', async () => {
    await expect(
      conTenant(app(), A, (trx) => sql`update declaracion_riesgo set residual_nivel = 'critico' where empresa_id = ${A}`.execute(trx)),
    ).rejects.toThrow();
    await expect(conTenant(app(), A, (trx) => sql`delete from declaracion_riesgo where empresa_id = ${A}`.execute(trx))).rejects.toThrow();
  });

  it('rechaza una copia a medias: estado de aceptación sin evaluación inicial', async () => {
    await expect(
      conTenant(owner(), A, (trx) =>
        sql`insert into declaracion_riesgo (empresa_id, version_id, codigo, titulo, probabilidad, impacto, nivel, decision, responsable_id, aceptacion_estado)
        values (${A}, ${VA}, 'R-009', 'Medio', 2, 2, 'bajo', 'mitigar', ${UA}, 'vigente')`.execute(trx),
      ),
    ).rejects.toThrow();
  });

  it('rechaza un residual sin evaluación inicial', async () => {
    await expect(
      conTenant(owner(), A, (trx) =>
        sql`insert into declaracion_riesgo (empresa_id, version_id, codigo, titulo, probabilidad, impacto, nivel, decision, responsable_id,
          residual_probabilidad, residual_impacto, residual_nivel)
        values (${A}, ${VA}, 'R-010', 'Medio', 2, 2, 'bajo', 'mitigar', ${UA}, 1, 1, 'bajo')`.execute(trx),
      ),
    ).rejects.toThrow();
  });

  it('en lo que añade la 0032 solo hay texto de enum, nunca texto libre', async () => {
    const r = await sql<{ table_name: string; column_name: string; data_type: string }>`
      select table_name, column_name, data_type from information_schema.columns
      where table_schema = 'public' and table_name in ('declaracion_riesgo', 'declaracion_riesgo_activo')`.execute(owner());
    const nuevasTexto = r.rows
      .filter((c) => c.table_name === 'declaracion_riesgo_activo' || [
        'evaluacion_inicial_nivel', 'residual_nivel', 'aceptacion_estado', 'aceptada_por', 'aceptada_en', 'acciones_pendientes',
        'acciones_en_curso', 'acciones_hechas', 'acciones_canceladas', 'criterios_version', 'residual_probabilidad', 'residual_impacto',
        'evaluacion_inicial_probabilidad', 'evaluacion_inicial_impacto',
      ].includes(c.column_name))
      .filter((c) => /text|character/.test(c.data_type))
      .map((c) => `${c.table_name}.${c.column_name}`)
      .sort();
    expect(nuevasTexto).toEqual([
      'declaracion_riesgo.aceptacion_estado',
      'declaracion_riesgo.evaluacion_inicial_nivel',
      'declaracion_riesgo.residual_nivel',
      'declaracion_riesgo_activo.clasificacion',
      'declaracion_riesgo_activo.riesgo_codigo',
    ]);
  });
});
