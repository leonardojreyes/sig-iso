import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conTenant } from './con-tenant';
import { leerUrls, ROLES_BD } from './configuracion';
import { GestorPools } from './pools';

// AISLAMIENTO ENTRE EMPRESAS (regla 2) de las no conformidades y sus acciones y verificaciones (0034, ADR 042).
// La empresa B no lee, no cambia y no inserta en A; las tablas no se borran; la verificación es inmutable.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-0000000000e1');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-0000000000e2');
const UA = 'a1a1a1a1-0000-4000-8000-0000000000e1';
const UB = 'b1b1b1b1-0000-4000-8000-0000000000e2';
const NC_A = 'e0000000-0000-4000-8000-0000000000a1';
const ACC_A = 'e0000000-0000-4000-8000-0000000000a2';
const VER_A = 'e0000000-0000-4000-8000-0000000000a3';

const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('no conformidades: aislamiento entre empresas (0034, PostgreSQL real)', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 5 });
  const app = () => pools.db('app');
  const owner = () => pools.db('owner');

  const sembrarEmpresa = async (id: typeof A, slug: string, usuario: string) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42')`.execute(trx);
      await sql`insert into usuario (id, empresa_id, nombre, correo) values (${usuario}, ${id}, ${'Persona ' + slug}, ${slug + '@example.test'})`.execute(trx);
    });
  };
  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const t of ['nc_verificacion', 'nc_accion', 'nc', 'usuario'])
        await sql`delete from ${sql.table(t)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrarEmpresa(A, 'nc-a', UA);
    await sembrarEmpresa(B, 'nc-b', UB);
    await conTenant(app(), A, async (trx) => {
      await sql`insert into nc (id, empresa_id, numero, origen, gravedad, descripcion, responsable_id, registrado_por, creado_por, actualizado_por)
        values (${NC_A}, ${A}, 1, 'queja', 'menor', 'Queja de prueba', ${UA}, ${UA}, ${UA}, ${UA})`.execute(trx);
      await sql`insert into nc_accion (id, empresa_id, nc_id, numero, descripcion, responsable_id, vencimiento, creado_por, actualizado_por)
        values (${ACC_A}, ${A}, ${NC_A}, 1, 'Accion de prueba', ${UA}, '2027-01-31', ${UA}, ${UA})`.execute(trx);
      await sql`insert into nc_verificacion (id, empresa_id, nc_id, numero, resultado, nota, verificado_por)
        values (${VER_A}, ${A}, ${NC_A}, 1, 'eficaz', 'Verificada', ${UA})`.execute(trx);
    });
  });

  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  it('la empresa B no ve ninguna no conformidad, acción ni verificación de A', async () => {
    for (const t of ['nc', 'nc_accion', 'nc_verificacion']) {
      const filas = await conTenant(app(), B, async (trx) => sql<{ id: string }>`select id from ${sql.table(t)}`.execute(trx));
      expect({ t, ids: filas.rows.map((f) => f.id) }).toEqual({ t, ids: [] });
    }
  });

  it('la empresa B no puede cambiar la NC de A (no afecta ninguna fila)', async () => {
    const r = await conTenant(app(), B, async (trx) =>
      sql`update nc set descripcion = 'cambiada por B' where id = ${NC_A}`.execute(trx),
    );
    expect(Number(r.numAffectedRows ?? 0)).toBe(0);
  });

  it('la empresa B no puede insertar una NC con el identificador de A', async () => {
    await expect(
      conTenant(app(), B, async (trx) =>
        sql`insert into nc (empresa_id, numero, origen, gravedad, descripcion, responsable_id, registrado_por, creado_por, actualizado_por)
          values (${A}, 9, 'queja', 'menor', 'Intento', ${UB}, ${UB}, ${UB}, ${UB})`.execute(trx),
      ),
    ).rejects.toThrow();
  });

  it('una acción de B no puede apuntar a una NC de A', async () => {
    await expect(
      conTenant(app(), B, async (trx) =>
        sql`insert into nc_accion (empresa_id, nc_id, numero, descripcion, responsable_id, vencimiento, creado_por, actualizado_por)
          values (${B}, ${NC_A}, 1, 'Acción cruzada', ${UB}, '2027-01-31', ${UB}, ${UB})`.execute(trx),
      ),
    ).rejects.toThrow();
  });

  it('sin empresa en el contexto la aplicación no lee nada', async () => {
    await expect(sql`select id from nc`.execute(app())).rejects.toThrow();
  });

  it('la aplicación no borra no conformidades, acciones ni verificaciones, ni siquiera en su empresa', async () => {
    for (const t of ['nc', 'nc_accion', 'nc_verificacion']) {
      await expect(conTenant(app(), A, async (trx) => sql`delete from ${sql.table(t)} where empresa_id = ${A}`.execute(trx))).rejects.toThrow();
    }
  });

  it('una verificación de eficacia no se modifica ni se borra', async () => {
    await expect(
      conTenant(app(), A, async (trx) => sql`update nc_verificacion set nota = 'alterada' where id = ${VER_A}`.execute(trx)),
    ).rejects.toThrow();
  });
});
