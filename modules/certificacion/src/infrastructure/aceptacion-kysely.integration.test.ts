import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { conTenant, GestorPools, leerUrls, ROLES_BD } from '@sig/db';
import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CambiarEstadoAccionUseCase, CrearAccionUseCase } from '../application/acciones.use-cases.js';
import { ConfirmarEvitarUseCase, estadoDelRiesgo, RegistrarAceptacionUseCase, RegistrarResidualUseCase } from '../application/aceptacion.use-cases.js';
import type { AutorizacionPort } from '../application/autorizacion.port.js';
import type { ContextoCertificacion } from '../application/contexto.js';
import { GuardarCriteriosUseCase } from '../application/criterios.use-cases.js';
import { ConflictoError, EntradaNoEncontradaError } from '../application/errores.js';
import { CambiarRiesgoUseCase, CrearRiesgoUseCase } from '../application/riesgos.use-cases.js';
import { RevaluarRiesgoUseCase } from '../application/evaluaciones-riesgo.use-cases.js';
import type { EstadoAceptacion } from '../domain/aceptacion.js';
import { crearUnidadDeTrabajoCertificacion } from './unidad-de-trabajo-certificacion.js';

const sha256 = (texto: string): string => createHash('sha256').update(texto, 'utf8').digest('hex');

// Con PostgreSQL real: aceptación del residual (ADR 038, migración 0030). El SQL del adaptador, el hecho de bitácora en la misma transacción,
// la vigencia de una aceptación sobre datos guardados, el número único y que la empresa B no vea ni escriba lo de A.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-00000000ac01');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-00000000ac02');
const UA = 'a1a1a1a1-0000-4000-8000-00000000ac01'; // administrador de A
const UX = 'a4a4a4a4-0000-4000-8000-00000000ac04'; // administrador de A que autoriza excepciones (alta dirección)
const UC = 'a2a2a2a2-0000-4000-8000-00000000ac02'; // colaborador de A, responsable de los riesgos
const UD = 'a3a3a3a3-0000-4000-8000-00000000ac03'; // colaborador de A, otra persona
const UB = 'b1b1b1b1-0000-4000-8000-00000000ac01'; // administrador de B
const EN = new Date('2026-12-04T15:00:00Z');
const CONSTANCIA = { tipo: 'acta' as const, referencia: 'Acta 3, carpeta SIG', fecha: '2026-12-01' };
const ESCALA = ['Muy raro', 'Raro', 'Posible', 'Frecuente', 'Casi seguro'] as const;

