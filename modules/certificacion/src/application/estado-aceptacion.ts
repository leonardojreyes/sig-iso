// Estado de aceptación de la lista de riesgos (ADR 038, H5.5): la misma regla que el detalle, leída en bloque.
import type { AccionTratamiento } from '../domain/accion-tratamiento.js';
import { estadoDeAceptacion, type EstadoAceptacion } from '../domain/aceptacion.js';
import type { DecisionTratamiento, NivelRiesgo } from '../domain/riesgo.js';
import type { EvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import type { FilaAceptacion } from './aceptacion.port.js';

/** Agrupa por riesgo una sola vez (no filtra la lista entera por cada riesgo) y aplica la regla del detalle a cada uno. */
export const estadosDeAceptacionPorRiesgo = (
  riesgos: readonly { readonly id: string; readonly decision: DecisionTratamiento; readonly responsableId: string | null }[],
  nivelAceptacion: NivelRiesgo | null,
  evaluaciones: readonly EvaluacionRiesgo[],
  acciones: readonly AccionTratamiento[],
  aceptaciones: readonly FilaAceptacion[],
  hoy: string,
): ReadonlyMap<string, EstadoAceptacion> => {
  const porRiesgo = <T extends { readonly riesgoId: string }>(filas: readonly T[]): Map<string, T[]> => {
    const m = new Map<string, T[]>();
    for (const f of filas) m.set(f.riesgoId, [...(m.get(f.riesgoId) ?? []), f]);
    return m;
  };
  const evalPorRiesgo = porRiesgo(evaluaciones);
  const accPorRiesgo = porRiesgo(acciones);
  const aceptPorRiesgo = porRiesgo(aceptaciones);
  const estados = new Map<string, EstadoAceptacion>();
  for (const r of riesgos) {
    const previas = (aceptPorRiesgo.get(r.id) ?? []).sort((a, b) => a.numero - b.numero);
    estados.set(
      r.id,
      estadoDeAceptacion({
        decision: r.decision,
        responsableId: r.responsableId,
        historial: evalPorRiesgo.get(r.id) ?? [],
        acciones: accPorRiesgo.get(r.id) ?? [],
        nivelAceptacion,
        aceptacion: previas.at(-1) ?? null,
        hoy,
      }),
    );
  }
  return estados;
};
