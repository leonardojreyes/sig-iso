import { createHash } from 'node:crypto';
import { conTenant, GestorPools, leerUrls, ROLES_BD } from '@sig/db';
import { crearEmpresaId } from '@sig/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CambiarAccionUseCase, CambiarEstadoAccionUseCase, CrearAccionUseCase, ListarAccionesUseCase, VerificarEficaciaAccionUseCase } from '../application/acciones.use-cases.js';
import type { AutorizacionPort } from '../application/autorizacion.port.js';
import type { ContextoCertificacion } from '../application/contexto.js';
import { ConflictoDeVersionError, ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError, SinPermisoError } from '../application/errores.js';
import { AprobarPlanUseCase, ObtenerPlanUseCase } from '../application/plan.use-cases.js';
import { CambiarRiesgoUseCase, CrearRiesgoUseCase } from '../application/riesgos.use-cases.js';
import { crearUnidadDeTrabajoCertificacion } from './unidad-de-trabajo-certificacion.js';

const sha256 = (texto: string): string => createHash('sha256').update(texto, 'utf8').digest('hex');

// Con PostgreSQL real: acciones de tratamiento y aprobación del plan (ADR 038, migración 0029). El SQL de los adaptadores, el permiso por objeto
// con personas reales, el rollback si falla la bitácora, la concurrencia (versión y número) y que la empresa B no vea ni toque lo de A.
const A = crearEmpresaId('aaaaaaaa-0000-4000-8000-00000000e9a1');
const B = crearEmpresaId('bbbbbbbb-0000-4000-8000-00000000e9b2');
const UA = 'a1a1a1a1-0000-4000-8000-00000000e9a1'; // administrador de A
const UC = 'a2a2a2a2-0000-4000-8000-00000000e9a2'; // colaborador de A
const UD = 'a3a3a3a3-0000-4000-8000-00000000e9a3'; // colaborador de A (otra persona)
const UB = 'b1b1b1b1-0000-4000-8000-00000000e9b2'; // administrador de B
const KA = 'c0c0c0c0-0000-4000-8000-00000000e9a1'; // control de A
const KB = 'c0c0c0c0-0000-4000-8000-00000000e9b2'; // control de B
const hayBase = ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) && !!process.env.DATABASE_URL_TEST;

