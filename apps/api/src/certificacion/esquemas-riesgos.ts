// Formas del contrato (packages/contracts/openapi.yaml) de los riesgos y de la justificación de la Declaración (ADR 037), como
// esquemas JSON en línea. Deben coincidir con el contrato: la prueba de conformidad compara lo que ve un cliente.

type Esquema = Record<string, unknown>;

const entero = (minimum: number, maximum?: number): Esquema => ({ type: 'integer', minimum, ...(maximum === undefined ? {} : { maximum }) });
const texto = (maxLength: number, extra: Esquema = {}): Esquema => ({ type: 'string', maxLength, ...extra });
const nulo = (e: Esquema): Esquema => ({ ...e, nullable: true });
const objeto = (properties: Record<string, Esquema>): Esquema => ({ type: 'object', properties, required: Object.keys(properties) });
const lista = (items: Esquema, maxItems: number): Esquema => ({ type: 'array', maxItems, items });

const UUID = texto(36, { format: 'uuid' });
const CODIGO_RIESGO = texto(8, { pattern: '^R-[0-9]{3,6}$' });
const CODIGO_CONTROL = texto(20, { pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$' });

export const NIVELES = ['bajo', 'medio', 'alto', 'critico'];
export const DECISIONES = ['mitigar', 'retener', 'transferir', 'evitar'];
export const TIPOS_MOTIVO_API = ['legal', 'contractual', 'negocio', 'otro'];
export const TIPOS_REFERENCIA_API = ['analisis', 'plan'];
const VIAS = ['control', 'previsto'];
const BLOQUEOS = ['sin_filas', 'por_decidir', 'sin_motivo'];

const enumerado = (valores: string[]): Esquema => ({ type: 'string', enum: valores });

const PROPIEDADES_RIESGO: Record<string, Esquema> = {
  id: UUID,
  codigo: CODIGO_RIESGO,
  titulo: texto(120),
  descripcion: nulo(texto(1000)),
  probabilidad: entero(1, 5),
  impacto: entero(1, 5),
  puntaje: entero(1, 25),
  nivel: enumerado(NIVELES),
  decision: enumerado(DECISIONES),
  responsableId: nulo(texto(36, { format: 'uuid' })),
  estado: enumerado(['vigente', 'retirado']),
  version: entero(1),
  escenario: nulo(texto(500)),
  proximaRevision: nulo(texto(10, { format: 'date' })),
  incompleto: { type: 'boolean' },
};
const ESTADO_REVISION = enumerado(['sin_fecha', 'vencida', 'vence_pronto', 'al_dia']);

export const RIESGO = objeto(PROPIEDADES_RIESGO);
export const RIESGOS = lista(RIESGO, 500);
export const RIESGO_LISTADO = objeto({
  ...PROPIEDADES_RIESGO,
  estadoRevision: ESTADO_REVISION,
  controles: entero(0, 50),
  tratamientosPrevistos: entero(0, 50),
  accionesActivas: entero(0, 500),
  sinTratamiento: { type: 'boolean' },
  aceptacion: { type: 'string', enum: ['sin_evaluar', 'sin_aceptar', 'vigente', 'vencida_por_cambios', 'excepcional', 'no_requiere'] },
});
export const RIESGOS_LISTADO = lista(RIESGO_LISTADO, 500);
// Resumen para la revisión por la dirección (H6.6). Igual que `ResumenRiesgos` del contrato.
const CONTEO_POR_NIVEL = objeto({ bajo: entero(0, 500), medio: entero(0, 500), alto: entero(0, 500), critico: entero(0, 500) });
export const RESUMEN_RESPUESTA = objeto({
  corte: { type: ['string', 'null'], format: 'date' },
  vigentes: entero(0, 500),
  nivelInicial: CONTEO_POR_NIVEL,
  nivelResidual: CONTEO_POR_NIVEL,
  sobreNivelAceptacion: entero(0, 500),
  sinAceptacionVigente: entero(0, 500),
  aceptacionesExcepcionales: entero(0, 500),
  planesSinAprobar: entero(0, 500),
  sinTratamiento: entero(0, 500),
  acciones: objeto({ pendientes: entero(0, 5000), enCurso: entero(0, 5000), hechas: entero(0, 5000), canceladas: entero(0, 5000), vencidas: entero(0, 5000), sinVerificacion: entero(0, 5000) }),
  revisionesVencidas: entero(0, 500),
  desdeCorte: nulo(objeto({ evaluacionesNuevas: entero(0, 5000), accionesCerradas: entero(0, 5000) })),
});
export const RIESGO_DETALLE = objeto({
  ...PROPIEDADES_RIESGO,
  estadoRevision: ESTADO_REVISION,
  controles: lista(objeto({ id: UUID, codigo: CODIGO_CONTROL, nombre: texto(120), estado: enumerado(['vigente', 'retirado']) }), 50),
  tratamientosPrevistos: lista(objeto({ libreriaCodigo: texto(64), idEstable: texto(41), titulo: nulo(texto(200)) }), 50),
});
const EVALUACION_RIESGO = objeto({
  id: UUID,
  numero: entero(1, 500),
  tipo: enumerado(['inicial', 'revaluacion', 'revision', 'residual']),
  probabilidad: entero(1, 5),
  impacto: entero(1, 5),
  puntaje: entero(1, 25),
  nivel: enumerado(NIVELES),
  motivo: nulo(enumerado(['periodica', 'cambio_significativo', 'incidente', 'cambio_criterios_contexto'])),
  nota: nulo(texto(500)),
  criteriosVersion: nulo(entero(1)),
  migrada: { type: 'boolean' },
  creadoPor: UUID,
  creadoEn: texto(40, { format: 'date-time' }),
});
export const EVALUACIONES_RIESGO = lista(EVALUACION_RIESGO, 500);
export const RIESGO_EVALUADO = objeto({ riesgo: RIESGO, evaluacion: EVALUACION_RIESGO, proximaRevision: texto(10, { format: 'date' }) });
export const AVISO_RETIRO_RIESGO = objeto({
  riesgoId: UUID,
  codigo: CODIGO_RIESGO,
  controlesSinMotivo: lista(objeto({ libreriaCodigo: texto(64), idEstable: texto(41), titulo: texto(200) }), 500),
});
export const VINCULO_RESULTADO = objeto({ creado: { type: 'boolean' } });

export const MOTIVO = objeto({ libreriaCodigo: texto(64), idEstable: texto(41), tipo: enumerado(TIPOS_MOTIVO_API), nota: texto(500), version: entero(1) });
export const MOTIVOS = lista(MOTIVO, 500);
const FECHA = texto(10, { format: 'date' });
export const REFERENCIA = objeto({ tipo: enumerado(TIPOS_REFERENCIA_API), titulo: texto(120), versionDoc: texto(40), fecha: FECHA, ubicacion: texto(200), version: entero(1) });
export const REFERENCIAS = lista(REFERENCIA, 2);

const ESCALA = objeto({ escalaMax: entero(2, 10), corteMedio: entero(2, 100), corteAlto: entero(3, 100), corteCritico: entero(4, 100) });

/** `justificacion` del borrador (siempre presente). */
export const JUSTIFICACION_BORRADOR = objeto({
  conMotivo: entero(0),
  sinMotivo: entero(0),
  riesgosVigentes: entero(0),
  riesgosSinTratamiento: entero(0),
  bloqueos: lista(enumerado(BLOQUEOS), 3),
  filas: lista(
    objeto({
      libreriaCodigo: texto(64),
      idEstable: texto(41),
      sinMotivo: { type: 'boolean' },
      motivos: lista(objeto({ tipo: enumerado(TIPOS_MOTIVO_API), nota: texto(500) }), 4),
      riesgos: lista(objeto({ codigo: CODIGO_RIESGO, titulo: texto(120), nivel: enumerado(NIVELES), via: enumerado(VIAS) }), 500),
    }),
    500,
  ),
  referencias: REFERENCIAS,
  escala: ESCALA,
  faltaPlanTratamiento: { type: 'boolean' },
});

/** Avisos de la gestión de riesgos de la Declaración (tarea 32): no bloquean aprobar. */
export const ADVERTENCIAS_DECLARACION = objeto({ sinAceptacionVigente: entero(0, 500), planesSinAprobar: entero(0, 500), accionesVencidas: entero(0, 5000) });

const EVALUACION_CONGELADA = objeto({ probabilidad: entero(1, 5), impacto: entero(1, 5), nivel: enumerado(NIVELES) });
const ESTADOS_ACEPTACION_API = ['sin_evaluar', 'sin_aceptar', 'vigente', 'vencida_por_cambios', 'excepcional', 'no_requiere'];
const CLASIFICACIONES_API = ['publica', 'interna', 'confidencial', 'restringida'];

/** Copia ampliada de un riesgo (migración 0032, tarea 35): solo identificadores, enums, números y conteos. Nula en versiones anteriores. */
export const AMPLIADA_CONGELADA = nulo(
  objeto({
    evaluacionInicial: EVALUACION_CONGELADA,
    residual: nulo(EVALUACION_CONGELADA),
    aceptacion: enumerado(ESTADOS_ACEPTACION_API),
    aceptadaPor: nulo(UUID),
    aceptadaEn: nulo(texto(40, { format: 'date-time' })),
    acciones: objeto({ pendientes: entero(0, 500), enCurso: entero(0, 500), hechas: entero(0, 500), canceladas: entero(0, 500) }),
    criteriosVersion: nulo(entero(1)),
    activos: lista(objeto({ activoId: UUID, clasificacion: enumerado(CLASIFICACIONES_API) }), 200),
  }),
);

/** `justificacion` de una versión congelada; nula en las aprobadas antes de la Declaración justificada. */
export const JUSTIFICACION_VERSION = nulo(
  objeto({
    escala: ESCALA,
    conMotivo: entero(0),
    riesgosVigentes: entero(0),
    motivos: lista(objeto({ libreriaCodigo: texto(64), idEstable: texto(41), tipo: enumerado(TIPOS_MOTIVO_API), nota: texto(500) }), 500),
    riesgos: lista(
      objeto({
        codigo: CODIGO_RIESGO,
        titulo: texto(120),
        probabilidad: entero(1, 10),
        impacto: entero(1, 10),
        nivel: enumerado(NIVELES),
        decision: enumerado(DECISIONES),
        responsableId: nulo(texto(36, { format: 'uuid' })),
        controles: lista(texto(20), 50),
        ampliada: AMPLIADA_CONGELADA,
      }),
      500,
    ),
    riesgosPorFila: lista(objeto({ libreriaCodigo: texto(64), idEstable: texto(41), riesgoCodigo: CODIGO_RIESGO, via: enumerado(VIAS) }), 5000),
    referencias: lista(objeto({ tipo: enumerado(TIPOS_REFERENCIA_API), titulo: texto(120), versionDoc: texto(40), fecha: FECHA, ubicacion: texto(200) }), 2),
  }),
);
