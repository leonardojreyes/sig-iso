import { crearEmpresaId } from '@sig/tenancy';
import { EvaluacionRiesgo, proximaRevisionPorOmision, type MotivoRevaluacion, type TipoEvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import { ErrorCertificacion } from '../domain/errores.js';
import { hoyEnEcuador } from '../domain/fechas.js';
import type { NivelRiesgo, Riesgo } from '../domain/riesgo.js';
import type { AutorizacionPort } from './autorizacion.port.js';
import { exigirPermiso, identificar, objetoDeEvaluacion, validarUuid } from './comunes.js';
import type { NuevoId } from './controles.use-cases.js';
import type { ContextoCertificacion, Reloj } from './contexto.js';
import { ConflictoDeVersionError, ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError } from './errores.js';
import { aDtoRiesgo, type RiesgoDto } from './riesgos.use-cases.js';
import type { UnidadDeTrabajoPort } from './unidad-de-trabajo.port.js';

type Unidad = UnidadDeTrabajoPort<ContextoCertificacion>;

/** Tope de evaluaciones por riesgo (el contrato lo declara con `maxItems`): el historial no se borra ni se pagina. */
export const TOPE_EVALUACIONES = 500;

/** Una evaluación del historial de un riesgo. Lleva la nota (texto de la empresa), que NUNCA va a la bitácora. */
export interface EvaluacionRiesgoDto {
  readonly id: string;
  readonly numero: number;
  readonly tipo: TipoEvaluacionRiesgo;
  readonly probabilidad: number;
  readonly impacto: number;
  readonly puntaje: number;
  readonly nivel: NivelRiesgo;
  readonly motivo: MotivoRevaluacion | null;
  readonly nota: string | null;
  /** Versión de criterios con que se evaluó; nulo = escala «por omisión» de la herramienta. */
  readonly criteriosVersion: number | null;
  /** Inicial que creó la migración 0028 para un riesgo anterior (su inicial original no se conserva). */
  readonly migrada: boolean;
  readonly creadoPor: string;
  readonly creadoEn: string;
}

export const aDtoEvaluacionRiesgo = (e: EvaluacionRiesgo): EvaluacionRiesgoDto => ({
  id: e.id,
  numero: e.numero,
  tipo: e.tipo,
  probabilidad: e.probabilidad,
  impacto: e.impacto,
  puntaje: e.puntaje,
  nivel: e.nivel,
  motivo: e.motivo,
  nota: e.nota,
  criteriosVersion: e.criteriosVersion,
  migrada: e.migrada,
  creadoPor: e.creadoPor,
  creadoEn: e.creadoEn.toISOString(),
});

/** Lo que devuelven revaluar y revisar: el riesgo ya con su análisis vigente, la evaluación nueva y la fecha de la próxima revisión. */
export interface RiesgoEvaluadoDto {
  readonly riesgo: RiesgoDto;
  readonly evaluacion: EvaluacionRiesgoDto;
  readonly proximaRevision: string;
}

const versionEsperada = (v: unknown): number => {
  const n = v ?? 0;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) throw new ParametroInvalidoError('versionEsperada');
  return n;
};

const traducir = (e: unknown): never => {
  if (e instanceof ErrorCertificacion) throw new ParametroInvalidoError(e.campo);
  throw e;
};

/** Fecha de la próxima revisión: la indicada o, por omisión, un año después de hoy (fecha de Ecuador). */
const proximaRevision = (indicada: string | null | undefined, ahora: Date): string => {
  if (indicada === undefined || indicada === null) return proximaRevisionPorOmision(hoyEnEcuador(ahora));
  return indicada;
};

interface EntradaEvaluar {
  readonly empresaId: string;
  readonly usuarioId: string;
  readonly id: string;
  readonly versionEsperada?: number;
  readonly nota?: string | null;
  /** Ausente = un año después de hoy: evaluar o revisar reinicia la fecha. */
  readonly proximaRevision?: string | null;
}

/**
 * Cuerpo común de revaluar y revisar: la evaluación nueva, el análisis vigente en el riesgo y el hecho de bitácora van en UNA transacción.
 * `construir` arma la evaluación a partir del historial y del riesgo; los valores del análisis salen de ELLA, no del riesgo.
 */
