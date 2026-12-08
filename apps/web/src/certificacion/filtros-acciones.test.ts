import { describe, expect, it } from 'vitest';
import { construirConsultaAcciones, leerFiltrosAcciones } from './filtros-acciones';

const U = '11111111-1111-4111-8111-1111111111a1';

describe('leerFiltrosAcciones', () => {
  it('sin parámetros no filtra y no avisa', () => {
    expect(leerFiltrosAcciones({})).toEqual({ filtros: {}, invalidos: false });
  });
  it('acepta un estado de la lista, una persona y vencidas', () => {
    expect(leerFiltrosAcciones({ estado: 'en_curso', responsableId: U.toUpperCase(), vencidas: 'true' })).toEqual({
      filtros: { estado: 'en_curso', responsableId: U, vencidas: true },
      invalidos: false,
    });
  });
  it('descarta lo que no cumple y avisa, sin enviarlo a la API', () => {
    expect(leerFiltrosAcciones({ estado: 'vencida' })).toEqual({ filtros: {}, invalidos: true });
    expect(leerFiltrosAcciones({ responsableId: 'nadie' })).toEqual({ filtros: {}, invalidos: true });
    expect(leerFiltrosAcciones({ vencidas: 'si' })).toEqual({ filtros: {}, invalidos: true });
  });
});

describe('construirConsultaAcciones', () => {
  it('arma la consulta solo con lo que hay', () => {
    expect(construirConsultaAcciones({})).toBe('');
    expect(construirConsultaAcciones({ estado: 'hecha', vencidas: true })).toBe('?estado=hecha&vencidas=true');
    expect(construirConsultaAcciones({ responsableId: U })).toBe(`?responsableId=${U}`);
  });
});