const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('aceptación del residual sobre PostgreSQL real', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 8 });
  const owner = () => pools.db('owner');
  // Administradores: todo lo de gestión. Colaboradores: solo consultar (los casos de uso exigen el permiso que corresponde).
  const autorizacion: AutorizacionPort = {
    puede: async (usuarioId, permiso) => usuarioId === UA || usuarioId === UX || usuarioId === UB || permiso === 'riesgos.ver' || permiso === 'acciones.estado',
  };
  const unidad = () => crearUnidadDeTrabajoCertificacion(pools.db('app'));
  type Unidad = ReturnType<typeof unidad>;
  const nuevoId = () => randomUUID();
  const reloj = () => EN;
  const alterada = (alterar: (c: ContextoCertificacion) => ContextoCertificacion): Unidad =>
    ({ ejecutar: <T>(empresa: typeof A, fn: (c: ContextoCertificacion) => Promise<T>) => unidad().ejecutar(empresa, async (c) => fn(alterar(c))) }) as Unidad;
  const sinBitacora = () =>
    alterada((c) => ({
      ...c,
      bitacora: {
        registrar: async () => {
          throw new Error('bitácora caída');
        },
      },
    }));

  const yo = { empresaId: A, usuarioId: UA };

  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const tabla of ['riesgo_aceptacion', 'accion_tratamiento', 'riesgo_evaluacion', 'criterios_version', 'riesgo', 'control', 'usuario'])
        await sql`delete from ${sql.table(tabla)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };
  const sembrar = async (id: typeof A, slug: string, personas: readonly [string, string][]) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42') on conflict do nothing`.execute(trx);
      for (const [u, rol] of personas)
        await sql`insert into usuario (id, empresa_id, nombre, correo, rol) values (${u}, ${id}, ${'Persona ' + u.slice(0, 4)}, ${u.slice(0, 4) + slug + '@example.test'}, ${rol}) on conflict do nothing`.execute(trx);
    });
  };

  const casos = (u: Unidad = unidad()) => ({
    crearRiesgo: new CrearRiesgoUseCase(u, autorizacion, reloj, nuevoId),
    cambiarRiesgo: new CambiarRiesgoUseCase(u, autorizacion, reloj, sha256),
    crearAccion: new CrearAccionUseCase(u, autorizacion, reloj, nuevoId, sha256),
    estadoAccion: new CambiarEstadoAccionUseCase(u, autorizacion, reloj, sha256),
    residual: new RegistrarResidualUseCase(u, autorizacion, reloj, nuevoId),
    aceptar: new RegistrarAceptacionUseCase(u, autorizacion, reloj, nuevoId, sha256),
    evitar: new ConfirmarEvitarUseCase(u, autorizacion, reloj, nuevoId),
    criterios: new GuardarCriteriosUseCase(u, autorizacion, reloj),
    revaluar: new RevaluarRiesgoUseCase(u, autorizacion, reloj, nuevoId),
  });

  const riesgo = async (extra: Record<string, unknown> = {}) =>
    casos().crearRiesgo.ejecutar({ ...yo, titulo: 'Riesgo de prueba', escenario: 'Escenario', responsableId: UC, probabilidad: 4, impacto: 4, decision: 'mitigar', ...extra } as never);
  const conResidual = async (r: { id: string }, probabilidad = 2, impacto = 2) => casos().residual.ejecutar({ ...yo, riesgoId: r.id, probabilidad, impacto });
  const aceptar = (riesgoId: string, extra: Record<string, unknown> = {}, u: Unidad = unidad()) =>
    new RegistrarAceptacionUseCase(u, autorizacion, reloj, nuevoId, sha256).ejecutar({ ...yo, riesgoId, constancia: CONSTANCIA, nota: 'Residual dentro del nivel de aceptación', ...extra } as never);

  /** El estado de la aceptación leído de la base (la misma regla que usa el caso de uso al aceptar). */
  const estadoDe = async (riesgoId: string): Promise<EstadoAceptacion> => {
    const estado = await unidad().ejecutar(A, (c) => estadoDelRiesgo(c, riesgoId, '2026-12-04'));
    if (estado === null) throw new Error('riesgo no encontrado');
    return estado;
  };

  const fila = (id: string) =>
    conTenant(owner(), A, async (trx) => (await sql<Record<string, unknown>>`select numero, tipo, nivel_residual_aceptado, residual_confirmado, excepcional, autoriza_id, constancia_fecha::text as constancia_fecha, autoriza_constancia_tipo, autoriza_constancia_referencia, creado_por from riesgo_aceptacion where riesgo_id = ${id}`.execute(trx)).rows);
  const contar = (riesgoId: string) =>
    conTenant(owner(), A, async (trx) => Number((await sql<{ n: string }>`select count(*) as n from riesgo_aceptacion where empresa_id = ${A} and riesgo_id = ${riesgoId}`.execute(trx)).rows[0]!.n));
  const marca = () => conTenant(owner(), A, async (trx) => Number((await sql<{ m: string | null }>`select max(id) as m from bitacora`.execute(trx)).rows[0]!.m ?? 0));
  const hechosDesde = (desde: number, accion: string) =>
    conTenant(owner(), A, async (trx) => (await sql<{ objeto: string; despues: unknown }>`select objeto, despues from bitacora where empresa_id = ${A} and accion = ${accion} and id > ${desde} order by id`.execute(trx)).rows);

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'acep-a', [
      [UA, 'administrador_sig'],
      [UX, 'alta_direccion'],
      [UC, 'colaborador'],
      [UD, 'colaborador'],
    ]);
    await sembrar(B, 'acep-b', [[UB, 'administrador_sig']]);
    await casos().criterios.ejecutar({ ...yo, probabilidad: ESCALA, impacto: ESCALA, nivelAceptacion: 'medio', versionEsperada: 0 } as never);
  });
  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  it('registra la aceptación: la fila guarda lo decidido y el hecho entra en la bitácora de la misma operación', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    const desde = await marca();
    const dto = await aceptar(r.id);
    expect(dto).toMatchObject({ nivelResidual: 'bajo', nivelAceptacion: 'medio', excepcional: false, estado: 'vigente' });
    const [f] = await fila(r.id);
    expect(f).toMatchObject({ numero: 1, tipo: 'aceptacion', nivel_residual_aceptado: 'bajo', residual_confirmado: false, excepcional: false, autoriza_id: null, constancia_fecha: '2026-12-01', creado_por: UA });
    expect(await hechosDesde(desde, 'riesgo.aceptado')).toEqual([{ objeto: `riesgo:${r.codigo}`, despues: { nivel_residual: 'bajo', excepcional: false, autoriza: false } }]);
  });

  it('la base rechaza una excepción sin la constancia del autorizador (migración 0031)', async () => {
    const r = await riesgo();
    await conPrevia(r.id, 4, 4); // crítico: por encima de «medio»
    await aceptar(r.id, { excepcional: { autorizaId: UX, vencimiento: '2027-06-30', constanciaAutoriza: { tipo: 'acta', referencia: 'Acta de dirección 2026-12', fecha: '2026-12-01' } } });
    const [f] = await fila(r.id);
    expect(f).toMatchObject({ excepcional: true });
    // La tabla es inmutable para la aplicación; esta comprobación va por el dueño y solo prueba la restricción de la tabla.
    await expect(
      conTenant(owner(), A, (trx) => sql`update riesgo_aceptacion set autoriza_constancia_tipo = null where empresa_id = ${A} and riesgo_id = ${r.id}`.execute(trx)),
    ).rejects.toThrow(/riesgo_aceptacion_constancia_autoriza/);
  });

  it('si la bitácora falla, la aceptación no queda guardada (todo o nada)', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    await expect(aceptar(r.id, {}, sinBitacora())).rejects.toThrow(/bitácora caída/);
    expect(await contar(r.id)).toBe(0);
    expect(await estadoDe(r.id)).toBe('sin_aceptar');
  });

  it('un residual por encima del nivel de aceptación exige autorización y queda como excepcional', async () => {
    const r = await riesgo();
    await conPrevia(r.id, 4, 4); // crítico: por encima de «medio»
    await expect(aceptar(r.id)).rejects.toBeInstanceOf(ConflictoError);
    const dto = await aceptar(r.id, { excepcional: { autorizaId: UX, vencimiento: '2027-06-30', constanciaAutoriza: { tipo: 'acta', referencia: 'Acta de dirección 2026-12', fecha: '2026-12-01' } } });
    expect(dto).toMatchObject({ excepcional: true, estado: 'excepcional', nivelResidual: 'critico' });
    const [f] = await fila(r.id);
    expect(f).toMatchObject({ excepcional: true, autoriza_id: UX, nivel_residual_aceptado: 'critico', autoriza_constancia_tipo: 'acta', autoriza_constancia_referencia: 'Acta de dirección 2026-12' });
    expect(await estadoDe(r.id)).toBe('excepcional');
  });

  it('la aceptación vale hasta que cambie el responsable o la decisión; cambiar una descripción no la invalida', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    await aceptar(r.id);
    expect(await estadoDe(r.id)).toBe('vigente');
    const sinCambio = await casos().cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: r.version, descripcion: 'Una descripción distinta' } as never);
    expect(await estadoDe(r.id)).toBe('vigente');
    await casos().cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: sinCambio.version, responsableId: UD } as never);
    expect(await estadoDe(r.id)).toBe('vencida_por_cambios');
  });

  it('un análisis nuevo (revaloración) invalida la aceptación anterior', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    await aceptar(r.id);
    expect(await estadoDe(r.id)).toBe('vigente');
    await casos().revaluar.ejecutar({ ...yo, id: r.id, probabilidad: 3, impacto: 3, motivo: 'periodica', versionEsperada: r.version } as never);
    // El residual escrito queda «por revisar» al revalorar: el estado es sin_evaluar (no vigente), hasta volver a escribirlo.
    expect(await estadoDe(r.id)).toBe('sin_evaluar');
  });

  it('cambiar la decisión también la invalida', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    await aceptar(r.id);
    await casos().cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: r.version, decision: 'transferir' } as never);
    expect(await estadoDe(r.id)).toBe('vencida_por_cambios');
  });

  it('con la eliminación hecha, «evitar» se confirma y ya no pide aceptación', async () => {
    const r = await riesgo({ decision: 'evitar' });
    const accion = await casos().crearAccion.ejecutar({ ...yo, riesgoId: r.id, descripcion: 'Eliminar el servicio', tipo: 'eliminacion_actividad', responsableId: UC, fechaObjetivo: '2027-01-31' } as never);
    expect(await estadoDe(r.id)).toBe('sin_evaluar'); // «evitar» sin eliminación hecha aún no tiene residual que aceptar
    await casos().estadoAccion.ejecutar({ ...yo, id: accion.id, versionEsperada: accion.version, estado: 'hecha' } as never);
    expect(await estadoDe(r.id)).toBe('sin_aceptar'); // eliminación hecha, pero sin confirmar: no basta para «no requiere»
    await casos().evitar.ejecutar({ ...yo, riesgoId: r.id, accionId: accion.id, nota: 'El servicio se dio de baja' });
    expect(await estadoDe(r.id)).toBe('no_requiere');
    const [f] = await fila(r.id);
    expect(f).toMatchObject({ tipo: 'evitar_confirmado', nivel_residual_aceptado: null, excepcional: false });
  });

  it('una aceptación concurrente no se cuela: solo una queda guardada', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    const resultados = await Promise.allSettled([aceptar(r.id), aceptar(r.id)]);
    expect(resultados.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(resultados.filter((x) => x.status === 'rejected' && x.reason instanceof ConflictoError)).toHaveLength(1);
    expect(await contar(r.id)).toBe(1);
  });

  it('la empresa B no ve ni acepta las aceptaciones de A', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    await aceptar(r.id);
    expect(await unidad().ejecutar(B, (c) => c.aceptaciones.listarDeRiesgo(r.id))).toEqual([]);
    const intruso = new RegistrarAceptacionUseCase(unidad(), autorizacion, reloj, nuevoId, sha256);
    await expect(intruso.ejecutar({ empresaId: B, usuarioId: UB, riesgoId: r.id, constancia: CONSTANCIA, nota: 'Intento ajeno' } as never)).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    expect(await contar(r.id)).toBe(1);
  });

  it('la lectura en bloque de la empresa trae solo sus aceptaciones, en orden, y nada de B', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    await aceptar(r.id);
    const deA = await unidad().ejecutar(A, (c) => c.aceptaciones.listarDeEmpresa());
    expect(deA.filter((f) => f.riesgoId === r.id)).toHaveLength(1);
    expect(await unidad().ejecutar(B, (c) => c.aceptaciones.listarDeEmpresa())).toEqual([]);
  });

  it('cambiar el nivel de aceptación de la empresa invalida las aceptaciones (último: cambia los criterios de A)', async () => {
    const r = await riesgo();
    await conPrevia(r.id);
    await aceptar(r.id);
    expect(await estadoDe(r.id)).toBe('vigente');
    await casos().criterios.ejecutar({ ...yo, probabilidad: ESCALA, impacto: ESCALA, nivelAceptacion: 'alto', versionEsperada: 1 } as never);
    expect(await estadoDe(r.id)).toBe('vencida_por_cambios');
  });

  /** Un riesgo con su residual escrito, listo para aceptar (residual 2x2, dentro de «medio»). */
  async function conPrevia(riesgoId: string, probabilidad = 2, impacto = 2) {
    await conResidual({ id: riesgoId }, probabilidad, impacto);
  }
});
