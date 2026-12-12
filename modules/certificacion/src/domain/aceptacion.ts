// Riesgo residual y su aceptación (ADR 038, spec H5, ajustes 1 a 7 del plan). Dominio puro: sin base de datos ni fechas del reloj (la fecha
// de «hoy» llega como parámetro, `AAAA-MM-DD`). Lo que sostiene una aceptación se compara aquí; lo que se guarda lo decide la capa de datos.
import { ErrorCertificacion } from './errores.js';
import { sumarMeses } from './fechas.js';
import type { DecisionTratamiento, NivelRiesgo } from './riesgo.js';

export type { NivelRiesgo };

/** Lo que el dominio necesita de una evaluación (la clase `EvaluacionRiesgo` lo cumple). */
export interface EvaluacionParaAceptacion {
  readonly id: string;
  readonly numero: number;
  readonly tipo: 'inicial' | 'revaluacion' | 'revision' | 'residual';
  readonly probabilidad: number;
  readonly impacto: number;
}

/** Lo que el dominio necesita de una acción (la clase `AccionTratamiento` lo cumple). */
export interface AccionParaAceptacion {
  readonly tipo: 'control_nuevo' | 'mejora_control' | 'transferencia_seguro' | 'eliminacion_actividad' | 'otra';
  readonly estado: 'pendiente' | 'en_curso' | 'hecha' | 'cancelada';
  readonly cuenta: boolean;
  readonly verificacion?: { readonly fecha: string } | null;
}

/** Una aceptación registrada (fila inmutable de `riesgo_aceptacion`), con lo mínimo para saber si sigue valiendo. */
export interface AceptacionDelResidual {
  readonly tipo: 'aceptacion' | 'evitar_confirmado';
  /** Análisis vigente al aceptar. */
  readonly analisisId: string;
  /** Residual con el que se aceptó; nulo si la decisión es «retener» (el residual es el análisis). */
  readonly residualId: string | null;
  readonly decision: DecisionTratamiento;
  readonly responsableId: string | null;
  readonly nivelAceptacion: NivelRiesgo | null;
  readonly excepcional: boolean;
  /** Fecha `AAAA-MM-DD` en la que caduca una aceptación excepcional. */
  readonly vencimiento: string | null;
}

/**
 * Estados de la aceptación (H5.5). «Sin evaluar» = falta el residual que la decisión exige; «no requiere» = «evitar» con la acción de
 * eliminación hecha. Una aceptación excepcional ya vencida no cuenta: vuelve a «sin aceptar».
 */
export type EstadoAceptacion = 'sin_evaluar' | 'sin_aceptar' | 'vigente' | 'vencida_por_cambios' | 'excepcional' | 'no_requiere';

/** De dónde sale el residual de un riesgo según su decisión. */
export type OrigenResidual = 'analisis' | 'escrito' | 'no_aplica';

/** Una aceptación excepcional caduca como mucho a los 12 meses de registrarse (decisión del responsable). */
export const MESES_MAX_EXCEPCION = 12;

/** El vencimiento va desde hoy (no puede ser pasado) hasta 12 meses después. */
export const vencimientoExcepcionValido = (vencimiento: string, hoy: string): boolean =>
  vencimiento >= hoy && vencimiento <= sumarMeses(hoy, MESES_MAX_EXCEPCION);

/** Tope de la escala de cada eje; el residual nunca supera al análisis vigente (H5.1). */
export const ESCALA_RESIDUAL_MAX = 5;

/** Un residual no puede superar al análisis vigente en ninguno de los dos ejes. */
export const comprobarTopeResidual = (analisis: { readonly probabilidad: number; readonly impacto: number }, residual: { readonly probabilidad: number; readonly impacto: number }): void => {
  if (residual.probabilidad > analisis.probabilidad || residual.impacto > analisis.impacto) throw new ErrorCertificacion('residual', ['supera_analisis']);
};

/** Orden de los niveles, de menor a mayor riesgo (los cortes fijos de la herramienta). */
const ORDEN_NIVEL: readonly NivelRiesgo[] = ['bajo', 'medio', 'alto', 'critico'];

/** Un residual por encima del nivel de aceptación no se acepta de rutina: exige aceptación excepcional (H5.4). */
export const superaNivelAceptacion = (nivelResidual: NivelRiesgo, nivelAceptacion: NivelRiesgo): boolean =>
  ORDEN_NIVEL.indexOf(nivelResidual) > ORDEN_NIVEL.indexOf(nivelAceptacion);

/** La última acción de eliminación hecha que cuenta: con ella, «evitar» ya no necesita residual. */
export const eliminacionHecha = (acciones: readonly AccionParaAceptacion[]): boolean =>
  acciones.some((a) => a.cuenta && a.tipo === 'eliminacion_actividad' && a.estado === 'hecha');

/** El residual esperado está confirmado si todas las acciones que cuentan están hechas y verificadas (y hay al menos una). */
export const residualConfirmado = (acciones: readonly AccionParaAceptacion[]): boolean => {
  const vigentes = acciones.filter((a) => a.cuenta);
  return vigentes.length > 0 && vigentes.every((a) => a.estado === 'hecha' && a.verificacion !== null && a.verificacion !== undefined);
};

