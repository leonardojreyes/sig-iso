import type { EmpresaId } from '@sig/tenancy';
import { sql, type Kysely } from 'kysely';
import type { AceptacionRepositoryPort, FilaAceptacion } from '../application/aceptacion.port.js';
import type { NivelRiesgo } from '../domain/riesgo.js';
import type { DecisionTratamiento } from '../domain/riesgo.js';
import type { TipoConstancia } from '../domain/plan.js';

interface Fila {
  id: string;
  riesgo_id: string;
  numero: number;
  tipo: 'aceptacion' | 'evitar_confirmado';
  decision: DecisionTratamiento;
  analisis_id: string;
  residual_id: string | null;
  residual_confirmado: boolean;
  nivel_aceptacion: NivelRiesgo | null;
  nivel_residual_aceptado: NivelRiesgo | null;
  responsable_id: string | null;
  constancia_tipo: TipoConstancia | null;
  constancia_referencia: string | null;
  constancia_fecha: string | null;
  autoriza_constancia_tipo: TipoConstancia | null;
  autoriza_constancia_referencia: string | null;
  autoriza_constancia_fecha: string | null;
  excepcional: boolean;
  autoriza_id: string | null;
  vencimiento: string | null;
  nota: string;
  accion_id: string | null;
  creado_por: string;
  creado_en: Date;
}

// Las fechas (`date`) se leen como texto `AAAA-MM-DD`: no dependen de la zona horaria del servidor.
const COLUMNAS = sql`id, riesgo_id, numero, tipo, decision, analisis_id, residual_id, residual_confirmado, nivel_aceptacion, nivel_residual_aceptado,
  responsable_id, constancia_tipo, constancia_referencia, constancia_fecha::text as constancia_fecha, autoriza_constancia_tipo, autoriza_constancia_referencia, autoriza_constancia_fecha::text as autoriza_constancia_fecha, excepcional, autoriza_id, vencimiento::text as vencimiento,
  nota, accion_id, creado_por, creado_en`;

/**
 * Aceptaciones del residual sobre PostgreSQL (`riesgo_aceptacion`, migración 0030). Recibe la TRANSACCIÓN de la unidad de trabajo (empresa
 * fijada, RLS) y además filtra por `empresa_id`. Solo lee e inserta: una aceptación nueva sustituye a la anterior, nunca la edita.
 */
export class AceptacionKysely implements AceptacionRepositoryPort {
  constructor(
    private readonly db: Kysely<unknown>,
    private readonly empresaId: EmpresaId,
  ) {}

  private aDominio(f: Fila): FilaAceptacion {
    return {
      id: f.id,
      riesgoId: f.riesgo_id,
      numero: f.numero,
      tipo: f.tipo,
      decision: f.decision,
      analisisId: f.analisis_id,
      residualId: f.residual_id,
      residualConfirmado: f.residual_confirmado,
      nivelAceptacion: f.nivel_aceptacion,
      nivelResidualAceptado: f.nivel_residual_aceptado,
      responsableId: f.responsable_id,
      constanciaTipo: f.constancia_tipo,
      constanciaReferencia: f.constancia_referencia,
      constanciaFecha: f.constancia_fecha,
      constanciaAutorizaTipo: f.autoriza_constancia_tipo,
      constanciaAutorizaReferencia: f.autoriza_constancia_referencia,
      constanciaAutorizaFecha: f.autoriza_constancia_fecha,
      excepcional: f.excepcional,
      autorizaId: f.autoriza_id,
      vencimiento: f.vencimiento,
      nota: f.nota,
      accionId: f.accion_id,
      creadoPor: f.creado_por,
      creadoEn: f.creado_en,
    };
  }

  async listarDeRiesgo(riesgoId: string): Promise<readonly FilaAceptacion[]> {
    const r = await sql<Fila>`select ${COLUMNAS} from riesgo_aceptacion where empresa_id = ${this.empresaId} and riesgo_id = ${riesgoId} order by numero`.execute(this.db);
    return r.rows.map((f) => this.aDominio(f));
  }

  async listarDeEmpresa(): Promise<readonly FilaAceptacion[]> {
    const r = await sql<Fila>`select ${COLUMNAS} from riesgo_aceptacion where empresa_id = ${this.empresaId} order by riesgo_id, numero`.execute(this.db);
    return r.rows.map((f) => this.aDominio(f));
  }

  async siguienteNumero(riesgoId: string): Promise<number> {
    const r = await sql<{ n: number }>`select coalesce(max(numero), 0) + 1 as n from riesgo_aceptacion where empresa_id = ${this.empresaId} and riesgo_id = ${riesgoId}`.execute(this.db);
    return Number(r.rows[0]?.n ?? 1);
  }

  async agregar(f: FilaAceptacion): Promise<boolean> {
    const r = await sql`insert into riesgo_aceptacion (id, empresa_id, riesgo_id, numero, tipo, decision, analisis_id, residual_id, residual_confirmado,
        nivel_aceptacion, nivel_residual_aceptado, responsable_id, constancia_tipo, constancia_referencia, constancia_fecha, excepcional, autoriza_id,
        vencimiento, autoriza_constancia_tipo, autoriza_constancia_referencia, autoriza_constancia_fecha, nota, accion_id, creado_por, creado_en)
      values (${f.id}, ${this.empresaId}, ${f.riesgoId}, ${f.numero}, ${f.tipo}, ${f.decision}, ${f.analisisId}, ${f.residualId}, ${f.residualConfirmado},
        ${f.nivelAceptacion}, ${f.nivelResidualAceptado}, ${f.responsableId}, ${f.constanciaTipo}, ${f.constanciaReferencia}, ${f.constanciaFecha},
        ${f.excepcional}, ${f.autorizaId}, ${f.vencimiento}, ${f.constanciaAutorizaTipo}, ${f.constanciaAutorizaReferencia}, ${f.constanciaAutorizaFecha},
        ${f.nota}, ${f.accionId}, ${f.creadoPor}, ${f.creadoEn})
      on conflict (empresa_id, riesgo_id, numero) do nothing`.execute(this.db);
    return (r.numAffectedRows ?? 0n) === 1n;
  }
}
