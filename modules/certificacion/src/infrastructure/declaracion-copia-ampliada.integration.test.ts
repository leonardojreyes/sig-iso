import { conTenant, GestorPools, leerUrls, ROLES_BD } from '@sig/db';
import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CopiaJustificacion, VersionDeclaracion } from '../application/repositorios.port.js';
import { escalaVigente } from '../domain/riesgo.js';
import { crearUnidadDeTrabajoCertificacion } from './unidad-de-trabajo-certificacion.js';

// Copia ampliada (migración 0032) sobre PostgreSQL real: se guarda y se lee tal cual, y una empresa ajena no la ve.
const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-0000000000e1');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-0000000000e1');
const UA = 'a1a1a1a1-0000-4000-8000-0000000000e1';
const UB = 'b1b1b1b1-0000-4000-8000-0000000000e1';
const VERSION = 'c1c1c1c1-0000-4000-8000-0000000000e1';
const ACTIVO = 'd1d1d1d1-0000-4000-8000-0000000000e1';

const copiaConAmpliada = (): CopiaJustificacion => ({
  motivos: [],
  riesgos: [
    {
      codigo: 'R-001',
      titulo: 'Riesgo de prueba',
      probabilidad: 4,
      impacto: 4,
      nivel: 'critico',
      decision: 'mitigar',
      responsableId: UA,
      controles: [],
      ampliada: {
        evaluacionInicial: { probabilidad: 4, impacto: 4, nivel: 'critico' },
        residual: { probabilidad: 2, impacto: 2, nivel: 'bajo' },
        aceptacion: 'vigente',
        aceptadaPor: UA,
        aceptadaEn: new Date('2026-12-02T10:00:00Z'),
        acciones: { pendientes: 1, enCurso: 0, hechas: 2, canceladas: 1 },
        criteriosVersion: 1,
        activos: [{ activoId: ACTIVO, clasificacion: 'confidencial' }],
      },
    },
    {
      codigo: 'R-002',
      titulo: 'Riesgo sin análisis',
      probabilidad: 2,
      impacto: 2,
      nivel: 'bajo',
      decision: 'retener',
      responsableId: null,
      controles: [],
      ampliada: null,
    },
  ],
  riesgosPorFila: [],
  referencias: [],
});

const version = (): VersionDeclaracion => ({
  id: VERSION,
  numero: 1,
  alcanceTexto: null,
  total: 0,
  aplican: 0,
  noAplican: 0,
  sinControl: 0,
  aprobadaPor: UA,
  aprobadaEn: new Date('2026-12-02T12:00:00Z'),
  justificacion: { escala: escalaVigente(), conMotivo: 0, riesgosVigentes: 2 },
});

describe.skipIf(!hayBase)('copia ampliada de la Declaración sobre PostgreSQL real', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 4 });
  const owner = () => pools.db('owner');

  // Repetible: se limpia antes y después (la copia y el activo referenciado, que la FK compuesta exige).
  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const t of ['declaracion_riesgo_activo', 'declaracion_riesgo', 'declaracion_version', 'activo', 'usuario'])
        await sql`delete from ${sql.table(t)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };
  const sembrar = async (id: typeof A, slug: string, usuario: string) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42')`.execute(trx);
      await sql`insert into usuario (id, empresa_id, nombre, correo) values (${usuario}, ${id}, ${'Persona ' + slug}, ${slug + '@example.test'})`.execute(trx);
    });
  };
  const sembrarActivo = async (id: typeof A, usuario: string) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into activo (id, empresa_id, numero, nombre, tipo, clasificacion, responsable_id, creado_por, actualizado_por)
        values (${ACTIVO}, ${id}, 1, 'Activo de prueba', 'informacion', 'confidencial', ${usuario}, ${usuario}, ${usuario})`.execute(trx);
    });
  };

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'copia-ampliada-a', UA);
    await sembrar(B, 'copia-ampliada-b', UB);
    await sembrarActivo(A, UA);
  });

  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  it('guarda y lee la copia ampliada tal cual, y deja nula la de un riesgo sin análisis', async () => {
    const unidad = crearUnidadDeTrabajoCertificacion(pools.db('app'));
    await unidad.ejecutar(A, async (c) => c.declaraciones.crear(version(), [], copiaConAmpliada()));

    const leida = await unidad.ejecutar(A, async (c) => c.declaraciones.obtener(VERSION));
    const r1 = leida?.copia?.riesgos.find((r) => r.codigo === 'R-001');
    const r2 = leida?.copia?.riesgos.find((r) => r.codigo === 'R-002');
    expect(r1?.ampliada).toEqual({
      evaluacionInicial: { probabilidad: 4, impacto: 4, nivel: 'critico' },
      residual: { probabilidad: 2, impacto: 2, nivel: 'bajo' },
      aceptacion: 'vigente',
      aceptadaPor: UA,
      aceptadaEn: new Date('2026-12-02T10:00:00Z'),
      acciones: { pendientes: 1, enCurso: 0, hechas: 2, canceladas: 1 },
      criteriosVersion: 1,
      activos: [{ activoId: ACTIVO, clasificacion: 'confidencial' }],
    });
    expect(r2?.ampliada).toBeNull();
  });

  it('una empresa ajena no ve la versión ni su copia ampliada', async () => {
    const unidad = crearUnidadDeTrabajoCertificacion(pools.db('app'));
    const deOtra = await unidad.ejecutar(B, async (c) => c.declaraciones.obtener(VERSION));
    expect(deOtra).toBeNull();
  });
});