/** Retener usa el análisis como residual; evitar sin la eliminación hecha lo exige escrito; el resto lo exige escrito. */
export const origenResidual = (decision: DecisionTratamiento, acciones: readonly AccionParaAceptacion[]): OrigenResidual => {
  if (decision === 'retener') return 'analisis';
  if (decision === 'evitar' && eliminacionHecha(acciones)) return 'no_aplica';
  return 'escrito';
};

/**
 * El análisis vigente para la aceptación: el último que cambió probabilidad o impacto. Una revisión sin cambio (`revision`) no cuenta: la
 * revisión periódica no obliga a reescribir el residual ni a volver a aceptar (ajuste 4 y H3.1).
 */
export const analisisVigenteDe = (historial: readonly EvaluacionParaAceptacion[]): EvaluacionParaAceptacion | null =>
  historial.filter((e) => e.tipo !== 'residual' && e.tipo !== 'revision').reduce<EvaluacionParaAceptacion | null>((a, e) => (a === null || e.numero > a.numero ? e : a), null);

/** El último residual escrito (el de número más alto), o nulo si no hay ninguno. */
export const ultimoResidual = (historial: readonly EvaluacionParaAceptacion[]): EvaluacionParaAceptacion | null =>
  historial.filter((e) => e.tipo === 'residual').reduce<EvaluacionParaAceptacion | null>((a, e) => (a === null || e.numero > a.numero ? e : a), null);

/**
 * El residual escrito queda «por revisar» cuando hay un análisis posterior a él (se revaluó) o ya no cabe en el análisis vigente. Entonces
 * hay que volver a escribirlo: no se acepta sobre el anterior.
 */
export const residualPorRevisar = (historial: readonly EvaluacionParaAceptacion[]): boolean => {
  const residual = ultimoResidual(historial);
  const analisis = analisisVigenteDe(historial);
  if (residual === null || analisis === null) return false;
  return analisis.numero > residual.numero || residual.probabilidad > analisis.probabilidad || residual.impacto > analisis.impacto;
};

export interface EntradaEstadoAceptacion {
  readonly decision: DecisionTratamiento;
  readonly responsableId: string | null;
  readonly historial: readonly EvaluacionParaAceptacion[];
  readonly acciones: readonly AccionParaAceptacion[];
  /** Nivel de aceptación que la empresa fijó en sus criterios (nulo = sin criterios propios). */
  readonly nivelAceptacion: NivelRiesgo | null;
  /** La última aceptación registrada, válida o no. */
  readonly aceptacion: AceptacionDelResidual | null;
  /** Hoy en Ecuador, `AAAA-MM-DD`. */
  readonly hoy: string;
}

/** Estado de la aceptación de un riesgo: lo que la persona ve y lo que la Declaración usa. Es puro: depende solo de sus parámetros. */
export const estadoDeAceptacion = (e: EntradaEstadoAceptacion): EstadoAceptacion => {
  const origen = origenResidual(e.decision, e.acciones);
  // «No requiere» solo con la confirmación de «evitar» registrada (H5.2): sin ella, la acción de eliminación hecha no basta.
  if (origen === 'no_aplica') return e.aceptacion?.tipo === 'evitar_confirmado' ? 'no_requiere' : 'sin_aceptar';

  const analisis = analisisVigenteDe(e.historial);
  if (analisis === null) return 'sin_evaluar';
  // El residual escrito por revisar no sirve de base: primero hay que volver a escribirlo.
  if (origen === 'escrito' && residualPorRevisar(e.historial)) return 'sin_evaluar';
  const residual = origen === 'analisis' ? analisis : ultimoResidual(e.historial);
  if (residual === null) return 'sin_evaluar';

  // Sin criterios propios no se acepta de rutina; una aceptación previa tampoco sostiene nada sin ese nivel.
  if (e.nivelAceptacion === null) return 'sin_aceptar';
  const a = e.aceptacion;
  if (a === null || a.tipo !== 'aceptacion') return 'sin_aceptar';

  // Vigencia (ajuste 5): deja de valer si cambia el análisis, el residual, la decisión, el responsable o el nivel de aceptación.
  const coincide =
    a.analisisId === analisis.id &&
    a.residualId === (origen === 'analisis' ? null : residual.id) &&
    a.decision === e.decision &&
    a.responsableId === e.responsableId &&
    a.nivelAceptacion === e.nivelAceptacion;
  if (!coincide) return 'vencida_por_cambios';

  if (a.excepcional) return a.vencimiento !== null && a.vencimiento < e.hoy ? 'sin_aceptar' : 'excepcional';
  return 'vigente';
};

/** Estados en que el riesgo está aceptado (cuenta como aceptación vigente). */
export const ACEPTACION_VIGENTE: ReadonlySet<EstadoAceptacion> = new Set<EstadoAceptacion>(['vigente', 'excepcional', 'no_requiere']);
