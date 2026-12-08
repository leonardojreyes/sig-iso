import { render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { describe, expect, it } from 'vitest';
import type { Accion } from '../api/tipos';
import { PantallaAcciones, type PropsAcciones } from './acciones';

const empresa = { id: 'empresa-a', nombre: 'Empresa A (prueba)', primario: '#0b5fff' };
const U = '11111111-1111-4111-8111-1111111111a1';
const R1 = 'eeeeeeee-1111-4111-8111-111111111111';
const accion = (o: Partial<Accion> = {}): Accion => ({
  id: 'aaaaaaaa-1111-4111-8111-111111111111', riesgoId: R1, codigo: 'R-001.T1', numero: 1, descripcion: 'Cifrar discos', tipo: 'control_nuevo', responsableId: U, fechaObjetivo: '2026-06-30',
  controlId: null, estado: 'pendiente', fechaReal: null, nota: null, verificacion: null, vencida: false, version: 1, ...o,
});
const base = (o: Partial<PropsAcciones> = {}): PropsAcciones => ({
  empresa, persona: { nombre: 'Laura Mena' }, acciones: [accion()], directorio: [{ id: U, nombre: 'Laura Mena' }], filtros: {}, filtrosInvalidos: false, ...o,
});

describe('PantallaAcciones', () => {
  it('no tiene violaciones de accesibilidad (axe) en sus estados principales', async () => {
    const estados = [
      <PantallaAcciones key="a" {...base()} />,
      <PantallaAcciones key="b" {...base({ acciones: [] })} />,
      <PantallaAcciones key="c" {...base({ filtrosInvalidos: true, filtros: { estado: 'hecha', vencidas: true } })} />,
    ];
    for (const e of estados) {
      const { container, unmount } = render(e);
      expect(await axe(container)).toHaveNoViolations();
      unmount();
    }
  });

  it('marca la vencida con palabras y enlaza el código al plan de su riesgo', () => {
    render(<PantallaAcciones {...base({ acciones: [accion({ vencida: true })] })} />);
    const tabla = screen.getByRole('table');
    expect(within(tabla).getByText('Vencida')).toBeTruthy();
    const enlace = screen.getByRole('link', { name: 'Ver el plan del riesgo de R-001.T1' });
    expect(enlace.getAttribute('href')).toBe(`/e/empresa-a/riesgos/${R1}/plan`);
  });

  it('dice con palabras cuando no hay acciones con esos filtros', () => {
    render(<PantallaAcciones {...base({ acciones: [], filtros: { vencidas: true } })} />);
    expect(screen.getByText('No hay acciones con estos filtros.')).toBeTruthy();
  });
});
