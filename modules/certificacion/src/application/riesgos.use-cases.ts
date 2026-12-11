import { ErrorCertificacion } from '../domain/errores.js';
import type { EstadoAceptacion } from '../domain/aceptacion.js';
import { estadosDeAceptacionPorRiesgo } from './estado-aceptacion.js';
import { EvaluacionRiesgo, estadoDeRevisionRiesgo, proximaRevisionPorOmision, type EstadoRevisionRiesgo } from '../domain/evaluacion-riesgo.js';
import { hoyEnEcuador } from '../domain/fechas.js';
import type { FuncionHuella } from '../domain/plan.js';
import { codigoDeRiesgo, Riesgo, type DecisionTratamiento, type EstadoRiesgo, type NivelRiesgo } from '../domain/riesgo.js';
import type { AutorizacionPort } from './autorizacion.port.js';
import { exigirPermiso, identificar, objetoDeEvaluacion, validarUuid } from './comunes.js';
import type { CatalogoLecturaPort } from './catalogo-lectura.port.js';
import type { NuevoId } from './controles.use-cases.js';
import type { ContextoCertificacion, Reloj } from './contexto.js';
import { registrarDevolucionDelPlan } from './devolucion-plan.js';
import { ConflictoDeVersionError, ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError } from './errores.js';
import type { UnidadDeTrabajoPort } from './unidad-de-trabajo.port.js';

type Unidad = UnidadDeTrabajoPort<ContextoCertificacion>;

/** Tope de riesgos por respuesta (el contrato lo declarará con `maxItems`). */
export const TOPE_RIESGOS = 500;
/** Intentos de tomar el número siguiente si otra persona crea un riesgo a la vez. */
const INTENTOS_NUMERO = 5;

export interface RiesgoDto {
  readonly id: string;
  readonly codigo: string;
  readonly titulo: string;
  readonly descripcion: string | null;
  readonly probabilidad: number;
  readonly impacto: number;
  /** Probabilidad × impacto. */
  readonly puntaje: number;
  /** Nivel inicial, calculado (nunca escrito por la persona). */
  readonly nivel: NivelRiesgo;
  readonly decision: DecisionTratamiento;
  readonly responsableId: string | null;
  readonly estado: EstadoRiesgo;
  readonly version: number;
  /** Nulo solo en riesgos anteriores a la migración 0028. */
  readonly escenario: string | null;
  /** La fecha guardada; en la lista y el detalle, la efectiva (ver `conRevision`). */
  readonly proximaRevision: string | null;
  /** Falta el escenario o el responsable. */
  readonly incompleto: boolean;
}

export interface RevisionDeRiesgoDto {
  readonly proximaRevision: string | null;
  readonly estadoRevision: EstadoRevisionRiesgo;
}

/** Fecha efectiva de la próxima revisión (la guardada o un año tras la última evaluación) y su marca, con la fecha de Ecuador. */
const conRevision = (r: Riesgo, ultima: Date | undefined, ahora: Date): RevisionDeRiesgoDto => {
  const proximaRevision = r.proximaRevision ?? (ultima ? proximaRevisionPorOmision(hoyEnEcuador(ultima)) : null);
  return { proximaRevision, estadoRevision: estadoDeRevisionRiesgo(proximaRevision, hoyEnEcuador(ahora)) };
};

export const aDtoRiesgo = (r: Riesgo): RiesgoDto => ({
  id: r.id,
  codigo: r.codigo,
  titulo: r.titulo,
  descripcion: r.descripcion,
  probabilidad: r.probabilidad,
  impacto: r.impacto,
  puntaje: r.puntaje,
  nivel: r.nivel,
  decision: r.decision,
  responsableId: r.responsableId,
  estado: r.estado,
  version: r.version,
  escenario: r.escenario,
  proximaRevision: r.proximaRevision,
  incompleto: r.incompleto,
});

