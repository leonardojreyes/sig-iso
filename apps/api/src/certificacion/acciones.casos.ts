import {
  AprobarPlanUseCase,
  CambiarAccionUseCase,
  CambiarEstadoAccionUseCase,
  CrearAccionUseCase,
  ListarAccionesUseCase,
  ObtenerPlanUseCase,
  VerificarEficaciaAccionUseCase,
  type AutorizacionPort,
  type ContextoCertificacion,
  type FuncionHuella,
  type UnidadDeTrabajoPort,
} from '@sig/certificacion';

/** Token único de los casos de uso de las acciones de tratamiento y el plan (ADR 038): el controlador los recibe agrupados. */
export const ACCIONES = Symbol('ACCIONES');

export interface CasosAcciones {
  readonly listar: ListarAccionesUseCase;
  readonly crear: CrearAccionUseCase;
  readonly cambiar: CambiarAccionUseCase;
  readonly cambiarEstado: CambiarEstadoAccionUseCase;
  readonly verificar: VerificarEficaciaAccionUseCase;
  readonly plan: ObtenerPlanUseCase;
  readonly aprobarPlan: AprobarPlanUseCase;
}

export const crearCasosAcciones = (
  unidad: UnidadDeTrabajoPort<ContextoCertificacion>,
  autorizacion: AutorizacionPort,
  reloj: () => Date,
  nuevoId: () => string,
  hash: FuncionHuella,
): CasosAcciones => ({
  listar: new ListarAccionesUseCase(unidad, autorizacion, reloj),
  crear: new CrearAccionUseCase(unidad, autorizacion, reloj, nuevoId, hash),
  cambiar: new CambiarAccionUseCase(unidad, autorizacion, reloj, hash),
  cambiarEstado: new CambiarEstadoAccionUseCase(unidad, autorizacion, reloj, hash),
  verificar: new VerificarEficaciaAccionUseCase(unidad, autorizacion, reloj),
  plan: new ObtenerPlanUseCase(unidad, autorizacion, hash, reloj),
  aprobarPlan: new AprobarPlanUseCase(unidad, autorizacion, reloj, nuevoId, hash),
});
