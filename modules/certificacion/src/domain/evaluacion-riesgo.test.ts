import { crearEmpresaId } from '@sig/tenancy';
import { describe, expect, it } from 'vitest';
import { ErrorCertificacion } from './errores.js';
import {
  analisisVigente,
  estadoDeRevisionRiesgo,
  EvaluacionRiesgo,
  MOTIVOS_REVALUACION,
  NOTA_EVALUACION_MAX,
  proximaRevisionPorOmision,
  TIPOS_EVALUACION,
} from './evaluacion-riesgo.js';
import { hoyEnEcuador } from './fechas.js';

const EMPRESA = crearEmpresaId('aaaaaaaa-0000-4000-8000-0000000000e1');
const RIESGO = 'cccccccc-1111-4111-8111-111111111111';
const PERSONA = '22222222-2222-4222-8222-222222222222';
const EN = new Date('2026-11-25T15:00:00Z');
let n = 0;
const id = () => `eeeeeeee-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const comun = { empresaId: EMPRESA, riesgoId: RIESGO, creadoPor: PERSONA, creadoEn: EN };
const inicial = (extra: Record<string, unknown> = {}) => EvaluacionRiesgo.inicial({ ...comun, id: id(), probabilidad: 3, impacto: 4, ...extra } as never);
const falla = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e as ErrorCertificacion;
  }
  return undefined;
};

describe('listas cerradas', () => {
  it('tipos y motivos', () => {
    expect([...TIPOS_EVALUACION]).toEqual(['inicial', 'revaluacion', 'revision', 'residual']);
    expect([...MOTIVOS_REVALUACION]).toEqual(['periodica', 'cambio_significativo', 'incidente', 'tras_tratamiento', 'cambio_criterios_contexto']);
  });
});

describe('EvaluacionRiesgo.inicial', () => {
  it('es la número 1, sin motivo, con nivel calculado y criterios «por omisión» si no se indican', () => {
    const e = inicial();
    expect(e).toMatchObject({ numero: 1, tipo: 'inicial', motivo: null, nota: null, criteriosVersion: null, migrada: false, puntaje: 12, nivel: 'alto' });
    expect(e.riesgoId).toBe(RIESGO);
  });
  it('guarda la versión de criterios con que se evaluó y la nota recortada', () => {
    expect(inicial({ criteriosVersion: 2, nota: '  con los criterios nuevos ' })).toMatchObject({ criteriosVersion: 2, nota: 'con los criterios nuevos' });
  });
  it('rechaza valores fuera de la escala, versiones no enteras, notas largas o con caracteres de control', () => {
    for (const malo of [{ probabilidad: 0 }, { impacto: 6 }, { probabilidad: 2.5 }, { criteriosVersion: 0 }, { criteriosVersion: 1.5 }, { nota: 'x'.repeat(NOTA_EVALUACION_MAX + 1) }, { nota: 'a‮b' }, { id: 'no-uuid' }, { creadoPor: 'no-uuid' }, { creadoEn: new Date('x') }])
      expect(falla(() => inicial(malo)), JSON.stringify(malo)).toBeInstanceOf(ErrorCertificacion);
  });
  it('una nota de solo espacios es no tener nota', () => {
    expect(inicial({ nota: '   ' }).nota).toBeNull();
  });
});

describe('revaluar', () => {
  it('crea la siguiente evaluación con motivo, y la vigente pasa a ser ella', () => {
    const h = [inicial()];
    const r = EvaluacionRiesgo.revaluar(h, { ...comun, id: id(), probabilidad: 2, impacto: 4, motivo: 'tras_tratamiento', nota: 'se instaló cifrado' });
    expect(r).toMatchObject({ numero: 2, tipo: 'revaluacion', motivo: 'tras_tratamiento', probabilidad: 2, impacto: 4, puntaje: 8, nivel: 'medio', riesgoId: RIESGO });
    expect(analisisVigente([...h, r])).toBe(r);
  });
  it('exige un motivo de la lista cerrada', () => {
    const h = [inicial()];
    for (const motivo of [undefined, null, 'porque sí', 'periodica '])
      expect(falla(() => EvaluacionRiesgo.revaluar(h, { ...comun, id: id(), probabilidad: 2, impacto: 4, motivo } as never))?.campo, String(motivo)).toBe('motivo');
  });
  it('sin historial no hay a qué revaluar, y el historial debe ser de un solo riesgo y empresa', () => {
    expect(falla(() => EvaluacionRiesgo.revaluar([], { ...comun, id: id(), probabilidad: 2, impacto: 4, motivo: 'incidente' }))?.campo).toBe('historial');
    const ajena = EvaluacionRiesgo.inicial({ ...comun, riesgoId: 'dddddddd-1111-4111-8111-111111111111', id: id(), probabilidad: 1, impacto: 1 });
    expect(falla(() => EvaluacionRiesgo.revaluar([inicial(), ajena], { ...comun, id: id(), probabilidad: 2, impacto: 4, motivo: 'incidente' }))?.campo).toBe('historial');
  });
  it('numera después de la mayor, aunque el historial llegue desordenado', () => {
    const a = inicial();
    const b = EvaluacionRiesgo.revaluar([a], { ...comun, id: id(), probabilidad: 1, impacto: 1, motivo: 'periodica' });
    const c = EvaluacionRiesgo.revaluar([b, a], { ...comun, id: id(), probabilidad: 5, impacto: 5, motivo: 'incidente' });
    expect(c.numero).toBe(3);
  });
});

describe('revisar (sin cambio)', () => {
  it('copia probabilidad e impacto de la vigente, sin motivo, y queda en el historial como revisión', () => {
    const a = inicial();
    const r = EvaluacionRiesgo.revisar([a], { ...comun, id: id(), nota: 'revisado sin cambios' });
    expect(r).toMatchObject({ numero: 2, tipo: 'revision', motivo: null, probabilidad: 3, impacto: 4, nota: 'revisado sin cambios' });
    expect(analisisVigente([a, r])).toBe(r);
  });
  it('conserva la versión de criterios de la vigente salvo que se indique otra', () => {
    const a = inicial({ criteriosVersion: 3 });
    expect(EvaluacionRiesgo.revisar([a], { ...comun, id: id() }).criteriosVersion).toBe(3);
    expect(EvaluacionRiesgo.revisar([a], { ...comun, id: id(), criteriosVersion: 4 }).criteriosVersion).toBe(4);
    expect(EvaluacionRiesgo.revisar([a], { ...comun, id: id(), criteriosVersion: null }).criteriosVersion).toBeNull();
  });
  it('sin historial no hay qué revisar', () => {
    expect(falla(() => EvaluacionRiesgo.revisar([], { ...comun, id: id() }))?.campo).toBe('historial');
  });
});

describe('analisisVigente', () => {
  it('es la última evaluación del análisis; las residuales no cuentan como análisis', () => {
    const a = inicial();
    const residual = EvaluacionRiesgo.reconstruir({ ...comun, id: id(), numero: 2, tipo: 'residual', probabilidad: 1, impacto: 2, motivo: null, nota: null, criteriosVersion: null, migrada: false });
    expect(analisisVigente([a, residual])).toBe(a);
    expect(analisisVigente([])).toBeNull();
  });
  it('una revisión posterior a la residual numera después de ella', () => {
    const a = inicial();
    const residual = EvaluacionRiesgo.reconstruir({ ...comun, id: id(), numero: 2, tipo: 'residual', probabilidad: 1, impacto: 2, motivo: null, nota: null, criteriosVersion: null, migrada: false });
    expect(EvaluacionRiesgo.revisar([a, residual], { ...comun, id: id() }).numero).toBe(3);
  });
});

describe('reconstruir (lo que viene de la base)', () => {
  const fila = { ...comun, id: '', numero: 1, tipo: 'inicial', probabilidad: 2, impacto: 5, motivo: null, nota: null, criteriosVersion: null, migrada: true };
  it('acepta una inicial migrada', () => {
    expect(EvaluacionRiesgo.reconstruir({ ...fila, id: id() } as never)).toMatchObject({ migrada: true, tipo: 'inicial', nivel: 'alto' });
  });
  it('aplica las mismas reglas que la base', () => {
    for (const mala of [
      { tipo: 'revaluacion', motivo: null }, // la revaluación exige motivo
      { tipo: 'inicial', motivo: 'periodica' }, // la inicial no lleva motivo
      { tipo: 'revision', migrada: true }, // solo la inicial puede ser migrada
      { tipo: 'otra' },
      { numero: 0 },
    ])
      expect(falla(() => EvaluacionRiesgo.reconstruir({ ...fila, id: id(), ...mala } as never)), JSON.stringify(mala)).toBeInstanceOf(ErrorCertificacion);
  });
});

describe('proximaRevisionPorOmision', () => {
  it('es un año después de la última revisión', () => {
    expect(proximaRevisionPorOmision('2026-11-25')).toBe('2027-11-25');
    expect(proximaRevisionPorOmision('2028-02-29')).toBe('2029-02-28');
  });
  it('rechaza una fecha que no existe', () => {
    expect(falla(() => proximaRevisionPorOmision('2026-02-31'))?.campo).toBe('fecha');
  });
});

describe('estadoDeRevisionRiesgo (fecha de Ecuador)', () => {
  const hoy = '2026-11-25';
  it.each([
    ['2026-11-24', 'vencida'],
    ['2025-01-01', 'vencida'],
    ['2026-11-25', 'vence_pronto'], // vence hoy: todavía no está vencida
    ['2026-12-25', 'vence_pronto'], // a 30 días, inclusive
    ['2026-12-26', 'al_dia'], // a 31 días
    ['2027-11-25', 'al_dia'],
  ])('próxima revisión %s con hoy %s es %s', (proxima, esperado) => {
    expect(estadoDeRevisionRiesgo(proxima, hoy)).toBe(esperado);
  });
  it('sin fecha: «sin_fecha»', () => {
    expect(estadoDeRevisionRiesgo(null, hoy)).toBe('sin_fecha');
  });
  it('rechaza fechas que no existen', () => {
    expect(falla(() => estadoDeRevisionRiesgo('2026-02-31', hoy))?.campo).toBe('proximaRevision');
    expect(falla(() => estadoDeRevisionRiesgo('2026-11-25', '25/11/2026'))?.campo).toBe('hoy');
  });
  it('con la fecha de Ecuador: a las 22:00 del 25 en Ecuador (03:00Z del 26) todavía es 25', () => {
    expect(estadoDeRevisionRiesgo('2026-11-25', hoyEnEcuador(new Date('2026-11-26T03:00:00Z')))).toBe('vence_pronto');
    expect(estadoDeRevisionRiesgo('2026-11-25', hoyEnEcuador(new Date('2026-11-26T06:00:00Z')))).toBe('vencida');
  });
});
