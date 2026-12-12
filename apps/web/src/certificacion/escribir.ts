// Escrituras de alcance y diagnóstico desde la web. La web NO decide nada: reenvía a la API (que autoriza, valida y registra en la
// bitácora) con el token de la sesión; la empresa y la persona salen del token, nunca del formulario. Aquí solo se protege el
// formulario: método POST, `Origin` propio exacto, empresa de la dirección = empresa verificada, y se arma un cuerpo con una lista
// cerrada de campos. El resultado vuelve a la pantalla como un aviso de una lista cerrada (nunca texto de la API ni del usuario).
import type { DependenciasSesion } from '../auth/sesion';
import { crearServicioSesion } from '../auth/sesion';
import {
  SIN_CACHE,
  rechazoDeEmpresa,
  rechazoDeEscritura,
  rechazoDeMetodo,
  redirigir,
  type EntradaDeEmpresa,
} from '../auth/guardia-formulario';
import { UUID } from '../validacion/patrones';

export type AvisoEscritura =
  | 'guardado'
  | 'aprobado'
  | 'evaluado'
  | 'creado'
  | 'retirado'
  | 'mapeado'
  | 'desmapeado'
  | 'evidencia_subida'
  | 'evidencia_reemplazada'
  | 'evidencia_eliminada'
  | 'declaracion_aprobada'
  | 'declaracion_no_aprobada'
  | 'persona_aprobada'
  | 'solicitud_descartada'
  | 'rol_cambiado'
  | 'persona_dada_de_baja'
  | 'personas_conflicto'
  | 'sin_cambios'
  | 'motivo_guardado'
  | 'motivo_quitado'
  | 'referencia_guardada'
  | 'referencia_quitada'
  | 'riesgo_creado'
  | 'riesgo_retirado'
  | 'riesgo_revaluado'
  | 'riesgo_revisado'
  | 'vinculado'
  | 'desvinculado'
  | 'tratamiento_previsto'
  | 'tratamiento_quitado'
  | 'accion_creada'
  | 'estado_cambiado'
  | 'plan_aprobado'
  | 'residual_registrado'
  | 'riesgo_aceptado'
  | 'documento_creado'
  | 'documento_guardado'
  | 'documento_retirado'
  | 'documento_revisado'
  | 'distribucion_guardada'
  | 'documento_vinculado'
  | 'documento_desvinculado'
  | 'version_subida'
  | 'version_enviada'
  | 'version_devuelta'
  | 'version_aprobada'
  | 'version_descartada'
  | 'lectura_confirmada'
  | 'activo_creado'
  | 'activo_guardado'
  | 'activo_retirado'
  | 'activo_ligado'
  | 'activo_desligado'
  | 'criterios_guardados'
  | 'retencion_guardada'
  | 'proceso_guardado'
  | 'proceso_retirado'
  | 'relacion_guardada'
  | 'relacion_quitada'
  | 'programa_guardado'
  | 'programa_aprobado'
  | 'programa_motivo_guardado'
  | 'programa_motivo_quitado'
  | 'auditoria_planificada'
  | 'auditoria_guardada'
  | 'auditoria_reprogramada'
  | 'auditoria_cancelada'
  | 'auditoria_avanzada'
  | 'equipo_designado'
  | 'equipo_quitado'
  | 'lista_regenerada'
  | 'fila_evaluada'
  | 'pregunta_guardada'
  | 'pregunta_quitada'
  | 'hallazgo_registrado'
  | 'hallazgo_guardado'
  | 'hallazgo_anulado'
  | 'informe_emitido'
  | 'auditoria_cerrada'
  | 'sin_permiso'
  | 'no_valido'
  | 'archivo_grande'
  | 'tipo_no_permitido'
  | 'no_encontrado'
  | 'conflicto'
  | 'no_disponible';
const AVISOS: readonly string[] = [
  'guardado',
  'aprobado',
  'evaluado',
  'creado',
  'retirado',
  'mapeado',
  'desmapeado',
  'evidencia_subida',
  'evidencia_reemplazada',
  'evidencia_eliminada',
  'declaracion_aprobada',
  'declaracion_no_aprobada',
  'persona_aprobada',
  'solicitud_descartada',
  'rol_cambiado',
  'persona_dada_de_baja',
  'personas_conflicto',
  'sin_cambios',
  'motivo_guardado',
  'motivo_quitado',
  'referencia_guardada',
  'referencia_quitada',
  'riesgo_creado',
  'riesgo_retirado',
  'riesgo_revaluado',
  'riesgo_revisado',
  'vinculado',
  'desvinculado',
  'tratamiento_previsto',
  'tratamiento_quitado',
  'accion_creada',
  'estado_cambiado',
  'plan_aprobado',
  'residual_registrado',
  'riesgo_aceptado',
  'documento_creado',
  'documento_guardado',
  'documento_retirado',
  'documento_revisado',
  'distribucion_guardada',
  'documento_vinculado',
  'documento_desvinculado',
  'version_subida',
  'version_enviada',
  'version_devuelta',
  'version_aprobada',
  'version_descartada',
  'lectura_confirmada',
  'activo_creado',
  'activo_guardado',
  'activo_retirado',
  'activo_ligado',
  'activo_desligado',
  'criterios_guardados',
  'retencion_guardada',
  'proceso_guardado',
  'proceso_retirado',
  'relacion_guardada',
  'relacion_quitada',
  'programa_guardado',
  'programa_aprobado',
  'programa_motivo_guardado',
  'programa_motivo_quitado',
  'auditoria_planificada',
  'auditoria_guardada',
  'auditoria_reprogramada',
  'auditoria_cancelada',
  'auditoria_avanzada',
  'equipo_designado',
  'equipo_quitado',
  'lista_regenerada',
  'fila_evaluada',
  'pregunta_guardada',
  'pregunta_quitada',
  'hallazgo_registrado',
  'hallazgo_guardado',
  'hallazgo_anulado',
  'informe_emitido',
  'auditoria_cerrada',
  'sin_permiso',
  'no_valido',
  'archivo_grande',
  'tipo_no_permitido',
  'no_encontrado',
  'conflicto',
  'no_disponible',
];

/** Aviso que viaja en la dirección (`?aviso=`); lo desconocido se ignora. */
export const leerAvisoEscritura = (sp: Readonly<Record<string, string | readonly string[] | undefined>>): AvisoEscritura | null =>
  typeof sp.aviso === 'string' && AVISOS.includes(sp.aviso) ? (sp.aviso as AvisoEscritura) : null;

