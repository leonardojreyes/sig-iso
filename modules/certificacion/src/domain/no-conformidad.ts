import { ErrorCertificacion } from './errores.js';

// No conformidades y acciones correctivas (ADR 042). Reglas puras: sin base de datos ni HTTP.

export const ESTADOS_NC = ['abierta', 'en_tratamiento', 'en_verificacion', 'cerrada', 'anulada'] as const;
export type EstadoNc = (typeof ESTADOS_NC)[number];

export const ORIGENES_NC = ['auditoria', 'queja', 'incidente', 'indicador', 'otro'] as const;
export type OrigenNc = (typeof ORIGENES_NC)[number];

export const METODOS_CAUSA = ['5_porques', 'ishikawa', 'otro'] as const;
export type MetodoCausa = (typeof METODOS_CAUSA)[number];

export const ESTADOS_ACCION = ['pendiente', 'en_curso', 'hecha', 'cancelada'] as const;
export type EstadoAccion = (typeof ESTADOS_ACCION)[number];

export const CAUSA_TEXTO_MAX = 1000;
export const ACCION_DESCRIPCION_MAX = 500;

export interface CausaRaiz {
  readonly metodo: MetodoCausa;
  readonly texto: string;
}

export interface AccionCorrectiva {
  readonly descripcion: string;
  readonly vencimiento: string;
}

/** Acción tal como está en la NC: solo importa su estado para decidir si se puede verificar. */
export interface EstadoDeAccion {
  readonly estado: EstadoAccion;
}

export type PasoNc = 'tratar' | 'verificar' | 'cerrar';
export type ResultadoEficacia = 'eficaz' | 'ineficaz';

const texto = (v: unknown, campo: string, max: number): string => {
  if (typeof v !== 'string' || v.trim() === '') throw new ErrorCertificacion(campo, ['obligatorio']);
  const t = v.trim();
  if (t.length > max) throw new ErrorCertificacion(campo, [`máximo ${max} caracteres`]);
  return t;
};

export const validarCausa = (entrada: { metodo: unknown; texto: unknown }): CausaRaiz => {
  if (!METODOS_CAUSA.includes(entrada.metodo as MetodoCausa)) throw new ErrorCertificacion('metodo', ['no_valido']);
  return { metodo: entrada.metodo as MetodoCausa, texto: texto(entrada.texto, 'texto', CAUSA_TEXTO_MAX) };
};

/** La fecha es «AAAA-MM-DD»: el orden de texto coincide con el de calendario. */
export const validarAccion = (entrada: { descripcion: unknown; vencimiento: unknown }, hoy: string): AccionCorrectiva => {
  const descripcion = texto(entrada.descripcion, 'descripcion', ACCION_DESCRIPCION_MAX);
  if (typeof entrada.vencimiento !== 'string' || entrada.vencimiento < hoy)
    throw new ErrorCertificacion('vencimiento', ['no_puede_ser_pasado']);
  return { descripcion, vencimiento: entrada.vencimiento };
};

/** Quien verifica la eficacia no puede ser quien registró la NC ni su responsable (separación de funciones). */
export const puedeVerificar = (p: { verificadorId: string; responsableId: string; registradorId: string }): boolean =>
  p.verificadorId !== p.responsableId && p.verificadorId !== p.registradorId;

/**
 * Devuelve el estado siguiente o lanza si el paso no está permitido o sus condiciones no se cumplen.
 * Un paso que no corresponde al estado actual siempre falla: no se saltan pasos.
 */
export const avanzarNc = (
  actual: EstadoNc,
  paso: PasoNc,
  ctx: { causa?: CausaRaiz | null; acciones?: readonly EstadoDeAccion[]; resultado?: ResultadoEficacia | null },
): EstadoNc => {
  if (actual === 'abierta' && paso === 'tratar') {
    if (!ctx.causa) throw new ErrorCertificacion('causa', ['obligatoria_para_tratar']);
    return 'en_tratamiento';
  }
  if (actual === 'en_tratamiento' && paso === 'verificar') {
    const acciones = ctx.acciones ?? [];
    if (acciones.length === 0) throw new ErrorCertificacion('acciones', ['se_requiere_al_menos_una']);
    if (acciones.some((a) => a.estado !== 'hecha' && a.estado !== 'cancelada'))
      throw new ErrorCertificacion('acciones', ['hay_acciones_sin_terminar']);
    return 'en_verificacion';
  }
  if (actual === 'en_verificacion' && paso === 'cerrar') {
    if (ctx.resultado === 'eficaz') return 'cerrada';
    if (ctx.resultado === 'ineficaz') return 'en_tratamiento';
    throw new ErrorCertificacion('resultado', ['obligatorio']);
  }
  throw new ErrorCertificacion('estado', ['transicion_no_permitida']);
};
