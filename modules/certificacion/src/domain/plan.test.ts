import { crearEmpresaId } from '@sig/tenancy';
import { describe, expect, it } from 'vitest';
import { AccionTratamiento } from './accion-tratamiento.js';
import { ErrorCertificacion } from './errores.js';
import { AprobacionPlan, avisosDelPlan, estadoDelPlan, huellaDelPlan } from './plan.js';
import { Riesgo } from './riesgo.js';

const EMPRESA = crearEmpresaId('aaaaaaaa-0000-4000-8000-0000000000e1');
const RIESGO = 'dddddddd-1111-4111-8111-111111111111';
const RESPONSABLE = '22222222-2222-4222-8222-222222222222';
const REGISTRA = '33333333-3333-4333-8333-333333333333';
const CONTROL = '44444444-4444-4444-8444-444444444444';
const HOY = '2026-12-04';
/** Huella de mentira, determinista y de 64 hexadecimales: el dominio recibe la real (SHA-256) desde la infraestructura. */
const hash = (t: string) => {
  let h = 0xcbf29ce484222325n;
  for (const c of t) h = BigInt.asUintN(64, (h ^ BigInt(c.codePointAt(0)!)) * 0x100000001b3n);
  return h.toString(16).padStart(16, '0').repeat(4);
};

const riesgo = (c: Record<string, unknown> = {}) =>
  Riesgo.crear({ id: RIESGO, empresaId: EMPRESA, codigo: 'R-001', titulo: 'Acceso indebido', probabilidad: 3, impacto: 4, decision: 'mitigar', responsableId: RESPONSABLE, ...c } as never);
const accion = (numero: number, c: Record<string, unknown> = {}) =>
  AccionTratamiento.nueva({
    id: `cccccccc-1111-4111-8111-11111111111${numero}`,
    empresaId: EMPRESA,
    riesgoId: RIESGO,
    numero,
    descripcion: `Acción ${numero}`,
    tipo: 'control_nuevo',
    responsableId: RESPONSABLE,
    fechaObjetivo: '2027-01-31',
    ...c,
  } as never);
const datos = {
  id: 'eeeeeeee-1111-4111-8111-111111111111',
  constancia: { tipo: 'acta', referencia: 'Acta 3, carpeta SIG', fecha: '2026-12-01' },
  creadoPor: REGISTRA,
  creadoEn: new Date('2026-12-04T15:00:00Z'),
  hoy: HOY,
  hash,
} as const;
const aprobar = (r = riesgo(), acciones = [accion(1), accion(2)], c: Record<string, unknown> = {}, previas: AprobacionPlan[] = []) =>
  AprobacionPlan.aprobar({ ...datos, riesgo: r, acciones, previas, ...c } as never);
const campo = (f: () => unknown): string | undefined => {
  try {
    f();
  } catch (e) {
    if (e instanceof ErrorCertificacion) return e.campo;
    throw e;
  }
  return undefined;
};

