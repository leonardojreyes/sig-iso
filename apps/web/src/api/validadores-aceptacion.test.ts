import { describe, expect, it } from 'vitest';
import { validarAceptacionEstado } from './validadores';

describe('validarAceptacionEstado: la respuesta de la API, con su forma exacta', () => {
  it('acepta cada uno de los seis estados del contrato', () => {
    for (const estado of ['sin_evaluar', 'sin_aceptar', 'vigente', 'vencida_por_cambios', 'excepcional', 'no_requiere']) {
      expect(validarAceptacionEstado({ estado })).toEqual({ estado });
    }
  });
  it('rechaza un estado que no es del contrato, campos de más y una respuesta que no es un objeto', () => {
    expect(validarAceptacionEstado({ estado: 'aprobado' })).toBeNull();
    expect(validarAceptacionEstado({ estado: 'vigente', extra: 1 })).toBeNull();
    expect(validarAceptacionEstado({})).toBeNull();
    expect(validarAceptacionEstado(null)).toBeNull();
    expect(validarAceptacionEstado('vigente')).toBeNull();
  });
});