export interface Entrada extends EntradaDeEmpresa {
  readonly deps: DependenciasSesion;
  /** El recurso de la dirección (por ejemplo, el control o la evidencia): se exige un UUID o responde 404, como una empresa distinta. */
  readonly id?: string;
}

/** 25 MB: lo que acepta la API por archivo. */
export const ARCHIVO_MAX = 26_214_400;
/** Un cuerpo vacío a propósito (la operación de la API no lleva cuerpo). */
export const SIN_CUERPO = Symbol('sin_cuerpo');
type Cuerpo = Record<string, unknown> | FormData | typeof SIN_CUERPO | 'archivo_grande' | null;
export interface Operacion {
  /** Pantalla a la que se vuelve (`/e/<empresa>/<pantalla>`). */
  readonly pantalla: 'alcance' | 'diagnostico' | 'controles' | 'declaracion' | 'personas' | 'riesgos' | 'documentos' | 'auditoria' | 'activos' | 'criterios';
  /** Ruta (tras `/e/<empresa>/`) a la que se vuelve si no es `pantalla`; recibe el formulario (si se pudo leer) y el recurso de la dirección. */
  readonly volverA?: (f: FormData | null, id: string | null) => string;
  readonly metodoApi: 'PUT' | 'POST';
  /** Ruta de la API; puede depender del formulario (el id del recurso, ya validado). `null` si el formulario no trae lo mínimo. */
  readonly rutaApi: string | ((f: FormData, id: string | null) => string | null);
  /**
   * Cuerpo ya armado con campos conocidos (JSON o `FormData` para un archivo), `SIN_CUERPO`, `'archivo_grande'` o `null` si el
   * formulario no trae lo mínimo.
   */
  readonly cuerpo: (f: FormData, id: string | null) => Cuerpo;
  /** Exige que la dirección traiga un UUID (`entrada.id`). */
  readonly conId?: boolean;
  /** Si la petición declara más bytes que esto, se responde «archivo grande» SIN leer el cuerpo. */
  readonly limiteCuerpo?: number;
  /** Tiempo máximo de la llamada a la API; las subidas necesitan más. */
  readonly tiempoMs?: number;
  /** Aviso cuando la API responde 200, 201 o 204 (puede depender de cuál). */
  readonly exito: AvisoEscritura | ((estado: number) => AvisoEscritura);
  /** La operación no usa ningún dato del formulario: no se lee el cuerpo (un POST vacío, sin tipo de contenido, también vale). */
  readonly sinFormulario?: boolean;
  /** Aviso cuando la API responde 409, si la operación tiene uno propio (por omisión, «conflicto»). */
  readonly conflicto?: AvisoEscritura;
  /** Se conserva en la dirección al volver (filtros de la pantalla), ya validado. */
  readonly conservar?: (f: FormData) => string;
}

export const campo = (f: FormData, nombre: string): string | null => {
  const v = f.get(nombre);
  return typeof v === 'string' ? v : null;
};
export const opcional = (f: FormData, nombre: string): string | null => {
  const v = campo(f, nombre)?.trim();
  return v ? v : null;
};

export const reenviar = async (peticion: Request, entrada: Entrada, op: Operacion): Promise<Response> => {
  const { config } = entrada.deps;
  const rechazo = rechazoDeEscritura(peticion, config.origen, entrada);
  if (rechazo) return rechazo;
  const slug = entrada.slugVerificado as string;
  let id: string | null = null;
  if (op.conId) {
    if (!entrada.id || !UUID.test(entrada.id)) return new Response(null, { status: 404, headers: SIN_CACHE });
    id = entrada.id.toLowerCase();
  }
  const destino = (f: FormData | null): string => op.volverA?.(f, id) ?? op.pantalla;

  const aIngresar = (cookies: readonly string[]): Response =>
    redirigir(`${config.origen}/auth/login?retorno=${encodeURIComponent(`/e/${slug}/${destino(null)}`)}`, cookies);

  // Una subida que ya declara más bytes de los permitidos se rechaza sin leer el cuerpo (no se carga un archivo enorme en memoria).
  // Los formularios sin archivo llevan un tope propio (64 KB): un cuerpo mayor no aporta nada y no se lee.
  const declarado = Number(peticion.headers.get('content-length'));
  const limite = op.limiteCuerpo ?? LIMITE_FORMULARIO_BYTES;
  if (Number.isFinite(declarado) && declarado > limite)
    return redirigir(`${config.origen}/e/${slug}/${destino(null)}?aviso=${op.limiteCuerpo === undefined ? 'no_valido' : 'archivo_grande'}`, []);
  // Sin sesión no se lee ni un byte del cuerpo (una subida puede pesar hasta 25 MB): primero se abre la cookie, que es local.
  const servicio = crearServicioSesion(entrada.deps);
  const sesion = await servicio.leer(peticion);
  if (!sesion) return aIngresar([]);
  let formulario: FormData;
  if (op.sinFormulario) formulario = new FormData();
  else {
    try {
      formulario = await peticion.formData();
    } catch {
      return redirigir(`${config.origen}/e/${slug}/${destino(null)}?aviso=no_valido`, []);
    }
  }
  const volver = (aviso: AvisoEscritura, cookies: readonly string[]): Response => {
    const conservado = new URLSearchParams(op.conservar?.(formulario) ?? '');
    conservado.set('aviso', aviso);
    return redirigir(`${config.origen}/e/${slug}/${destino(formulario)}?${conservado}`, cookies);
  };

  const cuerpo = op.cuerpo(formulario, id);
  const rutaApi = typeof op.rutaApi === 'string' ? op.rutaApi : op.rutaApi(formulario, id);
  if (cuerpo === 'archivo_grande') return volver('archivo_grande', []);
  if (!cuerpo || !rutaApi) return volver('no_valido', []);
  const acceso = await servicio.obtenerAcceso(sesion);
  if (!acceso.ok)
    return acceso.motivo === 'expirada' ? aIngresar([acceso.limpiarCookie ?? servicio.borrarCookie()]) : volver('no_disponible', []);
  const cookies = acceso.nuevaCookie ? [acceso.nuevaCookie] : [];

  let estado: number | null;
  try {
    const r = await entrada.deps.fetchFn(`${config.apiUrl}${rutaApi}`, {
      method: op.metodoApi,
      // Con un `FormData` no se pone Content-Type: lo arma `fetch` con el delimitador. Sin cuerpo, tampoco.
      headers: {
        authorization: `Bearer ${acceso.acceso}`,
        accept: 'application/json',
        ...(cuerpo instanceof FormData || cuerpo === SIN_CUERPO ? {} : { 'content-type': 'application/json' }),
      },
      ...(cuerpo === SIN_CUERPO ? {} : { body: cuerpo instanceof FormData ? cuerpo : JSON.stringify(cuerpo) }),
      signal: AbortSignal.timeout(op.tiempoMs ?? 10_000),
      redirect: 'error',
      cache: 'no-store',
    });
    estado = r.status;
  } catch {
    estado = null;
  }
  if (estado === 401) {
    entrada.deps.almacen.borrar(sesion.sid);
    return aIngresar([servicio.borrarCookie()]);
  }
  if (estado === 200 || estado === 201 || estado === 204)
    return volver(typeof op.exito === 'function' ? op.exito(estado) : op.exito, cookies);
  if (estado === 400) return volver('no_valido', cookies);
  if (estado === 403) return volver('sin_permiso', cookies);
  if (estado === 404) return volver('no_encontrado', cookies);
  if (estado === 409) return volver(op.conflicto ?? 'conflicto', cookies);
  if (estado === 413) return volver('archivo_grande', cookies);
  if (estado === 415) return volver('tipo_no_permitido', cookies);
  return volver('no_disponible', cookies);
};

