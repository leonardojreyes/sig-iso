import { describe, expect, it } from 'vitest';
import { AccionTratamiento } from '../domain/accion-tratamiento.js';
import { Control } from '../domain/control.js';
import { Evaluacion } from '../domain/evaluacion.js';
import { MapeoControl } from '../domain/mapeo-control.js';
import { AprobacionPlan } from '../domain/plan.js';
import { Riesgo } from '../domain/riesgo.js';
import {
  ACCIONES_POR_RIESGO_MAX,
  CambiarAccionUseCase,
  CambiarEstadoAccionUseCase,
  CrearAccionUseCase,
  ListarAccionesUseCase,
  VerificarEficaciaAccionUseCase,
} from './acciones.use-cases.js';
import { ConflictoDeVersionError, ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError, SinPermisoError } from './errores.js';
import { A, ADMIN, B, COLAB, EstadoFalso, crearAutorizacionFalsa, crearUnidadFalsa } from './prueba/fakes.js';

const ADMIN_B = '66666666-6666-4666-8666-666666666666';
const RESP = '88888888-8888-4888-8888-888888888888';
const BAJA = '99999999-9999-4999-8999-999999999999';
const DE_B = '77777777-7777-4777-8777-777777777777';
const LIB = 'ffffffff-0000-4000-8000-000000000001';
const CTRL = 'c0c0c0c0-0000-4000-8000-000000000001';
const persona = (id: string, activa = true) => ({ id, nombre: 'Persona ' + id.slice(0, 2), rol: activa ? 'colaborador' : null, activa });
/** Huella de mentira, determinista y de 64 hexadecimales (la real es SHA-256 y la aporta la infraestructura). */
const hash = (t: string) => {
  let h = 0xcbf29ce484222325n;
  for (const c of t) h = BigInt.asUintN(64, (h ^ BigInt(c.codePointAt(0)!)) * 0x100000001b3n);
  return h.toString(16).padStart(16, '0').repeat(4);
};

