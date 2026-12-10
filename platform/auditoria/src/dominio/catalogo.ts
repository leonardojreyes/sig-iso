// Catálogo cerrado de lo que se puede registrar en la bitácora (ADR 028, spec del corte 0.6, §7).
// Cada acción declara quién puede hacerla, con qué resultado y motivo, sobre qué objeto y qué claves y valores admite en
// `antes`/`despues`. Todo es de vocabulario cerrado: no hay forma de colar texto libre ni datos personales.

export const ACCIONES = [
  'login.ok',
  'login.fallido',
  'logout',
  'sesion.expirada',
  'libreria.adoptada',
  'libreria.cargada',
  'empresa.cambiada',
  'marca.cambiada',
  'evaluacion.cambiada',
  'alcance.cambiado',
  'alcance.aprobado',
  'control.creado',
  'control.cambiado',
  'control.retirado',
  'mapeo.creado',
  'mapeo.eliminado',
  'riesgo.creado',
  'riesgo.cambiado',
  'riesgo.retirado',
  'vinculo.creado',
  'vinculo.eliminado',
  'motivo.creado',
  'motivo.cambiado',
  'motivo.eliminado',
  'referencia.creada',
  'referencia.cambiada',
  'referencia.eliminada',
  'evidencia.creada',
  'evidencia.reemplazada',
  'evidencia.eliminada',
  'evidencia.descargada',
  'evidencia.subida_rechazada',
  'declaracion.aprobada',
  'declaracion.exportada',
  'documento.creado',
  'documento.cambiado',
  'documento.retirado',
  'documento.revisado',
  'documento.vinculado',
  'documento.desvinculado',
  'documento.distribucion_cambiada',
  'version.creada',
  'version.enviada',
  'version.devuelta',
  'version.aprobada',
  'version.descartada',
  'version.descargada',
  'version.subida_rechazada',
  'lectura.confirmada',
  'retencion.cambiada',
  'activo.creado',
  'activo.cambiado',
  'activo.retirado',
  'activo.ligado',
  'activo.desligado',
  'criterios.cambiados',
  'accion.creada',
  'accion.cambiada',
  'accion.estado_cambiado',
  'accion.verificada',
  'plan.aprobado',
  'residual.registrado',
  'riesgo.aceptado',
  'evitar.confirmado',
  'plan.devuelto_a_borrador',
  'evaluacion.registrada',
  'evaluacion.migrada',
  'proceso.creado',
  'proceso.cambiado',
  'proceso.retirado',
  'relacion.creada',
  'relacion.eliminada',
  'programa.creado',
  'programa.cambiado',
  'programa.aprobado',
  'exclusion.creada',
  'exclusion.eliminada',
  'auditoria.planificada',
  'auditoria.cambiada',
  'auditoria.reprogramada',
  'auditoria.cancelada',
  'auditoria.avanzada',
  'auditoria.cerrada',
  'equipo.designado',
  'equipo.retirado',
  'lista.generada',
  'item.evaluado',
  'hallazgo.registrado',
  'hallazgo.cambiado',
  'hallazgo.anulado',
  'informe.emitido',
  'informe.exportado',
  'pregunta.creada',
  'pregunta.eliminada',
  'acceso.denegado',
  'acceso.cruzado',
  'acceso.solicitado',
  'acceso.rechazado',
  'token.invalido',
  'catalogo.cargado',
  'rol.cambiado',
  'usuario.alta',
  'usuario.baja',
  'datos_iniciales.cargados',
  'bitacora.verificacion',
] as const;
export type AccionBitacora = (typeof ACCIONES)[number];

export const ACTORES = ['usuario', 'sistema', 'proceso', 'plataforma'] as const;
export type ActorTipo = (typeof ACTORES)[number];

export const RESULTADOS = ['ok', 'rechazado', 'error'] as const;
export type Resultado = (typeof RESULTADOS)[number];