const NORMA = /^[A-Za-z0-9 :./-]{1,60}$/;

export const guardarAlcance = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'alcance',
    metodoApi: 'PUT',
    rutaApi: '/alcances',
    exito: 'guardado',
    cuerpo: (f) => {
      const norma = campo(f, 'norma');
      const texto = campo(f, 'texto')?.trim();
      return norma && NORMA.test(norma) && texto ? { norma, texto } : null;
    },
  });

export const aprobarAlcance = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'alcance',
    metodoApi: 'POST',
    rutaApi: '/alcances/aprobacion',
    exito: 'aprobado',
    cuerpo: (f) => {
      const norma = campo(f, 'norma');
      return norma && NORMA.test(norma) ? { norma } : null;
    },
  });

const ESTADOS = ['cumple', 'parcial', 'no_cumple', 'no_aplica'];
const CODIGO = /^[a-z0-9-]{1,64}$/;
const ID = /^[a-z0-9][a-z0-9.-]{0,40}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export const evaluarEntrada = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'diagnostico',
    metodoApi: 'PUT',
    rutaApi: '/diagnostico/evaluaciones',
    exito: 'evaluado',
    // Se vuelve al diagnóstico con los mismos filtros (el formulario los trae como campos ocultos `f_*`).
    conservar: (f) => {
      const p = new URLSearchParams();
      for (const k of ['q', 'norma', 'tipo', 'estado'] as const) {
        const v = campo(f, `f_${k}`);
        if (v && v.length <= 80) p.set(k, v);
      }
      return p.toString();
    },
    cuerpo: (f) => {
      const libreriaCodigo = campo(f, 'libreriaCodigo');
      const idEstable = campo(f, 'idEstable');
      const estado = campo(f, 'estado');
      if (!libreriaCodigo || !CODIGO.test(libreriaCodigo) || !idEstable || !ID.test(idEstable) || !estado || !ESTADOS.includes(estado))
        return null;
      const version = campo(f, 'version');
      if (version !== null && !/^\d{1,9}$/.test(version)) return null;
      const fecha = opcional(f, 'fechaObjetivo');
      if (fecha !== null && !FECHA.test(fecha)) return null;
      const responsable = opcional(f, 'responsableId');
      if (responsable !== null && !UUID.test(responsable)) return null;
      return {
        libreriaCodigo,
        idEstable,
        estado,
        comentario: opcional(f, 'comentario'),
        fechaObjetivo: fecha,
        ...(responsable ? { responsableId: responsable } : {}),
        versionEsperada: version === null ? 0 : Number(version),
      };
    },
  });

// ---- Controles de la empresa y mapeos (M3)

const CODIGO_CONTROL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/;
const NORMA_FILTRO = /^[A-Za-z0-9 :./-]{1,60}$/;

/** Filtros del marco que se conservan al volver (`f_norma`, `f_retirados`), ya validados. */
const conservarControles = (f: FormData): string => {
  const p = new URLSearchParams();
  const norma = campo(f, 'f_norma');
  if (norma && NORMA_FILTRO.test(norma)) p.set('norma', norma);
  if (campo(f, 'f_retirados') === 'true') p.set('retirados', 'true');
  return p.toString();
};
const idControl = (f: FormData): string | null => {
  const id = campo(f, 'id');
  return id && UUID.test(id) ? id.toLowerCase() : null;
};
const versionControl = (f: FormData): number | null => {
  const v = campo(f, 'version');
  return v !== null && /^\d{1,9}$/.test(v) && Number(v) >= 1 ? Number(v) : null;
};

export const crearControl = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'controles',
    metodoApi: 'POST',
    rutaApi: '/controles',
    exito: 'creado',
    conservar: conservarControles,
    cuerpo: (f) => {
      const codigo = campo(f, 'codigo')?.trim();
      const nombre = campo(f, 'nombre')?.trim();
      if (!codigo || !CODIGO_CONTROL.test(codigo) || !nombre) return null;
      return { codigo, nombre, descripcion: opcional(f, 'descripcion') };
    },
  });

export const cambiarControl = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'controles',
    metodoApi: 'PUT',
    rutaApi: (f) => {
      const id = idControl(f);
      return id ? `/controles/${id}` : null;
    },
    exito: 'guardado',
    conservar: conservarControles,
    cuerpo: (f) => {
      const version = versionControl(f);
      const nombre = campo(f, 'nombre')?.trim();
      if (version === null || !nombre) return null;
      return { versionEsperada: version, nombre, descripcion: opcional(f, 'descripcion') };
    },
  });

export const retirarControl = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'controles',
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idControl(f);
      return id ? `/controles/${id}/retiro` : null;
    },
    exito: 'retirado',
    conservar: conservarControles,
    cuerpo: (f) => {
      const version = versionControl(f);
      return version === null ? null : { versionEsperada: version };
    },
  });

