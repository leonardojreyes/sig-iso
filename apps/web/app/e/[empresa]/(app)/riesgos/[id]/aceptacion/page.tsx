import { notFound, redirect } from 'next/navigation';
import { crearDependencias } from '../../../../../../../src/auth/dependencias';
import { cargarAceptacion, cargarEvaluacionesRiesgo, cargarRiesgo } from '../../../../../../../src/certificacion/cargar';
import { leerAvisoEscritura } from '../../../../../../../src/certificacion/escribir';
import { contextoActual } from '../../../../../../../src/marca/servidor';
import { cargarPersonas } from '../../../../../../../src/personas/cargar';
import type { OpcionPersona } from '../../../../../../../src/pantallas/riesgos';
import { PantallaRiesgoAceptacion, type NivelMostrado } from '../../../../../../../src/pantallas/riesgo-aceptacion';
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

  // Los dos niveles: el del análisis vigente (no residual ni revisión sin cambio) y el del último residual escrito.
  const ev = await cargarEvaluacionesRiesgo({ ...base, id });
  if (ev.tipo === 'ingresar') redirect(retorno);
  if (ev.tipo === 'sin_permiso') return <PantallaSinPermiso empresa={empresa} persona={persona} activo="riesgos" />;
  if (ev.tipo === 'no_encontrado') notFound();
  if (ev.tipo === 'no_disponible') throw new Error('No se pudieron cargar las evaluaciones');
  type Evaluacion = (typeof ev.datos)[number];
  const masReciente = (xs: readonly Evaluacion[]): Evaluacion | null => xs.reduce<Evaluacion | null>((m, e) => (m === null || e.numero > m.numero ? e : m), null);
  const aNivel = (e: Evaluacion | null): NivelMostrado | null =>
    e === null ? null : { nivel: e.nivel, probabilidad: e.probabilidad, impacto: e.impacto, puntaje: e.puntaje };
  const niveles = {
    inicial: aNivel(masReciente(ev.datos.filter((e) => e.tipo !== 'residual' && e.tipo !== 'revision'))),
    residual: aNivel(masReciente(ev.datos.filter((e) => e.tipo === 'residual'))),
  };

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
      niveles={niveles}
      personas={personas}
      avisoEscritura={leerAvisoEscritura(parametros)}
    />
  );
}
