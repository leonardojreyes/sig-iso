import { redirect } from 'next/navigation';
import { crearDependencias } from '../../../../../src/auth/dependencias';
import { cargarAcciones } from '../../../../../src/certificacion/cargar';
import { leerFiltrosAcciones } from '../../../../../src/certificacion/filtros-acciones';
import { cargarDirectorio } from '../../../../../src/documentos/cargar';
import { contextoActual } from '../../../../../src/marca/servidor';
import { PantallaAcciones } from '../../../../../src/pantallas/acciones';
import { PantallaSinPermiso } from '../../../../../src/pantallas/sin-permiso';

// Acciones REALES de la empresa de la sesión (los filtros van a la API; la lista no escribe nada).
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ empresa: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const slug = (await params).empresa;
  const { empresa, persona, acceso } = await contextoActual(slug);
  const parametros = await searchParams;
  const { filtros, invalidos } = leerFiltrosAcciones(parametros);
  const deps = crearDependencias(process.env);
  const base = { acceso, apiUrl: deps.config.apiUrl, fetchFn: deps.fetchFn };
  const retorno = `/auth/login?retorno=${encodeURIComponent(`/e/${slug}/acciones`)}`;
  const r = await cargarAcciones({ ...base, filtros });
  if (r.tipo === 'ingresar') redirect(retorno);
  if (r.tipo === 'sin_permiso') return <PantallaSinPermiso empresa={empresa} persona={persona} activo="riesgos" />;
  if (r.tipo === 'no_disponible') throw new Error('No se pudieron cargar las acciones');
  // Nombres de todas las personas (también las dadas de baja): para el filtro y para mostrar a quién corresponde cada acción.
  const dir = await cargarDirectorio(base);
  if (dir.tipo === 'ingresar') redirect(retorno);
  return <PantallaAcciones empresa={empresa} persona={persona} acciones={r.datos} directorio={dir.tipo === 'ok' ? dir.datos : []} filtros={filtros} filtrosInvalidos={invalidos} />;
}
