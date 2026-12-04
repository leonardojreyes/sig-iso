import { crearUnidadDeTrabajoCertificacion } from '@sig/certificacion';
import { conTenant, GestorPools, leerUrls, ROLES_BD } from '@sig/db';
import { crearEmpresaId, type EmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listarEmpresas, registrarMigradas } from './migradas.js';

// Con PostgreSQL real: el comando que deja el hecho `evaluacion.migrada` recorre las empresas, escribe cada hecho en la bitácora de SU
// empresa y repetirlo no duplica.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-00000000d9a1');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-00000000d9b2');
const UA = 'a1a1a1a1-0000-4000-8000-00000000d9a1';
const UB = 'b1b1b1b1-0000-4000-8000-00000000d9b2';
const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('registro de evaluaciones migradas sobre PostgreSQL real', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 4 });
  const owner = () => pools.db('owner');
  // La bitácora es inmutable: un número distinto en cada corrida evita chocar con hechos de corridas anteriores (código de 3 dígitos).
  const numero = 100 + Math.floor(Math.random() * 800);
  const objeto = `evaluacion_riesgo:R-${numero}.E1`;

  const limpiar = async (id: EmpresaId) => {
    await conTenant(owner(), id, async (trx) => {
      for (const tabla of ['riesgo_evaluacion', 'riesgo', 'usuario'])
        await sql`delete from ${sql.table(tabla)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };
  const sembrar = async (id: EmpresaId, slug: string, usuario: string) => {
    const riesgo = `dd000000-0000-4000-8000-${id.slice(-12)}`;
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42')`.execute(
        trx,
      );
      await sql`insert into usuario (id, empresa_id, nombre, correo, rol) values (${usuario}, ${id}, ${'Persona ' + slug}, ${slug + '@example.test'}, 'administrador_sig')`.execute(
        trx,
      );
      await sql`insert into riesgo (id, empresa_id, numero, titulo, probabilidad, impacto, decision, creado_por, actualizado_por) values (${riesgo}, ${id}, ${numero}, 'Viejo', 2, 5, 'mitigar', ${usuario}, ${usuario})`.execute(
        trx,
      );
      await sql`insert into riesgo_evaluacion (empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, migrada, creado_por) values (${id}, ${riesgo}, 1, 'inicial', 2, 5, true, ${usuario})`.execute(
        trx,
      );
    });
  };
  const hechos = (id: EmpresaId) =>
    conTenant(
      owner(),
      id,
      async (trx) =>
        (
          await sql<{
            empresa_id: string;
            actor_tipo: string;
          }>`select empresa_id, actor_tipo from bitacora where empresa_id = ${id} and accion = 'evaluacion.migrada' and objeto = ${objeto}`.execute(
            trx,
          )
        ).rows,
    );
  const registrar = (empresas: readonly string[]) => registrarMigradas(crearUnidadDeTrabajoCertificacion(pools.db('app')), empresas);

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'migra-a', UA);
    await sembrar(B, 'migra-b', UB);
  });
  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  it('el rol de plataforma lista las empresas', async () => {
    expect(await listarEmpresas(pools.db('plataforma'))).toEqual(expect.arrayContaining([A, B]));
  });

  it('deja un hecho del sistema en la bitácora de cada empresa y repetirlo no duplica', async () => {
    expect(await registrar([A, B])).toEqual([
      { empresaId: A, registradas: 1 },
      { empresaId: B, registradas: 1 },
    ]);
    expect(await hechos(A)).toEqual([{ empresa_id: A, actor_tipo: 'sistema' }]);
    expect(await hechos(B)).toEqual([{ empresa_id: B, actor_tipo: 'sistema' }]);
    expect(await registrar([A, B])).toEqual([
      { empresaId: A, registradas: 0 },
      { empresaId: B, registradas: 0 },
    ]);
    expect(await hechos(A)).toHaveLength(1);
  });

  it('si una empresa falla, informa el error y sigue con las demás', async () => {
    const [mala, buena] = await registrar(['no-es-un-uuid', A]);
    expect(mala).toMatchObject({ empresaId: 'no-es-un-uuid', error: expect.any(String) });
    expect(buena).toEqual({ empresaId: A, registradas: 0 });
  });
});
