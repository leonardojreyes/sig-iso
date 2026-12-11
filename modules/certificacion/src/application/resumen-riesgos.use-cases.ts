import { analisisVigenteDe, superaNivelAceptacion, ultimoResidual, type EstadoAceptacion } from '../domain/aceptacion.js';
import type { AccionTratamiento } from '../domain/accion-tratamiento.js';
import { calcularNivel, type NivelRiesgo, type Riesgo } from '../domain/riesgo.js';
import type { EvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import { estadoDeRevisionRiesgo, proximaRevisionPorOmision } from '../domain/evaluacion-riesgo.js';
import { hoyEnEcuador, fechaValida } from '../domain/fechas.js';
import { estadoDelPlan, type AprobacionPlan, type FuncionHuella } from '../domain/plan.js';
import type { AutorizacionPort } from './autorizacion.port.js';
import { ACEPTACION_VIGENTE } from './copia-ampliada.js';
import { estadosDeAceptacionPorRiesgo } from './estado-aceptacion.js';
import type { FilaAceptacion } from './aceptacion.port.js';
import { exigirPermiso, identificar } from './comunes.js';
import type { ContextoCertificacion, Reloj } from './contexto.js';
import { ParametroInvalidoError } from './errores.js';
import type { UnidadDeTrabajoPort } from './unidad-de-trabajo.port.js';
import { sinTratamientoDe } from './riesgos.use-cases.js';

type Unidad = UnidadDeTrabajoPort<ContextoCertificacion>;

const NIVELES: readonly NivelRiesgo[] = ['bajo', 'medio', 'alto', 'critico'];
const conteoPorNivel = (niveles: readonly NivelRiesgo[]): Record<NivelRiesgo, number> =>
  Object.fromEntries(NIVELES.map((n) => [n, niveles.filter((x) => x === n).length])) as Record<NivelRiesgo, number>;

/** Lo que el resumen consulta, todo leído en la misma unidad de trabajo. */
export interface EntradaResumen {
  readonly hoy: string;
  /** Fecha de corte AAAA-MM-DD para «cambios desde el corte», o nula. */
  readonly corte: string | null;
  readonly riesgos: readonly Riesgo[];
  readonly evaluaciones: readonly EvaluacionRiesgo[];
  readonly acciones: readonly AccionTratamiento[];
  readonly aceptaciones: readonly FilaAceptacion[];
  readonly planes: ReadonlyMap<string, readonly AprobacionPlan[]>;
  readonly nivelAceptacion: NivelRiesgo | null;
  /** Controles vigentes más tratamientos previstos, por riesgo. */
  readonly tratamientoPorRiesgo: ReadonlyMap<string, number>;
  /** Fecha de la última evaluación de cada riesgo (para la revisión por omisión). */
  readonly ultimas: ReadonlyMap<string, Date>;
  readonly huella: FuncionHuella;
}

/** El resumen de la gestión de riesgos para la revisión por la dirección (H6.6). Solo cuenta riesgos vigentes. */
export interface ResumenRiesgosDto {
  readonly corte: string | null;
  readonly vigentes: number;
  /** Distribución por nivel (bajo, medio, alto, crítico) del análisis inicial y del residual. */
  readonly nivelInicial: Record<NivelRiesgo, number>;
  readonly nivelResidual: Record<NivelRiesgo, number>;
  /** Residual por encima del nivel de aceptación de la empresa (0 si la empresa no tiene nivel de aceptación). */
  readonly sobreNivelAceptacion: number;
  readonly sinAceptacionVigente: number;
  readonly aceptacionesExcepcionales: number;
  readonly planesSinAprobar: number;
  readonly sinTratamiento: number;
  readonly acciones: {
    readonly pendientes: number;
    readonly enCurso: number;
    readonly hechas: number;
    readonly canceladas: number;
    readonly vencidas: number;
    /** Hechas sin verificación de la eficacia. */
    readonly sinVerificacion: number;
  };
  readonly revisionesVencidas: number;
  /** Solo si hay corte: evaluaciones nuevas y acciones cerradas desde esa fecha. */
  readonly desdeCorte: { readonly evaluacionesNuevas: number; readonly accionesCerradas: number } | null;
}

const porRiesgo = <T extends { readonly riesgoId: string }>(filas: readonly T[]): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const f of filas) m.set(f.riesgoId, [...(m.get(f.riesgoId) ?? []), f]);
  return m;
};

