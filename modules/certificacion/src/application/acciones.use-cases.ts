import { AccionTratamiento, codigoDeAccion, ESTADOS_ACCION, type EstadoAccion, type TipoAccion, type Verificacion } from '../domain/accion-tratamiento.js';
import { ErrorCertificacion } from '../domain/errores.js';
import { fechaValida, hoyEnEcuador } from '../domain/fechas.js';
import { estadoDelPlan, type FuncionHuella } from '../domain/plan.js';
import type { Riesgo } from '../domain/riesgo.js';
import type { AutorizacionPort } from './autorizacion.port.js';
import { exigirPermiso, identificar, validarUuid } from './comunes.js';
import type { NuevoId } from './controles.use-cases.js';
import type { ContextoCertificacion, Reloj } from './contexto.js';
import { ConflictoDeVersionError, ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError, SinPermisoError } from './errores.js';
import type { UnidadDeTrabajoPort } from './unidad-de-trabajo.port.js';

type Unidad = UnidadDeTrabajoPort<ContextoCertificacion>;

/** Tope de acciones por riesgo, canceladas incluidas (una acción no se borra): acota la respuesta y el plan. */
export const ACCIONES_POR_RIESGO_MAX = 50;
/** Intentos de tomar el número siguiente si otra persona crea una acción del mismo riesgo a la vez. */
const INTENTOS_NUMERO = 5;

export interface AccionDto {
  readonly id: string;
  readonly riesgoId: string;
  /** `R-001.T1` */
  readonly codigo: string;
  readonly numero: number;
  readonly descripcion: string;
  readonly tipo: TipoAccion;
  readonly responsableId: string;
  readonly fechaObjetivo: string;
  readonly controlId: string | null;
  readonly estado: EstadoAccion;
  readonly fechaReal: string | null;
  readonly nota: string | null;
  readonly verificacion: Verificacion | null;
  /** Derivada: fecha objetivo pasada y aún sin hacer (fecha de Ecuador). */
  readonly vencida: boolean;
  readonly version: number;
}

export const aDtoAccion = (a: AccionTratamiento, codigoRiesgo: string, hoy: string): AccionDto => ({
  id: a.id,
  riesgoId: a.riesgoId,
  codigo: codigoDeAccion(codigoRiesgo, a.numero),
  numero: a.numero,
  descripcion: a.descripcion,
  tipo: a.tipo,
  responsableId: a.responsableId,
  fechaObjetivo: a.fechaObjetivo,
  controlId: a.controlId,
  estado: a.estado,
  fechaReal: a.fechaReal,
  nota: a.nota,
  verificacion: a.verificacion,
  vencida: a.vencida(hoy),
  version: a.version,
});

/** Avisos de una acción que pasó a «hecha»: informan, no bloquean ni cambian nada por su cuenta. */
export type AvisoAccion = 'control_no_implementado';

export interface AccionConAvisosDto {
  readonly accion: AccionDto;
  readonly avisos: readonly AvisoAccion[];
}

const versionEsperada = (v: unknown): number => {
  const n = v ?? 0;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) throw new ParametroInvalidoError('versionEsperada');
  return n;
};

/** Una violación de regla del dominio: el estado de la acción es un conflicto, lo demás un parámetro. */
const traducir = (e: unknown): never => {
  if (e instanceof ErrorCertificacion) {
    if (e.campo === 'accion') throw new ConflictoError(e.motivos[0] ?? 'accion');
    throw new ParametroInvalidoError(e.campo);
  }
  throw e;
};

const objetoDeAccion = (riesgoCodigo: string, numero: number): string => `accion_tratamiento:${codigoDeAccion(riesgoCodigo, numero)}`;

/** La persona responsable debe estar ACTIVA en la empresa de la sesión; una de otra empresa o dada de baja se rechaza igual (400). */
const exigirResponsableActivo = async (c: ContextoCertificacion, responsableId: string): Promise<void> => {
  if (!(await c.personas.existeActiva(responsableId))) throw new ParametroInvalidoError('responsableId');
};

