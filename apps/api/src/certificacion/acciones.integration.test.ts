import { Riesgo } from '@sig/certificacion';
import { A, ADMIN, AlmacenFalso, B, COLAB, EstadoFalso } from '@sig/certificacion/prueba';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearArnes, hechosEnMemoria, type Arnes } from '../autenticacion/prueba/arnes.js';
import { erroresDeEsquema } from '../autenticacion/prueba/contrato.js';
import { CertificacionApiModule } from './certificacion-api.module.js';
import { opcionesDePrueba } from './prueba/opciones.js';

// Acciones de tratamiento y plan (ADR 038) sobre una aplicación Nest REAL con los casos de uso reales y fakes que separan los datos por
// empresa. Cada respuesta se valida contra los esquemas de openapi.yaml. Orden: 401 → 403 → 400 → 404 → 409.
const ADMIN_B = '66666666-6666-4666-8666-666666666666';
const SIN_PERMISOS = '99999999-9999-4999-8999-999999999999';
const OTRA = '55555555-5555-4555-8555-555555555555';
const ID_FALSO = 'dddddddd-0000-4000-8000-000000000000';
const ACCION = { descripcion: 'DESCRIPCION-PRIVADA Activar el doble factor', tipo: 'control_nuevo', responsableId: COLAB, fechaObjetivo: '2027-01-31' };
const CONSTANCIA = { tipo: 'acta', referencia: 'REFERENCIA-PRIVADA Acta 3', fecha: '2026-11-20' };
const HUELLA = 'a'.repeat(64);

const RUTAS: [string, string, unknown][] = [
  ['GET', '/acciones', undefined],
  ['POST', `/riesgos/${ID_FALSO}/acciones`, ACCION],
  ['PUT', `/acciones/${ID_FALSO}`, { versionEsperada: 1 }],
  ['PUT', `/acciones/${ID_FALSO}/estado`, { versionEsperada: 1, estado: 'hecha' }],
  ['POST', `/acciones/${ID_FALSO}/verificacion`, { versionEsperada: 1, fecha: '2026-11-24', nota: 'x' }],
  ['GET', `/riesgos/${ID_FALSO}/plan`, undefined],
  ['POST', `/riesgos/${ID_FALSO}/plan/aprobacion`, { huella: HUELLA, constancia: CONSTANCIA }],
];

