// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AlmacenAcceso } from '../auth/almacen-acceso';
import { leerConfiguracion } from '../auth/configuracion';
import type { ResultadoCallback } from '../auth/flujo';
import { crearServicioSesion } from '../auth/sesion';
import { registrarAceptacion, registrarResidual } from './escribir';

// Riesgos y sus vínculos desde la web (ADR 037): la web no decide nada; reenvía a la API con el token y una lista cerrada de campos.
const config = leerConfiguracion({ OIDC_CLIENT_SECRET: randomBytes(18).toString('base64url'), SESSION_SEALING_KEY: randomBytes(32).toString('base64url') });
const AHORA = new Date('2026-11-17T10:00:00Z');
const RIESGO = 'eeeeeeee-1111-4111-8111-111111111111';
const PERSONA = '22222222-2222-4222-8222-222222222222';
const callbackOk = (): Extract<ResultadoCallback, { ok: true }> => ({
  ok: true,
  tokens: { acceso: 'acceso-inicial', refresco: 'refresco-0', id: 'id.token.firmado' },
  identidad: { sub: '5eed0001-0000-4000-8000-0000000000a1', sid: 'sesion-kc-1' },
  retorno: '/',
  limpiarCookie: 'sig-oidc=; Max-Age=0',
});

const montar = async (estadoApi: number | 'lanza' = 200) => {
  const llamadas: Array<{ metodo: string; ruta: string; autorizacion: string | null; cuerpo: unknown }> = [];
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    if (url.startsWith(`${config.apiUrl}/sesion/`)) return new Response(null, { status: 204 });
    if (url.startsWith(config.apiUrl)) {
      llamadas.push({ metodo: init.method ?? 'GET', ruta: url.replace(config.apiUrl, ''), autorizacion: new Headers(init.headers).get('authorization'), cuerpo: typeof init.body === 'string' ? JSON.parse(init.body) : null });
      if (estadoApi === 'lanza') throw new Error('ECONNREFUSED');
      return new Response(estadoApi === 204 ? null : '{}', { status: estadoApi });
    }
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  const deps = { config, ahora: () => AHORA, fetchFn, almacen: new AlmacenAcceso() };
  const r = await crearServicioSesion(deps).iniciar(callbackOk());
  const cookie = r.headers.getSetCookie().find((c) => c.startsWith(`${config.nombreCookieSesion}=`))!.split(';')[0]!;
  const enviar = (
    manejador: typeof registrarResidual,
    ruta: string,
    campos: Record<string, string>,
    o: { metodo?: string; origen?: string | null; cookie?: string | null; slug?: string; verificado?: string | null } = {},
  ) => {
    const { metodo = 'POST', origen = config.origen, cookie: c = cookie, slug = 'empresa-a', verificado = 'empresa-a' } = o;
    const peticion = new Request(`${config.origen}/e/${slug}/riesgos/${ruta}`, {
      method: metodo,
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origen === null ? {} : { origin: origen }), ...(c ? { cookie: c } : {}) },
      ...(metodo === 'GET' ? {} : { body: new URLSearchParams(campos) }),
    });
    return manejador(peticion, { slugDeLaDireccion: slug, slugVerificado: verificado, deps });
  };
  llamadas.length = 0;
  return { llamadas, enviar };
};
const destino = (r: Response): URL => new URL(r.headers.get('location')!);
const aviso = (r: Response) => destino(r).searchParams.get('aviso');


describe('escrituras de residual y aceptación desde la web', () => {
  it('residual reenvía a la API con el token y SOLO la probabilidad, el impacto y la nota, y vuelve a la aceptación', async () => {
    const { enviar, llamadas } = await montar(201);
    const r = await enviar(registrarResidual, 'registrar-residual', { riesgoId: RIESGO, probabilidad: '2', impacto: '4', nota: ' Controles aplicados ', empresaId: 'otra', nivel: 'critico' });
    expect(r.status).toBe(303);
    expect(destino(r).pathname).toBe(`/e/empresa-a/riesgos/${RIESGO}/aceptacion`);
    expect(aviso(r)).toBe('residual_registrado');
    expect(llamadas).toEqual([{ metodo: 'POST', ruta: `/riesgos/${RIESGO}/residual`, autorizacion: 'Bearer acceso-inicial', cuerpo: { probabilidad: 2, impacto: 4, nota: 'Controles aplicados' } }]);
  });

  it('residual con una escala fuera de 1 a 5 no llega a la API', async () => {
    const { enviar, llamadas } = await montar(201);
    const r = await enviar(registrarResidual, 'registrar-residual', { riesgoId: RIESGO, probabilidad: '9', impacto: '4' });
    expect(aviso(r)).not.toBe('residual_registrado');
    expect(llamadas).toEqual([]);
  });

  it('aceptar sin excepción manda la constancia y la justificación, con excepcional en null', async () => {
    const { enviar, llamadas } = await montar(201);
    const r = await enviar(registrarAceptacion, 'registrar-aceptacion', { riesgoId: RIESGO, constanciaTipo: 'acta', constanciaReferencia: ' Acta 3 ', constanciaFecha: '2026-11-20', nota: 'Dentro del nivel' });
    expect(aviso(r)).toBe('riesgo_aceptado');
    expect(destino(r).pathname).toBe(`/e/empresa-a/riesgos/${RIESGO}/aceptacion`);
    expect(llamadas[0]?.cuerpo).toEqual({ constancia: { tipo: 'acta', referencia: 'Acta 3', fecha: '2026-11-20' }, nota: 'Dentro del nivel', excepcional: null });
  });

  it('aceptar como excepcional manda quien autoriza y el vencimiento', async () => {
    const { enviar, llamadas } = await montar(201);
    await enviar(registrarAceptacion, 'registrar-aceptacion', { riesgoId: RIESGO, constanciaTipo: 'correo', constanciaReferencia: 'Asunto 12', constanciaFecha: '2026-11-20', nota: 'Excepción', excepcional: 'on', autorizaId: PERSONA, vencimiento: '2027-06-30', autorizaConstanciaTipo: 'reunion', autorizaConstanciaReferencia: 'Acta de dirección 12', autorizaConstanciaFecha: '2026-11-19' });
    expect(llamadas[0]?.cuerpo).toEqual({
      constancia: { tipo: 'correo', referencia: 'Asunto 12', fecha: '2026-11-20' },
      nota: 'Excepción',
      excepcional: { autorizaId: PERSONA, vencimiento: '2027-06-30', constanciaAutoriza: { tipo: 'reunion', referencia: 'Acta de dirección 12', fecha: '2026-11-19' } },
    });
  });

  it('una excepción sin quien autoriza válido no llega a la API', async () => {
    const { enviar, llamadas } = await montar(201);
    const r = await enviar(registrarAceptacion, 'registrar-aceptacion', { riesgoId: RIESGO, constanciaTipo: 'acta', constanciaReferencia: 'Acta 3', constanciaFecha: '2026-11-20', nota: 'x', excepcional: 'on', autorizaId: 'no-es-uuid', vencimiento: '2027-06-30' });
    expect(aviso(r)).not.toBe('riesgo_aceptado');
    expect(llamadas).toEqual([]);
  });

  it('aceptar sin justificación no llega a la API', async () => {
    const { enviar, llamadas } = await montar(201);
    const r = await enviar(registrarAceptacion, 'registrar-aceptacion', { riesgoId: RIESGO, constanciaTipo: 'acta', constanciaReferencia: 'Acta 3', constanciaFecha: '2026-11-20', nota: '   ' });
    expect(aviso(r)).not.toBe('riesgo_aceptado');
    expect(llamadas).toEqual([]);
  });
});
