import type { EmpresaId } from '@sig/tenancy';
import { ErrorCertificacion } from './errores.js';
import { fechaValida, sumarDias, sumarMeses } from './fechas.js';
import { calcularNivel, textoLibre, type NivelRiesgo } from './riesgo.js';

// Historial de evaluaciones de un riesgo (ADR 038, migración 0028). Es APPEND-ONLY: una evaluación nunca se cambia; cada revaluación o
// revisión es una fila nueva. La vigente del análisis es la última que no es residual. No confundir con `Evaluacion`, la del diagnóstico.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NOTA_EVALUACION_MAX = 500;

export const TIPOS_EVALUACION = Object.freeze(['inicial', 'revaluacion', 'revision', 'residual'] as const);
export type TipoEvaluacionRiesgo = (typeof TIPOS_EVALUACION)[number];

/** Por qué se revalúa el análisis. Lo que queda tras tratar no es un motivo: se registra como residual (plan, ajuste 3). */
export const MOTIVOS_REVALUACION = Object.freeze([
  'periodica',
  'cambio_significativo',
  'incidente',
  'cambio_criterios_contexto',
] as const);
export type MotivoRevaluacion = (typeof MOTIVOS_REVALUACION)[number];

export interface DatosEvaluacionRiesgo {
  readonly id: string;
  readonly empresaId: EmpresaId;
  readonly riesgoId: string;
  readonly numero: number;
  readonly tipo: TipoEvaluacionRiesgo;
  readonly probabilidad: number;
  readonly impacto: number;
  readonly motivo?: MotivoRevaluacion | null;
  readonly nota?: string | null;
  /** Versión de criterios con que se evaluó; nulo = escala «por omisión» de la herramienta. */
  readonly criteriosVersion?: number | null;
  /** Inicial creada por la migración para un riesgo anterior (su inicial original no se conserva). */
  readonly migrada?: boolean;
  readonly creadoPor: string;
  readonly creadoEn: Date;
}

/** Lo que aporta quien evalúa; el riesgo, el número y el tipo salen del historial. */
export interface NuevaEvaluacion {
  readonly id: string;
  readonly empresaId: EmpresaId;
  readonly creadoPor: string;
  readonly creadoEn: Date;
  readonly nota?: string | null;
}

const uuid = (v: unknown, campo: string): string => {
  if (typeof v !== 'string' || !UUID.test(v)) throw new ErrorCertificacion(campo);
  return v.toLowerCase();
};

const criterios = (v: unknown): number | null => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new ErrorCertificacion('criteriosVersion');
  return v;
};

export class EvaluacionRiesgo {
  readonly puntaje: number;
  readonly nivel: NivelRiesgo;

  private constructor(
    readonly id: string,
    readonly empresaId: EmpresaId,
    readonly riesgoId: string,
    readonly numero: number,
    readonly tipo: TipoEvaluacionRiesgo,
    readonly probabilidad: number,
    readonly impacto: number,
    readonly motivo: MotivoRevaluacion | null,
    readonly nota: string | null,
    readonly criteriosVersion: number | null,
    readonly migrada: boolean,
    readonly creadoPor: string,
    readonly creadoEn: Date,
  ) {
    ({ puntaje: this.puntaje, nivel: this.nivel } = calcularNivel(probabilidad, impacto));
    Object.freeze(this);
  }

  /** Valida con las mismas reglas que la base: sirve para crear y para reconstruir lo que viene de ella. */
  static reconstruir(d: DatosEvaluacionRiesgo): EvaluacionRiesgo {
    if (!(TIPOS_EVALUACION as readonly unknown[]).includes(d.tipo)) throw new ErrorCertificacion('tipo');
    if (!Number.isInteger(d.numero) || d.numero < 1) throw new ErrorCertificacion('numero');
    const motivo = d.motivo ?? null;
    if (motivo !== null && !(MOTIVOS_REVALUACION as readonly unknown[]).includes(motivo)) throw new ErrorCertificacion('motivo');
    if (d.tipo === 'revaluacion' && motivo === null) throw new ErrorCertificacion('motivo');
    if (d.tipo === 'inicial' && motivo !== null) throw new ErrorCertificacion('motivo', ['la_inicial_no_lleva_motivo']);
    const migrada = d.migrada ?? false;
    if (migrada && d.tipo !== 'inicial') throw new ErrorCertificacion('migrada');
    if (!(d.creadoEn instanceof Date) || Number.isNaN(d.creadoEn.getTime())) throw new ErrorCertificacion('creadoEn');
    return new EvaluacionRiesgo(
      uuid(d.id, 'id'),
      d.empresaId,
      uuid(d.riesgoId, 'riesgoId'),
      d.numero,
      d.tipo,
      // `calcularNivel` valida la escala; se llama aquí primero para que el error nombre el campo y no ocurra a medias.
      (calcularNivel(d.probabilidad, d.impacto), d.probabilidad),
      d.impacto,
      motivo,
      textoLibre(d.nota, 'nota', NOTA_EVALUACION_MAX, false),
      criterios(d.criteriosVersion),
      migrada,
      uuid(d.creadoPor, 'creadoPor'),
      d.creadoEn,
    );
  }

