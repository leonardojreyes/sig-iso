import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { describe, expect, it } from 'vitest';
import type { ResumenRiesgos } from '../api/tipos';
import { PantallaResumenRiesgos } from './riesgos-resumen';

const empresa = { id: 'empresa-a', nombre: 'Empresa A (prueba)', primario: '#0b5fff' };
const admin = { nombre: 'Laura Mena', roles: ['administrador_sig'] as const };
const nivel = { bajo: 0, medio: 0, alto: 0, critico: 0 };
const resumen = (o: Partial<ResumenRiesgos> = {}): ResumenRiesgos => ({
  corte: null,
  vigentes: 3,
  nivelInicial: { ...nivel, alto: 2, critico: 1 },
  nivelResidual: { ...nivel, bajo: 2, medio: 1 },
  sobreNivelAceptacion: 0,
  sinAceptacionVigente: 1,
  aceptacionesExcepcionales: 0,
  planesSinAprobar: 1,
  sinTratamiento: 0,
  acciones: { pendientes: 2, enCurso: 1, hechas: 3, canceladas: 0, vencidas: 1, sinVerificacion: 1 },
  revisionesVencidas: 0,
  desdeCorte: null,
  ...o,
});
const base = { empresa, persona: admin, resumen: resumen() };

describe('PantallaResumenRiesgos', () => {
  it('no tiene violaciones de accesibilidad (axe) en ninguno de sus estados', async () => {
    const estados = [
      <PantallaResumenRiesgos key="a" {...base} />,
      <PantallaResumenRiesgos key="b" {...base} resumen={resumen({ corte: '2026-12-01', desdeCorte: { evaluacionesNuevas: 2, accionesCerradas: 1 } })} />,
      <PantallaResumenRiesgos key="c" {...base} resumen={resumen({ vigentes: 0, sinAceptacionVigente: 0, planesSinAprobar: 0, acciones: { pendientes: 0, enCurso: 0, hechas: 0, canceladas: 0, vencidas: 0, sinVerificacion: 0 } })} />,
    ];
    for (const e of estados) {
      const { container, unmount } = render(e);
      expect(await axe(container)).toHaveNoViolations();
      unmount();
    }
  });

  it('dice los puntos de atención y solo muestra conteos', () => {
    render(<PantallaResumenRiesgos {...base} />);
    expect(screen.getByText('1 riesgo(s) sin aceptación vigente')).toBeTruthy();
    expect(screen.getByText('1 plan(es) de tratamiento sin aprobar')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Volver a riesgos' }).getAttribute('href')).toBe('/e/empresa-a/riesgos');
  });
});
