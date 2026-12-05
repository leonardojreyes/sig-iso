import { Alert, Badge, Button, Card, CardTitle, Input, Label, Select, Tabla, Td, Textarea, Th } from '@sig/ui';
import type { EstadoRevisionRiesgo, EvaluacionRiesgo, RiesgoDetalle } from '../api/tipos';
import { hoyEnEcuador } from '../certificacion/formato';
import { es } from '../i18n/es-EC';
import type { Empresa } from '../marca/tipos';
import { InsigniaNivel, Opciones15, type OpcionPersona } from './riesgos';

const TONO_REVISION: Record<EstadoRevisionRiesgo, 'success' | 'neutral' | 'warning' | 'danger'> = {
  al_dia: 'success',
  sin_fecha: 'neutral',
  vence_pronto: 'warning',
  vencida: 'danger',
};
const MOTIVOS = ['periodica', 'cambio_significativo', 'incidente', 'cambio_criterios_contexto'] as const;

/** La marca de revisión SIEMPRE con palabras y, si la hay, con la fecha. */
export const MarcaRevision = ({ estado, fecha }: { estado: EstadoRevisionRiesgo; fecha: string | null }) => (
  <div className="flex flex-col items-start gap-1">
    <Badge tono={TONO_REVISION[estado]}>{es.riesgos.revision[estado]}</Badge>
    {fecha && <span className="text-sm text-fg-muted">{es.riesgos.proximaRevisionEl(fecha)}</span>}
  </div>
);

