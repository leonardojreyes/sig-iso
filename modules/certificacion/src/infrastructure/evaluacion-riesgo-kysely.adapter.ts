import type { EmpresaId } from '@sig/tenancy';
import { sql, type Kysely } from 'kysely';
import type { EvaluacionMigradaPendiente, EvaluacionRiesgoRepositoryPort } from '../application/evaluaciones-riesgo.port.js';
import { EvaluacionRiesgo, type MotivoRevaluacion, type TipoEvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';

interface Fila {
  id: string;
  riesgo_id: string;
  numero: number;
  tipo: string;
  probabilidad: number;
  impacto: number;
  motivo: string | null;
  nota: string | null;
  criterios_version: number | null;
  migrada: boolean;
  creado_por: string;
  creado_en: Date;
}

/**
 * Historial de evaluaciones de riesgos sobre PostgreSQL. Recibe la TRANSACCIÓN de la unidad de trabajo (empresa fijada, RLS) y además
 * filtra por `empresa_id` (defensa en profundidad). Es append-only: la aplicación solo lee e inserta (migración 0028).
 */
export class EvaluacionRiesgoKysely implements EvaluacionRiesgoRepositoryPort {
  constructor(
    private readonly db: Kysely<unknown>,
    private readonly empresaId: EmpresaId,
  ) {}

  async listar(riesgoId: string): Promise<readonly EvaluacionRiesgo[]> {
    const r = await sql<Fila>`select id, riesgo_id, numero, tipo, probabilidad, impacto, motivo, nota, criterios_version, migrada, creado_por, creado_en
                              from riesgo_evaluacion where empresa_id = ${this.empresaId} and riesgo_id = ${riesgoId} order by numero`.execute(this.db);
    return r.rows.map((f) => this.aDominio(f));
  }

  /** Todas las evaluaciones de la empresa, por riesgo y número (para calcular la aceptación de toda la lista). */
  async listarDeEmpresa(): Promise<readonly EvaluacionRiesgo[]> {
    const r = await sql<Fila>`select id, riesgo_id, numero, tipo, probabilidad, impacto, motivo, nota, criterios_version, migrada, creado_por, creado_en
                              from riesgo_evaluacion where empresa_id = ${this.empresaId} order by riesgo_id, numero`.execute(this.db);
    return r.rows.map((f) => this.aDominio(f));
  }

  private aDominio(f: Fila): EvaluacionRiesgo {
    return EvaluacionRiesgo.reconstruir({
        id: f.id,
        empresaId: this.empresaId,
        riesgoId: f.riesgo_id,
        numero: f.numero,
        tipo: f.tipo as TipoEvaluacionRiesgo,
        probabilidad: f.probabilidad,
        impacto: f.impacto,
        motivo: f.motivo as MotivoRevaluacion | null,
        nota: f.nota,
        criteriosVersion: f.criterios_version,
        migrada: f.migrada,
        creadoPor: f.creado_por,
        creadoEn: f.creado_en,
    });
  }

  async ultimasFechas(): Promise<ReadonlyMap<string, Date>> {
    const r = await sql<{ riesgo_id: string; creado_en: Date }>`
      select distinct on (riesgo_id) riesgo_id, creado_en from riesgo_evaluacion
      where empresa_id = ${this.empresaId} and tipo <> 'residual' order by riesgo_id, numero desc`.execute(this.db);
    return new Map(r.rows.map((f) => [f.riesgo_id, f.creado_en]));
  }

  async agregar(e: EvaluacionRiesgo): Promise<boolean> {
    const r = await sql`insert into riesgo_evaluacion (id, empresa_id, riesgo_id, numero, tipo, probabilidad, impacto, motivo, nota, criterios_version, migrada, creado_por, creado_en)
                        values (${e.id}, ${this.empresaId}, ${e.riesgoId}, ${e.numero}, ${e.tipo}, ${e.probabilidad}, ${e.impacto}, ${e.motivo}, ${e.nota}, ${e.criteriosVersion}, ${e.migrada}, ${e.creadoPor}, ${e.creadoEn})
                        on conflict (empresa_id, riesgo_id, numero) do nothing`.execute(this.db);
    return (r.numAffectedRows ?? 0n) === 1n;
  }

  /** «Sin hecho» = no hay en la bitácora de la empresa un `evaluacion.migrada` con el objeto de esa evaluación. */
  async migradasSinHecho(): Promise<readonly EvaluacionMigradaPendiente[]> {
    const r = await sql<{ codigo: string; numero: number }>`
      select r.codigo, e.numero from riesgo_evaluacion e
      join riesgo r on r.empresa_id = e.empresa_id and r.id = e.riesgo_id
      where e.empresa_id = ${this.empresaId} and e.migrada
        and not exists (select 1 from bitacora b where b.empresa_id = e.empresa_id and b.accion = 'evaluacion.migrada'
                          and b.objeto = 'evaluacion_riesgo:' || r.codigo || '.E' || e.numero)
      order by r.numero, e.numero`.execute(this.db);
    return r.rows.map((f) => ({ riesgoCodigo: f.codigo, numero: Number(f.numero) }));
  }
}
