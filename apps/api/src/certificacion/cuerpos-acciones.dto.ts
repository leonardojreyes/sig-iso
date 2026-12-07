import { ApiProperty } from '@nestjs/swagger';
import { ESTADOS_ACCION_API, TIPOS_ACCION_API, TIPOS_CONSTANCIA_API } from './esquemas-acciones.js';

// Cuerpos de entrada del contrato de las acciones de tratamiento y el plan (ADR 038). Solo documentan: la lectura es tolerante y lo válido lo
// decide el caso de uso después del permiso (401 → 403 → 400 → 404 → 409).
const UUID = { type: String, format: 'uuid', maxLength: 36 } as const;
const FECHA = { type: String, format: 'date', maxLength: 10 } as const;

export class CuerpoAccionEntrada {
  @ApiProperty({ type: String, minLength: 1, maxLength: 500 }) descripcion!: string;
  @ApiProperty({ type: String, enum: TIPOS_ACCION_API }) tipo!: string;
  @ApiProperty(UUID) responsableId!: string;
  @ApiProperty(FECHA) fechaObjetivo!: string;
  @ApiProperty({ ...UUID, nullable: true, required: false }) controlId?: string | null;
}

export class CuerpoAccionCambios {
  @ApiProperty({ type: 'integer', minimum: 1 }) versionEsperada!: number;
  @ApiProperty({ type: String, minLength: 1, maxLength: 500, required: false }) descripcion?: string;
  @ApiProperty({ type: String, enum: TIPOS_ACCION_API, required: false }) tipo?: string;
  @ApiProperty({ ...UUID, required: false }) responsableId?: string;
  @ApiProperty({ ...FECHA, required: false }) fechaObjetivo?: string;
  @ApiProperty({ ...UUID, nullable: true, required: false }) controlId?: string | null;
}

export class CuerpoAccionEstado {
  @ApiProperty({ type: 'integer', minimum: 1 }) versionEsperada!: number;
  @ApiProperty({ type: String, enum: ESTADOS_ACCION_API }) estado!: string;
  @ApiProperty({ ...FECHA, nullable: true, required: false }) fechaReal?: string | null;
  @ApiProperty({ type: String, maxLength: 500, nullable: true, required: false }) nota?: string | null;
}

export class CuerpoAccionVerificacion {
  @ApiProperty({ type: 'integer', minimum: 1 }) versionEsperada!: number;
  @ApiProperty(FECHA) fecha!: string;
  @ApiProperty({ type: String, minLength: 1, maxLength: 500 }) nota!: string;
}

export class CuerpoConstanciaPlan {
  @ApiProperty({ type: String, enum: TIPOS_CONSTANCIA_API }) tipo!: string;
  @ApiProperty({ type: String, minLength: 1, maxLength: 200 }) referencia!: string;
  @ApiProperty(FECHA) fecha!: string;
}

export class CuerpoPlanAprobacion {
  @ApiProperty({ type: String, maxLength: 64, pattern: '^[0-9a-f]{64}$' }) huella!: string;
  @ApiProperty({ type: () => CuerpoConstanciaPlan }) constancia!: CuerpoConstanciaPlan;
}
