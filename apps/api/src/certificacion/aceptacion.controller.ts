import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { IdentidadVerificada } from '@sig/autenticacion';
import { Identidad } from '../autenticacion/identidad.js';
import { ParametroIdRuta, RespuestasProblema } from '../documentacion.js';
import type { EntradaAceptacion, EntradaEvitar, EntradaResidual } from '@sig/certificacion';
import { ACEPTACION, type CasosAceptacion } from './aceptacion.casos.js';
import { CuerpoAceptacionEntrada, CuerpoEvitarEntrada, CuerpoResidualEntrada } from './cuerpos-aceptacion.dto.js';
import { ACEPTACION_ESTADO, ACEPTACION_REGISTRADA, EVITAR_CONFIRMADO, RESIDUAL_REGISTRADO } from './esquemas-aceptacion.js';

type Cuerpo = Record<string, unknown>;

const campos = (cuerpo: unknown): Cuerpo => (typeof cuerpo === 'object' && cuerpo !== null && !Array.isArray(cuerpo) ? (cuerpo as Cuerpo) : {});
/** Copia solo las claves conocidas que vengan presentes: el caso de uso valida lo demás, después del permiso. */
const elegir = (cuerpo: unknown, claves: readonly string[]): Cuerpo => {
  const o = campos(cuerpo);
  const r: Cuerpo = {};
  for (const k of claves) if (o[k] !== undefined) r[k] = o[k];
  return r;
};

/**
 * Forma la entrada del caso de uso con las claves del cuerpo que el contrato permite. Los valores NO se validan aquí: el caso de uso los
 * valida después del permiso (orden 401 → 403 → 400 → 404 → 409).
 */
const entradaDe = <T>(identidad: IdentidadVerificada, riesgoId: string, cuerpo: unknown, claves: readonly string[]): T =>
  ({ empresaId: identidad.empresaId, usuarioId: identidad.usuarioId, riesgoId, ...elegir(cuerpo, claves) }) as unknown as T;

/**
 * Residual, aceptación y «evitar» confirmado de cada riesgo (ADR 038). La empresa y la persona salen SOLO del token verificado. El permiso lo
 * decide cada caso de uso antes de mirar el recurso (401 → 403 → 400 → 404 → 409): escribir exige administrar riesgos o aceptarlos.
 */
@ApiBearerAuth('bearerAuth')
@ApiTags('riesgos')
@Controller()
export class AceptacionController {
  constructor(@Inject(ACEPTACION) private readonly c: CasosAceptacion) {}

  @Post('riesgos/:id/residual')
  @HttpCode(201)
  @ApiOperation({ operationId: 'registrarResidual' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoResidualEntrada })
  @ApiCreatedResponse({ schema: RESIDUAL_REGISTRADO })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async residual(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    return this.c.residual.ejecutar(entradaDe<EntradaResidual>(identidad, id, cuerpo, ['probabilidad', 'impacto', 'nota']));
  }

  @Get('riesgos/:id/aceptacion')
  @ApiOperation({ operationId: 'obtenerAceptacion' })
  @ParametroIdRuta()
  @ApiOkResponse({ schema: ACEPTACION_ESTADO })
  @RespuestasProblema(400, 401, 403, 404, 429, 500)
  async obtener(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada) {
    return this.c.obtener.ejecutar({ empresaId: identidad.empresaId, usuarioId: identidad.usuarioId, riesgoId: id });
  }

  @Post('riesgos/:id/aceptacion')
  @HttpCode(201)
  @ApiOperation({ operationId: 'registrarAceptacion' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoAceptacionEntrada })
  @ApiCreatedResponse({ schema: ACEPTACION_REGISTRADA })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async aceptar(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    return this.c.aceptar.ejecutar(entradaDe<EntradaAceptacion>(identidad, id, cuerpo, ['constancia', 'nota', 'excepcional']));
  }

  @Post('riesgos/:id/evitar')
  @HttpCode(201)
  @ApiOperation({ operationId: 'confirmarEvitar' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoEvitarEntrada })
  @ApiCreatedResponse({ schema: EVITAR_CONFIRMADO })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async evitar(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    return this.c.evitar.ejecutar(entradaDe<EntradaEvitar>(identidad, id, cuerpo, ['accionId', 'nota']));
  }
}
