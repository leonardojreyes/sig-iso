import type { AceptacionRepositoryPort, FilaAceptacion } from '../aceptacion.port.js';
// Fakes en memoria de la gestión de riesgos completa (ADR 038). Igual que `fakes.ts`: separan por empresa y revierten si la acción falla,
// pero NO emulan las claves foráneas ni la RLS: eso lo demuestran las pruebas con PostgreSQL real.
import type { EmpresaId } from '@sig/tenancy';
import type { AccionTratamiento } from '../../domain/accion-tratamiento.js';
import type { Activo } from '../../domain/activo.js';
import type { AprobacionPlan } from '../../domain/plan.js';
import type { AccionTratamientoRepositoryPort, PlanAprobacionRepositoryPort } from '../acciones.port.js';
import type { EvaluacionRiesgo } from '../../domain/evaluacion-riesgo.js';
import type { EvaluacionRiesgoRepositoryPort } from '../evaluaciones-riesgo.port.js';
import type { CriteriosRepositoryPort, FilaCriterios } from '../criterios.port.js';
import type { ActivoRepositoryPort, LigaRiesgoActivoFila, RiesgoActivoRepositoryPort } from '../activos.port.js';

export class EstadoRiesgosFalso {
  /** `id` → activo (cada uno lleva su empresa). */
  activos = new Map<string, Activo>();
  /** `empresa|riesgo|activo`. */
  ligasActivo = new Set<string>();
  /** `empresa|versión` → criterios. */
  criterios = new Map<string, FilaCriterios>();
  /** `id` → evaluación de riesgo (cada una lleva su empresa). */
  evaluacionesRiesgo = new Map<string, EvaluacionRiesgo>();
  /** `id` → acción de tratamiento (cada una lleva su empresa). */
  acciones = new Map<string, AccionTratamiento>();
  /** `id` → aprobación del plan (cada una lleva su empresa). */
  aprobaciones = new Map<string, AprobacionPlan>();
  /** `id` → aceptación del residual (cada una lleva su empresa). */
  aceptaciones = new Map<string, FilaAceptacion>();
  /** `id` → empresa de cada aceptación (la fila no lleva la empresa; la lectura por empresa la necesita). */
  aceptacionesEmpresa = new Map<string, string>();
  /** Si se pone, la próxima escritura de activo devuelve «falso» (otra persona escribió en medio). */
  carrera = false;

  copiar(): EstadoRiesgosFalso['__copia'] {
    return { a: new Map(this.activos), la: new Set(this.ligasActivo), cr: new Map(this.criterios), er: new Map(this.evaluacionesRiesgo), ac: new Map(this.acciones), ap: new Map(this.aprobaciones), ac2: new Map(this.aceptaciones), ae: new Map(this.aceptacionesEmpresa) };
  }
  declare __copia: { a: Map<string, Activo>; la: Set<string>; cr: Map<string, FilaCriterios>; er: Map<string, EvaluacionRiesgo>; ac: Map<string, AccionTratamiento>; ap: Map<string, AprobacionPlan>; ac2: Map<string, FilaAceptacion>; ae: Map<string, string> };
  restaurar(c: EstadoRiesgosFalso['__copia']): void {
    this.activos = c.a;
    this.ligasActivo = c.la;
    this.criterios = c.cr;
    this.evaluacionesRiesgo = c.er;
    this.acciones = c.ac;
    this.aprobaciones = c.ap;
    this.aceptaciones = c.ac2;
    this.aceptacionesEmpresa = c.ae;
  }
}

/** Lo que el repositorio de evaluaciones toma prestado del resto del estado falso: el código de un riesgo y los hechos ya registrados. */
export interface AyudasEvaluacionFalsas {
  readonly codigoDeRiesgo: (riesgoId: string) => string | null;
  readonly objetosMigradaRegistrados: () => readonly string[];
}