/** El mapeo llega como `entrada` = «<código de librería>|<id estable>» (una sola opción del desplegable). */
const entradaDeMapeo = (f: FormData): { libreriaCodigo: string; idEstable: string } | null => {
  const [libreriaCodigo, idEstable, ...resto] = (campo(f, 'entrada') ?? '').split('|');
  return resto.length === 0 && libreriaCodigo && idEstable && CODIGO.test(libreriaCodigo) && ID.test(idEstable)
    ? { libreriaCodigo, idEstable }
    : null;
};

export const mapearControl = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'controles',
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idControl(f);
      return id ? `/controles/${id}/mapeos` : null;
    },
    // 201 = se creó; 200 = ya existía (no es un error).
    exito: (estado) => (estado === 201 ? 'mapeado' : 'sin_cambios'),
    conservar: conservarControles,
    cuerpo: entradaDeMapeo,
  });

export const desmapearControl = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'controles',
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idControl(f);
      return id ? `/controles/${id}/mapeos/eliminacion` : null;
    },
    exito: 'desmapeado',
    conservar: conservarControles,
    cuerpo: entradaDeMapeo,
  });

// ---- Evidencias con archivo (M4)

const FECHA_DIRECCION = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS_EVIDENCIA = ['documento', 'registro'];
/** Un título de evidencia: 1 a 120 caracteres, ya recortado (la API aplica las mismas reglas). */
const tituloEvidencia = (f: FormData): string | null | undefined => {
  const v = opcional(f, 'titulo');
  return v === null ? undefined : v.length <= 120 ? v : null;
};

/** El archivo del formulario: presente, no vacío; `'grande'` si pasa de 25 MB; `null` si no es un archivo. */
const archivoDe = (f: FormData): File | 'grande' | null => {
  const a = f.get('archivo');
  if (!(a instanceof File) || a.size === 0) return null;
  return a.size > ARCHIVO_MAX ? 'grande' : a;
};

/**
 * Arma el cuerpo multipart para la API con los campos en el ORDEN que exige (primero los de texto, al final el archivo), sin importar
 * en qué orden los mandó el navegador. Solo pasan los campos conocidos y ya validados.
 */
const cuerpoEvidencia = (f: FormData, o: { tipoObligatorio: boolean; tituloObligatorio: boolean }): Cuerpo => {
  const archivo = archivoDe(f);
  if (archivo === 'grande') return 'archivo_grande';
  const tipo = opcional(f, 'tipo');
  const titulo = tituloEvidencia(f);
  const fechaHecho = opcional(f, 'fechaHecho');
  const vigenteHasta = opcional(f, 'vigenteHasta');
  if (!archivo || titulo === null || !fechaHecho || !FECHA_DIRECCION.test(fechaHecho)) return null;
  if ((o.tipoObligatorio && !tipo) || (tipo !== null && !TIPOS_EVIDENCIA.includes(tipo))) return null;
  if (o.tituloObligatorio && titulo === undefined) return null;
  if (vigenteHasta !== null && !FECHA_DIRECCION.test(vigenteHasta)) return null;
  const salida = new FormData();
  if (tipo) salida.append('tipo', tipo);
  if (titulo !== undefined) salida.append('titulo', titulo);
  salida.append('fechaHecho', fechaHecho);
  if (vigenteHasta) salida.append('vigenteHasta', vigenteHasta);
  salida.append('archivo', archivo, archivo.name.slice(0, 200));
  return salida;
};

/** El control al que se vuelve tras reemplazar o eliminar (campo oculto `control`), solo si es un UUID. */
const controlDeVuelta = (f: FormData | null): string | null => {
  const c = f ? campo(f, 'control') : null;
  return c && UUID.test(c) ? c.toLowerCase() : null;
};
const paginaDelControl = (_f: FormData | null, id: string | null): string => (id ? `controles/${id}` : 'controles');
const paginaDeLaEvidencia = (f: FormData | null): string => {
  const c = controlDeVuelta(f);
  return c ? `controles/${c}` : 'controles';
};
const conservarHistoricas = (f: FormData): string => (campo(f, 'f_historicas') === 'true' ? 'historicas=true' : '');

export const subirEvidencia = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'controles',
    volverA: paginaDelControl,
    conId: true,
    metodoApi: 'POST',
    rutaApi: (_f, id) => (id ? `/controles/${id}/evidencias` : null),
    exito: 'evidencia_subida',
    limiteCuerpo: ARCHIVO_MAX + 256 * 1024,
    tiempoMs: 120_000,
    conservar: conservarHistoricas,
    cuerpo: (f) => cuerpoEvidencia(f, { tipoObligatorio: true, tituloObligatorio: true }),
  });

export const reemplazarEvidencia = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'controles',
    volverA: paginaDeLaEvidencia,
    conId: true,
    metodoApi: 'POST',
    rutaApi: (_f, id) => (id ? `/evidencias/${id}/reemplazo` : null),
    exito: 'evidencia_reemplazada',
    limiteCuerpo: ARCHIVO_MAX + 256 * 1024,
    tiempoMs: 120_000,
    conservar: conservarHistoricas,
    cuerpo: (f) => cuerpoEvidencia(f, { tipoObligatorio: false, tituloObligatorio: false }),
  });

export const eliminarEvidencia = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'controles',
    volverA: paginaDeLaEvidencia,
    conId: true,
    metodoApi: 'POST',
    rutaApi: (_f, id) => (id ? `/evidencias/${id}/eliminacion` : null),
    exito: 'evidencia_eliminada',
    conservar: conservarHistoricas,
    cuerpo: () => SIN_CUERPO,
  });

export const TIPOS_DESCARGA: readonly string[] = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];

export interface ParametrosDescarga {
  /** La dirección debe traer un UUID (`entrada.id`); si no, 404. */
  readonly conId: boolean;
  /** Ruta de la API; recibe el UUID ya validado (o nulo si no se exige). */
  readonly rutaApi: (id: string | null) => string;
  /** Pantalla (tras `/e/<empresa>/`) a la que se vuelve con un aviso si algo falla. */
  readonly pantalla: string;
  readonly tipos: readonly string[];
  /** Nombre del adjunto si la API mandara una disposición que no cumple la forma esperada. */
  readonly nombreGenerico: string;
}

