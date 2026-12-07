// Filtros de la lista de acciones leídos de la dirección (`?estado=…&responsableId=…&vencidas=true`). Lo que no cumple se descarta y se
// avisa, así la API nunca recibe un valor que rechazaría con 400.
export const ESTADOS_ACCION_FILTRO = ['pendiente', 'en_curso', 'hecha', 'cancelada'] as const;
export interface FiltrosAcciones {
  readonly estado?: (typeof ESTADOS_ACCION_FILTRO)[number];
  readonly responsableId?: string;
  readonly vencidas?: boolean;
}

type Parametros = Readonly<Record<string, string | readonly string[] | undefined>>;
const UUID_FILTRO = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export const leerFiltrosAcciones = (sp: Parametros): { filtros: FiltrosAcciones; invalidos: boolean } => {
  let invalidos = false;
  const filtros: { estado?: FiltrosAcciones['estado']; responsableId?: string; vencidas?: boolean } = {};
  const estado = sp.estado;
  if (estado !== undefined && estado !== '') {
    if (typeof estado === 'string' && (ESTADOS_ACCION_FILTRO as readonly string[]).includes(estado)) filtros.estado = estado as FiltrosAcciones['estado'];
    else invalidos = true;
  }
  const responsable = sp.responsableId;
  if (responsable !== undefined && responsable !== '') {
    if (typeof responsable === 'string' && UUID_FILTRO.test(responsable)) filtros.responsableId = responsable.toLowerCase();
    else invalidos = true;
  }
  if (sp.vencidas !== undefined) {
    if (sp.vencidas === 'true') filtros.vencidas = true;
    else if (sp.vencidas !== '' && sp.vencidas !== 'false') invalidos = true;
  }
  return { filtros, invalidos };
};

export const construirConsultaAcciones = (f: FiltrosAcciones): string => {
  const partes: string[] = [];
  if (f.estado) partes.push(`estado=${encodeURIComponent(f.estado)}`);
  if (f.responsableId) partes.push(`responsableId=${encodeURIComponent(f.responsableId)}`);
  if (f.vencidas) partes.push('vencidas=true');
  return partes.length ? `?${partes.join('&')}` : '';
};
