import { render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { describe, expect, it } from 'vitest';
import type { Accion, Plan } from '../api/tipos';
import { PantallaRiesgoPlan, type PropsRiesgoPlan } from './riesgo-plan';

const empresa = { id: 'empresa-a', nombre: 'Empresa A (prueba)', primario: '#0b5fff' };
const U = '11111111-1111-4111-8111-1111111111a1';
const OTRA = '22222222-2222-4222-8222-222222222222';
const R1 = 'eeeeeeee-1111-4111-8111-111111111111';
const admin = { id: U, nombre: 'Laura Mena', roles: ['administrador_sig'] };
const colaborador = { id: OTRA, nombre: 'Pedro Soto', roles: ['colaborador'] };
const accion = (o: Partial<Accion> = {}): Accion => ({
  id: 'aaaaaaaa-1111-4111-8111-111111111111', riesgoId: R1, codigo: 'R-001.T1', numero: 1, descripcion: 'Cifrar discos', tipo: 'control_nuevo', responsableId: U, fechaObjetivo: '2026-06-30',
  controlId: null, estado: 'pendiente', fechaReal: null, nota: null, verificacion: null, vencida: false, version: 1, ...o,
});
const plan = (o: Partial<Plan> = {}): Plan => ({ riesgoId: R1, riesgoCodigo: 'R-001', estado: 'borrador', cambios: [], huella: 'a'.repeat(64), avisos: [], acciones: [accion()], aprobacion: null, aprobaciones: [], ...o });
const base = (o: Partial<PropsRiesgoPlan> = {}): PropsRiesgoPlan => ({
  empresa, persona: admin, riesgo: { id: R1, codigo: 'R-001', titulo: 'Pérdida de portátiles', estado: 'vigente' }, plan: plan(),
  personas: [{ id: U, nombre: 'Laura Mena' }], directorio: [{ id: U, nombre: 'Laura Mena' }], controles: [], ...o,
});

describe('PantallaRiesgoPlan', () => {
  it('no tiene violaciones de accesibilidad (axe) en sus estados principales', async () => {
    const estados = [
      <PantallaRiesgoPlan key="a" {...base()} />,
      <PantallaRiesgoPlan key="b" {...base({ persona: colaborador })} />,
      <PantallaRiesgoPlan key="c" {...base({ plan: plan({ acciones: [], avisos: ['sin_acciones'] }) })} />,
      <PantallaRiesgoPlan key="d" {...base({ plan: plan({ estado: 'aprobado', cambios: ['acciones'] }), avisoEscritura: 'plan_aprobado' })} />,
    ];
    for (const e of estados) {
      const { container, unmount } = render(e);
      expect(await axe(container)).toHaveNoViolations();
      unmount();
    }
  });

  it('solo el administrador ve el formulario de nueva acción y el de aprobación', () => {
    const { unmount } = render(<PantallaRiesgoPlan {...base()} />);
    expect(screen.getByRole('button', { name: 'Registrar acción' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registrar aprobación' })).toBeTruthy();
    unmount();
  });

  it('el colaborador solo cambia el estado de sus acciones y no ve formularios de administración', () => {
    const propia = accion({ responsableId: OTRA });
    const ajena = accion({ id: 'aaaaaaaa-2222-4222-8222-222222222222', codigo: 'R-001.T2', responsableId: U });
    render(<PantallaRiesgoPlan {...base({ persona: colaborador, plan: plan({ acciones: [propia, ajena] }) })} />);
    expect(screen.queryByRole('button', { name: 'Registrar acción' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registrar aprobación' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Guardar estado de la acción R-001.T1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Guardar estado de la acción R-001.T2' })).toBeNull();
  });

  it('marca una acción vencida con palabras y no solo con color', () => {
    render(<PantallaRiesgoPlan {...base({ plan: plan({ acciones: [accion({ vencida: true })] }) })} />);
    const tabla = screen.getByRole('table');
    expect(within(tabla).getByText('Vencida')).toBeTruthy();
  });
});
