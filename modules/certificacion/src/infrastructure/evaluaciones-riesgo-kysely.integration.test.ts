import { conTenant, GestorPools, leerUrls, ROLES_BD } from '@sig/db';
import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AutorizacionPort } from '../application/autorizacion.port.js';
import { ConflictoDeVersionError, EntradaNoEncontradaError } from '../application/errores.js';
import { ListarEvaluacionesRiesgoUseCase, RegistrarEvaluacionesMigradasUseCase, RevaluarRiesgoUseCase, RevisarRiesgoUseCase } from '../application/evaluaciones-riesgo.use-cases.js';
import { CambiarRiesgoUseCase, CrearRiesgoUseCase, ObtenerRiesgoUseCase } from '../application/riesgos.use-cases.js';
import { crearUnidadDeTrabajoCertificacion } from './unidad-de-trabajo-certificacion.js';

// Con PostgreSQL real: historial de evaluaciones de riesgos (ADR 038, migración 0028): el análisis vigente del riesgo coincide con la última
// evaluación, escenario y próxima revisión se guardan, el hecho `evaluacion.migrada` se deja una sola vez y la empresa B no ve ni toca lo de A.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-00000000e8a1');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-00000000e8b2');
const UA = 'a1a1a1a1-0000-4000-8000-00000000e8a1';
const UB = 'b1b1b1b1-0000-4000-8000-00000000e8b2';
const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('evaluaciones de riesgos sobre PostgreSQL real', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 6 });
  const owner = () => pools.db('owner');
  const permitir: AutorizacionPort = { puede: async () => true };
  let t = 0;
  let n = 0;
  const reloj = () => new Date(Date.UTC(2026, 10, 25, 15, 0, t++)); // 25 de noviembre de 2026, 10:00 en Ecuador
  const nuevoId = () => `eeeeeeee-0000-4000-8000-${String(Date.now() % 1_000_000).padStart(6, '0')}${String(++n).padStart(6, '0')}`;
  const casos = () => {
    const u = crearUnidadDeTrabajoCertificacion(pools.db('app'));
    return {
      crear: new CrearRiesgoUseCase(u, permitir, reloj, nuevoId),
      cambiar: new CambiarRiesgoUseCase(u, permitir, reloj),
      revaluar: new RevaluarRiesgoUseCase(u, permitir, reloj, nuevoId),
      revisar: new RevisarRiesgoUseCase(u, permitir, reloj, nuevoId),
      listar: new ListarEvaluacionesRiesgoUseCase(u, permitir),
      migradas: new RegistrarEvaluacionesMigradasUseCase(u),
      obtener: new ObtenerRiesgoUseCase(u, permitir, { listarEntradasVigentes: async () => [] } as never),
    };
  };
  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const tabla of ['riesgo_evaluacion', 'riesgo', 'usuario']) await sql`delete from ${sql.table(tabla)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };
  const sembrar = async (id: typeof A, slug: string, usuario: string) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42') on conflict do nothing`.execute(trx);
      await sql`insert into usuario (id, empresa_id, nombre, correo, rol) values (${usuario}, ${id}, ${'Persona ' + slug}, ${slug + '@example.test'}, 'administrador_sig') on conflict do nothing`.execute(trx);
    });
  };
  const columnas = (id: typeof A, riesgoId: string) =>
    conTenant(owner(), id, async (trx) => (await sql<{ probabilidad: number; impacto: number; proxima: string | null; escenario: string | null; version: number }>`select probabilidad, impacto, to_char(proxima_revision, 'YYYY-MM-DD') as proxima, escenario, version from riesgo where id = ${riesgoId}`.execute(trx)).rows[0]!);
  const ultima = (id: typeof A, riesgoId: string) =>
    conTenant(owner(), id, async (trx) => (await sql<{ numero: number; probabilidad: number; impacto: number }>`select numero, probabilidad, impacto from riesgo_evaluacion where riesgo_id = ${riesgoId} order by numero desc limit 1`.execute(trx)).rows[0]!);
  const yo = { empresaId: A, usuarioId: UA };
  const yoB = { empresaId: B, usuarioId: UB };

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'evint-a', UA);
    await sembrar(B, 'evint-b', UB);
  });
  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  it('crear → revaluar → revisar → revaluar: el riesgo siempre coincide con la última evaluación y la fecha se reinicia', async () => {
    const c = casos();
    const r = await c.crear.ejecutar({ ...yo, titulo: 'Pérdida de portátiles', probabilidad: 3, impacto: 4, decision: 'mitigar', escenario: 'Se pierde un portátil con datos' });
    expect(await columnas(A, r.id)).toMatchObject({ probabilidad: 3, impacto: 4, proxima: '2027-11-25', escenario: 'Se pierde un portátil con datos' });
    expect(await ultima(A, r.id)).toMatchObject({ numero: 1, probabilidad: 3, impacto: 4 });
    const a = await c.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: 5, impacto: 5, motivo: 'incidente', nota: 'se perdió uno' });
    expect(await columnas(A, r.id)).toMatchObject({ probabilidad: 5, impacto: 5 });
    expect(await ultima(A, r.id)).toMatchObject({ numero: 2, probabilidad: 5, impacto: 5 });
    const b = await c.revisar.ejecutar({ ...yo, id: r.id, versionEsperada: a.riesgo.version });
    expect(await ultima(A, r.id)).toMatchObject({ numero: 3, probabilidad: 5, impacto: 5 });
    await c.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: b.riesgo.version, probabilidad: 1, impacto: 2, motivo: 'tras_tratamiento' });
    expect(await columnas(A, r.id)).toMatchObject({ probabilidad: 1, impacto: 2 });
    expect(await ultima(A, r.id)).toMatchObject({ numero: 4, probabilidad: 1, impacto: 2 });
    expect((await c.listar.ejecutar({ ...yo, id: r.id })).map((e) => [e.numero, e.tipo, e.motivo])).toEqual([[1, 'inicial', null], [2, 'revaluacion', 'incidente'], [3, 'revision', null], [4, 'revaluacion', 'tras_tratamiento']]);
  });

  it('cambiar el escenario y la próxima revisión se guarda; con una versión vieja, 409', async () => {
    const c = casos();
    const r = await c.crear.ejecutar({ ...yo, titulo: 'Otro', probabilidad: 2, impacto: 2, decision: 'mitigar' });
    await c.cambiar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, escenario: 'Nuevo escenario', proximaRevision: '2027-02-01' });
    expect(await columnas(A, r.id)).toMatchObject({ escenario: 'Nuevo escenario', proxima: '2027-02-01', version: 2 });
    await expect(c.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: 1, impacto: 1, motivo: 'periodica' })).rejects.toBeInstanceOf(ConflictoDeVersionError);
    expect(await ultima(A, r.id)).toMatchObject({ numero: 1 });
  });

  it('la empresa B no ve ni evalúa un riesgo de A (404 indistinguible) y A no queda alterada', async () => {
    const c = casos();
    const r = await c.crear.ejecutar({ ...yo, titulo: 'De A', probabilidad: 2, impacto: 3, decision: 'mitigar' });
    await expect(c.listar.ejecutar({ ...yoB, id: r.id })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await expect(c.revaluar.ejecutar({ ...yoB, id: r.id, versionEsperada: 1, probabilidad: 5, impacto: 5, motivo: 'incidente' })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await expect(c.revisar.ejecutar({ ...yoB, id: r.id, versionEsperada: 1 })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    expect(await ultima(A, r.id)).toMatchObject({ numero: 1, probabilidad: 2, impacto: 3 });
    expect((await casos().migradas.ejecutar(yoB)).registradas).toBe(0);
  });

  it('una evaluación migrada deja su hecho «evaluacion.migrada» del sistema una sola vez', async () => {
    const c = casos();
    // Un número distinto en cada corrida: la bitácora es inmutable y el hecho de una corrida anterior seguiría ahí. De 3 dígitos: el código se
    // deriva en la base con `lpad(…, 3, '0')`, que recorta los números más largos (inalcanzable hoy: el tope es de 500 riesgos por empresa).
    const numero = 100 + Math.floor(Math.random() * 800);
    const codigo = `R-${numero}`;
    const viejo = 'dd000000-0000-4000-8000-00000000e8a1';
    await conTenant(owner(), A, async (trx) => {
      await sql`insert into riesgo (id, empresa_id, numero, titulo, probabilidad, impacto, decision, creado_por, actualizado_por) values (${viejo}, ${A}, ${numero}, 'Viejo', 2, 5, 'mitigar', ${UA}, ${UA})`.execute(trx);
      await sql`insert into riesgo_evaluacion (empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, migrada, creado_por) values (${A}, ${viejo}, 1, 'inicial', 2, 5, true, ${UA})`.execute(trx);
    });
    const hechos = () => conTenant(owner(), A, async (trx) => (await sql<{ actor_tipo: string; objeto: string; usuario_id: string | null }>`select actor_tipo, objeto, usuario_id from bitacora where empresa_id = ${A} and accion = 'evaluacion.migrada' and objeto = ${'evaluacion_riesgo:' + codigo + '.E1'} order by id`.execute(trx)).rows);
    expect(await c.migradas.ejecutar(yo)).toEqual({ registradas: 1 });
    expect(await hechos()).toEqual([{ actor_tipo: 'sistema', objeto: `evaluacion_riesgo:${codigo}.E1`, usuario_id: null }]);
    expect(await c.migradas.ejecutar(yo)).toEqual({ registradas: 0 });
    expect(await hechos()).toHaveLength(1);
  });
});
