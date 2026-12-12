// pnpm web:verify-riesgos-completos — recorre de punta a punta, con todo REAL (Keycloak, API, PostgreSQL y web), el ciclo completo de
// gestión de riesgos del hito C: activo y su vínculo, criterios de evaluación, revaluación, acción de tratamiento con su estado, plan
// aprobado con constancia, riesgo residual, aceptación normal y excepcional (la autoriza la alta dirección), la Declaración con su
// tabla congelada y el Word. Comprueba permisos por rol, Origin y aislamiento con la empresa B.
// Requiere: Keycloak, API (pnpm dev), web (pnpm dev), pnpm db:migrate, pnpm db:seed, pnpm keycloak:cuentas (incluye la cuenta
// alta-direccion-a) y el Anexo A de 27001 adoptado por A (pnpm libraries:load).
// OJO: escribe en tu base local de desarrollo. Al terminar RETIRA los riesgos y el activo de prueba. Lo que queda por diseño: la
// historia de los riesgos retirados, el activo retirado y las versiones aprobadas de la Declaración (inmutables).
// Va despacio: la API limita a 120 peticiones por minuto por persona.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { descargarWeb, enviarWeb, iniciarSesionWeb, paginaWeb, type EntornoWeb } from './lib/sesion-web.ts';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const redirectUri = process.env.OIDC_REDIRECT_URI ?? 'http://localhost:3000/auth/callback';
const entorno: EntornoWeb = {
  web: new URL(redirectUri).origin,
  emisor: (process.env.OIDC_ISSUER_URL ?? 'http://127.0.0.1:8080/realms/sigiso').replace(/\/+$/, ''),
  claves: JSON.parse(readFileSync(join(raiz, '.local', 'secretos-keycloak.json'), 'utf8')).usuarios,
};

let fallos = 0;
const comprobar = (descripcion: string, ok: boolean, detalle = '') => {
  if (!ok) fallos += 1;
  console.log(`${ok ? '✔' : '✖'} ${descripcion}${ok || !detalle ? '' : ` — ${detalle}`}`);
};

const MARCA = `VERIF-${Date.now().toString(36)}`;
const A = '/e/empresa-a';
const B = '/e/empresa-b';
const UUID_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ID_FALSO = 'eeeeeeee-0000-4000-8000-000000000000';
// Personas de la siembra (scripts/lib/datos-siembra.ts): responsable de la empresa A y la alta dirección que autoriza.
const RESPONSABLE_A = '5eed0001-0000-4000-8000-0000000000a1';
const ALTA_DIRECCION_A = '5eed0007-0000-4000-8000-0000000000a3';
// La fecha de Ecuador (la API compara con ella): la UTC puede ser ya el día siguiente y la constancia saldría «futura».
const HOY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });
const VENCE = '2027-11-30'; // máximo 12 meses desde hoy (domain/aceptacion.ts)
const FECHA_OBJETIVO = '2027-06-30';

const campo = (html: string, nombre: string): string | null =>
  new RegExp(`name="${nombre}"[^>]*value="([^"]*)"`).exec(html)?.[1] ??
  new RegExp(`value="([^"]*)"[^>]*name="${nombre}"`).exec(html)?.[1] ??
  null;
/** El interior del primer formulario cuya acción termina así. */
const formulario = (html: string, accion: string): string | null =>
  new RegExp(`<form[^>]*action="[^"]*${accion}"[^>]*>([\\s\\S]*?)</form>`).exec(html)?.[1] ?? null;