/** El control debe ser uno VIGENTE de la empresa (clave compuesta en la base, y aquí que no esté retirado). */
const exigirControlVigente = async (c: ContextoCertificacion, controlId: string): Promise<void> => {
  const control = await c.controles.obtener(controlId);
  if (!control || control.estado !== 'vigente') throw new ParametroInvalidoError('controlId');
};

/**
 * Si el plan estaba aprobado y los cambios de las acciones lo dejan distinto del aprobado, deja el hecho `plan.devuelto_a_borrador`.
 * El estado del plan no se guarda: se deriva, y este hecho es el rastro de que dejó de valer (actor = quien cambió).
 */
const registrarDevolucionDelPlan = async (
  c: ContextoCertificacion,
  hash: FuncionHuella,
  riesgo: Riesgo,
  antes: readonly AccionTratamiento[],
  despues: readonly AccionTratamiento[],
  usuarioId: string,
): Promise<void> => {
  const aprobaciones = await c.planes.listarDeRiesgo(riesgo.id);
  if (aprobaciones.length === 0) return;
  const previo = estadoDelPlan(riesgo, antes, aprobaciones, hash);
  const nuevo = estadoDelPlan(riesgo, despues, aprobaciones, hash);
  if (previo.estado !== 'aprobado' || nuevo.estado !== 'borrador') return;
  await c.bitacora.registrar({
    empresaId: riesgo.empresaId,
    actor: { tipo: 'usuario', usuarioId },
    accion: 'plan.devuelto_a_borrador',
    resultado: 'ok',
    objeto: `plan:${riesgo.codigo}`,
    despues: { cambio: 'acciones' },
  });
};

/** Las acciones del riesgo tal como quedan al reemplazar (o agregar) una. */
const conAccion = (acciones: readonly AccionTratamiento[], nueva: AccionTratamiento): AccionTratamiento[] =>
  acciones.some((a) => a.id === nueva.id) ? acciones.map((a) => (a.id === nueva.id ? nueva : a)) : [...acciones, nueva];

export interface DatosAccionEntrada {
  readonly descripcion: string;
  readonly tipo: TipoAccion;
  readonly responsableId: string;
  /** `AAAA-MM-DD`. */
  readonly fechaObjetivo: string;
  readonly controlId?: string | null;
}

/**
 * Crea una acción de tratamiento de un riesgo vigente que no se retiene (solo administradores). El código «R-001.T1» es correlativo por
 * riesgo y no se reutiliza. Si el plan estaba aprobado, vuelve a borrador.
 */
export class CrearAccionUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly reloj: Reloj,
    private readonly nuevoId: NuevoId,
    private readonly hash: FuncionHuella,
  ) {}

  async ejecutar(entrada: DatosAccionEntrada & { empresaId: string; usuarioId: string; riesgoId: string }): Promise<AccionDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
    const riesgoId = validarUuid(entrada.riesgoId, 'riesgoId');
    const id = this.nuevoId();
    // Se valida con un número provisional para responder 400 antes de tocar la base; el definitivo sale del siguiente número del riesgo.
    const armar = (numero: number): AccionTratamiento => {
      try {
        return AccionTratamiento.nueva({
          id,
          empresaId,
          riesgoId,
          numero,
          descripcion: entrada.descripcion,
          tipo: entrada.tipo,
          responsableId: entrada.responsableId,
          fechaObjetivo: entrada.fechaObjetivo,
          controlId: entrada.controlId ?? null,
        });
      } catch (e) {
        return traducir(e);
      }
    };
    armar(1);
    return this.unidad.ejecutar(empresaId, async (c) => {
      const riesgo = await c.riesgos.obtener(riesgoId);
      if (!riesgo) throw new EntradaNoEncontradaError();
      if (!riesgo.vigente) throw new ConflictoError('retirado');
      if (riesgo.decision === 'retener') throw new ConflictoError('sin_plan');
      await exigirResponsableActivo(c, entrada.responsableId.toLowerCase());
      if (entrada.controlId != null) await exigirControlVigente(c, entrada.controlId.toLowerCase());
      const previas = await c.acciones.listarDeRiesgo(riesgoId);
      // El tope se aplica al CREAR (una acción no se borra): si no, un riesgo podría pasarlo y dejar inservible el plan.
      if (previas.length >= ACCIONES_POR_RIESGO_MAX) throw new ConflictoError('tope_de_acciones');
      const ahora = this.reloj();
      for (let intento = 0; intento < INTENTOS_NUMERO; intento++) {
        const accion = armar(await c.acciones.siguienteNumero(riesgoId));
        if (!(await c.acciones.crear(accion, usuarioId, ahora))) continue;
        await c.bitacora.registrar({ empresaId, actor: { tipo: 'usuario', usuarioId }, accion: 'accion.creada', resultado: 'ok', objeto: objetoDeAccion(riesgo.codigo, accion.numero) });
        await registrarDevolucionDelPlan(c, this.hash, riesgo, previas, conAccion(previas, accion), usuarioId);
        return aDtoAccion(accion, riesgo.codigo, hoyEnEcuador(ahora));
      }
      throw new ConflictoError('codigo_repetido');
    });
  }
}

