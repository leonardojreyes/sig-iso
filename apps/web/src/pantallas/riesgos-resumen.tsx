import { Button, Card, CardTitle, Input, Label } from '@sig/ui';
import type { ResumenRiesgos, Rol } from '../api/tipos';
import { es } from '../i18n/es-EC';
import type { Empresa } from '../marca/tipos';
import { MarcoApp } from './marco';

const t = es.resumenRiesgos;
const NIVELES = ['bajo', 'medio', 'alto', 'critico'] as const;
const ACCIONES = ['pendientes', 'enCurso', 'hechas', 'canceladas', 'vencidas', 'sinVerificacion'] as const;
const enlace = 'inline-flex min-h-[var(--sig-density-target-min)] items-center px-3 text-sm font-medium text-primary underline';

const Cifra = ({ etiqueta, valor }: { etiqueta: string; valor: number }) => (
  <div>
    <dt className="text-fg-muted">{etiqueta}</dt>
    <dd className="text-2xl font-semibold tabular-nums text-fg">{valor}</dd>
  </div>
);

export interface PropsResumenRiesgos {
  readonly empresa: Empresa;
  readonly persona: { readonly nombre: string; readonly roles: readonly Rol[] };
  readonly resumen: ResumenRiesgos;
}

/** Cifras de la gestión de riesgos para la revisión por la dirección. Solo lectura; el filtro «desde» es un formulario GET. */
export const PantallaResumenRiesgos = ({ empresa, persona, resumen }: PropsResumenRiesgos) => {
  const base = `/e/${empresa.id}`;
  const atencion = [
    resumen.sobreNivelAceptacion > 0 ? t.sobreNivelAceptacion(resumen.sobreNivelAceptacion) : null,
    resumen.sinAceptacionVigente > 0 ? t.sinAceptacionVigente(resumen.sinAceptacionVigente) : null,
    resumen.aceptacionesExcepcionales > 0 ? t.aceptacionesExcepcionales(resumen.aceptacionesExcepcionales) : null,
    resumen.planesSinAprobar > 0 ? t.planesSinAprobar(resumen.planesSinAprobar) : null,
    resumen.sinTratamiento > 0 ? t.sinTratamiento(resumen.sinTratamiento) : null,
    resumen.revisionesVencidas > 0 ? t.revisionesVencidas(resumen.revisionesVencidas) : null,
  ].filter((x): x is string => x !== null);

  return (
    <MarcoApp empresa={empresa} activo="riesgos" persona={persona.nombre}>
      <p className="mb-2">
        <a className={enlace} href={`${base}/riesgos`}>
          {t.volver}
        </a>
      </p>
      <h1 className="mb-2 text-2xl font-semibold text-fg">{t.titulo}</h1>
      <p className="mb-4 max-w-3xl text-sm text-fg-muted">{t.ayuda}</p>
      <p className="mb-6 text-sm text-fg">{t.vigentes(resumen.vigentes)}</p>

      <form method="get" action={`${base}/riesgos/resumen`} className="mb-6 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="resumen-desde">{t.filtroDesde}</Label>
          <Input id="resumen-desde" name="desde" type="date" defaultValue={resumen.corte ?? ''} />
        </div>
        <Button type="submit">{t.filtroAplicar}</Button>
      </form>

      <Card className="mb-6" aria-labelledby="resumen-distribucion">
        <CardTitle id="resumen-distribucion">{t.distribucionTitulo}</CardTitle>
        {([
          ['nivelInicial', t.nivelInicial],
          ['nivelResidual', t.nivelResidual],
        ] as const).map(([clave, titulo]) => (
          <div key={clave} className="mt-4">
            <h3 className="mb-2 text-sm font-semibold text-fg">{titulo}</h3>
            <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
              {NIVELES.map((n) => (
                <Cifra key={n} etiqueta={t.niveles[n]} valor={resumen[clave][n]} />
              ))}
            </dl>
          </div>
        ))}
      </Card>

      <Card className="mb-6" aria-labelledby="resumen-atencion">
        <CardTitle id="resumen-atencion">{t.atencionTitulo}</CardTitle>
        {atencion.length === 0 ? (
          <p className="mt-4 text-sm text-fg">{t.ninguno}</p>
        ) : (
          <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-fg">
            {atencion.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mb-6" aria-labelledby="resumen-acciones">
        <CardTitle id="resumen-acciones">{t.accionesTitulo}</CardTitle>
        <dl className="mt-4 grid grid-cols-2 gap-4 text-sm md:grid-cols-6">
          {ACCIONES.map((k) => (
            <Cifra key={k} etiqueta={t.acciones[k]} valor={resumen.acciones[k]} />
          ))}
        </dl>
      </Card>

      {resumen.desdeCorte && (
        <Card className="mb-6" aria-labelledby="resumen-desde-corte">
          <CardTitle id="resumen-desde-corte">{t.desdeTitulo}</CardTitle>
          <p className="mt-2 text-sm text-fg-muted">{t.desdeAyuda}</p>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <Cifra etiqueta={t.desde.evaluacionesNuevas} valor={resumen.desdeCorte.evaluacionesNuevas} />
            <Cifra etiqueta={t.desde.accionesCerradas} valor={resumen.desdeCorte.accionesCerradas} />
          </dl>
        </Card>
      )}
    </MarcoApp>
  );
};