describe.skipIf(!hayBase)('acciones de tratamiento y plan sobre PostgreSQL real', () => {
  const pools = new GestorPools(hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {}, { max: 8 });
  const owner = () => pools.db('owner');
  // Administradores: todo. Colaboradores: consultar y cambiar el estado de lo suyo (el permiso por objeto lo decide el caso de uso).
  const autorizacion: AutorizacionPort = {
    puede: async (usuarioId, permiso) => usuarioId === UA || usuarioId === UB || permiso === 'riesgos.ver' || permiso === 'acciones.estado',
  };
  let t = 0;
  let n = 0;
  const reloj = () => new Date(Date.UTC(2026, 10, 25, 15, 0, t++)); // 25 de noviembre de 2026, 10:00 en Ecuador
  const nuevoId = () => `eeeeeeee-0000-4000-8000-${String(Date.now() % 1_000_000).padStart(6, '0')}${String(++n).padStart(6, '0')}`;
  const unidad = () => crearUnidadDeTrabajoCertificacion(pools.db('app'));
  type Unidad = ReturnType<typeof unidad>;
  const alterada = (alterar: (c: ContextoCertificacion) => ContextoCertificacion) =>
    ({ ejecutar: <T>(empresa: typeof A, fn: (c: ContextoCertificacion) => Promise<T>) => unidad().ejecutar(empresa, async (c) => fn(alterar(c))) }) as Unidad;
  const sinBitacora = () => alterada((c) => ({ ...c, bitacora: { registrar: async () => { throw new Error('bitácora caída'); } } }));
  const casos = (u: Unidad = unidad()) => ({
    crearRiesgo: new CrearRiesgoUseCase(u, autorizacion, reloj, nuevoId),
    cambiarRiesgo: new CambiarRiesgoUseCase(u, autorizacion, reloj, sha256),
    crear: new CrearAccionUseCase(u, autorizacion, reloj, nuevoId, sha256),
    cambiar: new CambiarAccionUseCase(u, autorizacion, reloj, sha256),
    estado: new CambiarEstadoAccionUseCase(u, autorizacion, reloj, sha256),
    verificar: new VerificarEficaciaAccionUseCase(u, autorizacion, reloj),
    listar: new ListarAccionesUseCase(u, autorizacion, reloj),
    plan: new ObtenerPlanUseCase(u, autorizacion, sha256, reloj),
    aprobar: new AprobarPlanUseCase(u, autorizacion, reloj, nuevoId, sha256),
  });
  const yo = { empresaId: A, usuarioId: UA };
  const yoB = { empresaId: B, usuarioId: UB };
  const constancia = { tipo: 'acta' as const, referencia: 'Acta 3, carpeta SIG', fecha: '2026-11-20' };
  const datos = { descripcion: 'Activar el doble factor', tipo: 'control_nuevo' as const, responsableId: UC, fechaObjetivo: '2027-01-31' };

  const limpiar = async (id: typeof A) => {
    await conTenant(owner(), id, async (trx) => {
      for (const tabla of ['plan_aprobacion', 'accion_tratamiento', 'riesgo_evaluacion', 'riesgo', 'control', 'usuario']) await sql`delete from ${sql.table(tabla)} where empresa_id = ${id}`.execute(trx);
      await sql`delete from empresa where id = ${id}`.execute(trx);
    });
  };
  const sembrar = async (id: typeof A, slug: string, personas: readonly [string, string][], control: string) => {
    await conTenant(owner(), id, async (trx) => {
      await sql`insert into empresa (id, slug, nombre, color_primario) values (${id}, ${slug}, ${'Empresa ' + slug}, '#0E5C42') on conflict do nothing`.execute(trx);
      for (const [u, rol] of personas)
        await sql`insert into usuario (id, empresa_id, nombre, correo, rol) values (${u}, ${id}, ${'Persona ' + u.slice(0, 2)}, ${u.slice(0, 2) + slug + '@example.test'}, ${rol}) on conflict do nothing`.execute(trx);
      await sql`insert into control (id, empresa_id, codigo, nombre, creado_por, actualizado_por) values (${control}, ${id}, 'C-029', 'Control de prueba', ${personas[0]![0]}, ${personas[0]![0]}) on conflict do nothing`.execute(trx);
    });
  };
  const nuevoRiesgo = (extra: Record<string, unknown> = {}) =>
    casos().crearRiesgo.ejecutar({ ...yo, titulo: 'Riesgo de prueba', escenario: 'Escenario', responsableId: UA, probabilidad: 3, impacto: 3, decision: 'mitigar', ...extra } as never);
  const nuevaAccion = (riesgoId: string, extra: Record<string, unknown> = {}) => casos().crear.ejecutar({ ...yo, riesgoId, ...datos, ...extra } as never);
  const fila = (id: string) =>
    conTenant(owner(), A, async (trx) =>
      (await sql<Record<string, unknown>>`select estado, version, fecha_objetivo::text as fecha_objetivo, fecha_real::text as fecha_real, nota, control_id, verificacion_fecha::text as verificacion_fecha, verificacion_nota from accion_tratamiento where id = ${id}`.execute(trx)).rows[0],
    );
  const contar = (tabla: 'accion_tratamiento' | 'plan_aprobacion', riesgoId: string) =>
    conTenant(owner(), A, async (trx) => Number((await sql<{ n: string }>`select count(*) as n from ${sql.table(tabla)} where empresa_id = ${A} and riesgo_id = ${riesgoId}`.execute(trx)).rows[0]!.n));
  /** Hechos de bitácora de A nuevos desde que se llamó (la bitácora es inmutable y los de otras corridas siguen ahí). */
  const hechosDesde = async (desde: number, accion: string) =>
    conTenant(owner(), A, async (trx) => (await sql<{ objeto: string; despues: unknown }>`select objeto, despues from bitacora where empresa_id = ${A} and accion = ${accion} and id > ${desde} order by id`.execute(trx)).rows);
  const marca = () => conTenant(owner(), A, async (trx) => Number((await sql<{ m: string | null }>`select max(id) as m from bitacora`.execute(trx)).rows[0]!.m ?? 0));

  beforeAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await sembrar(A, 'accint-a', [[UA, 'administrador_sig'], [UC, 'colaborador'], [UD, 'colaborador']], KA);
    await sembrar(B, 'accint-b', [[UB, 'administrador_sig']], KB);
  });
  afterAll(async () => {
    await limpiar(A);
    await limpiar(B);
    await pools.cerrar();
  });

  it('crea, cambia, avanza y verifica: lo guardado coincide (fechas como texto, versión, control) y cada paso deja su hecho', async () => {
    const desde = await marca();
    const r = await nuevoRiesgo();
    const a = await nuevaAccion(r.id, { controlId: KA });
    expect([a.codigo, a.numero, a.estado, a.controlId, a.fechaObjetivo]).toEqual([`${r.codigo}.T1`, 1, 'pendiente', KA, '2027-01-31']);
    const b = await casos().cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 1, descripcion: 'Activar MFA', fechaObjetivo: '2027-03-01', controlId: null });
    expect([b.version, b.controlId]).toEqual([2, null]);
    const c = await casos().estado.ejecutar({ empresaId: A, usuarioId: UC, id: a.id, versionEsperada: 2, estado: 'hecha', nota: 'Listo' });
    expect([c.accion.fechaReal, c.accion.estado]).toEqual(['2026-11-25', 'hecha']);
    const v = await casos().verificar.ejecutar({ ...yo, id: a.id, versionEsperada: 3, fecha: '2026-11-25', nota: 'Se probó con un usuario nuevo' });
    expect(v.version).toBe(4);
    expect(await fila(a.id)).toMatchObject({ estado: 'hecha', version: 4, fecha_objetivo: '2027-03-01', fecha_real: '2026-11-25', nota: 'Listo', control_id: null, verificacion_fecha: '2026-11-25', verificacion_nota: 'Se probó con un usuario nuevo' });
    expect((await hechosDesde(desde, 'accion.creada')).map((h) => h.objeto)).toEqual([`accion_tratamiento:${r.codigo}.T1`]);
    expect(await hechosDesde(desde, 'accion.cambiada')).toHaveLength(1);
    expect((await hechosDesde(desde, 'accion.estado_cambiado'))[0]).toMatchObject({ despues: { estado: 'hecha' } });
    expect(await hechosDesde(desde, 'accion.verificada')).toHaveLength(1);
    // Volver una acción hecha a otro estado borra su fecha real y su verificación.
    const d = await casos().estado.ejecutar({ ...yo, id: a.id, versionEsperada: 4, estado: 'en_curso' });
    expect([d.accion.fechaReal, d.accion.verificacion]).toEqual([null, null]);
    expect(await fila(a.id)).toMatchObject({ estado: 'en_curso', fecha_real: null, verificacion_fecha: null, verificacion_nota: null });
  });

  it('el número es correlativo por riesgo y no se reutiliza; dos creaciones a la vez no chocan', async () => {
    const r = await nuevoRiesgo();
    const r2 = await nuevoRiesgo();
    const [x, y, z] = await Promise.all([nuevaAccion(r.id), nuevaAccion(r.id), nuevaAccion(r.id)]);
    expect([x!.numero, y!.numero, z!.numero].sort()).toEqual([1, 2, 3]);
    await casos().estado.ejecutar({ ...yo, id: x!.id, versionEsperada: 1, estado: 'cancelada' });
    expect((await nuevaAccion(r.id)).numero).toBe(4);
    expect((await nuevaAccion(r2.id)).numero).toBe(1);
  });

  it('PERMISO POR OBJETO con personas reales: la responsable avanza lo suyo; otra colaboradora no; nadie cancela salvo el administrador', async () => {
    const r = await nuevoRiesgo();
    const a = await nuevaAccion(r.id);
    await expect(casos().estado.ejecutar({ empresaId: A, usuarioId: UD, id: a.id, versionEsperada: 1, estado: 'hecha' })).rejects.toBeInstanceOf(SinPermisoError);
    await expect(casos().estado.ejecutar({ empresaId: A, usuarioId: UC, id: a.id, versionEsperada: 1, estado: 'cancelada' })).rejects.toBeInstanceOf(SinPermisoError);
    expect(await fila(a.id)).toMatchObject({ estado: 'pendiente', version: 1 });
    await casos().estado.ejecutar({ empresaId: A, usuarioId: UC, id: a.id, versionEsperada: 1, estado: 'en_curso' });
    await casos().estado.ejecutar({ ...yo, id: a.id, versionEsperada: 2, estado: 'cancelada' });
    expect(await fila(a.id)).toMatchObject({ estado: 'cancelada', version: 3 });
  });

  it('la persona responsable y el control deben ser de la empresa (400): los de B no sirven', async () => {
    const r = await nuevoRiesgo();
    await expect(nuevaAccion(r.id, { responsableId: UB })).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(nuevaAccion(r.id, { controlId: KB })).rejects.toBeInstanceOf(ParametroInvalidoError);
    expect(await contar('accion_tratamiento', r.id)).toBe(0);
  });

  it('CARRERA: dos cambios con la misma versión → uno gana y el otro recibe 409; nada se pisa', async () => {
    const r = await nuevoRiesgo();
    const a = await nuevaAccion(r.id);
    const c = casos();
    const res = await Promise.allSettled([
      c.estado.ejecutar({ ...yo, id: a.id, versionEsperada: 1, estado: 'en_curso' }),
      c.estado.ejecutar({ ...yo, id: a.id, versionEsperada: 1, estado: 'hecha' }),
      c.cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 1, descripcion: 'Otra' }),
    ]);
    expect(res.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    for (const x of res.filter((x) => x.status === 'rejected')) expect((x as PromiseRejectedResult).reason).toBeInstanceOf(ConflictoDeVersionError);
    expect((await fila(a.id))!.version).toBe(2);
  });

  it('ROLLBACK: si falla la bitácora no queda la acción, ni su cambio, ni la aprobación', async () => {
    const r = await nuevoRiesgo();
    await expect(casos(sinBitacora()).crear.ejecutar({ ...yo, riesgoId: r.id, ...datos })).rejects.toThrow('bitácora caída');
    expect(await contar('accion_tratamiento', r.id)).toBe(0);
    const a = await nuevaAccion(r.id);
    await expect(casos(sinBitacora()).estado.ejecutar({ ...yo, id: a.id, versionEsperada: 1, estado: 'hecha' })).rejects.toThrow('bitácora caída');
    await expect(casos(sinBitacora()).cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 1, descripcion: 'Otra' })).rejects.toThrow('bitácora caída');
    expect(await fila(a.id)).toMatchObject({ estado: 'pendiente', version: 1 });
    const { huella } = await casos().plan.ejecutar({ ...yo, riesgoId: r.id });
    await expect(casos(sinBitacora()).aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia })).rejects.toThrow('bitácora caída');
    expect(await contar('plan_aprobacion', r.id)).toBe(0);
  });

  describe('plan de tratamiento', () => {
    it('se aprueba con su constancia; el avance del colaborador NO lo invalida y cancelar una acción SÍ (con su hecho)', async () => {
      const r = await nuevoRiesgo();
      const a1 = await nuevaAccion(r.id);
      const a2 = await nuevaAccion(r.id, { descripcion: 'Capacitar al personal' });
      const { huella } = await casos().plan.ejecutar({ ...yo, riesgoId: r.id });
      expect(huella).toMatch(/^[0-9a-f]{64}$/);
      const desde = await marca();
      const plan = await casos().aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia });
      expect(plan.estado).toBe('aprobado');
      expect(plan.aprobacion).toMatchObject({ numero: 1, responsableId: UA, registradaPor: UA, mismaPersona: true, decision: 'mitigar', constancia });
      expect(await contar('plan_aprobacion', r.id)).toBe(1);
      expect(await hechosDesde(desde, 'plan.aprobado')).toMatchObject([{ objeto: `plan:${r.codigo}`, despues: { constancia_tipo: 'acta', misma_persona: true } }]);
      // Avance de la persona responsable: el plan sigue aprobado.
      await casos().estado.ejecutar({ empresaId: A, usuarioId: UC, id: a1.id, versionEsperada: 1, estado: 'hecha' });
      expect((await casos().plan.ejecutar({ ...yo, riesgoId: r.id })).estado).toBe('aprobado');
      expect(await hechosDesde(desde, 'plan.devuelto_a_borrador')).toHaveLength(0);
      // Cancelar una acción lo devuelve a borrador.
      await casos().estado.ejecutar({ ...yo, id: a2.id, versionEsperada: 1, estado: 'cancelada' });
      expect(await casos().plan.ejecutar({ ...yo, riesgoId: r.id })).toMatchObject({ estado: 'borrador', cambios: ['acciones'] });
      expect(await hechosDesde(desde, 'plan.devuelto_a_borrador')).toMatchObject([{ objeto: `plan:${r.codigo}`, despues: { cambio: 'acciones' } }]);
    });

    it('cambiar la decisión o el responsable del riesgo lo devuelve a borrador, con un hecho por causa', async () => {
      const r = await nuevoRiesgo();
      await nuevaAccion(r.id);
      const { huella } = await casos().plan.ejecutar({ ...yo, riesgoId: r.id });
      await casos().aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia });
      const desde = await marca();
      await casos().cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: 1, decision: 'transferir', responsableId: UC });
      expect((await hechosDesde(desde, 'plan.devuelto_a_borrador')).map((h) => h.despues)).toEqual([{ cambio: 'decision' }, { cambio: 'responsable' }]);
      expect(await casos().plan.ejecutar({ ...yo, riesgoId: r.id })).toMatchObject({ estado: 'borrador', cambios: ['decision', 'responsable'] });
    });

    it('re-aprobar toma el número siguiente; aprobar con una huella vieja da 409; dos aprobaciones a la vez dejan una sola', async () => {
      const r = await nuevoRiesgo();
      const a = await nuevaAccion(r.id);
      const { huella } = await casos().plan.ejecutar({ ...yo, riesgoId: r.id });
      const res = await Promise.allSettled([casos().aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia }), casos().aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia })]);
      expect(res.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      expect((res.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(ConflictoError);
      expect(await contar('plan_aprobacion', r.id)).toBe(1);
      await casos().cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 1, descripcion: 'Otra cosa' });
      await expect(casos().aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia })).rejects.toBeInstanceOf(ConflictoError);
      const nueva = (await casos().plan.ejecutar({ ...yo, riesgoId: r.id })).huella;
      expect((await casos().aprobar.ejecutar({ ...yo, riesgoId: r.id, huella: nueva, constancia })).aprobacion?.numero).toBe(2);
    });
  });

  describe('AISLAMIENTO entre empresas', () => {
    it('B no ve, no cambia, no verifica ni aprueba lo de A (404 indistinguible) y A no se altera', async () => {
      const r = await nuevoRiesgo();
      const a = await nuevaAccion(r.id);
      const { huella } = await casos().plan.ejecutar({ ...yo, riesgoId: r.id });
      expect(await casos().listar.ejecutar(yoB)).toEqual([]);
      await expect(casos().cambiar.ejecutar({ ...yoB, id: a.id, versionEsperada: 1, descripcion: 'intruso' })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
      await expect(casos().estado.ejecutar({ ...yoB, id: a.id, versionEsperada: 1, estado: 'hecha' })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
      await expect(casos().verificar.ejecutar({ ...yoB, id: a.id, versionEsperada: 1, fecha: '2026-11-25', nota: 'x' })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
      await expect(casos().crear.ejecutar({ ...yoB, riesgoId: r.id, ...datos, responsableId: UB })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
      await expect(casos().plan.ejecutar({ ...yoB, riesgoId: r.id })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
      await expect(casos().aprobar.ejecutar({ ...yoB, riesgoId: r.id, huella, constancia })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
      expect(await fila(a.id)).toMatchObject({ estado: 'pendiente', version: 1, nota: null });
      expect(await contar('plan_aprobacion', r.id)).toBe(0);
    });

    it('una lista de A solo trae acciones de A', async () => {
      const lista = await casos().listar.ejecutar(yo);
      expect(lista.length).toBeGreaterThan(0);
      const empresas = await conTenant(owner(), A, async (trx) => (await sql<{ e: string }>`select distinct empresa_id as e from accion_tratamiento`.execute(trx)).rows.map((x) => x.e));
      expect(empresas).toEqual([A]);
    });
  });
});
