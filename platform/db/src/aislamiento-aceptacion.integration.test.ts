import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conTenant } from './con-tenant';
import { leerUrls, ROLES_BD } from './configuracion';
import { GestorPools } from './pools';

// AISLAMIENTO ENTRE EMPRESAS (regla 2) de la aceptación del residual (ADR 038, migración 0030): con la sesión de A se intenta leer o tocar lo
// de B y debe fallar. Corre contra PostgreSQL real con el esquema migrado.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-000000000030');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-000000000030');
const UA = 'a1a1a1a1-0000-4000-8000-000000000030';
const UB = 'b1b1b1b1-0000-4000-8000-000000000030';
const RA = 'ca000000-0000-4000-8000-000000000030';
const RB = 'cb000000-0000-4000-8000-000000000030';
const EA = 'ea000000-0000-4000-8000-000000000030';
const EB = 'eb000000-0000-4000-8000-000000000030';
const RESA = 'fa000000-0000-4000-8000-000000000030';
const RESB = 'fb000000-0000-4000-8000-000000000030';
const ACCB = 'ac000000-0000-4000-8000-000000000030';

const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('aislamiento entre empresas: aceptación del residual (PostgreSQL real)', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 5 });
  const app = () => pools.db('app');
  const owner = () => pools.db('owner');

  type Fila = { empresa: string; riesgo: string; usuario: string; analisis: string; numero?: number; [columna: string]: unknown };
  // Una aceptación válida por omisión (mitigar, con residual); cada prueba cambia solo lo que quiere probar.
  const aceptacion = ({ empresa, riesgo, usuario, analisis, numero = 1, ...extra }: Fila) => {
    const fila: Record<string, unknown> = {
      empresa_id: empresa,
      riesgo_id: riesgo,
      numero,
      tipo: 'aceptacion',
      decision: 'mitigar',
      analisis_id: analisis,
      residual_id: null,
      residual_confirmado: false,
      nivel_aceptacion: 'medio',
      nivel_residual_aceptado: 'bajo',
      responsable_id: usuario,
      constancia_tipo: 'acta',
      constancia_referencia: 'Acta 3, carpeta SIG',
      constancia_fecha: '2026-12-01',
      excepcional: false,
      nota: 'Residual dentro del nivel de aceptación',
      creado_por: usuario,
      ...extra,
    };
    return sql`insert into riesgo_aceptacion (${sql.join(Object.keys(fila).map((c) => sql.ref(c)))}) values (${sql.join(Object.values(fila))})`;
  };

  const sembrar = async (id: typeof A, slug: string, usuario: string, riesgo: string, analisis: string, residual: string, accion: string | null) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42')`.execute(trx);
      await sql`insert into usuario (id, empresa_id, nombre, correo) values (${usuario}, ${id}, ${'Persona ' + slug}, ${slug + '@example.test'})`.execute(trx);
      await sql`insert into riesgo (id, empresa_id, numero, titulo, probabilidad, impacto, decision, creado_por, actualizado_por)
        values (${riesgo}, ${id}, 1, ${'Riesgo de ' + slug}, 3, 3, 'mitigar', ${usuario}, ${usuario})`.execute(trx);
      await sql`insert into riesgo_evaluacion (id, empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, creado_por)
        values (${analisis}, ${id}, ${riesgo}, 1, 'inicial', 3, 3, ${usuario})`.execute(trx);
      await sql`insert into riesgo_evaluacion (id, empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, creado_por)
        values (${residual}, ${id}, ${riesgo}, 2, 'residual', 2, 2, ${usuario})`.execute(trx);
      if (accion)
        await sql`insert into accion_tratamiento (id, empresa_id, riesgo_id, numero, descripcion, tipo, responsable_id, fecha_objetivo, estado, fecha_real, creado_por, actualizado_por)
          values (${accion}, ${id}, ${riesgo}, 1, 'Acción de prueba', 'control_nuevo', ${usuario}, '2027-01-31', 'hecha', '2026-12-01', ${usuario}, ${usuario})`.execute(trx);
      await aceptacion({ empresa: id, riesgo, usuario, analisis, residual_id: residual }).execute(trx);
    });
  };
  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const t of ['riesgo_aceptacion', 'accion_tratamiento', 'riesgo_evaluacion', 'riesgo', 'usuario'])
        await sql`delete from ${sql.table(t)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'ace-a', UA, RA, EA, RESA, null);
    await sembrar(B, 'ace-b', UB, RB, EB, RESB, ACCB);
  });
  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  const CASOS = [['riesgo_aceptacion', aceptacion({ empresa: B, riesgo: RB, usuario: UB, analisis: EB, residual_id: RESB, numero: 9 })]] as const;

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

  it('la aceptación es inmutable para la aplicación: ni UPDATE ni DELETE', async () => {
    await expect(conTenant(app(), A, (trx) => sql`update riesgo_aceptacion set nota = 'otra'`.execute(trx))).rejects.toThrow(/permission denied/);
    await expect(conTenant(app(), A, (trx) => sql`delete from riesgo_aceptacion`.execute(trx))).rejects.toThrow(/permission denied/);
  });

  it('nada de A puede apuntar a un riesgo, un análisis, un residual, una persona o una acción de B (clave foránea compuesta)', async () => {
    const malas = [
      aceptacion({ empresa: A, riesgo: RB, usuario: UA, analisis: EA, residual_id: RESA, numero: 2 }),
      aceptacion({ empresa: A, riesgo: RA, usuario: UA, analisis: EB, residual_id: RESA, numero: 3 }),
      aceptacion({ empresa: A, riesgo: RA, usuario: UA, analisis: EA, residual_id: RESB, numero: 4 }),
      aceptacion({ empresa: A, riesgo: RA, usuario: UA, analisis: EA, residual_id: RESA, numero: 5, responsable_id: UB }),
      aceptacion({ empresa: A, riesgo: RA, usuario: UA, analisis: EA, residual_id: RESA, numero: 6, creado_por: UB }),
      aceptacion({ empresa: A, riesgo: RA, usuario: UA, analisis: EA, numero: 7, decision: 'evitar', tipo: 'evitar_confirmado', accion_id: ACCB, nivel_aceptacion: null, nivel_residual_aceptado: null, responsable_id: null, constancia_tipo: null, constancia_referencia: null, constancia_fecha: null }),
    ];
    for (const m of malas) await expect(conTenant(owner(), A, (trx) => m.execute(trx))).rejects.toThrow(/foreign key/);
  });

  it('la base hace cumplir la forma de una aceptación', async () => {
    const malas: Record<string, unknown>[] = [
      { nivel_aceptacion: 'muy_alto' }, // nivel fuera de la lista
      { nota: '   ' }, // justificación obligatoria
      { constancia_tipo: null }, // sin constancia no se acepta
      { residual_id: null, decision: 'mitigar' }, // sin residual, si no es «retener», no hay nada que aceptar
      { excepcional: true }, // excepcional sin autoridad ni vencimiento
      { excepcional: true, autoriza_id: UA, vencimiento: null }, // excepcional sin vencimiento
      { autoriza_id: UA, vencimiento: '2027-06-30' }, // no excepcional con autorización
    ];
    for (const extra of malas)
      await expect(conTenant(app(), A, (trx) => aceptacion({ empresa: A, riesgo: RA, usuario: UA, analisis: EA, residual_id: RESA, numero: 8, ...extra }).execute(trx))).rejects.toThrow(
        /check constraint/,
      );
  });

  it('la base hace cumplir la forma de un «evitar» confirmado', async () => {
    const base = { empresa: A, riesgo: RA, usuario: UA, analisis: EA, numero: 9, tipo: 'evitar_confirmado', decision: 'evitar', nivel_aceptacion: null, nivel_residual_aceptado: null, responsable_id: null, constancia_tipo: null, constancia_referencia: null, constancia_fecha: null };
    // Sin la acción de eliminación hecha no se confirma.
    await expect(conTenant(app(), A, (trx) => aceptacion({ ...base, accion_id: null, residual_id: null }).execute(trx))).rejects.toThrow(/check constraint/);
  });
});