export interface CambiosAccionEntrada {
  readonly descripcion?: string;
  readonly tipo?: TipoAccion;
  readonly responsableId?: string;
  readonly fechaObjetivo?: string;
  /** Ausente = se conserva; `null` = se quita. */
  readonly controlId?: string | null;
}

/** Cambia el contenido de una acción que no está cancelada (solo administradores). Concurrencia optimista por versión. */
export class CambiarAccionUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly reloj: Reloj,
    private readonly hash: FuncionHuella,
  ) {}

  async ejecutar(entrada: CambiosAccionEntrada & { empresaId: string; usuarioId: string; id: string; versionEsperada?: number }): Promise<AccionDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
    const id = validarUuid(entrada.id, 'id');
    const esperada = versionEsperada(entrada.versionEsperada);
    return this.unidad.ejecutar(empresaId, async (c) => {
      const previo = await c.acciones.obtener(id);
      if (!previo) throw new EntradaNoEncontradaError();
      if (previo.version !== esperada) throw new ConflictoDeVersionError();
      let nueva: AccionTratamiento;
      try {
        nueva = previo.conCambios({
          ...(entrada.descripcion !== undefined ? { descripcion: entrada.descripcion } : {}),
          ...(entrada.tipo !== undefined ? { tipo: entrada.tipo } : {}),
          ...(entrada.responsableId !== undefined ? { responsableId: entrada.responsableId } : {}),
          ...(entrada.fechaObjetivo !== undefined ? { fechaObjetivo: entrada.fechaObjetivo } : {}),
          ...(entrada.controlId !== undefined ? { controlId: entrada.controlId } : {}),
        });
      } catch (e) {
        return traducir(e);
      }
      const riesgo = (await c.riesgos.obtener(previo.riesgoId)) as Riesgo;
      const ahora = this.reloj();
      // Sin cambios no hay escritura, versión nueva ni hecho de bitácora.
      if (nueva === previo) return aDtoAccion(previo, riesgo.codigo, hoyEnEcuador(ahora));
      // Solo se exige «activa» a la persona NUEVA: quien ya era responsable y luego se dio de baja no impide corregir otros datos.
      if (nueva.responsableId !== previo.responsableId) await exigirResponsableActivo(c, nueva.responsableId);
      if (nueva.controlId !== null && nueva.controlId !== previo.controlId) await exigirControlVigente(c, nueva.controlId);
      const antes = await c.acciones.listarDeRiesgo(previo.riesgoId);
      if (!(await c.acciones.actualizar(nueva, usuarioId, ahora, previo.version))) throw new ConflictoDeVersionError();
      await c.bitacora.registrar({ empresaId, actor: { tipo: 'usuario', usuarioId }, accion: 'accion.cambiada', resultado: 'ok', objeto: objetoDeAccion(riesgo.codigo, nueva.numero) });
      await registrarDevolucionDelPlan(c, this.hash, riesgo, antes, conAccion(antes, nueva), usuarioId);
      return aDtoAccion(nueva, riesgo.codigo, hoyEnEcuador(ahora));
    });
  }
}

