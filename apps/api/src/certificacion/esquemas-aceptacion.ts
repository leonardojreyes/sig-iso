// Formas del contrato (packages/contracts/openapi.yaml) del residual, la aceptación y el «evitar» confirmado (ADR 038), como esquemas JSON en
// línea. Deben coincidir con el contrato: la prueba de conformidad compara lo que ve un cliente.
type Esquema = Record<string, unknown>;
const entero = (minimum: number, maximum?: number): Esquema => ({ type: 'integer', minimum, ...(maximum === undefined ? {} : { maximum }) });
const UUID: Esquema = { type: 'string', format: 'uuid', maxLength: 36 };
const objeto = (properties: Record<string, Esquema>): Esquema => ({ type: 'object', properties, required: Object.keys(properties) });
const enumerado = (valores: string[]): Esquema => ({ type: 'string', enum: valores });

const NIVEL = enumerado(['bajo', 'medio', 'alto', 'critico']);
const ESTADO = enumerado(['sin_evaluar', 'sin_aceptar', 'vigente', 'vencida_por_cambios', 'excepcional', 'no_requiere']);
const AVISO = enumerado(['residual_esperado', 'plan_sin_aprobar', 'roles_coincidentes']);

export const RESIDUAL_REGISTRADO = objeto({
  id: UUID,
  numero: entero(1),
  probabilidad: entero(1, 5),
  impacto: entero(1, 5),
  nivel: NIVEL,
  puntaje: entero(1, 25),
});

export const ACEPTACION_REGISTRADA = objeto({
  id: UUID,
  numero: entero(1),
  nivelResidual: NIVEL,
  nivelAceptacion: NIVEL,
  excepcional: { type: 'boolean' },
  estado: ESTADO,
  avisos: { type: 'array', maxItems: 3, items: AVISO },
});

export const ACEPTACION_ESTADO = objeto({ estado: ESTADO });

export const EVITAR_CONFIRMADO = objeto({ id: UUID, numero: entero(1) });