/** Motivos: códigos de una lista cerrada. Nunca un texto escrito por alguien. */
export const MOTIVOS = [
  'credenciales_invalidas',
  'cuenta_inexistente',
  'cuenta_bloqueada',
  'sesion_inactiva',
  'ya_adoptada',
  'sin_permiso',
  'empresa_distinta',
  'token_vencido',
  'token_alterado',
  'sin_empresa',
  'carga_inicial',
  'hash_distinto',
  'formato_invalido',
  'contenido_no_permitido',
  'cadena_rota',
  'ancla_perdida',
  'secuencia_con_huecos',
  'huella_invalida',
  'enlace_roto',
  'error_no_clasificado',
  'tipo_no_permitido',
  'tamano_excedido',
  'firma_invalida',
  'codigo_no_permitido',
  'ya_cargada',
] as const;
export type MotivoBitacora = (typeof MOTIVOS)[number];

export const ROLES = ['administrador_sig', 'dueno_proceso', 'auditor_interno', 'auditor_externo', 'colaborador', 'alta_direccion', 'ninguno'] as const;

/** Nombres de campo que nunca pueden aparecer en `antes`/`despues`: datos personales y secretos (se compara por palabras). */
export const CLAVES_PROHIBIDAS = ['nombre', 'apellido', 'correo', 'email', 'mail', 'ip', 'direccion', 'telefono', 'cedula', 'password', 'contrasena', 'clave', 'secreto', 'token', 'username', 'usuario_escrito'] as const;

/** Verdadero si alguna palabra del nombre de campo (separado por guion bajo) es una de las prohibidas. */
export const esClaveProhibida = (clave: string): boolean => {
  const palabras = clave.toLowerCase().split('_');
  return CLAVES_PROHIBIDAS.some((p) => palabras.includes(p) || clave.toLowerCase() === p);
};

/** Tipo de valor admitido: siempre cerrado (booleano, entero acotado, UUID, huella, versión, fecha ISO en UTC o un estado de una lista). */
export type TipoValor = 'booleano' | 'entero' | 'uuid' | 'huella' | 'version' | 'fecha' | { readonly estado: readonly string[] };

type Presencia = 'obligatorio' | 'opcional' | 'prohibido';

export interface DefinicionAccion {
  readonly actores: readonly ActorTipo[];
  readonly empresa: 'obligatoria' | 'prohibida' | 'opcional';
  readonly resultados: readonly Resultado[];
  readonly motivo: Presencia;
  readonly motivos: readonly MotivoBitacora[];
  readonly objeto: Presencia;
  readonly objetoVersion: Presencia;
  readonly antes: Readonly<Record<string, TipoValor>>;
  readonly despues: Readonly<Record<string, TipoValor>>;
}

const nada = { motivo: 'prohibido', motivos: [], objeto: 'prohibido', objetoVersion: 'prohibido', antes: {}, despues: {} } as const;

