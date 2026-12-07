import { describe, expect, it } from 'vitest';
import { Riesgo } from '../domain/riesgo.js';
import { AprobarPlanUseCase, APROBACIONES_POR_RIESGO_MAX, ObtenerPlanUseCase } from './plan.use-cases.js';
import { CambiarAccionUseCase, CambiarEstadoAccionUseCase, CrearAccionUseCase } from './acciones.use-cases.js';
import { ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError, SinPermisoError } from './errores.js';
import { A, ADMIN, B, COLAB, EstadoFalso, crearAutorizacionFalsa, crearUnidadFalsa } from './prueba/fakes.js';
import { CambiarRiesgoUseCase } from './riesgos.use-cases.js';

const ADMIN_B = '66666666-6666-4666-8666-666666666666';
const RESP = '88888888-8888-4888-8888-888888888888';
const OTRO = '55555555-5555-4555-8555-555555555555';
const persona = (id: string) => ({ id, nombre: 'Persona ' + id.slice(0, 2), rol: 'colaborador', activa: true });
/** Huella de mentira, determinista y de 64 hexadecimales (la real es SHA-256 y la aporta la infraestructura). */
const hash = (t: string) => {
  let h = 0xcbf29ce484222325n;
  for (const c of t) h = BigInt.asUintN(64, (h ^ BigInt(c.codePointAt(0)!)) * 0x100000001b3n);
  return h.toString(16).padStart(16, '0').repeat(4);
};
const constancia = { tipo: 'acta' as const, referencia: 'Acta 3, carpeta SIG', fecha: '2026-12-01' };