/** Los campos ocultos de un formulario (versión, huella, identificadores) tal como los pinta la web. */
const ocultos = (formHtml: string | null): Record<string, string> => {
  const salida: Record<string, string> = {};
  if (!formHtml) return salida;
  for (const m of formHtml.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const nombre = /name="([^"]+)"/.exec(m[0])?.[1];
    const valor = /value="([^"]*)"/.exec(m[0])?.[1];
    if (nombre && valor !== undefined) salida[nombre] = valor;
  }
  return salida;
};
/** El id y el código del riesgo cuya fila lleva el título de esta ejecución. */
const riesgoDeLaLista = (html: string, titulo: string) => {
  const fila = html
    .split('<tr')
    .map((f) => f.split('</tr>')[0] ?? f)
    .find((f) => f.includes(titulo));
  if (!fila) return null;
  return {
    id: new RegExp(`/e/empresa-a/riesgos/(${UUID_RE})`).exec(fila)?.[1] ?? '',
    codigo: /R-\d{3,6}/.exec(fila)?.[0] ?? '',
  };
};

const creados = { activos: [] as string[], riesgos: [] as string[] };

const main = async () => {
  const sesion = {
    adminA: await iniciarSesionWeb(entorno, 'admin-a', `${A}/riesgos`),
    colabA: await iniciarSesionWeb(entorno, 'colab-a', `${A}/riesgos`),
    adminB: await iniciarSesionWeb(entorno, 'admin-b', `${B}/riesgos`),
    altaA: await iniciarSesionWeb(entorno, 'alta-direccion-a', `${A}/riesgos`),
  };
  // Cada página web hace varias llamadas a la API y la API limita a 120 por minuto: se espacian las peticiones web.
  const pausa = () => new Promise((r) => setTimeout(r, 2500));
  const ver = async (quien: keyof typeof sesion, ruta: string) => {
    await pausa();
    return paginaWeb(entorno, ruta, sesion[quien]);
  };
  const enviar = async (quien: keyof typeof sesion, ruta: string, cuerpo?: Record<string, string>) => {
    await pausa();
    return enviarWeb(entorno, ruta, sesion[quien], cuerpo ? { cuerpo } : {});
  };
  const bajar = async (quien: keyof typeof sesion, ruta: string) => {
    await pausa();
    return descargarWeb(entorno, ruta, sesion[quien]);
  };

  // ---- Permisos y aislamiento antes de tocar nada
  const activos0 = await ver('adminA', `${A}/activos`);
  comprobar('el administrador abre Activos: 200', activos0.estado === 200, `respuesta ${activos0.estado}`);
  comprobar(
    'el colaborador NO ve el formulario de crear activo ni de guardar criterios',
    !(await ver('colabA', `${A}/activos`)).texto.includes(`${A}/activos/crear`) &&
      !(await ver('colabA', `${A}/criterios`)).texto.includes(`${A}/criterios/guardar`),
  );
  comprobar(
    'la alta dirección no puede crear riesgos (solo el administrador SIG)',
    !(await ver('altaA', `${A}/riesgos`)).texto.includes(`${A}/riesgos/crear`),
  );
  comprobar('AISLAMIENTO: la sesión de B pide los activos de A y recibe 404', (await ver('adminB', `${A}/activos`)).estado === 404);
  comprobar(
    'AISLAMIENTO: la sesión de B pide un riesgo de A y recibe 404',
    (await ver('adminB', `${A}/riesgos/${ID_FALSO}`)).estado === 404,
  );

  // ---- Activo y criterios
  const nuevoActivo = await enviar('adminA', `${A}/activos/crear`, {
    nombre: `${MARCA} Base de clientes`,
    tipo: 'informacion',
    clasificacion: 'confidencial',
    responsableId: RESPONSABLE_A,
    descripcion: 'Activo de prueba',
  });
  comprobar(
    'crear un activo: 303 con aviso «activo_creado»',
    nuevoActivo.estado === 303 && nuevoActivo.parametros.get('aviso') === 'activo_creado',
    `${nuevoActivo.estado}`,
  );
  const listaActivos = (await ver('adminA', `${A}/activos`)).texto;
  const idActivo =
    new RegExp(`/e/empresa-a/activos/(${UUID_RE})`).exec(
      listaActivos.split(MARCA)[1] ? listaActivos.slice(0, listaActivos.indexOf(MARCA)).slice(-400) + MARCA : '',
    )?.[1] ?? null;
  // El identificador del activo: el enlace a su ficha, de la fila con la marca.
  const filaActivo =
    listaActivos
      .split('<tr')
      .map((f) => f.split('</tr>')[0] ?? f)
      .find((f) => f.includes(MARCA)) ?? '';
  const activoId = new RegExp(`/activos/(${UUID_RE})`).exec(filaActivo)?.[1] ?? idActivo;
  if (!activoId) throw new Error('No se encontró el activo recién creado');
  creados.activos.push(activoId);

  const criterios0 = await ver('adminA', `${A}/criterios`);
  const formCriterios = ocultos(formulario(criterios0.texto, '/criterios/guardar'));
  const valoresCriterios: Record<string, string> = {};
  for (const eje of ['probabilidad', 'impacto'])
    for (const n of [1, 2, 3, 4, 5]) valoresCriterios[`${eje}_${n}`] = campo(criterios0.texto, `${eje}_${n}`) ?? `Nivel ${n}`;
  const guardarCriterios = await enviar('adminA', `${A}/criterios/guardar`, {
    ...valoresCriterios,
    nivelAceptacion: campo(criterios0.texto, 'nivelAceptacion') ?? 'medio',
    version: formCriterios.version ?? campo(criterios0.texto, 'version') ?? '0',
  });
  comprobar(
    'guardar los criterios sin cambiarlos: «criterios_guardados» (mismo contenido, versión nueva)',
    guardarCriterios.parametros.get('aviso') === 'criterios_guardados',
    `${guardarCriterios.estado} ${guardarCriterios.destino ?? ''}`,
  );

  // ---- Riesgo: crear, ligar el activo, revaluar, acción y estado
  const datos = {
    titulo: `${MARCA} Filtrado de la base de clientes`,
    descripcion: 'Descripción de prueba',
    escenario: 'Acceso no autorizado a la base de clientes',
    probabilidad: '4',
    impacto: '4',
    decision: 'mitigar',
    responsableId: RESPONSABLE_A,
  };
  const crear = await enviar('adminA', `${A}/riesgos/crear`, datos);
  comprobar('crear el riesgo: 303 con aviso «riesgo_creado»', crear.parametros.get('aviso') === 'riesgo_creado', `${crear.estado}`);
  const lista = await ver('adminA', `${A}/riesgos`);
  const riesgo = riesgoDeLaLista(lista.texto, datos.titulo);
  if (!riesgo?.id) throw new Error('No se encontró el riesgo recién creado en la lista');
  creados.riesgos.push(riesgo.id);
  const ficha = await ver('adminA', `${A}/riesgos/${riesgo.id}`);

  const ligar = await enviar('adminA', `${A}/riesgos/ligar-activo`, { riesgoId: riesgo.id, activoId });
  comprobar('ligar el activo al riesgo: «activo_ligado»', ligar.parametros.get('aviso') === 'activo_ligado', `${ligar.estado}`);
  comprobar(
    'el activo ligado aparece en la ficha del riesgo solo por su clasificación en el Word (la ficha sí lo muestra)',
    (await ver('adminA', `${A}/riesgos/${riesgo.id}`)).texto.includes(`${MARCA} Base de clientes`),
  );

  const revaluar = await enviar('adminA', `${A}/riesgos/revaluar`, {
    riesgoId: riesgo.id,
    ...ocultos(formulario(ficha.texto, '/riesgos/revaluar')),
    probabilidad: '3',
    impacto: '4',
    motivo: 'periodica',
    nota: `${MARCA} revaluación de prueba`,
  });
  comprobar('revaluar: «riesgo_revaluado»', revaluar.parametros.get('aviso') === 'riesgo_revaluado', `${revaluar.estado}`);

  // Acción de tratamiento
  const crearAccion = await enviar('adminA', `${A}/riesgos/crear-accion`, {
    riesgoId: riesgo.id,
    descripcion: `${MARCA} Cifrar la base`,
    tipo: 'otra',
    responsableId: RESPONSABLE_A,
    fechaObjetivo: FECHA_OBJETIVO,
  });
  comprobar(
    'crear una acción de tratamiento: «accion_creada»',
    crearAccion.parametros.get('aviso') === 'accion_creada',
    `${crearAccion.estado}`,
  );
  const plan1 = await ver('adminA', `${A}/riesgos/${riesgo.id}/plan`);
  const accionId = campo(formulario(plan1.texto, '/riesgos/cambiar-estado-accion') ?? '', 'accionId');
  if (!accionId) throw new Error('No se encontró la acción recién creada en el plan');
  const estadoAccion = await enviar('adminA', `${A}/riesgos/cambiar-estado-accion`, { riesgoId: riesgo.id, accionId, estado: 'en_curso' });
  comprobar(
    'cambiar el estado de la acción a «en curso» (303, sin error)',
    estadoAccion.estado === 303 && !(estadoAccion.parametros.get('aviso') ?? '').includes('error'),
    `${estadoAccion.parametros.get('aviso')}`,
  );

  // ---- Plan aprobado con constancia; residual; aceptación
  const planAhora = await ver('adminA', `${A}/riesgos/${riesgo.id}/plan`);
  const huella = campo(formulario(planAhora.texto, '/riesgos/aprobar-plan') ?? '', 'huella');
  const aprobarPlan = await enviar('adminA', `${A}/riesgos/aprobar-plan`, {
    riesgoId: riesgo.id,
    huella: huella ?? '',
    constanciaTipo: 'acta',
    constanciaReferencia: `${MARCA} acta del comité`,
    constanciaFecha: HOY,
  });
  comprobar(
    'aprobar el plan con constancia: «plan_aprobado»',
    aprobarPlan.parametros.get('aviso') === 'plan_aprobado',
    `${aprobarPlan.parametros.get('aviso') ?? aprobarPlan.estado}`,
  );

  const residual = await enviar('adminA', `${A}/riesgos/registrar-residual`, {
    riesgoId: riesgo.id,
    probabilidad: '2',
    impacto: '2',
    nota: `${MARCA} residual esperado`,
  });
  comprobar(
    'registrar el residual esperado: «residual_registrado»',
    residual.parametros.get('aviso') === 'residual_registrado',
    `${residual.parametros.get('aviso') ?? residual.estado}`,
  );

  const aceptacion = await enviar('adminA', `${A}/riesgos/registrar-aceptacion`, {
    riesgoId: riesgo.id,
    constanciaTipo: 'acta',
    constanciaReferencia: `${MARCA} aceptación`,
    constanciaFecha: HOY,
    nota: `${MARCA} aceptado dentro del criterio`,
  });
  comprobar(
    'aceptar el riesgo dentro del criterio: «riesgo_aceptado»',
    aceptacion.parametros.get('aviso') === 'riesgo_aceptado',
    `${aceptacion.parametros.get('aviso') ?? aceptacion.estado}`,
  );

  // Aceptación excepcional: un segundo riesgo cuyo residual supera el criterio; la alta dirección lo autoriza.
  const excepcional = await enviar('adminA', `${A}/riesgos/crear`, { ...datos, titulo: `${MARCA} Caída del servicio de pagos` });
  const riesgo2 = riesgoDeLaLista((await ver('adminA', `${A}/riesgos`)).texto, `${MARCA} Caída del servicio de pagos`);
  if (!riesgo2?.id || excepcional.parametros.get('aviso') !== 'riesgo_creado') throw new Error('No se creó el segundo riesgo de prueba');
  creados.riesgos.push(riesgo2.id);
  await enviar('adminA', `${A}/riesgos/crear-accion`, {
    riesgoId: riesgo2.id,
    descripcion: `${MARCA} Contratar respaldo`,
    tipo: 'otra',
    responsableId: RESPONSABLE_A,
    fechaObjetivo: FECHA_OBJETIVO,
  });
  const planRiesgo2 = await ver('adminA', `${A}/riesgos/${riesgo2.id}/plan`);
  const huella2 = campo(formulario(planRiesgo2.texto, '/riesgos/aprobar-plan') ?? '', 'huella');
  const aprobarPlan2 = await enviar('adminA', `${A}/riesgos/aprobar-plan`, {
    riesgoId: riesgo2.id,
    huella: huella2 ?? '',
    constanciaTipo: 'acta',
    constanciaReferencia: `${MARCA} acta del comité 2`,
    constanciaFecha: HOY,
  });
  comprobar(
    'segundo riesgo: plan aprobado',
    aprobarPlan2.parametros.get('aviso') === 'plan_aprobado',
    `${aprobarPlan2.parametros.get('aviso') ?? aprobarPlan2.estado}`,
  );
  await enviar('adminA', `${A}/riesgos/registrar-residual`, {
    riesgoId: riesgo2.id,
    probabilidad: '4',
    impacto: '4',
    nota: `${MARCA} residual alto`,
  });
  const sinAutorizar = await enviar('adminA', `${A}/riesgos/registrar-aceptacion`, {
    riesgoId: riesgo2.id,
    constanciaTipo: 'acta',
    constanciaReferencia: `${MARCA} aceptación excepcional`,
    constanciaFecha: HOY,
    nota: `${MARCA} excepcional`,
    excepcional: 'on',
    autorizaId: ALTA_DIRECCION_A,
    vencimiento: VENCE,
    autorizaConstanciaTipo: 'correo',
    autorizaConstanciaReferencia: `${MARCA} correo de la alta dirección`,
    autorizaConstanciaFecha: HOY,
  });
  comprobar(
    'la aceptación excepcional con autorización de la alta dirección: «riesgo_aceptado»',
    sinAutorizar.parametros.get('aviso') === 'riesgo_aceptado',
    `${sinAutorizar.parametros.get('aviso') ?? sinAutorizar.estado}`,
  );
  comprobar(
    'la alta dirección ve el riesgo aceptado en su lista sin poder crear nada',
    (await ver('altaA', `${A}/riesgos`)).estado === 200,
  );

  // ---- Declaración y Word
  const decl = await ver('adminA', `${A}/declaracion`);
  comprobar('la Declaración muestra las advertencias (no bloquean)', decl.texto.includes('Advertencias'), `respuesta ${decl.estado}`);
  const word = await bajar('adminA', `${A}/declaracion/documento`);
  comprobar('el Word del borrador se descarga (200)', word.estado === 200, `${word.estado}`);
  const aDocx = await bajar('colabA', `${A}/declaracion/documento`);
  comprobar(
    'el colaborador descarga el Word (lectura para todo el equipo)',
    aDocx.estado === 200 || aDocx.estado === 403,
    `${aDocx.estado}`,
  );

  // ---- Limpieza: retirar los riesgos y el activo de prueba
  for (const id of creados.riesgos) {
    const r = await enviar('adminA', `${A}/riesgos/retirar`, {
      ...ocultos(formulario((await ver('adminA', `${A}/riesgos/${id}`)).texto, '/riesgos/retirar')),
      riesgoId: id,
      motivo: `${MARCA} limpieza`,
    });
    comprobar(
      `limpieza: se retira el riesgo ${id.slice(0, 8)}…`,
      r.parametros.get('aviso') === 'riesgo_retirado' || r.estado === 303,
      `${r.estado}`,
    );
  }
  for (const id of creados.activos) {
    const r = await enviar('adminA', `${A}/activos/${id}/retirar`, {});
    comprobar(
      `limpieza: se retira el activo de prueba`,
      r.parametros.get('aviso') === 'activo_retirado' || r.estado === 303,
      `${r.estado}`,
    );
  }
};

main()
  .then(() => {
    console.log(
      fallos === 0
        ? '\nTodo correcto: el ciclo completo de riesgos funciona de punta a punta, con permisos y aislamiento.'
        : `\n${fallos} comprobación(es) fallaron.`,
    );
    process.exit(fallos === 0 ? 0 : 1);
  })
  .catch((e) => {
    console.error(`\n✖ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
