// Residual y aceptación (spec H5, ADR 038). La aceptación la registra el administrador SIG (`riesgos.aceptar`), a nombre del responsable del
// riesgo; el residual y la confirmación de «evitar», quien administra riesgos. Las reglas de estado son del dominio (`aceptacion.ts`); aquí
// se validan los datos, se toma el número y se registra el hecho en la bitácora dentro de la misma transacción.
import { calcularNivel, type NivelRiesgo } from '../domain/riesgo.js';
import { EvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import {
  analisisVigenteDe,
  comprobarTopeResidual,
  estadoDeAceptacion,
  origenResidual,
  residualConfirmado,
  superaNivelAceptacion,
  ultimoResidual,
  vencimientoExcepcionValido,
  type EstadoAceptacion,
} from '../domain/aceptacion.js';
import { ErrorCertificacion } from '../domain/errores.js';
import { fechaValida, hoyEnEcuador } from '../domain/fechas.js';
import { validarConstancia, estadoDelPlan, type Constancia, type FuncionHuella } from '../domain/plan.js';
import type { AutorizacionPort } from './autorizacion.port.js';
import { exigirPermiso, identificar, validarUuid } from './comunes.js';
import type { FilaAceptacion } from './aceptacion.port.js';
import type { NuevoId } from './controles.use-cases.js';
import type { ContextoCertificacion, Reloj } from './contexto.js';
import { ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError } from './errores.js';
import type { UnidadDeTrabajoPort } from './unidad-de-trabajo.port.js';

type Unidad = UnidadDeTrabajoPort<ContextoCertificacion>;

/** Tope de la justificación (nota) de una aceptación o de la confirmación de «evitar». */
export const NOTA_ACEPTACION_MAX = 1000;

/** Nota opcional: vacía o ausente es nula; un valor que no es texto es parámetro inválido (400), nunca un fallo interno. */
const notaOpcional = (valor: unknown): string | null => {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string') throw new ParametroInvalidoError('nota');
  return valor.trim() === '' ? null : exigirTexto(valor, 'nota', NOTA_ACEPTACION_MAX);
};

/** Avisos que acompañan una aceptación: informan, no bloquean (Q6). */
export type AvisoAceptacion = 'residual_esperado' | 'plan_sin_aprobar' | 'roles_coincidentes';

export interface ResidualDto {
  readonly id: string;
  readonly numero: number;
  readonly probabilidad: number;
  readonly impacto: number;
  readonly nivel: NivelRiesgo;
  readonly puntaje: number;
}

export interface AceptacionDto {
  readonly id: string;
  readonly numero: number;
  readonly nivelResidual: NivelRiesgo;
  readonly nivelAceptacion: NivelRiesgo;
  readonly excepcional: boolean;
  readonly estado: EstadoAceptacion;
  readonly avisos: readonly AvisoAceptacion[];
}

/** Un error de la regla del dominio es un parámetro no válido (400); lo demás se deja pasar. */
const traducir = (e: unknown): never => {
  if (e instanceof ErrorCertificacion) throw new ParametroInvalidoError(e.campo);
  throw e;
};

const exigirTexto = (valor: unknown, campo: string, max: number): string => {
  if (typeof valor !== 'string' || valor.trim().length === 0 || valor.trim().length > max) throw new ParametroInvalidoError(campo);
  return valor.trim();
};

const objetoRiesgo = (codigo: string): string => `riesgo:${codigo}`;

const objetoEvaluacion = (codigo: string, numero: number): string => `evaluacion_riesgo:${codigo}.E${numero}`;

export interface EntradaResidual {
  readonly empresaId: string;
  readonly usuarioId: string;
  readonly riesgoId: string;
  readonly probabilidad: number;
  readonly impacto: number;
  readonly nota?: string | null;
}

/**
 * Registra el residual de un riesgo tras tratarlo (H5.1): una evaluación nueva de tipo «residual», que no puede superar al análisis
 * vigente en ningún eje. No aplica a «retener» (el residual es el análisis) ni hay análisis sin el que compararla.
 */
export class RegistrarResidualUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly reloj: Reloj,
    private readonly nuevoId: NuevoId,
  ) {}

  async ejecutar(entrada: EntradaResidual): Promise<ResidualDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
    const riesgoId = validarUuid(entrada.riesgoId, 'riesgoId');
    for (const [campo, valor] of [
      ['probabilidad', entrada.probabilidad],
      ['impacto', entrada.impacto],
    ] as const)
      if (!Number.isInteger(valor) || valor < 1 || valor > 5) throw new ParametroInvalidoError(campo);
    const nota = notaOpcional(entrada.nota);
    const ahora = this.reloj();
    return this.unidad.ejecutar(empresaId, async (c) => {
      const riesgo = await c.riesgos.obtener(riesgoId);
      if (!riesgo) throw new EntradaNoEncontradaError();
      if (!riesgo.vigente) throw new ConflictoError('retirado');
      if (riesgo.decision === 'retener') throw new ConflictoError('sin_residual_que_escribir');
      const historial = await c.evaluacionesRiesgo.listar(riesgoId);
      const analisis = analisisVigenteDe(historial);
      if (analisis === null) throw new ConflictoError('sin_analisis');
      const criterios = await c.criterios.vigente();
      try {
        comprobarTopeResidual(analisis, { probabilidad: entrada.probabilidad, impacto: entrada.impacto });
      } catch (e) {
        traducir(e);
      }
      let evaluacion: EvaluacionRiesgo;
      try {
        evaluacion = EvaluacionRiesgo.residual(historial, {
          id: this.nuevoId(),
          empresaId: riesgo.empresaId,
          creadoPor: usuarioId,
          creadoEn: ahora,
          nota,
          probabilidad: entrada.probabilidad,
          impacto: entrada.impacto,
          criteriosVersion: criterios?.version ?? null,
        });
      } catch (e) {
        traducir(e);
      }
      if (!(await c.evaluacionesRiesgo.agregar(evaluacion!))) throw new ConflictoError('numero_repetido');
      const { nivel, puntaje } = calcularNivel(entrada.probabilidad, entrada.impacto);
      await c.bitacora.registrar({
        empresaId,
        actor: { tipo: 'usuario', usuarioId },
        accion: 'residual.registrado',
        resultado: 'ok',
        objeto: objetoEvaluacion(riesgo.codigo, evaluacion!.numero),
        despues: { nivel },
      });
      return { id: evaluacion!.id, numero: evaluacion!.numero, probabilidad: entrada.probabilidad, impacto: entrada.impacto, nivel, puntaje };
    });
  }
}