const versionEsperada = (v: unknown): number => {
  const n = v ?? 0;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) throw new ParametroInvalidoError('versionEsperada');
  return n;
};

/** Traduce una violación de regla del dominio: el estado del riesgo es un conflicto, lo demás un parámetro. */
const traducir = (e: unknown): never => {
  if (e instanceof ErrorCertificacion) {
    if (e.motivos.some((m) => m === 'retirado' || m === 'ya_retirado')) throw new ConflictoError(e.motivos[0] as string);
    throw new ParametroInvalidoError(e.campo);
  }
  throw e;
};

export interface DatosRiesgoEntrada {
  readonly titulo: string;
  readonly descripcion?: string | null;
  readonly probabilidad: number;
  readonly impacto: number;
  readonly decision: DecisionTratamiento;
  readonly responsableId?: string | null;
  /** Qué puede pasar y con qué consecuencia; obligatorio en un riesgo nuevo, igual que el responsable (`Riesgo.nuevo`). */
  readonly escenario?: string | null;
  /** Por omisión, un año después de hoy (fecha de Ecuador). */
  readonly proximaRevision?: string | null;
}

/** Crea un riesgo de la empresa (solo administradores). El código «R-001» es correlativo, lo asigna el sistema y no se reutiliza. */
export class CrearRiesgoUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj, private readonly nuevoId: NuevoId) {}

  async ejecutar(entrada: DatosRiesgoEntrada & { empresaId: string; usuarioId: string }): Promise<RiesgoDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
    const id = this.nuevoId();
    const ahora = this.reloj();
    const proximaRevision = entrada.proximaRevision ?? proximaRevisionPorOmision(hoyEnEcuador(ahora));
    // Se valida con un código provisional para responder 400 antes de tocar la base; el definitivo sale del siguiente número.
    const armar = (codigo: string): Riesgo => {
      try {
        return Riesgo.nuevo({ id, empresaId, codigo, titulo: entrada.titulo, descripcion: entrada.descripcion, probabilidad: entrada.probabilidad, impacto: entrada.impacto, decision: entrada.decision, responsableId: entrada.responsableId, escenario: entrada.escenario, proximaRevision });
      } catch (e) {
        return traducir(e);
      }
    };
    armar(codigoDeRiesgo(1));
    return this.unidad.ejecutar(empresaId, async (c) => {
      // El tope se aplica al CREAR (un riesgo no se borra): si no, una empresa podría pasarlo y dejar inservible la lista.
      if ((await c.riesgos.listar()).length >= TOPE_RIESGOS) throw new ConflictoError('tope_de_riesgos');
      for (let intento = 0; intento < INTENTOS_NUMERO; intento++) {
        const riesgo = armar(codigoDeRiesgo(await c.riesgos.siguienteNumero()));
        if (!(await c.riesgos.crear(riesgo, usuarioId, ahora))) continue;
        // El análisis inicial es la evaluación 1 del historial; el riesgo guarda el análisis vigente, que hoy es ese.
        const inicial = EvaluacionRiesgo.inicial({ id: this.nuevoId(), empresaId, riesgoId: riesgo.id, creadoPor: usuarioId, creadoEn: ahora, probabilidad: riesgo.probabilidad, impacto: riesgo.impacto, criteriosVersion: (await c.criterios.vigente())?.version ?? null });
        await c.evaluacionesRiesgo.agregar(inicial);
        await c.bitacora.registrar({ empresaId, actor: { tipo: 'usuario', usuarioId }, accion: 'riesgo.creado', resultado: 'ok', objeto: `riesgo:${riesgo.codigo}` });
        await c.bitacora.registrar({ empresaId, actor: { tipo: 'usuario', usuarioId }, accion: 'evaluacion.registrada', resultado: 'ok', objeto: objetoDeEvaluacion(riesgo.codigo, inicial.numero), despues: { tipo: 'inicial' } });
        return aDtoRiesgo(riesgo);
      }
      throw new ConflictoError('codigo_repetido');
    });
  }
}

