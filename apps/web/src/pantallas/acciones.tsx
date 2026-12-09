import { Alert, Badge, Button, Campo, Card, CardTitle, Checkbox, Select, Tabla, Td, Th } from '@sig/ui';
import type { Accion } from '../api/tipos';
import type { FiltrosAcciones } from '../certificacion/filtros-acciones';
import { ESTADOS_ACCION_FILTRO } from '../certificacion/filtros-acciones';
import { es } from '../i18n/es-EC';
import type { Empresa } from '../marca/tipos';
import { MarcoApp } from './marco';
import type { OpcionPersona } from './riesgos';

export interface PropsAcciones {
  readonly empresa: Empresa;
  readonly persona: { readonly nombre: string };
  readonly acciones: readonly Accion[];
  /** Nombres de todas las personas, para el filtro y para mostrar a quién corresponde cada acción. */
  readonly directorio: readonly OpcionPersona[];
  readonly filtros: FiltrosAcciones;
  readonly filtrosInvalidos: boolean;
}

/** Lista de acciones con filtros por GET: no escribe nada. Cada código lleva al plan de su riesgo (el código `R-001.T1` empieza por el riesgo). */
export const PantallaAcciones = ({ empresa, persona, acciones, directorio, filtros, filtrosInvalidos }: PropsAcciones) => {
  const t = es.accionesLista;
  const nombres = new Map(directorio.map((p) => [p.id, p.nombre]));
  const nombreDe = (id: string) => nombres.get(id) ?? '—';
  return (
    <MarcoApp empresa={empresa} activo="riesgos" persona={persona.nombre}>
      <p className="mb-2">
        <a className="inline-flex min-h-[var(--sig-density-target-min)] items-center text-sm font-medium text-primary underline" href={`/e/${empresa.id}/riesgos`}>
          {t.volverRiesgos}
        </a>
      </p>
      <h1 className="mb-2 text-2xl font-semibold text-fg">{t.titulo}</h1>
      <p className="mb-4 max-w-3xl text-fg-muted">{t.ayuda}</p>
      {filtrosInvalidos && (
        <div className="mb-4">
          <Alert tono="warning" titulo={t.filtrosInvalidos} />
        </div>
      )}

      <Card aria-labelledby="filtros-acciones">
        <CardTitle id="filtros-acciones">{t.aplicar}</CardTitle>
        <form method="get" action={`/e/${empresa.id}/acciones`} className="grid max-w-3xl gap-3 md:grid-cols-3">
          <Campo etiqueta={t.filtroEstado}>
            {(p) => (
              <Select {...p} name="estado" defaultValue={filtros.estado ?? ''}>
                <option value="">{t.todos}</option>
                {ESTADOS_ACCION_FILTRO.map((e) => (
                  <option key={e} value={e}>
                    {t.estados[e]}
                  </option>
                ))}
              </Select>
            )}
          </Campo>
          <Campo etiqueta={t.filtroResponsable}>
            {(p) => (
              <Select {...p} name="responsableId" defaultValue={filtros.responsableId ?? ''}>
                <option value="">{t.todas}</option>
                {directorio.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nombre}
                  </option>
                ))}
              </Select>
            )}
          </Campo>
          <Campo etiqueta={t.filtroVencidas}>
            {(p) => <Checkbox {...p} name="vencidas" value="true" defaultChecked={filtros.vencidas === true} />}
          </Campo>
          <div className="md:col-span-3">
            <Button type="submit">{t.aplicar}</Button>
          </div>
        </form>
      </Card>

      <div className="mt-6">
        {acciones.length === 0 ? (
          <p className="text-fg-muted">{t.vacia}</p>
        ) : (
          <Tabla>
            <thead>
              <tr>
                <Th scope="col">{t.colCodigo}</Th>
                <Th scope="col">{t.colAccion}</Th>
                <Th scope="col">{t.colResponsable}</Th>
                <Th scope="col">{t.colFecha}</Th>
                <Th scope="col">{t.colEstado}</Th>
              </tr>
            </thead>
            <tbody>
              {acciones.map((a) => (
                <tr key={a.id} className="align-top">
                  <Td className="font-mono text-sm">
                    <a className="inline-flex min-h-[var(--sig-density-target-min)] items-center text-primary underline" href={`/e/${empresa.id}/riesgos/${a.riesgoId}/plan`} aria-label={t.verPlan(a.codigo)}>
                      {a.codigo}
                    </a>
                  </Td>
                  <Td>{a.descripcion}</Td>
                  <Td>{nombreDe(a.responsableId)}</Td>
                  <Td>
                    {a.fechaObjetivo}
                    {a.vencida && (
                      <>
                        {' '}
                        <Badge tono="danger" title={t.vencidaAyuda}>
                          {t.vencida}
                        </Badge>
                      </>
                    )}
                  </Td>
                  <Td>
                    <Badge>{t.estados[a.estado]}</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Tabla>
        )}
      </div>
    </MarcoApp>
  );
};