export interface EntradaAceptacion {
  readonly empresaId: string;
  readonly usuarioId: string;
  readonly riesgoId: string;
  readonly constancia: Constancia;
  /** Justificación obligatoria. */
  readonly nota: string;
  /**
   * Obligatoria solo si el residual supera el nivel de aceptación de la empresa (H5.4). La persona que autoriza es de la alta dirección,
   * no puede ser quien registra ni el responsable, y su constancia es propia. El vencimiento llega hasta 12 meses.
   */
  readonly excepcional?: { readonly autorizaId: string; readonly vencimiento: string; readonly constanciaAutoriza: Constancia } | null;
}

/**
 * Registra la aceptación del residual (H5.3, H5.4). Sin nivel de aceptación de la empresa, sin responsable o sin residual no se acepta; si el
 * residual supera el nivel, exige una aceptación excepcional con quien la autoriza y su vencimiento. Devuelve también los avisos (Q6).
 */
export class RegistrarAceptacionUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly reloj: Reloj,
    private readonly nuevoId: NuevoId,
    private readonly hash: FuncionHuella,
  ) {}

  async ejecutar(entrada: EntradaAceptacion): Promise<AceptacionDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.aceptar', empresaId);
    const riesgoId = validarUuid(entrada.riesgoId, 'riesgoId');
    const ahora = this.reloj();
    const hoy = hoyEnEcuador(ahora);
    let constancia: Constancia;
    try {
      constancia = validarConstancia(entrada.constancia);
      if (constancia.fecha > hoy) throw new ErrorCertificacion('constanciaFecha', ['futura']);
    } catch (e) {
      traducir(e);
    }
    const nota = exigirTexto(entrada.nota, 'nota', NOTA_ACEPTACION_MAX);
    let autorizaId: string | null = null;
    let vencimiento: string | null = null;
    let constanciaAutoriza: Constancia | null = null;
    if (entrada.excepcional) {
      autorizaId = validarUuid(entrada.excepcional.autorizaId, 'autorizaId');
      // No existe autoaprobación: quien registra no se autoriza a sí mismo (el responsable se comprueba al leer el riesgo).
      if (autorizaId === usuarioId) throw new ParametroInvalidoError('autorizaId');
      const venc = entrada.excepcional.vencimiento;
      if (!fechaValida(venc) || !vencimientoExcepcionValido(venc, hoy)) throw new ParametroInvalidoError('vencimiento');
      vencimiento = venc;
      try {
        constanciaAutoriza = validarConstancia(entrada.excepcional.constanciaAutoriza);
        if (constanciaAutoriza.fecha > hoy) throw new ErrorCertificacion('constanciaAutorizaFecha', ['futura']);
      } catch (e) {
        traducir(e);
      }
    }
    return this.unidad.ejecutar(empresaId, async (c) => {
      const riesgo = await c.riesgos.obtener(riesgoId);
      if (!riesgo) throw new EntradaNoEncontradaError();
      if (!riesgo.vigente) throw new ConflictoError('retirado');
      if (riesgo.responsableId === null) throw new ConflictoError('sin_responsable');
      const responsableId = riesgo.responsableId;
      const acciones = await c.acciones.listarDeRiesgo(riesgoId);
      if (origenResidual(riesgo.decision, acciones) === 'no_aplica') throw new ConflictoError('no_requiere');
      if (!(await c.personas.existeActiva(responsableId))) throw new ConflictoError('responsable_inactivo');
      if (autorizaId !== null && (autorizaId === responsableId || !(await c.personas.esAltaDireccionActiva(autorizaId))))
        throw new ParametroInvalidoError('autorizaId');
      const criterios = await c.criterios.vigente();
      const nivelAceptacion: NivelRiesgo | null = criterios?.nivelAceptacion ?? null;
      if (nivelAceptacion === null) throw new ConflictoError('sin_criterios');
      const historial = await c.evaluacionesRiesgo.listar(riesgoId);
      const analisis = analisisVigenteDe(historial);
      if (analisis === null) throw new ConflictoError('sin_analisis');
      const previas = await c.aceptaciones.listarDeRiesgo(riesgoId);
      const ultima = previas.length > 0 ? previas[previas.length - 1]! : null;
      const estado = estadoDeAceptacion({
        decision: riesgo.decision,
        responsableId,
        historial,
        acciones,
        nivelAceptacion,
        aceptacion: ultima,
        hoy,
      });
      if (estado === 'sin_evaluar') throw new ConflictoError('sin_residual');
      if (estado === 'vigente' || estado === 'excepcional') throw new ConflictoError('ya_aceptado');

      const origen = origenResidual(riesgo.decision, acciones);
      const residual = origen === 'analisis' ? analisis : ultimoResidual(historial);
      if (residual === null) throw new ConflictoError('sin_residual');
      const { nivel: nivelResidual } = calcularNivel(residual.probabilidad, residual.impacto);
      const excepcional = superaNivelAceptacion(nivelResidual, nivelAceptacion);
      if (excepcional && autorizaId === null) throw new ConflictoError('requiere_excepcional');
      if (!excepcional && autorizaId !== null) throw new ParametroInvalidoError('excepcional');

      const fila: FilaAceptacion = {
        id: this.nuevoId(),
        riesgoId,
        numero: await c.aceptaciones.siguienteNumero(riesgoId),
        tipo: 'aceptacion',
        decision: riesgo.decision,
        analisisId: analisis.id,
        residualId: origen === 'analisis' ? null : residual.id,
        responsableId,
        nivelAceptacion,
        nivelResidualAceptado: nivelResidual,
        residualConfirmado: residualConfirmado(acciones),
        excepcional,
        autorizaId,
        vencimiento,
        constanciaTipo: constancia.tipo,
        constanciaReferencia: constancia.referencia,
        constanciaFecha: constancia.fecha,
        constanciaAutorizaTipo: constanciaAutoriza?.tipo ?? null,
        constanciaAutorizaReferencia: constanciaAutoriza?.referencia ?? null,
        constanciaAutorizaFecha: constanciaAutoriza?.fecha ?? null,
        nota,
        accionId: null,
        creadoPor: usuarioId,
        creadoEn: ahora,
      };
      if (!(await c.aceptaciones.agregar(fila))) throw new ConflictoError('aceptacion_repetida');
      await c.bitacora.registrar({
        empresaId,
        actor: { tipo: 'usuario', usuarioId },
        accion: 'riesgo.aceptado',
        resultado: 'ok',
        objeto: objetoRiesgo(riesgo.codigo),
        despues: { nivel_residual: nivelResidual, excepcional, autoriza: autorizaId !== null },
      });

      const avisos: AvisoAceptacion[] = [];
      if (!fila.residualConfirmado) avisos.push('residual_esperado');
      const previasPlan = await c.planes.listarDeRiesgo(riesgoId);
      if (estadoDelPlan(riesgo, acciones, previasPlan, this.hash).estado !== 'aprobado') avisos.push('plan_sin_aprobar');
      if (usuarioId === responsableId || (excepcional && (autorizaId === responsableId || autorizaId === usuarioId))) avisos.push('roles_coincidentes');
      return { id: fila.id, numero: fila.numero, nivelResidual, nivelAceptacion, excepcional, estado: excepcional ? 'excepcional' : 'vigente', avisos };
    });
  }
}

