import type { AccionTratamiento } from '../domain/accion-tratamiento.js';
import { ErrorCertificacion } from '../domain/errores.js';
import { hoyEnEcuador } from '../domain/fechas.js';
import { AprobacionPlan, avisosDelPlan, estadoDelPlan, huellaDelPlan, validarConstancia, type AvisoPlan, type CambioDelPlan, type Constancia, type FuncionHuella } from '../domain/plan.js';
import type { Riesgo } from '../domain/riesgo.js';
import { aDtoAccion, type AccionDto } from './acciones.use-cases.js';
import type { AutorizacionPort } from './autorizacion.port.js';
import { exigirPermiso, identificar, validarUuid } from './comunes.js';
import type { NuevoId } from './controles.use-cases.js';
import type { ContextoCertificacion, Reloj } from './contexto.js';
import { ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError } from './errores.js';
import type { UnidadDeTrabajoPort } from './unidad-de-trabajo.port.js';

type Unidad = UnidadDeTrabajoPort<ContextoCertificacion>;

/** Tope de aprobaciones por riesgo (el historial no se borra ni se pagina): acota la respuesta. */
export const APROBACIONES_POR_RIESGO_MAX = 100;
const HUELLA = /^[0-9a-f]{64}$/;

/** Una aprobación del plan. La referencia de la constancia es texto de la empresa: NUNCA va a la bitácora. */
export interface AprobacionPlanDto {
  readonly id: string;
  readonly numero: number;
  /** El responsable del riesgo que aprobó. */
  readonly responsableId: string;
  /** Quien registró la aprobación. */
  readonly registradaPor: string;
  readonly decision: 'mitigar' | 'transferir' | 'evitar';
  readonly constancia: Constancia;
  /** Derivado: quien registró es el propio responsable. */
  readonly mismaPersona: boolean;
  readonly creadaEn: string;
}

export interface PlanDto {
  readonly riesgoId: string;
  readonly riesgoCodigo: string;
  readonly estado: 'no_corresponde' | 'borrador' | 'aprobado';
  /** Por qué volvió a borrador (vacío si nunca se aprobó o sigue aprobado). */
  readonly cambios: readonly CambioDelPlan[];
  /** Huella del contenido de hoy: quien aprueba la manda para asegurar que aprueba lo que vio. */
  readonly huella: string;
  readonly avisos: readonly AvisoPlan[];
  readonly acciones: readonly AccionDto[];
  /** La última aprobación, aunque ya no valga. */
  readonly aprobacion: AprobacionPlanDto | null;
  readonly aprobaciones: readonly AprobacionPlanDto[];
}

const aDtoAprobacion = (p: AprobacionPlan): AprobacionPlanDto => ({
  id: p.id,
  numero: p.numero,
  responsableId: p.responsableId,
  registradaPor: p.creadoPor,
  decision: p.decision,
  constancia: p.constancia,
  mismaPersona: p.mismaPersona,
  creadaEn: p.creadoEn.toISOString(),
});

/** Arma el plan de un riesgo con lo que hay hoy: acciones, aprobaciones y vínculos con controles. */
const armarPlan = async (c: ContextoCertificacion, riesgo: Riesgo, hash: FuncionHuella, hoy: string): Promise<PlanDto> => {
  const acciones: readonly AccionTratamiento[] = await c.acciones.listarDeRiesgo(riesgo.id);
  const aprobaciones = await c.planes.listarDeRiesgo(riesgo.id);
  const e = estadoDelPlan(riesgo, acciones, aprobaciones, hash);
  // «Control vinculado»: el riesgo ya se trata con un control de la empresa o con uno previsto del Anexo A (ADR 037).
  const vinculado =
    (await c.vinculosRiesgo.listarControles()).some((v) => v.riesgoId === riesgo.id) || (await c.vinculosRiesgo.listarEntradas()).some((v) => v.riesgoId === riesgo.id);
  return {
    riesgoId: riesgo.id,
    riesgoCodigo: riesgo.codigo,
    estado: e.estado,
    cambios: e.cambios,
    huella: huellaDelPlan(acciones, hash),
    avisos: avisosDelPlan(riesgo, acciones, vinculado),
    acciones: acciones.map((a) => aDtoAccion(a, riesgo.codigo, hoy)),
    aprobacion: e.aprobacion === null ? null : aDtoAprobacion(e.aprobacion),
    aprobaciones: aprobaciones.map(aDtoAprobacion),
  };
};

