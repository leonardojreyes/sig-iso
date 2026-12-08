import { crearEmpresaId } from '@sig/tenancy';
import { describe, expect, it } from 'vitest';
import { AccionTratamiento, codigoDeAccion, ESTADOS_ACCION, TIPOS_ACCION } from './accion-tratamiento.js';
import { ErrorCertificacion } from './errores.js';

const EMPRESA = crearEmpresaId('aaaaaaaa-0000-4000-8000-0000000000e1');
const ID = 'cccccccc-1111-4111-8111-111111111111';
const RIESGO = 'dddddddd-1111-4111-8111-111111111111';
const PERSONA = '22222222-2222-4222-8222-222222222222';
const OTRA = '33333333-3333-4333-8333-333333333333';
const CONTROL = '44444444-4444-4444-8444-444444444444';
const HOY = '2026-12-04';
const base = {
  id: ID,
  empresaId: EMPRESA,
  riesgoId: RIESGO,
  numero: 1,
  descripcion: 'Activar el doble factor',
  tipo: 'control_nuevo',
  responsableId: PERSONA,
  fechaObjetivo: '2027-01-31',
} as const;
const nueva = (cambio: Record<string, unknown> = {}) => AccionTratamiento.nueva({ ...base, ...cambio } as never);
const campo = (f: () => unknown): string | undefined => {
  try {
    f();
  } catch (e) {
    if (e instanceof ErrorCertificacion) return e.campo;
    throw e;
  }
  return undefined;
};