export interface EntradaEvitar {
  readonly empresaId: string;
  readonly usuarioId: string;
  readonly riesgoId: string;
  /** La acción de eliminación que ya está hecha. */
  readonly accionId: string;
  /** Por qué la actividad ya no aplica (obligatoria). */
  readonly nota: string;
}

/**
 * Confirma «evitar» (H5.2): con la acción de eliminación hecha no hay residual ni aceptación que registrar. Queda la fecha y la nota de por qué
 * ya no aplica.
 */
export class ConfirmarEvitarUseCase {
  constructor(
    private readonly unidad: Unidad,
    private readonly autorizacion: AutorizacionPort,
    private readonly reloj: Reloj,
    private readonly nuevoId: NuevoId,
  ) {}

  async ejecutar(entrada: EntradaEvitar): Promise<{ readonly id: string; readonly numero: number }> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.gestionar', empresaId);
    const riesgoId = validarUuid(entrada.riesgoId, 'riesgoId');
    const accionId = validarUuid(entrada.accionId, 'accionId');
    const nota = exigirTexto(entrada.nota, 'nota', NOTA_ACEPTACION_MAX);
    const ahora = this.reloj();
    return this.unidad.ejecutar(empresaId, async (c) => {
      const riesgo = await c.riesgos.obtener(riesgoId);
      if (!riesgo) throw new EntradaNoEncontradaError();
      if (!riesgo.vigente) throw new ConflictoError('retirado');
      if (riesgo.decision !== 'evitar') throw new ConflictoError('no_es_evitar');
      const acciones = await c.acciones.listarDeRiesgo(riesgoId);
      const accion = acciones.find((a) => a.id === accionId);
      if (!accion) throw new ParametroInvalidoError('accionId');
      if (!accion.cuenta || accion.tipo !== 'eliminacion_actividad' || accion.estado !== 'hecha') throw new ConflictoError('eliminacion_no_hecha');
      const historial = await c.evaluacionesRiesgo.listar(riesgoId);
      const analisis = analisisVigenteDe(historial);
      if (analisis === null) throw new ConflictoError('sin_analisis');
      const previas = await c.aceptaciones.listarDeRiesgo(riesgoId);
      if (previas.some((p) => p.tipo === 'evitar_confirmado')) throw new ConflictoError('ya_confirmado');
      const fila: FilaAceptacion = {
        id: this.nuevoId(),
        riesgoId,
        numero: await c.aceptaciones.siguienteNumero(riesgoId),
        tipo: 'evitar_confirmado',
        decision: 'evitar',
        analisisId: analisis.id,
        residualId: null,
        responsableId: null,
        nivelAceptacion: null,
        nivelResidualAceptado: null,
        residualConfirmado: residualConfirmado(acciones),
        excepcional: false,
        autorizaId: null,
        vencimiento: null,
        constanciaTipo: null,
        constanciaReferencia: null,
        constanciaFecha: null,
        constanciaAutorizaTipo: null,
        constanciaAutorizaReferencia: null,
        constanciaAutorizaFecha: null,
        nota,
        accionId,
        creadoPor: usuarioId,
        creadoEn: ahora,
      };
      if (!(await c.aceptaciones.agregar(fila))) throw new ConflictoError('aceptacion_repetida');
      await c.bitacora.registrar({
        empresaId,
        actor: { tipo: 'usuario', usuarioId },
        accion: 'evitar.confirmado',
        resultado: 'ok',
        objeto: objetoRiesgo(riesgo.codigo),
      });
      return { id: fila.id, numero: fila.numero };
    });
  }
}

