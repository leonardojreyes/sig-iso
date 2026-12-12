import { crearEmpresaId } from "@sig/tenancy";
import { sql } from "kysely";
import { afterAll, describe, expect, it } from "vitest";
import { conTenant } from "./con-tenant";
import { leerUrls, ROLES_BD, type RolBd } from "./configuracion";
import { GestorPools } from "./pools";

// PRIVILEGIOS DE LOS ROLES (ADR 024). Consolida en un solo lugar lo que cada rol puede y NO puede hacer.
// Si alguien añade una tabla, una función o un permiso sin declararlo aquí, estas pruebas fallan a propósito.
const hayBase =
  ROLES_BD.every((r) => process.env[`DATABASE_URL_${r.toUpperCase()}`]) &&
  !!process.env.DATABASE_URL_TEST;

const ROL: Record<RolBd | "openfga", string> = {
  owner: "sigiso_owner",
  app: "sigiso_app",
  catalogo: "sigiso_catalogo",
  plataforma: "sigiso_plataforma",
  openfga: "sigiso_openfga",
};
const SIN_DUENO: RolBd[] = ["app", "catalogo", "plataforma"];
const PRIVILEGIOS = [
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "TRUNCATE",
  "REFERENCES",
  "TRIGGER",
] as const;

// Matriz esperada de privilegios de TABLA (el dueño, `sigiso_owner`, es dueño de todo y no se lista).
const ESPERADO: Record<string, Partial<Record<RolBd, string[]>>> = {
  empresa: { app: ["SELECT"] },
  usuario: { app: ["SELECT"] }, // INSERT y UPDATE solo por columnas (migraciones 0005 y 0015)
  libreria: { app: ["SELECT", "INSERT"], catalogo: ["SELECT", "INSERT"] },
  libreria_entrada: { app: ["SELECT", "INSERT"], catalogo: ["SELECT", "INSERT"] },
  libreria_entrada_norma: { app: ["SELECT", "INSERT"], catalogo: ["SELECT", "INSERT"] },
  empresa_libreria: { app: ["SELECT", "INSERT"] },
  empresa_activa: { plataforma: ["SELECT", "INSERT", "DELETE"] }, // UPDATE solo por columnas; la aplicación no la toca (migración 0012)
  alcance: { app: ["SELECT", "INSERT", "UPDATE"] }, // sin DELETE: nada se borra (migración 0007)
  evaluacion: { app: ["SELECT", "INSERT", "UPDATE"] }, // sin DELETE (migración 0007)
  control: { app: ["SELECT", "INSERT", "UPDATE"] }, // sin DELETE: un control se retira (migración 0008)
  evidencia: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas (estado y quién y cuándo), sin DELETE (migración 0009)
  solicitud_acceso: { app: ["SELECT"] }, // INSERT y UPDATE solo por columnas (migraciones 0015 y 0016), sin DELETE
  declaracion_version: { app: ["SELECT", "INSERT"] }, // inmutable: ni UPDATE ni DELETE (migración 0010)
  declaracion_fila: { app: ["SELECT", "INSERT"] }, // inmutable (migración 0010)
  declaracion_motivo: { app: ["SELECT", "INSERT"] }, // copia congelada: inmutable (migración 0019)
  declaracion_riesgo: { app: ["SELECT", "INSERT"] }, // inmutable (migración 0019)
  declaracion_fila_riesgo: { app: ["SELECT", "INSERT"] }, // inmutable (migración 0019)
  declaracion_referencia: { app: ["SELECT", "INSERT"] }, // inmutable (migración 0019)
  declaracion_riesgo_activo: { app: ["SELECT", "INSERT"] }, // inmutable (migración 0032)
  control_mapeo: { app: ["SELECT", "INSERT", "DELETE"] }, // se quita con rastro, nunca se actualiza (migración 0008)
  motivo_inclusion: { app: ["SELECT", "INSERT", "DELETE"] }, // UPDATE solo por columnas (migración 0020); la copia congelada es inmutable (0018)
  referencia_tratamiento: { app: ["SELECT", "INSERT", "DELETE"] }, // UPDATE solo por columnas (migración 0020)
  riesgo: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas (migración 0020), sin DELETE: un riesgo se retira (0017)
  riesgo_control: { app: ["SELECT", "INSERT", "DELETE"] }, // se quita con rastro, nunca se actualiza (migración 0017)
  riesgo_entrada: { app: ["SELECT", "INSERT", "DELETE"] }, // tratamiento previsto; igual que control_mapeo (migración 0017)
  documento: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE: un documento se retira (migración 0021)
  documento_version: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas de estado; el archivo y la huella no cambian (migración 0021)
  documento_destinatario: { app: ["SELECT", "INSERT", "DELETE"] }, // configuración editable (migración 0022)
  documento_lectura: { app: ["SELECT", "INSERT"] }, // UPDATE solo de la fecha de confirmación, sin DELETE (migración 0022)
  documento_control: { app: ["SELECT", "INSERT", "DELETE"] }, // se quita con rastro (migración 0022)
  documento_entrada: { app: ["SELECT", "INSERT", "DELETE"] }, // se quita con rastro (migración 0022)
  proceso: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE: un proceso se retira (migración 0023)
  activo: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE: un activo se retira (migración 0026)
  criterios_version: { app: ["SELECT", "INSERT"] }, // inmutable: cada cambio es una versión nueva (migración 0027)
  riesgo_evaluacion: { app: ["SELECT", "INSERT"] }, // historial inmutable: ni UPDATE ni DELETE (migración 0028)
  riesgo_activo: { app: ["SELECT", "INSERT", "DELETE"] }, // la liga se quita con rastro, nunca se actualiza (migración 0026)
  accion_tratamiento: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE: una acción se cancela (migración 0029)
  plan_aprobacion: { app: ["SELECT", "INSERT"] }, // hecho inmutable: ni UPDATE ni DELETE (migración 0029)
  riesgo_aceptacion: { app: ["SELECT", "INSERT"] }, // aceptación inmutable: una nueva sustituye a la anterior, nunca UPDATE ni DELETE (migración 0030)
  persona_proceso: { app: ["SELECT", "INSERT", "DELETE"] }, // la relación se quita con rastro (migración 0023)
  programa_auditoria: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE (migración 0024)
  programa_norma: { app: ["SELECT", "INSERT", "DELETE"] }, // configuración que se quita con rastro (migración 0024)
  programa_exclusion: { app: ["SELECT", "INSERT", "DELETE"] },
  auditoria: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE: se cancela, no se borra
  auditoria_norma: { app: ["SELECT", "INSERT", "DELETE"] },
  auditoria_proceso: { app: ["SELECT", "INSERT", "DELETE"] },
  auditoria_capitulo: { app: ["SELECT", "INSERT", "DELETE"] },
  auditoria_equipo: { app: ["SELECT", "INSERT", "DELETE"] }, // la designación se quita con rastro; no se edita
  auditoria_item: { app: ["SELECT", "INSERT", "DELETE"] }, // UPDATE solo por columnas; el dominio solo quita filas «por evaluar» (migración 0025)
  auditoria_pregunta: { app: ["SELECT", "INSERT", "DELETE"] },
  hallazgo: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE: se anula
  nc: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas (migración 0034), sin DELETE: se anula
  nc_accion: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE
  nc_verificacion: { app: ["SELECT", "INSERT"] }, // inmutable: ni UPDATE ni DELETE
  auditoria_informe: { app: ["SELECT", "INSERT"] }, // inmutable: ni UPDATE ni DELETE
  retencion_tipo: { app: ["SELECT", "INSERT"] }, // UPDATE solo por columnas, sin DELETE (migración 0022)
  bitacora: { app: ["SELECT"] }, // INSERT solo por columna (app y plataforma); ver la prueba de columnas de la bitácora
  bitacora_ancla: {}, // solo el dueño lee y añade; nadie modifica ni borra
  kysely_migration: {},
  kysely_migration_lock: {},
};

