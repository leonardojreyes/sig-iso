import { describe, expect, it } from 'vitest';
import { ErrorCertificacion } from './errores.js';
import {
  analisisVigenteDe,
  comprobarTopeResidual,
  eliminacionHecha,
  estadoDeAceptacion,
  origenResidual,
  residualConfirmado,
  residualPorRevisar,
  ultimoResidual,
  type AceptacionDelResidual,
  type AccionParaAceptacion,
  type EntradaEstadoAceptacion,
  type EvaluacionParaAceptacion,
} from './aceptacion.js';

const HOY = '2026-12-07';
const ANALISIS: EvaluacionParaAceptacion = { id: 'e1', numero: 1, tipo: 'inicial', probabilidad: 4, impacto: 4 };
const RESIDUAL: EvaluacionParaAceptacion = { id: 'r1', numero: 2, tipo: 'residual', probabilidad: 2, impacto: 3 };
const ACCION_HECHA: AccionParaAceptacion = { tipo: 'control_nuevo', estado: 'hecha', cuenta: true, verificacion: { fecha: '2026-12-01' } };
const ELIMINACION_HECHA: AccionParaAceptacion = { tipo: 'eliminacion_actividad', estado: 'hecha', cuenta: true, verificacion: null };
const ACEPTACION: AceptacionDelResidual = {
  tipo: 'aceptacion',
  analisisId: 'e1',
  residualId: 'r1',
  decision: 'mitigar',
  responsableId: 'p1',
  nivelAceptacion: 'medio',
  excepcional: false,
  vencimiento: null,
};
const base = (extra: Partial<EntradaEstadoAceptacion> = {}): EntradaEstadoAceptacion => ({
  decision: 'mitigar',
  responsableId: 'p1',
  historial: [ANALISIS, RESIDUAL],
  acciones: [ACCION_HECHA],
  nivelAceptacion: 'medio',
  aceptacion: ACEPTACION,
  hoy: HOY,
  ...extra,
});

describe('tope del residual (H5.1)', () => {
  it('acepta un residual igual o menor en ambos ejes', () => {
    expect(() => comprobarTopeResidual(ANALISIS, RESIDUAL)).not.toThrow();
    expect(() => comprobarTopeResidual(ANALISIS, { probabilidad: 4, impacto: 4 })).not.toThrow();
  });
  it('rechaza un residual que supera al análisis en un solo eje', () => {
    expect(() => comprobarTopeResidual(ANALISIS, { probabilidad: 5, impacto: 1 })).toThrow(ErrorCertificacion);
    expect(() => comprobarTopeResidual(ANALISIS, { probabilidad: 1, impacto: 5 })).toThrow(ErrorCertificacion);
  });
});

describe('origen del residual según la decisión (H5.2)', () => {
  it('retener usa el análisis; mitigar y transferir exigen un residual escrito', () => {
    expect(origenResidual('retener', [])).toBe('analisis');
    expect(origenResidual('mitigar', [])).toBe('escrito');
    expect(origenResidual('transferir', [])).toBe('escrito');
  });
  it('evitar no requiere residual solo con la eliminación hecha (ajuste 2)', () => {
    expect(origenResidual('evitar', [ELIMINACION_HECHA])).toBe('no_aplica');
    expect(origenResidual('evitar', [])).toBe('escrito');
    expect(origenResidual('evitar', [{ ...ELIMINACION_HECHA, estado: 'en_curso' }])).toBe('escrito');
    expect(origenResidual('evitar', [{ ...ELIMINACION_HECHA, cuenta: false }])).toBe('escrito');
  });
  it('una eliminación hecha cuenta solo si además cuenta como tratamiento', () => {
    expect(eliminacionHecha([{ ...ELIMINACION_HECHA, cuenta: false }])).toBe(false);
    expect(eliminacionHecha([ELIMINACION_HECHA])).toBe(true);
  });
});

