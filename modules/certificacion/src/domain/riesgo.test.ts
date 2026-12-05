import { crearEmpresaId } from '@sig/tenancy';
import { describe, expect, it } from 'vitest';
import { ErrorCertificacion } from './errores.js';
import { escalaVigente, codigoDeRiesgo, numeroDeRiesgo, CORTES_NIVEL, DECISIONES_TRATAMIENTO, ESCALA_MAX, ESCALA_MIN, calcularNivel, nombreDeNivel, Riesgo } from './riesgo.js';

const EMPRESA = crearEmpresaId('aaaaaaaa-0000-4000-8000-0000000000e1');
const ID = 'cccccccc-1111-4111-8111-111111111111';
const PERSONA = '22222222-2222-4222-8222-222222222222';
const base = {
  id: ID,
  empresaId: EMPRESA,
  codigo: 'R-001',
  titulo: 'Pérdida de portátiles',
  probabilidad: 3,
  impacto: 4,
  decision: 'mitigar',
} as const;
const falla = (cambio: Record<string, unknown>) => {
  try {
    Riesgo.crear({ ...base, ...cambio } as never);
  } catch (e) {
    return e as ErrorCertificacion;
  }
  return undefined;
};

describe('calcularNivel', () => {
  it.each([
    [1, 1, 1, 'bajo'],
    [2, 2, 4, 'bajo'],
    [1, 5, 5, 'medio'],
    [3, 3, 9, 'medio'],
    [2, 5, 10, 'alto'],
    [3, 5, 15, 'alto'],
    [4, 4, 16, 'critico'],
    [5, 5, 25, 'critico'],
  ])('%i × %i = %i es %s (cortes inclusivos)', (p, i, puntaje, nivel) => {
    expect(calcularNivel(p, i)).toEqual({ puntaje, nivel });
  });

  it('rechaza valores fuera de 1 a 5, decimales y no numéricos', () => {
    for (const malo of [0, 6, -1, 2.5, Number.NaN, '3', null, undefined]) {
      expect(() => calcularNivel(malo as never, 3)).toThrow(ErrorCertificacion);
      expect(() => calcularNivel(3, malo as never)).toThrow(ErrorCertificacion);
    }
  });

  it('los cortes cubren toda la escala sin huecos ni solapes', () => {
    expect(ESCALA_MIN).toBe(1);
    expect(ESCALA_MAX).toBe(5);
    let esperado = 1;
    for (const c of CORTES_NIVEL) {
      expect(c.desde).toBe(esperado);
      esperado = c.hasta + 1;
    }
    expect(esperado).toBe(ESCALA_MAX * ESCALA_MAX + 1);
  });

  it('nombra cada nivel con palabras', () => {
    expect(nombreDeNivel('critico')).toBe('crítico');
  });
});

describe('Riesgo.crear', () => {
  it('acepta un riesgo mínimo: vigente, versión 1, opcionales nulos y nivel calculado', () => {
    const r = Riesgo.crear(base);
    expect(r).toMatchObject({
      codigo: 'R-001',
      descripcion: null,
      responsableId: null,
      estado: 'vigente',
      version: 1,
      puntaje: 12,
      nivel: 'alto',
    });
    expect(r.vigente).toBe(true);
  });

  it('conoce las cuatro decisiones', () => {
    expect([...DECISIONES_TRATAMIENTO]).toEqual(['mitigar', 'retener', 'transferir', 'evitar']);
  });

  it('exige responsable al retener y no para las demás decisiones', () => {
    expect(falla({ decision: 'retener' })?.campo).toBe('responsableId');
    expect(Riesgo.crear({ ...base, decision: 'retener', responsableId: PERSONA.toUpperCase() }).responsableId).toBe(PERSONA);
    for (const d of ['mitigar', 'transferir', 'evitar'] as const) expect(Riesgo.crear({ ...base, decision: d }).responsableId).toBeNull();
  });

  it('valida código, título, descripción, decisión, escala, estado y versión', () => {
    expect(falla({ codigo: 'riesgo 1' })?.campo).toBe('codigo');
    expect(falla({ codigo: 'R-1' })?.campo).toBe('codigo');
    expect(falla({ titulo: '   ' })?.campo).toBe('titulo');
    expect(falla({ titulo: 'x'.repeat(121) })?.campo).toBe('titulo');
    expect(falla({ descripcion: 'x'.repeat(1001) })?.campo).toBe('descripcion');
    expect(falla({ titulo: 'a\u0000b' })?.campo).toBe('titulo');
    expect(falla({ decision: 'ignorar' })?.campo).toBe('decision');
    expect(falla({ probabilidad: 6 })?.campo).toBe('probabilidad');
    expect(falla({ impacto: 0 })?.campo).toBe('impacto');
    expect(falla({ id: 'no-uuid' })?.campo).toBe('id');
    expect(falla({ estado: 'otro' })?.campo).toBe('estado');
    expect(falla({ version: 0 })?.campo).toBe('version');
    expect(falla({ responsableId: 'no-uuid' })?.campo).toBe('responsableId');
  });

  it('no incluye el valor recibido en el error', () => {
    expect(falla({ titulo: 'x'.repeat(500) })?.message).not.toContain('xxxxx');
  });
});

