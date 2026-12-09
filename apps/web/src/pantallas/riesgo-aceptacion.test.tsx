import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { describe, expect, it } from 'vitest';
import { PantallaRiesgoAceptacion, type PropsRiesgoAceptacion } from './riesgo-aceptacion';

const empresa = { id: 'empresa-a', nombre: 'Empresa A (prueba)', primario: '#0b5fff' };
const U = '11111111-1111-4111-8111-1111111111a1';
const OTRA = '22222222-2222-4222-8222-222222222222';
const R1 = 'eeeeeeee-1111-4111-8111-111111111111';
const admin = { id: U, nombre: 'Laura Mena', roles: ['administrador_sig'] };
const colaborador = { id: OTRA, nombre: 'Pedro Soto', roles: ['colaborador'] };
const base = (o: Partial<PropsRiesgoAceptacion> = {}): PropsRiesgoAceptacion => ({
  empresa,
  persona: admin,
  riesgo: { id: R1, codigo: 'R-001', titulo: 'Pérdida de portátiles', estado: 'vigente', decision: 'mitigar' },
  estado: { estado: 'sin_aceptar' },
  niveles: { inicial: { nivel: 'alto', probabilidad: 3, impacto: 4, puntaje: 12 }, residual: { nivel: 'bajo', probabilidad: 1, impacto: 2, puntaje: 2 } },
  personas: [{ id: U, nombre: 'Laura Mena' }],
  ...o,
});

describe('PantallaRiesgoAceptacion', () => {
  it('muestra el nivel inicial y el residual, o dice que todavía no hay residual', () => {
    const c = render(<PantallaRiesgoAceptacion {...base()} />);
    expect(c.container.textContent).toContain('Nivel inicial');
    expect(c.container.textContent).toContain('Alto');
    expect(c.container.textContent).toContain('Bajo');
    c.unmount();
    const sin = render(<PantallaRiesgoAceptacion {...base({ niveles: { inicial: null, residual: null } })} />);
    expect(sin.container.textContent).toContain('Sin residual escrito todavía');
    sin.unmount();
  });
  it('no tiene violaciones de accesibilidad (axe) en sus estados principales', async () => {
    const estados = [
      <PantallaRiesgoAceptacion key="a" {...base()} />,
      <PantallaRiesgoAceptacion key="b" {...base({ persona: colaborador })} />,
      <PantallaRiesgoAceptacion key="c" {...base({ estado: { estado: 'excepcional' } })} />,
      <PantallaRiesgoAceptacion key="d" {...base({ estado: { estado: 'vigente' }, avisoEscritura: 'riesgo_aceptado' })} />,
      <PantallaRiesgoAceptacion key="e" {...base({ riesgo: { id: R1, codigo: 'R-001', titulo: 'x', estado: 'retirado', decision: 'mitigar' } })} />,
    ];
    for (const estado of estados) {
      const { container, unmount } = render(estado);
      expect(await axe(container)).toHaveNoViolations();
      unmount();
    }
  });

  it('el administrador ve los dos formularios; el colaborador solo ve el estado', () => {
    const admin1 = render(<PantallaRiesgoAceptacion {...base()} />);
    expect(admin1.container.querySelector('form[action$="/riesgos/registrar-residual"]')).toBeTruthy();
    expect(admin1.container.querySelector('form[action$="/riesgos/registrar-aceptacion"]')).toBeTruthy();
    admin1.unmount();
    const col = render(<PantallaRiesgoAceptacion {...base({ persona: colaborador })} />);
    expect(col.container.querySelector('form[action*="/riesgos/registrar-"]')).toBeNull(); // el marco puede tener otros formularios (p. ej. cerrar sesión)
    expect(screen.getByText('Solo quien administra riesgos registra el residual y la aceptación. Usted puede consultar el estado.')).toBeTruthy();
    col.unmount();
  });

  it('la aceptación vigente no pide otra, y «excepcional» se ve en palabras', () => {
    const vigente = render(<PantallaRiesgoAceptacion {...base({ estado: { estado: 'vigente' } })} />);
    expect(vigente.container.querySelector('form[action$="/riesgos/registrar-aceptacion"]')).toBeNull();
    vigente.unmount();
    const excepcional = render(<PantallaRiesgoAceptacion {...base({ estado: { estado: 'excepcional' } })} />);
    expect(screen.getByText('Excepcional')).toBeTruthy();
    excepcional.unmount();
  });

  it('un riesgo retenido no ofrece residual y lo dice', () => {
    const { container, unmount } = render(<PantallaRiesgoAceptacion {...base({ riesgo: { id: R1, codigo: 'R-001', titulo: 'x', estado: 'vigente', decision: 'retener' } })} />);
    expect(container.querySelector('form[action$="/riesgos/registrar-residual"]')).toBeNull();
    expect(screen.getByText('Un riesgo retenido no tiene residual propio: no hay nada que aceptar.')).toBeTruthy();
    unmount();
  });
});