describe('residual confirmado (esperado frente a confirmado)', () => {
  it('exige acciones vigentes, todas hechas y verificadas', () => {
    expect(residualConfirmado([])).toBe(false);
    expect(residualConfirmado([ACCION_HECHA])).toBe(true);
    expect(residualConfirmado([ACCION_HECHA, { ...ACCION_HECHA, estado: 'en_curso', verificacion: null }])).toBe(false);
    expect(residualConfirmado([{ ...ACCION_HECHA, verificacion: null }])).toBe(false);
    // Las canceladas no cuentan: no bloquean la confirmación.
    expect(residualConfirmado([ACCION_HECHA, { ...ACCION_HECHA, cuenta: false, estado: 'cancelada', verificacion: null }])).toBe(true);
  });
});

describe('historial del análisis y del residual', () => {
  it('el análisis vigente es el de número más alto, sin contar residuales', () => {
    const revaluado: EvaluacionParaAceptacion = { id: 'e3', numero: 3, tipo: 'revaluacion', probabilidad: 3, impacto: 3 };
    expect(analisisVigenteDe([ANALISIS, RESIDUAL, revaluado])?.id).toBe('e3');
    expect(analisisVigenteDe([RESIDUAL])).toBeNull();
  });
  it('el último residual es el de número más alto', () => {
    expect(ultimoResidual([RESIDUAL, { ...RESIDUAL, id: 'r2', numero: 4 }])?.id).toBe('r2');
    expect(ultimoResidual([ANALISIS])).toBeNull();
  });
  it('el residual queda por revisar si se revaluó el análisis después o si ya no cabe', () => {
    expect(residualPorRevisar([ANALISIS, RESIDUAL])).toBe(false);
    expect(residualPorRevisar([ANALISIS, RESIDUAL, { id: 'e3', numero: 3, tipo: 'revaluacion', probabilidad: 4, impacto: 4 }])).toBe(true);
    expect(residualPorRevisar([{ ...ANALISIS, probabilidad: 1, impacto: 1 }, RESIDUAL])).toBe(true);
    expect(residualPorRevisar([RESIDUAL])).toBe(false);
  });
});

