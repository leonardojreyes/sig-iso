import { Alert, Badge, Button, Card, CardTitle, Campo, Input, Select, Tabla, Td, Textarea, Th } from '@sig/ui';
import type { AprobacionPlan, Accion, Plan } from '../api/tipos';
import type { AvisoEscritura } from '../certificacion/escribir';
import { es } from '../i18n/es-EC';
import type { Empresa } from '../marca/tipos';
import { AvisoDeEscritura } from './aviso-escritura';
import { MarcoApp } from './marco';
import type { OpcionPersona } from './riesgos';
import type { OpcionControl } from './riesgo-detalle';

export interface PropsRiesgoPlan {
  readonly empresa: Empresa;
  readonly persona: { readonly id?: string; readonly nombre: string; readonly roles: readonly string[] };
  readonly riesgo: { readonly id: string; readonly codigo: string; readonly titulo: string; readonly estado: 'vigente' | 'retirado' };
  readonly plan: Plan;
  /** Personas activas que pueden responder por una acción (solo para quien administra). */
  readonly personas: readonly OpcionPersona[];
  /** Nombres de todas las personas, incluidas las dadas de baja, para no mostrar un identificador. */
  readonly directorio: readonly OpcionPersona[];
  /** Controles vigentes de la empresa que una acción puede implantar. */
  readonly controles: readonly OpcionControl[];
  readonly avisoEscritura?: AvisoEscritura | null;
}

const ESTADOS_PERSONA = ['pendiente', 'en_curso', 'hecha'] as const;
const ESTADOS_ADMIN = ['pendiente', 'en_curso', 'hecha', 'cancelada'] as const;
const TIPOS = ['control_nuevo', 'mejora_control', 'transferencia_seguro', 'eliminacion_actividad', 'otra'] as const;
const CONSTANCIAS = ['acta', 'correo', 'reunion', 'otro'] as const;

const etiquetaCausas = (causas: Plan['cambios']): string => causas.map((c) => es.plan.causas[c]).join(', ');

const FilaAccion = ({ accion, nombreResponsable, puedeCambiar, puedeCancelar, riesgoId, empresaId, controlNombre }: { accion: Accion; nombreResponsable: string; puedeCambiar: boolean; puedeCancelar: boolean; riesgoId: string; empresaId: string; controlNombre: string | null }) => {
  const t = es.plan;
  const estados = puedeCancelar ? ESTADOS_ADMIN : ESTADOS_PERSONA;
  return (
    <tr className="align-top">
      <Td className="font-mono text-sm">{accion.codigo}</Td>
      <Td>
        <p className="text-fg">{accion.descripcion}</p>
        <p className="text-sm text-fg-muted">{t.tiposCorto[accion.tipo]}</p>
        <p className="text-sm text-fg-muted">{controlNombre ?? t.sinControl}</p>
        {accion.verificacion && <p className="text-sm text-fg-muted">{es.plan.verificadaEl(accion.verificacion.fecha)}</p>}
      </Td>
      <Td>{nombreResponsable}</Td>
      <Td>
        {accion.fechaObjetivo}
        {accion.vencida && (
          <>
            {' '}
            <Badge tono="danger" title={t.vencidaAyuda}>
              {t.vencida}
            </Badge>
          </>
        )}
      </Td>
      <Td>
        <Badge>{t.estadosAccion[accion.estado]}</Badge>
        {accion.fechaReal && <p className="text-sm text-fg-muted">{es.plan.hechaEl(accion.fechaReal)}</p>}
        {puedeCambiar && accion.estado !== 'cancelada' && (
          <form method="post" action={`/e/${empresaId}/riesgos/cambiar-estado-accion`} className="mt-2 grid gap-2">
            <input type="hidden" name="riesgoId" value={riesgoId} />
            <input type="hidden" name="accionId" value={accion.id} />
            <input type="hidden" name="version" value={accion.version} />
            <input type="hidden" name="nota" value={accion.nota ?? ''} />
            <Campo etiqueta={t.cambiarEstado}>{(p) => <Select {...p} name="estado" defaultValue={accion.estado}>
                {estados.map((e) => (
                  <option key={e} value={e}>
                    {t.estadosAccion[e]}
                  </option>
                ))}
              </Select>}</Campo>
            <Button type="submit" variante="secondary" aria-label={t.guardarEstadoAria(accion.codigo)}>
              {t.guardarEstado}
            </Button>
          </form>
        )}
      </Td>
    </tr>
  );
};