describe('Riesgo.conCambios', () => {
  it('aplica cambios, recalcula el nivel y sube la versión', () => {
    const r = Riesgo.crear(base).conCambios({ probabilidad: 1, impacto: 2 });
    expect(r).toMatchObject({ puntaje: 2, nivel: 'bajo', version: 2 });
  });

  it('devuelve el mismo riesgo si nada cambia', () => {
    const r = Riesgo.crear(base);
    expect(r.conCambios({ titulo: 'Pérdida de portátiles', probabilidad: 3 })).toBe(r);
  });

  it('pasar a retener sin responsable falla; quitar el responsable de uno retenido también', () => {
    const r = Riesgo.crear(base);
    expect(() => r.conCambios({ decision: 'retener' })).toThrow(ErrorCertificacion);
    const aceptado = r.conCambios({ decision: 'retener', responsableId: PERSONA });
    expect(() => aceptado.conCambios({ responsableId: null })).toThrow(ErrorCertificacion);
    expect(aceptado.conCambios({ decision: 'transferir', responsableId: null }).responsableId).toBeNull();
  });

  it('un riesgo retirado no se cambia', () => {
    expect(() => Riesgo.crear(base).retirar().conCambios({ titulo: 'Otro' })).toThrow(ErrorCertificacion);
  });
});

describe('Riesgo.retirar', () => {
  it('conserva los datos, cambia el estado y sube la versión', () => {
    const r = Riesgo.crear(base).retirar();
    expect(r).toMatchObject({ codigo: 'R-001', estado: 'retirado', version: 2 });
    expect(r.vigente).toBe(false);
  });

  it('no se retira dos veces', () => {
    expect(() => Riesgo.crear(base).retirar().retirar()).toThrow(ErrorCertificacion);
  });
});

describe('código correlativo', () => {
  it('se arma con relleno de tres cifras y crece sin relleno', () => {
    expect([1, 12, 999, 1000, 123456].map(codigoDeRiesgo)).toEqual(['R-001', 'R-012', 'R-999', 'R-1000', 'R-123456']);
  });
  it('va y viene entre número y código', () => {
    for (const n of [1, 42, 1000, 999999]) expect(numeroDeRiesgo(codigoDeRiesgo(n))).toBe(n);
  });
  it('rechaza números fuera de rango y códigos mal formados', () => {
    for (const n of [0, -1, 1.5, 1_000_000, Number.NaN]) expect(() => codigoDeRiesgo(n)).toThrow(ErrorCertificacion);
    for (const c of ['R-1', 'r-001', 'R-001x', '', 'C-001']) expect(() => numeroDeRiesgo(c)).toThrow(ErrorCertificacion);
  });
});

describe('escalaVigente', () => {
  it('da la escala y el primer puntaje de cada nivel, coherentes con los cortes', () => {
    expect(escalaVigente()).toEqual({ escalaMax: 5, corteMedio: 5, corteAlto: 10, corteCritico: 16 });
    const e = escalaVigente();
    expect(calcularNivel(1, e.corteMedio).nivel).toBe('medio');
    expect(calcularNivel(1, e.corteMedio - 1).nivel).toBe('bajo');
    expect(calcularNivel(2, e.corteAlto / 2).nivel).toBe('alto');
    expect(calcularNivel(4, e.corteCritico / 4).nivel).toBe('critico');
  });
});

