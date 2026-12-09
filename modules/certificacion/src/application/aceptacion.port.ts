import type { AceptacionDelResidual } from '../domain/aceptacion.js';
import type { NivelRiesgo } from '../domain/riesgo.js';
import type { TipoConstancia } from '../domain/plan.js';

/** Una aceptación o confirmación tal como está en la base (`riesgo_aceptacion`, inmutable). */
export interface FilaAceptacion extends AceptacionDelResidual {
  readonly id: string;
  readonly riesgoId: string;
  /** Correlativo por riesgo («A1», «A2»…). */
  readonly numero: number;
  readonly constanciaTipo: TipoConstancia | null;
  readonly constanciaReferencia: string | null;
  readonly constanciaFecha: string | null;
  /** Constancia del autorizador (alta dirección), solo en la aceptación excepcional. */
  readonly constanciaAutorizaTipo: TipoConstancia | null;
  readonly constanciaAutorizaReferencia: string | null;
  readonly constanciaAutorizaFecha: string | null;
  /** Justificación obligatoria; en «evitar confirmado», por qué la actividad ya no aplica. */
  readonly nota: string;
  /** Nivel residual que se aceptó (valor cerrado); nulo en «evitar confirmado». */
  readonly nivelResidualAceptado: NivelRiesgo | null;
  /** Si el residual estaba confirmado (acciones hechas y verificadas) al aceptar. */
  readonly residualConfirmado: boolean;
  /** Persona de la alta dirección que autoriza una aceptación excepcional. */
  readonly autorizaId: string | null;
  /** La acción de eliminación confirmada (solo «evitar confirmado»). */
  readonly accionId: string | null;
  readonly creadoPor: string;
  readonly creadoEn: Date;
}

/**
 * Aceptaciones de la empresa (ADR 038), ligadas a la empresa y a la transacción de la unidad de trabajo. Solo se leen e insertan: una
 * aceptación nueva sustituye a la anterior, nunca la edita.
 */
export interface AceptacionRepositoryPort {
  /** Las de un riesgo, de la primera a la última (la vigente, si la hay, es la última de su tipo). */
  listarDeRiesgo(riesgoId: string): Promise<readonly FilaAceptacion[]>;
  /** Todas las de la empresa, por riesgo y número (lectura en bloque para la lista de riesgos). */
  listarDeEmpresa(): Promise<readonly FilaAceptacion[]>;
  /** El número que sigue al mayor del riesgo (1 si no tiene ninguna). */
  siguienteNumero(riesgoId: string): Promise<number>;
  /** Falso si ese número ya existe en el riesgo (otra persona registró una entre la lectura y la escritura). */
  agregar(fila: FilaAceptacion): Promise<boolean>;
}
