import { A, ADMIN, AlmacenFalso, B, COLAB, EstadoFalso } from '@sig/certificacion/prueba';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearArnes, hechosEnMemoria, type Arnes } from '../autenticacion/prueba/arnes.js';
import { erroresDeEsquema } from '../autenticacion/prueba/contrato.js';
import { CertificacionApiModule } from './certificacion-api.module.js';
import { opcionesDePrueba } from './prueba/opciones.js';

// Resumen para la revisión por la dirección (GET /riesgos/resumen, H6.6) sobre una aplicación Nest real con fakes por empresa.
// Orden de evaluación: 401 → 403 → 400. La respuesta se valida contra el contrato y solo cuenta lo de la empresa de quien consulta.
const ADMIN_B = '66666666-6666-4666-8666-666666666666';
const SIN_PERMISOS = '99999999-9999-4999-8999-999999999999';
const RIESGO = {
  titulo: 'TITULO-RIESGO Resumen',
  descripcion: null,
  escenario: 'ESCENARIO-PRIVADO',
  responsableId: ADMIN,
  probabilidad: 3,
  impacto: 4,
  decision: 'mitigar',
};

describe('GET /riesgos/resumen', () => {
  let arnes: Arnes;
  const bitacora = hechosEnMemoria();
  let sesion = 0;
  const token = (empresa: string, usuario: string) => arnes.firmar(empresa, usuario, { sid: `r-${++sesion}` });

  const estado = new EstadoFalso();

  beforeAll(async () => {
    estado.conceder(ADMIN, A, 'riesgos.ver', 'riesgos.gestionar');
    estado.conceder(COLAB, A, 'riesgos.ver');
    estado.conceder(ADMIN_B, B, 'riesgos.ver', 'riesgos.gestionar');
    arnes = await crearArnes({
      hechos: bitacora.hechos,
      modulos: [
        CertificacionApiModule.register(
          opcionesDePrueba({ estado, almacen: new AlmacenFalso(), reloj: () => new Date('2026-11-17T15:00:00Z') }),
        ),
      ],
    });
  });

  afterAll(async () => {
    await arnes.cerrar();
  });

  const pedir = async (ruta: string, t?: string, metodo = 'GET', cuerpo?: unknown) => arnes.pedir(ruta, t ?? '', metodo, cuerpo);

  it('sin token responde 401', async () => {
    const res = await pedir('/riesgos/resumen');
    expect(res.status).toBe(401);
  });

  it('sin permiso responde 403', async () => {
    const res = await pedir('/riesgos/resumen', await token(A, SIN_PERMISOS));
    expect(res.status).toBe(403);
  });

  it('una fecha de corte que no es AAAA-MM-DD responde 400', async () => {
    const res = await pedir('/riesgos/resumen?desde=2026-13-40', await token(A, ADMIN));
    expect(res.status).toBe(400);
  });

  it('responde 200 con el resumen, sin caché, y cumple el contrato', async () => {
    const t = await token(A, ADMIN);
    const crear = await pedir('/riesgos', t, 'POST', RIESGO);
    expect(crear.status).toBe(201);
    const res = await pedir('/riesgos/resumen?desde=2026-11-01', t);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const c = (await res.json()) as Record<string, unknown>;
    expect(erroresDeEsquema('ResumenRiesgos', c)).toEqual([]);
    expect(c.vigentes).toBe(1);
    expect(c.sinTratamiento).toBe(1);
    expect(c.corte).toBe('2026-11-01');
  });

  it('solo cuenta los riesgos de la empresa de quien consulta: la otra empresa ve cero', async () => {
    const res = await pedir('/riesgos/resumen', await token(B, ADMIN_B));
    expect(res.status).toBe(200);
    const c = (await res.json()) as Record<string, unknown>;
    expect(c.vigentes).toBe(0);
    expect(c.sinTratamiento).toBe(0);
    expect(c.corte).toBeNull();
    expect(c.desdeCorte).toBeNull();
  });

  it('un colaborador con permiso de consulta puede leerlo', async () => {
    const res = await pedir('/riesgos/resumen', await token(A, COLAB));
    expect(res.status).toBe(200);
  });
});
