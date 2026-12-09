import { EvaluacionRiesgo, Riesgo } from '@sig/certificacion';
import { A, ADMIN, AlmacenFalso, B, COLAB, EstadoFalso } from '@sig/certificacion/prueba';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearArnes, hechosEnMemoria, type Arnes } from '../autenticacion/prueba/arnes.js';
import { erroresDeEsquema } from '../autenticacion/prueba/contrato.js';
import { CertificacionApiModule } from './certificacion-api.module.js';
import { opcionesDePrueba } from './prueba/opciones.js';

// Residual, aceptación y «evitar» confirmado (ADR 038) sobre una aplicación Nest REAL con los casos de uso reales. Cada respuesta se valida
// contra los esquemas de openapi.yaml. Orden: 401 → 403 → 400 → 404 → 409. La empresa sale del token, nunca del cuerpo.
const ADMIN_B = '66666666-6666-4666-8666-666666666666';
const SIN_PERMISOS = '99999999-9999-4999-8999-999999999999';
const ID_FALSO = 'dddddddd-0000-4000-8000-000000000000';
const AUTORIZA = '55555555-5555-4555-8555-555555555555';
const NOTA_PRIVADA = 'NOTA-PRIVADA Dar de baja el servicio';
const CONSTANCIA = { tipo: 'acta', referencia: 'REFERENCIA-PRIVADA Acta 3', fecha: '2026-11-20' };
const RESIDUAL = { probabilidad: 2, impacto: 2, nota: 'Controles aplicados' };
const ACEPTACION = { constancia: CONSTANCIA, nota: 'Residual dentro del nivel de aceptación' };
const EN = new Date('2026-11-24T15:00:00Z');

const RUTAS: [string, string, unknown][] = [
  ['POST', `/riesgos/${ID_FALSO}/residual`, RESIDUAL],
  ['GET', `/riesgos/${ID_FALSO}/aceptacion`, undefined],
  ['POST', `/riesgos/${ID_FALSO}/aceptacion`, ACEPTACION],
  ['POST', `/riesgos/${ID_FALSO}/evitar`, { accionId: ID_FALSO, nota: 'x' }],
];