const DENEGADO =
  /permission denied|must be owner|must be superuser|must have|only superusers|insufficient/i;

describe.skipIf(!hayBase)("privilegios de los roles (PostgreSQL real)", () => {
  const pools = new GestorPools(
    hayBase ? leerUrls(process.env, ROLES_BD, { prueba: true }) : {},
    { max: 4 },
  );
  const owner = () => pools.db("owner");
  afterAll(async () => {
    await pools.cerrar();
  });

  /** Ejecuta una sentencia como el rol y la REVIERTE siempre: si por error se permitiera, no queda ningún efecto. */
  const intentar = async (rol: RolBd, sentencia: string): Promise<string> => {
    try {
      await pools
        .db(rol)
        .transaction()
        .execute(async (trx) => {
          await sql.raw(sentencia).execute(trx);
          throw new Error("EJECUTADA");
        });
      return "EJECUTADA";
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };

  describe("atributos de los roles", () => {
    it.each(Object.entries(ROL))(
      "%s no es superusuario ni tiene BYPASSRLS, CREATEDB, CREATEROLE ni REPLICATION",
      async (_clave, rol) => {
        const r = await sql<
          Record<string, boolean>
        >`select rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolcanlogin from pg_roles where rolname = ${rol}`.execute(
          owner(),
        );
        expect(r.rows[0]).toEqual({
          rolsuper: false,
          rolbypassrls: false,
          rolcreatedb: false,
          rolcreaterole: false,
          rolreplication: false,
          rolcanlogin: true,
        });
      },
    );

    it("ningún rol del proyecto es miembro de otro (no hereda privilegios)", async () => {
      const r = await sql<{ miembro: string; rol: string }>`
        select m.rolname as miembro, g.rolname as rol from pg_auth_members am
        join pg_roles m on m.oid = am.member join pg_roles g on g.oid = am.roleid
        where m.rolname like 'sigiso\\_%'`.execute(owner());
      expect(r.rows).toEqual([]);
    });

    it("los roles sin dueño de esquema no son dueños de ninguna tabla, función ni esquema", async () => {
      const nombres = SIN_DUENO.map((r) => ROL[r]);
      const tablas = await sql<{
        n: string;
      }>`select relname as n from pg_class c join pg_roles r on r.oid = c.relowner where r.rolname = any(${nombres}) and c.relkind in ('r', 'v', 'm', 'S', 'p', 'f')`.execute(
        owner(),
      );
      const funciones = await sql<{
        n: string;
      }>`select proname as n from pg_proc p join pg_roles r on r.oid = p.proowner where r.rolname = any(${nombres})`.execute(
        owner(),
      );
      const esquemas = await sql<{
        n: string;
      }>`select nspname as n from pg_namespace s join pg_roles r on r.oid = s.nspowner where r.rolname = any(${nombres})`.execute(
        owner(),
      );
      expect([tablas.rows, funciones.rows, esquemas.rows]).toEqual([
        [],
        [],
        [],
      ]);
    });

    it("la base y el esquema no dan a la aplicación más de lo necesario", async () => {
      const r = await sql<Record<string, boolean>>`select
        has_schema_privilege('sigiso_app', 'public', 'USAGE') as usa_esquema,
        has_schema_privilege('sigiso_app', 'public', 'CREATE') as crea_en_esquema,
        has_database_privilege('sigiso_app', current_database(), 'CONNECT') as conecta,
        has_database_privilege('sigiso_app', current_database(), 'CREATE') as crea_en_base,
        has_database_privilege('sigiso_app', current_database(), 'TEMP') as crea_temporales`.execute(
        owner(),
      );
      expect(r.rows[0]).toEqual({
        usa_esquema: true,
        crea_en_esquema: false,
        conecta: true,
        crea_en_base: false,
        crea_temporales: false,
      });
    });
  });

  describe("matriz de privilegios de tablas", () => {
    it("toda tabla del esquema público está declarada en la matriz (una tabla nueva obliga a declarar sus permisos)", async () => {
      const r = await sql<{
        n: string;
      }>`select tablename as n from pg_tables where schemaname = 'public' and tablename not like 'prueba\\_%' order by 1`.execute(
        owner(),
      );
      expect(r.rows.map((f) => f.n).sort()).toEqual(
        Object.keys(ESPERADO).sort(),
      );
    });

    it.each(Object.keys(ESPERADO))(
      "%s: cada rol tiene exactamente los privilegios esperados",
      async (tabla) => {
        for (const rol of SIN_DUENO) {
          const tiene: string[] = [];
          for (const p of PRIVILEGIOS) {
            const r = await sql<{
              ok: boolean;
            }>`select has_table_privilege(${ROL[rol]}, ${"public." + tabla}, ${p}) as ok`.execute(
              owner(),
            );
            if (r.rows[0]?.ok) tiene.push(p);
          }
          expect({ tabla, rol, tiene }).toEqual({
            tabla,
            rol,
            tiene: ESPERADO[tabla]?.[rol] ?? [],
          });
        }
      },
    );

    it("PUBLIC no tiene ningún privilegio sobre las tablas", async () => {
      for (const tabla of Object.keys(ESPERADO)) {
        for (const p of PRIVILEGIOS) {
          const r = await sql<{
            ok: boolean;
          }>`select has_table_privilege('public', ${"public." + tabla}, ${p}) as ok`.execute(
            owner(),
          );
          expect({ tabla, p, ok: r.rows[0]?.ok }).toEqual({
            tabla,
            p,
            ok: false,
          });
        }
      }
    });

    it("la bitácora: la aplicación y la plataforma solo insertan columnas permitidas; nadie modifica ni borra", async () => {
      const col = async (rol: string, columna: string, permiso: string) =>
        (
          await sql<{
            ok: boolean;
          }>`select has_column_privilege(${rol}, 'public.bitacora', ${columna}, ${permiso}) as ok`.execute(
            owner(),
          )
        ).rows[0]?.ok;
      const permitidas = [
        "empresa_id",
        "actor_tipo",
        "usuario_id",
        "accion",
        "objeto",
        "objeto_version",
        "resultado",
        "motivo",
        "trace_id",
        "origen_id",
        "antes",
        "despues",
      ];
      const prohibidas = [
        "id",
        "creada_en",
        "secuencia",
        "hash_previo",
        "hash",
      ];
      for (const rol of ["sigiso_app", "sigiso_plataforma"]) {
        for (const c of permitidas)
          expect({ rol, c, ok: await col(rol, c, "INSERT") }).toEqual({
            rol,
            c,
            ok: true,
          });
        for (const c of prohibidas)
          expect({ rol, c, ok: await col(rol, c, "INSERT") }).toEqual({
            rol,
            c,
            ok: false,
          });
      }
      for (const rol of [
        "sigiso_app",
        "sigiso_plataforma",
        "sigiso_catalogo",
        "sigiso_owner",
      ]) {
        for (const permiso of rol === "sigiso_owner"
          ? ["UPDATE"]
          : ["UPDATE", "REFERENCES"]) {
          const r = await sql<{
            ok: boolean;
          }>`select has_any_column_privilege(${rol}, 'public.bitacora', ${permiso}) as ok`.execute(
            owner(),
          );
          expect({ rol, permiso, ok: r.rows[0]?.ok }).toEqual({
            rol,
            permiso,
            ok: false,
          });
        }
      }
      const catalogo = await sql<{
        ok: boolean;
      }>`select has_any_column_privilege('sigiso_catalogo', 'public.bitacora', 'INSERT') as ok`.execute(
        owner(),
      );
      expect(catalogo.rows[0]?.ok).toBe(false);
    });

    it("la plataforma lee de usuario y empresa solo lo necesario para saber a qué empresas pertenece una persona (0012)", async () => {
      const col = async (tabla: string, columna: string, p: string) =>
        (
          await sql<{
            ok: boolean;
          }>`select has_column_privilege('sigiso_plataforma', ${"public." + tabla}, ${columna}, ${p}) as ok`.execute(
            owner(),
          )
        ).rows[0]?.ok;
      for (const c of ["id", "empresa_id", "rol"]) expect(await col("usuario", c, "SELECT")).toBe(true);
      for (const c of ["nombre", "correo", "creada_en"]) expect(await col("usuario", c, "SELECT")).toBe(false);
      for (const c of ["id", "slug", "nombre"]) expect(await col("empresa", c, "SELECT")).toBe(true);
      for (const c of ["color_primario", "logo_url", "creada_en"]) expect(await col("empresa", c, "SELECT")).toBe(false);
      for (const t of ["usuario", "empresa"])
        for (const c of ["id", "empresa_id", "rol", "slug", "nombre"].filter((x) => x !== "empresa_id" || t === "usuario"))
          for (const p of ["INSERT", "UPDATE", "REFERENCES"])
            if (!(t === "usuario" && c === "slug") && !(t === "empresa" && (c === "empresa_id" || c === "rol"))) expect({ t, c, p, ok: await col(t, c, p) }).toEqual({ t, c, p, ok: false });
      // empresa_activa: solo se actualizan tres columnas (no la persona ni el identificador de sesión).
      for (const c of ["empresa_id", "cambiada_en", "expira_en"]) expect(await col("empresa_activa", c, "UPDATE")).toBe(true);
      for (const c of ["sid", "usuario_id"]) expect(await col("empresa_activa", c, "UPDATE")).toBe(false);
    });

    it("la aplicación solo actualiza nombre, correo, rol, baja y versión de usuario, y estado y resolución de las solicitudes; ninguna otra columna ni tabla", async () => {
      const col = async (rol: string, tabla: string, columna: string) =>
        (
          await sql<{
            ok: boolean;
          }>`select has_column_privilege(${rol}, ${"public." + tabla}, ${columna}, 'UPDATE') as ok`.execute(
            owner(),
          )
        ).rows[0]?.ok;
      expect(await col("sigiso_app", "usuario", "nombre")).toBe(true);
      expect(await col("sigiso_app", "usuario", "correo")).toBe(true);
      // 0015: la aplicación fija rol, baja y versión (quién puede lo decide la autorización por rol, no la base).
      for (const c of ["rol", "baja_en", "version"])
        expect(await col("sigiso_app", "usuario", c)).toBe(true);
      for (const c of ["id", "empresa_id", "creada_en"])
        expect(await col("sigiso_app", "usuario", c)).toBe(false);
      // solicitud_acceso (0015): solo se resuelve (estado, cuándo y quién); ni la persona, ni el código, ni la empresa, ni los plazos.
      for (const c of ["estado", "resuelta_en", "resuelta_por"])
        expect(await col("sigiso_app", "solicitud_acceso", c)).toBe(true);
      for (const c of ["id", "empresa_id", "usuario_id", "codigo", "creada_en", "vence_en"])
        expect(await col("sigiso_app", "solicitud_acceso", c)).toBe(false);
      // INSERT en usuario por columnas: con rol sí (0015); la baja y la versión nacen con su valor por omisión.
      const ins = async (columna: string) =>
        (
          await sql<{
            ok: boolean;
          }>`select has_column_privilege('sigiso_app', 'public.usuario', ${columna}, 'INSERT') as ok`.execute(
            owner(),
          )
        ).rows[0]?.ok;
      for (const c of ["id", "empresa_id", "nombre", "correo", "rol"]) expect({ c, ok: await ins(c) }).toEqual({ c, ok: true });
      for (const c of ["baja_en", "version", "creada_en"]) expect({ c, ok: await ins(c) }).toEqual({ c, ok: false });
      // solicitud_acceso (0016): la aplicación solo crea solicitudes PENDIENTES; el estado y la resolución no los fija al insertar.
      const insSolicitud = async (columna: string) =>
        (
          await sql<{
            ok: boolean;
          }>`select has_column_privilege('sigiso_app', 'public.solicitud_acceso', ${columna}, 'INSERT') as ok`.execute(
            owner(),
          )
        ).rows[0]?.ok;
      for (const c of ["id", "empresa_id", "usuario_id", "codigo", "creada_en", "vence_en"])
        expect({ c, ok: await insSolicitud(c) }).toEqual({ c, ok: true });
      for (const c of ["estado", "resuelta_en", "resuelta_por"])
        expect({ c, ok: await insSolicitud(c) }).toEqual({ c, ok: false });
      // empresa (0013): la aplicación cambia SOLO el color y el logo de su empresa; ni el nombre, ni el slug, ni el identificador.
      for (const c of ["color_primario", "logo_url"])
        expect(await col("sigiso_app", "empresa", c)).toBe(true);
      for (const c of ["id", "slug", "nombre", "creada_en"])
        expect(await col("sigiso_app", "empresa", c)).toBe(false);
      // riesgos, motivos y referencias (0020): la aplicación cambia SOLO lo que cambia de verdad; nunca la autoría, el correlativo ni la empresa.
      const COLUMNAS_ACTUALIZABLES: Record<string, { si: string[]; no: string[] }> = {
        riesgo: { si: ["titulo", "descripcion", "probabilidad", "impacto", "decision", "responsable_id", "estado", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "numero", "codigo", "creado_por", "creado_en"] },
        motivo_inclusion: { si: ["nota", "version", "actualizado_por", "actualizado_en"], no: ["empresa_id", "libreria_codigo", "id_estable", "tipo", "creado_por", "creado_en"] },
        referencia_tratamiento: { si: ["titulo", "version_doc", "fecha", "ubicacion", "version", "actualizado_por", "actualizado_en"], no: ["empresa_id", "norma", "tipo"] },
        // control documental (0021 y 0022): nunca el código, el tipo, el archivo, la huella, la nota ni la autoría de una versión.
        documento: { si: ["titulo", "area", "clasificacion", "responsable_id", "emisor", "edicion_fuente", "estado", "proxima_revision", "ultima_revision_en", "ultima_revision_por", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "tipo", "numero", "codigo", "creado_por", "creado_en"] },
        documento_version: { si: ["estado", "aprobador_id", "enviada_en", "aprobada_por", "aprobada_en", "por_su_autor", "motivo_excepcion", "requiere_lectura", "devuelta_motivo", "devuelta_nota", "obsoleta_en", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "documento_id", "numero", "nota", "archivo_id", "archivo_nombre", "archivo_tipo", "archivo_bytes", "archivo_sha256", "autor_id", "creado_por", "creado_en"] },
        documento_lectura: { si: ["confirmada_en"], no: ["empresa_id", "version_id", "usuario_id", "creado_en"] },
        retencion_tipo: { si: ["anios", "motivo", "version", "actualizado_por", "actualizado_en"], no: ["empresa_id", "tipo"] },
        // auditoría interna (0025): nunca la auditoría, la entrada fijada, el correlativo ni la autoría.
        auditoria_item: { si: ["resultado", "nota", "evaluado_por", "evaluado_en", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "auditoria_id", "libreria_codigo", "libreria_version", "id_estable", "creado_por", "creado_en"] },
        hallazgo: { si: ["tipo", "proceso_id", "libreria_codigo", "id_estable", "enunciado", "evidencia", "justificacion_gravedad", "estado", "anulacion_motivo", "anulado_por", "anulado_en", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "auditoria_id", "item_id", "numero", "codigo", "registrado_por", "creado_por", "creado_en"] },
        // no conformidades (0034): nunca el origen del hallazgo, el correlativo, la autoría ni la verificación.
        nc: { si: ["origen", "hallazgo_id", "gravedad", "descripcion", "causa_metodo", "causa_texto", "estado", "anulacion_motivo", "anulado_por", "anulado_en", "responsable_id", "registrado_por", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "numero", "codigo", "creado_por", "creado_en"] },
        nc_accion: { si: ["descripcion", "responsable_id", "vencimiento", "estado", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "nc_id", "numero", "creado_por", "creado_en"] },
        // auditoría interna (0024): nunca el código, el año, el correlativo, el programa ni la autoría.
        programa_auditoria: { si: ["objetivo", "estado", "aprobado_por", "aprobado_en", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "anio", "creado_por", "creado_en"] },
        auditoria: { si: ["objetivo", "estado", "inicio", "fin", "reunion_apertura", "reunion_cierre", "reprogramaciones", "cancelacion_motivo", "cancelacion_nota", "informe_emitido_por", "informe_emitido_en", "cerrada_por", "cerrada_en", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "programa_id", "anio", "numero", "codigo", "creado_por", "creado_en"] },
        // gestión de riesgos completa (0029): nunca el riesgo, el correlativo ni la autoría de una acción.
        accion_tratamiento: { si: ["descripcion", "tipo", "responsable_id", "fecha_objetivo", "fecha_real", "estado", "nota", "control_id", "verificacion_fecha", "verificacion_nota", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "riesgo_id", "numero", "creado_por", "creado_en"] },
        // gestión de riesgos completa (0026): nunca el código, el correlativo ni la autoría de un activo.
        activo: { si: ["nombre", "descripcion", "tipo", "clasificacion", "responsable_id", "estado", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "numero", "codigo", "creado_por", "creado_en"] },
        // auditoría interna (0023): nunca el código, la marca transversal ni la autoría de un proceso.
        proceso: { si: ["nombre", "descripcion", "duena_id", "importancia", "frecuencia", "cambio_relevante", "estado", "version", "actualizado_por", "actualizado_en"], no: ["id", "empresa_id", "numero", "codigo", "transversal", "creado_por", "creado_en"] },
      };
      for (const [tabla, { si, no }] of Object.entries(COLUMNAS_ACTUALIZABLES)) {
        for (const c of si) expect({ tabla, c, ok: await col("sigiso_app", tabla, c) }).toEqual({ tabla, c, ok: true });
        for (const c of no) expect({ tabla, c, ok: await col("sigiso_app", tabla, c) }).toEqual({ tabla, c, ok: false });
      }
      // alcance, evaluacion y control se actualizan a propósito (versión y texto vigentes); su RLS forzada se comprueba abajo.
      for (const t of Object.keys(ESPERADO).filter(
        (x) =>
          ![
            "usuario",
            "empresa",
            "alcance",
            "evaluacion",
            "control",
            "riesgo",
            "motivo_inclusion",
            "referencia_tratamiento",
            "evidencia",
            "solicitud_acceso",
            "documento",
            "documento_version",
            "documento_lectura",
            "retencion_tipo",
            "proceso",
            "activo",
            "accion_tratamiento",
            "programa_auditoria",
            "auditoria",
            "auditoria_item",
            "hallazgo",
            "nc",
            "nc_accion",
          ].includes(x),
      )) {
        const r = await sql<{
          ok: boolean;
        }>`select has_any_column_privilege('sigiso_app', ${"public." + t}, 'UPDATE') as ok`.execute(
          owner(),
        );
        expect({ t, ok: r.rows[0]?.ok }).toEqual({ t, ok: false });
      }
    });

    it("las tablas con datos por empresa tienen RLS activa y forzada", async () => {
      const r = await sql<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>`select relname, relrowsecurity, relforcerowsecurity from pg_class where relname in ('accion_tratamiento', 'nc', 'nc_accion', 'nc_verificacion', 'plan_aprobacion', 'alcance', 'control', 'control_mapeo', 'declaracion_motivo', 'declaracion_riesgo', 'declaracion_fila_riesgo', 'declaracion_referencia', 'motivo_inclusion', 'referencia_tratamiento', 'riesgo', 'riesgo_aceptacion', 'riesgo_control', 'riesgo_entrada', 'declaracion_fila', 'declaracion_version', 'evidencia', 'empresa', 'empresa_activa', 'evaluacion', 'usuario', 'empresa_libreria', 'libreria', 'libreria_entrada', 'libreria_entrada_norma', 'solicitud_acceso', 'documento', 'documento_version', 'documento_destinatario', 'documento_lectura', 'documento_control', 'documento_entrada', 'retencion_tipo', 'proceso', 'persona_proceso', 'activo', 'riesgo_evaluacion', 'riesgo_activo', 'criterios_version', 'programa_auditoria', 'programa_norma', 'programa_exclusion', 'auditoria', 'auditoria_norma', 'auditoria_proceso', 'auditoria_capitulo', 'auditoria_equipo', 'auditoria_item', 'auditoria_pregunta', 'auditoria_informe', 'hallazgo') order by 1`.execute(
        owner(),
      );
      expect(r.rows.map((f) => f.relname)).toEqual([
        "accion_tratamiento",
        "activo",
        "alcance",
        "auditoria",
        "auditoria_capitulo",
        "auditoria_equipo",
        "auditoria_informe",
        "auditoria_item",
        "auditoria_norma",
        "auditoria_pregunta",
        "auditoria_proceso",
        "control",
        "control_mapeo",
        "criterios_version",
        "declaracion_fila",
        "declaracion_fila_riesgo",
        "declaracion_motivo",
        "declaracion_referencia",
        "declaracion_riesgo",
        "declaracion_version",
        "documento",
        "documento_control",
        "documento_destinatario",
        "documento_entrada",
        "documento_lectura",
        "documento_version",
        "empresa",
        "empresa_activa",
        "empresa_libreria",
        "evaluacion",
        "evidencia",
        "hallazgo",
        "libreria",
        "libreria_entrada",
        "libreria_entrada_norma",
        "motivo_inclusion",
        "nc",
        "nc_accion",
        "nc_verificacion",
        "persona_proceso",
        "plan_aprobacion",
        "proceso",
        "programa_auditoria",
        "programa_exclusion",
        "programa_norma",
        "referencia_tratamiento",
        "retencion_tipo",
        "riesgo",
        "riesgo_aceptacion",
        "riesgo_activo",
        "riesgo_control",
        "riesgo_entrada",
        "riesgo_evaluacion",
        "solicitud_acceso",
        "usuario",
      ]);
      for (const f of r.rows)
        expect([f.relname, f.relrowsecurity, f.relforcerowsecurity]).toEqual([
          f.relname,
          true,
          true,
        ]);
    });
  });

  describe("funciones", () => {
    it("las únicas funciones del esquema público son las declaradas", async () => {
      const r = await sql<{
        n: string;
      }>`select p.proname as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'`.execute(
        owner(),
      );
      expect(r.rows.map((f) => f.n).sort()).toEqual([
        "app_tenant_id",
        "bitacora_anclar",
        "bitacora_campo",
        "bitacora_encadenar",
        "bitacora_huella",
        "bitacora_inmutable",
        "bitacora_verificar",
      ]);
    });

    it("las funciones de la bitácora solo las ejecuta el dueño (las de disparador, nadie directamente)", async () => {
      const funciones: [string, string[]][] = [
        ["bitacora_campo(text)", ["sigiso_owner"]],
        ["bitacora_huella(public.bitacora)", ["sigiso_owner"]],
        ["bitacora_anclar()", ["sigiso_owner"]],
        ["bitacora_verificar(text)", ["sigiso_owner"]],
        ["bitacora_encadenar()", []],
        ["bitacora_inmutable()", []],
      ];
      for (const [firma, permitidos] of funciones) {
        for (const rol of [
          "sigiso_owner",
          "sigiso_app",
          "sigiso_catalogo",
          "sigiso_plataforma",
          "public",
        ]) {
          const r = await sql<{
            ok: boolean;
          }>`select has_function_privilege(${rol}, ${firma}, 'EXECUTE') as ok`.execute(
            owner(),
          );
          const esperado = permitidos.includes(rol);
          // El dueño es dueño de las funciones de disparador y puede ejecutarlas; solo se comprueba que ningún otro rol pueda.
          if (rol === "sigiso_owner" && permitidos.length === 0) continue;
          expect({ firma, rol, ok: r.rows[0]?.ok }).toEqual({
            firma,
            rol,
            ok: esperado,
          });
        }
      }
    });

    it("app_tenant_id la ejecutan los roles del proyecto y no PUBLIC", async () => {
      for (const rol of ["owner", "app", "catalogo", "plataforma"] as const) {
        const r = await sql<{
          ok: boolean;
        }>`select has_function_privilege(${ROL[rol]}, 'app_tenant_id()', 'EXECUTE') as ok`.execute(
          owner(),
        );
        expect({ rol, ok: r.rows[0]?.ok }).toEqual({ rol, ok: true });
      }
      const publico = await sql<{
        ok: boolean;
      }>`select has_function_privilege('public', 'app_tenant_id()', 'EXECUTE') as ok`.execute(
        owner(),
      );
      expect(publico.rows[0]?.ok).toBe(false);
    });
  });

  describe("lo que la aplicación NO puede hacer (cada intento se revierte)", () => {
    it.each([
      [
        "desactivar RLS de una tabla",
        "alter table usuario disable row level security",
      ],
      [
        "quitar FORCE de una tabla",
        "alter table usuario no force row level security",
      ],
      ["alterar la estructura", "alter table usuario add column intruso int"],
      ["borrar una tabla", "drop table usuario"],
      ["borrar una política", "drop policy usuario_propios on usuario"],
      [
        "crear una política permisiva",
        "create policy intrusa on usuario for select using (true)",
      ],
      ["crear una tabla", "create table intrusa (id int)"],
      [
        "crear una función",
        "create function intrusa() returns int language sql as 'select 1'",
      ],
      [
        "reemplazar app_tenant_id",
        "create or replace function app_tenant_id() returns uuid language sql as $$ select '3f2b8c1e-9a4d-4e7b-8c21-5d6e7f8a9b0c'::uuid $$",
      ],
      ["borrar app_tenant_id", "drop function app_tenant_id()"],
      ["vaciar una tabla", "truncate usuario"],
      ["asumir el rol dueño", "set role sigiso_owner"],
      ["cambiar de sesión al dueño", "set session authorization sigiso_owner"],
      ["darse BYPASSRLS", "alter role sigiso_app bypassrls"],
      ["hacerse superusuario", "alter role sigiso_app superuser"],
      ["crear roles", "create role intruso"],
      [
        "ejecutar un programa del servidor",
        "copy (select 1) to program 'true'",
      ],
    ])("no puede %s", async (_nombre, sentencia) => {
      expect(await intentar("app", sentencia)).toMatch(DENEGADO);
    });

    it("no puede cambiar la configuración del servidor (ALTER SYSTEM no corre en transacción: se consulta el privilegio)", async () => {
      for (const rol of ["app", "catalogo", "plataforma"] as const) {
        const r = await sql<{
          ok: boolean;
        }>`select has_parameter_privilege(${ROL[rol]}, 'max_connections', 'ALTER SYSTEM') as ok`.execute(
          owner(),
        );
        expect({ rol, ok: r.rows[0]?.ok }).toEqual({ rol, ok: false });
      }
    });

    it.each(["catalogo", "plataforma"] as const)(
      "el rol %s tampoco puede desactivar RLS ni asumir el rol dueño",
      async (rol) => {
        expect(
          await intentar(rol, "alter table usuario disable row level security"),
        ).toMatch(DENEGADO);
        expect(await intentar(rol, "set role sigiso_owner")).toMatch(DENEGADO);
      },
    );

    it("no puede apagar la seguridad por fila con row_security = off", async () => {
      const A = crearEmpresaId("3f2b8c1e-9a4d-4e7b-8c21-5d6e7f8a9b0c");
      await expect(
        conTenant(pools.db("app"), A, async (trx) => {
          await sql`set local row_security = off`.execute(trx);
          return sql`select * from usuario`.execute(trx);
        }),
      ).rejects.toThrow(/row-level security/i);
    });
  });

  describe("límite conocido (documentado en el ADR 024)", () => {
    it("RLS no protege contra SQL arbitrario del propio rol de la aplicación: puede cambiar app.tenant_id dentro de su transacción", async () => {
      // No es un fallo a corregir aquí: por eso TODA consulta de la aplicación va parametrizada, sin SQL armado con datos de
      // usuario, y la capa de acceso solo se usa a través de conTenant. Si algún día se endurece (por ejemplo, un parámetro
      // protegido), esta prueba debe actualizarse.
      const A = crearEmpresaId("3f2b8c1e-9a4d-4e7b-8c21-5d6e7f8a9b0c");
      const B = crearEmpresaId("0190a5b2-7c3e-7a1d-9f40-123456789abc");
      const r = await conTenant(pools.db("app"), A, async (trx) => {
        await sql`select set_config('app.tenant_id', ${B}, true)`.execute(trx);
        return sql<{
          n: number;
        }>`select count(*)::int as n from empresa where id = ${B}`.execute(trx);
      });
      expect(r.rows[0]?.n).toBe(0); // la fila de B no existe en este momento, pero la consulta NO falló: el cambio de empresa fue posible
    });
  });
});