/**
 * ¿Figura el control como implementado? Sí si cubre al menos una entrada de las normas y TODAS las que cubre están evaluadas «cumple».
 * Es derivado de la evaluación del diagnóstico: el producto no lo cambia ni lo decide por su cuenta.
 */
const controlImplementado = async (c: ContextoCertificacion, controlId: string): Promise<boolean> => {
  const mapeos = (await c.mapeos.listar()).filter((m) => m.controlId === controlId);
  if (mapeos.length === 0) return false;
  const estadoDe = new Map((await c.evaluaciones.listar()).map((e) => [e.clave, e.estado]));
  return mapeos.every((m) => estadoDe.get(m.claveEntrada) === 'cumple');
};

export interface CambioEstadoEntrada {
  readonly estado: EstadoAccion;
  /** Solo al pasar a «hecha»; por omisión, hoy. */
  readonly fechaReal?: string | null;
  /** Ausente = se conserva; vacía = se quita. */
  readonly nota?: string | null;
}

/**
 * Cambia el estado, la nota y la fecha real de una acción: lo único que puede tocar la PERSONA RESPONSABLE (permiso por objeto, ADR 038
 * punto 7, Q5). Quien administra riesgos puede hacerlo con cualquier acción y además cancelar o reactivar; las demás personas, solo con las
 * suyas y con el permiso `acciones.estado`. Que la acción sea de la persona se decide AQUÍ, en el caso de uso, no en la base (migrará a
 * tuplas de OpenFGA, ADR 029). El avance no devuelve a borrador un plan aprobado; cancelar o reactivar sí.
 */
export class CambiarEstadoAccionUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly reloj: Reloj,
    private readonly hash: FuncionHuella,
  ) {}

  async ejecutar(entrada: CambioEstadoEntrada & { empresaId: string; usuarioId: string; id: string; versionEsperada?: number }): Promise<AccionConAvisosDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    const gestiona = await this.autorizacion.puede(usuarioId, 'riesgos.gestionar', empresaId);
    if (!gestiona) await exigirPermiso(this.autorizacion, usuarioId, 'acciones.estado', empresaId);
    const id = validarUuid(entrada.id, 'id');
    const esperada = versionEsperada(entrada.versionEsperada);
    if (!(ESTADOS_ACCION as readonly unknown[]).includes(entrada.estado)) throw new ParametroInvalidoError('estado');
    if (entrada.fechaReal != null && !fechaValida(entrada.fechaReal)) throw new ParametroInvalidoError('fechaReal');
    return this.unidad.ejecutar(empresaId, async (c) => {
      const previo = await c.acciones.obtener(id);
      if (!previo) throw new EntradaNoEncontradaError();
      if (!gestiona) {
        if (previo.responsableId !== usuarioId) throw new SinPermisoError('acciones.estado');
        if (entrada.estado === 'cancelada') throw new SinPermisoError('riesgos.gestionar');
      }
      if (previo.version !== esperada) throw new ConflictoDeVersionError();
      const ahora = this.reloj();
      const hoy = hoyEnEcuador(ahora);
      const cambio = { estado: entrada.estado, ...(entrada.fechaReal !== undefined ? { fechaReal: entrada.fechaReal } : {}), ...(entrada.nota !== undefined ? { nota: entrada.nota } : {}) };
      let nueva: AccionTratamiento;
      try {
        nueva = gestiona ? previo.cambiarEstado(cambio, hoy) : previo.cambiarEstadoPorResponsable(cambio, hoy);
      } catch (e) {
        return traducir(e);
      }
      const riesgo = (await c.riesgos.obtener(previo.riesgoId)) as Riesgo;
      if (nueva === previo) return { accion: aDtoAccion(previo, riesgo.codigo, hoy), avisos: [] };
      const antes = await c.acciones.listarDeRiesgo(previo.riesgoId);
      if (!(await c.acciones.actualizar(nueva, usuarioId, ahora, previo.version))) throw new ConflictoDeVersionError();
      await c.bitacora.registrar({
        empresaId,
        actor: { tipo: 'usuario', usuarioId },
        accion: 'accion.estado_cambiado',
        resultado: 'ok',
        objeto: objetoDeAccion(riesgo.codigo, nueva.numero),
        despues: { estado: nueva.estado },
      });
      await registrarDevolucionDelPlan(c, this.hash, riesgo, antes, conAccion(antes, nueva), usuarioId);
      const avisos: AvisoAccion[] = [];
      if (nueva.estado === 'hecha' && previo.estado !== 'hecha' && nueva.controlId !== null && !(await controlImplementado(c, nueva.controlId))) avisos.push('control_no_implementado');
      return { accion: aDtoAccion(nueva, riesgo.codigo, hoy), avisos };
    });
  }
}

