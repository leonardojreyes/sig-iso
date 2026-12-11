import { analisisVigenteDe, ultimoResidual, type EstadoAceptacion } from '../domain/aceptacion.js';
import type { AccionTratamiento } from '../domain/accion-tratamiento.js';
import type { EvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import { estadoDelPlan, type AprobacionPlan, type FuncionHuella } from '../domain/plan.js';
import { calcularNivel, type DecisionTratamiento, type NivelRiesgo } from '../domain/riesgo.js';
import type { FilaAceptacion } from './aceptacion.port.js';
import { estadosDeAceptacionPorRiesgo } from './estado-aceptacion.js';
import type { AmpliadaRiesgo, ClasificacionCongelada } from './repositorios.port.js';

/** Lo que hace falta para armar la copia ampliada y las advertencias: todo leído en la misma unidad de trabajo. */
export interface EntradaAmpliada {
  readonly hoy: string;
  readonly riesgos: readonly {
    readonly id: string;
    readonly vigente: boolean;
    readonly decision: DecisionTratamiento;
    readonly responsableId: string | null;
  }[];
  readonly evaluaciones: readonly EvaluacionRiesgo[];
  readonly acciones: readonly AccionTratamiento[];
  readonly aceptaciones: readonly FilaAceptacion[];
  readonly nivelAceptacion: NivelRiesgo | null;
  readonly ligas: readonly { readonly riesgoId: string; readonly activoId: string }[];
  readonly clasificacionDeActivo: ReadonlyMap<string, ClasificacionCongelada>;
  readonly planesDeRiesgo: ReadonlyMap<string, readonly AprobacionPlan[]>;
  readonly huella: FuncionHuella;
}

/** Advertencias de la Declaración: avisos que NO bloquean la aprobación. */
export interface AdvertenciasDeclaracion {
  readonly sinAceptacionVigente: number;
  readonly planesSinAprobar: number;
  readonly accionesVencidas: number;
}

const agrupar = <T extends { readonly riesgoId: string }>(filas: readonly T[]): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const f of filas) m.set(f.riesgoId, [...(m.get(f.riesgoId) ?? []), f]);
  return m;
};

export const ACEPTACION_VIGENTE: ReadonlySet<EstadoAceptacion> = new Set(['vigente', 'excepcional', 'no_requiere']);

/** Lo que se congela por cada riesgo vigente: evaluación inicial y residual, aceptación, conteo de acciones, criterios y activos. */
export const armarAmpliada = (e: EntradaAmpliada): ReadonlyMap<string, AmpliadaRiesgo | null> => {
  const vigentes = e.riesgos.filter((r) => r.vigente);
  const estados = estadosDeAceptacionPorRiesgo(vigentes, e.nivelAceptacion, e.evaluaciones, e.acciones, e.aceptaciones, e.hoy);
  const evalPorRiesgo = agrupar(e.evaluaciones);
  const accPorRiesgo = agrupar(e.acciones);
  const aceptPorRiesgo = agrupar(e.aceptaciones);
  const salida = new Map<string, AmpliadaRiesgo | null>();
  for (const r of vigentes) {
    const historial = evalPorRiesgo.get(r.id) ?? [];
    const analisis = analisisVigenteDe(historial);
    if (analisis === null) {
      salida.set(r.id, null);
      continue;
    }
    const completa = historial.find((x) => x.id === analisis.id);
    const residual = ultimoResidual(historial);
    const residualCompleto = residual === null ? null : historial.find((x) => x.id === residual.id);
    const estado = estados.get(r.id) ?? 'sin_evaluar';
    const ultima = (aceptPorRiesgo.get(r.id) ?? []).reduce<FilaAceptacion | null>(
      (m, a) => (m === null || a.numero > m.numero ? a : m),
      null,
    );
    const aceptada = ACEPTACION_VIGENTE.has(estado) && ultima !== null;
    const acc = accPorRiesgo.get(r.id) ?? [];
    const cuenta = (estadoAccion: string): number => acc.filter((a) => a.estado === estadoAccion).length;
    salida.set(r.id, {
      evaluacionInicial: {
        probabilidad: analisis.probabilidad,
        impacto: analisis.impacto,
        nivel: calcularNivel(analisis.probabilidad, analisis.impacto).nivel,
      },
      residual:
        residual === null
          ? null
          : {
              probabilidad: residual.probabilidad,
              impacto: residual.impacto,
              nivel: calcularNivel(residual.probabilidad, residual.impacto).nivel,
            },
      aceptacion: estado,
      aceptadaPor: aceptada ? ultima.creadoPor : null,
      aceptadaEn: aceptada ? ultima.creadoEn : null,
      acciones: { pendientes: cuenta('pendiente'), enCurso: cuenta('en_curso'), hechas: cuenta('hecha'), canceladas: cuenta('cancelada') },
      criteriosVersion: completa?.criteriosVersion ?? residualCompleto?.criteriosVersion ?? null,
      activos: e.ligas
        .filter((l) => l.riesgoId === r.id)
        .flatMap((l) => {
          const clasificacion = e.clasificacionDeActivo.get(l.activoId);
          return clasificacion === undefined ? [] : [{ activoId: l.activoId, clasificacion }];
        })
        .sort((a, b) => a.activoId.localeCompare(b.activoId)),
    });
  }
  return salida;
};

/** Cuenta, sin bloquear, lo que la Declaración debe mostrar antes de aprobar. Solo riesgos vigentes. */
export const advertenciasDeDeclaracion = (e: EntradaAmpliada): AdvertenciasDeclaracion => {
  const vigentes = e.riesgos.filter((r) => r.vigente);
  const estados = estadosDeAceptacionPorRiesgo(vigentes, e.nivelAceptacion, e.evaluaciones, e.acciones, e.aceptaciones, e.hoy);
  const accPorRiesgo = agrupar(e.acciones);
  const idsVigentes = new Set(vigentes.map((r) => r.id));
  return {
    sinAceptacionVigente: vigentes.filter((r) => !ACEPTACION_VIGENTE.has(estados.get(r.id) ?? 'sin_evaluar')).length,
    planesSinAprobar: vigentes.filter(
      (r) => estadoDelPlan(r, accPorRiesgo.get(r.id) ?? [], e.planesDeRiesgo.get(r.id) ?? [], e.huella).estado === 'borrador',
    ).length,
    accionesVencidas: e.acciones.filter(
      (a) => idsVigentes.has(a.riesgoId) && (a.estado === 'pendiente' || a.estado === 'en_curso') && a.fechaObjetivo < e.hoy,
    ).length,
  };
};
