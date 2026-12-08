import { crearDependencias, registrarEnServidor } from '../../../../../src/auth/dependencias';
import { ENCABEZADO_EMPRESA } from '../../../../../src/auth/proxy-adaptador';
import { registrarAceptacion } from '../../../../../src/certificacion/escribir';

// Escritura: solo POST, con `Origin` propio. Un GET responde 405.
export const dynamic = 'force-dynamic';

export const POST = async (peticion: Request, { params }: { params: Promise<{ empresa: string }> }): Promise<Response> => {
  const { empresa } = await params;
  let deps: ReturnType<typeof crearDependencias>;
  try {
    deps = crearDependencias(process.env);
  } catch (e) {
    registrarEnServidor(`riesgos/registrar-aceptacion: ${e instanceof Error ? e.message : 'error desconocido'}`);
    return new Response('El servicio no está disponible en este momento.', { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
  return registrarAceptacion(peticion, { slugDeLaDireccion: empresa, slugVerificado: peticion.headers.get(ENCABEZADO_EMPRESA), deps });
};