export const PantallaRiesgoPlan = ({ empresa, persona, riesgo, plan, personas, directorio, controles, avisoEscritura = null }: PropsRiesgoPlan) => {
  const t = es.plan;
  const esAdmin = persona.roles.includes('administrador_sig');
  const editable = esAdmin && riesgo.estado === 'vigente';
  const nombres = new Map(directorio.map((p) => [p.id, p.nombre]));
  const nombreDe = (id: string) => nombres.get(id) ?? '—';
  const controlesPorId = new Map(controles.map((c) => [c.id, `${c.codigo} · ${c.nombre}`]));
  const aprobadoHoy = plan.estado === 'aprobado';
  const puedeAprobar = esAdmin && riesgo.estado === 'vigente' && plan.estado === 'borrador' && plan.acciones.length > 0;

  return (
    <MarcoApp empresa={empresa} activo="riesgos" persona={persona.nombre}>
      <p className="mb-2">
        <a className="inline-flex min-h-[var(--sig-density-target-min)] items-center text-sm font-medium text-primary underline" href={`/e/${empresa.id}/riesgos/${riesgo.id}`}>
          {t.volver}
        </a>
      </p>
      <h1 className="mb-2 text-2xl font-semibold text-fg">{t.titulo(riesgo.codigo)} · {riesgo.titulo}</h1>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tono={aprobadoHoy ? 'success' : 'info'}>{t.estados[plan.estado]}</Badge>
      </div>
      <p className="mb-4 max-w-3xl text-fg-muted">{t.ayuda}</p>
      {!esAdmin && <p className="mb-4 max-w-3xl text-sm text-fg-muted">{t.soloLectura}</p>}
      <AvisoDeEscritura aviso={avisoEscritura} />

      {plan.cambios.length > 0 && <Alert tono="warning" titulo={t.devuelto(etiquetaCausas(plan.cambios))} />}
      {plan.avisos.map((a) => (
        <div key={a} className="mb-3">
          <Alert tono="warning" titulo={t.avisos[a]} />
        </div>
      ))}

      <div className="flex flex-col gap-6">
        <Card aria-labelledby="acciones-plan">
          <CardTitle id="acciones-plan">{t.acciones}</CardTitle>
          {plan.acciones.length === 0 ? (
            <p className="text-fg-muted">{t.sinAcciones}</p>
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
                {plan.acciones.map((a) => {
                  const propia = a.responsableId === persona.id;
                  return (
                    <FilaAccion
                      key={a.id}
                      accion={a}
                      nombreResponsable={nombreDe(a.responsableId)}
                      puedeCambiar={riesgo.estado === 'vigente' && (esAdmin || propia)}
                      puedeCancelar={esAdmin}
                      riesgoId={riesgo.id}
                      empresaId={empresa.id}
                      controlNombre={a.controlId ? (controlesPorId.get(a.controlId) ?? null) : null}
                    />
                  );
                })}
              </tbody>
            </Tabla>
          )}
        </Card>

        {editable && (
          <Card aria-labelledby="nueva-accion">
            <CardTitle id="nueva-accion">{t.nueva}</CardTitle>
            <form method="post" action={`/e/${empresa.id}/riesgos/crear-accion`} className="grid max-w-3xl gap-3 md:grid-cols-2">
              <input type="hidden" name="riesgoId" value={riesgo.id} />
              <div className="md:col-span-2">
                <Campo etiqueta={t.campoDescripcion} requerido>{(p) => <Textarea {...p} name="descripcion" required maxLength={500} rows={2} />}</Campo>
              </div>
              <Campo etiqueta={t.campoTipo} requerido>{(p) => <Select {...p} name="tipo" required defaultValue="control_nuevo">
                  {TIPOS.map((x) => (
                    <option key={x} value={x}>
                      {t.tipos[x]}
                    </option>
                  ))}
                </Select>}</Campo>
              <Campo etiqueta={t.campoResponsable} requerido>{(p) => <Select {...p} name="responsableId" required defaultValue="">
                  <option value="" disabled>
                    {t.elegirPersona}
                  </option>
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </Select>}</Campo>
              <Campo etiqueta={t.campoFecha} requerido>{(p) => <Input {...p} type="date" name="fechaObjetivo" required />}</Campo>
              <Campo etiqueta={t.campoControl}>{(p) => <Select {...p} name="controlId" defaultValue="">
                  <option value="">{t.sinControlOpcion}</option>
                  {controles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo} · {c.nombre}
                    </option>
                  ))}
                </Select>}</Campo>
              <div className="md:col-span-2">
                <Button type="submit">{t.crear}</Button>
              </div>
            </form>
          </Card>
        )}

        {puedeAprobar && (
          <Card aria-labelledby="aprobar-plan">
            <CardTitle id="aprobar-plan">{t.aprobacion}</CardTitle>
            <p className="mb-3 max-w-3xl text-sm text-fg-muted">{t.aprobacionAyuda}</p>
            <form method="post" action={`/e/${empresa.id}/riesgos/aprobar-plan`} className="grid max-w-3xl gap-3 md:grid-cols-3">
              <input type="hidden" name="riesgoId" value={riesgo.id} />
              <input type="hidden" name="huella" value={plan.huella} />
              <Campo etiqueta={t.constanciaTipo} requerido>{(p) => <Select {...p} name="constanciaTipo" required defaultValue="acta">
                  {CONSTANCIAS.map((x) => (
                    <option key={x} value={x}>
                      {t.constanciaTipos[x]}
                    </option>
                  ))}
                </Select>}</Campo>
              <Campo etiqueta={t.constanciaRef} ayuda={t.constanciaRefAyuda} requerido>{(p) => <Input {...p} name="constanciaReferencia" required maxLength={200} />}</Campo>
              <Campo etiqueta={t.constanciaFecha} requerido>{(p) => <Input {...p} type="date" name="constanciaFecha" required />}</Campo>
              <div className="md:col-span-3">
                <Button type="submit">{t.registrar}</Button>
              </div>
            </form>
          </Card>
        )}

        <Card aria-labelledby="historial-aprobaciones">
          <CardTitle id="historial-aprobaciones">{t.historial}</CardTitle>
          {plan.aprobaciones.length === 0 ? (
            <p className="text-fg-muted">{t.sinHistorial}</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {plan.aprobaciones.map((a: AprobacionPlan) => (
                <li key={a.id} className="text-sm text-fg">
                  <strong>{t.numeroAprobacion(a.numero)}</strong> · {nombreDe(a.responsableId)} · {t.registradaPor}: {nombreDe(a.registradaPor)}
                  {a.mismaPersona && ` (${t.mismaPersona})`} · {a.constancia.fecha} · {t.constanciaTipos[a.constancia.tipo]}: {a.constancia.referencia}
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </MarcoApp>
  );
};