/**
 * Descarga de un archivo: la web NO deja pasar el token al navegador; pide el archivo a la API con el token de la sesión y se lo
 * entrega a la persona, siempre como adjunto. Del archivo solo se reenvían cabeceras de una lista cerrada y ya validadas: el tipo
 * debe ser uno de los permitidos para esa descarga y la disposición siempre es de adjunto, pase lo que pase con lo que diga la API.
 */
/** Tope del cuerpo de un formulario sin archivo (los textos son cortos; el máximo real son 1000 caracteres). */
const LIMITE_FORMULARIO_BYTES = 64 * 1024;

export const descargar = async (peticion: Request, entrada: Entrada, p: ParametrosDescarga): Promise<Response> => {
  const { config } = entrada.deps;
  // Una descarga por GET deja rastro en la bitácora: una página de otro sitio no puede provocarla con la sesión de la persona.
  const rechazo = rechazoDeMetodo(peticion, 'GET') ?? rechazoDeEmpresa(entrada) ?? (peticion.headers.get('sec-fetch-site') === 'cross-site' ? new Response(null, { status: 403, headers: SIN_CACHE }) : null);
  if (rechazo) return rechazo;
  let id: string | null = null;
  if (p.conId) {
    if (!entrada.id || !UUID.test(entrada.id)) return new Response(null, { status: 404, headers: SIN_CACHE });
    id = entrada.id.toLowerCase();
  }
  const slug = entrada.slugVerificado as string;
  const aIngresar = (cookies: readonly string[]): Response =>
    redirigir(`${config.origen}/auth/login?retorno=${encodeURIComponent(`/e/${slug}/${p.pantalla}`)}`, cookies);
  const aviso = (a: AvisoEscritura, cookies: readonly string[]): Response =>
    redirigir(`${config.origen}/e/${slug}/${p.pantalla}?aviso=${a}`, cookies);

  const servicio = crearServicioSesion(entrada.deps);
  const sesion = await servicio.leer(peticion);
  if (!sesion) return aIngresar([]);
  const acceso = await servicio.obtenerAcceso(sesion);
  if (!acceso.ok)
    return acceso.motivo === 'expirada' ? aIngresar([acceso.limpiarCookie ?? servicio.borrarCookie()]) : aviso('no_disponible', []);
  const cookies = acceso.nuevaCookie ? [acceso.nuevaCookie] : [];

  let r: Response;
  try {
    r = await entrada.deps.fetchFn(`${config.apiUrl}${p.rutaApi(id)}`, {
      headers: { authorization: `Bearer ${acceso.acceso}`, accept: '*/*' },
      signal: AbortSignal.timeout(120_000),
      redirect: 'error',
      cache: 'no-store',
    });
  } catch {
    return aviso('no_disponible', cookies);
  }
  if (r.status === 401) {
    entrada.deps.almacen.borrar(sesion.sid);
    return aIngresar([servicio.borrarCookie()]);
  }
  if (r.status === 403) return aviso('sin_permiso', cookies);
  if (r.status === 404) return aviso('no_encontrado', cookies);
  const tipo = r.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  if (r.status !== 200 || !r.body || !p.tipos.includes(tipo)) return aviso('no_disponible', cookies);

  const cabeceras = new Headers({
    'Content-Type': tipo,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  // Siempre adjunto: si la API mandara otra cosa, se entrega con un nombre genérico.
  const disposicion = r.headers.get('content-disposition') ?? '';
  cabeceras.set(
    'Content-Disposition',
    /^attachment; filename="[\x20\x21\x23-\x7e]{1,200}"(; filename\*=UTF-8''[A-Za-z0-9%._~!-]{1,600})?$/.test(disposicion)
      ? disposicion
      : `attachment; filename="${p.nombreGenerico}"`,
  );
  const largo = r.headers.get('content-length');
  if (largo && /^\d{1,9}$/.test(largo)) cabeceras.set('Content-Length', largo);
  for (const c of cookies) cabeceras.append('Set-Cookie', c);
  return new Response(r.body, { status: 200, headers: cabeceras });
};

/** Descarga de una evidencia: siempre adjunto, con uno de los siete tipos permitidos. */
export const descargarEvidencia = (peticion: Request, entrada: Entrada): Promise<Response> =>
  descargar(peticion, entrada, {
    conId: true,
    rutaApi: (id) => `/evidencias/${id}/archivo`,
    pantalla: 'controles',
    tipos: TIPOS_DESCARGA,
    nombreGenerico: 'archivo',
  });

const TIPO_WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Descarga del borrador de la declaración en Word (sin identificador): siempre adjunto y solo del tipo Word. */
export const descargarBorradorDeclaracion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  descargar(peticion, entrada, {
    conId: false,
    rutaApi: () => '/declaracion/documento',
    pantalla: 'declaracion',
    tipos: [TIPO_WORD],
    nombreGenerico: 'declaracion.docx',
  });

/** Descarga de una versión aprobada de la declaración en Word (el identificador de la versión va en la dirección). */
export const descargarVersionDeclaracion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  descargar(peticion, entrada, {
    conId: true,
    rutaApi: (id) => `/declaracion/versiones/${id}/documento`,
    pantalla: 'declaracion',
    tipos: [TIPO_WORD],
    nombreGenerico: 'declaracion.docx',
  });

/** Aprueba la declaración: la API congela la versión (no lleva cuerpo; la empresa y la persona salen del token). */
export const aprobarDeclaracion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'declaracion',
    metodoApi: 'POST',
    rutaApi: '/declaracion/aprobacion',
    exito: 'declaracion_aprobada',
    conflicto: 'declaracion_no_aprobada',
    sinFormulario: true,
    cuerpo: () => SIN_CUERPO,
  });

// ---- Personas y solicitudes de acceso (M7, ADR 036). La web no decide nada: reenvía a la API, que autoriza (solo el administrador SIG).

const ROLES_DE_PERSONA = ['administrador_sig', 'dueno_proceso', 'auditor_interno', 'auditor_externo', 'colaborador', 'alta_direccion'];
const idSolicitud = (f: FormData): string | null => {
  const id = campo(f, 'solicitud');
  return id && UUID.test(id) ? id.toLowerCase() : null;
};