export const crearRepositoriosRiesgosFalsos = (
  estado: EstadoRiesgosFalso,
  empresaId: EmpresaId,
  ayudas: AyudasEvaluacionFalsas,
): { activos: ActivoRepositoryPort; ligasActivo: RiesgoActivoRepositoryPort; criterios: CriteriosRepositoryPort; evaluacionesRiesgo: EvaluacionRiesgoRepositoryPort; acciones: AccionTratamientoRepositoryPort; planes: PlanAprobacionRepositoryPort; aceptaciones: AceptacionRepositoryPort } => {
  const propios = (): Activo[] => [...estado.activos.values()].filter((a) => a.empresaId === empresaId);
  const activos: ActivoRepositoryPort = {
    listar: async () => propios().sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true })),
    obtener: async (id) => propios().find((a) => a.id === id) ?? null,
    siguienteNumero: async () => Math.max(0, ...propios().map((a) => Number(a.codigo.slice(2)))) + 1,
    crear: async (a) => {
      if (estado.carrera || propios().some((x) => x.codigo === a.codigo)) return false;
      estado.activos.set(a.id, a);
      return true;
    },
    actualizar: async (a, _u, _t, esperada) => {
      const actual = propios().find((x) => x.id === a.id);
      if (estado.carrera || !actual || actual.version !== esperada) return false;
      estado.activos.set(a.id, a);
      return true;
    },
  };
  const clave = (r: string, a: string) => `${empresaId}|${r}|${a}`;
  const ligasActivo: RiesgoActivoRepositoryPort = {
    listar: async (): Promise<readonly LigaRiesgoActivoFila[]> =>
      [...estado.ligasActivo]
        .filter((k) => k.startsWith(`${empresaId}|`))
        .map((k) => k.split('|'))
        .map(([, riesgoId, activoId]) => ({ riesgoId: riesgoId as string, activoId: activoId as string })),
    contarDeRiesgo: async (riesgoId) => [...estado.ligasActivo].filter((k) => k.startsWith(`${empresaId}|${riesgoId}|`)).length,
    agregar: async (r, a) => {
      if (estado.ligasActivo.has(clave(r, a))) return false;
      estado.ligasActivo.add(clave(r, a));
      return true;
    },
    quitar: async (r, a) => estado.ligasActivo.delete(clave(r, a)),
  };
  const criterios: CriteriosRepositoryPort = {
    vigente: async () => {
      const propias = [...estado.criterios.entries()].filter(([k]) => k.startsWith(`${empresaId}|`)).map(([, v]) => v);
      return propias.sort((a, b) => b.version - a.version)[0] ?? null;
    },
    crear: async (version, d, usuarioId, ahora) => {
      if (estado.carrera || estado.criterios.has(`${empresaId}|${version}`)) return false;
      estado.criterios.set(`${empresaId}|${version}`, { version, ...d, creadoPor: usuarioId, creadoEn: ahora });
      return true;
    },
  };
  const propiasEv = (): EvaluacionRiesgo[] => [...estado.evaluacionesRiesgo.values()].filter((e) => e.empresaId === empresaId);
  const evaluacionesRiesgo: EvaluacionRiesgoRepositoryPort = {
    listarDeEmpresa: async () =>
      [...estado.evaluacionesRiesgo.values()].filter((e) => e.empresaId === empresaId).sort((a, b) => (a.riesgoId === b.riesgoId ? a.numero - b.numero : a.riesgoId < b.riesgoId ? -1 : 1)),
    ultimasFechas: async () =>
      new Map(propiasEv().filter((e) => e.tipo !== 'residual').sort((a, b) => a.numero - b.numero).map((e) => [e.riesgoId, e.creadoEn])),
    listar: async (riesgoId) => propiasEv().filter((e) => e.riesgoId === riesgoId).sort((a, b) => a.numero - b.numero),
    agregar: async (e) => {
      if (estado.carrera || propiasEv().some((x) => x.riesgoId === e.riesgoId && x.numero === e.numero)) return false;
      estado.evaluacionesRiesgo.set(e.id, e);
      return true;
    },
    migradasSinHecho: async () => {
      const hechos = new Set(ayudas.objetosMigradaRegistrados());
      return propiasEv()
        .filter((e) => e.migrada)
        .map((e) => ({ riesgoCodigo: ayudas.codigoDeRiesgo(e.riesgoId) ?? '', numero: e.numero }))
        .filter((m) => m.riesgoCodigo !== '' && !hechos.has(`evaluacion_riesgo:${m.riesgoCodigo}.E${m.numero}`))
        .sort((a, b) => a.riesgoCodigo.localeCompare(b.riesgoCodigo, 'es', { numeric: true }) || a.numero - b.numero);
    },
  };
  const propiasAc = (): AccionTratamiento[] =>
    [...estado.acciones.values()].filter((a) => a.empresaId === empresaId).sort((a, b) => a.riesgoId.localeCompare(b.riesgoId) || a.numero - b.numero);
  const acciones: AccionTratamientoRepositoryPort = {
    listar: async () => propiasAc(),
    listarDeRiesgo: async (riesgoId) => propiasAc().filter((a) => a.riesgoId === riesgoId),
    obtener: async (id) => propiasAc().find((a) => a.id === id) ?? null,
    siguienteNumero: async (riesgoId) => Math.max(0, ...propiasAc().filter((a) => a.riesgoId === riesgoId).map((a) => a.numero)) + 1,
    crear: async (a) => {
      if (estado.carrera || propiasAc().some((x) => x.riesgoId === a.riesgoId && x.numero === a.numero)) return false;
      estado.acciones.set(a.id, a);
      return true;
    },
    actualizar: async (a, _u, _t, esperada) => {
      const actual = propiasAc().find((x) => x.id === a.id);
      if (estado.carrera || !actual || actual.version !== esperada) return false;
      estado.acciones.set(a.id, a);
      return true;
    },
  };
  const planes: PlanAprobacionRepositoryPort = {
    listarDeRiesgo: async (riesgoId) =>
      [...estado.aprobaciones.values()].filter((p) => p.empresaId === empresaId && p.riesgoId === riesgoId).sort((a, b) => a.numero - b.numero),
    listarDeEmpresa: async () =>
      [...estado.aprobaciones.values()].filter((p) => p.empresaId === empresaId).sort((a, b) => a.riesgoId.localeCompare(b.riesgoId) || a.numero - b.numero),
    agregar: async (p) => {
      if (estado.carrera || [...estado.aprobaciones.values()].some((x) => x.empresaId === empresaId && x.riesgoId === p.riesgoId && x.numero === p.numero)) return false;
      estado.aprobaciones.set(p.id, p);
      return true;
    },
  };
  const propiasAceptaciones = (riesgoId: string) => [...estado.aceptaciones.values()].filter((f) => f.riesgoId === riesgoId).sort((a, b) => a.numero - b.numero);
  const aceptaciones: AceptacionRepositoryPort = {
    listarDeEmpresa: async () =>
      [...estado.aceptaciones.values()]
        .filter((f) => estado.aceptacionesEmpresa.get(f.id) === empresaId)
        .sort((a, b) => (a.riesgoId === b.riesgoId ? a.numero - b.numero : a.riesgoId < b.riesgoId ? -1 : 1)),
    listarDeRiesgo: async (riesgoId) => propiasAceptaciones(riesgoId),
    siguienteNumero: async (riesgoId) => Math.max(0, ...propiasAceptaciones(riesgoId).map((f) => f.numero)) + 1,
    agregar: async (f) => {
      if (estado.carrera || propiasAceptaciones(f.riesgoId).some((x) => x.numero === f.numero)) return false;
      estado.aceptaciones.set(f.id, f);
      estado.aceptacionesEmpresa.set(f.id, empresaId);
      return true;
    },
  };
  return { activos, ligasActivo, criterios, evaluacionesRiesgo, acciones, planes, aceptaciones };
};
