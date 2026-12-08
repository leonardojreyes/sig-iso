import type { EvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';

/** Una evaluación migrada (migración 0028) cuyo hecho `evaluacion.migrada` todavía no está en la bitácora. */
export interface EvaluacionMigradaPendiente {
  readonly riesgoCodigo: string;
  readonly numero: number;
}

/**
 * Historial de evaluaciones de los riesgos de la empresa (ADR 038), ligado a la empresa y la transacción de la unidad de trabajo.
 * Es append-only: la aplicación solo lee e inserta; una evaluación nunca se cambia ni se borra.
 */
export interface EvaluacionRiesgoRepositoryPort {
  /** El historial del riesgo, de la primera evaluación a la última (incluye las residuales). */
  listar(riesgoId: string): Promise<readonly EvaluacionRiesgo[]>;
  /** Todas las de la empresa, por riesgo y número (lectura en bloque para la lista de riesgos). */
  listarDeEmpresa(): Promise<readonly EvaluacionRiesgo[]>;
  /** Agrega una evaluación. Falso si ya existe ese número para el riesgo (otra persona evaluó entre la lectura y la escritura). */
  agregar(evaluacion: EvaluacionRiesgo): Promise<boolean>;
  /** Cuándo fue la última evaluación no residual de cada riesgo de la empresa (para derivar la próxima revisión de los que no la tienen). */
  ultimasFechas(): Promise<ReadonlyMap<string, Date>>;
  /** Evaluaciones migradas que aún no dejaron su hecho en la bitácora, en orden de código y número. */
  migradasSinHecho(): Promise<readonly EvaluacionMigradaPendiente[]>;
}
