import { describe, expect, it } from 'vitest';
import { AccionTratamiento } from '../domain/accion-tratamiento.js';
import { EvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import { Riesgo } from '../domain/riesgo.js';
import { ConfirmarEvitarUseCase, ObtenerAceptacionUseCase, RegistrarAceptacionUseCase, RegistrarResidualUseCase } from './aceptacion.use-cases.js';
import { ListarRiesgosUseCase } from './riesgos.use-cases.js';
import { ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError, SinPermisoError } from './errores.js';
import { A, ADMIN, B, COLAB, EstadoFalso, crearAutorizacionFalsa, crearUnidadFalsa } from './prueba/fakes.js';

const RESP = '88888888-8888-4888-8888-888888888888';
const AUTO = '55555555-5555-4555-8555-555555555555';
const OTRO_ADMIN = '66666666-6666-4666-8666-666666666666';
const CONSTANCIA_AUTO = { tipo: 'acta' as const, referencia: 'Acta de dirección 12', fecha: '2026-12-01' };
const BAJA = '99999999-9999-4999-8999-999999999999';
const CONSTANCIA = { tipo: 'acta' as const, referencia: 'Acta 3, carpeta SIG', fecha: '2026-12-01' };
const HASH = 'a'.repeat(64);
const hash = () => HASH;
const EN = new Date('2026-12-04T15:00:00Z');

const montar = (criterio: 'medio' | null = 'medio') => {
  const estado = new EstadoFalso();
  estado.conceder(ADMIN, A, 'riesgos.ver', 'riesgos.gestionar', 'riesgos.aceptar');
  estado.conceder(COLAB, A, 'riesgos.ver');
  estado.documentosEstado.personas.set(A, [
    { id: ADMIN, nombre: 'Laura', rol: 'administrador_sig', activa: true },
    { id: RESP, nombre: 'Pedro', rol: 'colaborador', activa: true },
    { id: AUTO, nombre: 'Alta dirección', rol: 'alta_direccion', activa: true },
    { id: OTRO_ADMIN, nombre: 'Administradora', rol: 'administrador_sig', activa: true },
    { id: BAJA, nombre: 'Baja', rol: null, activa: false },
  ]);
  if (criterio !== null) estado.riesgosEstado.criterios.set(`${A}|1`, { version: 1, probabilidad: {}, impacto: {}, nivelAceptacion: criterio, creadoPor: ADMIN, creadoEn: EN } as never);
  let n = 0;
  const nuevoId = () => `eeeeeeee-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const reloj = () => EN;
  const riesgo = (k: number, extra: Record<string, unknown> = {}, conAnalisis = true) => {
    const r = Riesgo.crear({
      id: `dddddddd-0000-4000-8000-${String(k).padStart(12, '0')}`,
      empresaId: A,
      codigo: `R-${String(k).padStart(3, '0')}`,
      titulo: `Riesgo ${k}`,
      probabilidad: 4,
      impacto: 4,
      decision: 'mitigar',
      escenario: 'Escenario',
      responsableId: RESP,
      ...extra,
    } as never);
    estado.riesgos.set(r.id, r);
    if (conAnalisis) {
      const e = EvaluacionRiesgo.inicial({ id: nuevoId(), empresaId: A, creadoPor: ADMIN, creadoEn: EN, nota: null, riesgoId: r.id, probabilidad: 4, impacto: 4 } as never);
      estado.riesgosEstado.evaluacionesRiesgo.set(e.id, e);
    }
    return r;
  };
  const accion = (riesgoId: string, extra: Record<string, unknown> = {}) => {
    const a = AccionTratamiento.reconstruir({
      id: nuevoId(),
      empresaId: A,
      riesgoId,
      numero: 1,
      descripcion: 'Acción',
      tipo: 'control_nuevo',
      responsableId: RESP,
      fechaObjetivo: '2027-01-31',
      controlId: null,
      estado: 'pendiente',
      fechaReal: null,
      nota: null,
      verificacion: null,
      version: 1,
      ...extra,
    } as never);
    estado.riesgosEstado.acciones.set(a.id, a);
    return a;
  };
  const eventos = () => estado.eventos.map((e) => e);
  return {
    estado,
    unidad: crearUnidadFalsa(estado),
    aut: crearAutorizacionFalsa(estado),
    nuevoId,
    reloj,
    riesgo,
    accion,
    eventos,
  };
};

const residual = (m: ReturnType<typeof montar>, riesgoId: string, probabilidad: number, impacto: number, empresaId: string = A, usuarioId: string = ADMIN) =>
  new RegistrarResidualUseCase(m.unidad, m.aut, m.reloj, m.nuevoId).ejecutar({ empresaId, usuarioId, riesgoId, probabilidad, impacto });

const aceptar = (m: ReturnType<typeof montar>, riesgoId: string, extra: Record<string, unknown> = {}, usuarioId: string = ADMIN) =>
  new RegistrarAceptacionUseCase(m.unidad, m.aut, m.reloj, m.nuevoId, hash).ejecutar({
    empresaId: A,
    usuarioId,
    riesgoId,
    constancia: CONSTANCIA,
    nota: 'Residual dentro del nivel de aceptación',
    ...extra,
  } as never);

const falla = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('no falló');
};

describe('RegistrarResidualUseCase', () => {
  it('escribe el residual dentro del análisis y deja el hecho en la bitácora', async () => {
    const m = montar();
    const r = m.riesgo(1);
    const dto = await residual(m, r.id, 2, 2);
    expect(dto).toMatchObject({ numero: 2, probabilidad: 2, impacto: 2, nivel: 'bajo', puntaje: 4 });
    expect(m.eventos().at(-1)).toMatchObject({ accion: 'residual.registrado', objeto: 'evaluacion_riesgo:R-001.E2', despues: { nivel: 'bajo' } });
  });
  it('rechaza un residual que supera al análisis vigente (H5.1)', async () => {
    const m = montar();
    const r = m.riesgo(1);
    expect(await falla(residual(m, r.id, 4, 5))).toBeInstanceOf(ParametroInvalidoError);
  });
  it('valida la escala de cada eje', async () => {
    const m = montar();
    const r = m.riesgo(1);
    expect(await falla(residual(m, r.id, 0, 2))).toBeInstanceOf(ParametroInvalidoError);
  });
  it('solo quien administra riesgos escribe el residual', async () => {
    const m = montar();
    const r = m.riesgo(1);
    expect(await falla(residual(m, r.id, 2, 2, A, COLAB))).toBeInstanceOf(SinPermisoError);
  });
  it('no hay residual que escribir con la decisión «retener»', async () => {
    const m = montar();
    const r = m.riesgo(1, { decision: 'retener' });
    expect(await falla(residual(m, r.id, 2, 2))).toBeInstanceOf(ConflictoError);
  });
  it('no hay residual sin análisis ni para un riesgo retirado o inexistente', async () => {
    const m = montar();
    const sinAnalisis = m.riesgo(2, {}, false);
    expect(await falla(residual(m, sinAnalisis.id, 2, 2))).toBeInstanceOf(ConflictoError);
    expect(await falla(residual(m, 'dddddddd-0000-4000-8000-0000000000ff', 2, 2))).toBeInstanceOf(EntradaNoEncontradaError);
  });
});

describe('RegistrarAceptacionUseCase', () => {
  it('acepta un residual dentro del nivel de aceptación y avisa de lo que falta', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 2, 2);
    const dto = await aceptar(m, r.id);
    expect(dto).toMatchObject({ nivelResidual: 'bajo', nivelAceptacion: 'medio', excepcional: false, estado: 'vigente' });
    expect(dto.avisos).toEqual(['residual_esperado', 'plan_sin_aprobar']);
    expect(m.eventos().at(-1)).toMatchObject({ accion: 'riesgo.aceptado', objeto: 'riesgo:R-001', despues: { nivel_residual: 'bajo', excepcional: false, autoriza: false } });
  });
  it('sin acciones confirmadas no hay aviso de residual esperado cuando todas están hechas y verificadas', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 2, 2);
    m.accion(r.id, { estado: 'hecha', fechaReal: '2026-12-01', verificacion: { fecha: '2026-12-02', nota: 'ok' } });
    const dto = await aceptar(m, r.id);
    expect(dto.avisos).not.toContain('residual_esperado');
  });
  it('avisa si quien registra es el propio responsable', async () => {
    const m = montar();
    const r = m.riesgo(1, { responsableId: ADMIN });
    await residual(m, r.id, 2, 2);
    const dto = await aceptar(m, r.id);
    expect(dto.avisos).toContain('roles_coincidentes');
  });
  it('solo quien tiene el permiso de aceptar puede registrarla', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 2, 2);
    expect(await falla(aceptar(m, r.id, {}, COLAB))).toBeInstanceOf(SinPermisoError);
  });
  it('sin responsable no se acepta', async () => {
    const m = montar();
    const r = m.riesgo(1, { responsableId: null });
    await residual(m, r.id, 2, 2);
    expect(await falla(aceptar(m, r.id))).toBeInstanceOf(ConflictoError);
  });
  it('sin criterios propios de la empresa no se acepta', async () => {
    const m = montar(null);
    const r = m.riesgo(1);
    await residual(m, r.id, 2, 2);
    expect(await falla(aceptar(m, r.id))).toMatchObject({ motivo: 'sin_criterios' });
  });
  it('sin residual escrito no hay nada que aceptar', async () => {
    const m = montar();
    const r = m.riesgo(1);
    expect(await falla(aceptar(m, r.id))).toMatchObject({ motivo: 'sin_residual' });
  });
  it('un residual por encima del nivel de aceptación exige una aceptación excepcional', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 4, 4); // crítico, por encima de «medio»
    expect(await falla(aceptar(m, r.id))).toMatchObject({ motivo: 'requiere_excepcional' });
  });
  it('la aceptación excepcional nombra a quien autoriza y su vencimiento', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 4, 4);
    const dto = await aceptar(m, r.id, { excepcional: { autorizaId: AUTO, vencimiento: '2027-06-30', constanciaAutoriza: CONSTANCIA_AUTO } });
    expect(dto).toMatchObject({ excepcional: true, estado: 'excepcional', nivelResidual: 'critico' });
    expect(m.eventos().at(-1)).toMatchObject({ despues: { excepcional: true, autoriza: true } });
  });
  it('la excepción exige que quien autoriza esté activo, un vencimiento futuro y solo aplica si supera el nivel', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 4, 4);
    expect(await falla(aceptar(m, r.id, { excepcional: { autorizaId: BAJA, vencimiento: '2027-06-30', constanciaAutoriza: CONSTANCIA_AUTO } }))).toBeInstanceOf(ParametroInvalidoError);
    expect(await falla(aceptar(m, r.id, { excepcional: { autorizaId: AUTO, vencimiento: '2026-11-30', constanciaAutoriza: CONSTANCIA_AUTO } }))).toBeInstanceOf(ParametroInvalidoError);
    const m2 = montar();
    const r2 = m2.riesgo(1);
    await residual(m2, r2.id, 2, 2);
    expect(await falla(aceptar(m2, r2.id, { excepcional: { autorizaId: AUTO, vencimiento: '2027-06-30', constanciaAutoriza: CONSTANCIA_AUTO } }))).toBeInstanceOf(ParametroInvalidoError);
  });
  it('la excepción no admite autoaprobación ni una persona que no sea de la alta dirección', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 4, 4);
    expect(await falla(aceptar(m, r.id, { excepcional: { autorizaId: ADMIN, vencimiento: '2027-06-30', constanciaAutoriza: CONSTANCIA_AUTO } }))).toBeInstanceOf(ParametroInvalidoError);
    expect(await falla(aceptar(m, r.id, { excepcional: { autorizaId: OTRO_ADMIN, vencimiento: '2027-06-30', constanciaAutoriza: CONSTANCIA_AUTO } }))).toBeInstanceOf(ParametroInvalidoError);
    expect(await falla(aceptar(m, r.id, { excepcional: { autorizaId: RESP, vencimiento: '2027-06-30', constanciaAutoriza: CONSTANCIA_AUTO } }))).toBeInstanceOf(ParametroInvalidoError);
  });
  it('la excepción caduca como mucho a los 12 meses', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 4, 4);
    expect(await falla(aceptar(m, r.id, { excepcional: { autorizaId: AUTO, vencimiento: '2027-12-05', constanciaAutoriza: CONSTANCIA_AUTO } }))).toBeInstanceOf(ParametroInvalidoError);
    const dto = await aceptar(m, r.id, { excepcional: { autorizaId: AUTO, vencimiento: '2027-12-04', constanciaAutoriza: CONSTANCIA_AUTO } });
    expect(dto).toMatchObject({ excepcional: true });
  });
  it('la excepción exige la constancia propia de quien autoriza', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 4, 4);
    expect(await falla(aceptar(m, r.id, { excepcional: { autorizaId: AUTO, vencimiento: '2027-06-30', constanciaAutoriza: undefined } }))).toBeInstanceOf(ParametroInvalidoError);
    expect(await falla(aceptar(m, r.id, { excepcional: { autorizaId: AUTO, vencimiento: '2027-06-30', constanciaAutoriza: { tipo: 'nada', referencia: 'x', fecha: '2026-12-01' } } }))).toBeInstanceOf(ParametroInvalidoError);
  });
  it('no se registra dos veces una aceptación vigente', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 2, 2);
    await aceptar(m, r.id);
    expect(await falla(aceptar(m, r.id))).toMatchObject({ motivo: 'ya_aceptado' });
  });
  it('valida la justificación y la constancia', async () => {
    const m = montar();
    const r = m.riesgo(1);
    await residual(m, r.id, 2, 2);
    expect(await falla(aceptar(m, r.id, { nota: '   ' }))).toBeInstanceOf(ParametroInvalidoError);
    expect(await falla(aceptar(m, r.id, { constancia: { tipo: 'acta', referencia: 'X', fecha: '2027-01-01' } }))).toBeInstanceOf(ParametroInvalidoError);
  });
  it('con la eliminación hecha, «evitar» no requiere aceptación', async () => {
    const m = montar();
    const r = m.riesgo(1, { decision: 'evitar' });
    m.accion(r.id, { tipo: 'eliminacion_actividad', estado: 'hecha', fechaReal: '2026-12-01', verificacion: null });
    await residual(m, r.id, 2, 2).catch(() => undefined);
    expect(await falla(aceptar(m, r.id))).toMatchObject({ motivo: 'no_requiere' });
  });
  it('un riesgo retirado o inexistente no se acepta', async () => {
    const m = montar();
    expect(await falla(aceptar(m, 'dddddddd-0000-4000-8000-0000000000ff'))).toBeInstanceOf(EntradaNoEncontradaError);
  });
});

describe('ConfirmarEvitarUseCase', () => {
  const confirmar = (m: ReturnType<typeof montar>, riesgoId: string, accionId: string, usuarioId: string = ADMIN) =>
    new ConfirmarEvitarUseCase(m.unidad, m.aut, m.reloj, m.nuevoId).ejecutar({ empresaId: A, usuarioId, riesgoId, accionId, nota: 'La actividad se eliminó' });

  it('confirma «evitar» con la eliminación hecha y lo deja en la bitácora', async () => {
    const m = montar();
    const r = m.riesgo(1, { decision: 'evitar' });
    const a = m.accion(r.id, { tipo: 'eliminacion_actividad', estado: 'hecha', fechaReal: '2026-12-01', verificacion: null });
    const dto = await confirmar(m, r.id, a.id);
    expect(dto.numero).toBe(1);
    expect(m.eventos().at(-1)).toMatchObject({ accion: 'evitar.confirmado', objeto: 'riesgo:R-001' });
  });
  it('no confirma sin la eliminación hecha ni con otra decisión', async () => {
    const m = montar();
    const r = m.riesgo(1, { decision: 'evitar' });
    const pendiente = m.accion(r.id, { tipo: 'eliminacion_actividad' });
    expect(await falla(confirmar(m, r.id, pendiente.id))).toMatchObject({ motivo: 'eliminacion_no_hecha' });
    const otra = m.riesgo(2, { decision: 'mitigar' });
    const hecha = m.accion(otra.id, { tipo: 'eliminacion_actividad', estado: 'hecha', fechaReal: '2026-12-01', verificacion: null });
    expect(await falla(confirmar(m, otra.id, hecha.id))).toMatchObject({ motivo: 'no_es_evitar' });
  });
  it('la acción debe ser de este riesgo, y no se confirma dos veces', async () => {
    const m = montar();
    const r = m.riesgo(1, { decision: 'evitar' });
    const otro = m.riesgo(2, { decision: 'evitar' });
    const ajena = m.accion(otro.id, { tipo: 'eliminacion_actividad', estado: 'hecha', fechaReal: '2026-12-01', verificacion: null });
    expect(await falla(confirmar(m, r.id, ajena.id))).toBeInstanceOf(ParametroInvalidoError);
    const propia = m.accion(r.id, { tipo: 'eliminacion_actividad', estado: 'hecha', fechaReal: '2026-12-01', verificacion: null });
    await confirmar(m, r.id, propia.id);
    expect(await falla(confirmar(m, r.id, propia.id))).toMatchObject({ motivo: 'ya_confirmado' });
  });
  it('solo quien administra riesgos puede confirmarlo', async () => {
    const m = montar();
    const r = m.riesgo(1, { decision: 'evitar' });
    const a = m.accion(r.id, { tipo: 'eliminacion_actividad', estado: 'hecha', fechaReal: '2026-12-01', verificacion: null });
    expect(await falla(confirmar(m, r.id, a.id, COLAB))).toBeInstanceOf(SinPermisoError);
  });
});

describe('ObtenerAceptacionUseCase', () => {
  const UB = 'b1b1b1b1-0000-4000-8000-000000000001';
  it('devuelve el estado de hoy: sin evaluar, y vigente después de aceptar', async () => {
    const m = montar();
    const r = m.riesgo(1);
    const leer = () => new ObtenerAceptacionUseCase(m.unidad, m.aut, m.reloj).ejecutar({ empresaId: A, usuarioId: COLAB, riesgoId: r.id });
    expect(await leer()).toEqual({ estado: 'sin_evaluar' });
    await residual(m, r.id, 2, 2);
    await aceptar(m, r.id);
    expect(await leer()).toEqual({ estado: 'vigente' });
  });
  it('un riesgo de otra empresa, o inexistente, responde no encontrado', async () => {
    const m = montar();
    m.estado.conceder(UB, B, 'riesgos.ver');
    const r = m.riesgo(1);
    const otra = new ObtenerAceptacionUseCase(m.unidad, m.aut, m.reloj);
    expect(await falla(otra.ejecutar({ empresaId: B, usuarioId: UB, riesgoId: r.id }))).toBeInstanceOf(EntradaNoEncontradaError);
    expect(await falla(otra.ejecutar({ empresaId: A, usuarioId: COLAB, riesgoId: 'dddddddd-0000-4000-8000-0000000000ff' }))).toBeInstanceOf(EntradaNoEncontradaError);
  });
  it('sin el permiso de ver riesgos no se lee', async () => {
    const m = montar();
    const r = m.riesgo(1);
    expect(await falla(new ObtenerAceptacionUseCase(m.unidad, m.aut, m.reloj).ejecutar({ empresaId: A, usuarioId: '12121212-1212-4121-8121-121212121212', riesgoId: r.id }))).toBeInstanceOf(SinPermisoError);
  });
});

describe('la lista de riesgos trae el estado de aceptación de cada uno', () => {
  const UB = 'b1b1b1b1-0000-4000-8000-000000000002';
  it('igual que el detalle: vigente donde se aceptó, sin evaluar donde no hay residual', async () => {
    const m = montar();
    const r1 = m.riesgo(1);
    const r2 = m.riesgo(2);
    await residual(m, r1.id, 2, 2);
    await aceptar(m, r1.id);
    const lista = await new ListarRiesgosUseCase(m.unidad, m.aut, m.reloj).ejecutar({ empresaId: A, usuarioId: COLAB });
    expect(lista.find((x) => x.id === r1.id)?.aceptacion).toBe('vigente');
    expect(lista.find((x) => x.id === r2.id)?.aceptacion).toBe('sin_evaluar');
    expect(await new ObtenerAceptacionUseCase(m.unidad, m.aut, m.reloj).ejecutar({ empresaId: A, usuarioId: COLAB, riesgoId: r1.id })).toEqual({ estado: 'vigente' });
  });
  it('la lectura en bloque de una empresa no incluye lo de otra', async () => {
    const m = montar();
    const r1 = m.riesgo(1);
    await residual(m, r1.id, 2, 2);
    await aceptar(m, r1.id);
    m.estado.conceder(UB, B, 'riesgos.ver');
    expect(await m.unidad.ejecutar(B, (c) => c.aceptaciones.listarDeEmpresa())).toEqual([]);
    expect(await m.unidad.ejecutar(B, (c) => c.evaluacionesRiesgo.listarDeEmpresa())).toEqual([]);
    expect(await m.unidad.ejecutar(A, (c) => c.aceptaciones.listarDeEmpresa())).toHaveLength(1);
  });
});

