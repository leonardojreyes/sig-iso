import { notFound, redirect } from 'next/navigation';
import { crearDependencias } from '../../../../../../../src/auth/dependencias';
import { cargarAceptacion, cargarRiesgo } from '../../../../../../../src/certificacion/cargar';
import { leerAvisoEscritura } from '../../../../../../../src/certificacion/escribir';
import { contextoActual } from '../../../../../../../src/marca/servidor';
import { cargarPersonas } from '../../../../../../../src/personas/cargar';
import type { OpcionPersona } from '../../../../../../../src/pantallas/riesgos';
import { PantallaRiesgoAceptacion } from '../../../../../../../src/pantallas/riesgo-aceptacion';
import { PantallaSinPermiso } from '../../../../../../../src/pantallas/sin-permiso';
import { UUID } from '../../../../../../../src/validacion/patrones';

// El residual y la aceptación de un riesgo REAL de la empresa de la sesión. Uno que no existe o es de otra empresa es un 404.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ empresa: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { empresa: slug, id } = await params;
  if (!UUID.test(id)) notFound();
  const { empresa, persona, acceso } = await contextoActual(slug);
  const parametros = await searchParams;
  const deps = crearDependencias(process.env);
  const base = { acceso, apiUrl: deps.config.apiUrl, fetchFn: deps.fetchFn };
  const retorno = `/auth/login?retorno=${encodeURIComponent(`/e/${slug}/riesgos/${id}/aceptacion`)}`;

  const r = await cargarRiesgo({ ...base, id });
  if (r.tipo === 'ingresar') redirect(retorno);
  if (r.tipo === 'sin_permiso') return <PantallaSinPermiso empresa={empresa} persona={persona} activo="riesgos" />;
  if (r.tipo === 'no_encontrado') notFound();
  if (r.tipo === 'no_disponible') throw new Error('No se pudo cargar el riesgo');

  const a = await cargarAceptacion({ ...base, id });
  if (a.tipo === 'ingresar') redirect(retorno);
  if (a.tipo === 'sin_permiso') return <PantallaSinPermiso empresa={empresa} persona={persona} activo="riesgos" />;
  if (a.tipo === 'no_encontrado') notFound();
  if (a.tipo === 'no_disponible') throw new Error('No se pudo cargar la aceptación');

  // Solo quien administra necesita la lista para elegir a quien autoriza una excepción. La API decide de verdad.
  let personas: OpcionPersona[] = [];
  if (persona.roles.includes('administrador_sig')) {
    const pe = await cargarPersonas(base);
    if (pe.tipo === 'ingresar') redirect(retorno);
    // Quien autoriza una excepción es de la alta dirección (decisión del responsable): la lista solo muestra esas personas.
    if (pe.tipo === 'ok')
      personas = pe.datos.personas.filter((x) => x.rol === 'alta_direccion' && x.bajaEn === null).map((x) => ({ id: x.id, nombre: x.nombre }));
  }

  return (
    <PantallaRiesgoAceptacion
      empresa={empresa}
      persona={persona}
      riesgo={r.datos}
      estado={a.datos}
      personas={personas}
      avisoEscritura={leerAvisoEscritura(parametros)}
    />
  );
}
