import type { AccionTratamiento } from '../domain/accion-tratamiento.js';
import { estadoDelPlan, type CambioDelPlan, type FuncionHuella } from '../domain/plan.js';
import type { Riesgo } from '../domain/riesgo.js';
import type { ContextoCertificacion } from './contexto.js';

/**
 * Si el plan estaba aprobado y, tras el cambio, ya no coincide con lo aprobado, deja un hecho `plan.devuelto_a_borrador` POR CADA causa
 * (acciones, decisión o responsable del riesgo), con el actor que cambió. El estado del plan no se guarda: se deriva, y estos hechos son
 * el rastro de que dejó de valer. Solo se registra la transición «aprobado → borrador»: un plan que ya estaba en borrador (o que no
 * corresponde, porque el riesgo se retiene) no deja nada. Se llama dentro de la misma unidad de trabajo que el cambio.
 */
export const registrarDevolucionDelPlan = async (
  c: ContextoCertificacion,
  hash: FuncionHuella,
  antes: { readonly riesgo: Riesgo; readonly acciones: readonly AccionTratamiento[] },
  despues: { readonly riesgo: Riesgo; readonly acciones: readonly AccionTratamiento[] },
  usuarioId: string,
): Promise<readonly CambioDelPlan[]> => {
  const aprobaciones = await c.planes.listarDeRiesgo(despues.riesgo.id);
  if (aprobaciones.length === 0) return [];
  const previo = estadoDelPlan(antes.riesgo, antes.acciones, aprobaciones, hash);
  const nuevo = estadoDelPlan(despues.riesgo, despues.acciones, aprobaciones, hash);
  if (previo.estado !== 'aprobado' || nuevo.estado !== 'borrador') return [];
  for (const cambio of nuevo.cambios)
    await c.bitacora.registrar({
      empresaId: despues.riesgo.empresaId,
      actor: { tipo: 'usuario', usuarioId },
      accion: 'plan.devuelto_a_borrador',
      resultado: 'ok',
      objeto: `plan:${despues.riesgo.codigo}`,
      despues: { cambio },
    });
  return nuevo.cambios;
};
