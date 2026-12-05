import { readFileSync } from 'node:fs';
import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conTenant } from './con-tenant';
import { leerUrls, ROLES_BD } from './configuracion';
import { GestorPools } from './pools';

// AISLAMIENTO ENTRE EMPRESAS (regla 2) del historial de evaluaciones de riesgos (ADR 038, migración 0028): con la sesión de A se intenta
// leer o tocar lo de B y debe fallar; el historial es inmutable para la aplicación; el backfill solo AGREGA filas «migradas» y las
// copias congeladas de la Declaración no cambian. Corre contra PostgreSQL real con el esquema migrado.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-000000000028');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-000000000029');
const UA = 'a1a1a1a1-0000-4000-8000-000000000028';
const UB = 'b1b1b1b1-0000-4000-8000-000000000029';
const RA = 'ea000000-0000-4000-8000-000000000028';
const RA2 = 'ea000000-0000-4000-8000-000000000038'; // riesgo «viejo», sin evaluaciones: lo recoge el backfill
const RB = 'eb000000-0000-4000-8000-000000000029';

const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('aislamiento entre empresas: evaluaciones de riesgos (PostgreSQL real)', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 5 });
  const app = () => pools.db('app');
  const owner = () => pools.db('owner');

  const evaluar = (
    empresa: typeof A,
    riesgo: string,
    usuario: string,
    numero: number,
    tipo = 'inicial',
    motivo: string | null = null,
    criterios: number | null = null,
  ) =>
    sql`insert into riesgo_evaluacion (empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, motivo, criterios_version, creado_por)
      values (${empresa}, ${riesgo}, ${numero}, ${tipo}, 3, 4, ${motivo}, ${criterios}, ${usuario})`;

  const sembrar = async (id: typeof A, slug: string, usuario: string, riesgo: string) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42') on conflict do nothing`.execute(
        trx,
      );
      await sql`insert into usuario (id, empresa_id, nombre, correo) values (${usuario}, ${id}, ${'Persona ' + slug}, ${slug + '@example.test'}) on conflict do nothing`.execute(
        trx,
      );
      await sql`insert into riesgo (id, empresa_id, numero, titulo, probabilidad, impacto, decision, creado_por, actualizado_por)
        values (${riesgo}, ${id}, 1, ${'Riesgo de ' + slug}, 3, 4, 'mitigar', ${usuario}, ${usuario}) on conflict do nothing`.execute(trx);
      await evaluar(id, riesgo, usuario, 1).execute(trx);
    });
  };
  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const t of ['declaracion_riesgo', 'declaracion_version', 'riesgo_evaluacion', 'riesgo', 'criterios_version', 'usuario'])
        await sql`delete from ${sql.table(t)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'evl-a', UA, RA);
    await sembrar(B, 'evl-b', UB, RB);
  });
  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  it('A solo ve lo suyo y no puede leer lo de B ni pidiéndolo por su empresa', async () => {
    const r = await conTenant(app(), A, (trx) => sql<{ empresa_id: string }>`select empresa_id from riesgo_evaluacion`.execute(trx));
    expect(r.rows.map((f) => f.empresa_id)).toEqual([A]);
    expect((await conTenant(app(), A, (trx) => sql`select 1 from riesgo_evaluacion where empresa_id = ${B}`.execute(trx))).rows).toEqual(
      [],
    );
  });

  it('A no puede evaluar en nombre de B, ni un riesgo de B, ni apuntar a una persona de B', async () => {
    await expect(conTenant(app(), A, (trx) => evaluar(B, RB, UB, 2, 'revision').execute(trx))).rejects.toThrow();
    await expect(conTenant(app(), A, (trx) => evaluar(A, RB, UA, 2, 'revision').execute(trx))).rejects.toThrow(); // clave foránea compuesta con el riesgo
    await expect(conTenant(app(), A, (trx) => evaluar(A, RA, UB, 2, 'revision').execute(trx))).rejects.toThrow(); // clave foránea compuesta con la persona
  });

  it('sin empresa en el contexto no se lee nada (falla)', async () => {
    await expect(
      app()
        .selectFrom('riesgo_evaluacion' as never)
        .selectAll()
        .execute(),
    ).rejects.toThrow();
  });

  it('es inmutable para la aplicación: ni UPDATE ni DELETE, ni de lo propio ni de lo ajeno', async () => {
    for (const e of [A, B]) {
      await expect(
        conTenant(app(), A, (trx) => sql`update riesgo_evaluacion set probabilidad = 5 where empresa_id = ${e}`.execute(trx)),
      ).rejects.toThrow();
      await expect(conTenant(app(), A, (trx) => sql`delete from riesgo_evaluacion where empresa_id = ${e}`.execute(trx))).rejects.toThrow();
    }
    const visto = await conTenant(owner(), B, (trx) => sql<{ p: number }>`select probabilidad as p from riesgo_evaluacion`.execute(trx));
    expect(visto.rows[0]?.p).toBe(3);
  });

  it('el número es único por riesgo (E1, E2…) y se puede repetir en otro riesgo', async () => {
    await expect(conTenant(app(), A, (trx) => evaluar(A, RA, UA, 1, 'revision').execute(trx))).rejects.toThrow();
    const nueva = await conTenant(app(), A, (trx) => evaluar(A, RA, UA, 2, 'revaluacion', 'periodica').execute(trx));
    expect(nueva.numAffectedRows ?? 0n).toBe(1n);
  });

  it('las listas cerradas, los rangos y el motivo obligatorio de la revaluación se comprueban en la base', async () => {
    const malo = (tipo: string, motivo: string | null, p = 3, i = 3) =>
      conTenant(owner(), A, (trx) =>
        sql`insert into riesgo_evaluacion (empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, motivo, creado_por)
          values (${A}, ${RA}, 9, ${tipo}, ${p}, ${i}, ${motivo}, ${UA})`.execute(trx),
      );
    await expect(malo('inventado', null)).rejects.toThrow(); // tipo fuera de la lista
    await expect(malo('revaluacion', null)).rejects.toThrow(); // la revaluación exige motivo
    await expect(malo('revaluacion', 'porque si')).rejects.toThrow(); // motivo fuera de la lista
    await expect(malo('inicial', 'periodica')).rejects.toThrow(); // el análisis inicial no lleva motivo
    await expect(malo('revision', null, 0)).rejects.toThrow();
    await expect(malo('revision', null, 3, 6)).rejects.toThrow();
    await expect(
      conTenant(owner(), A, (trx) =>
        sql`insert into riesgo_evaluacion (empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, nota, creado_por)
          values (${A}, ${RA}, 9, 'revision', 3, 3, ${'x'.repeat(501)}, ${UA})`.execute(trx),
      ),
    ).rejects.toThrow(); // nota demasiado larga
  });

  it('la versión de criterios debe ser de la empresa; sin versión rige la escala por omisión', async () => {
    await expect(conTenant(app(), A, (trx) => evaluar(A, RA, UA, 7, 'revision', null, 5).execute(trx))).rejects.toThrow(); // A no tiene la versión 5
    const sinVersion = await conTenant(app(), A, (trx) => evaluar(A, RA, UA, 7, 'revision', null, null).execute(trx));
    expect(sinVersion.numAffectedRows ?? 0n).toBe(1n);
  });

  it('la aplicación puede cambiar escenario y próxima revisión de SU riesgo, pero no el de otra empresa ni la autoría', async () => {
    const cambio = await conTenant(app(), A, (trx) =>
      sql`update riesgo set escenario = 'Se pierde un portátil con datos', proxima_revision = '2027-11-25' where id = ${RA}`.execute(trx),
    );
    expect(cambio.numAffectedRows ?? 0n).toBe(1n);
    const ajeno = await conTenant(app(), A, (trx) => sql`update riesgo set escenario = 'x' where id = ${RB}`.execute(trx));
    expect(ajeno.numAffectedRows ?? 0n).toBe(0n);
    await expect(conTenant(app(), A, (trx) => sql`update riesgo set creado_por = ${UA} where id = ${RA}`.execute(trx))).rejects.toThrow();
    await expect(
      conTenant(owner(), A, (trx) => sql`update riesgo set escenario = ${'x'.repeat(501)} where id = ${RA}`.execute(trx)),
    ).rejects.toThrow();
  });

  describe('renombre aceptar → retener y copias congeladas', () => {
    it('el riesgo acepta «retener» (con responsable) y ya no «aceptar»', async () => {
      await expect(
        conTenant(app(), A, (trx) => sql`update riesgo set decision = 'aceptar', responsable_id = ${UA} where id = ${RA}`.execute(trx)),
      ).rejects.toThrow();
      await expect(
        conTenant(app(), A, (trx) => sql`update riesgo set decision = 'retener' where id = ${RA}`.execute(trx)),
      ).rejects.toThrow(); // sin responsable
      const ok = await conTenant(app(), A, (trx) =>
        sql`update riesgo set decision = 'retener', responsable_id = ${UA} where id = ${RA}`.execute(trx),
      );
      expect(ok.numAffectedRows ?? 0n).toBe(1n);
    });

    it('la copia congelada de la Declaración conserva «aceptar» y no la toca ni la migración ni el backfill', async () => {
      const VID = 'dd000000-0000-4000-8000-000000000028';
      await conTenant(owner(), A, async (trx) => {
        await sql`insert into declaracion_version (id, empresa_id, numero, total, aplican, no_aplican, sin_control, aprobada_por, escala_max, corte_medio, corte_alto, corte_critico, con_motivo, riesgos_vigentes)
          values (${VID}, ${A}, 1, 1, 1, 0, 0, ${UA}, 5, 4, 9, 16, 0, 1)`.execute(trx);
        await sql`insert into declaracion_riesgo (empresa_id, version_id, codigo, titulo, probabilidad, impacto, nivel, decision, responsable_id)
          values (${A}, ${VID}, 'R-001', 'Congelado', 3, 4, 'alto', 'aceptar', ${UA})`.execute(trx);
      });
      const instantanea = () => conTenant(owner(), A, (trx) => sql<{ decision: string }>`select decision from declaracion_riesgo where version_id = ${VID}`.execute(trx));
      expect((await instantanea()).rows).toEqual([{ decision: 'aceptar' }]);
      await conTenant(owner(), A, (trx) => ejecutarBackfill(trx));
      expect((await instantanea()).rows).toEqual([{ decision: 'aceptar' }]);
    });

    it('una copia nueva puede congelar «retener», y la base sigue rechazando cualquier otra decisión', async () => {
      const VID = 'dd000000-0000-4000-8000-000000000028';
      const insertar = (decision: string) =>
        conTenant(owner(), A, (trx) =>
          sql`insert into declaracion_riesgo (empresa_id, version_id, codigo, titulo, probabilidad, impacto, nivel, decision, responsable_id)
            values (${A}, ${VID}, 'R-002', 'Nuevo', 2, 2, 'bajo', ${decision}, ${UA})`.execute(trx),
        );
      await expect(insertar('ignorar')).rejects.toThrow();
      expect((await insertar('retener')).numAffectedRows ?? 0n).toBe(1n);
    });
  });

  describe('backfill de evaluaciones iniciales «migradas»', () => {
    it('agrega una evaluación inicial migrada a un riesgo viejo, solo agrega y es idempotente', async () => {
      await conTenant(owner(), A, (trx) =>
        sql`insert into riesgo (id, empresa_id, numero, titulo, probabilidad, impacto, decision, creado_por, actualizado_por)
          values (${RA2}, ${A}, 2, 'Riesgo viejo', 2, 5, 'mitigar', ${UA}, ${UA})`.execute(trx),
      );
      const todas = () =>
        conTenant(owner(), A, (trx) =>
          sql<{
            riesgo_id: string;
            tipo: string;
            numero: number;
            migrada: boolean;
            probabilidad: number;
            impacto: number;
            criterios_version: number | null;
          }>`
        select riesgo_id, tipo, numero, migrada, probabilidad, impacto, criterios_version from riesgo_evaluacion order by riesgo_id, numero`.execute(
            trx,
          ),
        );
      const antes = (await todas()).rows.filter((f) => f.riesgo_id !== RA2);
      await conTenant(owner(), A, (trx) => ejecutarBackfill(trx));
      const despues = (await todas()).rows;
      expect(despues.filter((f) => f.riesgo_id !== RA2)).toEqual(antes); // no toca lo existente
      expect(despues.filter((f) => f.riesgo_id === RA2)).toEqual([
        { riesgo_id: RA2, tipo: 'inicial', numero: 1, migrada: true, probabilidad: 2, impacto: 5, criterios_version: null },
      ]);
      await conTenant(owner(), A, (trx) => ejecutarBackfill(trx));
      expect((await todas()).rows).toEqual(despues); // repetirlo no cambia nada
    });
  });
});

/** Ejecuta, tal como está en la migración, el bloque delimitado por `-- inicio backfill` y `-- fin backfill`. */
const ejecutarBackfill = async (trx: Parameters<Parameters<typeof conTenant>[2]>[0]) => {
  const texto = readFileSync(new URL('../migrations/0028_evaluacion_riesgos.sql', import.meta.url), 'utf8');
  const bloque = /-- inicio backfill\n([\s\S]*?)-- fin backfill/.exec(texto)?.[1];
  if (!bloque) throw new Error('la migración 0028 no delimita su backfill');
  await sql.raw(bloque).execute(trx);
};
