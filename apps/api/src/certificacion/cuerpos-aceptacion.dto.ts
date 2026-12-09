import { ApiProperty } from '@nestjs/swagger';
import { CuerpoConstanciaPlan } from './cuerpos-acciones.dto.js';

// Cuerpos de entrada del residual y la aceptación (contrato: ResidualEntrada, AceptacionEntrada, EvitarEntrada). Solo documentan: la lectura
// es tolerante y lo válido lo decide el caso de uso después del permiso (401 → 403 → 400 → 404 → 409).
const UUID = { type: String, format: 'uuid', maxLength: 36 } as const;

export class CuerpoResidualEntrada {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 5 }) probabilidad!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 5 }) impacto!: number;
  @ApiProperty({ type: String, maxLength: 1000, nullable: true, required: false }) nota?: string | null;
}

export class CuerpoExcepcional {
  @ApiProperty(UUID) autorizaId!: string;
  @ApiProperty({ type: String, format: 'date', maxLength: 10 }) vencimiento!: string;
  @ApiProperty({ type: () => CuerpoConstanciaPlan }) constanciaAutoriza!: CuerpoConstanciaPlan;
}

export class CuerpoAceptacionEntrada {
  @ApiProperty({ type: () => CuerpoConstanciaPlan }) constancia!: CuerpoConstanciaPlan;
  @ApiProperty({ type: String, minLength: 1, maxLength: 1000 }) nota!: string;
  @ApiProperty({ type: () => CuerpoExcepcional, nullable: true, required: false }) excepcional?: CuerpoExcepcional | null;
}

export class CuerpoEvitarEntrada {
  @ApiProperty(UUID) accionId!: string;
  @ApiProperty({ type: String, minLength: 1, maxLength: 1000 }) nota!: string;
}
