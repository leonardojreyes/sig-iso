import { describe, expect, it } from 'vitest';
import { EvaluacionRiesgo } from '../domain/evaluacion-riesgo.js';
import { Riesgo } from '../domain/riesgo.js';
import { ConflictoDeVersionError, ConflictoError, EntradaNoEncontradaError, ParametroInvalidoError, SinPermisoError } from './errores.js';
import { sha256Hex, texto } from './prueba/archivos.js';
import { A, ADMIN, B, COLAB, EstadoFalso, crearAutorizacionFalsa, crearUnidadFalsa } from './prueba/fakes.js';
import { ListarEvaluacionesRiesgoUseCase, RegistrarEvaluacionesMigradasUseCase, RevaluarRiesgoUseCase, RevisarRiesgoUseCase, TOPE_EVALUACIONES } from './evaluaciones-riesgo.use-cases.js';
import { CambiarRiesgoUseCase, CrearRiesgoUseCase } from './riesgos.use-cases.js';

const ADMIN_B = '66666666-6666-4666-8666-666666666666';
const montar = () => {
  const estado = new EstadoFalso();
  estado.conceder(ADMIN, A, 'riesgos.ver', 'riesgos.gestionar');
  estado.conceder(COLAB, A, 'riesgos.ver');
  estado.conceder(ADMIN_B, B, 'riesgos.ver', 'riesgos.gestionar');
  let t = 0;
  let n = 0;
  const reloj = () => new Date(Date.UTC(2026, 10, 17, 12, 0, t++)); // 17 de noviembre de 2026, 07:00 en Ecuador
  const nuevoId = () => `eeeeeeee-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const u = crearUnidadFalsa(estado);
  const aut = crearAutorizacionFalsa(estado);
  return {
    estado,
    crear: new CrearRiesgoUseCase(u, aut, reloj, nuevoId),
    cambiar: new CambiarRiesgoUseCase(u, aut, reloj, (t) => sha256Hex(texto(t))),
    revaluar: new RevaluarRiesgoUseCase(u, aut, reloj, nuevoId),
    revisar: new RevisarRiesgoUseCase(u, aut, reloj, nuevoId),
    listar: new ListarEvaluacionesRiesgoUseCase(u, aut),
    migradas: new RegistrarEvaluacionesMigradasUseCase(u),
  };
};
const yo = { empresaId: A, usuarioId: ADMIN };
const nuevo = { titulo: 'Pérdida de portátiles', escenario: 'Robo en un viaje', responsableId: ADMIN, probabilidad: 3, impacto: 4, decision: 'mitigar' as const };
const reval = { probabilidad: 2, impacto: 4, motivo: 'incidente' as const };

describe('tope del historial', () => {
  it('no admite más evaluaciones que las que el contrato puede devolver', async () => {
    const { crear, revaluar, revisar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    for (let numero = 2; numero <= TOPE_EVALUACIONES; numero++) {
      const e = EvaluacionRiesgo.reconstruir({ id: `ffffffff-0000-4000-8000-${String(numero).padStart(12, '0')}`, empresaId: A, riesgoId: r.id, numero, tipo: 'revision', probabilidad: 3, impacto: 4, creadoPor: ADMIN, creadoEn: new Date() });
      estado.riesgosEstado.evaluacionesRiesgo.set(e.id, e);
    }
    await expect(revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, ...reval })).rejects.toMatchObject({ motivo: 'tope_de_evaluaciones' });
    await expect(revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 })).rejects.toBeInstanceOf(ConflictoError);
  });
});

describe('revaluar un riesgo', () => {
  it('agrega la evaluación 2, deja el análisis vigente en el riesgo, reinicia la próxima revisión y registra solo tipo y motivo', async () => {
    const { crear, revaluar, listar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    estado.eventos.length = 0;
    const res = await revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, ...reval, nota: 'NOTA-PRIVADA: se instaló cifrado' });
    expect(res.riesgo).toMatchObject({ probabilidad: 2, impacto: 4, puntaje: 8, nivel: 'medio', version: 2 });
    expect(res.evaluacion).toMatchObject({ numero: 2, tipo: 'revaluacion', motivo: 'incidente', probabilidad: 2, impacto: 4, nivel: 'medio', criteriosVersion: null, migrada: false, creadoPor: ADMIN });
    expect(res.proximaRevision).toBe('2027-11-17');
    const historial = await listar.ejecutar({ ...yo, id: r.id });
    expect(historial.map((e) => [e.numero, e.tipo])).toEqual([[1, 'inicial'], [2, 'revaluacion']]);
    expect(estado.eventos).toEqual([expect.objectContaining({ accion: 'evaluacion.registrada', objeto: 'evaluacion_riesgo:R-001.E2', resultado: 'ok', despues: { tipo: 'revaluacion', motivo: 'incidente' } })]);
    expect(JSON.stringify(estado.eventos)).not.toMatch(/NOTA-PRIVADA|cifrado/);
  });

  it('guarda la versión de criterios vigente con que se evaluó', async () => {
    const { crear, revaluar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    const d = ['a', 'b', 'c', 'd', 'e'] as never;
    estado.riesgosEstado.criterios.set(`${A}|1`, { version: 1, probabilidad: d, impacto: d, nivelAceptacion: 'medio', creadoPor: ADMIN, creadoEn: new Date() });
    estado.riesgosEstado.criterios.set(`${A}|2`, { version: 2, probabilidad: d, impacto: d, nivelAceptacion: 'medio', creadoPor: ADMIN, creadoEn: new Date() });
    const res = await revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, ...reval });
    expect(res.evaluacion.criteriosVersion).toBe(2);
  });

  it('solo quien gestiona riesgos; sin permiso no se escribe nada', async () => {
    const { crear, revaluar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    const antes = estado.eventos.length;
    await expect(revaluar.ejecutar({ empresaId: A, usuarioId: COLAB, id: r.id, versionEsperada: 1, ...reval })).rejects.toBeInstanceOf(SinPermisoError);
    expect(estado.eventos).toHaveLength(antes);
    expect(estado.riesgosEstado.evaluacionesRiesgo.size).toBe(1);
  });

  it('rechaza un motivo fuera de la lista, una escala inválida y una versión inválida', async () => {
    const { crear, revaluar } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    for (const malo of [{ motivo: 'porque sí' }, { motivo: 'tras_tratamiento' }, { motivo: undefined }, { probabilidad: 0 }, { impacto: 6 }, { nota: 'x'.repeat(501) }])
      await expect(revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, ...reval, ...malo } as never), JSON.stringify(malo)).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 0, ...reval })).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(revaluar.ejecutar({ ...yo, id: 'no-uuid', versionEsperada: 1, ...reval })).rejects.toBeInstanceOf(ParametroInvalidoError);
  });

  it('un riesgo de otra empresa responde igual que uno que no existe', async () => {
    const { crear, revaluar } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    await expect(revaluar.ejecutar({ empresaId: B, usuarioId: ADMIN_B, id: r.id, versionEsperada: 1, ...reval })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
  });

  it('versión vieja: 409; riesgo retirado: 409', async () => {
    const { crear, revaluar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    await revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, ...reval });
    await expect(revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, ...reval })).rejects.toBeInstanceOf(ConflictoDeVersionError);
    const vigente = estado.riesgos.get(r.id) as Riesgo;
    estado.riesgos.set(r.id, vigente.retirar());
    await expect(revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 3, ...reval })).rejects.toBeInstanceOf(ConflictoError);
  });

  it('si otra persona evaluó en medio, 409 y no queda nada a medias', async () => {
    const { crear, revaluar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    estado.riesgosEstado.carrera = true;
    await expect(revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, ...reval })).rejects.toBeInstanceOf(ConflictoError);
    estado.riesgosEstado.carrera = false;
    expect(estado.riesgosEstado.evaluacionesRiesgo.size).toBe(1);
    expect(estado.riesgos.get(r.id)).toMatchObject({ probabilidad: 3, version: 1 });
  });

  it('si falla la bitácora se revierte todo: ni evaluación ni cambio en el riesgo', async () => {
    const { crear, revaluar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    estado.fallarBitacora = true;
    await expect(revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, ...reval })).rejects.toThrow('bitácora');
    estado.fallarBitacora = false;
    expect(estado.riesgosEstado.evaluacionesRiesgo.size).toBe(1);
    expect(estado.riesgos.get(r.id)).toMatchObject({ probabilidad: 3, impacto: 4, version: 1 });
  });

  it('siempre hay coherencia: el análisis vigente del riesgo es el de la última evaluación', async () => {
    const { crear, revaluar, revisar, listar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    const a = await revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: 5, impacto: 5, motivo: 'incidente' });
    const b = await revisar.ejecutar({ ...yo, id: r.id, versionEsperada: a.riesgo.version });
    await revaluar.ejecutar({ ...yo, id: r.id, versionEsperada: b.riesgo.version, probabilidad: 1, impacto: 2, motivo: 'periodica' });
    const h = await listar.ejecutar({ ...yo, id: r.id });
    const ultima = h[h.length - 1];
    expect(h.map((e) => e.numero)).toEqual([1, 2, 3, 4]);
    expect(estado.riesgos.get(r.id)).toMatchObject({ probabilidad: ultima?.probabilidad, impacto: ultima?.impacto });
  });
});

describe('registrar una revisión sin cambio', () => {
  it('queda en el historial con los mismos valores, reinicia la próxima revisión y registra solo el tipo', async () => {
    const { crear, revisar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    estado.eventos.length = 0;
    const res = await revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, nota: 'NOTA-PRIVADA revisado' });
    expect(res.evaluacion).toMatchObject({ numero: 2, tipo: 'revision', motivo: null, probabilidad: 3, impacto: 4, nota: 'NOTA-PRIVADA revisado' });
    expect(res.riesgo).toMatchObject({ probabilidad: 3, impacto: 4 });
    expect(res.proximaRevision).toBe('2027-11-17');
    expect(estado.eventos).toEqual([expect.objectContaining({ accion: 'evaluacion.registrada', objeto: 'evaluacion_riesgo:R-001.E2', despues: { tipo: 'revision' } })]);
    expect(JSON.stringify(estado.eventos)).not.toMatch(/NOTA-PRIVADA/);
  });
  it('sube la versión del riesgo aunque sea el mismo día: repetirla con la versión vieja es 409', async () => {
    const { crear, revisar } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    expect((await revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 })).riesgo.version).toBe(2);
    await expect(revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 })).rejects.toBeInstanceOf(ConflictoDeVersionError);
  });
  it('permiso, empresa, versión y reversión como al revaluar', async () => {
    const { crear, revisar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    await expect(revisar.ejecutar({ empresaId: A, usuarioId: COLAB, id: r.id, versionEsperada: 1 })).rejects.toBeInstanceOf(SinPermisoError);
    await expect(revisar.ejecutar({ empresaId: B, usuarioId: ADMIN_B, id: r.id, versionEsperada: 1 })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await expect(revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 7 })).rejects.toBeInstanceOf(ConflictoDeVersionError);
    estado.fallarBitacora = true;
    await expect(revisar.ejecutar({ ...yo, id: r.id, versionEsperada: 1 })).rejects.toThrow('bitácora');
    estado.fallarBitacora = false;
    expect(estado.riesgosEstado.evaluacionesRiesgo.size).toBe(1);
  });
});

describe('cambiar un riesgo ya no toca probabilidad ni impacto (cambio incompatible)', () => {
  it('los rechaza con 400: se cambian revaluando', async () => {
    const { crear, cambiar } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    await expect(cambiar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, probabilidad: 1 } as never)).rejects.toBeInstanceOf(ParametroInvalidoError);
    await expect(cambiar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, impacto: 1 } as never)).rejects.toBeInstanceOf(ParametroInvalidoError);
  });
  it('cambia escenario y próxima revisión y registra solo QUÉ campos cambiaron', async () => {
    const { crear, cambiar, estado } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    estado.eventos.length = 0;
    await cambiar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, escenario: 'ESCENARIO-PRIVADO se pierde un portátil', proximaRevision: '2027-03-01' });
    expect(estado.eventos).toEqual([
      expect.objectContaining({
        accion: 'riesgo.cambiado',
        objeto: 'riesgo:R-001',
        despues: { titulo_cambiado: false, descripcion_cambiada: false, decision_cambiada: false, responsable_cambiado: false, escenario_cambiado: true, proxima_revision_cambiada: true },
      }),
    ]);
    expect(JSON.stringify(estado.eventos)).not.toMatch(/ESCENARIO-PRIVADO|2027-03-01/);
  });
  it('no deja el escenario en blanco una vez escrito', async () => {
    const { crear, cambiar } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo, escenario: 'Se pierde un portátil' });
    await expect(cambiar.ejecutar({ ...yo, id: r.id, versionEsperada: 1, escenario: null })).rejects.toBeInstanceOf(ParametroInvalidoError);
  });
});

describe('listar las evaluaciones de un riesgo', () => {
  it('administrador y colaborador consultan; otra empresa recibe 404; las residuales también aparecen', async () => {
    const { crear, listar } = montar();
    const r = await crear.ejecutar({ ...yo, ...nuevo });
    const h = await listar.ejecutar({ empresaId: A, usuarioId: COLAB, id: r.id });
    expect(h).toEqual([expect.objectContaining({ numero: 1, tipo: 'inicial', motivo: null, criteriosVersion: null, migrada: false, puntaje: 12, nivel: 'alto', creadoPor: ADMIN })]);
    expect(typeof h[0]?.creadoEn).toBe('string');
    await expect(listar.ejecutar({ empresaId: B, usuarioId: ADMIN_B, id: r.id })).rejects.toBeInstanceOf(EntradaNoEncontradaError);
    await expect(listar.ejecutar({ empresaId: A, usuarioId: '99999999-9999-4999-8999-999999999999', id: r.id })).rejects.toBeInstanceOf(SinPermisoError);
  });
});

describe('registrar las evaluaciones migradas (actor de sistema)', () => {
  const sembrarMigrada = (estado: EstadoFalso) => {
    const riesgo = Riesgo.crear({ id: 'cccccccc-1111-4111-8111-111111111111', empresaId: A, codigo: 'R-007', titulo: 'Viejo', probabilidad: 2, impacto: 5, decision: 'mitigar' });
    estado.riesgos.set(riesgo.id, riesgo);
    const ev = EvaluacionRiesgo.reconstruir({ id: 'dddddddd-1111-4111-8111-111111111111', empresaId: A, riesgoId: riesgo.id, numero: 1, tipo: 'inicial', probabilidad: 2, impacto: 5, migrada: true, creadoPor: ADMIN, creadoEn: new Date() });
    estado.riesgosEstado.evaluacionesRiesgo.set(ev.id, ev);
  };
  it('deja un hecho por evaluación migrada, con actor «sistema», y repetirlo no duplica', async () => {
    const { migradas, estado } = montar();
    sembrarMigrada(estado);
    expect(await migradas.ejecutar({ empresaId: A })).toEqual({ registradas: 1 });
    expect(estado.eventos).toEqual([expect.objectContaining({ accion: 'evaluacion.migrada', objeto: 'evaluacion_riesgo:R-007.E1', resultado: 'ok', actor: { tipo: 'sistema' } })]);
    expect(await migradas.ejecutar({ empresaId: A })).toEqual({ registradas: 0 });
    expect(estado.eventos).toHaveLength(1);
  });
  it('no mira lo de otra empresa y las evaluaciones que no son migradas no cuentan', async () => {
    const { migradas, crear, estado } = montar();
    await crear.ejecutar({ ...yo, ...nuevo });
    sembrarMigrada(estado);
    expect(await migradas.ejecutar({ empresaId: B })).toEqual({ registradas: 0 });
    estado.eventos.length = 0;
    expect(await migradas.ejecutar({ empresaId: A })).toEqual({ registradas: 1 }); // la inicial de `crear` no es migrada
  });
  it('si falla la bitácora no queda nada a medias y se puede reintentar', async () => {
    const { migradas, estado } = montar();
    sembrarMigrada(estado);
    estado.fallarBitacora = true;
    await expect(migradas.ejecutar({ empresaId: A })).rejects.toThrow('bitácora');
    estado.fallarBitacora = false;
    expect(await migradas.ejecutar({ empresaId: A })).toEqual({ registradas: 1 });
  });
});
