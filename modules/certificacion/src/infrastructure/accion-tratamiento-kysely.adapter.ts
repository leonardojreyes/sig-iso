import type { EmpresaId } from '@sig/tenancy';
import { sql, type Kysely } from 'kysely';
import type { AccionTratamientoRepositoryPort, PlanAprobacionRepositoryPort } from '../application/acciones.port.js';
import { ParametroInvalidoError } from '../application/errores.js';
import { AccionTratamiento, type EstadoAccion, type TipoAccion } from '../domain/accion-tratamiento.js';
import { AprobacionPlan, type DecisionConPlan, type TipoConstancia } from '../domain/plan.js';

interface Fila {
  id: string;
  riesgo_id: string;
  numero: number;
  descripcion: string;
  tipo: string;
  responsable_id: string;
  fecha_objetivo: string;
  estado: string;
  fecha_real: string | null;
  nota: string | null;
  control_id: string | null;
  verificacion_fecha: string | null;
  verificacion_nota: string | null;
  version: number;
}

// Las fechas (`date`) se leen como texto `AAAA-MM-DD`: así no dependen de la zona horaria del servidor.
const COLUMNAS = sql`id, riesgo_id, numero, descripcion, tipo, responsable_id, fecha_objetivo::text as fecha_objetivo, estado, fecha_real::text as fecha_real,
  nota, control_id, verificacion_fecha::text as verificacion_fecha, verificacion_nota, version`;
/** 23503 = violación de clave foránea: la persona o el control no son de esta empresa (clave compuesta con `empresa_id`). */
const esClaveForanea = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === '23503';

/**
 * Acciones de tratamiento sobre PostgreSQL. Recibe la TRANSACCIÓN de la unidad de trabajo (empresa fijada, RLS) y además filtra por
 * `empresa_id` (defensa en profundidad). La concurrencia es optimista por versión; la aplicación no borra acciones: se cancelan.
 */
export class AccionTratamientoKysely implements AccionTratamientoRepositoryPort {
  constructor(
    private readonly db: Kysely<unknown>,
    private readonly empresaId: EmpresaId,
  ) {}

  private aDominio(f: Fila): AccionTratamiento {
    return AccionTratamiento.reconstruir({
      id: f.id,
      empresaId: this.empresaId,
      riesgoId: f.riesgo_id,
      numero: f.numero,
      descripcion: f.descripcion,
      tipo: f.tipo as TipoAccion,
      responsableId: f.responsable_id,
      fechaObjetivo: f.fecha_objetivo,
      controlId: f.control_id,
      estado: f.estado as EstadoAccion,
      fechaReal: f.fecha_real,
      nota: f.nota,
      verificacion: f.verificacion_fecha === null || f.verificacion_nota === null ? null : { fecha: f.verificacion_fecha, nota: f.verificacion_nota },
      version: f.version,
    });
  }

  async listar(): Promise<readonly AccionTratamiento[]> {
    const r = await sql<Fila>`select ${COLUMNAS} from accion_tratamiento where empresa_id = ${this.empresaId} order by riesgo_id, numero`.execute(this.db);
    return r.rows.map((f) => this.aDominio(f));
  }

  async listarDeRiesgo(riesgoId: string): Promise<readonly AccionTratamiento[]> {
    const r = await sql<Fila>`select ${COLUMNAS} from accion_tratamiento where empresa_id = ${this.empresaId} and riesgo_id = ${riesgoId} order by numero`.execute(this.db);
    return r.rows.map((f) => this.aDominio(f));
  }

  async obtener(id: string): Promise<AccionTratamiento | null> {
    const r = await sql<Fila>`select ${COLUMNAS} from accion_tratamiento where empresa_id = ${this.empresaId} and id = ${id}`.execute(this.db);
    return r.rows[0] ? this.aDominio(r.rows[0]) : null;
  }

  async siguienteNumero(riesgoId: string): Promise<number> {
    const r = await sql<{ n: number }>`select coalesce(max(numero), 0) + 1 as n from accion_tratamiento where empresa_id = ${this.empresaId} and riesgo_id = ${riesgoId}`.execute(this.db);
    return Number(r.rows[0]?.n ?? 1);
  }

