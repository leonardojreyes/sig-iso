import {
  ConfirmarEvitarUseCase,
  ObtenerAceptacionUseCase,
  RegistrarAceptacionUseCase,
  RegistrarResidualUseCase,
  type AutorizacionPort,
  type ContextoCertificacion,
  type FuncionHuella,
  type UnidadDeTrabajoPort,
} from '@sig/certificacion';

/** Token de los casos de uso del residual y la aceptación del riesgo (ADR 038): el controlador los recibe agrupados. */
export const ACEPTACION = Symbol('ACEPTACION');

export interface CasosAceptacion {
  readonly residual: RegistrarResidualUseCase;
  readonly obtener: ObtenerAceptacionUseCase;
  readonly aceptar: RegistrarAceptacionUseCase;
  readonly evitar: ConfirmarEvitarUseCase;
}

export const crearCasosAceptacion = (
  unidad: UnidadDeTrabajoPort<ContextoCertificacion>,
  autorizacion: AutorizacionPort,
  reloj: () => Date,
  nuevoId: () => string,
  hash: FuncionHuella,
): CasosAceptacion => ({
  residual: new RegistrarResidualUseCase(unidad, autorizacion, reloj, nuevoId),
  obtener: new ObtenerAceptacionUseCase(unidad, autorizacion, reloj),
  aceptar: new RegistrarAceptacionUseCase(unidad, autorizacion, reloj, nuevoId, hash),
  evitar: new ConfirmarEvitarUseCase(unidad, autorizacion, reloj, nuevoId),
});