const CamposComunes = ({ id }: { id: string }) => {
  const t = es.riesgos;
  return (
    <>
      <div className="flex flex-col gap-1.5 md:col-span-3">
        <Label htmlFor={`${id}-nota`}>{t.nota}</Label>
        <Textarea id={`${id}-nota`} name="nota" maxLength={500} aria-describedby={`${id}-nota-ayuda`} className="min-h-20" />
        <p id={`${id}-nota-ayuda`} className="text-sm text-fg-muted">
          {t.notaAyuda}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-proxima`}>{t.proximaRevision}</Label>
        <Input id={`${id}-proxima`} name="proximaRevision" type="date" aria-describedby={`${id}-proxima-ayuda`} />
        <p id={`${id}-proxima-ayuda`} className="text-sm text-fg-muted">
          {t.proximaRevisionAyuda}
        </p>
      </div>
    </>
  );
};

const Ocultos = ({ riesgo }: { riesgo: RiesgoDetalle }) => (
  <>
    <input type="hidden" name="riesgoId" value={riesgo.id} />
    <input type="hidden" name="version" value={riesgo.version} />
  </>
);

/** Revaluar y registrar una revisión sin cambio (solo quien administra, sobre un riesgo vigente). */
export const FormulariosEvaluacion = ({ empresa, riesgo }: { empresa: Empresa; riesgo: RiesgoDetalle }) => {
  const t = es.riesgos;
  return (
    <>
      <Card>
        <CardTitle id="revaluar-riesgo">{t.revaluarTitulo}</CardTitle>
        <p className="mb-3 max-w-3xl text-sm text-fg-muted">{t.revaluarAyuda}</p>
        <form
          method="post"
          action={`/e/${empresa.id}/riesgos/revaluar`}
          aria-labelledby="revaluar-riesgo"
          className="grid max-w-3xl gap-3 md:grid-cols-3"
        >
          <Ocultos riesgo={riesgo} />
          {(['probabilidad', 'impacto'] as const).map((c) => (
            <div key={c} className="flex flex-col gap-1.5">
              <Label htmlFor={`revaluar-${c}`}>{t[c]}</Label>
              <Select id={`revaluar-${c}`} name={c} required defaultValue={String(riesgo[c])}>
                <Opciones15 />
              </Select>
            </div>
          ))}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="revaluar-motivo">{t.motivo}</Label>
            <Select id="revaluar-motivo" name="motivo" required defaultValue="">
              <option value="" disabled>
                {t.elegirMotivo}
              </option>
              {MOTIVOS.map((m) => (
                <option key={m} value={m}>
                  {t.motivos[m]}
                </option>
              ))}
            </Select>
          </div>
          <CamposComunes id="revaluar" />
          <div className="md:col-span-3">
            <Button type="submit">{t.revaluar}</Button>
          </div>
        </form>
      </Card>

      <Card>
        <CardTitle id="revisar-riesgo">{t.revisarTitulo}</CardTitle>
        <p className="mb-3 max-w-3xl text-sm text-fg-muted">{t.revisarAyuda}</p>
        <form
          method="post"
          action={`/e/${empresa.id}/riesgos/revisar`}
          aria-labelledby="revisar-riesgo"
          className="grid max-w-3xl gap-3 md:grid-cols-3"
        >
          <Ocultos riesgo={riesgo} />
          <CamposComunes id="revisar" />
          <div className="md:col-span-3">
            <Button type="submit" variante="secondary">
              {t.revisar}
            </Button>
          </div>
        </form>
      </Card>
    </>
  );
};

/** El historial de evaluaciones, de la primera a la última. Es de solo lectura. `undefined` = no se pudo cargar. */
export const HistorialEvaluaciones = ({
  evaluaciones,
  directorio,
}: {
  evaluaciones: readonly EvaluacionRiesgo[] | undefined;
  directorio: readonly OpcionPersona[];
}) => {
  const t = es.riesgos;
  const nombres = new Map(directorio.map((p) => [p.id, p.nombre]));
  return (
    <Card>
      <CardTitle id="historial-riesgo">{t.historialTitulo}</CardTitle>
      {evaluaciones === undefined ? (
        <Alert anunciar={false} tono="warning" titulo={t.historialNoDisponible} />
      ) : (
        <Tabla aria-describedby="historial-desc">
          <caption id="historial-desc" className="sr-only">
            {t.historialDescripcion}
          </caption>
          <thead>
            <tr>
              <Th scope="col">{t.historialColumnas.evaluacion}</Th>
              <Th scope="col">{t.historialColumnas.nivel}</Th>
              <Th scope="col">{t.historialColumnas.motivo}</Th>
              <Th scope="col">{t.historialColumnas.registro}</Th>
            </tr>
          </thead>
          <tbody>
            {evaluaciones.map((e) => (
              <tr key={e.id}>
                <th scope="row" className="border-b border-line px-4 py-3 text-left font-normal text-fg">
                  <span className="font-mono text-fg-muted">{e.numero}</span> · {t.tiposEvaluacion[e.tipo]}
                  {e.migrada && (
                    <p className="mt-1">
                      <Badge tono="info">{t.migrada}</Badge> <span className="text-sm text-fg-muted">{t.migradaAyuda}</span>
                    </p>
                  )}
                </th>
                <Td>
                  <InsigniaNivel nivel={e.nivel} probabilidad={e.probabilidad} impacto={e.impacto} puntaje={e.puntaje} />
                  <p className="mt-1 text-sm text-fg-muted">
                    {e.criteriosVersion === null ? t.criteriosOmision : t.criteriosEmpresa(e.criteriosVersion)}
                  </p>
                </Td>
                <Td>
                  <p>{e.motivo ? t.motivos[e.motivo] : t.sinMotivo}</p>
                  {e.nota && <p className="mt-1 max-w-md text-sm text-fg-muted">{e.nota}</p>}
                </Td>
                <Td>
                  <p>{nombres.get(e.creadoPor) ?? t.personaNoDisponible}</p>
                  <p className="text-sm text-fg-muted">{hoyEnEcuador(new Date(e.creadoEn))}</p>
                </Td>
              </tr>
            ))}
          </tbody>
        </Tabla>
      )}
    </Card>
  );
};
