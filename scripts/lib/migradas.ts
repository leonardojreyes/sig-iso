// Deja en la bitácora el hecho `evaluacion.migrada` de las evaluaciones que creó la migración 0028 (ADR 038), empresa por empresa.
import { RegistrarEvaluacionesMigradasUseCase, type crearUnidadDeTrabajoCertificacion } from '@sig/certificacion';
import { sql, type Kysely } from 'kysely';

export type ResultadoMigradas =
  { readonly empresaId: string; readonly registradas: number } | { readonly empresaId: string; readonly error: string };

/** Los identificadores de todas las empresas. Corre con el rol de plataforma, que solo lee identificador, slug y nombre. */
export const listarEmpresas = async (plataforma: Kysely<unknown>): Promise<readonly string[]> =>
  (await sql<{ id: string }>`select id from empresa order by id`.execute(plataforma)).rows.map((f) => f.id);

/** Una transacción por empresa (con el rol de la aplicación y RLS). Si una falla, se informa y se sigue con las demás. */
export const registrarMigradas = async (
  unidad: ReturnType<typeof crearUnidadDeTrabajoCertificacion>,
  empresas: readonly string[],
): Promise<readonly ResultadoMigradas[]> => {
  const caso = new RegistrarEvaluacionesMigradasUseCase(unidad);
  const resultados: ResultadoMigradas[] = [];
  for (const empresaId of empresas) {
    try {
      resultados.push({ empresaId, ...(await caso.ejecutar({ empresaId })) });
    } catch (error) {
      resultados.push({ empresaId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return resultados;
};
