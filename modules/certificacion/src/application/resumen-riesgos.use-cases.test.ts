import { describe, expect, it } from 'vitest';
import { crearEmpresaId } from '@sig/tenancy';
import { AccionTratamiento, type DatosAccion } from '../domain/accion-tratamiento.js';
import { EvaluacionRiesgo, type DatosEvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import { Riesgo } from '../domain/riesgo.js';
import { calcularResumen, type EntradaResumen } from './resumen-riesgos.use-cases.js';

const EMPRESA = crearEmpresaId('11111111-1111-4111-8111-111111111111');
const RESPONSABLE = '22222222-2222-4222-8222-222222222222';
const HOY = '2026-12-10';
const u = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const huella = (t: string): string => `h:${t.length}`;

const riesgo = (n: number, decision: 'mitigar' | 'retener' | 'transferir' | 'evitar', estado: 'vigente' | 'retirado' = 'vigente'): Riesgo =>
  Riesgo.crear({
    id: u(n),
    empresaId: EMPRESA,
    codigo: `R-${String(n).padStart(3, '0')}`,
    titulo: `Riesgo ${n}`,
    probabilidad: 3,
    impacto: 3,
    decision,
    responsableId: RESPONSABLE,
    estado,
  });

const evaluacion = (
  riesgoN: number,
  tipo: DatosEvaluacionRiesgo['tipo'],
  p: number,
  i: number,
  creadoEn = '2026-12-01T10:00:00Z',
): EvaluacionRiesgo =>
  EvaluacionRiesgo.reconstruir({
    id: u(5000 + riesgoN * 10 + (tipo === 'residual' ? 1 : 0)),
    empresaId: EMPRESA,
    riesgoId: u(riesgoN),
    numero: tipo === 'residual' ? 2 : 1,
    tipo,
    probabilidad: p,
    impacto: i,
    criteriosVersion: 1,
    creadoPor: RESPONSABLE,
    creadoEn: new Date(creadoEn),
  });

const accion = (
  riesgoN: number,
  numero: number,
  estado: DatosAccion['estado'],
  fechaObjetivo: string,
  extra: Partial<DatosAccion> = {},
): AccionTratamiento =>
  AccionTratamiento.reconstruir({
    id: u(7000 + riesgoN * 10 + numero),
    empresaId: EMPRESA,
    riesgoId: u(riesgoN),
    numero,
    descripcion: 'Acción de prueba',
    tipo: 'otra',
    responsableId: RESPONSABLE,
    fechaObjetivo,
    estado,
    fechaReal: estado === 'hecha' ? '2026-12-05' : null,
    nota: estado === 'cancelada' ? 'Motivo de prueba' : null,
    verificacion: null,
    version: 1,
    controlId: null,
    ...extra,
  });

const entrada = (x: Partial<EntradaResumen> = {}): EntradaResumen => ({
  hoy: HOY,
  corte: null,
  riesgos: [riesgo(1, 'mitigar')],
  evaluaciones: [],
  acciones: [],
  aceptaciones: [],
  planes: new Map(),
  nivelAceptacion: null,
  tratamientoPorRiesgo: new Map(),
  ultimas: new Map(),
  huella,
  ...x,
});

describe('calcularResumen', () => {
  it('reparte los riesgos vigentes por nivel inicial y residual (bajo, medio, alto, crítico)', () => {
    const r = calcularResumen(
      entrada({
        riesgos: [riesgo(1, 'mitigar'), riesgo(2, 'mitigar')],
        evaluaciones: [evaluacion(1, 'inicial', 4, 4), evaluacion(1, 'residual', 1, 2), evaluacion(2, 'inicial', 1, 1)],
      }),
    );
    expect(r.nivelInicial).toEqual({ bajo: 1, medio: 0, alto: 0, critico: 1 });
    expect(r.nivelResidual).toEqual({ bajo: 1, medio: 0, alto: 0, critico: 0 });
  });

  it('cuenta los residuales por encima del nivel de aceptación de la empresa', () => {
    const r = calcularResumen(
      entrada({
        riesgos: [riesgo(1, 'mitigar')],
        evaluaciones: [evaluacion(1, 'inicial', 4, 4), evaluacion(1, 'residual', 4, 4)],
        nivelAceptacion: 'medio',
      }),
    );
    expect(r.sobreNivelAceptacion).toBe(1);
  });

  it('un «mitigar» sin controles, sin tratamiento previsto y sin acciones activas es sin tratamiento', () => {
    const r = calcularResumen(entrada({ riesgos: [riesgo(1, 'mitigar')] }));
    expect(r.sinTratamiento).toBe(1);
  });

  it('una acción activa quita el «sin tratamiento»; una cancelada no lo quita', () => {
    const conActiva = calcularResumen(entrada({ riesgos: [riesgo(1, 'mitigar')], acciones: [accion(1, 1, 'pendiente', '2027-06-01')] }));
    expect(conActiva.sinTratamiento).toBe(0);
    const soloCancelada = calcularResumen(
      entrada({ riesgos: [riesgo(1, 'mitigar')], acciones: [accion(1, 1, 'cancelada', '2027-06-01')] }),
    );
    expect(soloCancelada.sinTratamiento).toBe(1);
  });

  it('un riesgo retenido o transferido no cuenta como sin tratamiento', () => {
    const r = calcularResumen(entrada({ riesgos: [riesgo(1, 'retener'), riesgo(2, 'transferir')] }));
    expect(r.sinTratamiento).toBe(0);
  });

  it('cuenta las acciones por estado, las vencidas (pendientes o en curso con fecha pasada) y las hechas sin verificación', () => {
    const r = calcularResumen(
      entrada({
        riesgos: [riesgo(1, 'mitigar')],
        acciones: [
          accion(1, 1, 'pendiente', '2026-11-01'),
          accion(1, 2, 'en_curso', '2027-01-01'),
          accion(1, 3, 'hecha', '2026-11-01'),
          accion(1, 4, 'cancelada', '2026-11-01'),
        ],
      }),
    );
    expect(r.acciones).toEqual({ pendientes: 1, enCurso: 1, hechas: 1, canceladas: 1, vencidas: 1, sinVerificacion: 1 });
  });

  it('un riesgo retirado no cuenta en ningún conteo', () => {
    const r = calcularResumen(
      entrada({
        riesgos: [riesgo(1, 'mitigar', 'retirado')],
        acciones: [accion(1, 1, 'pendiente', '2026-11-01')],
      }),
    );
    expect(r.vigentes).toBe(0);
    expect(r.sinTratamiento).toBe(0);
    expect(r.acciones.pendientes).toBe(0);
    expect(r.acciones.vencidas).toBe(0);
  });

  it('cuenta las revisiones vencidas según la fecha guardada del riesgo', () => {
    const vencido = Riesgo.crear({
      id: u(3),
      empresaId: EMPRESA,
      codigo: 'R-003',
      titulo: 'Vencido',
      probabilidad: 2,
      impacto: 2,
      decision: 'mitigar',
      responsableId: RESPONSABLE,
      proximaRevision: '2026-11-01',
    });
    const r = calcularResumen(entrada({ riesgos: [vencido] }));
    expect(r.revisionesVencidas).toBe(1);
  });

  it('sin corte no hay «desde el corte»; con corte cuenta evaluaciones nuevas y acciones cerradas desde esa fecha', () => {
    expect(calcularResumen(entrada()).desdeCorte).toBeNull();
    const r = calcularResumen(
      entrada({
        corte: '2026-12-01',
        riesgos: [riesgo(1, 'mitigar')],
        evaluaciones: [evaluacion(1, 'inicial', 2, 2, '2026-11-20T10:00:00Z'), evaluacion(1, 'residual', 1, 1, '2026-12-03T10:00:00Z')],
        acciones: [accion(1, 1, 'hecha', '2026-11-01'), accion(1, 2, 'pendiente', '2026-11-01')],
      }),
    );
    expect(r.desdeCorte).toEqual({ evaluacionesNuevas: 1, accionesCerradas: 1 });
  });
});
