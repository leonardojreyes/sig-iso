import { describe, expect, it } from 'vitest';
import { crearEmpresaId } from '@sig/tenancy';
import { AccionTratamiento, type DatosAccion } from '../domain/accion-tratamiento.js';
import { EvaluacionRiesgo, type DatosEvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import { advertenciasDeDeclaracion, armarAmpliada, type EntradaAmpliada } from './copia-ampliada.js';

const EMPRESA = crearEmpresaId('11111111-1111-4111-8111-111111111111');
const RESPONSABLE = '22222222-2222-4222-8222-222222222222';
const HOY = '2026-12-10';
const u = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const huella = (t: string): string => `h:${t.length}`;

const evaluacion = (
  riesgoId: string,
  numero: number,
  tipo: DatosEvaluacionRiesgo['tipo'],
  probabilidad: number,
  impacto: number,
  criterios: number | null = 1,
): EvaluacionRiesgo =>
  EvaluacionRiesgo.reconstruir({
    id: u(1000 + numero * 10 + Number(riesgoId.slice(-1))),
    empresaId: EMPRESA,
    riesgoId,
    numero,
    tipo,
    probabilidad,
    impacto,
    criteriosVersion: criterios,
    creadoPor: RESPONSABLE,
    creadoEn: new Date('2026-12-01T10:00:00Z'),
  });

const accion = (riesgoId: string, numero: number, estado: DatosAccion['estado'], fechaObjetivo: string): AccionTratamiento =>
  AccionTratamiento.reconstruir({
    id: u(2000 + numero * 10 + Number(riesgoId.slice(-1))),
    empresaId: EMPRESA,
    riesgoId,
    numero,
    descripcion: 'Acción de prueba',
    tipo: 'otra',
    responsableId: RESPONSABLE,
    fechaObjetivo,
    estado,
    fechaReal: estado === 'hecha' ? '2026-11-20' : null,
    nota: estado === 'cancelada' ? 'Motivo de prueba' : null,
    verificacion: null,
    version: 1,
    controlId: null,
  });

const base = (sobrescribir: Partial<EntradaAmpliada> = {}): EntradaAmpliada => ({
  hoy: HOY,
  riesgos: [{ id: u(1), vigente: true, decision: 'mitigar', responsableId: RESPONSABLE }],
  evaluaciones: [evaluacion(u(1), 1, 'inicial', 4, 4), evaluacion(u(1), 2, 'residual', 2, 2)],
  acciones: [
    accion(u(1), 1, 'pendiente', '2026-12-01'),
    accion(u(1), 2, 'hecha', '2026-11-01'),
    accion(u(1), 3, 'cancelada', '2027-01-01'),
  ],
  aceptaciones: [],
  nivelAceptacion: 'medio',
  ligas: [
    { riesgoId: u(1), activoId: u(102) },
    { riesgoId: u(1), activoId: u(101) },
    { riesgoId: u(1), activoId: u(103) },
  ],
  clasificacionDeActivo: new Map([
    [u(101), 'confidencial'],
    [u(102), 'publica'],
  ]),
  planesDeRiesgo: new Map([[u(1), []]]),
  huella,
  ...sobrescribir,
});

describe('armarAmpliada', () => {
  it('congela la evaluación inicial y el residual con su nivel, y la versión de criterios', () => {
    const r = armarAmpliada(base()).get(u(1));
    expect(r?.evaluacionInicial).toEqual({ probabilidad: 4, impacto: 4, nivel: 'critico' });
    expect(r?.residual).toEqual({ probabilidad: 2, impacto: 2, nivel: 'bajo' });
    expect(r?.criteriosVersion).toBe(1);
  });

  it('cuenta las acciones por estado (pendientes, en curso, hechas, canceladas)', () => {
    const r = armarAmpliada(base()).get(u(1));
    expect(r?.acciones).toEqual({ pendientes: 1, enCurso: 0, hechas: 1, canceladas: 1 });
  });

  it('congela solo los activos ligados y ordenados por identificador, con su clasificación; omite los que no tienen clasificación', () => {
    const r = armarAmpliada(base()).get(u(1));
    expect(r?.activos).toEqual([
      { activoId: u(101), clasificacion: 'confidencial' },
      { activoId: u(102), clasificacion: 'publica' },
    ]);
  });

  it('un riesgo sin análisis no tiene copia ampliada (nulo), y los retirados no entran', () => {
    const e = base({
      riesgos: [
        { id: u(1), vigente: true, decision: 'mitigar', responsableId: RESPONSABLE },
        { id: u(2), vigente: true, decision: 'mitigar', responsableId: RESPONSABLE },
        { id: u(3), vigente: false, decision: 'mitigar', responsableId: RESPONSABLE },
      ],
      evaluaciones: [evaluacion(u(1), 1, 'inicial', 4, 4), evaluacion(u(3), 1, 'inicial', 3, 3)],
    });
    const m = armarAmpliada(e);
    expect(m.get(u(2))).toBeNull();
    expect(m.has(u(3))).toBe(false);
  });
});

describe('advertenciasDeDeclaracion', () => {
  it('cuenta lo que hay que revisar sin bloquear: sin aceptación vigente, planes sin aprobar y acciones vencidas', () => {
    const a = advertenciasDeDeclaracion(base());
    // R1 no tiene aceptación; su plan no está aprobado (sin aprobaciones) y tiene una acción pendiente vencida.
    expect(a.sinAceptacionVigente).toBe(1);
    expect(a.planesSinAprobar).toBe(1);
    expect(a.accionesVencidas).toBe(1);
  });

  it('no cuenta riesgos retirados ni acciones ya hechas o canceladas como vencidas', () => {
    const a = advertenciasDeDeclaracion(
      base({
        riesgos: [{ id: u(1), vigente: false, decision: 'mitigar', responsableId: RESPONSABLE }],
      }),
    );
    expect(a.accionesVencidas).toBe(0);
    expect(a.sinAceptacionVigente).toBe(0);
    expect(a.planesSinAprobar).toBe(0);
  });
});