export const CATALOGO: Readonly<Record<AccionBitacora, DefinicionAccion>> = {
  'login.ok': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'] },
  'login.fallido': { ...nada, actores: ['proceso', 'sistema'], empresa: 'opcional', resultados: ['rechazado'], motivo: 'obligatorio', motivos: ['credenciales_invalidas', 'cuenta_inexistente', 'cuenta_bloqueada', 'error_no_clasificado'], despues: { ocurrio_en: 'fecha' } },
  logout: { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'] },
  'sesion.expirada': { ...nada, actores: ['sistema', 'proceso'], empresa: 'obligatoria', resultados: ['ok'], motivo: 'obligatorio', motivos: ['sesion_inactiva'] },
  'libreria.adoptada': {
    ...nada,
    actores: ['usuario'],
    empresa: 'obligatoria',
    resultados: ['ok'],
    motivo: 'opcional',
    motivos: ['ya_adoptada'],
    objeto: 'obligatorio',
    objetoVersion: 'obligatorio',
    antes: { adoptada: 'booleano' },
    despues: { adoptada: 'booleano', entradas: 'entero' },
  },
  // Diagnóstico y alcance (MVP, M2). Solo estados y banderas: el comentario y el texto del alcance NUNCA van a la bitácora.
  // Librería propia subida desde la web (MVP, M6a). Solo código, versión, huella y conteos: nunca el contenido ni el texto de los errores.
  // Una persona que pertenece a varias empresas cambia la empresa activa de su sesión (ADR 035). Se registra en la empresa DESTINO.
  'empresa.cambiada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // La empresa edita su marca (ADR 035, M6b-2). Solo QUÉ cambió (banderas), nunca el color ni la dirección del logo.
  'marca.cambiada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { color_cambiado: 'booleano', logo_cambiado: 'booleano' } },
  'libreria.cargada': {
    ...nada,
    actores: ['usuario'],
    empresa: 'obligatoria',
    resultados: ['ok', 'rechazado'],
    motivo: 'opcional',
    motivos: ['tipo_no_permitido', 'tamano_excedido', 'formato_invalido', 'contenido_no_permitido', 'codigo_no_permitido', 'hash_distinto', 'ya_cargada'],
    objeto: 'obligatorio',
    objetoVersion: 'obligatorio',
    despues: { entradas: 'entero' },
  },
  'evaluacion.cambiada': {
    ...nada,
    actores: ['usuario'],
    empresa: 'obligatoria',
    resultados: ['ok'],
    objeto: 'obligatorio',
    antes: { estado: { estado: ['cumple', 'parcial', 'no_cumple', 'no_aplica', 'sin_evaluar'] } },
    despues: { estado: { estado: ['cumple', 'parcial', 'no_cumple', 'no_aplica'] } },
  },
  'alcance.cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', antes: { aprobado: 'booleano' }, despues: { aprobado: 'booleano' } },
  'alcance.aprobado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // Controles de la empresa y mapeos (MVP, M3). Solo el hecho y el objeto (`control:<codigo>`, `mapeo:<codigo>.<id-estable>`): el nombre y la descripción NUNCA van a la bitácora.
  'control.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'control.cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'control.retirado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'mapeo.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'mapeo.eliminado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // Riesgos mínimos (declaración justificada, ADR 037). Solo el hecho y el objeto (`riesgo:<código>`, por ejemplo `riesgo:R-001`): el título, la
  // descripción, la probabilidad, el impacto y el responsable NUNCA van a la bitácora.
  'riesgo.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // Solo QUÉ campos cambiaron (banderas), nunca los valores (ADR 038). La probabilidad y el impacto ya no se cambian aquí: se revalúan.
  'riesgo.cambiado': {
    ...nada,
    actores: ['usuario'],
    empresa: 'obligatoria',
    resultados: ['ok'],
    objeto: 'obligatorio',
    despues: { titulo_cambiado: 'booleano', descripcion_cambiada: 'booleano', decision_cambiada: 'booleano', responsable_cambiado: 'booleano', escenario_cambiado: 'booleano', proxima_revision_cambiada: 'booleano' },
  },
  'riesgo.retirado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // Vínculos de un riesgo con un control de la empresa o, como tratamiento previsto, con un control del Anexo A (ADR 037). Objeto
  // `vinculo:<código del riesgo>.<código del control o id estable de la entrada>`; nada más.
  'vinculo.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'vinculo.eliminado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // Motivos de inclusión y referencias al tratamiento de riesgos (ADR 037). Objeto `motivo:<id estable>.<tipo>` y
  // `referencia:<norma>.<tipo>`; la nota, el título, la versión, la fecha y la ubicación NUNCA van a la bitácora.
  'motivo.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'motivo.cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'motivo.eliminado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'referencia.creada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'referencia.cambiada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'referencia.eliminada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // Evidencias con archivo (MVP, M4). El hecho lleva la HUELLA SHA-256 del archivo como versión del objeto (queda fijada en la cadena
  // inmutable); el título, el nombre del archivo y su contenido NUNCA van a la bitácora. El objeto es `evidencia:<uuid>` o, si se
  // rechaza una subida, el control `control:<codigo>`.
  'evidencia.creada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  'evidencia.reemplazada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  'evidencia.eliminada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  'evidencia.descargada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  'evidencia.subida_rechazada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['rechazado'], motivo: 'obligatorio', motivos: ['tipo_no_permitido', 'tamano_excedido', 'firma_invalida'], objeto: 'obligatorio', objetoVersion: 'opcional' },
  // Declaración de Aplicabilidad (M5). La aprobación guarda solo el número de versión (objeto `declaracion:v<n>`) y los conteos; la
  // exportación fija la HUELLA SHA-256 del documento entregado (objeto `declaracion:v<n>` o `declaracion:borrador`). Ningún texto.
  'declaracion.aprobada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { total: 'entero', aplican: 'entero', no_aplican: 'entero', sin_control: 'entero', con_motivo: 'entero', riesgos: 'entero', riesgos_ampliados: 'entero', advertencias_sin_aceptacion: 'entero', advertencias_planes_sin_aprobar: 'entero', advertencias_acciones_vencidas: 'entero' } },
  'declaracion.exportada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  // Control documental (ADR 039). Objetos de forma exacta: `documento:<código>` (POL-001), `version:<código>.v<n>` y `retencion:<tipo>`.
  // La huella SHA-256 del archivo va como versión del objeto; títulos, notas, motivos escritos, nombres de personas y archivos NUNCA.
  'documento.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'documento.cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'documento.retirado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'documento.revisado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { motivo: { estado: ['periodica', 'auditoria', 'cambio_de_contexto'] } } },
  'documento.vinculado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'documento.desvinculado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'documento.distribucion_cambiada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { destinatarios: 'entero' } },
  'version.creada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  'version.enviada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'version.devuelta': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { motivo: { estado: ['incompleta', 'incorrecta', 'otro'] } } },
  'version.aprobada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio', despues: { por_su_autor: 'booleano', requiere_lectura: 'booleano', destinatarios: 'entero' } },
  'version.descartada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'version.descargada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  'version.subida_rechazada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['rechazado'], motivo: 'obligatorio', motivos: ['tipo_no_permitido', 'tamano_excedido', 'firma_invalida'], objeto: 'obligatorio', objetoVersion: 'opcional' },
  'lectura.confirmada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'retencion.cambiada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { anios: 'entero' } },
  // Activos de información (gestión de riesgos completa, ADR 038). Solo el hecho y el objeto (`activo:A-001`; la liga con un riesgo es
  // `vinculo:R-001.A-001`): el nombre, la descripción y el responsable NUNCA van a la bitácora.
  'activo.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'activo.cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'activo.retirado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'activo.ligado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'activo.desligado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // Criterios de evaluación versionados (ADR 038). Objeto `criterios:v<n>`; las descripciones y el nivel NUNCA van a la bitácora.
  'criterios.cambiados': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  // Historial de evaluaciones de un riesgo (ADR 038). Objeto `evaluacion_riesgo:R-001.E2` (el prefijo `evaluacion:` es el del diagnóstico); solo el tipo y el motivo (listas cerradas): la probabilidad, el
  // impacto y la nota NUNCA van a la bitácora. La migrada la deja el sistema, no una persona.
  'evaluacion.registrada': {
    ...nada,
    actores: ['usuario'],
    empresa: 'obligatoria',
    resultados: ['ok'],
    objeto: 'obligatorio',
    despues: { tipo: { estado: ['inicial', 'revaluacion', 'revision'] }, motivo: { estado: ['periodica', 'cambio_significativo', 'incidente', 'cambio_criterios_contexto'] } },
  },
  // Acciones de tratamiento y plan (ADR 038). Objeto `accion_tratamiento:R-001.T1` o `plan:R-001`; solo el estado y la causa (listas cerradas): la
  // descripción, la nota, la fecha, el responsable y la verificación NUNCA van a la bitácora.
  'accion.creada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'accion.cambiada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'accion.estado_cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { estado: { estado: ['pendiente', 'en_curso', 'hecha', 'cancelada'] } } },
  'accion.verificada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'plan.aprobado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { constancia_tipo: { estado: ['acta', 'correo', 'reunion', 'otro'] }, misma_persona: 'booleano' } },
  // Residual y aceptación (ADR 038, spec H5). Objeto `riesgo:R-001` o `evaluacion_riesgo:R-001.E3`; nunca la nota, la constancia ni la referencia.
  'residual.registrado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { nivel: { estado: ['bajo', 'medio', 'alto', 'critico'] } } },
  'riesgo.aceptado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { nivel_residual: { estado: ['bajo', 'medio', 'alto', 'critico'] }, excepcional: 'booleano', autoriza: 'booleano' } },
  'evitar.confirmado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'plan.devuelto_a_borrador': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { cambio: { estado: ['acciones', 'decision', 'responsable'] } } },
  'evaluacion.migrada': { ...nada, actores: ['sistema'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'proceso.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'proceso.cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'proceso.retirado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'relacion.creada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { persona_id: 'uuid', relacion: { estado: ['duena', 'participa', 'diseno', 'supervisa'] } } },
  'relacion.eliminada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { persona_id: 'uuid', relacion: { estado: ['duena', 'participa', 'diseno', 'supervisa'] } } },
  'programa.creado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'programa.cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'programa.aprobado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'exclusion.creada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'exclusion.eliminada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'auditoria.planificada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'auditoria.cambiada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'auditoria.reprogramada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { motivo: { estado: ['sin_recursos', 'cambio_de_alcance', 'reprogramada', 'otro'] } } },
  'auditoria.cancelada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { motivo: { estado: ['sin_recursos', 'cambio_de_alcance', 'reprogramada', 'otro'] } } },
  'auditoria.avanzada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { estado: { estado: ['en_preparacion', 'en_ejecucion', 'informe_emitido', 'cerrada'] } } },
  'auditoria.cerrada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'equipo.designado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { persona_id: 'uuid', rol: { estado: ['lider', 'auditor'] }, excepcion: 'booleano', autoautorizada: 'booleano' } },
  'equipo.retirado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { persona_id: 'uuid' } },
  'lista.generada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { filas: 'entero', agregadas: 'entero', quitadas: 'entero' } },
  'item.evaluado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { resultado: { estado: ['conforme', 'no_conforme', 'observacion', 'oportunidad', 'no_aplica', 'no_verificado'] } } },
  'hallazgo.registrado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { tipo: { estado: ['nc_mayor', 'nc_menor', 'observacion', 'oportunidad'] } } },
  'hallazgo.cambiado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { tipo: { estado: ['nc_mayor', 'nc_menor', 'observacion', 'oportunidad'] } } },
  'hallazgo.anulado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { motivo: { estado: ['duplicado', 'error_de_registro', 'otro'] } } },
  'informe.emitido': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  'informe.exportado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', objetoVersion: 'obligatorio' },
  'pregunta.creada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'pregunta.eliminada': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'acceso.denegado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['rechazado'], motivo: 'obligatorio', motivos: ['sin_permiso'], objeto: 'opcional' },
  'acceso.cruzado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['rechazado'], motivo: 'obligatorio', motivos: ['empresa_distinta'], objeto: 'opcional' },
  'token.invalido': { ...nada, actores: ['sistema'], empresa: 'opcional', resultados: ['rechazado'], motivo: 'obligatorio', motivos: ['token_vencido', 'token_alterado', 'sin_empresa'] },
  'catalogo.cargado': {
    ...nada,
    actores: ['plataforma'],
    empresa: 'prohibida',
    resultados: ['ok', 'rechazado'],
    motivo: 'opcional',
    motivos: ['carga_inicial', 'hash_distinto', 'formato_invalido', 'contenido_no_permitido'],
    objeto: 'obligatorio',
    objetoVersion: 'obligatorio',
    despues: { entradas: 'entero' },
  },
  // Personas (MVP, M7, ADR 036). La solicitud se nombra por su identificador (`solicitud:<uuid>`), nunca por su código; solo roles de la
  // lista cerrada y banderas: el nombre y el correo que escribe el administrador NUNCA van a la bitácora. Las hace una persona (quien pide
  // acceso y quien administra) o el mantenimiento.
  'acceso.solicitado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'acceso.rechazado': { ...nada, actores: ['usuario'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio' },
  'rol.cambiado': { ...nada, actores: ['usuario', 'proceso', 'plataforma'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', antes: { rol: { estado: ROLES } }, despues: { rol: { estado: ROLES } } },
  'usuario.alta': { ...nada, actores: ['usuario', 'proceso', 'plataforma'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', despues: { rol: { estado: ROLES } } },
  'usuario.baja': { ...nada, actores: ['usuario', 'proceso', 'plataforma'], empresa: 'obligatoria', resultados: ['ok'], objeto: 'obligatorio', antes: { rol: { estado: ROLES } } },
  'datos_iniciales.cargados': { ...nada, actores: ['plataforma'], empresa: 'prohibida', resultados: ['ok'], motivo: 'obligatorio', motivos: ['carga_inicial'], despues: { empresas: 'entero', usuarios: 'entero' } },
  'bitacora.verificacion': {
    ...nada,
    actores: ['sistema', 'plataforma'],
    empresa: 'prohibida',
    resultados: ['ok', 'error'],
    motivo: 'opcional',
    motivos: ['cadena_rota', 'ancla_perdida', 'secuencia_con_huecos', 'huella_invalida', 'enlace_roto'],
    despues: { problemas: 'entero' },
  },
};