/** La probabilidad y el impacto ya NO se cambian aquí: se revalúa (`RevaluarRiesgoUseCase`), y queda el historial (ADR 038). */
export interface CambiosRiesgoEntrada {
  readonly titulo?: string;
  readonly descripcion?: string | null;
  readonly decision?: DecisionTratamiento;
  readonly responsableId?: string | null;
  readonly escenario?: string | null;
  readonly proximaRevision?: string | null;
}

/** Cambia un riesgo vigente (solo administradores). Concurrencia optimista por versión: la segunda persona recibe 409. */
export class CambiarRiesgoUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj, private readonly hash: FuncionHuella) {}

  async ejecutar(entrada: CambiosRiesgoEntrada & { empresaId: string; usuarioId: string; id: string; versionEsperada?: number }): Promise<RiesgoDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
    const id = validarUuid(entrada.id, 'id');
    // Cambio incompatible del contrato: quien aún mande probabilidad o impacto recibe 400 en vez de que se ignoren en silencio.
    if ('probabilidad' in entrada || 'impacto' in entrada) throw new ParametroInvalidoError('probabilidad');
    const esperada = versionEsperada(entrada.versionEsperada);
    return this.unidad.ejecutar(empresaId, async (c) => {
      const previo = await c.riesgos.obtener(id);
      if (!previo) throw new EntradaNoEncontradaError();
      if (previo.version !== esperada) throw new ConflictoDeVersionError();
      let nuevo: Riesgo;
      try {
        nuevo = previo.conCambios({
          ...(entrada.titulo !== undefined ? { titulo: entrada.titulo } : {}),
          ...(entrada.descripcion !== undefined ? { descripcion: entrada.descripcion } : {}),
          ...(entrada.decision !== undefined ? { decision: entrada.decision } : {}),
          ...(entrada.responsableId !== undefined ? { responsableId: entrada.responsableId } : {}),
          ...(entrada.escenario !== undefined ? { escenario: entrada.escenario } : {}),
          ...(entrada.proximaRevision !== undefined ? { proximaRevision: entrada.proximaRevision } : {}),
        });
      } catch (e) {
        return traducir(e);
      }
      // Sin cambios no hay escritura, versión nueva ni hecho de bitácora.
      if (nuevo === previo) return aDtoRiesgo(previo);
      if (!(await c.riesgos.actualizar(nuevo, usuarioId, this.reloj(), previo.version))) throw new ConflictoDeVersionError();
      await c.bitacora.registrar({ empresaId, actor: { tipo: 'usuario', usuarioId }, accion: 'riesgo.cambiado', resultado: 'ok', objeto: `riesgo:${nuevo.codigo}`,
        // Solo QUÉ campos cambiaron, nunca los valores.
        despues: { titulo_cambiado: nuevo.titulo !== previo.titulo, descripcion_cambiada: nuevo.descripcion !== previo.descripcion, decision_cambiada: nuevo.decision !== previo.decision, responsable_cambiado: nuevo.responsableId !== previo.responsableId, escenario_cambiado: nuevo.escenario !== previo.escenario, proxima_revision_cambiada: nuevo.proximaRevision !== previo.proximaRevision } });
      // Cambiar la decisión o el responsable del riesgo invalida la aprobación del plan: queda el rastro, en la misma transacción.
      const acciones = await c.acciones.listarDeRiesgo(previo.id);
      await registrarDevolucionDelPlan(c, this.hash, { riesgo: previo, acciones }, { riesgo: nuevo, acciones }, usuarioId);
      return aDtoRiesgo(nuevo);
    });
  }
}

/**
 * Retira un riesgo (solo administradores): no se borra, conserva su historia y deja de contarse como vigente. El aviso previo de los
 * controles que quedarían sin motivo lo calcula `efectoDeRetirarRiesgo` (dominio) y lo ofrece el caso de uso de motivos.
 */
