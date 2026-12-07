import { notFound, redirect } from 'next/navigation';
import { crearDependencias } from '../../../../../../../src/auth/dependencias';
import { cargarDirectorio } from '../../../../../../../src/documentos/cargar';
import { cargarControles, cargarPlan, cargarRiesgo } from '../../../../../../../src/certificacion/cargar';
import { leerAvisoEscritura } from '../../../../../../../src/certificacion/escribir';
import { contextoActual } from '../../../../../../../src/marca/servidor';
import { cargarPersonas } from '../../../../../../../src/personas/cargar';
import type { OpcionControl } from '../../../../../../../src/pantallas/riesgo-detalle';
import type { OpcionPersona } from '../../../../../../../src/pantallas/riesgos';
import { PantallaRiesgoPlan } from '../../../../../../../src/pantallas/riesgo-plan';
import { PantallaSinPermiso } from '../../../../../../../src/pantallas/sin-permiso';
import { UUID } from '../../../../../../../src/validacion/patrones';

// El plan de tratamiento de un riesgo REAL de la empresa de la sesión. Uno que no existe o es de otra empresa es un 404.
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
  const retorno = `/auth/login?retorno=${encodeURIComponent(`/e/${slug}/riesgos/${id}/plan`)}`;

  const r = await cargarRiesgo({ ...base, id });
  if (r.tipo === 'ingresar') redirect(retorno);
  if (r.tipo === 'sin_permiso') return <PantallaSinPermiso empresa={empresa} persona={persona} activo="riesgos" />;
  if (r.tipo === 'no_encontrado') notFound();
  if (r.tipo === 'no_disponible') throw new Error('No se pudo cargar el riesgo');

  const p = await cargarPlan({ ...base, id });
  if (p.tipo === 'ingresar') redirect(retorno);
  if (p.tipo === 'sin_permiso') return <PantallaSinPermiso empresa={empresa} persona={persona} activo="riesgos" />;
  if (p.tipo === 'no_encontrado') notFound();
  if (p.tipo === 'no_disponible') throw new Error('No se pudo cargar el plan');

  // Solo quien administra necesita las listas para crear acciones y elegir responsables o controles. La API decide de verdad.
  let personas: OpcionPersona[] = [];
  let controles: OpcionControl[] = [];
  if (persona.roles.includes('administrador_sig')) {
    const c = await cargarControles({ ...base, filtros: {} });
    if (c.tipo === 'ingresar') redirect(retorno);
    if (c.tipo === 'ok') controles = c.datos.controles.filter((x) => x.estado === 'vigente').map((x) => ({ id: x.id, codigo: x.codigo, nombre: x.nombre }));
    const pe = await cargarPersonas(base);
    if (pe.tipo === 'ingresar') redirect(retorno);
    if (pe.tipo === 'ok') personas = pe.datos.personas.filter((x) => x.rol !== null && x.bajaEn === null).map((x) => ({ id: x.id, nombre: x.nombre }));
  }
  // Nombres de todas las personas (también las dadas de baja) para no mostrar identificadores.
  const dir = await cargarDirectorio(base);
  if (dir.tipo === 'ingresar') redirect(retorno);

  return (
    <PantallaRiesgoPlan
      empresa={empresa}
      persona={persona}
      riesgo={r.datos}
      plan={p.datos}
      personas={personas}
      directorio={dir.tipo === 'ok' ? dir.datos : []}
      controles={controles}
      avisoEscritura={leerAvisoEscritura(parametros)}
    />
  );
}