describe('controladores de acciones de tratamiento y plan (ADR 038)', () => {
  let arnes: Arnes;
  let estado: EstadoFalso;
  const bitacora = hechosEnMemoria();
  let sesion = 0;
  const token = (empresa: string, usuario: string) => arnes.firmar(empresa, usuario, { sid: `s-${++sesion}` });
  const tAdmin = () => token(A, ADMIN);
  const tColab = () => token(A, COLAB);
  const tOtra = () => token(A, OTRA);
  const tSin = () => token(A, SIN_PERMISOS);
  const tAdminB = () => token(B, ADMIN_B);

  beforeAll(async () => {
    estado = new EstadoFalso();
    arnes = await crearArnes({ hechos: bitacora.hechos, modulos: [CertificacionApiModule.register(opcionesDePrueba({ estado, almacen: new AlmacenFalso(), reloj: () => new Date('2026-11-24T15:00:00Z') }))] });
  });
  afterAll(async () => {
    await arnes.cerrar();
  });
  beforeEach(() => {
    estado.riesgos.clear();
    estado.riesgosEstado.acciones.clear();
    estado.riesgosEstado.aprobaciones.clear();
    estado.eventos = [];
    estado.permisos.clear();
    estado.carrera = false;
    estado.fallarBitacora = false;
    estado.conceder(ADMIN, A, 'riesgos.ver', 'riesgos.gestionar', 'riesgos.aceptar', 'acciones.estado');
    estado.conceder(COLAB, A, 'riesgos.ver', 'acciones.estado');
    estado.conceder(OTRA, A, 'riesgos.ver', 'acciones.estado');
    estado.conceder(ADMIN_B, B, 'riesgos.ver', 'riesgos.gestionar', 'riesgos.aceptar', 'acciones.estado');
    const persona = (id: string, nombre: string, rol: string | null = 'colaborador') => ({ id, nombre, rol, activa: rol !== null });
    estado.documentosEstado.personas.set(A, [persona(ADMIN, 'Ana Admin', 'administrador_sig'), persona(COLAB, 'Carla'), persona(OTRA, 'Olga'), persona('88888888-8888-4888-8888-888888888888', 'Dario', null)]);
    estado.documentosEstado.personas.set(B, [persona(ADMIN_B, 'Admin B', 'administrador_sig')]);
    bitacora.estado.eventos = [];
    bitacora.estado.falla = false;
  });

  type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const json = async (r: Response) => (await r.json()) as J;
  const pedir = (ruta: string, t: string | undefined, metodo = 'GET', cuerpo?: unknown) => arnes.pedir(ruta, t, metodo, cuerpo);
  const problema = async (r: Response, status: number, codigo: string) => {
    expect(r.status).toBe(status);
    expect(r.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    const c = await json(r);
    expect(c).toMatchObject({ status, codigo });
    expect(erroresDeEsquema('Problema', c)).toEqual([]);
  };
  const valida = (nombre: string, c: unknown) => expect(erroresDeEsquema(nombre, c), nombre).toEqual([]);
  const riesgo = (empresaId: typeof A, k: number, extra: Record<string, unknown> = {}) => {
    const r = Riesgo.crear({
      id: `dddddddd-0000-4000-8000-${String(k).padStart(12, '0')}`,
      empresaId,
      codigo: `R-${String(k).padStart(3, '0')}`,
      titulo: `Riesgo ${k}`,
      probabilidad: 3,
      impacto: 4,
      decision: 'mitigar',
      escenario: 'Escenario',
      responsableId: empresaId === A ? ADMIN : ADMIN_B,
      ...extra,
    } as never);
    estado.riesgos.set(r.id, r);
    return r;
  };
  const crear = async (riesgoId: string, extra: Record<string, unknown> = {}, t?: string) => {
    const r = await pedir(`/riesgos/${riesgoId}/acciones`, t ?? (await tAdmin()), 'POST', { ...ACCION, ...extra });
    expect(r.status).toBe(201);
    return json(r);
  };

  describe('401 sin token', () => {
    it.each(RUTAS)('%s %s', async (metodo, ruta, cuerpo) => {
      await problema(await pedir(ruta, undefined, metodo, cuerpo), 401, 'no_autenticado');
      expect(estado.riesgosEstado.acciones.size).toBe(0);
    });
  });

  describe('403 sin permiso: se decide ANTES de mirar el cuerpo o el identificador', () => {
    it.each(RUTAS)('%s %s', async (metodo, ruta, cuerpo) => {
      await problema(await pedir(ruta, await tSin(), metodo, cuerpo), 403, 'sin_permiso');
    });
    it('el colaborador consulta pero no crea, cambia, verifica ni aprueba el plan', async () => {
      const r = riesgo(A, 1);
      const a = await crear(r.id);
      expect((await pedir('/acciones', await tColab())).status).toBe(200);
      expect((await pedir(`/riesgos/${r.id}/plan`, await tColab())).status).toBe(200);
      for (const [metodo, ruta, cuerpo] of [
        ['POST', `/riesgos/${r.id}/acciones`, ACCION],
        ['PUT', `/acciones/${a.id}`, { versionEsperada: 1, descripcion: 'x' }],
        ['POST', `/acciones/${a.id}/verificacion`, { versionEsperada: 1, fecha: '2026-11-24', nota: 'x' }],
        ['POST', `/riesgos/${r.id}/plan/aprobacion`, { huella: HUELLA, constancia: CONSTANCIA }],
      ] as [string, string, unknown][])
        await problema(await pedir(ruta, await tColab(), metodo, cuerpo), 403, 'sin_permiso');
    });
  });

  it('crear: 201 con código R-001.T1, esquema del contrato y bitácora sin texto', async () => {
    const r = riesgo(A, 1);
    const a = await crear(r.id);
    valida('Accion', a);
    expect(a).toMatchObject({ codigo: 'R-001.T1', estado: 'pendiente', version: 1, tipo: 'control_nuevo', responsableId: COLAB, vencida: false, fechaReal: null, verificacion: null });
    expect((await crear(r.id)).codigo).toBe('R-001.T2');
    expect(estado.eventos[0]).toMatchObject({ accion: 'accion.creada', objeto: 'accion_tratamiento:R-001.T1' });
    expect(JSON.stringify(estado.eventos)).not.toMatch(/DESCRIPCION-PRIVADA/);
  });

  it('crear valida los datos (400), exige una persona activa y no deja fijar lo que decide el sistema', async () => {
    const r = riesgo(A, 1);
    const t = await tAdmin();
    for (const malo of [{ descripcion: '' }, { tipo: 'magia' }, { fechaObjetivo: '2027-02-31' }, { responsableId: 'x' }, { responsableId: '88888888-8888-4888-8888-888888888888' }, { responsableId: ADMIN_B }, { controlId: 'x' }])
      await problema(await pedir(`/riesgos/${r.id}/acciones`, t, 'POST', { ...ACCION, ...malo }), 400, 'parametro_invalido');
    const a = await crear(r.id, { estado: 'hecha', codigo: 'R-999.T9', numero: 9, fechaReal: '2026-01-01', empresaId: B, version: 7 });
    expect(a).toMatchObject({ estado: 'pendiente', codigo: 'R-001.T1', fechaReal: null, version: 1 });
    expect([...estado.riesgosEstado.acciones.values()].every((x) => x.empresaId === A)).toBe(true);
  });

  it('un riesgo retirado o que se retiene es 409; uno de otra empresa o inexistente, 404', async () => {
    const t = await tAdmin();
    await problema(await pedir(`/riesgos/${riesgo(A, 1, { decision: 'retener' }).id}/acciones`, t, 'POST', ACCION), 409, 'conflicto');
    await problema(await pedir(`/riesgos/${ID_FALSO}/acciones`, t, 'POST', ACCION), 404, 'no_encontrado');
    await problema(await pedir(`/riesgos/${riesgo(A, 2).id}/acciones`, await tAdminB(), 'POST', { ...ACCION, responsableId: ADMIN_B }), 404, 'no_encontrado');
  });

  it('cambiar el contenido: 200, versión nueva, 409 con una versión vieja y bitácora sin texto', async () => {
    const a = await crear(riesgo(A, 1).id);
    const t = await tAdmin();
    const b = await json(await pedir(`/acciones/${a.id}`, t, 'PUT', { versionEsperada: 1, descripcion: 'OTRA-PRIVADA', controlId: null }));
    valida('Accion', b);
    expect(b).toMatchObject({ version: 2, descripcion: 'OTRA-PRIVADA' });
    await problema(await pedir(`/acciones/${a.id}`, t, 'PUT', { versionEsperada: 1, descripcion: 'x' }), 409, 'conflicto');
    await problema(await pedir(`/acciones/${a.id}`, t, 'PUT', { descripcion: 'x' }), 400, 'parametro_invalido');
    expect(JSON.stringify(estado.eventos)).not.toMatch(/OTRA-PRIVADA/);
  });

  describe('estado: permiso por objeto', () => {
    it('la persona responsable avanza lo suyo y «hecha» registra la fecha real', async () => {
      const a = await crear(riesgo(A, 1).id);
      const r = await pedir(`/acciones/${a.id}/estado`, await tColab(), 'PUT', { versionEsperada: 1, estado: 'en_curso', nota: 'NOTA-PRIVADA' });
      expect(r.status).toBe(200);
      const c = await json(r);
      valida('AccionConAvisos', c);
      expect(c).toMatchObject({ accion: { estado: 'en_curso', nota: 'NOTA-PRIVADA', version: 2 }, avisos: [] });
      const h = await json(await pedir(`/acciones/${a.id}/estado`, await tColab(), 'PUT', { versionEsperada: 2, estado: 'hecha' }));
      expect(h.accion).toMatchObject({ estado: 'hecha', fechaReal: '2026-11-24' });
      expect(JSON.stringify(estado.eventos)).not.toMatch(/NOTA-PRIVADA/);
    });

    it('NEGATIVA: quien no es responsable recibe 403 y nada cambia; la responsable no cancela', async () => {
      const a = await crear(riesgo(A, 1).id);
      await problema(await pedir(`/acciones/${a.id}/estado`, await tOtra(), 'PUT', { versionEsperada: 1, estado: 'hecha' }), 403, 'sin_permiso');
      await problema(await pedir(`/acciones/${a.id}/estado`, await tColab(), 'PUT', { versionEsperada: 1, estado: 'cancelada' }), 403, 'sin_permiso');
      expect([...estado.riesgosEstado.acciones.values()][0]).toMatchObject({ estado: 'pendiente', version: 1 });
    });

    it('el administrador cambia la acción de otra persona, cancela y reactiva', async () => {
      const a = await crear(riesgo(A, 1).id);
      const t = await tAdmin();
      expect((await json(await pedir(`/acciones/${a.id}/estado`, t, 'PUT', { versionEsperada: 1, estado: 'cancelada' }))).accion.estado).toBe('cancelada');
      expect((await json(await pedir(`/acciones/${a.id}/estado`, t, 'PUT', { versionEsperada: 2, estado: 'pendiente' }))).accion.estado).toBe('pendiente');
    });

    it('400 por un estado o una fecha mal formados, 409 por versión vieja, 404 de otra empresa', async () => {
      const a = await crear(riesgo(A, 1).id);
      const t = await tColab();
      for (const malo of [{ estado: 'vencida' }, { estado: 'hecha', fechaReal: '2026-11-25' }, { estado: 'hecha', fechaReal: 'ayer' }])
        await problema(await pedir(`/acciones/${a.id}/estado`, t, 'PUT', { versionEsperada: 1, ...malo }), 400, 'parametro_invalido');
      await problema(await pedir(`/acciones/${a.id}/estado`, t, 'PUT', { versionEsperada: 9, estado: 'hecha' }), 409, 'conflicto');
      await problema(await pedir(`/acciones/${a.id}/estado`, await tAdminB(), 'PUT', { versionEsperada: 1, estado: 'hecha' }), 404, 'no_encontrado');
    });
  });

  it('verificar la eficacia: 200 en una acción hecha; 409 si no lo está; 400 con una fecha fuera de rango', async () => {
    const a = await crear(riesgo(A, 1).id);
    const t = await tAdmin();
    await problema(await pedir(`/acciones/${a.id}/verificacion`, t, 'POST', { versionEsperada: 1, fecha: '2026-11-24', nota: 'ok' }), 409, 'conflicto');
    await pedir(`/acciones/${a.id}/estado`, t, 'PUT', { versionEsperada: 1, estado: 'hecha', fechaReal: '2026-11-20' });
    await problema(await pedir(`/acciones/${a.id}/verificacion`, t, 'POST', { versionEsperada: 2, fecha: '2026-11-19', nota: 'ok' }), 400, 'parametro_invalido');
    const v = await json(await pedir(`/acciones/${a.id}/verificacion`, t, 'POST', { versionEsperada: 2, fecha: '2026-11-22', nota: 'NOTA-VERIF-PRIVADA' }));
    valida('Accion', v);
    expect(v.verificacion).toEqual({ fecha: '2026-11-22', nota: 'NOTA-VERIF-PRIVADA' });
    expect(JSON.stringify(estado.eventos)).not.toMatch(/NOTA-VERIF-PRIVADA/);
  });

  it('listar filtra por riesgo, responsable, estado y vencidas; un filtro mal formado es 400', async () => {
    const r1 = riesgo(A, 1);
    const r2 = riesgo(A, 2);
    await crear(r1.id, { fechaObjetivo: '2026-11-01' });
    await crear(r1.id, { responsableId: ADMIN });
    const c = await crear(r2.id);
    await pedir(`/acciones/${c.id}/estado`, await tAdmin(), 'PUT', { versionEsperada: 1, estado: 'hecha' });
    const lista = async (q: string) => {
      const r = await pedir(`/acciones${q}`, await tColab());
      expect(r.status).toBe(200);
      const cuerpo = (await json(r)) as unknown as J[];
      for (const x of cuerpo) valida('Accion', x);
      return cuerpo.map((x) => x['codigo']);
    };
    expect(await lista('')).toEqual(['R-001.T1', 'R-001.T2', 'R-002.T1']);
    expect(await lista(`?riesgoId=${r1.id}`)).toEqual(['R-001.T1', 'R-001.T2']);
    expect(await lista(`?responsableId=${ADMIN}`)).toEqual(['R-001.T2']);
    expect(await lista('?estado=hecha')).toEqual(['R-002.T1']);
    expect(await lista('?vencidas=true')).toEqual(['R-001.T1']);
    for (const q of ['?estado=vencida', '?riesgoId=x', '?vencidas=quizas']) await problema(await pedir(`/acciones${q}`, await tColab()), 400, 'parametro_invalido');
  });

  describe('plan de tratamiento', () => {
    it('GET: borrador sin aprobar, con avisos, acciones y huella; el esquema del contrato', async () => {
      const r = riesgo(A, 1);
      await crear(r.id);
      const p = await json(await pedir(`/riesgos/${r.id}/plan`, await tColab()));
      valida('Plan', p);
      expect(p).toMatchObject({ riesgoCodigo: 'R-001', estado: 'borrador', cambios: [], avisos: ['mitigar_sin_control'], aprobacion: null, aprobaciones: [] });
      expect(p.huella).toMatch(/^[0-9a-f]{64}$/);
      expect(p.acciones).toHaveLength(1);
      await problema(await pedir(`/riesgos/${ID_FALSO}/plan`, await tColab()), 404, 'no_encontrado');
      await problema(await pedir('/riesgos/no-es-uuid/plan', await tColab()), 400, 'parametro_invalido');
    });

    it('aprobar: 200 con la constancia, «misma persona» derivada, bitácora sin la referencia; el avance no lo invalida', async () => {
      const r = riesgo(A, 1);
      const a = await crear(r.id);
      const { huella } = await json(await pedir(`/riesgos/${r.id}/plan`, await tAdmin()));
      const res = await pedir(`/riesgos/${r.id}/plan/aprobacion`, await tAdmin(), 'POST', { huella, constancia: CONSTANCIA });
      expect(res.status).toBe(200);
      const p = await json(res);
      valida('Plan', p);
      expect(p).toMatchObject({ estado: 'aprobado', aprobacion: { numero: 1, mismaPersona: true, decision: 'mitigar', constancia: CONSTANCIA } });
      expect(estado.eventos.find((e) => e.accion === 'plan.aprobado')).toMatchObject({ objeto: 'plan:R-001', despues: { constancia_tipo: 'acta', misma_persona: true } });
      expect(JSON.stringify(estado.eventos)).not.toMatch(/REFERENCIA-PRIVADA/);
      await pedir(`/acciones/${a.id}/estado`, await tColab(), 'PUT', { versionEsperada: 1, estado: 'hecha' });
      expect((await json(await pedir(`/riesgos/${r.id}/plan`, await tColab()))).estado).toBe('aprobado');
      // Cambiar el contenido sí lo devuelve a borrador.
      await pedir(`/acciones/${a.id}`, await tAdmin(), 'PUT', { versionEsperada: 2, descripcion: 'Otra cosa' });
      expect(await json(await pedir(`/riesgos/${r.id}/plan`, await tColab()))).toMatchObject({ estado: 'borrador', cambios: ['acciones'] });
    });

    it('400 por una constancia o huella mal formada; 409 por huella vieja, ya aprobado o sin acciones; 404 de otra empresa', async () => {
      const r = riesgo(A, 1);
      const t = await tAdmin();
      const ruta = `/riesgos/${r.id}/plan/aprobacion`;
      await problema(await pedir(ruta, t, 'POST', { huella: HUELLA, constancia: CONSTANCIA }), 409, 'conflicto'); // sin acciones
      await crear(r.id);
      for (const malo of [{ huella: 'corta' }, { constancia: { ...CONSTANCIA, tipo: 'rumor' } }, { constancia: { ...CONSTANCIA, fecha: '2026-11-25' } }, { constancia: { ...CONSTANCIA, referencia: '' } }, { constancia: undefined }])
        await problema(await pedir(ruta, t, 'POST', { huella: HUELLA, constancia: CONSTANCIA, ...malo }), 400, 'parametro_invalido');
      await problema(await pedir(ruta, t, 'POST', { huella: HUELLA, constancia: CONSTANCIA }), 409, 'conflicto'); // huella de otro plan
      const { huella } = await json(await pedir(`/riesgos/${r.id}/plan`, t));
      await problema(await pedir(ruta, await tAdminB(), 'POST', { huella, constancia: CONSTANCIA }), 404, 'no_encontrado');
      expect((await pedir(ruta, t, 'POST', { huella, constancia: CONSTANCIA })).status).toBe(200);
      await problema(await pedir(ruta, t, 'POST', { huella, constancia: CONSTANCIA }), 409, 'conflicto'); // ya aprobado
    });
  });

  describe('AISLAMIENTO: la empresa B no ve ni toca nada de A (404 indistinguible)', () => {
    it('lista vacía, y cambiar, avanzar, verificar o ver el plan de A es 404', async () => {
      const r = riesgo(A, 1);
      const a = await crear(r.id);
      const t = await tAdminB();
      expect(await json(await pedir('/acciones', t))).toEqual([]);
      for (const [metodo, ruta, cuerpo] of [
        ['PUT', `/acciones/${a.id}`, { versionEsperada: 1, descripcion: 'intruso' }],
        ['PUT', `/acciones/${a.id}/estado`, { versionEsperada: 1, estado: 'hecha' }],
        ['POST', `/acciones/${a.id}/verificacion`, { versionEsperada: 1, fecha: '2026-11-24', nota: 'x' }],
        ['GET', `/riesgos/${r.id}/plan`, undefined],
      ] as [string, string, unknown][])
        await problema(await pedir(ruta, t, metodo, cuerpo), 404, 'no_encontrado');
      expect([...estado.riesgosEstado.acciones.values()][0]).toMatchObject({ estado: 'pendiente', version: 1, descripcion: ACCION.descripcion });
    });
  });
});
