import { Alert, Badge, Button, Card, CardTitle, Campo, Checkbox, Input, Select, Textarea } from '@sig/ui';
import type { AceptacionEstado, EstadoAceptacion } from '../api/tipos';
import type { AvisoEscritura } from '../certificacion/escribir';
import { es } from '../i18n/es-EC';
import type { Empresa } from '../marca/tipos';
import { AvisoDeEscritura } from './aviso-escritura';
import { InsigniaNivel } from './riesgos';
import { MarcoApp } from './marco';
import type { OpcionPersona } from './riesgos';

/** Un nivel ya calculado por la API: el del análisis vigente o el del último residual escrito. */
export interface NivelMostrado {
  readonly nivel: 'bajo' | 'medio' | 'alto' | 'critico';
  readonly probabilidad: number;
  readonly impacto: number;
  readonly puntaje: number;
}

export interface PropsRiesgoAceptacion {
  readonly empresa: Empresa;
  readonly persona: { readonly id?: string; readonly nombre: string; readonly roles: readonly string[] };
  readonly riesgo: {
    readonly id: string;
    readonly codigo: string;
    readonly titulo: string;
    readonly estado: 'vigente' | 'retirado';
    readonly decision: 'mitigar' | 'retener' | 'transferir' | 'evitar';
  };
  readonly estado: AceptacionEstado;
  /** Nivel inicial (análisis vigente) y residual (último escrito); nulos si no existen todavía. */
  readonly niveles: { readonly inicial: NivelMostrado | null; readonly residual: NivelMostrado | null };
  /** Personas activas que pueden autorizar una aceptación excepcional (solo para quien administra). */
  readonly personas: readonly OpcionPersona[];
  readonly avisoEscritura?: AvisoEscritura | null;
}

const CONSTANCIAS = ['acta', 'correo', 'reunion', 'otro'] as const;
const ESCALA = [1, 2, 3, 4, 5] as const;
const TONO: Record<EstadoAceptacion, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  sin_evaluar: 'neutral',
  sin_aceptar: 'info',
  vigente: 'success',
  vencida_por_cambios: 'warning',
  excepcional: 'danger',
  no_requiere: 'neutral',
};

/**
 * Residual y aceptación de un riesgo (ADR 038, tareas 26 a 29). El estado lo calcula la API; aquí solo se muestra y se piden los datos.
 * Quien no administra riesgos ve el estado y no ve formularios de escritura (la API también lo rechazaría con 403).
 */
