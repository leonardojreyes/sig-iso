import { redirect } from 'next/navigation';
import { crearDependencias } from '../../../../../../src/auth/dependencias';
import { cargarResumenRiesgos } from '../../../../../../src/certificacion/cargar';
import { contextoActual } from '../../../../../../src/marca/servidor';
import { PantallaResumenRiesgos } from '../../../../../../src/pantallas/riesgos-resumen';
import { PantallaSinPermiso } from '../../../../../../src/pantallas/sin-permiso';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Resumen REAL de la empresa de la sesión, pedido a la API con el token de la sesión. `desde` solo se acepta con formato de fecha.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ empresa: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const slug = (await params).empresa;
  const { empresa, persona, acceso } = await contextoActual(slug);
  const desdeCrudo = (await searchParams).desde;
  const desde = typeof desdeCrudo === 'string' && FECHA.test(desdeCrudo) ? desdeCrudo : null;
  const deps = crearDependencias(process.env);
  const retorno = `/auth/login?retorno=${encodeURIComponent(`/e/${slug}/riesgos/resumen`)}`;
  const r = await cargarResumenRiesgos({ acceso, apiUrl: deps.config.apiUrl, fetchFn: deps.fetchFn, desde });
  if (r.tipo === 'ingresar') redirect(retorno);
  if (r.tipo === 'sin_permiso') return <PantallaSinPermiso empresa={empresa} persona={persona} activo="riesgos" />;
  if (r.tipo === 'no_disponible') throw new Error('No se pudo cargar el resumen de riesgos');
  return <PantallaResumenRiesgos empresa={empresa} persona={persona} resumen={r.datos} />;
}
