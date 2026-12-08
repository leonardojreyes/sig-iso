import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conTenant } from './con-tenant';
import { leerUrls, ROLES_BD } from './configuracion';
import { GestorPools } from './pools';

// AISLAMIENTO ENTRE EMPRESAS (regla 2) de las acciones de tratamiento y las aprobaciones del plan (ADR 038, migración 0029): con la sesión
// de A se intenta leer o tocar lo de B y debe fallar. Corre contra PostgreSQL real con el esquema migrado.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-000000000029');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-000000000029');
const UA = 'a1a1a1a1-0000-4000-8000-000000000029';
const UB = 'b1b1b1b1-0000-4000-8000-000000000029';
const RA = 'ca000000-0000-4000-8000-000000000029';
const RB = 'cb000000-0000-4000-8000-000000000029';
const KA = 'da000000-0000-4000-8000-000000000029';
const KB = 'db000000-0000-4000-8000-000000000029';
const HUELLA = 'a'.repeat(64);

const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('aislamiento entre empresas: acciones y aprobación del plan (PostgreSQL real)', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 5 });
  const app = () => pools.db('app');
  const owner = () => pools.db('owner');

  type Accion = { empresa: string; riesgo: string; usuario: string; numero?: number; [columna: string]: unknown };
  const accion = ({ empresa, riesgo, usuario, numero = 1, ...extra }: Accion) => {
    const fila: Record<string, unknown> = {
      empresa_id: empresa,
      riesgo_id: riesgo,
      numero,
      descripcion: 'Acción de prueba',
      tipo: 'control_nuevo',
      responsable_id: usuario,
      fecha_objetivo: '2027-01-31',
      creado_por: usuario,
      actualizado_por: usuario,
      ...extra,
    };
    return sql`insert into accion_tratamiento (${sql.join(Object.keys(fila).map((c) => sql.ref(c)))}) values (${sql.join(Object.values(fila))})`;
  };
  const aprobacion = (empresa: string, riesgo: string, responsable: string, registra: string, numero = 1, huella = HUELLA, decision = 'mitigar', tipo = 'acta') =>
    sql`insert into plan_aprobacion (empresa_id, riesgo_id, numero, huella, decision, responsable_id, constancia_tipo, constancia_referencia, constancia_fecha, creado_por)
      values (${empresa}, ${riesgo}, ${numero}, ${huella}, ${decision}, ${responsable}, ${tipo}, 'Acta 3, carpeta SIG', '2026-12-01', ${registra})`;

  const sembrar = async (id: typeof A, slug: string, usuario: string, riesgo: string, control: string) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42')`.execute(trx);
      await sql`insert into usuario (id, empresa_id, nombre, correo) values (${usuario}, ${id}, ${'Persona ' + slug}, ${slug + '@example.test'})`.execute(trx);
      await sql`insert into riesgo (id, empresa_id, numero, titulo, probabilidad, impacto, decision, creado_por, actualizado_por)
        values (${riesgo}, ${id}, 1, ${'Riesgo de ' + slug}, 2, 2, 'mitigar', ${usuario}, ${usuario})`.execute(trx);
      await sql`insert into control (id, empresa_id, codigo, nombre, creado_por, actualizado_por)
        values (${control}, ${id}, 'C-029', 'Control de prueba', ${usuario}, ${usuario})`.execute(trx);
      await accion({ empresa: id, riesgo, usuario, control_id: control }).execute(trx);
      await aprobacion(id, riesgo, usuario, usuario).execute(trx);
    });
  };
  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const t of ['plan_aprobacion', 'accion_tratamiento', 'control', 'riesgo', 'usuario'])
        await sql`delete from ${sql.table(t)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'acc-a', UA, RA, KA);
    await sembrar(B, 'acc-b', UB, RB, KB);
  });
  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  const CASOS = [
    ['accion_tratamiento', accion({ empresa: B, riesgo: RB, usuario: UB, numero: 9 })],
    ['plan_aprobacion', aprobacion(B, RB, UB, UB, 9)],
  ] as const;

  for (const [tabla, insertarEnB] of CASOS) {
    describe(tabla, () => {
      it('A solo ve lo suyo', async () => {
        const r = await conTenant(app(), A, (trx) => sql<{ empresa_id: string }>`select empresa_id from ${sql.table(tabla)}`.execute(trx));
        expect(r.rows.map((f) => f.empresa_id)).toEqual([A]);
      });
      it('A no puede leer lo de B ni pidiéndolo por su empresa', async () => {
        const r = await conTenant(app(), A, (trx) => sql`select 1 from ${sql.table(tabla)} where empresa_id = ${B}`.execute(trx));
        expect(r.rows).toEqual([]);
      });
      it('A no puede insertar en nombre de B', async () => {
        await expect(conTenant(app(), A, (trx) => insertarEnB.execute(trx))).rejects.toThrow(/row-level security/);
      });
      it('la aplicación no puede borrar', async () => {
        await expect(conTenant(app(), A, (trx) => sql`delete from ${sql.table(tabla)}`.execute(trx))).rejects.toThrow(/permission denied/);
      });
      it('sin empresa en el contexto no se lee nada (falla)', async () => {
        await expect(sql`select * from ${sql.table(tabla)}`.execute(app())).rejects.toThrow();
      });
    });
  }

  it('A no puede cambiar las acciones de B', async () => {
    const r = await conTenant(app(), A, (trx) => sql`update accion_tratamiento set estado = 'en_curso' where empresa_id = ${B}`.execute(trx));
    expect(r.numAffectedRows ?? 0n).toBe(0n);
    const visto = await conTenant(app(), B, (trx) => sql<{ estado: string }>`select estado from accion_tratamiento`.execute(trx));
    expect(visto.rows.map((f) => f.estado)).toEqual(['pendiente']);
  });

  it('la aprobación del plan es inmutable para la aplicación', async () => {
    await expect(conTenant(app(), A, (trx) => sql`update plan_aprobacion set huella = ${'b'.repeat(64)}`.execute(trx))).rejects.toThrow(
      /permission denied/,
    );
  });

  it('nada de A puede apuntar a un riesgo, una persona o un control de B (clave foránea compuesta)', async () => {
    const malas = [
      accion({ empresa: A, riesgo: RB, usuario: UA, numero: 2 }),
      accion({ empresa: A, riesgo: RA, usuario: UA, numero: 3, responsable_id: UB }),
      accion({ empresa: A, riesgo: RA, usuario: UA, numero: 4, control_id: KB }),
      aprobacion(A, RB, UA, UA, 2),
      aprobacion(A, RA, UB, UA, 3),
      aprobacion(A, RA, UA, UB, 4),
    ];
    for (const m of malas) await expect(conTenant(owner(), A, (trx) => m.execute(trx))).rejects.toThrow(/foreign key/);
  });

  it('la base hace cumplir las listas cerradas y la coherencia de una acción', async () => {
    const malas: Record<string, unknown>[] = [
      { tipo: 'inventado' },
      { estado: 'vencida' }, // «vencida» se deriva, no se guarda
      { descripcion: '   ' },
      { estado: 'hecha' }, // hecha sin fecha real
      { fecha_real: '2026-12-01' }, // fecha real sin estar hecha
      { verificacion_fecha: '2026-12-02', verificacion_nota: 'ok' }, // verificar sin estar hecha
      { estado: 'hecha', fecha_real: '2026-12-01', verificacion_fecha: '2026-12-02' }, // verificación sin nota
      { estado: 'hecha', fecha_real: '2026-12-01', verificacion_nota: 'ok' }, // nota sin fecha
    ];
    for (const extra of malas)
      await expect(conTenant(app(), A, (trx) => accion({ empresa: A, riesgo: RA, usuario: UA, numero: 5, ...extra }).execute(trx))).rejects.toThrow(
        /check constraint/,
      );
    await conTenant(app(), A, (trx) =>
      accion({ empresa: A, riesgo: RA, usuario: UA, numero: 5, estado: 'hecha', fecha_real: '2026-12-01', verificacion_fecha: '2026-12-02', verificacion_nota: 'Se comprobó' }).execute(trx),
    );
  });

  it('la base hace cumplir la forma de una aprobación del plan', async () => {
    const malas = [
      aprobacion(A, RA, UA, UA, 6, 'corta'),
      aprobacion(A, RA, UA, UA, 6, HUELLA, 'retener'), // retener no tiene plan que aprobar
      aprobacion(A, RA, UA, UA, 6, HUELLA, 'mitigar', 'rumor'),
    ];
    for (const m of malas) await expect(conTenant(app(), A, (trx) => m.execute(trx))).rejects.toThrow(/check constraint/);
  });
});