/** Registra la verificación de la eficacia de una acción hecha, con su fecha y una nota breve (solo administradores). No cambia el plan. */
export class VerificarEficaciaAccionUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; id: string; versionEsperada?: number; fecha: string; nota: string }): Promise<AccionDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
    const id = validarUuid(entrada.id, 'id');
    const esperada = versionEsperada(entrada.versionEsperada);
    if (!fechaValida(entrada.fecha)) throw new ParametroInvalidoError('fecha');
    return this.unidad.ejecutar(empresaId, async (c) => {
      const previo = await c.acciones.obtener(id);
      if (!previo) throw new EntradaNoEncontradaError();
      if (previo.version !== esperada) throw new ConflictoDeVersionError();
      const ahora = this.reloj();
      const hoy = hoyEnEcuador(ahora);
      let nueva: AccionTratamiento;
      try {
        nueva = previo.verificarEficacia({ fecha: entrada.fecha, nota: entrada.nota }, hoy);
      } catch (e) {
        if (e instanceof ErrorCertificacion && e.campo === 'accion') throw new ConflictoError(e.motivos[0] ?? 'accion');
        return traducir(e);
      }
      const riesgo = (await c.riesgos.obtener(previo.riesgoId)) as Riesgo;
      if (!(await c.acciones.actualizar(nueva, usuarioId, ahora, previo.version))) throw new ConflictoDeVersionError();
      await c.bitacora.registrar({ empresaId, actor: { tipo: 'usuario', usuarioId }, accion: 'accion.verificada', resultado: 'ok', objeto: objetoDeAccion(riesgo.codigo, nueva.numero) });
      return aDtoAccion(nueva, riesgo.codigo, hoy);
    });
  }
}

export interface FiltroAcciones {
  readonly riesgoId?: string;
  readonly responsableId?: string;
  readonly estado?: EstadoAccion;
  /** Solo las vencidas. */
  readonly vencidas?: boolean;
}

/** Lista las acciones de la empresa, con filtros (administrador y colaborador consultan). Ordenadas por código del riesgo y número. */
export class ListarAccionesUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj) {}

  async ejecutar(entrada: FiltroAcciones & { empresaId: string; usuarioId: string }): Promise<readonly AccionDto[]> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.ver', empresaId);
    const riesgoId = entrada.riesgoId === undefined ? undefined : validarUuid(entrada.riesgoId, 'riesgoId');
    const responsableId = entrada.responsableId === undefined ? undefined : validarUuid(entrada.responsableId, 'responsableId');
    if (entrada.estado !== undefined && !(ESTADOS_ACCION as readonly unknown[]).includes(entrada.estado)) throw new ParametroInvalidoError('estado');
    if (entrada.vencidas !== undefined && typeof entrada.vencidas !== 'boolean') throw new ParametroInvalidoError('vencidas');
    const hoy = hoyEnEcuador(this.reloj());
    return this.unidad.ejecutar(empresaId, async (c) => {
      const codigos = new Map((await c.riesgos.listar()).map((r) => [r.id, r.codigo]));
      return (await c.acciones.listar())
        .filter((a) => (riesgoId === undefined || a.riesgoId === riesgoId) && (responsableId === undefined || a.responsableId === responsableId))
        .filter((a) => (entrada.estado === undefined || a.estado === entrada.estado) && (entrada.vencidas !== true || a.vencida(hoy)))
        .map((a) => aDtoAccion(a, codigos.get(a.riesgoId) ?? '', hoy))
        .sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }));
    });
  }
}