const evaluar = async (
  unidad: Unidad,
  autorizacion: AutorizacionPort,
  reloj: Reloj,
  entrada: EntradaEvaluar,
  construir: (historial: readonly EvaluacionRiesgo[], c: ContextoCertificacion, ahora: Date, usuarioId: string, empresaId: ReturnType<typeof identificar>['empresaId']) => Promise<EvaluacionRiesgo>,
): Promise<RiesgoEvaluadoDto> => {
  const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
  await exigirPermiso(autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
  const id = validarUuid(entrada.id, 'id');
  const esperada = versionEsperada(entrada.versionEsperada);
  return unidad.ejecutar(empresaId, async (c) => {
    const previo = await c.riesgos.obtener(id);
    if (!previo) throw new EntradaNoEncontradaError();
    if (previo.version !== esperada) throw new ConflictoDeVersionError();
    if (!previo.vigente) throw new ConflictoError('retirado');
    const historial = await c.evaluacionesRiesgo.listar(previo.id);
    if (historial.length === 0) throw new ConflictoError('sin_historial');
    if (historial.length >= TOPE_EVALUACIONES) throw new ConflictoError('tope_de_evaluaciones');
    const ahora = reloj();
    let evaluacion: EvaluacionRiesgo;
    let nuevo: Riesgo;
    try {
      evaluacion = await construir(historial, c, ahora, usuarioId, empresaId);
      nuevo = previo.conEvaluacion({ probabilidad: evaluacion.probabilidad, impacto: evaluacion.impacto, proximaRevision: proximaRevision(entrada.proximaRevision, ahora) });
    } catch (e) {
      return traducir(e);
    }
    if (!(await c.evaluacionesRiesgo.agregar(evaluacion))) throw new ConflictoError('evaluacion_repetida');
    // Siempre se escribe el riesgo (sube la versión): si otra persona lo cambió o lo retiró en medio, se revierte también la evaluación.
    if (!(await c.riesgos.actualizar(nuevo, usuarioId, ahora, previo.version))) throw new ConflictoDeVersionError();
    await c.bitacora.registrar({
      empresaId,
      actor: { tipo: 'usuario', usuarioId },
      accion: 'evaluacion.registrada',
      resultado: 'ok',
      objeto: objetoDeEvaluacion(nuevo.codigo, evaluacion.numero),
      despues: evaluacion.motivo === null ? { tipo: evaluacion.tipo } : { tipo: evaluacion.tipo, motivo: evaluacion.motivo },
    });
    return { riesgo: aDtoRiesgo(nuevo), evaluacion: aDtoEvaluacionRiesgo(evaluacion), proximaRevision: nuevo.proximaRevision as string };
  });
};

/**
 * Revalúa un riesgo vigente con otra probabilidad e impacto y un motivo de la lista cerrada (solo administradores). El análisis vigente
 * del riesgo pasa a ser el de la evaluación nueva. Concurrencia optimista por versión del riesgo: la segunda persona recibe 409.
 */
export class RevaluarRiesgoUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj, private readonly nuevoId: NuevoId) {}

  ejecutar(entrada: EntradaEvaluar & { probabilidad: number; impacto: number; motivo: MotivoRevaluacion }): Promise<RiesgoEvaluadoDto> {
    return evaluar(this.unidad, this.autorizacion, this.reloj, entrada, async (historial, c, ahora, usuarioId, empresaId) =>
      EvaluacionRiesgo.revaluar(historial, {
        id: this.nuevoId(),
        empresaId,
        creadoPor: usuarioId,
        creadoEn: ahora,
        probabilidad: entrada.probabilidad,
        impacto: entrada.impacto,
        motivo: entrada.motivo,
        nota: entrada.nota,
        criteriosVersion: (await c.criterios.vigente())?.version ?? null,
      }),
    );
  }
}

/** Registra que se revisó el riesgo SIN cambiar su análisis: queda quién revisó y cuándo, y se reinicia la próxima revisión. */
export class RevisarRiesgoUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj, private readonly nuevoId: NuevoId) {}

  ejecutar(entrada: EntradaEvaluar): Promise<RiesgoEvaluadoDto> {
    return evaluar(this.unidad, this.autorizacion, this.reloj, entrada, async (historial, _c, ahora, usuarioId, empresaId) =>
      EvaluacionRiesgo.revisar(historial, { id: this.nuevoId(), empresaId, creadoPor: usuarioId, creadoEn: ahora, nota: entrada.nota }),
    );
  }
}

/** El historial de evaluaciones de un riesgo, de la primera a la última (administrador y colaborador consultan). Uno ajeno es 404. */
export class ListarEvaluacionesRiesgoUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; id: string }): Promise<readonly EvaluacionRiesgoDto[]> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.ver', empresaId);
    const id = validarUuid(entrada.id, 'id');
    const historial = await this.unidad.ejecutar(empresaId, async (c) => ((await c.riesgos.obtener(id)) ? c.evaluacionesRiesgo.listar(id) : null));
    if (historial === null) throw new EntradaNoEncontradaError();
    return historial.map(aDtoEvaluacionRiesgo);
  }
}

/**
 * Deja en la bitácora un hecho `evaluacion.migrada` (actor «sistema») por cada evaluación inicial que creó la migración 0028 y que aún no
 * lo tiene. Una migración no puede escribir en la bitácora encadenada, así que se hace aquí; repetirlo no duplica.
 */
export class RegistrarEvaluacionesMigradasUseCase {
  constructor(private readonly unidad: Unidad) {}

  async ejecutar(entrada: { empresaId: string }): Promise<{ readonly registradas: number }> {
    const empresaId = crearEmpresaId(entrada.empresaId);
    return this.unidad.ejecutar(empresaId, async (c) => {
      const pendientes = await c.evaluacionesRiesgo.migradasSinHecho();
      for (const p of pendientes)
        await c.bitacora.registrar({ empresaId, actor: { tipo: 'sistema' }, accion: 'evaluacion.migrada', resultado: 'ok', objeto: objetoDeEvaluacion(p.riesgoCodigo, p.numero) });
      return { registradas: pendientes.length };
    });
  }
}