  async crear(a: AccionTratamiento, usuarioId: string, ahora: Date): Promise<boolean> {
    try {
      const x = await sql`insert into accion_tratamiento (id, empresa_id, riesgo_id, numero, descripcion, tipo, responsable_id, fecha_objetivo, estado, fecha_real, nota, control_id,
                            verificacion_fecha, verificacion_nota, version, creado_por, creado_en, actualizado_por, actualizado_en)
                          values (${a.id}, ${this.empresaId}, ${a.riesgoId}, ${a.numero}, ${a.descripcion}, ${a.tipo}, ${a.responsableId}, ${a.fechaObjetivo}, ${a.estado}, ${a.fechaReal}, ${a.nota},
                            ${a.controlId}, ${a.verificacion?.fecha ?? null}, ${a.verificacion?.nota ?? null}, ${a.version}, ${usuarioId}, ${ahora}, ${usuarioId}, ${ahora})
                          on conflict (empresa_id, riesgo_id, numero) do nothing`.execute(this.db);
      return (x.numAffectedRows ?? 0n) === 1n;
    } catch (e) {
      if (esClaveForanea(e)) throw new ParametroInvalidoError('responsableId');
      throw e;
    }
  }

  async actualizar(a: AccionTratamiento, usuarioId: string, ahora: Date, versionEsperada: number): Promise<boolean> {
    try {
      const x = await sql`update accion_tratamiento set descripcion = ${a.descripcion}, tipo = ${a.tipo}, responsable_id = ${a.responsableId}, fecha_objetivo = ${a.fechaObjetivo},
                            estado = ${a.estado}, fecha_real = ${a.fechaReal}, nota = ${a.nota}, control_id = ${a.controlId}, verificacion_fecha = ${a.verificacion?.fecha ?? null},
                            verificacion_nota = ${a.verificacion?.nota ?? null}, version = ${a.version}, actualizado_por = ${usuarioId}, actualizado_en = ${ahora}
                          where empresa_id = ${this.empresaId} and id = ${a.id} and version = ${versionEsperada}`.execute(this.db);
      return (x.numAffectedRows ?? 0n) === 1n;
    } catch (e) {
      if (esClaveForanea(e)) throw new ParametroInvalidoError('responsableId');
      throw e;
    }
  }
}

interface FilaPlan {
  id: string;
  riesgo_id: string;
  numero: number;
  huella: string;
  decision: string;
  responsable_id: string;
  constancia_tipo: string;
  constancia_referencia: string;
  constancia_fecha: string;
  creado_por: string;
  creado_en: Date;
}

/** Aprobaciones del plan sobre PostgreSQL: hechos inmutables (la aplicación no actualiza ni borra). */
export class PlanAprobacionKysely implements PlanAprobacionRepositoryPort {
  constructor(
    private readonly db: Kysely<unknown>,
    private readonly empresaId: EmpresaId,
  ) {}

  async listarDeRiesgo(riesgoId: string): Promise<readonly AprobacionPlan[]> {
    const r = await sql<FilaPlan>`select id, riesgo_id, numero, huella, decision, responsable_id, constancia_tipo, constancia_referencia, constancia_fecha::text as constancia_fecha,
                                    creado_por, creado_en
                                  from plan_aprobacion where empresa_id = ${this.empresaId} and riesgo_id = ${riesgoId} order by numero`.execute(this.db);
    return this.reconstruir(r.rows);
  }

  async listarDeEmpresa(): Promise<readonly AprobacionPlan[]> {
    const r = await sql<FilaPlan>`select id, riesgo_id, numero, huella, decision, responsable_id, constancia_tipo, constancia_referencia, constancia_fecha::text as constancia_fecha,
                                    creado_por, creado_en
                                  from plan_aprobacion where empresa_id = ${this.empresaId} order by riesgo_id, numero`.execute(this.db);
    return this.reconstruir(r.rows);
  }

  private reconstruir(filas: readonly FilaPlan[]): readonly AprobacionPlan[] {
    return filas.map((f) =>
      AprobacionPlan.reconstruir({
        id: f.id,
        empresaId: this.empresaId,
        riesgoId: f.riesgo_id,
        numero: f.numero,
        huella: f.huella,
        decision: f.decision as DecisionConPlan,
        responsableId: f.responsable_id,
        constancia: { tipo: f.constancia_tipo as TipoConstancia, referencia: f.constancia_referencia, fecha: f.constancia_fecha },
        creadoPor: f.creado_por,
        creadoEn: f.creado_en,
      }),
    );
  }

  async agregar(p: AprobacionPlan): Promise<boolean> {
    const x = await sql`insert into plan_aprobacion (id, empresa_id, riesgo_id, numero, huella, decision, responsable_id, constancia_tipo, constancia_referencia, constancia_fecha, creado_por, creado_en)
                          values (${p.id}, ${this.empresaId}, ${p.riesgoId}, ${p.numero}, ${p.huella}, ${p.decision}, ${p.responsableId}, ${p.constancia.tipo}, ${p.constancia.referencia},
                            ${p.constancia.fecha}, ${p.creadoPor}, ${p.creadoEn})
                        on conflict (empresa_id, riesgo_id, numero) do nothing`.execute(this.db);
    return (x.numAffectedRows ?? 0n) === 1n;
  }
}
