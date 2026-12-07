import { describe, expect, it } from 'vitest';
import { validarAccion, validarAcciones, validarAccionConAvisos, validarPlan } from './validadores';

const R1 = 'eeeeeeee-1111-4111-8111-111111111111';
const A1 = 'aaaaaaaa-1111-4111-8111-111111111111';
const U = '11111111-1111-4111-8111-1111111111a1';
const HUELLA = 'a'.repeat(64);
const accion = (o: Record<string, unknown> = {}) => ({
  id: A1, riesgoId: R1, codigo: 'R-001.T1', numero: 1, descripcion: 'Cifrar discos', tipo: 'control_nuevo', responsableId: U, fechaObjetivo: '2026-06-30',
  controlId: null, estado: 'pendiente', fechaReal: null, nota: null, verificacion: null, vencida: false, version: 1, ...o,
});
const plan = (o: Record<string, unknown> = {}) => ({
  riesgoId: R1, riesgoCodigo: 'R-001', estado: 'borrador', cambios: [], huella: HUELLA, avisos: [], acciones: [accion()], aprobacion: null, aprobaciones: [], ...o,
});

describe('validarAccion', () => {
  it('acepta una acción bien formada', () => {
    expect(validarAccion(accion())).not.toBeNull();
  });
  it('rechaza un estado o tipo fuera de la lista y campos de más', () => {
    expect(validarAccion(accion({ estado: 'vencida' }))).toBeNull();
    expect(validarAccion(accion({ tipo: 'otro' }))).toBeNull();
    expect(validarAccion({ ...accion(), extra: 1 })).toBeNull();
  });
  it('rechaza una fecha imposible y un código fuera de forma', () => {
    expect(validarAccion(accion({ fechaObjetivo: '2026-02-31' }))).toBeNull();
    expect(validarAccion(accion({ codigo: 'R-1.T1' }))).toBeNull();
  });
  it('acepta una verificación completa y rechaza una incompleta', () => {
    expect(validarAccion(accion({ estado: 'hecha', verificacion: { fecha: '2026-07-01', nota: 'Comprobado' } }))).not.toBeNull();
    expect(validarAccion(accion({ verificacion: { fecha: '2026-07-01' } }))).toBeNull();
  });
});

describe('validarAcciones y validarAccionConAvisos', () => {
  it('valida la lista y rechaza una que no es lista', () => {
    expect(validarAcciones([accion()])).toHaveLength(1);
    expect(validarAcciones({})).toBeNull();
  });
  it('solo admite el aviso de control no implementado', () => {
    expect(validarAccionConAvisos({ accion: accion(), avisos: ['control_no_implementado'] })).not.toBeNull();
    expect(validarAccionConAvisos({ accion: accion(), avisos: ['otro'] })).toBeNull();
  });
});

describe('validarPlan', () => {
  it('acepta un plan en borrador y otro aprobado con su constancia', () => {
    expect(validarPlan(plan())).not.toBeNull();
    const aprobacion = { id: 'bbbbbbbb-1111-4111-8111-111111111111', numero: 1, responsableId: U, registradaPor: U, decision: 'mitigar', constancia: { tipo: 'acta', referencia: 'Acta 12', fecha: '2026-06-01' }, mismaPersona: true, creadaEn: '2026-06-01T10:00:00Z' };
    expect(validarPlan(plan({ estado: 'aprobado', aprobacion, aprobaciones: [aprobacion] }))).not.toBeNull();
  });
  it('rechaza una huella que no es SHA-256 y un estado desconocido', () => {
    expect(validarPlan(plan({ huella: 'xyz' }))).toBeNull();
    expect(validarPlan(plan({ estado: 'vigente' }))).toBeNull();
  });
  it('rechaza una constancia con un tipo fuera de la lista', () => {
    const aprobacion = { id: 'bbbbbbbb-1111-4111-8111-111111111111', numero: 1, responsableId: U, registradaPor: U, decision: 'mitigar', constancia: { tipo: 'firma', referencia: 'X', fecha: '2026-06-01' }, mismaPersona: false, creadaEn: '2026-06-01T10:00:00Z' };
    expect(validarPlan(plan({ aprobaciones: [aprobacion] }))).toBeNull();
  });
});