export class RetirarRiesgoUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; id: string; versionEsperada?: number }): Promise<RiesgoDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
    const id = validarUuid(entrada.id, 'id');
    const esperada = versionEsperada(entrada.versionEsperada);
    return this.unidad.ejecutar(empresaId, async (c) => {
      const previo = await c.riesgos.obtener(id);
      if (!previo) throw new EntradaNoEncontradaError();
      if (previo.version !== esperada) throw new ConflictoDeVersionError();
      let retirado: Riesgo;
      try {
        retirado = previo.retirar();
      } catch (e) {
        return traducir(e);
      }
      if (!(await c.riesgos.actualizar(retirado, usuarioId, this.reloj(), previo.version))) throw new ConflictoDeVersionError();
      await c.bitacora.registrar({ empresaId, actor: { tipo: 'usuario', usuarioId }, accion: 'riesgo.retirado', resultado: 'ok', objeto: `riesgo:${retirado.codigo}` });
      return aDtoRiesgo(retirado);
    });
  }
}

/** «Sin tratamiento» (decisión del hito C): un «mitigar» sin controles, sin tratamiento previsto y sin acciones activas se ve como
 *  tratado sin estarlo. Una acción cancelada no cuenta. Única regla, para la lista y para el resumen. */
export const sinTratamientoDe = (decision: DecisionTratamiento, controles: number, previstos: number, accionesActivas: number): boolean =>
  decision === 'mitigar' && controles === 0 && previstos === 0 && accionesActivas === 0;

/** Un riesgo de la lista, con cuánto tratamiento tiene (H2.5). */
export interface RiesgoListadoDto extends RiesgoDto, RevisionDeRiesgoDto {
  /** Estado de la aceptación del residual, calculado hoy (misma regla que el detalle). */
  readonly aceptacion: EstadoAceptacion;
  /** Controles VIGENTES de la empresa que lo tratan. */
  readonly controles: number;
  /** Controles del Anexo A vinculados directo (tratamiento previsto). */
  readonly tratamientosPrevistos: number;
  /** Acciones de tratamiento activas (pendientes, en curso o hechas; no las canceladas). */
  readonly accionesActivas: number;
  /** Decisión «mitigar», vigente, sin controles, sin tratamiento previsto y sin acciones activas (regla de `sinTratamientoDe`). */
  readonly sinTratamiento: boolean;
}

/** Lista los riesgos de la empresa (administrador y colaborador consultan). Por omisión solo los vigentes. */
export class ListarRiesgosUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; incluirRetirados?: boolean }): Promise<readonly RiesgoListadoDto[]> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.ver', empresaId);
    if (entrada.incluirRetirados !== undefined && typeof entrada.incluirRetirados !== 'boolean') throw new ParametroInvalidoError('incluirRetirados');
    const { riesgos, controles, vinculosControl, vinculosEntrada, ultimas, evaluaciones, acciones, aceptaciones, nivelAceptacion } = await this.unidad.ejecutar(empresaId, async (c) => ({
      riesgos: await c.riesgos.listar(),
      evaluaciones: await c.evaluacionesRiesgo.listarDeEmpresa(),
      acciones: await c.acciones.listar(),
      aceptaciones: await c.aceptaciones.listarDeEmpresa(),
      nivelAceptacion: (await c.criterios.vigente())?.nivelAceptacion ?? null,
      controles: await c.controles.listar(),
      vinculosControl: await c.vinculosRiesgo.listarControles(),
      vinculosEntrada: await c.vinculosRiesgo.listarEntradas(),
      ultimas: await c.evaluacionesRiesgo.ultimasFechas(),
    }));
    const ahora = this.reloj();
    const vigentes = new Set(controles.filter((x) => x.vigente).map((x) => x.id));
    const cuenta = (riesgoId: string) => ({
      controles: vinculosControl.filter((v) => v.riesgoId === riesgoId && vigentes.has(v.controlId)).length,
      tratamientosPrevistos: vinculosEntrada.filter((v) => v.riesgoId === riesgoId).length,
      accionesActivas: acciones.filter((a) => a.riesgoId === riesgoId && a.estado !== 'cancelada').length,
    });
    const estados = estadosDeAceptacionPorRiesgo(riesgos, nivelAceptacion, evaluaciones, acciones, aceptaciones, hoyEnEcuador(ahora));
    const filas = riesgos
      .filter((r) => entrada.incluirRetirados === true || r.vigente)
      .map((r): RiesgoListadoDto => {
        const n = cuenta(r.id);
        return { ...aDtoRiesgo(r), ...conRevision(r, ultimas.get(r.id), ahora), ...n, aceptacion: estados.get(r.id) ?? 'sin_evaluar', sinTratamiento: r.vigente && sinTratamientoDe(r.decision, n.controles, n.tratamientosPrevistos, n.accionesActivas) };
      });
    if (filas.length > TOPE_RIESGOS) throw new Error(`El resultado supera el tope de ${TOPE_RIESGOS} riesgos del contrato`);
    return filas;
  }
}