describe('escenario, próxima revisión y riesgo incompleto (ADR 038)', () => {
  const escenario = 'Se pierde un portátil con datos de clientes y no se puede demostrar que estaba cifrado';

  it('un riesgo anterior (sin escenario ni responsable) se sigue leyendo y se marca «incompleto»', () => {
    const r = Riesgo.crear(base);
    expect(r).toMatchObject({ escenario: null, proximaRevision: null, incompleto: true });
  });
  it('con escenario y responsable ya no es incompleto', () => {
    expect(Riesgo.crear({ ...base, escenario, responsableId: PERSONA, proximaRevision: '2027-11-25' })).toMatchObject({ escenario, proximaRevision: '2027-11-25', incompleto: false });
  });
  it('Riesgo.nuevo (lo que se crea desde ahora) exige escenario y responsable', () => {
    expect(Riesgo.nuevo({ ...base, escenario, responsableId: PERSONA }).incompleto).toBe(false);
    expect(() => Riesgo.nuevo({ ...base, responsableId: PERSONA })).toThrow(ErrorCertificacion);
    expect(() => Riesgo.nuevo({ ...base, escenario })).toThrow(ErrorCertificacion);
    expect(() => Riesgo.nuevo({ ...base, escenario: '   ', responsableId: PERSONA })).toThrow(ErrorCertificacion);
    try {
      Riesgo.nuevo({ ...base, escenario });
    } catch (e) {
      expect((e as ErrorCertificacion).campo).toBe('responsableId');
    }
  });
  it('el escenario es texto breve y limpio; la próxima revisión, una fecha que existe', () => {
    expect(falla({ escenario: 'x'.repeat(501) })?.campo).toBe('escenario');
    expect(falla({ escenario: 'a‮b' })?.campo).toBe('escenario');
    expect(falla({ proximaRevision: '2026-02-31' })?.campo).toBe('proximaRevision');
    expect(falla({ proximaRevision: '25/11/2026' })?.campo).toBe('proximaRevision');
  });
  it('conCambios cambia escenario y próxima revisión, o los quita, y sube la versión', () => {
    const r = Riesgo.crear({ ...base, escenario, responsableId: PERSONA, proximaRevision: '2027-11-25' });
    const c = r.conCambios({ escenario: 'Otro escenario', proximaRevision: '2028-01-10' });
    expect(c).toMatchObject({ escenario: 'Otro escenario', proximaRevision: '2028-01-10', version: 2 });
    expect(r.conCambios({ proximaRevision: null }).proximaRevision).toBeNull();
    expect(r.conCambios({ escenario: escenario, proximaRevision: '2027-11-25' })).toBe(r); // sin cambios: el mismo riesgo
  });
  it('un riesgo viejo puede completarse con conCambios, pero el escenario no se puede dejar en blanco una vez escrito', () => {
    const viejo = Riesgo.crear(base);
    expect(viejo.conCambios({ escenario, responsableId: PERSONA }).incompleto).toBe(false);
    const completo = Riesgo.crear({ ...base, escenario, responsableId: PERSONA });
    expect(() => completo.conCambios({ escenario: null })).toThrow(ErrorCertificacion);
  });
  it('retirar conserva escenario y próxima revisión', () => {
    expect(Riesgo.crear({ ...base, escenario, responsableId: PERSONA, proximaRevision: '2027-11-25' }).retirar()).toMatchObject({ escenario, proximaRevision: '2027-11-25' });
  });
});

describe('Riesgo.conEvaluacion (cada evaluación del historial deja rastro en el riesgo)', () => {
  const r = Riesgo.crear({ ...base, escenario: 'Se pierde un portátil', responsableId: PERSONA, proximaRevision: '2027-11-25' });

  it('toma el análisis y la próxima revisión de la evaluación y sube la versión', () => {
    expect(r.conEvaluacion({ probabilidad: 1, impacto: 2, proximaRevision: '2028-01-01' })).toMatchObject({ probabilidad: 1, impacto: 2, puntaje: 2, proximaRevision: '2028-01-01', version: 2, escenario: 'Se pierde un portátil' });
  });
  it('sube la versión AUNQUE nada cambie (una revisión el mismo día): así dos escrituras a la vez no pasan las dos', () => {
    expect(r.conEvaluacion({ probabilidad: r.probabilidad, impacto: r.impacto, proximaRevision: '2027-11-25' })).toMatchObject({ version: 2, probabilidad: r.probabilidad });
  });
  it('un riesgo retirado no se evalúa, y los valores se validan', () => {
    expect(() => r.retirar().conEvaluacion({ probabilidad: 1, impacto: 1, proximaRevision: '2027-11-25' })).toThrow(ErrorCertificacion);
    expect(() => r.conEvaluacion({ probabilidad: 6, impacto: 1, proximaRevision: '2027-11-25' })).toThrow(ErrorCertificacion);
    expect(() => r.conEvaluacion({ probabilidad: 1, impacto: 1, proximaRevision: '2026-02-31' })).toThrow(ErrorCertificacion);
  });
});
