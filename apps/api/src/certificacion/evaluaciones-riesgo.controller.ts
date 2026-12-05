import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { IdentidadVerificada } from '@sig/autenticacion';
import type { ListarEvaluacionesRiesgoUseCase, RevaluarRiesgoUseCase, RevisarRiesgoUseCase } from '@sig/certificacion';
import { Identidad } from '../autenticacion/identidad.js';
import { ParametroIdRuta, RespuestasProblema } from '../documentacion.js';
import { leerRevaluacion, leerRevision } from './cuerpos.js';
import { CuerpoRevaluacion, CuerpoRevision } from './cuerpos-riesgos.dto.js';
import { EVALUACIONES_RIESGO, RIESGO_EVALUADO } from './esquemas-riesgos.js';
import { LISTAR_EVALUACIONES_RIESGO, REVALUAR_RIESGO, REVISAR_RIESGO } from './tokens.js';

/**
 * Historial de evaluaciones de un riesgo (ADR 038): se lee, se revalúa o se registra una revisión sin cambio; nada se edita ni se borra.
 * La empresa y la persona salen SOLO del token verificado y el permiso se decide en el caso de uso (401 → 403 → 400 → 404 → 409).
 */
@ApiBearerAuth('bearerAuth')
@ApiTags('riesgos')
@Controller()
export class EvaluacionesRiesgoController {
  constructor(
    @Inject(LISTAR_EVALUACIONES_RIESGO) private readonly listarEvaluaciones: ListarEvaluacionesRiesgoUseCase,
    @Inject(REVALUAR_RIESGO) private readonly revaluarRiesgo: RevaluarRiesgoUseCase,
    @Inject(REVISAR_RIESGO) private readonly revisarRiesgo: RevisarRiesgoUseCase,
  ) {}

  @Get('riesgos/:id/evaluaciones')
  @ApiOperation({ operationId: 'listarEvaluacionesRiesgo' })
  @ParametroIdRuta()
  @ApiOkResponse({ schema: EVALUACIONES_RIESGO })
  @RespuestasProblema(400, 401, 403, 404, 429, 500)
  async listar(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada) {
    return [...(await this.listarEvaluaciones.ejecutar({ empresaId: identidad.empresaId, usuarioId: identidad.usuarioId, id }))];
  }

  @Post('riesgos/:id/evaluaciones')
  @HttpCode(201)
  @ApiOperation({ operationId: 'revaluarRiesgo' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoRevaluacion })
  @ApiCreatedResponse({ schema: RIESGO_EVALUADO })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async revaluar(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    return this.revaluarRiesgo.ejecutar({ empresaId: identidad.empresaId, usuarioId: identidad.usuarioId, id, ...leerRevaluacion(cuerpo) });
  }

  @Post('riesgos/:id/revisiones')
  @HttpCode(201)
  @ApiOperation({ operationId: 'revisarRiesgo' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoRevision })
  @ApiCreatedResponse({ schema: RIESGO_EVALUADO })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async revisar(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    return this.revisarRiesgo.ejecutar({ empresaId: identidad.empresaId, usuarioId: identidad.usuarioId, id, ...leerRevision(cuerpo) });
  }
}