/** Función pura: el mismo resumen para la misma entrada. */
export const calcularResumen = (e: EntradaResumen): ResumenRiesgosDto => {
  const vigentes = e.riesgos.filter((r) => r.vigente);
  const evalPorRiesgo = porRiesgo(e.evaluaciones);
  const accPorRiesgo = porRiesgo(e.acciones);
  const estados = estadosDeAceptacionPorRiesgo(vigentes, e.nivelAceptacion, e.evaluaciones, e.acciones, e.aceptaciones, e.hoy);

  const inicial: NivelRiesgo[] = [];
  const residual: NivelRiesgo[] = [];
  let sobre = 0;
  let sinAceptacion = 0;
  let excepcionales = 0;
  let planes = 0;
  let sinTratamiento = 0;
  let revisiones = 0;
  const acciones = { pendientes: 0, enCurso: 0, hechas: 0, canceladas: 0, vencidas: 0, sinVerificacion: 0 };

  for (const r of vigentes) {
    const historial = evalPorRiesgo.get(r.id) ?? [];
    const analisis = analisisVigenteDe(historial);
    if (analisis) inicial.push(calcularNivel(analisis.probabilidad, analisis.impacto).nivel);
    const res = ultimoResidual(historial);
    if (res) {
      const nivelRes = calcularNivel(res.probabilidad, res.impacto).nivel;
      residual.push(nivelRes);
      if (e.nivelAceptacion !== null && superaNivelAceptacion(nivelRes, e.nivelAceptacion)) sobre += 1;
    }

    const estado: EstadoAceptacion = estados.get(r.id) ?? 'sin_evaluar';
    if (!ACEPTACION_VIGENTE.has(estado)) sinAceptacion += 1;
    if (estado === 'excepcional') excepcionales += 1;

    if (
      r.decision !== 'retener' &&
      estadoDelPlan(r, accPorRiesgo.get(r.id) ?? [], e.planes.get(r.id) ?? [], e.huella).estado === 'borrador'
    )
      planes += 1;

    const activas = (accPorRiesgo.get(r.id) ?? []).filter((a) => a.estado !== 'cancelada').length;
    if (sinTratamientoDe(r.decision, e.tratamientoPorRiesgo.get(r.id) ?? 0, 0, activas)) sinTratamiento += 1;

    const proxima = r.proximaRevision ?? (e.ultimas.has(r.id) ? proximaRevisionPorOmision(hoyEnEcuador(e.ultimas.get(r.id)!)) : null);
    if (estadoDeRevisionRiesgo(proxima, e.hoy) === 'vencida') revisiones += 1;
  }

  // Las acciones cuentan solo de riesgos vigentes.
  const idsVigentes = new Set(vigentes.map((r) => r.id));
  for (const a of e.acciones) {
    if (!idsVigentes.has(a.riesgoId)) continue;
    if (a.estado === 'pendiente') acciones.pendientes += 1;
    else if (a.estado === 'en_curso') acciones.enCurso += 1;
    else if (a.estado === 'hecha') acciones.hechas += 1;
    else acciones.canceladas += 1;
    if ((a.estado === 'pendiente' || a.estado === 'en_curso') && a.fechaObjetivo < e.hoy) acciones.vencidas += 1;
    if (a.estado === 'hecha' && a.verificacion === null) acciones.sinVerificacion += 1;
  }

  const desdeCorte =
    e.corte === null
      ? null
      : {
          evaluacionesNuevas: e.evaluaciones.filter((x) => idsVigentes.has(x.riesgoId) && hoyEnEcuador(x.creadoEn) >= e.corte!).length,
          accionesCerradas: e.acciones.filter((a) => idsVigentes.has(a.riesgoId) && a.fechaReal !== null && a.fechaReal >= e.corte!).length,
        };

  return {
    corte: e.corte,
    vigentes: vigentes.length,
    nivelInicial: conteoPorNivel(inicial),
    nivelResidual: conteoPorNivel(residual),
    sobreNivelAceptacion: sobre,
    sinAceptacionVigente: sinAceptacion,
    aceptacionesExcepcionales: excepcionales,
    planesSinAprobar: planes,
    sinTratamiento,
    acciones,
    revisionesVencidas: revisiones,
    desdeCorte,
  };
};

/** Un corte válido es una fecha AAAA-MM-DD; sin corte, nulo. */
const leerCorte = (corte: string | null | undefined): string | null => {
  if (corte === undefined || corte === null) return null;
  if (!fechaValida(corte)) throw new ParametroInvalidoError('desde');
  return corte;
};

export class ResumenRiesgosUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly reloj: Reloj,
    private readonly huella: FuncionHuella,
  ) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; desde?: string | null }): Promise<ResumenRiesgosDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.ver', empresaId);
    const corte = leerCorte(entrada.desde);
    const hoy = hoyEnEcuador(this.reloj());
    return this.unidad.ejecutar(empresaId, async (c) => {
      const riesgos = await c.riesgos.listar();
      const vinculosControl = await c.vinculosRiesgo.listarControles();
      const vinculosEntrada = await c.vinculosRiesgo.listarEntradas();
      const controles = await c.controles.listar();
      const vigentesControl = new Set(controles.filter((x) => x.vigente).map((x) => x.id));
      const tratamientoPorRiesgo = new Map<string, number>();
      for (const v of vinculosControl)
        if (vigentesControl.has(v.controlId)) tratamientoPorRiesgo.set(v.riesgoId, (tratamientoPorRiesgo.get(v.riesgoId) ?? 0) + 1);
      for (const v of vinculosEntrada) tratamientoPorRiesgo.set(v.riesgoId, (tratamientoPorRiesgo.get(v.riesgoId) ?? 0) + 1);
      const planes = new Map(await Promise.all(riesgos.map(async (r) => [r.id, await c.planes.listarDeRiesgo(r.id)] as const)));
      return calcularResumen({
        hoy,
        corte,
        riesgos,
        evaluaciones: await c.evaluacionesRiesgo.listarDeEmpresa(),
        acciones: await c.acciones.listar(),
        aceptaciones: await c.aceptaciones.listarDeEmpresa(),
        planes,
        nivelAceptacion: (await c.criterios.vigente())?.nivelAceptacion ?? null,
        tratamientoPorRiesgo,
        ultimas: await c.evaluacionesRiesgo.ultimasFechas(),
        huella: this.huella,
      });
    });
  }
}