describe('huella del plan', () => {
  const h = (a: AccionTratamiento[]) => huellaDelPlan(a, hash);

  it('no depende del orden ni cambia con el avance (estado, nota, fecha real, verificación)', () => {
    const a = [accion(1), accion(2)];
    const avanzadas = [a[1]!, a[0]!.cambiarEstado({ estado: 'hecha', nota: 'listo' }, HOY).verificarEficacia({ fecha: HOY, nota: 'ok' }, HOY)];
    expect(h(avanzadas)).toBe(h(a));
    expect(h(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('cambia con cada dato de contenido y con altas', () => {
    const a = accion(1);
    const original = h([a]);
    for (const c of [{ descripcion: 'otra' }, { tipo: 'otra' }, { responsableId: REGISTRA }, { fechaObjetivo: '2027-02-01' }, { controlId: CONTROL }] as const)
      expect(h([a.conCambios(c as never)])).not.toBe(original);
    expect(h([a, accion(2)])).not.toBe(original);
  });

  it('cancelar cambia la huella y reactivar restaura la aprobada', () => {
    const [a, b] = [accion(1), accion(2)];
    const cancelada = b.cambiarEstado({ estado: 'cancelada' }, HOY);
    expect(h([a, cancelada])).toBe(h([a]));
    expect(h([a, cancelada])).not.toBe(h([a, b]));
    expect(h([a, cancelada.cambiarEstado({ estado: 'en_curso' }, HOY)])).toBe(h([a, b]));
  });
});

describe('aprobar el plan', () => {
  it('guarda responsable, quien registra, constancia, decisión y huella; «misma persona» se deriva', () => {
    const p = aprobar();
    expect([p.numero, p.responsableId, p.creadoPor, p.decision, p.constancia.tipo, p.mismaPersona]).toEqual([1, RESPONSABLE, REGISTRA, 'mitigar', 'acta', false]);
    expect(aprobar(riesgo(), [accion(1)], { creadoPor: RESPONSABLE }).mismaPersona).toBe(true);
    expect(aprobar(riesgo(), [accion(1)], {}, [p]).numero).toBe(2);
  });

  it('no se aprueba sin responsable, reteniendo, retirado, sin acciones vigentes ni con acciones de otro riesgo', () => {
    expect(campo(() => aprobar(riesgo({ responsableId: null })))).toBe('responsableId');
    expect(campo(() => aprobar(riesgo({ decision: 'retener' })))).toBe('decision');
    expect(campo(() => aprobar(riesgo({ estado: 'retirado' })))).toBe('riesgo');
    expect(campo(() => aprobar(riesgo(), []))).toBe('acciones');
    expect(campo(() => aprobar(riesgo(), [accion(1).cambiarEstado({ estado: 'cancelada' }, HOY)]))).toBe('acciones');
    expect(campo(() => aprobar(riesgo(), [accion(1, { riesgoId: CONTROL })]))).toBe('acciones');
  });

  it('valida la constancia', () => {
    const con = (c: Record<string, unknown>) => () => aprobar(riesgo(), [accion(1)], { constancia: { ...datos.constancia, ...c } });
    expect(campo(con({ tipo: 'rumor' }))).toBe('constanciaTipo');
    expect(campo(con({ referencia: ' ' }))).toBe('constanciaReferencia');
    expect(campo(con({ referencia: 'x'.repeat(201) }))).toBe('constanciaReferencia');
    expect(campo(con({ fecha: '2026-12-05' }))).toBe('constanciaFecha');
    expect(campo(con({ fecha: 'ayer' }))).toBe('constanciaFecha');
  });

  it('al reconstruir rechaza una huella o una decisión que la base no admite', () => {
    const p = aprobar();
    const r = (c: Record<string, unknown>) => () => AprobacionPlan.reconstruir({ ...p, ...c } as never);
    expect(campo(r({ huella: 'corta' }))).toBe('huella');
    expect(campo(r({ decision: 'retener' }))).toBe('decision');
    expect(campo(r({ numero: 0 }))).toBe('numero');
  });
});

describe('estado del plan', () => {
  const acciones = [accion(1), accion(2)];
  const aprobacion = aprobar(riesgo(), acciones);
  const estado = (r = riesgo(), a = acciones, p = [aprobacion]) => estadoDelPlan(r, a, p, hash);

  it('sin aprobación es borrador; recién aprobado, aprobado; al retener no corresponde', () => {
    expect(estado(riesgo(), acciones, [])).toEqual({ estado: 'borrador', aprobacion: null, cambios: [] });
    expect(estado()).toEqual({ estado: 'aprobado', aprobacion, cambios: [] });
    expect(estado(riesgo({ decision: 'retener' })).estado).toBe('no_corresponde');
  });

  it('vuelve a borrador por contenido, decisión o responsable del riesgo, y dice por cuál', () => {
    expect(estado(riesgo(), [acciones[0]!])).toMatchObject({ estado: 'borrador', cambios: ['acciones'] });
    expect(estado(riesgo({ decision: 'transferir' }))).toMatchObject({ estado: 'borrador', cambios: ['decision'] });
    expect(estado(riesgo({ responsableId: REGISTRA }))).toMatchObject({ estado: 'borrador', cambios: ['responsable'] });
  });

  it('no se devuelve a borrador por el avance, el título ni el análisis del riesgo', () => {
    const avanzadas = [acciones[0]!.cambiarEstado({ estado: 'hecha' }, HOY), acciones[1]!];
    expect(estado(riesgo({ titulo: 'Otro título', probabilidad: 1 }), avanzadas).estado).toBe('aprobado');
  });

  it('manda la última aprobación', () => {
    const solo = [acciones[0]!];
    const segunda = aprobar(riesgo(), solo, {}, [aprobacion]);
    expect(estado(riesgo(), solo, [segunda, aprobacion]).estado).toBe('aprobado');
    expect(estado(riesgo(), acciones, [aprobacion, segunda]).estado).toBe('borrador');
  });
});

describe('avisos del plan', () => {
  it('«sin acciones» para mitigar, transferir y evitar; no para retener', () => {
    for (const decision of ['transferir', 'evitar'] as const) expect(avisosDelPlan(riesgo({ decision }), [], false)).toEqual(['sin_acciones']);
    expect(avisosDelPlan(riesgo(), [accion(1).cambiarEstado({ estado: 'cancelada' }, HOY)], true)).toEqual(['sin_acciones']);
    expect(avisosDelPlan(riesgo({ decision: 'retener' }), [], false)).toEqual([]);
  });

  it('«mitigar sin control» cuando no hay control en una acción vigente ni vínculo', () => {
    expect(avisosDelPlan(riesgo(), [accion(1)], false)).toEqual(['mitigar_sin_control']);
    expect(avisosDelPlan(riesgo(), [accion(1)], true)).toEqual([]);
    expect(avisosDelPlan(riesgo(), [accion(1, { controlId: CONTROL })], false)).toEqual([]);
    expect(avisosDelPlan(riesgo(), [], false)).toEqual(['sin_acciones', 'mitigar_sin_control']);
    expect(avisosDelPlan(riesgo({ decision: 'transferir' }), [accion(1)], false)).toEqual([]);
  });

  it('un riesgo retirado no tiene avisos', () => {
    expect(avisosDelPlan(riesgo({ estado: 'retirado' }), [], false)).toEqual([]);
  });
});
