// Formas del contrato (packages/contracts/openapi.yaml) de las acciones de tratamiento y el plan (ADR 038), como esquemas JSON en línea.
// Deben coincidir con el contrato: la prueba de conformidad compara lo que ve un cliente.
type Esquema = Record<string, unknown>;
const entero = (minimum: number, maximum?: number): Esquema => ({ type: 'integer', minimum, ...(maximum === undefined ? {} : { maximum }) });
const texto = (maxLength: number, extra: Esquema = {}): Esquema => ({ type: 'string', maxLength, ...extra });
const nulo = (e: Esquema): Esquema => ({ ...e, nullable: true });
const objeto = (properties: Record<string, Esquema>): Esquema => ({ type: 'object', properties, required: Object.keys(properties) });
const lista = (items: Esquema, maxItems: number): Esquema => ({ type: 'array', maxItems, items });
const enumerado = (valores: string[]): Esquema => ({ type: 'string', enum: valores });

const UUID = texto(36, { format: 'uuid' });
const FECHA = texto(10, { format: 'date' });
export const TIPOS_ACCION_API = ['control_nuevo', 'mejora_control', 'transferencia_seguro', 'eliminacion_actividad', 'otra'];
export const ESTADOS_ACCION_API = ['pendiente', 'en_curso', 'hecha', 'cancelada'];
export const TIPOS_CONSTANCIA_API = ['acta', 'correo', 'reunion', 'otro'];
const ESTADOS_PLAN = ['no_corresponde', 'borrador', 'aprobado'];

export const ACCION = objeto({
  id: UUID,
  riesgoId: UUID,
  codigo: texto(16, { pattern: '^R-[0-9]{3,6}\\.T[0-9]{1,4}$' }),
  numero: entero(1, 50),
  descripcion: texto(500),
  tipo: enumerado(TIPOS_ACCION_API),
  responsableId: UUID,
  fechaObjetivo: FECHA,
  controlId: nulo(UUID),
  estado: enumerado(ESTADOS_ACCION_API),
  fechaReal: nulo(FECHA),
  nota: nulo(texto(500)),
  verificacion: nulo(objeto({ fecha: FECHA, nota: texto(500) })),
  vencida: { type: 'boolean' },
  version: entero(1),
});
export const ACCIONES_LISTADO = lista(ACCION, 25000);
export const ACCION_CON_AVISOS = objeto({ accion: ACCION, avisos: lista(enumerado(['control_no_implementado']), 1) });

const CONSTANCIA = objeto({ tipo: enumerado(TIPOS_CONSTANCIA_API), referencia: texto(200, { minLength: 1 }), fecha: FECHA });
const APROBACION = objeto({
  id: UUID,
  numero: entero(1, 100),
  responsableId: UUID,
  registradaPor: UUID,
  decision: enumerado(['mitigar', 'transferir', 'evitar']),
  constancia: CONSTANCIA,
  mismaPersona: { type: 'boolean' },
  creadaEn: texto(40, { format: 'date-time' }),
});
export const PLAN = objeto({
  riesgoId: UUID,
  riesgoCodigo: texto(8, { pattern: '^R-[0-9]{3,6}$' }),
  estado: enumerado(ESTADOS_PLAN),
  cambios: lista(enumerado(['acciones', 'decision', 'responsable']), 3),
  huella: texto(64, { pattern: '^[0-9a-f]{64}$' }),
  avisos: lista(enumerado(['sin_acciones', 'mitigar_sin_control']), 2),
  acciones: lista(ACCION, 50),
  aprobacion: { oneOf: [APROBACION, { type: 'null' }] },
  aprobaciones: lista(APROBACION, 100),
});
