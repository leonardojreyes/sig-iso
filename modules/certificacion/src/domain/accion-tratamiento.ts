import type { EmpresaId } from '@sig/tenancy';
import { ErrorCertificacion } from './errores.js';
import { fechaValida } from './fechas.js';
import { textoLibre } from './riesgo.js';

// Acción de tratamiento de un riesgo (ADR 038, migración 0029). No se borra: se cancela, y una cancelada no cuenta como tratamiento.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DESCRIPCION_ACCION_MAX = 500;
export const NOTA_ACCION_MAX = 500;

export const TIPOS_ACCION = Object.freeze(['control_nuevo', 'mejora_control', 'transferencia_seguro', 'eliminacion_actividad', 'otra'] as const);
export type TipoAccion = (typeof TIPOS_ACCION)[number];
export const ESTADOS_ACCION = Object.freeze(['pendiente', 'en_curso', 'hecha', 'cancelada'] as const);
export type EstadoAccion = (typeof ESTADOS_ACCION)[number];

/** Código de la acción dentro de su riesgo («R-001.T1»). */
export const codigoDeAccion = (codigoRiesgo: string, numero: number): string => `${codigoRiesgo}.T${numero}`;

export interface Verificacion {
  readonly fecha: string;
  readonly nota: string;
}

/** Lo que define el plan: cambiarlo devuelve a borrador un plan aprobado. */
export interface ContenidoAccion {
  readonly descripcion: string;
  readonly tipo: TipoAccion;
  readonly responsableId: string;
  readonly fechaObjetivo: string;
  readonly controlId?: string | null;
}

export interface DatosAccion extends ContenidoAccion {
  readonly id: string;
  readonly empresaId: EmpresaId;
  readonly riesgoId: string;
  readonly numero: number;
  readonly estado: EstadoAccion;
  readonly fechaReal?: string | null;
  readonly nota?: string | null;
  readonly verificacion?: Verificacion | null;
  readonly version: number;
}

export interface CambioEstadoAccion {
  readonly estado: EstadoAccion;
  /** Solo al pasar a «hecha»; por omisión, hoy (o la que ya tenía). */
  readonly fechaReal?: string | null;
  /** Ausente = se conserva; `null` o vacía = se quita. */
  readonly nota?: string | null;
}

const uuid = (v: unknown, campo: string): string => {
  if (typeof v !== 'string' || !UUID.test(v)) throw new ErrorCertificacion(campo);
  return v.toLowerCase();
};

const fecha = (v: unknown, campo: string): string => {
  if (!fechaValida(v)) throw new ErrorCertificacion(campo);
  return v;
};

const deLista = <T extends string>(v: unknown, permitidos: readonly T[], campo: string): T => {
  if (!(permitidos as readonly unknown[]).includes(v)) throw new ErrorCertificacion(campo);
  return v as T;
};

export class AccionTratamiento {
  private constructor(
    readonly id: string,
    readonly empresaId: EmpresaId,
    readonly riesgoId: string,
    readonly numero: number,
    readonly descripcion: string,
    readonly tipo: TipoAccion,
    readonly responsableId: string,
    readonly fechaObjetivo: string,
    readonly controlId: string | null,
    readonly estado: EstadoAccion,
    readonly fechaReal: string | null,
    readonly nota: string | null,
    readonly verificacion: Verificacion | null,
    readonly version: number,
  ) {
    Object.freeze(this);
  }

  /** Valida con las mismas reglas que la base: sirve para crear y para reconstruir lo que viene de ella. */
  static reconstruir(d: DatosAccion): AccionTratamiento {
    if (!Number.isInteger(d.numero) || d.numero < 1) throw new ErrorCertificacion('numero');
    if (!Number.isInteger(d.version) || d.version < 1) throw new ErrorCertificacion('version');
    const estado = deLista(d.estado, ESTADOS_ACCION, 'estado');
    const fechaReal = d.fechaReal == null ? null : fecha(d.fechaReal, 'fechaReal');
    if ((estado === 'hecha') !== (fechaReal !== null)) throw new ErrorCertificacion('fechaReal');
    let verificacion: Verificacion | null = null;
    if (d.verificacion != null) {
      if (estado !== 'hecha') throw new ErrorCertificacion('verificacion');
      verificacion = Object.freeze({
        fecha: fecha(d.verificacion.fecha, 'fecha'),
        nota: textoLibre(d.verificacion.nota, 'nota', NOTA_ACCION_MAX, true) as string,
      });
    }
    return new AccionTratamiento(
      uuid(d.id, 'id'),
      d.empresaId,
      uuid(d.riesgoId, 'riesgoId'),
      d.numero,
      textoLibre(d.descripcion, 'descripcion', DESCRIPCION_ACCION_MAX, true) as string,
      deLista(d.tipo, TIPOS_ACCION, 'tipo'),
      uuid(d.responsableId, 'responsableId'),
      fecha(d.fechaObjetivo, 'fechaObjetivo'),
      d.controlId == null ? null : uuid(d.controlId, 'controlId'),
      estado,
      fechaReal,
      textoLibre(d.nota, 'nota', NOTA_ACCION_MAX, false),
      verificacion,
      d.version,
    );
  }

