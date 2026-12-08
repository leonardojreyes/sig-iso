import { EvaluacionRiesgoKysely } from './evaluacion-riesgo-kysely.adapter.js';
import { conTenant, GestorPools, leerUrls, ROLES_BD } from '@sig/db';
import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AutorizacionPort } from '../application/autorizacion.port.js';
import type { ContextoCertificacion } from '../application/contexto.js';
import { ConflictoDeVersionError, ConflictoError, EntradaNoEncontradaError } from '../application/errores.js';
import { ListarEvaluacionesRiesgoUseCase, RegistrarEvaluacionesMigradasUseCase, RevaluarRiesgoUseCase, RevisarRiesgoUseCase } from '../application/evaluaciones-riesgo.use-cases.js';
import { CambiarRiesgoUseCase, CrearRiesgoUseCase, RetirarRiesgoUseCase } from '../application/riesgos.use-cases.js';
import { EvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import { crearUnidadDeTrabajoCertificacion } from './unidad-de-trabajo-certificacion.js';
import { createHash } from 'node:crypto';

const sha256 = (texto: string): string => createHash('sha256').update(texto, 'utf8').digest('hex');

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
  const unidad = () => crearUnidadDeTrabajoCertificacion(pools.db('app'));
  type Unidad = ReturnType<typeof unidad>;
  /** Unidad real a la que se le altera el contexto: para tumbar la bitácora o meter otra escritura en medio. */
  const alterada = (alterar: (c: ContextoCertificacion) => ContextoCertificacion) =>
    ({ ejecutar: <T>(empresa: typeof A, fn: (c: ContextoCertificacion) => Promise<T>) => unidad().ejecutar(empresa, async (c) => fn(alterar(c))) }) as Unidad;
  const sinBitacora = () => alterada((c) => ({ ...c, bitacora: { registrar: async () => { throw new Error('bitácora caída'); } } }));
  const casos = (u: Unidad = unidad()) => {
    return {
      crear: new CrearRiesgoUseCase(u, permitir, reloj, nuevoId),
      cambiar: new CambiarRiesgoUseCase(u, permitir, reloj, sha256),
      revaluar: new RevaluarRiesgoUseCase(u, permitir, reloj, nuevoId),
      revisar: new RevisarRiesgoUseCase(u, permitir, reloj, nuevoId),
      listar: new ListarEvaluacionesRiesgoUseCase(u, permitir),
      migradas: new RegistrarEvaluacionesMigradasUseCase(u),
      retirar: new RetirarRiesgoUseCase(u, permitir, reloj),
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
  /** Riesgos de A cuyo análisis NO coincide con la última evaluación (no residual). Debe estar siempre vacío. */
  const incoherentes = () =>
    conTenant(owner(), A, async (trx) =>
      (await sql<{ codigo: string }>`select r.codigo from riesgo r
        left join lateral (select probabilidad, impacto from riesgo_evaluacion e where e.empresa_id = r.empresa_id and e.riesgo_id = r.id and e.tipo <> 'residual' order by numero desc limit 1) u on true
        where r.empresa_id = ${A} and (u.probabilidad is distinct from r.probabilidad or u.impacto is distinct from r.impacto)`.execute(trx)).rows,
    );
  const total = (tabla: 'riesgo' | 'riesgo_evaluacion') => conTenant(owner(), A, async (trx) => Number((await sql<{ n: string }>`select count(*) as n from ${sql.table(tabla)} where empresa_id = ${A}`.execute(trx)).rows[0]!.n));
  const nuevoRiesgo = () => casos().crear.ejecutar({ ...yo, titulo: 'Riesgo de prueba', escenario: 'Escenario de prueba', responsableId: UA, probabilidad: 3, impacto: 3, decision: 'mitigar' });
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
    const r = await c.crear.ejecutar({ ...yo, titulo: 'Pérdida de portátiles', probabilidad: 3, impacto: 4, decision: 'mitigar', escenario: 'Se pierde un portátil con datos', responsableId: UA });
    expect((await conTenant(pools.db('app'), A, (trx) => new EvaluacionRiesgoKysely(trx, A).ultimasFechas())).get(r.id)).toBeInstanceOf(Date);
    expect((await conTenant(pools.db('app'), B, (trx) => new EvaluacionRiesgoKysely(trx, A).ultimasFechas())).size).toBe(0);
    expect(await columnas(A, r.id)).toMatchObject({ probabilidad: 3, impacto: 4, proxima: '2027-11-25', escenario: 'Se pierde un portátil con datos' });
    expect(await ultima(A, r.id)).toMatchObject({ numero: 1, probabilidad: 3, impacto: 4 });
    const a = await c.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: 5, impacto: 5, motivo: 'incidente', nota: 'se perdió uno' });
    expect(await columnas(A, r.id)).toMatchObject({ probabilidad: 5, impacto: 5 });
    expect(await ultima(A, r.id)).toMatchObject({ numero: 2, probabilidad: 5, impacto: 5 });
    const b = await c.revisar.ejecutar({ ...yo, id: r.id, versionEsperada: a.riesgo.version });
    expect(await ultima(A, r.id)).toMatchObject({ numero: 3, probabilidad: 5, impacto: 5 });
    await c.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: b.riesgo.version, probabilidad: 1, impacto: 2, motivo: 'cambio_significativo' });
    expect(await columnas(A, r.id)).toMatchObject({ probabilidad: 1, impacto: 2 });
    expect(await ultima(A, r.id)).toMatchObject({ numero: 4, probabilidad: 1, impacto: 2 });
    expect((await c.listar.ejecutar({ ...yo, id: r.id })).map((e) => [e.numero, e.tipo, e.motivo])).toEqual([[1, 'inicial', null], [2, 'revaluacion', 'incidente'], [3, 'revision', null], [4, 'revaluacion', 'cambio_significativo']]);
  });

  it('cambiar el escenario y la próxima revisión se guarda; con una versión vieja, 409', async () => {
    const c = casos();
    const r = await c.crear.ejecutar({ ...yo, titulo: 'Otro', escenario: 'Escenario de prueba', responsableId: UA, probabilidad: 2, impacto: 2, decision: 'mitigar' });
    await c.cambiar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, escenario: 'Nuevo escenario', proximaRevision: '2027-02-01' });
    expect(await columnas(A, r.id)).toMatchObject({ escenario: 'Nuevo escenario', proxima: '2027-02-01', version: 2 });
    await expect(c.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: 1, impacto: 1, motivo: 'periodica' })).rejects.toBeInstanceOf(ConflictoDeVersionError);
    expect(await ultima(A, r.id)).toMatchObject({ numero: 1 });
  });

  it('la empresa B no ve ni evalúa un riesgo de A (404 indistinguible) y A no queda alterada', async () => {
    const c = casos();
    const r = await c.crear.ejecutar({ ...yo, titulo: 'De A', escenario: 'Escenario de prueba', responsableId: UA, probabilidad: 2, impacto: 3, decision: 'mitigar' });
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

  describe('coherencia, rollback, carreras y aislamiento (tarea 16)', () => {
    it('después de CADA operación el análisis del riesgo coincide con su última evaluación', async () => {
      const c = casos();
      const r = await nuevoRiesgo();
      expect(await incoherentes()).toEqual([]);
      await c.cambiar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, titulo: 'Otro título' });
      expect(await incoherentes()).toEqual([]);
      const a = await c.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 2, probabilidad: 4, impacto: 5, motivo: 'incidente' });
      expect(await incoherentes()).toEqual([]);
      const b = await c.revisar.ejecutar({ ...yo, id: r.id, versionEsperada: a.riesgo.version });
      expect(await incoherentes()).toEqual([]);
      await c.retirar.ejecutar({ ...yo, id: r.id, versionEsperada: b.riesgo.version });
      expect(await incoherentes()).toEqual([]);
    });

    it('si falla la bitácora no queda nada: ni riesgo ni evaluación ni cambio de análisis', async () => {
      const r = await nuevoRiesgo();
      const antes = [await total('riesgo'), await total('riesgo_evaluacion'), await columnas(A, r.id)];
      const roto = casos(sinBitacora());
      await expect(roto.crear.ejecutar({ ...yo, titulo: 'No debe quedar', escenario: 'Escenario de prueba', responsableId: UA, probabilidad: 1, impacto: 1, decision: 'mitigar' })).rejects.toThrow('bitácora caída');
      await expect(roto.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: 5, impacto: 5, motivo: 'incidente' })).rejects.toThrow('bitácora caída');
      await expect(roto.revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 })).rejects.toThrow('bitácora caída');
      expect([await total('riesgo'), await total('riesgo_evaluacion'), await columnas(A, r.id)]).toEqual(antes);
      expect(await incoherentes()).toEqual([]);
    });

    it('cada evaluación sube la versión del riesgo, también una revisión el mismo día: la segunda con la versión vieja recibe 409', async () => {
      const c = casos();
      const r = await nuevoRiesgo();
      const primera = await c.revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 });
      expect(primera.riesgo.version).toBe(2);
      await expect(c.revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 })).rejects.toBeInstanceOf(ConflictoDeVersionError);
    });

    it.each(['revaluar', 'revisar'] as const)('dos personas a la vez (%s): exactamente una gana y no queda nada a medias', async (operacion) => {
      for (let vuelta = 0; vuelta < 5; vuelta++) {
        const r = await nuevoRiesgo();
        const hacer = (p: number) =>
          operacion === 'revaluar'
            ? casos().revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: p, impacto: p, motivo: 'periodica' })
            : casos().revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 });
        const res = await Promise.allSettled([hacer(1), hacer(5)]);
        expect(res.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
        const rechazo = res.find((x) => x.status === 'rejected') as PromiseRejectedResult;
        expect(rechazo.reason instanceof ConflictoError || rechazo.reason instanceof ConflictoDeVersionError).toBe(true);
        expect((await casos().listar.ejecutar({ ...yo, id: r.id })).map((e) => e.numero)).toEqual([1, 2]);
        expect(await incoherentes()).toEqual([]);
      }
    });

    it.each(['revaluar', 'revisar'] as const)('si el riesgo se retira mientras se está por %s, no queda ninguna evaluación sobre el retirado', async (operacion) => {
      const r = await nuevoRiesgo();
      // Entre la lectura y la escritura de la evaluación, OTRA transacción retira el riesgo y confirma.
      const conRetiroEnMedio = casos(
        alterada((c) => ({
          ...c,
          evaluacionesRiesgo: {
            listar: (id) => c.evaluacionesRiesgo.listar(id),
            listarDeEmpresa: () => c.evaluacionesRiesgo.listarDeEmpresa(),
            ultimasFechas: () => c.evaluacionesRiesgo.ultimasFechas(),
            migradasSinHecho: () => c.evaluacionesRiesgo.migradasSinHecho(),
            agregar: async (e) => {
              await casos().retirar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 });
              return c.evaluacionesRiesgo.agregar(e);
            },
          },
        })),
      );
      const intento =
        operacion === 'revaluar'
          ? conRetiroEnMedio.revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: 5, impacto: 5, motivo: 'incidente' })
          : conRetiroEnMedio.revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 });
      await expect(intento).rejects.toBeInstanceOf(ConflictoDeVersionError);
      expect((await casos().listar.ejecutar({ ...yo, id: r.id })).map((e) => e.numero)).toEqual([1]);
      expect(await incoherentes()).toEqual([]);
    });

    it('el adaptador: un número repetido devuelve «falso» y no pisa la evaluación existente', async () => {
      const r = await nuevoRiesgo();
      const repetida = EvaluacionRiesgo.inicial({ id: nuevoId(), empresaId: A, riesgoId: r.id, creadoPor: UA, creadoEn: reloj(), probabilidad: 1, impacto: 1 });
      expect(await unidad().ejecutar(A, (c) => c.evaluacionesRiesgo.agregar(repetida))).toBe(false);
      expect(await ultima(A, r.id)).toMatchObject({ numero: 1, probabilidad: 3, impacto: 3 });
    });

    it('el adaptador de la empresa B no lee ni escribe el historial de un riesgo de A', async () => {
      const r = await nuevoRiesgo();
      expect(await unidad().ejecutar(B, (c) => c.evaluacionesRiesgo.listar(r.id))).toEqual([]);
      const intrusa = EvaluacionRiesgo.reconstruir({ id: nuevoId(), empresaId: B, riesgoId: r.id, numero: 2, tipo: 'revision', probabilidad: 1, impacto: 1, creadoPor: UB, creadoEn: reloj() });
      await expect(unidad().ejecutar(B, (c) => c.evaluacionesRiesgo.agregar(intrusa))).rejects.toThrow();
      expect(await ultima(A, r.id)).toMatchObject({ numero: 1 });
    });
  });
});