/** Aprueba una solicitud: el administrador escribe el nombre y el correo y elige el rol. Nada de eso se guarda en la web ni sale de ella. */
export const aprobarSolicitudAcceso = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'personas',
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idSolicitud(f);
      return id ? `/personas/solicitudes/${id}/aprobacion` : null;
    },
    exito: 'persona_aprobada',
    conflicto: 'personas_conflicto',
    cuerpo: (f) => {
      const nombre = campo(f, 'nombre')?.trim();
      const correo = campo(f, 'correo')?.trim();
      const rol = campo(f, 'rol');
      if (!nombre || nombre.length > 120 || !correo || correo.length > 254 || !rol || !ROLES_DE_PERSONA.includes(rol)) return null;
      return { nombre, correo, rol };
    },
  });

export const descartarSolicitudAcceso = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'personas',
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idSolicitud(f);
      return id ? `/personas/solicitudes/${id}/descarte` : null;
    },
    exito: 'solicitud_descartada',
    cuerpo: () => SIN_CUERPO,
  });

export const cambiarRolPersona = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'personas',
    metodoApi: 'PUT',
    rutaApi: (f) => {
      const id = idControl(f);
      return id ? `/personas/${id}/rol` : null;
    },
    exito: 'rol_cambiado',
    conflicto: 'personas_conflicto',
    cuerpo: (f) => {
      const rol = campo(f, 'rol');
      const version = versionControl(f);
      return rol && ROLES_DE_PERSONA.includes(rol) && version !== null ? { rol, versionEsperada: version } : null;
    },
  });

export const darDeBajaPersona = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'personas',
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idControl(f);
      return id ? `/personas/${id}/baja` : null;
    },
    exito: 'persona_dada_de_baja',
    conflicto: 'personas_conflicto',
    cuerpo: (f) => {
      const version = versionControl(f);
      return version === null ? null : { versionEsperada: version };
    },
  });

// ---- Riesgos mínimos y sus vínculos (ADR 037)

const idRiesgo = (f: FormData): string | null => {
  const id = campo(f, 'riesgoId');
  return id && UUID.test(id) ? id.toLowerCase() : null;
};
/** Se vuelve al detalle del riesgo si el formulario trae uno válido; si no, a la lista. */
const volverARiesgo = (f: FormData | null): string => {
  const id = f ? idRiesgo(f) : null;
  return id ? `riesgos/${id}` : 'riesgos';
};
const versionRiesgo = (f: FormData): number | null => {
  const v = campo(f, 'version');
  return v !== null && /^\d{1,9}$/.test(v) && Number(v) >= 1 ? Number(v) : null;
};
const DECISIONES = ['mitigar', 'retener', 'transferir', 'evitar'];
/** Un valor de 1 a 5 (probabilidad o impacto). */
const unoACinco = (f: FormData, nombre: string): number | null => {
  const v = campo(f, nombre);
  return v !== null && /^[1-5]$/.test(v) ? Number(v) : null;
};
/** Los campos comunes de un riesgo (nuevo o cambiado), ya validados; `null` si algo no cumple. */
const datosRiesgo = (f: FormData): { titulo: string; descripcion: string | null; escenario: string | null; decision: string; responsableId: string | null } | null => {
  const titulo = campo(f, 'titulo')?.trim();
  const decision = campo(f, 'decision');
  const responsableId = opcional(f, 'responsableId');
  if (!titulo || titulo.length > 120 || !decision || !DECISIONES.includes(decision)) return null;
  if (responsableId !== null && !UUID.test(responsableId)) return null;
  const descripcion = opcional(f, 'descripcion');
  const escenario = opcional(f, 'escenario');
  if ((descripcion !== null && descripcion.length > 1000) || (escenario !== null && escenario.length > 500)) return null;
  return { titulo, descripcion, escenario, decision, responsableId };
};
/** Un riesgo nuevo exige escenario, responsable y el análisis inicial. */
const riesgoNuevo = (f: FormData): Record<string, unknown> | null => {
  const datos = datosRiesgo(f);
  const probabilidad = unoACinco(f, 'probabilidad');
  const impacto = unoACinco(f, 'impacto');
  if (datos === null || datos.escenario === null || datos.responsableId === null || probabilidad === null || impacto === null) return null;
  const { titulo, descripcion, escenario, decision, responsableId } = datos;
  return { titulo, descripcion, escenario, probabilidad, impacto, decision, responsableId };
};

export const crearRiesgo = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: () => 'riesgos',
    metodoApi: 'POST',
    rutaApi: '/riesgos',
    exito: 'riesgo_creado',
    conservar: (f) => (campo(f, 'f_retirados') === 'true' ? 'retirados=true' : ''),
    cuerpo: riesgoNuevo,
  });

export const cambiarRiesgo = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverARiesgo,
    metodoApi: 'PUT',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}` : null;
    },
    exito: 'guardado',
    cuerpo: (f) => {
      const version = versionRiesgo(f);
      const datos = datosRiesgo(f);
      if (version === null || datos === null) return null;
      // La probabilidad y el impacto no se cambian aquí (se revalúa). El responsable vacío se envía como `null` (se quita); el escenario vacío no se envía.
      const { escenario, ...resto } = datos;
      return { versionEsperada: version, ...resto, ...(escenario === null ? {} : { escenario }) };
    },
  });

export const retirarRiesgo = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: () => 'riesgos',
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/retiro` : null;
    },
    exito: 'riesgo_retirado',
    cuerpo: (f) => {
      const version = versionRiesgo(f);
      return version === null ? null : { versionEsperada: version };
    },
  });