const montar = () => {
  const estado = new EstadoFalso();
  estado.conceder(ADMIN, A, 'riesgos.ver', 'riesgos.gestionar', 'riesgos.aceptar', 'acciones.estado');
  estado.conceder(RESP, A, 'riesgos.ver', 'acciones.estado');
  estado.conceder(COLAB, A, 'riesgos.ver', 'acciones.estado');
  estado.conceder(ADMIN_B, B, 'riesgos.ver', 'riesgos.gestionar', 'riesgos.aceptar');
  estado.documentosEstado.personas.set(A, [persona(ADMIN), persona(COLAB), persona(RESP), persona(OTRO)]);
  estado.documentosEstado.personas.set(B, [persona(ADMIN_B)]);
  let n = 0;
  const reloj = () => new Date('2026-12-04T15:00:00Z');
  const nuevoId = () => `eeeeeeee-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const u = crearUnidadFalsa(estado);
  const aut = crearAutorizacionFalsa(estado);
  const riesgo = (empresaId: typeof A, k: number, extra: Record<string, unknown> = {}) => {
    const r = Riesgo.crear({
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
    estado.riesgos.set(r.id, r);
    return r;
  };
  return {
    estado,
    riesgo,
    crearAccion: new CrearAccionUseCase(u, aut, reloj, nuevoId, hash),
    cambiarAccion: new CambiarAccionUseCase(u, aut, reloj, hash),
    estadoAccion: new CambiarEstadoAccionUseCase(u, aut, reloj, hash),
    cambiarRiesgo: new CambiarRiesgoUseCase(u, aut, reloj, hash),
    aprobar: new AprobarPlanUseCase(u, aut, reloj, nuevoId, hash),
    obtener: new ObtenerPlanUseCase(u, aut, hash),
  };
};
type Montaje = ReturnType<typeof montar>;
const yo = { empresaId: A, usuarioId: ADMIN };
const accion = { descripcion: 'Activar el doble factor', tipo: 'control_nuevo' as const, responsableId: RESP, fechaObjetivo: '2027-01-31' };
const eventos = (m: Montaje, a: string) => m.estado.eventos.filter((e) => e.accion === a);

/** Un riesgo con dos acciones, listo para aprobar su plan. */
const conAcciones = async (m: Montaje, extra: Record<string, unknown> = {}) => {
  const r = m.riesgo(A, 1, extra);
  const a1 = await m.crearAccion.ejecutar({ ...yo, riesgoId: r.id, ...accion });
  const a2 = await m.crearAccion.ejecutar({ ...yo, riesgoId: r.id, ...accion, descripcion: 'Capacitar al personal' });
  const { huella } = await m.obtener.ejecutar({ ...yo, riesgoId: r.id });
  return { r, a1, a2, huella };
};
/** Aprueba el plan y limpia la bitácora para mirar solo lo que sigue. */
const aprobado = async (m: Montaje, extra: Record<string, unknown> = {}) => {
  const base = await conAcciones(m, extra);
  await m.aprobar.ejecutar({ ...yo, riesgoId: base.r.id, huella: base.huella, constancia });
  m.estado.eventos.length = 0;
  return base;
};

describe('aprobar el plan de tratamiento', () => {
  it('guarda responsable, quien registra y la constancia; deja un hecho con solo el tipo y si fue la misma persona', async () => {
    const m = montar();
    const { r, huella } = await conAcciones(m, { responsableId: RESP });
    const plan = await m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia });
    expect(plan.estado).toBe('aprobado');
    expect(plan.aprobacion).toMatchObject({ numero: 1, responsableId: RESP, registradaPor: ADMIN, decision: 'mitigar', mismaPersona: false, constancia });
    const e = eventos(m, 'plan.aprobado');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ objeto: 'plan:R-001', despues: { constancia_tipo: 'acta', misma_persona: false }, actor: { usuarioId: ADMIN } });
    expect(JSON.stringify(e)).not.toContain('Acta 3');
  });

  it('«misma persona» se deriva cuando quien registra es el responsable del riesgo', async () => {
    const m = montar();
    const { r, huella } = await conAcciones(m); // responsable del riesgo = ADMIN
    const plan = await m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia });
    expect(plan.aprobacion?.mismaPersona).toBe(true);
    expect(eventos(m, 'plan.aprobado')[0]).toMatchObject({ despues: { misma_persona: true } });
  });

  it('sin el permiso de aceptar es 403, y el permiso se decide antes que la forma', async () => {
    const m = montar();
    const { r, huella } = await conAcciones(m);
    m.estado.conceder(OTRO, A, 'riesgos.ver', 'riesgos.gestionar'); // administra riesgos pero no tiene riesgos.aceptar
    for (const usuarioId of [COLAB, OTRO]) {
      await expect(m.aprobar.ejecutar({ empresaId: A, usuarioId, riesgoId: r.id, huella, constancia })).rejects.toBeInstanceOf(SinPermisoError);
      await expect(m.aprobar.ejecutar({ empresaId: A, usuarioId, riesgoId: 'x', huella: 'x', constancia: {} } as never)).rejects.toBeInstanceOf(SinPermisoError);
    }
    expect(m.estado.riesgosEstado.aprobaciones.size).toBe(0);
  });

  it('valida la constancia y la huella (400)', async () => {
    const m = montar();
    const { r, huella } = await conAcciones(m);
    const con = (c: Record<string, unknown>, h = huella) => m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella: h, constancia: { ...constancia, ...c } } as never);
    for (const malo of [{ tipo: 'rumor' }, { referencia: ' ' }, { referencia: 'x'.repeat(201) }, { fecha: '2026-12-05' }, { fecha: 'ayer' }])
      await expect(con(malo), JSON.stringify(malo)).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(con({}, 'corta')).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: 'x', huella, constancia })).rejects.toBeInstanceOf(ParametroInvalidoError);
    expect(m.estado.riesgosEstado.aprobaciones.size).toBe(0);
  });

  it('un riesgo ajeno o inexistente es 404', async () => {
    const m = montar();
    const { r, huella } = await conAcciones(m);
    await expect(m.aprobar.ejecutar({ empresaId: B, usuarioId: ADMIN_B, riesgoId: r.id, huella, constancia })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: 'dddddddd-0000-4000-8000-0000000000ff', huella, constancia })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
  });

  it('no se aprueba sin responsable del riesgo, sin acciones vigentes, reteniendo ni con el riesgo retirado (409)', async () => {
    const m = montar();
    const sinResp = m.riesgo(A, 1, { responsableId: null });
    await m.crearAccion.ejecutar({ ...yo, riesgoId: sinResp.id, ...accion });
    const { huella } = await m.obtener.ejecutar({ ...yo, riesgoId: sinResp.id });
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: sinResp.id, huella, constancia })).rejects.toBeInstanceOf(ConflictoError);
    const sinAcc = m.riesgo(A, 2);
    const h2 = (await m.obtener.ejecutar({ ...yo, riesgoId: sinAcc.id })).huella;
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: sinAcc.id, huella: h2, constancia })).rejects.toBeInstanceOf(ConflictoError);
    const retiene = m.riesgo(A, 3, { decision: 'retener' });
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: retiene.id, huella: h2, constancia })).rejects.toBeInstanceOf(ConflictoError);
    const retirado = m.riesgo(A, 4);
    await m.crearAccion.ejecutar({ ...yo, riesgoId: retirado.id, ...accion });
    m.estado.riesgos.set(retirado.id, retirado.retirar());
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: retirado.id, huella, constancia })).rejects.toBeInstanceOf(ConflictoError);
    expect(m.estado.riesgosEstado.aprobaciones.size).toBe(0);
  });

  it('exige la huella del plan que la persona vio: si cambió en medio, 409', async () => {
    const m = montar();
    const { r, a1, huella } = await conAcciones(m);
    await m.cambiarAccion.ejecutar({ ...yo, id: a1.id, versionEsperada: 1, descripcion: 'Otra cosa' });
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia })).rejects.toBeInstanceOf(ConflictoError);
    expect(m.estado.riesgosEstado.aprobaciones.size).toBe(0);
  });

  it('un plan ya aprobado no se aprueba otra vez (409); tras devolverse a borrador, sí, con el número siguiente', async () => {
    const m = montar();
    const { r, a1, huella } = await aprobado(m);
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia })).rejects.toBeInstanceOf(ConflictoError);
    await m.cambiarAccion.ejecutar({ ...yo, id: a1.id, versionEsperada: 1, descripcion: 'Otra cosa' });
    const nueva = (await m.obtener.ejecutar({ ...yo, riesgoId: r.id })).huella;
    const plan = await m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella: nueva, constancia });
    expect([plan.estado, plan.aprobacion?.numero, plan.aprobaciones.map((x) => x.numero)]).toEqual(['aprobado', 2, [1, 2]]);
  });

  it('una carrera por el número es un conflicto, y si falla la bitácora no queda aprobación', async () => {
    const m = montar();
    const { r, huella } = await conAcciones(m);
    m.estado.riesgosEstado.carrera = true;
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia })).rejects.toBeInstanceOf(ConflictoError);
    m.estado.riesgosEstado.carrera = false;
    m.estado.fallarBitacora = true;
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia })).rejects.toThrow('bitácora');
    expect(m.estado.riesgosEstado.aprobaciones.size).toBe(0);
  });

  it('tiene tope de aprobaciones por riesgo', async () => {
    const m = montar();
    expect(APROBACIONES_POR_RIESGO_MAX).toBeGreaterThan(1);
    const { r, huella } = await conAcciones(m);
    const previa = await m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella, constancia });
    const modelo = m.estado.riesgosEstado.aprobaciones.get(previa.aprobacion!.id)!;
    for (let i = 2; i <= APROBACIONES_POR_RIESGO_MAX; i++) m.estado.riesgosEstado.aprobaciones.set(`x${i}`, Object.assign(Object.create(Object.getPrototypeOf(modelo)), modelo, { id: `x${i}`, numero: i }));
    await m.cambiarAccion.ejecutar({ ...yo, id: previa.acciones[0]!.id, versionEsperada: 1, descripcion: 'Otra cosa' });
    const nueva = (await m.obtener.ejecutar({ ...yo, riesgoId: r.id })).huella;
    await expect(m.aprobar.ejecutar({ ...yo, riesgoId: r.id, huella: nueva, constancia })).rejects.toBeInstanceOf(ConflictoError);
  });
});

describe('consultar el plan', () => {
  it('borrador sin aprobar, con sus avisos y las acciones; el colaborador consulta', async () => {
    const m = montar();
    const { r } = await conAcciones(m);
    const plan = await m.obtener.ejecutar({ empresaId: A, usuarioId: COLAB, riesgoId: r.id });
    expect([plan.estado, plan.cambios, plan.aprobacion, plan.aprobaciones, plan.avisos, plan.acciones.length, plan.riesgoCodigo]).toEqual(['borrador', [], null, [], ['mitigar_sin_control'], 2, 'R-001']);
    expect(plan.huella).toMatch(/^[0-9a-f]{64}$/);
  });

  it('un riesgo sin acciones avisa; retener no tiene plan; sin permiso 403; ajeno 404; forma 400', async () => {
    const m = montar();
    expect((await m.obtener.ejecutar({ ...yo, riesgoId: m.riesgo(A, 1).id })).avisos).toEqual(['sin_acciones', 'mitigar_sin_control']);
    const retiene = await m.obtener.ejecutar({ ...yo, riesgoId: m.riesgo(A, 2, { decision: 'retener' }).id });
    expect([retiene.estado, retiene.avisos]).toEqual(['no_corresponde', []]);
    await expect(m.obtener.ejecutar({ empresaId: A, usuarioId: '12121212-1212-4212-8212-121212121212', riesgoId: 'x' })).rejects.toBeInstanceOf(SinPermisoError);
    await expect(m.obtener.ejecutar({ empresaId: B, usuarioId: ADMIN_B, riesgoId: 'dddddddd-0000-4000-8000-000000000001' })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await expect(m.obtener.ejecutar({ ...yo, riesgoId: 'x' })).rejects.toBeInstanceOf(ParametroInvalidoError);
  });

  it('un vínculo con un control de la empresa quita el aviso de «mitigar sin control»', async () => {
    const m = montar();
    const { r } = await conAcciones(m);
    m.estado.vinculosControl.set(`${A}|${r.id}|c0c0c0c0-0000-4000-8000-000000000001`, ADMIN);
    expect((await m.obtener.ejecutar({ ...yo, riesgoId: r.id })).avisos).toEqual([]);
  });

  it('aprobado, y de nuevo borrador con la causa cuando cambian las acciones', async () => {
    const m = montar();
    const { r, a2 } = await aprobado(m);
    expect((await m.obtener.ejecutar({ ...yo, riesgoId: r.id })).estado).toBe('aprobado');
    await m.estadoAccion.ejecutar({ ...yo, id: a2.id, versionEsperada: 1, estado: 'cancelada' });
    expect(await m.obtener.ejecutar({ ...yo, riesgoId: r.id })).toMatchObject({ estado: 'borrador', cambios: ['acciones'] });
  });
});

describe('devolver el plan a borrador por la decisión o el responsable del riesgo', () => {
  it('cambiar la decisión deja un hecho con la causa y el actor', async () => {
    const m = montar();
    const { r } = await aprobado(m);
    await m.cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: 1, decision: 'transferir' });
    const e = eventos(m, 'plan.devuelto_a_borrador');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ objeto: 'plan:R-001', despues: { cambio: 'decision' }, actor: { usuarioId: ADMIN } });
    expect((await m.obtener.ejecutar({ ...yo, riesgoId: r.id })).cambios).toEqual(['decision']);
  });

  it('cambiar el responsable del riesgo deja un hecho; los dos a la vez, uno por causa', async () => {
    const m = montar();
    const { r } = await aprobado(m);
    await m.cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: 1, responsableId: RESP });
    expect(eventos(m, 'plan.devuelto_a_borrador').map((e) => e.despues)).toEqual([{ cambio: 'responsable' }]);
    const m2 = montar();
    const { r: r2 } = await aprobado(m2);
    await m2.cambiarRiesgo.ejecutar({ ...yo, id: r2.id, versionEsperada: 1, responsableId: RESP, decision: 'evitar' });
    expect(eventos(m2, 'plan.devuelto_a_borrador').map((e) => e.despues)).toEqual([{ cambio: 'decision' }, { cambio: 'responsable' }]);
  });

  it('el título, la descripción y el escenario no devuelven el plan a borrador', async () => {
    const m = montar();
    const { r } = await aprobado(m);
    await m.cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: 1, titulo: 'Otro título', descripcion: 'Más detalle', escenario: 'Otro escenario' });
    expect(eventos(m, 'plan.devuelto_a_borrador')).toHaveLength(0);
    expect((await m.obtener.ejecutar({ ...yo, riesgoId: r.id })).estado).toBe('aprobado');
  });

  it('si no estaba aprobado, o si el riesgo pasa a retenerse, no deja hecho', async () => {
    const m = montar();
    const { r } = await conAcciones(m);
    await m.cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: 1, decision: 'transferir' });
    expect(eventos(m, 'plan.devuelto_a_borrador')).toHaveLength(0);
    const m2 = montar();
    const { r: r2 } = await aprobado(m2);
    await m2.cambiarRiesgo.ejecutar({ ...yo, id: r2.id, versionEsperada: 1, decision: 'retener' });
    expect(eventos(m2, 'plan.devuelto_a_borrador')).toHaveLength(0);
    expect((await m2.obtener.ejecutar({ ...yo, riesgoId: r2.id })).estado).toBe('no_corresponde');
  });

  it('el hecho va en la misma transacción: si falla la bitácora, el riesgo no cambia', async () => {
    const m = montar();
    const { r } = await aprobado(m);
    m.estado.fallarBitacora = true;
    await expect(m.cambiarRiesgo.ejecutar({ ...yo, id: r.id, versionEsperada: 1, decision: 'transferir' })).rejects.toThrow('bitácora');
    expect(m.estado.riesgos.get(r.id)?.decision).toBe('mitigar');
  });
});