/**
 * Estado de aceptación de un riesgo leído de la base, con la misma regla que usa el caso de uso al aceptar.
 * Nulo si el riesgo no existe en la empresa. La usan las pruebas de integración y la lectura del riesgo.
 */
export const estadoDelRiesgo = async (c: ContextoCertificacion, riesgoId: string, hoy: string): Promise<EstadoAceptacion | null> => {
  const riesgo = await c.riesgos.obtener(riesgoId);
  if (!riesgo) return null;
  const criterios = await c.criterios.vigente();
  const previas = await c.aceptaciones.listarDeRiesgo(riesgoId);
  return estadoDeAceptacion({
    decision: riesgo.decision,
    responsableId: riesgo.responsableId,
    historial: await c.evaluacionesRiesgo.listar(riesgoId),
    acciones: await c.acciones.listarDeRiesgo(riesgoId),
    nivelAceptacion: criterios?.nivelAceptacion ?? null,
    aceptacion: previas.length > 0 ? previas[previas.length - 1]! : null,
    hoy,
  });
};

export interface EstadoAceptacionDto {
  readonly estado: EstadoAceptacion;
}

/** El estado de la aceptación de un riesgo, calculado hoy. Lo puede leer quien ve riesgos. Otra empresa o un riesgo inexistente: 404. */
export class ObtenerAceptacionUseCase {
  constructor(private readonly unidad: Unidad, private readonly autorizacion: AutorizacionPort, private readonly reloj: Reloj) {}

  async ejecutar(entrada: { empresaId: string; usuarioId: string; riesgoId: string }): Promise<EstadoAceptacionDto> {
    const { empresaId, usuarioId } = identificar(entrada.empresaId, entrada.usuarioId);
    await exigirPermiso(this.autorizacion, usuarioId, 'riesgos.ver', empresaId);
    const riesgoId = validarUuid(entrada.riesgoId, 'riesgoId');
    const hoy = hoyEnEcuador(this.reloj());
    return this.unidad.ejecutar(empresaId, async (c) => {
      const estado = await estadoDelRiesgo(c, riesgoId, hoy);
      if (estado === null) throw new EntradaNoEncontradaError();
      return { estado };
    });
  }
}

/**
 * El estado de aceptación de TODOS los riesgos de una lista, con los datos ya leídos en bloque. Usa la misma regla que
 * `estadoDelRiesgo` y que el caso de uso al aceptar: así la lista nunca dice una cosa y el detalle otra.
 */