const MOTIVOS_REVALUACION = ['periodica', 'cambio_significativo', 'incidente', 'cambio_criterios_contexto'];
/** Lo común de revaluar y revisar: la versión vista y, solo si se escribieron, la nota y la próxima revisión. */
const datosEvaluacion = (f: FormData): Record<string, unknown> | null => {
  const version = versionRiesgo(f);
  const nota = opcional(f, 'nota');
  const proximaRevision = opcional(f, 'proximaRevision');
  if (version === null || (nota !== null && nota.length > 500) || (proximaRevision !== null && !/^\d{4}-\d{2}-\d{2}$/.test(proximaRevision))) return null;
  return { versionEsperada: version, ...(nota === null ? {} : { nota }), ...(proximaRevision === null ? {} : { proximaRevision }) };
};
const evaluar = (peticion: Request, entrada: Entrada, recurso: 'evaluaciones' | 'revisiones', exito: AvisoEscritura, cuerpo: Operacion['cuerpo']): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverARiesgo,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/${recurso}` : null;
    },
    exito,
    cuerpo,
  });

export const revaluarRiesgo = (peticion: Request, entrada: Entrada): Promise<Response> =>
  evaluar(peticion, entrada, 'evaluaciones', 'riesgo_revaluado', (f) => {
    const datos = datosEvaluacion(f);
    const probabilidad = unoACinco(f, 'probabilidad');
    const impacto = unoACinco(f, 'impacto');
    const motivo = campo(f, 'motivo');
    if (datos === null || probabilidad === null || impacto === null || motivo === null || !MOTIVOS_REVALUACION.includes(motivo)) return null;
    return { ...datos, probabilidad, impacto, motivo };
  });

export const revisarRiesgo = (peticion: Request, entrada: Entrada): Promise<Response> => evaluar(peticion, entrada, 'revisiones', 'riesgo_revisado', datosEvaluacion);

const controlDeVinculo = (f: FormData): { controlId: string } | null => {
  const id = campo(f, 'controlId');
  return id && UUID.test(id) ? { controlId: id.toLowerCase() } : null;
};

export const vincularRiesgoControl = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverARiesgo,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/controles` : null;
    },
    // 201 = se creó; 200 = ya existía (no es un error).
    exito: (estado) => (estado === 201 ? 'vinculado' : 'sin_cambios'),
    cuerpo: controlDeVinculo,
  });

export const desvincularRiesgoControl = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverARiesgo,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/controles/eliminacion` : null;
    },
    exito: 'desvinculado',
    cuerpo: controlDeVinculo,
  });

export const preverTratamientoRiesgo = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverARiesgo,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/tratamientos` : null;
    },
    exito: (estado) => (estado === 201 ? 'tratamiento_previsto' : 'sin_cambios'),
    cuerpo: entradaDeMapeo,
  });

export const quitarTratamientoRiesgo = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverARiesgo,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/tratamientos/eliminacion` : null;
    },
    exito: 'tratamiento_quitado',
    cuerpo: entradaDeMapeo,
  });

// ---- Motivos de inclusión y referencias al tratamiento de la Declaración (ADR 037)

const TIPOS_MOTIVO = ['legal', 'contractual', 'negocio', 'otro'];
const TIPOS_REFERENCIA = ['analisis', 'plan'];
/** La versión que se vio, opcional: ausente = crear; presente (>= 1) = cambiar. `undefined` si no es un entero válido. */
const versionOpcional = (f: FormData): number | null | undefined => {
  const v = campo(f, 'version');
  if (v === null || v === '') return null;
  return /^\d{1,9}$/.test(v) && Number(v) >= 1 ? Number(v) : undefined;
};

export const guardarMotivoDeclaracion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'declaracion',
    metodoApi: 'PUT',
    rutaApi: '/declaracion/motivos',
    exito: 'motivo_guardado',
    cuerpo: (f) => {
      const control = entradaDeMapeo(f);
      const tipo = campo(f, 'tipo');
      const nota = campo(f, 'nota')?.trim();
      const version = versionOpcional(f);
      if (!control || !tipo || !TIPOS_MOTIVO.includes(tipo) || !nota || nota.length > 500 || version === undefined) return null;
      return { ...control, tipo, nota, ...(version === null ? {} : { versionEsperada: version }) };
    },
  });

export const quitarMotivoDeclaracion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'declaracion',
    metodoApi: 'POST',
    rutaApi: '/declaracion/motivos/eliminacion',
    exito: 'motivo_quitado',
    cuerpo: (f) => {
      const control = entradaDeMapeo(f);
      const tipo = campo(f, 'tipo');
      const version = versionOpcional(f);
      if (!control || !tipo || !TIPOS_MOTIVO.includes(tipo) || typeof version !== 'number') return null;
      return { ...control, tipo, versionEsperada: version };
    },
  });

export const guardarReferenciaDeclaracion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'declaracion',
    metodoApi: 'PUT',
    rutaApi: '/declaracion/referencias',
    exito: 'referencia_guardada',
    cuerpo: (f) => {
      const tipo = campo(f, 'tipo');
      const titulo = campo(f, 'titulo')?.trim();
      const versionDoc = campo(f, 'versionDoc')?.trim();
      const fecha = campo(f, 'fecha')?.trim();
      const ubicacion = campo(f, 'ubicacion')?.trim();
      const version = versionOpcional(f);
      if (!tipo || !TIPOS_REFERENCIA.includes(tipo) || !titulo || titulo.length > 120 || !versionDoc || versionDoc.length > 40) return null;
      if (!fecha || !FECHA.test(fecha) || !ubicacion || ubicacion.length > 200 || version === undefined) return null;
      return { tipo, titulo, versionDoc, fecha, ubicacion, ...(version === null ? {} : { versionEsperada: version }) };
    },
  });

export const quitarReferenciaDeclaracion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'declaracion',
    metodoApi: 'POST',
    rutaApi: '/declaracion/referencias/eliminacion',
    exito: 'referencia_quitada',
    cuerpo: (f) => {
      const tipo = campo(f, 'tipo');
      const version = versionOpcional(f);
      return tipo && TIPOS_REFERENCIA.includes(tipo) && typeof version === 'number' ? { tipo, versionEsperada: version } : null;
    },
  });

// ---- Acciones de tratamiento y plan (tarea 24): la API decide permisos, orden de evaluación y bitácora; la web solo reenvía.

const ACCION_TIPOS = ['control_nuevo', 'mejora_control', 'transferencia_seguro', 'eliminacion_actividad', 'otra'];
const ACCION_ESTADOS = ['pendiente', 'en_curso', 'hecha', 'cancelada'];
const FECHA_FORMULARIO = /^\d{4}-\d{2}-\d{2}$/;
const CONSTANCIA_TIPOS = ['acta', 'correo', 'reunion', 'otro'];
const HUELLA = /^[0-9a-f]{64}$/;

const idAccion = (f: FormData): string | null => {
  const id = campo(f, 'accionId');
  return id && UUID.test(id) ? id.toLowerCase() : null;
};
/** Se vuelve al plan del riesgo si el formulario trae uno válido; si no, a la lista de riesgos. */
const volverAPlan = (f: FormData | null): string => {
  const id = f ? idRiesgo(f) : null;
  return id ? `riesgos/${id}/plan` : 'riesgos';
};

/** Una acción nueva: descripción, tipo, responsable, fecha objetivo y, si lo hay, el control que la implanta. */
const accionNueva = (f: FormData): Record<string, unknown> | null => {
  const descripcion = campo(f, 'descripcion')?.trim();
  const tipo = campo(f, 'tipo');
  const responsableId = campo(f, 'responsableId');
  const fechaObjetivo = campo(f, 'fechaObjetivo');
  const controlId = opcional(f, 'controlId');
  if (!descripcion || descripcion.length > 500 || !tipo || !ACCION_TIPOS.includes(tipo)) return null;
  if (!responsableId || !UUID.test(responsableId) || !fechaObjetivo || !FECHA_FORMULARIO.test(fechaObjetivo)) return null;
  if (controlId !== null && !UUID.test(controlId)) return null;
  return { descripcion, tipo, responsableId: responsableId.toLowerCase(), fechaObjetivo, controlId: controlId?.toLowerCase() ?? null };
};

export const crearAccion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverAPlan,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/acciones` : null;
    },
    exito: 'accion_creada',
    cuerpo: accionNueva,
  });