describe('acción de tratamiento', () => {
  it('nace pendiente, sin fecha real, nota ni verificación', () => {
    const a = nueva();
    expect([a.estado, a.fechaReal, a.nota, a.verificacion, a.controlId, a.version]).toEqual(['pendiente', null, null, null, null, 1]);
    expect(codigoDeAccion('R-001', a.numero)).toBe('R-001.T1');
  });

  it('valida cada dato y las listas cerradas', () => {
    const malos: [Record<string, unknown>, string][] = [
      [{ descripcion: '   ' }, 'descripcion'],
      [{ descripcion: 'x'.repeat(501) }, 'descripcion'],
      [{ descripcion: 'con‮engaño' }, 'descripcion'],
      [{ tipo: 'magia' }, 'tipo'],
      [{ responsableId: null }, 'responsableId'],
      [{ fechaObjetivo: '2027-02-31' }, 'fechaObjetivo'],
      [{ controlId: 'no' }, 'controlId'],
      [{ numero: 0 }, 'numero'],
      [{ riesgoId: 'x' }, 'riesgoId'],
    ];
    for (const [cambio, esperado] of malos) expect(campo(() => nueva(cambio))).toBe(esperado);
    expect(TIPOS_ACCION).toHaveLength(5);
    expect(ESTADOS_ACCION).toEqual(['pendiente', 'en_curso', 'hecha', 'cancelada']);
  });

  it('al reconstruir exige la misma coherencia que la base', () => {
    const r = (c: Record<string, unknown>) => () => AccionTratamiento.reconstruir({ ...base, estado: 'pendiente', version: 1, ...c } as never);
    expect(campo(r({ estado: 'vencida' }))).toBe('estado');
    expect(campo(r({ estado: 'hecha' }))).toBe('fechaReal');
    expect(campo(r({ fechaReal: HOY }))).toBe('fechaReal');
    expect(campo(r({ verificacion: { fecha: HOY, nota: 'ok' } }))).toBe('verificacion');
    expect(campo(r({ version: 0 }))).toBe('version');
  });

  it('cambiar el contenido sube la versión; sin cambios devuelve la misma', () => {
    const a = nueva();
    expect(a.conCambios({ descripcion: base.descripcion })).toBe(a);
    const b = a.conCambios({ descripcion: 'Activar MFA', responsableId: OTRA, controlId: CONTROL, tipo: 'mejora_control', fechaObjetivo: '2027-03-01' });
    expect([b.descripcion, b.responsableId, b.controlId, b.tipo, b.fechaObjetivo, b.version]).toEqual(['Activar MFA', OTRA, CONTROL, 'mejora_control', '2027-03-01', 2]);
    expect(b.conCambios({ controlId: null }).controlId).toBeNull();
  });

  it('una acción cancelada no se edita: primero se reactiva', () => {
    const c = nueva().cambiarEstado({ estado: 'cancelada' }, HOY);
    expect(campo(() => c.conCambios({ descripcion: 'otra' }))).toBe('accion');
    expect(c.cuenta).toBe(false);
    const r = c.cambiarEstado({ estado: 'pendiente' }, HOY);
    expect([r.cuenta, r.conCambios({ descripcion: 'otra' }).descripcion]).toEqual([true, 'otra']);
  });

  it('pasar a «hecha» registra la fecha real (hoy por omisión) y nunca futura', () => {
    expect(nueva().cambiarEstado({ estado: 'hecha' }, HOY).fechaReal).toBe(HOY);
    expect(nueva().cambiarEstado({ estado: 'hecha', fechaReal: '2026-11-30' }, HOY).fechaReal).toBe('2026-11-30');
    expect(campo(() => nueva().cambiarEstado({ estado: 'hecha', fechaReal: '2026-12-05' }, HOY))).toBe('fechaReal');
    expect(campo(() => nueva().cambiarEstado({ estado: 'en_curso', fechaReal: HOY }, HOY))).toBe('fechaReal');
  });

  it('salir de «hecha» borra la fecha real y la verificación', () => {
    const v = nueva().cambiarEstado({ estado: 'hecha' }, HOY).verificarEficacia({ fecha: HOY, nota: 'Se probó el ingreso' }, HOY);
    const r = v.cambiarEstado({ estado: 'en_curso' }, HOY);
    expect([r.fechaReal, r.verificacion, r.version]).toEqual([null, null, v.version + 1]);
  });

  it('la nota: ausente se conserva, vacía se quita; sin cambios devuelve la misma acción', () => {
    const a = nueva().cambiarEstado({ estado: 'en_curso', nota: 'Cotizando' }, HOY);
    expect(a.cambiarEstado({ estado: 'en_curso' }, HOY)).toBe(a);
    expect(a.cambiarEstado({ estado: 'en_curso', nota: '' }, HOY).nota).toBeNull();
    const h = a.cambiarEstado({ estado: 'hecha', fechaReal: '2026-12-01' }, HOY);
    expect(h.cambiarEstado({ estado: 'hecha' }, HOY)).toBe(h);
    expect(h.nota).toBe('Cotizando');
  });

  it('el responsable avanza su acción, pero no la cancela ni la reactiva', () => {
    const a = nueva();
    expect(a.cambiarEstadoPorResponsable({ estado: 'hecha' }, HOY).estado).toBe('hecha');
    expect(campo(() => a.cambiarEstadoPorResponsable({ estado: 'cancelada' }, HOY))).toBe('estado');
    const c = a.cambiarEstado({ estado: 'cancelada' }, HOY);
    expect(campo(() => c.cambiarEstadoPorResponsable({ estado: 'pendiente' }, HOY))).toBe('accion');
  });

  it('verificar la eficacia exige acción hecha, nota y una fecha entre la real y hoy', () => {
    expect(campo(() => nueva().verificarEficacia({ fecha: HOY, nota: 'ok' }, HOY))).toBe('accion');
    const h = nueva().cambiarEstado({ estado: 'hecha', fechaReal: '2026-12-01' }, HOY);
    expect(campo(() => h.verificarEficacia({ fecha: '2026-11-30', nota: 'ok' }, HOY))).toBe('fecha');
    expect(campo(() => h.verificarEficacia({ fecha: '2026-12-05', nota: 'ok' }, HOY))).toBe('fecha');
    expect(campo(() => h.verificarEficacia({ fecha: HOY, nota: ' ' }, HOY))).toBe('nota');
    expect(h.verificarEficacia({ fecha: '2026-12-01', nota: ' Revisado ' }, HOY).verificacion).toEqual({ fecha: '2026-12-01', nota: 'Revisado' });
  });

  it('«vencida» se deriva: fecha objetivo pasada y pendiente o en curso', () => {
    const a = nueva({ fechaObjetivo: HOY });
    expect(a.vencida(HOY)).toBe(false);
    expect(a.vencida('2026-12-05')).toBe(true);
    expect(a.cambiarEstado({ estado: 'en_curso' }, HOY).vencida('2026-12-05')).toBe(true);
    expect(a.cambiarEstado({ estado: 'hecha' }, HOY).vencida('2027-01-01')).toBe(false);
    expect(a.cambiarEstado({ estado: 'cancelada' }, HOY).vencida('2027-01-01')).toBe(false);
  });
});