  /** Análisis inicial de un riesgo recién creado: número 1, sin motivo. */
  static inicial(
    d: NuevaEvaluacion & {
      readonly riesgoId: string;
      readonly probabilidad: number;
      readonly impacto: number;
      readonly criteriosVersion?: number | null;
    },
  ): EvaluacionRiesgo {
    return EvaluacionRiesgo.reconstruir({ ...d, numero: 1, tipo: 'inicial', motivo: null });
  }

  /** Nuevo análisis con otros valores y un motivo de la lista cerrada. La vigente pasa a ser esta. */
  static revaluar(
    historial: readonly EvaluacionRiesgo[],
    d: NuevaEvaluacion & {
      readonly probabilidad: number;
      readonly impacto: number;
      readonly motivo: MotivoRevaluacion;
      readonly criteriosVersion?: number | null;
    },
  ): EvaluacionRiesgo {
    const { riesgoId, numero } = siguiente(historial, d.empresaId);
    return EvaluacionRiesgo.reconstruir({ ...d, riesgoId, numero, tipo: 'revaluacion' });
  }

  /**
   * Residual escrito por una persona tras tratar (H5.1). Necesita un análisis vigente: el tope contra él lo comprueba el caso de uso con
   * `comprobarTopeResidual`. No es un análisis, así que no cambia cuál es la evaluación vigente.
   */
  static residual(
    historial: readonly EvaluacionRiesgo[],
    d: NuevaEvaluacion & { readonly probabilidad: number; readonly impacto: number; readonly criteriosVersion?: number | null },
  ): EvaluacionRiesgo {
    const { riesgoId, numero } = siguiente(historial, d.empresaId);
    return EvaluacionRiesgo.reconstruir({ ...d, riesgoId, numero, tipo: 'residual', motivo: null, criteriosVersion: d.criteriosVersion ?? null });
  }

  /**
   * Revisión sin cambio: queda en el historial quién revisó y cuándo, con la misma probabilidad e impacto de la vigente. La versión de
   * criterios se conserva salvo que se indique otra (o `null` para «por omisión»).
   */
  static revisar(
    historial: readonly EvaluacionRiesgo[],
    d: NuevaEvaluacion & { readonly criteriosVersion?: number | null },
  ): EvaluacionRiesgo {
    const { riesgoId, numero } = siguiente(historial, d.empresaId);
    const vigente = analisisVigente(historial);
    if (vigente === null) throw new ErrorCertificacion('historial');
    return EvaluacionRiesgo.reconstruir({
      ...d,
      riesgoId,
      numero,
      tipo: 'revision',
      probabilidad: vigente.probabilidad,
      impacto: vigente.impacto,
      criteriosVersion: d.criteriosVersion === undefined ? vigente.criteriosVersion : d.criteriosVersion,
    });
  }
}

/** Riesgo y número que le corresponde a la próxima fila; el historial debe ser de un solo riesgo y de la empresa. */
const siguiente = (historial: readonly EvaluacionRiesgo[], empresaId: EmpresaId): { riesgoId: string; numero: number } => {
  const primera = historial[0];
  if (primera === undefined) throw new ErrorCertificacion('historial', ['sin_evaluaciones']);
  if (historial.some((e) => e.riesgoId !== primera.riesgoId || e.empresaId !== empresaId))
    throw new ErrorCertificacion('historial', ['mezcla_riesgos_o_empresas']);
  return { riesgoId: primera.riesgoId, numero: Math.max(...historial.map((e) => e.numero)) + 1 };
};

/** El análisis vigente es la última evaluación que no es residual; `null` si aún no hay ninguna. */
export const analisisVigente = (historial: readonly EvaluacionRiesgo[]): EvaluacionRiesgo | null =>
  historial
    .filter((e) => e.tipo !== 'residual')
    .reduce<EvaluacionRiesgo | null>((a, e) => (a === null || e.numero > a.numero ? e : a), null);

/** Por omisión, la próxima revisión es un año después de la última (fecha `AAAA-MM-DD`, la de Ecuador). */
export const proximaRevisionPorOmision = (ultimaRevision: string): string => {
  if (!fechaValida(ultimaRevision)) throw new ErrorCertificacion('fecha');
  return sumarMeses(ultimaRevision, 12);
};

export const DIAS_AVISO_REVISION = 30;
export type EstadoRevisionRiesgo = 'sin_fecha' | 'vencida' | 'vence_pronto' | 'al_dia';

/**
 * Marca de la lista: «vencida» si la fecha ya pasó, «vence_pronto» si es hoy o en los próximos 30 días, «al_dia» si falta más y «sin_fecha»
 * si el riesgo aún no la tiene. `hoy` debe ser la fecha de Ecuador (`hoyEnEcuador`), no la del servidor.
 */
export const estadoDeRevisionRiesgo = (proximaRevision: string | null, hoy: string): EstadoRevisionRiesgo => {
  if (!fechaValida(hoy)) throw new ErrorCertificacion('hoy');
  if (proximaRevision === null) return 'sin_fecha';
  if (!fechaValida(proximaRevision)) throw new ErrorCertificacion('proximaRevision');
  if (proximaRevision < hoy) return 'vencida';
  return proximaRevision <= sumarDias(hoy, DIAS_AVISO_REVISION) ? 'vence_pronto' : 'al_dia';
};