describe('estadoDeAceptacion (H5.5)', () => {
  it('sin análisis no hay nada que aceptar: sin evaluar', () => {
    expect(estadoDeAceptacion(base({ historial: [] }))).toBe('sin_evaluar');
  });
  it('mitigar o transferir sin residual escrito: sin evaluar', () => {
    expect(estadoDeAceptacion(base({ historial: [ANALISIS] }))).toBe('sin_evaluar');
    expect(estadoDeAceptacion(base({ decision: 'transferir', historial: [ANALISIS] }))).toBe('sin_evaluar');
  });
  it('un residual que ya no se sostiene por una revaluación: sin evaluar (hay que volver a escribirlo)', () => {
    const revaluado: EvaluacionParaAceptacion = { id: 'e3', numero: 3, tipo: 'revaluacion', probabilidad: 3, impacto: 3 };
    expect(estadoDeAceptacion(base({ historial: [ANALISIS, RESIDUAL, revaluado] }))).toBe('sin_evaluar');
  });
  it('con residual pero sin aceptación: sin aceptar', () => {
    expect(estadoDeAceptacion(base({ aceptacion: null }))).toBe('sin_aceptar');
  });
  it('sin criterios propios de la empresa no se acepta: sin aceptar', () => {
    expect(estadoDeAceptacion(base({ nivelAceptacion: null }))).toBe('sin_aceptar');
  });
  it('una aceptación vigente con los mismos datos: vigente', () => {
    expect(estadoDeAceptacion(base())).toBe('vigente');
  });
  it('retener vigente con el análisis como residual', () => {
    const aceptacion = { ...ACEPTACION, decision: 'retener' as const, residualId: null };
    expect(estadoDeAceptacion(base({ decision: 'retener', aceptacion }))).toBe('vigente');
  });
  it('vencida por cambios cuando cambia el análisis, el residual, la decisión, el responsable o el nivel', () => {
    const otraRevaluacion: EvaluacionParaAceptacion = { id: 'e9', numero: 3, tipo: 'revaluacion', probabilidad: 4, impacto: 4 };
    const nuevoResidual: EvaluacionParaAceptacion = { id: 'r9', numero: 4, tipo: 'residual', probabilidad: 2, impacto: 2 };
    expect(estadoDeAceptacion(base({ historial: [ANALISIS, RESIDUAL, otraRevaluacion, nuevoResidual] }))).toBe('vencida_por_cambios');
    expect(estadoDeAceptacion(base({ historial: [{ ...ANALISIS, id: 'otro' }, RESIDUAL] }))).toBe('vencida_por_cambios');
    expect(estadoDeAceptacion(base({ historial: [ANALISIS, { ...RESIDUAL, id: 'otro-residual' }] }))).toBe('vencida_por_cambios');
    expect(estadoDeAceptacion(base({ decision: 'transferir' }))).toBe('vencida_por_cambios');
    expect(estadoDeAceptacion(base({ responsableId: 'otra' }))).toBe('vencida_por_cambios');
    expect(estadoDeAceptacion(base({ nivelAceptacion: 'alto' }))).toBe('vencida_por_cambios');
  });
  it('cambiar solo descripciones de criterios no invalida la aceptación (ajuste 5): vigente', () => {
    // Los criterios no entran en la comparación: solo el nivel de aceptación y los ids que sostienen la aceptación.
    expect(estadoDeAceptacion(base({ nivelAceptacion: 'medio' }))).toBe('vigente');
  });
  it('una aceptación excepcional vigente: excepcional', () => {
    const excepcional = { ...ACEPTACION, excepcional: true, vencimiento: '2027-06-30' };
    expect(estadoDeAceptacion(base({ aceptacion: excepcional }))).toBe('excepcional');
  });
  it('una aceptación excepcional vencida no cuenta: sin aceptar', () => {
    const vencida = { ...ACEPTACION, excepcional: true, vencimiento: '2026-11-30' };
    expect(estadoDeAceptacion(base({ aceptacion: vencida }))).toBe('sin_aceptar');
  });
  it('un «evitar confirmado» no sirve para una decisión que exige aceptación: sin aceptar', () => {
    const evitar = { ...ACEPTACION, tipo: 'evitar_confirmado' as const };
    expect(estadoDeAceptacion(base({ aceptacion: evitar }))).toBe('sin_aceptar');
  });
  it('evitar con la eliminación hecha y la confirmación registrada: no requiere', () => {
    const confirmado = { tipo: 'evitar_confirmado', analisisId: ANALISIS.id, residualId: null, decision: 'evitar', responsableId: 'p1', nivelAceptacion: 'medio', excepcional: false, vencimiento: null };
    expect(estadoDeAceptacion(base({ decision: 'evitar', acciones: [ELIMINACION_HECHA], historial: [ANALISIS], aceptacion: confirmado as never }))).toBe('no_requiere');
  });
  it('evitar con la eliminación hecha pero sin confirmar: sin aceptar, no «no requiere»', () => {
    expect(estadoDeAceptacion(base({ decision: 'evitar', acciones: [ELIMINACION_HECHA], historial: [ANALISIS], aceptacion: null }))).toBe('sin_aceptar');
  });
  it('una revisión sin cambio no invalida la aceptación', () => {
    const REVISION = { id: 'rev1', numero: 3, tipo: 'revision', probabilidad: 3, impacto: 4 } as const;
    const a = { tipo: 'aceptacion', analisisId: ANALISIS.id, residualId: RESIDUAL.id, decision: 'mitigar', responsableId: 'p1', nivelAceptacion: 'medio', excepcional: false, vencimiento: null };
    expect(estadoDeAceptacion(base({ historial: [ANALISIS, RESIDUAL, REVISION as never], aceptacion: a as never }))).toBe('vigente');
  });
  it('evitar sin la eliminación hecha sigue exigiendo residual y aceptación', () => {
    expect(estadoDeAceptacion(base({ decision: 'evitar', acciones: [], historial: [ANALISIS] }))).toBe('sin_evaluar');
    expect(estadoDeAceptacion(base({ decision: 'evitar', acciones: [], aceptacion: null }))).toBe('sin_aceptar');
  });
});
