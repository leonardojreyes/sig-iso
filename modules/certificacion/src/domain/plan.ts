import type { EmpresaId } from '@sig/tenancy';
import type { AccionTratamiento } from './accion-tratamiento.js';
import { serializarCanonico } from './canonico.js';
import { ErrorCertificacion } from './errores.js';
import { fechaValida } from './fechas.js';
import { textoLibre, type DecisionTratamiento, type Riesgo } from './riesgo.js';

// Plan de tratamiento de un riesgo (ADR 038, migración 0029): el conjunto de sus acciones. Su estado NO se guarda: se deriva comparando la
// última aprobación (inmutable) con el contenido de hoy, la decisión y el responsable del riesgo.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HUELLA = /^[0-9a-f]{64}$/;
export const REFERENCIA_CONSTANCIA_MAX = 200;
export const TIPOS_CONSTANCIA = Object.freeze(['acta', 'correo', 'reunion', 'otro'] as const);
export type TipoConstancia = (typeof TIPOS_CONSTANCIA)[number];
export type DecisionConPlan = Exclude<DecisionTratamiento, 'retener'>;

/** SHA-256 en hexadecimal; lo aporta la infraestructura (el dominio no importa módulos de Node). */
export type FuncionHuella = (texto: string) => string;

export interface Constancia {
  readonly tipo: TipoConstancia;
  /** Dónde se puede recuperar (acta, carpeta, asunto del correo). */
  readonly referencia: string;
  readonly fecha: string;
}

/**
 * Huella del contenido del plan: solo las acciones no canceladas y solo lo que las define. El avance (estado, nota, fecha real y
 * verificación) no la cambia; un alta, una cancelación o un cambio de contenido sí, y reactivar una cancelada la restaura.
 */
export const huellaDelPlan = (acciones: readonly AccionTratamiento[], huella: FuncionHuella): string =>
  huella(
    serializarCanonico(
      acciones
        .filter((a) => a.cuenta)
        .sort((a, b) => a.numero - b.numero)
        .map((a) => ({
          numero: a.numero,
          descripcion: a.descripcion,
          tipo: a.tipo,
          responsableId: a.responsableId,
          fechaObjetivo: a.fechaObjetivo,
          controlId: a.controlId,
        })),
    ),
  );

export interface DatosAprobacionPlan {
  readonly id: string;
  readonly empresaId: EmpresaId;
  readonly riesgoId: string;
  readonly numero: number;
  readonly huella: string;
  readonly decision: DecisionConPlan;
  /** El responsable del riesgo que aprueba. */
  readonly responsableId: string;
  readonly constancia: Constancia;
  /** Quien registra la aprobación. */
  readonly creadoPor: string;
  readonly creadoEn: Date;
}

const uuid = (v: unknown, campo: string): string => {
  if (typeof v !== 'string' || !UUID.test(v)) throw new ErrorCertificacion(campo);
  return v.toLowerCase();
};

/** Valida la forma de la constancia (tipo de la lista cerrada, referencia breve y fecha real); sirve para dar 400 antes de buscar nada. */
export const validarConstancia = (c: Constancia): Constancia => {
  if (!(TIPOS_CONSTANCIA as readonly unknown[]).includes(c?.tipo)) throw new ErrorCertificacion('constanciaTipo');
  if (!fechaValida(c.fecha)) throw new ErrorCertificacion('constanciaFecha');
  return Object.freeze({
    tipo: c.tipo,
    referencia: textoLibre(c.referencia, 'constanciaReferencia', REFERENCIA_CONSTANCIA_MAX, true) as string,
    fecha: c.fecha,
  });
};

/** Hecho inmutable: el responsable del riesgo aprobó este contenido, y así se constató. Distinto de aceptar el riesgo residual. */
export class AprobacionPlan {
  private constructor(
    readonly id: string,
    readonly empresaId: EmpresaId,
    readonly riesgoId: string,
    readonly numero: number,
    readonly huella: string,
    readonly decision: DecisionConPlan,
    readonly responsableId: string,
    readonly constancia: Constancia,
    readonly creadoPor: string,
    readonly creadoEn: Date,
  ) {
    Object.freeze(this);
  }

  static reconstruir(d: DatosAprobacionPlan): AprobacionPlan {
    if (!Number.isInteger(d.numero) || d.numero < 1) throw new ErrorCertificacion('numero');
    if (typeof d.huella !== 'string' || !HUELLA.test(d.huella)) throw new ErrorCertificacion('huella');
    if (!['mitigar', 'transferir', 'evitar'].includes(d.decision)) throw new ErrorCertificacion('decision');
    if (!(d.creadoEn instanceof Date) || Number.isNaN(d.creadoEn.getTime())) throw new ErrorCertificacion('creadoEn');
    return new AprobacionPlan(
      uuid(d.id, 'id'),
      d.empresaId,
      uuid(d.riesgoId, 'riesgoId'),
      d.numero,
      d.huella,
      d.decision,
      uuid(d.responsableId, 'responsableId'),
      validarConstancia(d.constancia),
      uuid(d.creadoPor, 'creadoPor'),
      d.creadoEn,
    );
  }