const montar = () => {
  const estado = new EstadoFalso();
  estado.conceder(ADMIN, A, 'riesgos.ver', 'riesgos.gestionar', 'acciones.estado');
  estado.conceder(RESP, A, 'riesgos.ver', 'acciones.estado');
  estado.conceder(COLAB, A, 'riesgos.ver', 'acciones.estado');
  estado.conceder(BAJA, A, 'riesgos.ver'); // sin el permiso de estado
  estado.conceder(ADMIN_B, B, 'riesgos.ver', 'riesgos.gestionar', 'acciones.estado');
  estado.documentosEstado.personas.set(A, [persona(ADMIN), persona(COLAB), persona(RESP), persona(BAJA, false)]);
  estado.documentosEstado.personas.set(B, [persona(ADMIN_B), persona(DE_B)]);
  let n = 0;
  // 15:00 UTC del 4 de diciembre = 10:00 en Ecuador.
  const reloj = () => new Date('2026-12-04T15:00:00Z');
  const nuevoId = () => `eeeeeeee-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const u = crearUnidadFalsa(estado);
  const aut = crearAutorizacionFalsa(estado);
  const riesgo = (empresaId: typeof A, k: number, extra: Record<string, unknown> = {}) => {
    const r0 = Riesgo.crear({
      id: `dddddddd-0000-4000-8000-${String(k).padStart(12, '0')}`,
      empresaId,
      codigo: `R-${String(k).padStart(3, '0')}`,
      titulo: `Riesgo ${k}`,
      probabilidad: 3,
      impacto: 3,
      decision: 'mitigar',
      escenario: 'Escenario',
      responsableId: empresaId === A ? ADMIN : ADMIN_B,
      ...extra,
    } as never);
    const r = extra.estado === 'retirado' ? Riesgo.crear({ ...r0, estado: 'vigente' } as never).retirar() : r0;
    estado.riesgos.set(r.id, r);
    return r;
  };
  const control = (id = CTRL, extra: Record<string, unknown> = {}) => {
    const c = Control.crear({ id, empresaId: A, codigo: 'C-001', nombre: 'Doble factor', ...extra } as never);
    estado.controles.set(`${A}|${id}`, c);
    return c;
  };
  return {
    estado,
    riesgo,
    control,
    crear: new CrearAccionUseCase(u, aut, reloj, nuevoId, hash),
    cambiar: new CambiarAccionUseCase(u, aut, reloj, hash),
    estadoAccion: new CambiarEstadoAccionUseCase(u, aut, reloj, hash),
    verificar: new VerificarEficaciaAccionUseCase(u, aut, reloj),
    listar: new ListarAccionesUseCase(u, aut, reloj),
  };
};
type Montaje = ReturnType<typeof montar>;
const yo = { empresaId: A, usuarioId: ADMIN };
const datos = { descripcion: 'Activar el doble factor', tipo: 'control_nuevo' as const, responsableId: RESP, fechaObjetivo: '2027-01-31' };
const eventos = (m: Montaje, accion: string) => m.estado.eventos.filter((e) => e.accion === accion);

/** Un riesgo con dos acciones y su plan aprobado. */
const conPlanAprobado = async (m: Montaje) => {
  const r = m.riesgo(A, 1);
  const a1 = await m.crear.ejecutar({ ...yo, riesgoId: r.id, ...datos });
  const a2 = await m.crear.ejecutar({ ...yo, riesgoId: r.id, ...datos, descripcion: 'Capacitar al personal' });
  const acciones = await Promise.all([a1, a2].map(async (a) => m.estado.riesgosEstado.acciones.get(a.id) as AccionTratamiento));
  const p = AprobacionPlan.aprobar({
    id: 'aaaaaaaa-1111-4111-8111-111111111111',
    riesgo: r,
    acciones,
    previas: [],
    constancia: { tipo: 'acta', referencia: 'Acta 3', fecha: '2026-12-01' },
    creadoPor: ADMIN,
    creadoEn: new Date('2026-12-02T15:00:00Z'),
    hoy: '2026-12-04',
    hash,
  });
  m.estado.riesgosEstado.aprobaciones.set(p.id, p);
  m.estado.eventos.length = 0;
  return { r, a1, a2 };
};

describe('crear una acción de tratamiento', () => {
  it('la crea pendiente con su código R-001.T1 y deja un hecho sin texto en la bitácora', async () => {
    const m = montar();
    const r = m.riesgo(A, 1);
    const a = await m.crear.ejecutar({ ...yo, riesgoId: r.id, ...datos });
    expect([a.codigo, a.numero, a.estado, a.version, a.vencida, a.descripcion, a.responsableId]).toEqual(['R-001.T1', 1, 'pendiente', 1, false, datos.descripcion, RESP]);
    const e = eventos(m, 'accion.creada');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ objeto: 'accion_tratamiento:R-001.T1', resultado: 'ok', actor: { tipo: 'usuario', usuarioId: ADMIN } });
    expect(JSON.stringify(e)).not.toContain('doble factor');
    const b = await m.crear.ejecutar({ ...yo, riesgoId: r.id, ...datos });
    expect(b.codigo).toBe('R-001.T2');
  });

  it('acepta un control vigente de la empresa', async () => {
    const m = montar();
    m.control();
    const a = await m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1).id, ...datos, controlId: CTRL });
    expect(a.controlId).toBe(CTRL);
  });

  it('sin permiso es 403, y el permiso se decide antes que la forma de los datos', async () => {
    const m = montar();
    const r = m.riesgo(A, 1);
    await expect(m.crear.ejecutar({ empresaId: A, usuarioId: COLAB, riesgoId: r.id, ...datos })).rejects.toBeInstanceOf(SinPermisoError);
    await expect(m.crear.ejecutar({ empresaId: A, usuarioId: COLAB, riesgoId: 'no-es-uuid', descripcion: '' } as never)).rejects.toBeInstanceOf(SinPermisoError);
    expect(m.estado.riesgosEstado.acciones.size).toBe(0);
  });

  it('un riesgo ajeno o inexistente es 404 (indistinguible)', async () => {
    const m = montar();
    const deA = m.riesgo(A, 1);
    await expect(m.crear.ejecutar({ empresaId: B, usuarioId: ADMIN_B, riesgoId: deA.id, ...datos, responsableId: DE_B })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await expect(m.crear.ejecutar({ ...yo, riesgoId: 'dddddddd-0000-4000-8000-0000000000ff', ...datos })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
  });

  it('rechaza un riesgo retirado o que se retiene (409) y los datos mal formados (400)', async () => {
    const m = montar();
    await expect(m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1, { estado: 'retirado' }).id, ...datos })).rejects.toBeInstanceOf(ConflictoError);
    await expect(m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 2, { decision: 'retener' }).id, ...datos })).rejects.toBeInstanceOf(ConflictoError);
    const ok = m.riesgo(A, 3).id;
    for (const malo of [{ descripcion: ' ' }, { tipo: 'magia' }, { fechaObjetivo: '2027-02-31' }, { responsableId: 'x' }, { controlId: 'x' }])
      await expect(m.crear.ejecutar({ ...yo, riesgoId: ok, ...datos, ...malo } as never), JSON.stringify(malo)).rejects.toBeInstanceOf(ParametroInvalidoError);
    expect(m.estado.riesgosEstado.acciones.size).toBe(0);
  });

  it('el responsable debe ser una persona activa de la empresa; el control, uno vigente de la empresa', async () => {
    const m = montar();
    const r = m.riesgo(A, 1).id;
    for (const responsableId of [BAJA, DE_B, '55555555-5555-4555-8555-555555555555'])
      await expect(m.crear.ejecutar({ ...yo, riesgoId: r, ...datos, responsableId })).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(m.crear.ejecutar({ ...yo, riesgoId: r, ...datos, controlId: CTRL })).rejects.toBeInstanceOf(ParametroInvalidoError); // no existe
    m.control(CTRL, { estado: 'retirado' });
    await expect(m.crear.ejecutar({ ...yo, riesgoId: r, ...datos, controlId: CTRL })).rejects.toBeInstanceOf(ParametroInvalidoError); // retirado
    expect(m.estado.riesgosEstado.acciones.size).toBe(0);
  });

  it('tiene tope de acciones por riesgo (también cuentan las canceladas)', async () => {
    const m = montar();
    const r = m.riesgo(A, 1);
    for (let i = 1; i <= ACCIONES_POR_RIESGO_MAX; i++)
      m.estado.riesgosEstado.acciones.set(`x${i}`, AccionTratamiento.nueva({ id: `cccccccc-0000-4000-8000-${String(i).padStart(12, '0')}`, empresaId: A, riesgoId: r.id, numero: i, ...datos }));
    await expect(m.crear.ejecutar({ ...yo, riesgoId: r.id, ...datos })).rejects.toBeInstanceOf(ConflictoError);
  });

  it('una carrera por el número es un conflicto, y si falla la bitácora no queda nada', async () => {
    const m = montar();
    const r = m.riesgo(A, 1).id;
    m.estado.riesgosEstado.carrera = true;
    await expect(m.crear.ejecutar({ ...yo, riesgoId: r, ...datos })).rejects.toBeInstanceOf(ConflictoError);
    m.estado.riesgosEstado.carrera = false;
    m.estado.fallarBitacora = true;
    await expect(m.crear.ejecutar({ ...yo, riesgoId: r, ...datos })).rejects.toThrow('bitácora');
    expect(m.estado.riesgosEstado.acciones.size).toBe(0);
  });

  it('agregar una acción a un plan aprobado lo devuelve a borrador, con su hecho', async () => {
    const m = montar();
    const { r } = await conPlanAprobado(m);
    await m.crear.ejecutar({ ...yo, riesgoId: r.id, ...datos, descripcion: 'Una más' });
    const e = eventos(m, 'plan.devuelto_a_borrador');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ objeto: 'plan:R-001', despues: { cambio: 'acciones' }, actor: { tipo: 'usuario', usuarioId: ADMIN } });
  });

  it('en un plan que no estaba aprobado no deja hecho de devolución', async () => {
    const m = montar();
    await m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1).id, ...datos });
    expect(eventos(m, 'plan.devuelto_a_borrador')).toHaveLength(0);
  });
});

describe('cambiar el contenido de una acción', () => {
  it('cambia, sube la versión y deja un hecho; sin cambios no escribe nada', async () => {
    const m = montar();
    const r = m.riesgo(A, 1);
    const a = await m.crear.ejecutar({ ...yo, riesgoId: r.id, ...datos });
    const b = await m.cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 1, descripcion: 'Activar MFA', fechaObjetivo: '2027-03-01' });
    expect([b.descripcion, b.fechaObjetivo, b.version]).toEqual(['Activar MFA', '2027-03-01', 2]);
    expect(eventos(m, 'accion.cambiada')).toHaveLength(1);
    const c = await m.cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 2, descripcion: 'Activar MFA' });
    expect(c.version).toBe(2);
    expect(eventos(m, 'accion.cambiada')).toHaveLength(1);
  });

  it('solo administradores; una versión vieja o una cancelada es 409; ajena es 404', async () => {
    const m = montar();
    const a = await m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1).id, ...datos });
    await expect(m.cambiar.ejecutar({ empresaId: A, usuarioId: RESP, id: a.id, versionEsperada: 1, descripcion: 'x' })).rejects.toBeInstanceOf(SinPermisoError);
    await expect(m.cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 9, descripcion: 'x' })).rejects.toBeInstanceOf(ConflictoDeVersionError);
    await expect(m.cambiar.ejecutar({ empresaId: B, usuarioId: ADMIN_B, id: a.id, versionEsperada: 1, descripcion: 'x' })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await m.estadoAccion.ejecutar({ ...yo, id: a.id, versionEsperada: 1, estado: 'cancelada' });
    await expect(m.cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 2, descripcion: 'x' })).rejects.toBeInstanceOf(ConflictoError);
  });

  it('un responsable nuevo debe estar activo; quien ya lo era y se dio de baja no impide corregir otros datos', async () => {
    const m = montar();
    const a = await m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1).id, ...datos });
    await expect(m.cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 1, responsableId: BAJA })).rejects.toBeInstanceOf(ParametroInvalidoError);
    m.estado.documentosEstado.personas.set(A, [persona(ADMIN), persona(COLAB), persona(RESP, false)]);
    const b = await m.cambiar.ejecutar({ ...yo, id: a.id, versionEsperada: 1, descripcion: 'Otra descripción' });
    expect(b.responsableId).toBe(RESP);
  });

  it('cambiar el contenido de un plan aprobado lo devuelve a borrador; cambiar el control solo lo quita o lo pone', async () => {
    const m = montar();
    m.control();
    const { a1 } = await conPlanAprobado(m);
    await m.cambiar.ejecutar({ ...yo, id: a1.id, versionEsperada: 1, controlId: CTRL });
    expect(eventos(m, 'plan.devuelto_a_borrador')).toHaveLength(1);
    expect((await m.cambiar.ejecutar({ ...yo, id: a1.id, versionEsperada: 2, controlId: null })).controlId).toBeNull();
  });
});

describe('cambiar el estado de una acción (permiso por objeto)', () => {
  const crearYo = async (m: Montaje, responsableId = RESP) => (await m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1).id, ...datos, responsableId })).id;

  it('la persona responsable avanza su acción y queda un hecho solo con el estado', async () => {
    const m = montar();
    const id = await crearYo(m);
    const r = await m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 1, estado: 'en_curso', nota: 'Cotizando' });
    expect([r.accion.estado, r.accion.nota, r.accion.version]).toEqual(['en_curso', 'Cotizando', 2]);
    const e = eventos(m, 'accion.estado_cambiado');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ objeto: 'accion_tratamiento:R-001.T1', despues: { estado: 'en_curso' }, actor: { usuarioId: RESP } });
    expect(JSON.stringify(e)).not.toContain('Cotizando');
  });

  it('NEGATIVA: quien no es responsable de la acción recibe 403 y nada cambia', async () => {
    const m = montar();
    const id = await crearYo(m);
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: COLAB, id, versionEsperada: 1, estado: 'hecha' })).rejects.toBeInstanceOf(SinPermisoError);
    expect(m.estado.riesgosEstado.acciones.get(id)?.estado).toBe('pendiente');
    expect(eventos(m, 'accion.estado_cambiado')).toHaveLength(0);
  });

  it('NEGATIVA: ser responsable no basta sin el permiso de estado', async () => {
    const m = montar();
    m.estado.documentosEstado.personas.set(A, [persona(ADMIN), persona(BAJA)]);
    const id = await crearYo(m, BAJA);
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: BAJA, id, versionEsperada: 1, estado: 'en_curso' })).rejects.toBeInstanceOf(SinPermisoError);
  });

  it('NEGATIVA: la persona responsable no cancela ni reactiva', async () => {
    const m = montar();
    const id = await crearYo(m);
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 1, estado: 'cancelada' })).rejects.toBeInstanceOf(SinPermisoError);
    await m.estadoAccion.ejecutar({ ...yo, id, versionEsperada: 1, estado: 'cancelada' });
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 2, estado: 'pendiente' })).rejects.toBeInstanceOf(ConflictoError);
  });

  it('un administrador que ES el responsable no pierde sus facultades: cancela y reactiva', async () => {
    const m = montar();
    const id = await crearYo(m, ADMIN);
    expect((await m.estadoAccion.ejecutar({ ...yo, id, versionEsperada: 1, estado: 'cancelada' })).accion.estado).toBe('cancelada');
    expect((await m.estadoAccion.ejecutar({ ...yo, id, versionEsperada: 2, estado: 'pendiente' })).accion.estado).toBe('pendiente');
  });

  it('un administrador cambia el estado de la acción de otra persona', async () => {
    const m = montar();
    const id = await crearYo(m);
    expect((await m.estadoAccion.ejecutar({ ...yo, id, versionEsperada: 1, estado: 'en_curso' })).accion.estado).toBe('en_curso');
  });

  it('el permiso se decide antes que la forma; una acción de otra empresa es 404; una versión vieja, 409', async () => {
    const m = montar();
    const id = await crearYo(m);
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: BAJA, id: 'x', versionEsperada: 1, estado: 'x' } as never)).rejects.toBeInstanceOf(SinPermisoError);
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id: 'x', versionEsperada: 1, estado: 'hecha' })).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(m.estadoAccion.ejecutar({ empresaId: B, usuarioId: ADMIN_B, id, versionEsperada: 1, estado: 'hecha' })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 7, estado: 'hecha' })).rejects.toBeInstanceOf(ConflictoDeVersionError);
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 1, estado: 'vencida' as never })).rejects.toBeInstanceOf(ParametroInvalidoError);
  });

  it('«hecha» registra la fecha real (hoy en Ecuador por omisión) y no admite una futura', async () => {
    const m = montar();
    const id = await crearYo(m);
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 1, estado: 'hecha', fechaReal: '2026-12-05' })).rejects.toBeInstanceOf(ParametroInvalidoError);
    const r = await m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 1, estado: 'hecha' });
    expect([r.accion.estado, r.accion.fechaReal]).toEqual(['hecha', '2026-12-04']);
  });

  it('una acción cancelada no la cambia su responsable (409)', async () => {
    const m = montar();
    const id = await crearYo(m);
    await m.estadoAccion.ejecutar({ ...yo, id, versionEsperada: 1, estado: 'cancelada' });
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 2, estado: 'en_curso' })).rejects.toBeInstanceOf(ConflictoError);
  });

  it('sin cambios no escribe ni deja hecho', async () => {
    const m = montar();
    const id = await crearYo(m);
    const r = await m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 1, estado: 'pendiente' });
    expect(r.accion.version).toBe(1);
    expect(eventos(m, 'accion.estado_cambiado')).toHaveLength(0);
  });

  it('si falla la bitácora, el estado no cambia', async () => {
    const m = montar();
    const id = await crearYo(m);
    m.estado.fallarBitacora = true;
    await expect(m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id, versionEsperada: 1, estado: 'hecha' })).rejects.toThrow('bitácora');
    expect(m.estado.riesgosEstado.acciones.get(id)?.estado).toBe('pendiente');
  });

  describe('plan aprobado', () => {
    it('el avance (en curso, hecha) NO lo devuelve a borrador', async () => {
      const m = montar();
      const { a1 } = await conPlanAprobado(m);
      await m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id: a1.id, versionEsperada: 1, estado: 'en_curso' });
      await m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id: a1.id, versionEsperada: 2, estado: 'hecha' });
      expect(eventos(m, 'plan.devuelto_a_borrador')).toHaveLength(0);
    });

    it('cancelar una acción lo devuelve a borrador (con el hecho de quien cancela) y reactivarla no deja otro', async () => {
      const m = montar();
      const { a2 } = await conPlanAprobado(m);
      await m.estadoAccion.ejecutar({ ...yo, id: a2.id, versionEsperada: 1, estado: 'cancelada' });
      const e = eventos(m, 'plan.devuelto_a_borrador');
      expect(e).toHaveLength(1);
      expect(e[0]).toMatchObject({ objeto: 'plan:R-001', despues: { cambio: 'acciones' }, actor: { usuarioId: ADMIN } });
      await m.estadoAccion.ejecutar({ ...yo, id: a2.id, versionEsperada: 2, estado: 'pendiente' });
      expect(eventos(m, 'plan.devuelto_a_borrador')).toHaveLength(1);
    });
  });

  describe('aviso del control', () => {
    const entrada = { libreriaCodigo: 'iso-27001-2022-anexo-a', idEstable: 'a27-5-1' };
    const mapear = (m: Montaje) => m.estado.mapeos.set(`${A}|${CTRL}|${entrada.libreriaCodigo}|${entrada.idEstable}`, MapeoControl.crear({ empresaId: A, controlId: CTRL, ...entrada }));
    const evaluar = (m: Montaje, e: 'cumple' | 'parcial') =>
      m.estado.evaluaciones.set(`${A}|${entrada.libreriaCodigo}|${entrada.idEstable}`, Evaluacion.crear({ empresaId: A, ...entrada, libreriaId: LIB, estado: e, comentario: null, version: 1 }));
    const hecha = async (m: Montaje, controlId?: string) => {
      const a = await m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1).id, ...datos, ...(controlId ? { controlId } : {}) });
      return m.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id: a.id, versionEsperada: 1, estado: 'hecha' });
    };

    it('avisa al pasar a «hecha» si el control vinculado no figura como implementado, sin cambiarlo', async () => {
      const m = montar();
      m.control();
      mapear(m);
      evaluar(m, 'parcial');
      expect((await hecha(m, CTRL)).avisos).toEqual(['control_no_implementado']);
      expect(m.estado.evaluaciones.get(`${A}|${entrada.libreriaCodigo}|${entrada.idEstable}`)?.estado).toBe('parcial');
    });

    it('avisa si el control no tiene mapeos (no se puede saber)', async () => {
      const m = montar();
      m.control();
      expect((await hecha(m, CTRL)).avisos).toEqual(['control_no_implementado']);
    });

    it('no avisa si todas las entradas que cubre el control están cumplidas', async () => {
      const m = montar();
      m.control();
      mapear(m);
      evaluar(m, 'cumple');
      expect((await hecha(m, CTRL)).avisos).toEqual([]);
    });

    it('no avisa sin control vinculado ni al pasar a otro estado', async () => {
      const m = montar();
      expect((await hecha(m)).avisos).toEqual([]);
      const m2 = montar();
      m2.control();
      const a = await m2.crear.ejecutar({ ...yo, riesgoId: m2.riesgo(A, 1).id, ...datos, controlId: CTRL });
      expect((await m2.estadoAccion.ejecutar({ empresaId: A, usuarioId: RESP, id: a.id, versionEsperada: 1, estado: 'en_curso' })).avisos).toEqual([]);
    });
  });
});

describe('verificar la eficacia', () => {
  const hecha = async (m: Montaje) => {
    const a = await m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1).id, ...datos });
    return m.estadoAccion.ejecutar({ ...yo, id: a.id, versionEsperada: 1, estado: 'hecha', fechaReal: '2026-12-01' });
  };

  it('registra fecha y nota, y deja un hecho sin texto', async () => {
    const m = montar();
    const { accion } = await hecha(m);
    const v = await m.verificar.ejecutar({ ...yo, id: accion.id, versionEsperada: 2, fecha: '2026-12-03', nota: 'Se probó el ingreso con un usuario nuevo' });
    expect([v.verificacion, v.version]).toEqual([{ fecha: '2026-12-03', nota: 'Se probó el ingreso con un usuario nuevo' }, 3]);
    const e = eventos(m, 'accion.verificada');
    expect(e).toHaveLength(1);
    expect(JSON.stringify(e)).not.toContain('ingreso');
  });

  it('solo administradores; exige una acción hecha y una fecha entre la real y hoy', async () => {
    const m = montar();
    const { accion } = await hecha(m);
    await expect(m.verificar.ejecutar({ empresaId: A, usuarioId: RESP, id: accion.id, versionEsperada: 2, fecha: '2026-12-03', nota: 'x' })).rejects.toBeInstanceOf(SinPermisoError);
    for (const fecha of ['2026-11-30', '2026-12-05'])
      await expect(m.verificar.ejecutar({ ...yo, id: accion.id, versionEsperada: 2, fecha, nota: 'x' })).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(m.verificar.ejecutar({ ...yo, id: accion.id, versionEsperada: 2, fecha: '2026-12-03', nota: ' ' })).rejects.toBeInstanceOf(ParametroInvalidoError);
    const pendiente = await m.crear.ejecutar({ ...yo, riesgoId: m.riesgo(A, 2).id, ...datos });
    await expect(m.verificar.ejecutar({ ...yo, id: pendiente.id, versionEsperada: 1, fecha: '2026-12-03', nota: 'x' })).rejects.toBeInstanceOf(ConflictoError);
    await expect(m.verificar.ejecutar({ empresaId: B, usuarioId: ADMIN_B, id: accion.id, versionEsperada: 2, fecha: '2026-12-03', nota: 'x' })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
  });

  it('verificar no devuelve a borrador un plan aprobado', async () => {
    const m = montar();
    const { a1 } = await conPlanAprobado(m);
    await m.estadoAccion.ejecutar({ ...yo, id: a1.id, versionEsperada: 1, estado: 'hecha', fechaReal: '2026-12-01' });
    await m.verificar.ejecutar({ ...yo, id: a1.id, versionEsperada: 2, fecha: '2026-12-02', nota: 'Comprobado' });
    expect(eventos(m, 'plan.devuelto_a_borrador')).toHaveLength(0);
  });
});

describe('listar las acciones', () => {
  const sembrar = async (m: Montaje) => {
    const r1 = m.riesgo(A, 1);
    const r2 = m.riesgo(A, 2);
    const a = await m.crear.ejecutar({ ...yo, riesgoId: r1.id, ...datos, fechaObjetivo: '2026-12-01' }); // vencida
    const b = await m.crear.ejecutar({ ...yo, riesgoId: r1.id, ...datos, responsableId: COLAB });
    const c = await m.crear.ejecutar({ ...yo, riesgoId: r2.id, ...datos });
    await m.estadoAccion.ejecutar({ ...yo, id: c.id, versionEsperada: 1, estado: 'hecha', fechaReal: '2026-12-02' });
    return { a, b, c, r1 };
  };

  it('trae todas con su código y marca de vencida; colaboradores consultan; sin permiso es 403', async () => {
    const m = montar();
    await sembrar(m);
    const lista = await m.listar.ejecutar({ empresaId: A, usuarioId: COLAB });
    expect(lista.map((x) => [x.codigo, x.vencida])).toEqual([['R-001.T1', true], ['R-001.T2', false], ['R-002.T1', false]]);
    await expect(m.listar.ejecutar({ empresaId: A, usuarioId: '12121212-1212-4212-8212-121212121212' })).rejects.toBeInstanceOf(SinPermisoError);
  });

  it('filtra por riesgo, responsable, estado y vencidas', async () => {
    const m = montar();
    const { r1 } = await sembrar(m);
    const codigos = async (f: Record<string, unknown>) => (await m.listar.ejecutar({ ...yo, ...f })).map((x) => x.codigo);
    expect(await codigos({ riesgoId: r1.id })).toEqual(['R-001.T1', 'R-001.T2']);
    expect(await codigos({ responsableId: COLAB })).toEqual(['R-001.T2']);
    expect(await codigos({ estado: 'hecha' })).toEqual(['R-002.T1']);
    expect(await codigos({ vencidas: true })).toEqual(['R-001.T1']);
    await expect(m.listar.ejecutar({ ...yo, estado: 'vencida' } as never)).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(m.listar.ejecutar({ ...yo, riesgoId: 'x' })).rejects.toBeInstanceOf(ParametroInvalidoError);
  });

  it('AISLAMIENTO: la otra empresa no ve nada de A', async () => {
    const m = montar();
    await sembrar(m);
    expect(await m.listar.ejecutar({ empresaId: B, usuarioId: ADMIN_B })).toEqual([]);
  });
});