/** Cambia solo el estado (y la fecha real o la nota), con la versión que la persona vio. La nota vacía se quita. */
export const cambiarEstadoAccion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverAPlan,
    metodoApi: 'PUT',
    rutaApi: (f) => {
      const id = idAccion(f);
      return id ? `/acciones/${id}/estado` : null;
    },
    exito: 'estado_cambiado',
    cuerpo: (f) => {
      const version = versionRiesgo(f);
      const estado = campo(f, 'estado');
      const fechaReal = opcional(f, 'fechaReal');
      if (version === null || !estado || !ACCION_ESTADOS.includes(estado)) return null;
      if (fechaReal !== null && !FECHA_FORMULARIO.test(fechaReal)) return null;
      const nota = opcional(f, 'nota');
      if (nota !== null && nota.length > 500) return null;
      return { versionEsperada: version, estado, ...(fechaReal === null ? {} : { fechaReal }), nota };
    },
  });

/** Aprueba el plan con la huella que la persona vio y la constancia de la conformidad del responsable. */
export const aprobarPlan = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverAPlan,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/plan/aprobacion` : null;
    },
    exito: 'plan_aprobado',
    cuerpo: (f) => {
      const huella = campo(f, 'huella');
      const tipo = campo(f, 'constanciaTipo');
      const referencia = campo(f, 'constanciaReferencia')?.trim();
      const fecha = campo(f, 'constanciaFecha');
      if (!huella || !HUELLA.test(huella) || !tipo || !CONSTANCIA_TIPOS.includes(tipo)) return null;
      if (!referencia || referencia.length > 200 || !fecha || !FECHA_FORMULARIO.test(fecha)) return null;
      return { huella, constancia: { tipo, referencia, fecha } };
    },
  });

const volverAAceptacion = (f: FormData | null): string => {
  const id = f ? idRiesgo(f) : null;
  return id ? `riesgos/${id}/aceptacion` : 'riesgos';
};

const ESCALA_FORMULARIO = /^[1-5]$/;

/** Residual esperado: probabilidad e impacto de 1 a 5 y una nota opcional. Solo quien administra riesgos (la API decide). */
export const registrarResidual = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverAAceptacion,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/residual` : null;
    },
    exito: 'residual_registrado',
    cuerpo: (f) => {
      const probabilidad = campo(f, 'probabilidad');
      const impacto = campo(f, 'impacto');
      const nota = opcional(f, 'nota');
      if (!probabilidad || !ESCALA_FORMULARIO.test(probabilidad) || !impacto || !ESCALA_FORMULARIO.test(impacto)) return null;
      if (nota !== null && nota.length > 1000) return null;
      return { probabilidad: Number(probabilidad), impacto: Number(impacto), ...(nota === null ? {} : { nota }) };
    },
  });

/**
 * Aceptación del residual: constancia obligatoria y justificación. Si el residual supera el nivel de la empresa, quien registra marca
 * «excepcional» y nombra a quien autoriza y el vencimiento; la API comprueba el resto.
 */
export const registrarAceptacion = (peticion: Request, entrada: Entrada): Promise<Response> =>
  reenviar(peticion, entrada, {
    pantalla: 'riesgos',
    volverA: volverAAceptacion,
    metodoApi: 'POST',
    rutaApi: (f) => {
      const id = idRiesgo(f);
      return id ? `/riesgos/${id}/aceptacion` : null;
    },
    exito: 'riesgo_aceptado',
    cuerpo: (f) => {
      const tipo = campo(f, 'constanciaTipo');
      const referencia = campo(f, 'constanciaReferencia')?.trim();
      const fecha = campo(f, 'constanciaFecha');
      const nota = campo(f, 'nota')?.trim();
      if (!tipo || !CONSTANCIA_TIPOS.includes(tipo)) return null;
      if (!referencia || referencia.length > 200 || !fecha || !FECHA_FORMULARIO.test(fecha)) return null;
      if (!nota || nota.length > 1000) return null;
      const excepcional = campo(f, 'excepcional') === 'on';
      let excepcionalCuerpo: { autorizaId: string; vencimiento: string; constanciaAutoriza: { tipo: string; referencia: string; fecha: string } } | null = null;
      if (excepcional) {
        const autorizaId = campo(f, 'autorizaId');
        const vencimiento = campo(f, 'vencimiento');
        const tipoAut = campo(f, 'autorizaConstanciaTipo');
        const refAut = campo(f, 'autorizaConstanciaReferencia')?.trim();
        const fechaAut = campo(f, 'autorizaConstanciaFecha');
        if (!autorizaId || !UUID.test(autorizaId) || !vencimiento || !FECHA_FORMULARIO.test(vencimiento)) return null;
        if (!tipoAut || !CONSTANCIA_TIPOS.includes(tipoAut)) return null;
        if (!refAut || refAut.length > 200 || !fechaAut || !FECHA_FORMULARIO.test(fechaAut)) return null;
        excepcionalCuerpo = { autorizaId: autorizaId.toLowerCase(), vencimiento, constanciaAutoriza: { tipo: tipoAut, referencia: refAut, fecha: fechaAut } };
      }
      return { constancia: { tipo, referencia, fecha }, nota, excepcional: excepcionalCuerpo };
    },
  });

