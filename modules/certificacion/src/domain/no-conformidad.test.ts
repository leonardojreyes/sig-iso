import { describe, expect, it } from 'vitest';
import { ErrorCertificacion } from './errores.js';
import { avanzarNc, puedeVerificar, validarAccion, validarCausa, type EstadoNc } from './no-conformidad.js';

const causa = { metodo: '5_porques' as const, texto: 'Falta de control de cambios en el alta de usuarios' };
const acciones = [{ estado: 'hecha' as const }, { estado: 'cancelada' as const }];

describe('no conformidad: transiciones', () => {
  it('avanza de abierta a en tratamiento solo con causa raíz', () => {
    expect(avanzarNc('abierta', 'tratar', { causa })).toBe('en_tratamiento');
    expect(() => avanzarNc('abierta', 'tratar', { causa: null })).toThrow(ErrorCertificacion);
  });

  it('pasa a verificación solo con acciones y todas terminadas', () => {
    expect(avanzarNc('en_tratamiento', 'verificar', { acciones })).toBe('en_verificacion');
    expect(() => avanzarNc('en_tratamiento', 'verificar', { acciones: [] })).toThrow(ErrorCertificacion);
    expect(() => avanzarNc('en_tratamiento', 'verificar', { acciones: [{ estado: 'en_curso' }] })).toThrow(ErrorCertificacion);
  });

  it('cierra solo con verificación eficaz; una ineficaz devuelve a tratamiento', () => {
    expect(avanzarNc('en_verificacion', 'cerrar', { resultado: 'eficaz' })).toBe('cerrada');
    expect(avanzarNc('en_verificacion', 'cerrar', { resultado: 'ineficaz' })).toBe('en_tratamiento');
    expect(() => avanzarNc('en_verificacion', 'cerrar', { resultado: null })).toThrow(ErrorCertificacion);
  });

  it('no permite saltarse pasos ni tocar una NC cerrada o anulada', () => {
    const estados: EstadoNc[] = ['abierta', 'en_tratamiento', 'cerrada', 'anulada'];
    for (const e of estados) expect(() => avanzarNc(e, 'cerrar', { resultado: 'eficaz' })).toThrow(ErrorCertificacion);
    expect(() => avanzarNc('cerrada', 'tratar', { causa })).toThrow(ErrorCertificacion);
  });
});

describe('no conformidad: verificador', () => {
  it('no puede verificar la persona que registró la NC ni su responsable', () => {
    expect(puedeVerificar({ verificadorId: 'a', responsableId: 'b', registradorId: 'c' })).toBe(true);
    expect(puedeVerificar({ verificadorId: 'b', responsableId: 'b', registradorId: 'c' })).toBe(false);
    expect(puedeVerificar({ verificadorId: 'c', responsableId: 'b', registradorId: 'c' })).toBe(false);
  });
});

describe('no conformidad: validación de datos', () => {
  it('la causa raíz exige método conocido y texto de hasta 1000 caracteres', () => {
    expect(validarCausa(causa).texto).toBe(causa.texto);
    expect(() => validarCausa({ metodo: 'otro_metodo' as never, texto: 'x' })).toThrow(ErrorCertificacion);
    expect(() => validarCausa({ metodo: 'ishikawa', texto: 'x'.repeat(1001) })).toThrow(ErrorCertificacion);
  });

  it('una acción vence hoy o después y su texto no supera 500 caracteres', () => {
    const hoy = '2026-12-12';
    expect(validarAccion({ descripcion: 'Revisar el alta', vencimiento: '2026-12-31' }, hoy).vencimiento).toBe('2026-12-31');
    expect(() => validarAccion({ descripcion: 'Revisar', vencimiento: '2026-12-01' }, hoy)).toThrow(ErrorCertificacion);
    expect(() => validarAccion({ descripcion: 'x'.repeat(501), vencimiento: '2026-12-31' }, hoy)).toThrow(ErrorCertificacion);
  });
});