/** Lo que impide aprobar por el estado del riesgo o de sus acciones es un conflicto; la forma de la constancia, un parámetro. */
const traducir = (e: unknown): never => {
  if (e instanceof ErrorCertificacion) {
    if (['riesgo', 'decision', 'acciones'].includes(e.campo) || e.motivos.includes('sin_responsable')) throw new ConflictoError(e.motivos[0] ?? e.campo);
    throw new ParametroInvalidoError(e.campo);
  }
  throw e;
};

/**
 * Aprueba el plan de tratamiento de un riesgo (solo quien tiene `riesgos.aceptar`, o sea el administrador SIG, a nombre del responsable del
 * riesgo, Q4): guarda el responsable, quien registra y cómo se constató su conformidad. Es DISTINTO de aceptar el riesgo residual. Exige la
 * huella del plan que la persona vio: si las acciones cambiaron en medio, 409 en vez de aprobar lo que no vio.
 */
export class AprobarPlanUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly reloj: Reloj,
    private readonly nuevoId: NuevoId,
    private readonly hash: FuncionHuella,
  ) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; riesgoId: string; huella: string; constancia: Constancia }): Promise<PlanDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.aceptar', empresaId);
    const riesgoId = validarUuid(entrada.riesgoId, 'riesgoId');
    if (typeof entrada.huella !== 'string' || !HUELLA.test(entrada.huella)) throw new ParametroInvalidoError('huella');
    const ahora = this.reloj();
    const hoy = hoyEnEcuador(ahora);
    let constancia: Constancia;
    try {
      constancia = validarConstancia(entrada.constancia);
      if (constancia.fecha > hoy) throw new ErrorCertificacion('constanciaFecha', ['futura']);
    } catch (e) {
      return traducir(e);
    }
    return this.unidad.ejecutar(empresaId, async (c) => {
      const riesgo = await c.riesgos.obtener(riesgoId);
      if (!riesgo) throw new EntradaNoEncontradaError();
      const acciones = await c.acciones.listarDeRiesgo(riesgoId);
      const previas = await c.planes.listarDeRiesgo(riesgoId);
      let aprobacion: AprobacionPlan;
      try {
        aprobacion = AprobacionPlan.aprobar({ id: this.nuevoId(), riesgo, acciones, previas, constancia, creadoPor: usuarioId, creadoEn: ahora, hoy, hash: this.hash });
      } catch (e) {
        return traducir(e);
      }
      if (estadoDelPlan(riesgo, acciones, previas, this.hash).estado === 'aprobado') throw new ConflictoError('ya_aprobado');
      if (aprobacion.huella !== entrada.huella) throw new ConflictoError('plan_cambio');
      if (previas.length >= APROBACIONES_POR_RIESGO_MAX) throw new ConflictoError('tope_de_aprobaciones');
      if (!(await c.planes.agregar(aprobacion))) throw new ConflictoError('aprobacion_repetida');
      await c.bitacora.registrar({
        empresaId,
        actor: { tipo: 'usuario', usuarioId },
        accion: 'plan.aprobado',
        resultado: 'ok',
        objeto: `plan:${riesgo.codigo}`,
        despues: { constancia_tipo: aprobacion.constancia.tipo, misma_persona: aprobacion.mismaPersona },
      });
      return armarPlan(c, riesgo, this.hash, hoy);
    });
  }
}

/** El plan de un riesgo: sus acciones, su estado derivado (borrador o aprobado), los avisos y el historial de aprobaciones. */
export class ObtenerPlanUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly hash: FuncionHuella,
    private readonly reloj: Reloj = () => new Date(),
  ) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; riesgoId: string }): Promise<PlanDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.ver', empresaId);
    const riesgoId = validarUuid(entrada.riesgoId, 'riesgoId');
    const hoy = hoyEnEcuador(this.reloj());
    return this.unidad.ejecutar(empresaId, async (c) => {
      const riesgo = await c.riesgos.obtener(riesgoId);
      if (!riesgo) throw new EntradaNoEncontradaError();
      return armarPlan(c, riesgo, this.hash, hoy);
    });
  }
}
