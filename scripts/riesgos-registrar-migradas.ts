// pnpm riesgos:registrar-migradas — se corre una vez después de `pnpm db:migrate`: deja el hecho `evaluacion.migrada` (actor «sistema»)
// por cada evaluación inicial que creó la migración 0028. Repetirlo no duplica; no lo corras dos veces A LA VEZ.
// Opción: `--prueba` (base de pruebas). Solo corre contra una base local.
import { crearUnidadDeTrabajoCertificacion } from '@sig/certificacion';
import { GestorPools, leerUrls } from '@sig/db';
import { exigirBaseLocal } from './lib/datos-siembra.js';
import { listarEmpresas, registrarMigradas } from './lib/migradas.js';

const prueba = process.argv.includes('--prueba');

let pools: GestorPools | undefined;
try {
  const urls = leerUrls(process.env, ['app', 'plataforma'], { prueba });
  exigirBaseLocal(urls.app!, process.env);
  exigirBaseLocal(urls.plataforma!, process.env);
  pools = new GestorPools(urls, { max: 2 });
  const resultados = await registrarMigradas(
    crearUnidadDeTrabajoCertificacion(pools.db('app')),
    await listarEmpresas(pools.db('plataforma')),
  );
  let total = 0;
  for (const r of resultados) {
    if ('error' in r) {
      console.error(`✖ empresa ${r.empresaId}: ${r.error}`);
      process.exitCode = 1;
    } else total += r.registradas;
  }
  console.log(`Evaluaciones migradas registradas en la bitácora: ${total} (empresas revisadas: ${resultados.length}).`);
} catch (error) {
  console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await pools?.cerrar();
}
