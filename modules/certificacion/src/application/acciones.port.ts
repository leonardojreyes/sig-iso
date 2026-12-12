import type { AccionTratamiento } from '../domain/accion-tratamiento.js';
import type { AprobacionPlan } from '../domain/plan.js';

/** Acciones de tratamiento de la empresa (vigentes y canceladas), ligadas a la empresa y la transacción de la unidad de trabajo. */
export interface AccionTratamientoRepositoryPort {
  /** Todas, ordenadas por riesgo y número. */
  listar(): Promise<readonly AccionTratamiento[]>;
  /** Las de un riesgo, ordenadas por número (también las canceladas). */
  listarDeRiesgo(riesgoId: string): Promise<readonly AccionTratamiento[]>;
  obtener(id: string): Promise<AccionTratamiento | null>;
  /** El número que sigue al mayor del riesgo (1 si no tiene ninguna); también cuenta las canceladas: el código no se reutiliza. */
  siguienteNumero(riesgoId: string): Promise<number>;
  /** Falso si ese número ya existe en el riesgo (otra persona creó una acción entre la lectura y la escritura). */
  crear(accion: AccionTratamiento, usuarioId: string, ahora: Date): Promise<boolean>;
  /** Cambia solo si la versión guardada es `versionEsperada` y la sube a `accion.version`. Falso si no coincide. */
  actualizar(accion: AccionTratamiento, usuarioId: string, ahora: Date, versionEsperada: number): Promise<boolean>;
}

/** Aprobaciones del plan de un riesgo: hechos inmutables, solo se leen y se agregan. */
export interface PlanAprobacionRepositoryPort {
  /** De la primera a la última. */
  listarDeRiesgo(riesgoId: string): Promise<readonly AprobacionPlan[]>;
  /** Todas las aprobaciones de la empresa, por riesgo y en orden de número (una sola consulta para la lista y el resumen). */
  listarDeEmpresa(): Promise<readonly AprobacionPlan[]>;
  /** Falso si ese número ya existe en el riesgo (otra persona aprobó entre la lectura y la escritura). */
  agregar(aprobacion: AprobacionPlan): Promise<boolean>;
}