describe('controladores de residual, aceptación y evitar (ADR 038)', () => {
  let arnes: Arnes;
  let estado: EstadoFalso;
  const bitacora = hechosEnMemoria();
  let sesion = 0;
  const token = (empresa: string, usuario: string) => arnes.firmar(empresa, usuario, { sid: `s-${++sesion}` });
  const tAdmin = () => token(A, ADMIN);
  const tColab = () => token(A, COLAB);
  const tSin = () => token(A, SIN_PERMISOS);
  const tAdminB = () => token(B, ADMIN_B);

  beforeAll(async () => {
    estado = new EstadoFalso();
    arnes = await crearArnes({ hechos: bitacora.hechos, modulos: [CertificacionApiModule.register(opcionesDePrueba({ estado, almacen: new AlmacenFalso(), reloj: () => EN }))] });
  });
  afterAll(async () => {
    await arnes.cerrar();
  });
  beforeEach(() => {
    estado.riesgos.clear();
    estado.riesgosEstado.acciones.clear();
    estado.riesgosEstado.evaluacionesRiesgo.clear();
    estado.riesgosEstado.aceptaciones.clear();
    estado.riesgosEstado.criterios.clear();
    estado.eventos = [];
    estado.permisos.clear();
    estado.carrera = false;
    estado.fallarBitacora = false;
    estado.conceder(ADMIN, A, 'riesgos.ver', 'riesgos.gestionar', 'riesgos.aceptar', 'acciones.estado');
    estado.conceder(COLAB, A, 'riesgos.ver', 'acciones.estado');
    estado.conceder(ADMIN_B, B, 'riesgos.ver', 'riesgos.gestionar', 'riesgos.aceptar', 'acciones.estado');
    const persona = (id: string, nombre: string, rol: string | null = 'colaborador') => ({ id, nombre, rol, activa: rol !== null });
    estado.documentosEstado.personas.set(A, [persona(ADMIN, 'Ana Admin', 'administrador_sig'), persona(COLAB, 'Carla'), persona(AUTORIZA, 'Alta dirección', 'alta_direccion')]);
    estado.documentosEstado.personas.set(B, [persona(ADMIN_B, 'Admin B', 'administrador_sig')]);
    estado.riesgosEstado.criterios.set(`${A}|1`, { version: 1, probabilidad: ['a', 'b', 'c', 'd', 'e'], impacto: ['a', 'b', 'c', 'd', 'e'], nivelAceptacion: 'medio', creadoPor: ADMIN, creadoEn: EN });
    bitacora.estado.eventos = [];
    bitacora.estado.falla = false;
  });

  type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const json = async (r: Response) => (await r.json()) as J;
  const pedir = (ruta: string, t: string | undefined, metodo = 'GET', cuerpo?: unknown) => arnes.pedir(ruta, t, metodo, cuerpo);
  const problema = async (r: Response, status: number, codigo: string) => {
    expect(r.status).toBe(status);
    expect(r.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    const c = await json(r);
    expect(c).toMatchObject({ status, codigo });
    expect(erroresDeEsquema('Problema', c)).toEqual([]);
  };
  const valida = (nombre: string, c: unknown) => expect(erroresDeEsquema(nombre, c), nombre).toEqual([]);
  /** Un riesgo de la empresa con su análisis vigente (4 x 4), y responsable activo. */
  const riesgo = (empresaId: typeof A, k: number, extra: Record<string, unknown> = {}) => {
    const r = Riesgo.crear({
      id: `dddddddd-0000-4000-8000-${String(k).padStart(12, '0')}`,
      empresaId,
      codigo: `R-${String(k).padStart(3, '0')}`,
      titulo: `Riesgo ${k}`,
      probabilidad: 4,
      impacto: 4,
      decision: 'mitigar',
      escenario: 'Escenario',
      responsableId: empresaId === A ? COLAB : ADMIN_B,
      ...extra,
    } as never);
    estado.riesgos.set(r.id, r);
    const e = EvaluacionRiesgo.inicial({ id: `eeeeeeee-0000-4000-8000-${String(k).padStart(12, '0')}`, empresaId, creadoPor: ADMIN, creadoEn: EN, nota: null, riesgoId: r.id, probabilidad: 4, impacto: 4 } as never);
    estado.riesgosEstado.evaluacionesRiesgo.set(e.id, e);
    return r;
  };

  describe('401 sin token', () => {
    it.each(RUTAS)('%s %s', async (metodo, ruta, cuerpo) => {
      await problema(await pedir(ruta, undefined, metodo, cuerpo), 401, 'no_autenticado');
      expect(estado.riesgosEstado.aceptaciones.size).toBe(0);
    });
  });

  describe('403 sin permiso: se decide ANTES de mirar el cuerpo o el riesgo', () => {
    it.each(RUTAS)('%s %s', async (metodo, ruta, cuerpo) => {
      await problema(await pedir(ruta, await tSin(), metodo, cuerpo), 403, 'sin_permiso');
    });
    it('el colaborador consulta el estado pero no escribe el residual, la aceptación ni confirma «evitar»', async () => {
      const r = riesgo(A, 1);
      expect((await pedir(`/riesgos/${r.id}/aceptacion`, await tColab())).status).toBe(200);
      for (const [metodo, ruta, cuerpo] of [
        ['POST', `/riesgos/${r.id}/residual`, RESIDUAL],
        ['POST', `/riesgos/${r.id}/aceptacion`, ACEPTACION],
        ['POST', `/riesgos/${r.id}/evitar`, { accionId: ID_FALSO, nota: 'x' }],
      ] as [string, string, unknown][])
        await problema(await pedir(ruta, await tColab(), metodo, cuerpo), 403, 'sin_permiso');
      expect(estado.riesgosEstado.aceptaciones.size).toBe(0);
    });
  });

  it('residual: 201 con el esquema del contrato y el hecho en la bitácora, sin la nota', async () => {
    const r = riesgo(A, 1);
    const res = await pedir(`/riesgos/${r.id}/residual`, await tAdmin(), 'POST', { ...RESIDUAL, nota: NOTA_PRIVADA });
    expect(res.status).toBe(201);
    const c = await json(res);
    valida('ResidualRegistrado', c);
    expect(c).toMatchObject({ numero: 2, probabilidad: 2, impacto: 2, nivel: 'bajo', puntaje: 4 });
    expect(estado.eventos.at(-1)).toMatchObject({ accion: 'residual.registrado' });
    expect(JSON.stringify(estado.eventos)).not.toMatch(/NOTA-PRIVADA/);
  });

  it('residual valida la escala (400) y no escribe por encima del análisis', async () => {
    const r = riesgo(A, 1);
    await problema(await pedir(`/riesgos/${r.id}/residual`, await tAdmin(), 'POST', { probabilidad: 9, impacto: 2 }), 400, 'parametro_invalido');
    await problema(await pedir(`/riesgos/${r.id}/residual`, await tAdmin(), 'POST', { probabilidad: 5, impacto: 5, nota: 'x' }), 400, 'parametro_invalido');
  });

  it('aceptar: 201 con la aceptación, el estado vigente y avisos; la constancia no sale de la bitácora', async () => {
    const r = riesgo(A, 1);
    await pedir(`/riesgos/${r.id}/residual`, await tAdmin(), 'POST', RESIDUAL);
    const res = await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', ACEPTACION);
    expect(res.status).toBe(201);
    const c = await json(res);
    valida('AceptacionRegistrada', c);
    expect(c).toMatchObject({ numero: 1, nivelResidual: 'bajo', nivelAceptacion: 'medio', excepcional: false, estado: 'vigente' });
    expect(c.avisos).toContain('plan_sin_aprobar');
    const lectura = await json(await pedir(`/riesgos/${r.id}/aceptacion`, await tColab()));
    valida('AceptacionEstado', lectura);
    expect(lectura).toEqual({ estado: 'vigente' });
    expect(estado.eventos.at(-1)).toMatchObject({ accion: 'riesgo.aceptado' });
    expect(JSON.stringify(estado.eventos)).not.toMatch(/REFERENCIA-PRIVADA/);
  });

  it('aceptar sin residual, sin responsable o sin criterios no se registra (409) y sin datos bien formados es 400', async () => {
    const r = riesgo(A, 1);
    await problema(await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', ACEPTACION), 409, 'conflicto');
    await pedir(`/riesgos/${r.id}/residual`, await tAdmin(), 'POST', RESIDUAL);
    await problema(await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', { ...ACEPTACION, nota: '   ' }), 400, 'parametro_invalido');
    await problema(await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', { ...ACEPTACION, constancia: { ...CONSTANCIA, fecha: '2027-01-01' } }), 400, 'parametro_invalido');
    estado.riesgosEstado.criterios.clear();
    await problema(await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', ACEPTACION), 409, 'conflicto');
  });

  it('una segunda aceptación mientras la primera vale es 409', async () => {
    const r = riesgo(A, 1);
    await pedir(`/riesgos/${r.id}/residual`, await tAdmin(), 'POST', RESIDUAL);
    expect((await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', ACEPTACION)).status).toBe(201);
    await problema(await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', ACEPTACION), 409, 'conflicto');
  });

  it('excepcional: sin autorización un residual crítico es 409; con quien autoriza y vencimiento futuro, 201', async () => {
    const r = riesgo(A, 1, { probabilidad: 4, impacto: 4 });
    await pedir(`/riesgos/${r.id}/residual`, await tAdmin(), 'POST', { probabilidad: 4, impacto: 4 });
    await problema(await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', ACEPTACION), 409, 'conflicto');
    const res = await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin(), 'POST', { ...ACEPTACION, excepcional: { autorizaId: AUTORIZA, vencimiento: '2027-06-30', constanciaAutoriza: CONSTANCIA } });
    expect(res.status).toBe(201);
    expect(await json(res)).toMatchObject({ excepcional: true, estado: 'excepcional', nivelResidual: 'critico' });
  });

  it('evitar: solo con la eliminación hecha del propio riesgo; después queda confirmado (201) y el estado es «no requiere»', async () => {
    const r = riesgo(A, 1, { decision: 'evitar' });
    const crea = await pedir(`/riesgos/${r.id}/acciones`, await tAdmin(), 'POST', { descripcion: 'Eliminar el servicio', tipo: 'eliminacion_actividad', responsableId: COLAB, fechaObjetivo: '2027-01-31' });
    expect(crea.status).toBe(201);
    const accion = await json(crea);
    await problema(await pedir(`/riesgos/${r.id}/evitar`, await tAdmin(), 'POST', { accionId: accion.id, nota: 'x' }), 409, 'conflicto');
    expect((await pedir(`/acciones/${accion.id}/estado`, await tAdmin(), 'PUT', { versionEsperada: 1, estado: 'hecha', fechaReal: '2026-11-20' })).status).toBe(200);
    const res = await pedir(`/riesgos/${r.id}/evitar`, await tAdmin(), 'POST', { accionId: accion.id, nota: 'Se dio de baja' });
    expect(res.status).toBe(201);
    valida('EvitarConfirmado', await json(res));
    expect(await json(await pedir(`/riesgos/${r.id}/aceptacion`, await tAdmin()))).toEqual({ estado: 'no_requiere' });
  });

  describe('la empresa sale del token y un riesgo ajeno es 404 indistinguible', () => {
    it('ADMIN_B no ve ni escribe el residual ni la aceptación de un riesgo de A', async () => {
      const r = riesgo(A, 1);
      await problema(await pedir(`/riesgos/${r.id}/residual`, await tAdminB(), 'POST', RESIDUAL), 404, 'no_encontrado');
      await problema(await pedir(`/riesgos/${r.id}/aceptacion`, await tAdminB()), 404, 'no_encontrado');
      await problema(await pedir(`/riesgos/${ID_FALSO}/aceptacion`, await tAdminB()), 404, 'no_encontrado');
      expect(estado.riesgosEstado.aceptaciones.size).toBe(0);
    });
    it('una empresa enviada en el cuerpo se ignora: la aceptación queda en la de la sesión', async () => {
      const r = riesgo(A, 1);
      await pedir(`/riesgos/${r.id}/residual`, await tAdmin(), 'POST', { ...RESIDUAL, empresaId: B, usuarioId: ADMIN_B });
      expect(estado.riesgosEstado.evaluacionesRiesgo.size).toBe(2);
      expect([...estado.riesgosEstado.aceptaciones.values()]).toHaveLength(0);
      expect(estado.eventos.at(-1)?.empresaId).toBe(A);
    });
  });
});
