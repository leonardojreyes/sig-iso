import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { IdentidadVerificada } from '@sig/autenticacion';
import { Identidad } from '../autenticacion/identidad.js';
import { ParametroIdRuta, RespuestasProblema } from '../documentacion.js';
import { ACCIONES, type CasosAcciones } from './acciones.casos.js';
import { CuerpoAccionCambios, CuerpoAccionEntrada, CuerpoAccionEstado, CuerpoAccionVerificacion, CuerpoPlanAprobacion } from './cuerpos-acciones.dto.js';
import { ACCION, ACCION_CON_AVISOS, ACCIONES_LISTADO, ESTADOS_ACCION_API, PLAN } from './esquemas-acciones.js';

type Cuerpo = Record<string, unknown>;

const campos = (cuerpo: unknown): Cuerpo => (typeof cuerpo === 'object' && cuerpo !== null && !Array.isArray(cuerpo) ? (cuerpo as Cuerpo) : {});
/** Copia solo las claves conocidas que vengan presentes: los demás campos se ignoran y el caso de uso valida lo que pasa. */
const elegir = (cuerpo: unknown, claves: readonly string[]): Cuerpo => {
  const o = campos(cuerpo);
  const r: Cuerpo = {};
  for (const k of claves) if (o[k] !== undefined) r[k] = o[k];
  return r;
};
const booleano = (v: unknown): unknown => (v === 'true' ? true : v === 'false' ? false : v);

/**
 * Acciones de tratamiento y plan de cada riesgo (ADR 038). La empresa y la persona salen SOLO del token verificado; los 403, 404 y 409 los
 * traduce el filtro global y el permiso se decide en el caso de uso antes de mirar nada más (401 → 403 → 400 → 404 → 409). Cambiar el estado
 * es el primer permiso por objeto: lo resuelve el caso de uso (la persona responsable solo toca lo suyo).
 */
@ApiBearerAuth('bearerAuth')
@ApiTags('riesgos')
@Controller()
export class AccionesController {
  constructor(@Inject(ACCIONES) private readonly c: CasosAcciones) {}

  private ids(i: IdentidadVerificada): { empresaId: string; usuarioId: string } {
    return { empresaId: i.empresaId, usuarioId: i.usuarioId };
  }

  @Get('acciones')
  @ApiOperation({ operationId: 'listarAcciones' })
  @ApiQuery({ name: 'riesgoId', required: false, schema: { type: 'string', format: 'uuid', maxLength: 36 } })
  @ApiQuery({ name: 'responsableId', required: false, schema: { type: 'string', format: 'uuid', maxLength: 36 } })
  @ApiQuery({ name: 'estado', required: false, schema: { type: 'string', enum: ESTADOS_ACCION_API } })
  @ApiQuery({ name: 'vencidas', required: false, schema: { type: 'boolean' } })
  @ApiOkResponse({ schema: ACCIONES_LISTADO })
  @RespuestasProblema(400, 401, 403, 429, 500)
  async listar(@Identidad() identidad: IdentidadVerificada, @Query() consulta: Cuerpo) {
    const f = elegir(consulta, ['riesgoId', 'responsableId', 'estado']);
    if (consulta['vencidas'] !== undefined) f['vencidas'] = booleano(consulta['vencidas']);
    return [...(await this.c.listar.ejecutar({ ...this.ids(identidad), ...f }))];
  }

  @Post('riesgos/:id/acciones')
  @HttpCode(201)
  @ApiOperation({ operationId: 'crearAccion' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoAccionEntrada })
  @ApiCreatedResponse({ schema: ACCION })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async crear(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    return this.c.crear.ejecutar({ ...this.ids(identidad), riesgoId: id, ...elegir(cuerpo, ['descripcion', 'tipo', 'responsableId', 'fechaObjetivo', 'controlId']) } as never);
  }

  @Put('acciones/:id')
  @ApiOperation({ operationId: 'cambiarAccion' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoAccionCambios })
  @ApiOkResponse({ schema: ACCION })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async cambiar(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    return this.c.cambiar.ejecutar({ ...this.ids(identidad), id, ...elegir(cuerpo, ['versionEsperada', 'descripcion', 'tipo', 'responsableId', 'fechaObjetivo', 'controlId']) } as never);
  }

  @Put('acciones/:id/estado')
  @ApiOperation({ operationId: 'cambiarEstadoAccion' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoAccionEstado })
  @ApiOkResponse({ schema: ACCION_CON_AVISOS })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async cambiarEstado(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    const r = await this.c.cambiarEstado.ejecutar({ ...this.ids(identidad), id, ...elegir(cuerpo, ['versionEsperada', 'estado', 'fechaReal', 'nota']) } as never);
    return { accion: r.accion, avisos: [...r.avisos] };
  }

  @Post('acciones/:id/verificacion')
  @HttpCode(200)
  @ApiOperation({ operationId: 'verificarEficaciaAccion' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoAccionVerificacion })
  @ApiOkResponse({ schema: ACCION })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async verificar(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    return this.c.verificar.ejecutar({ ...this.ids(identidad), id, ...elegir(cuerpo, ['versionEsperada', 'fecha', 'nota']) } as never);
  }

  @Get('riesgos/:id/plan')
  @ApiOperation({ operationId: 'obtenerPlan' })
  @ParametroIdRuta()
  @ApiOkResponse({ schema: PLAN })
  @RespuestasProblema(400, 401, 403, 404, 429, 500)
  async plan(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada) {
    return planParaRespuesta(await this.c.plan.ejecutar({ ...this.ids(identidad), riesgoId: id }));
  }

  @Post('riesgos/:id/plan/aprobacion')
  @HttpCode(200)
  @ApiOperation({ operationId: 'aprobarPlan' })
  @ParametroIdRuta()
  @ApiBody({ type: CuerpoPlanAprobacion })
  @ApiOkResponse({ schema: PLAN })
  @RespuestasProblema(400, 401, 403, 404, 409, 429, 500)
  async aprobarPlan(@Param('id') id: string, @Identidad() identidad: IdentidadVerificada, @Body() cuerpo: unknown) {
    const c = campos(cuerpo);
    const plan = await this.c.aprobarPlan.ejecutar({ ...this.ids(identidad), riesgoId: id, huella: c['huella'], constancia: elegir(c['constancia'], ['tipo', 'referencia', 'fecha']) } as never);
    return planParaRespuesta(plan);
  }
}

/** Las listas del caso de uso son de solo lectura; la respuesta lleva copias planas. */
const planParaRespuesta = <T extends { cambios: readonly unknown[]; avisos: readonly unknown[]; acciones: readonly unknown[]; aprobaciones: readonly unknown[] }>(p: T) => ({
  ...p,
  cambios: [...p.cambios],
  avisos: [...p.avisos],
  acciones: [...p.acciones],
  aprobaciones: [...p.aprobaciones],
});