export const PantallaRiesgoAceptacion = ({ empresa, persona, riesgo, estado, niveles, personas, avisoEscritura }: PropsRiesgoAceptacion) => {
  const t = es.aceptacion;
  const administra = persona.roles.includes('administrador_sig');
  const vigente = riesgo.estado === 'vigente';
  const puedeResidual = administra && vigente && riesgo.decision !== 'retener';
  const puedeAceptar = administra && vigente && estado.estado !== 'vigente' && estado.estado !== 'no_requiere';

  return (
    <MarcoApp empresa={empresa} activo="riesgos" persona={persona.nombre}>
      <p className="mb-2">
        <a className="inline-flex min-h-[var(--sig-density-target-min)] items-center text-sm font-medium text-primary underline" href={`/e/${empresa.id}/riesgos/${riesgo.id}`}>
          {t.volver}
        </a>
      </p>
      <h1 className="mb-2 text-2xl font-semibold text-fg">
        {t.titulo(riesgo.codigo)} · {riesgo.titulo}
      </h1>
      <p className="mb-4 max-w-3xl text-sm text-fg-muted">{t.ayuda}</p>
      <AvisoDeEscritura aviso={avisoEscritura ?? null} />

      <Card aria-labelledby="estado-aceptacion" className="mb-4">
        <CardTitle id="estado-aceptacion">{t.estadoTitulo}</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tono={TONO[estado.estado]}>{t.estados[estado.estado]}</Badge>
          <span className="text-sm text-fg-muted">{t.estadoAyuda[estado.estado]}</span>
        </div>
        <dl className="mt-3 grid max-w-3xl gap-2 text-sm md:grid-cols-2">
          <div>
            <dt className="text-fg-muted">{t.nivelInicial}</dt>
            <dd>{niveles.inicial ? <InsigniaNivel {...niveles.inicial} /> : t.sinNivel}</dd>
          </div>
          <div>
            <dt className="text-fg-muted">{t.nivelResidual}</dt>
            <dd>{niveles.residual ? <InsigniaNivel {...niveles.residual} /> : t.sinResidual}</dd>
          </div>
        </dl>
      </Card>

      {!administra && <Alert tono="info" titulo={t.soloVer} />}
      {vigente && riesgo.decision === 'retener' && <p className="mb-4 text-sm text-fg-muted">{t.retenido}</p>}
      {!vigente && <p className="mb-4 text-sm text-fg-muted">{t.retirado}</p>}

      {puedeResidual && (
        <Card aria-labelledby="residual" className="mb-4">
          <CardTitle id="residual">{t.residualTitulo}</CardTitle>
          <p className="mb-3 max-w-3xl text-sm text-fg-muted">{t.residualAyuda}</p>
          <form method="post" action={`/e/${empresa.id}/riesgos/registrar-residual`} className="grid max-w-3xl gap-3 md:grid-cols-3">
            <input type="hidden" name="riesgoId" value={riesgo.id} />
            <Campo etiqueta={t.probabilidad} requerido>{(p) => <Select {...p} name="probabilidad" required defaultValue="3">
                {ESCALA.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </Select>}</Campo>
            <Campo etiqueta={t.impacto} requerido>{(p) => <Select {...p} name="impacto" required defaultValue="3">
                {ESCALA.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </Select>}</Campo>
            <Campo etiqueta={t.nota} ayuda={t.notaAyuda}>{(p) => <Textarea {...p} name="nota" maxLength={1000} />}</Campo>
            <div className="md:col-span-3">
              <Button type="submit">{t.registrarResidual}</Button>
            </div>
          </form>
        </Card>
      )}

      {puedeAceptar && (
        <Card aria-labelledby="aceptar">
          <CardTitle id="aceptar">{t.aceptarTitulo}</CardTitle>
          <p className="mb-3 max-w-3xl text-sm text-fg-muted">{t.aceptarAyuda}</p>
          <form method="post" action={`/e/${empresa.id}/riesgos/registrar-aceptacion`} className="grid max-w-3xl gap-3 md:grid-cols-3">
            <input type="hidden" name="riesgoId" value={riesgo.id} />
            <Campo etiqueta={t.constanciaTipo} requerido>{(p) => <Select {...p} name="constanciaTipo" required defaultValue="acta">
                {CONSTANCIAS.map((x) => (
                  <option key={x} value={x}>{t.constanciaTipos[x]}</option>
                ))}
              </Select>}</Campo>
            <Campo etiqueta={t.constanciaRef} requerido>{(p) => <Input {...p} name="constanciaReferencia" required maxLength={200} />}</Campo>
            <Campo etiqueta={t.constanciaFecha} requerido>{(p) => <Input {...p} type="date" name="constanciaFecha" required />}</Campo>
            <Campo etiqueta={t.justificacion} requerido>{(p) => <Textarea {...p} name="nota" required maxLength={1000} />}</Campo>
            <div className="md:col-span-2 grid gap-3">
              <Campo etiqueta={t.excepcional}>{(p) => <Checkbox {...p} name="excepcional" value="on" />}</Campo>
              <Campo etiqueta={t.autoriza} ayuda={t.autorizaAyuda}>{(p) => <Select {...p} name="autorizaId" defaultValue="">
                  <option value="">—</option>
                  {personas.map((x) => (
                    <option key={x.id} value={x.id}>{x.nombre}</option>
                  ))}
                </Select>}</Campo>
              <Campo etiqueta={t.vencimiento} ayuda={t.vencimientoAyuda}>{(p) => <Input {...p} type="date" name="vencimiento" />}</Campo>
              <Campo etiqueta={t.autorizaConstanciaTipo}>{(p) => <Select {...p} name="autorizaConstanciaTipo" defaultValue="acta">
                  {CONSTANCIAS.map((x) => (
                    <option key={x} value={x}>{t.constanciaTipos[x]}</option>
                  ))}
                </Select>}</Campo>
              <Campo etiqueta={t.autorizaConstanciaRef}>{(p) => <Input {...p} name="autorizaConstanciaReferencia" maxLength={200} />}</Campo>
              <Campo etiqueta={t.autorizaConstanciaFecha}>{(p) => <Input {...p} type="date" name="autorizaConstanciaFecha" />}</Campo>
            </div>
            <div className="md:col-span-3">
              <Button type="submit">{t.registrarAceptacion}</Button>
            </div>
          </form>
        </Card>
      )}
    </MarcoApp>
  );
};