  static nueva(d: ContenidoAccion & Pick<DatosAccion, 'id' | 'empresaId' | 'riesgoId' | 'numero'>): AccionTratamiento {
    return AccionTratamiento.reconstruir({ ...d, estado: 'pendiente', fechaReal: null, nota: null, verificacion: null, version: 1 });
  }

  /** Una acción cancelada no cuenta como tratamiento ni forma parte del plan. */
  get cuenta(): boolean {
    return this.estado !== 'cancelada';
  }

  /** Fecha objetivo pasada y aún sin hacer. `hoy` debe ser la fecha de Ecuador. */
  vencida(hoy: string): boolean {
    return (this.estado === 'pendiente' || this.estado === 'en_curso') && this.fechaObjetivo < fecha(hoy, 'hoy');
  }

  /** Cambia el contenido (ausente = se conserva; `controlId: null` = se quita). La misma acción si nada cambia. */
  conCambios(c: Partial<ContenidoAccion>): AccionTratamiento {
    if (!this.cuenta) throw new ErrorCertificacion('accion', ['cancelada']);
    return this.con({
      descripcion: c.descripcion ?? this.descripcion,
      tipo: c.tipo ?? this.tipo,
      responsableId: c.responsableId ?? this.responsableId,
      fechaObjetivo: c.fechaObjetivo ?? this.fechaObjetivo,
      controlId: c.controlId === undefined ? this.controlId : c.controlId,
    });
  }

  /** Cambio de estado de quien gestiona el plan: incluye cancelar y reactivar. */
  cambiarEstado(c: CambioEstadoAccion, hoy: string): AccionTratamiento {
    const estado = deLista(c.estado, ESTADOS_ACCION, 'estado');
    let fechaReal: string | null = null;
    if (estado === 'hecha') {
      fechaReal = fecha(c.fechaReal ?? this.fechaReal ?? hoy, 'fechaReal');
      if (fechaReal > fecha(hoy, 'hoy')) throw new ErrorCertificacion('fechaReal', ['futura']);
    } else if (c.fechaReal != null) throw new ErrorCertificacion('fechaReal', ['solo_hecha']);
    // Si deja de estar hecha o cambia la fecha en que se hizo, la verificación ya no habla de lo mismo.
    const verificacion = estado === 'hecha' && fechaReal === this.fechaReal ? this.verificacion : null;
    return this.con({ estado, fechaReal, verificacion, nota: c.nota === undefined ? this.nota : c.nota });
  }

  /**
   * Cambio de estado de la persona responsable de la acción (permiso por objeto, Q5): avanza o corrige su avance, pero no cancela ni
   * reactiva, porque eso cambia un plan que otra persona aprobó. Que la acción sea suya lo comprueba el caso de uso.
   */
  cambiarEstadoPorResponsable(c: CambioEstadoAccion, hoy: string): AccionTratamiento {
    if (!this.cuenta) throw new ErrorCertificacion('accion', ['cancelada']);
    if (c.estado === 'cancelada') throw new ErrorCertificacion('estado', ['cancelar_no_permitido']);
    return this.cambiarEstado(c, hoy);
  }

  /** Verificación de la eficacia de una acción hecha, entre su fecha real y hoy. */
  verificarEficacia(v: Verificacion, hoy: string): AccionTratamiento {
    if (this.fechaReal === null) throw new ErrorCertificacion('accion', ['no_hecha']);
    const cuando = fecha(v.fecha, 'fecha');
    if (cuando < this.fechaReal || cuando > fecha(hoy, 'hoy')) throw new ErrorCertificacion('fecha');
    return this.con({ verificacion: { fecha: cuando, nota: v.nota } });
  }

  /** Aplica los cambios, valida y sube la versión; devuelve la misma acción si nada cambió. */
  private con(c: Partial<DatosAccion>): AccionTratamiento {
    const base: DatosAccion = { ...this, version: this.version };
    const nueva = AccionTratamiento.reconstruir({ ...base, ...c });
    if (JSON.stringify(nueva) === JSON.stringify(this)) return this;
    return AccionTratamiento.reconstruir({ ...base, ...c, version: this.version + 1 });
  }
}