/** Un control de la empresa que trata el riesgo; si ya fue retirado se dice (el vínculo se conserva, avisado). */
export interface ControlDeRiesgoDto {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly estado: 'vigente' | 'retirado';
}
/** Un control del Anexo A vinculado directo. `titulo` es nulo si la entrada ya no está entre las librerías adoptadas. */
export interface TratamientoPrevistoDto {
  readonly libreriaCodigo: string;
  readonly idEstable: string;
  readonly titulo: string | null;
}
/** H2.4: el riesgo con los controles que lo tratan (de la empresa y del Anexo A previstos). */
export interface RiesgoDetalleDto extends RiesgoDto, RevisionDeRiesgoDto {
  readonly controles: readonly ControlDeRiesgoDto[];
  readonly tratamientosPrevistos: readonly TratamientoPrevistoDto[];
}

/** Un riesgo por su identificador, con sus controles. Uno de otra empresa responde igual que uno que no existe (404). */
export class ObtenerRiesgoUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly catalogo: CatalogoLecturaPort, private readonly reloj: Reloj) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; id: string }): Promise<RiesgoDetalleDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.ver', empresaId);
    const id = validarUuid(entrada.id, 'id');
    const datos = await this.unidad.ejecutar(empresaId, async (c) => {
      const riesgo = await c.riesgos.obtener(id);
      if (!riesgo) return null;
      const idsControl = new Set((await c.vinculosRiesgo.listarControles()).filter((v) => v.riesgoId === id).map((v) => v.controlId));
      return {
        riesgo,
        ultima: (await c.evaluacionesRiesgo.ultimasFechas()).get(id),
        controles: (await c.controles.listar()).filter((x) => idsControl.has(x.id)),
        previstos: (await c.vinculosRiesgo.listarEntradas()).filter((v) => v.riesgoId === id),
      };
    });
    if (!datos) throw new EntradaNoEncontradaError();
    const entradas = await this.catalogo.listarEntradasVigentes(empresaId);
    const titulos = new Map(entradas.map((e) => [`${e.libreriaCodigo}|${e.idEstable}`, e.titulo]));
    return {
      ...aDtoRiesgo(datos.riesgo),
      ...conRevision(datos.riesgo, datos.ultima, this.reloj()),
      controles: datos.controles.map((x) => ({ id: x.id, codigo: x.codigo, nombre: x.nombre, estado: x.estado })),
      tratamientosPrevistos: datos.previstos.map((v) => ({ libreriaCodigo: v.libreriaCodigo, idEstable: v.idEstable, titulo: titulos.get(`${v.libreriaCodigo}|${v.idEstable}`) ?? null })),
    };
  }
}