  static aprobar(d: {
    readonly id: string;
    readonly riesgo: Riesgo;
    readonly acciones: readonly AccionTratamiento[];
    readonly previas: readonly AprobacionPlan[];
    readonly constancia: Constancia;
    readonly creadoPor: string;
    readonly creadoEn: Date;
    /** Fecha de Ecuador. */
    readonly hoy: string;
    readonly hash: FuncionHuella;
  }): AprobacionPlan {
    const { riesgo, acciones } = d;
    if (!riesgo.vigente) throw new ErrorCertificacion('riesgo', ['retirado']);
    if (riesgo.decision === 'retener') throw new ErrorCertificacion('decision', ['retener_no_lleva_plan']);
    if (riesgo.responsableId === null) throw new ErrorCertificacion('responsableId', ['sin_responsable']);
    if (acciones.some((a) => a.riesgoId !== riesgo.id || a.empresaId !== riesgo.empresaId))
      throw new ErrorCertificacion('acciones', ['de_otro_riesgo']);
    if (!acciones.some((a) => a.cuenta)) throw new ErrorCertificacion('acciones', ['sin_acciones']);
    const c = validarConstancia(d.constancia);
    if (c.fecha > d.hoy) throw new ErrorCertificacion('constanciaFecha', ['futura']);
    return AprobacionPlan.reconstruir({
      id: d.id,
      empresaId: riesgo.empresaId,
      riesgoId: riesgo.id,
      numero: Math.max(0, ...d.previas.map((p) => p.numero)) + 1,
      huella: huellaDelPlan(acciones, d.hash),
      decision: riesgo.decision,
      responsableId: riesgo.responsableId,
      constancia: c,
      creadoPor: d.creadoPor,
      creadoEn: d.creadoEn,
    });
  }

  /** El responsable registró su propia aprobación: se deriva, no se guarda. */
  get mismaPersona(): boolean {
    return this.responsableId === this.creadoPor;
  }
}

export type CambioDelPlan = 'acciones' | 'decision' | 'responsable';

export interface EstadoDelPlan {
  readonly estado: 'no_corresponde' | 'borrador' | 'aprobado';
  /** La última aprobación, aunque ya no valga. */
  readonly aprobacion: AprobacionPlan | null;
  /** Por qué volvió a borrador (vacío si nunca se aprobó o sigue aprobado). */
  readonly cambios: readonly CambioDelPlan[];
}

export const estadoDelPlan = (
  riesgo: Pick<Riesgo, 'decision' | 'responsableId'>,
  acciones: readonly AccionTratamiento[],
  aprobaciones: readonly AprobacionPlan[],
  hash: FuncionHuella,
): EstadoDelPlan => {
  const aprobacion = aprobaciones.reduce<AprobacionPlan | null>((a, p) => (a === null || p.numero > a.numero ? p : a), null);
  if (riesgo.decision === 'retener') return { estado: 'no_corresponde', aprobacion, cambios: [] };
  if (aprobacion === null) return { estado: 'borrador', aprobacion, cambios: [] };
  const cambios: CambioDelPlan[] = [];
  if (aprobacion.huella !== huellaDelPlan(acciones, hash)) cambios.push('acciones');
  if (aprobacion.decision !== riesgo.decision) cambios.push('decision');
  if (aprobacion.responsableId !== riesgo.responsableId) cambios.push('responsable');
  return { estado: cambios.length === 0 ? 'aprobado' : 'borrador', aprobacion, cambios };
};

export type AvisoPlan = 'sin_acciones' | 'mitigar_sin_control';

/** Avisos, no bloqueos. `tieneControlVinculado`: el riesgo ya se trata con un control por su vínculo (ADR 037). */
export const avisosDelPlan = (riesgo: Riesgo, acciones: readonly AccionTratamiento[], tieneControlVinculado: boolean): AvisoPlan[] => {
  if (!riesgo.vigente || riesgo.decision === 'retener') return [];
  const vigentes = acciones.filter((a) => a.cuenta);
  const avisos: AvisoPlan[] = [];
  if (vigentes.length === 0) avisos.push('sin_acciones');
  if (riesgo.decision === 'mitigar' && !tieneControlVinculado && !vigentes.some((a) => a.controlId !== null)) avisos.push('mitigar_sin_control');
  return avisos;
};
