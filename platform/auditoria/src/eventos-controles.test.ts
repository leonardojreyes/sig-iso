import { describe, expect, it } from "vitest";
import { EventoBitacoraInvalidoError } from "./dominio/errores";
import { validarEvento } from "./dominio/validacion";
import { ejemplos } from "./prueba/ejemplos";

// Eventos de los controles de la empresa y sus mapeos (MVP, M3). La bitácora guarda el hecho y el objeto, nunca el texto.
const rechaza = (e: unknown) =>
  expect(() => validarEvento(e)).toThrow(EventoBitacoraInvalidoError);
const ACCIONES = [
  "control.creado",
  "control.cambiado",
  "control.retirado",
  "mapeo.creado",
  "mapeo.eliminado",
  // Riesgos mínimos (ADR 037): también solo el hecho y el objeto.
  "riesgo.creado",
  "riesgo.cambiado",
  "riesgo.retirado",
  "vinculo.creado",
  "vinculo.eliminado",
  "motivo.creado",
  "motivo.cambiado",
  "motivo.eliminado",
  "referencia.creada",
  "referencia.cambiada",
  "referencia.eliminada",
] as const;

describe.each(ACCIONES)("%s", (accion) => {
  const e = ejemplos[accion];
  it("acepta su ejemplo", () => expect(() => validarEvento(e)).not.toThrow());
  it("exige empresa, objeto y una persona como actor", () => {
    rechaza({ ...e, empresaId: null });
    rechaza({ ...e, objeto: undefined });
    rechaza({ ...e, actor: { tipo: "sistema" } });
  });
  it("solo registra hechos que salieron bien", () => {
    rechaza({ ...e, resultado: "rechazado", motivo: "sin_permiso" });
  });
  it("NUNCA admite el nombre, la descripción ni otro texto", () => {
    for (const clave of [
      "nombre",
      "descripcion",
      "texto",
      "comentario",
      "responsable",
      "correo",
      "titulo",
      "probabilidad",
      "impacto",
      "nota",
      "ubicacion",
      "version_doc",
      "fecha",
    ]) {
      rechaza({ ...e, despues: { [clave]: "algo" } });
      rechaza({ ...e, antes: { [clave]: "algo" } });
    }
  });
});

describe("el objeto", () => {
  it("acepta el código del control y el mapeo con el id estable", () => {
    expect(() =>
      validarEvento({
        ...ejemplos["control.creado"],
        objeto: "control:ctl.ACC_01-a",
      }),
    ).not.toThrow();
    expect(() =>
      validarEvento({
        ...ejemplos["mapeo.creado"],
        objeto: `mapeo:${"C".repeat(20)}.${"a".repeat(41)}`,
      }),
    ).not.toThrow();
  });
  it("rechaza un objeto con espacios o con un texto libre", () => {
    rechaza({
      ...ejemplos["control.creado"],
      objeto: "control:Política de contraseñas",
    });
    rechaza({ ...ejemplos["mapeo.creado"], objeto: "mapeo:C 1.a27" });
  });
});

describe("el objeto de un vínculo, un motivo o una referencia solo es un identificador, nunca texto de la empresa", () => {
  it.each([
    ["vinculo.creado", "vinculo:R-001.C-001"],
    ["vinculo.eliminado", "vinculo:R-001.a27-5-1"],
    ["vinculo.creado", "vinculo:R-001.C.1.2"],
    ["motivo.creado", "motivo:a27-5-1.legal"],
    ["motivo.cambiado", "motivo:a27-5-1.otro"],
    ["motivo.eliminado", "motivo:a27-5-1.negocio"],
    ["referencia.creada", "referencia:iso-iec-27001.plan"],
    ["referencia.cambiada", "referencia:iso-iec-27001.analisis"],
    ["referencia.eliminada", "referencia:iso-iec-27001.plan"],
  ] as const)("%s acepta su identificador (%s)", (accion, objeto) => {
    expect(() => validarEvento({ ...ejemplos[accion], objeto })).not.toThrow();
  });

  it.each([
    ["vinculo.creado", "vinculo:Pérdida de portátiles.C-001"],
    ["vinculo.creado", "vinculo:R-001."],
    ["vinculo.eliminado", "vinculo:R 001/C 001"],
    ["motivo.creado", "motivo:Nota con nombre y apellido.legal"],
    ["motivo.cambiado", "motivo:Ley de datos personales de Ana Pérez"],
    ["motivo.eliminado", "motivo:"],
    ["referencia.creada", "referencia:título libre.plan"],
    ["referencia.cambiada", "referencia:Plan 2026 (carpeta Calidad)"],
    ["referencia.eliminada", "referencia:"],
  ] as const)("%s rechaza el texto libre (%s)", (accion, objeto) => {
    rechaza({ ...ejemplos[accion], objeto });
  });

  it("ninguna de estas acciones admite el texto en `objetoVersion`, `antes` ni `despues`", () => {
    for (const accion of ["vinculo.creado", "motivo.creado", "referencia.creada"] as const) {
      rechaza({ ...ejemplos[accion], despues: { nota: "texto libre" } });
      rechaza({ ...ejemplos[accion], antes: { titulo: "texto libre" } });
      rechaza({ ...ejemplos[accion], objetoVersion: "texto libre" });
    }
  });
});

describe("el objeto de un riesgo", () => {
  it("acepta el código correlativo y rechaza lo que no es un identificador", () => {
    expect(() => validarEvento({ ...ejemplos["riesgo.creado"], objeto: "riesgo:R-001" })).not.toThrow();
    rechaza({ ...ejemplos["riesgo.creado"], objeto: "riesgo:Pérdida de portátiles" });
    rechaza({ ...ejemplos["riesgo.creado"], objeto: "riesgo:" });
  });
});

describe("el objeto de una acción de tratamiento y de su plan (ADR 038) solo es su código, nunca texto de la empresa", () => {
  it.each([
    ["accion.creada", "accion_tratamiento:R-001.T1"],
    ["accion.cambiada", "accion_tratamiento:R-012.T25"],
    ["accion.estado_cambiado", "accion_tratamiento:R-1000.T3"],
    ["accion.verificada", "accion_tratamiento:R-001.T1"],
    ["plan.devuelto_a_borrador", "plan:R-001"],
    ["plan.aprobado", "plan:R-014"],
  ] as const)("%s acepta su identificador (%s)", (accion, objeto) => {
    expect(() => validarEvento({ ...ejemplos[accion], objeto })).not.toThrow();
  });

  it.each([
    ["accion.creada", "accion_tratamiento:Activar el doble factor"],
    ["accion.creada", "accion_tratamiento:R-001"],
    ["accion.cambiada", "accion_tratamiento:R-001.T"],
    ["accion.estado_cambiado", "accion_tratamiento:A-001.T1"],
    ["accion.verificada", "accion_tratamiento:R-001.T1.x"],
    ["plan.devuelto_a_borrador", "plan:R-001.T1"],
    ["plan.devuelto_a_borrador", "plan:Plan del riesgo"],
    ["plan.aprobado", "plan:R-001.T1"],
  ] as const)("%s rechaza %s", (accion, objeto) => {
    expect(() => validarEvento({ ...ejemplos[accion], objeto })).toThrow();
  });

  it("el estado y la causa son listas cerradas; no hay notas, descripciones ni personas", () => {
    expect(() => validarEvento({ ...ejemplos["accion.estado_cambiado"], despues: { estado: "vencida" } } as never)).toThrow();
    for (const estado of ["pendiente", "en_curso", "hecha", "cancelada"])
      expect(() => validarEvento({ ...ejemplos["accion.estado_cambiado"], despues: { estado } } as never), estado).not.toThrow();
    expect(() => validarEvento({ ...ejemplos["plan.devuelto_a_borrador"], despues: { cambio: "porque sí" } } as never)).toThrow();
    for (const cambio of ["acciones", "decision", "responsable"])
      expect(() => validarEvento({ ...ejemplos["plan.devuelto_a_borrador"], despues: { cambio } } as never), cambio).not.toThrow();
    for (const tipo of ["acta", "correo", "reunion", "otro"])
      expect(() => validarEvento({ ...ejemplos["plan.aprobado"], despues: { constancia_tipo: tipo, misma_persona: false } } as never), tipo).not.toThrow();
    expect(() => validarEvento({ ...ejemplos["plan.aprobado"], despues: { constancia_tipo: "rumor", misma_persona: false } } as never)).toThrow();
    expect(() => validarEvento({ ...ejemplos["plan.aprobado"], despues: { constancia_tipo: "acta", referencia: "Acta 3" } } as never)).toThrow(); // la referencia es texto de la empresa
    for (const clave of ["nota", "descripcion", "responsable_id", "fecha_real"])
      expect(() => validarEvento({ ...ejemplos["accion.cambiada"], despues: { [clave]: "x" } } as never), clave).toThrow();
  });
});

describe("el objeto de un activo (ADR 038) solo es su código o la liga con un riesgo, nunca texto de la empresa", () => {
  it.each([
    ["activo.creado", "activo:A-001"],
    ["activo.cambiado", "activo:A-1000"],
    ["activo.retirado", "activo:A-042"],
    ["activo.ligado", "vinculo:R-001.A-001"],
    ["activo.desligado", "vinculo:R-012.A-007"],
  ] as const)("%s acepta su identificador (%s)", (accion, objeto) => {
    expect(() => validarEvento({ ...ejemplos[accion], objeto })).not.toThrow();
  });

  it.each([
    ["activo.creado", "activo:Base de clientes"],
    ["activo.cambiado", "activo:A-1"],
    ["activo.retirado", "activo:R-001"],
    ["activo.creado", "activo:"],
    ["activo.ligado", "vinculo:Base de clientes.A-001"],
    ["activo.desligado", "vinculo:R-001."],
  ] as const)("%s rechaza %s", (accion, objeto) => {
    expect(() => validarEvento({ ...ejemplos[accion], objeto })).toThrow();
  });

  it("no admite texto libre ni claves en antes/después, ni nombres de personas", () => {
    expect(() => validarEvento({ ...ejemplos["activo.creado"], despues: { nombre: "x" } } as never)).toThrow();
    expect(() => validarEvento({ ...ejemplos["activo.cambiado"], despues: { descripcion: "x" } } as never)).toThrow();
    expect(() => validarEvento({ ...ejemplos["activo.retirado"], motivo: "otro" } as never)).toThrow();
  });
});

describe("el historial de evaluaciones de un riesgo (ADR 038) solo deja su código, el tipo y el motivo, nunca los valores ni la nota", () => {
  it.each(["evaluacion_riesgo:R-001.E1", "evaluacion_riesgo:R-012.E2", "evaluacion_riesgo:R-1000.E1234"])("acepta el objeto %s", (objeto) => {
    expect(() => validarEvento({ ...ejemplos["evaluacion.registrada"], objeto })).not.toThrow();
    expect(() => validarEvento({ ...ejemplos["evaluacion.migrada"], objeto })).not.toThrow();
  });
  it.each(["evaluacion_riesgo:R-001", "evaluacion_riesgo:R-001.E", "evaluacion_riesgo:R-001.E12345", "evaluacion_riesgo:Pérdida.E1", "evaluacion_riesgo:A-001.E1", "evaluacion_riesgo:"])("rechaza el objeto %s", (objeto) => {
    expect(() => validarEvento({ ...ejemplos["evaluacion.registrada"], objeto })).toThrow();
  });
  it("el tipo y el motivo son de listas cerradas; no admite ni valores ni nota", () => {
    expect(() => validarEvento({ ...ejemplos["evaluacion.registrada"], despues: { tipo: "residual" } } as never)).toThrow(); // la residual tiene su propia acción
    expect(() => validarEvento({ ...ejemplos["evaluacion.registrada"], despues: { tipo: "revaluacion", motivo: "porque sí" } } as never)).toThrow();
    for (const clave of ["probabilidad", "impacto", "nota", "nivel", "puntaje"])
      expect(() => validarEvento({ ...ejemplos["evaluacion.registrada"], despues: { [clave]: 3 } } as never), clave).toThrow();
  });
  it("la evaluación migrada la deja el sistema, no una persona, y no lleva datos", () => {
    expect(() => validarEvento({ ...ejemplos["evaluacion.migrada"], actor: { tipo: "usuario", usuarioId: "11111111-1111-4111-8111-111111111111" } } as never)).toThrow();
    expect(() => validarEvento({ ...ejemplos["evaluacion.migrada"], despues: { tipo: "inicial" } } as never)).toThrow();
  });
  it("riesgo.cambiado solo admite banderas de qué campos cambiaron, nunca valores", () => {
    expect(() => validarEvento({ ...ejemplos["riesgo.cambiado"], despues: { escenario_cambiado: true, proxima_revision_cambiada: false, responsable_cambiado: true } })).not.toThrow();
    for (const mala of [{ escenario: "texto" }, { escenario_cambiado: "texto" }, { probabilidad: 3 }, { titulo: "x" }, { responsable: "x" }])
      expect(() => validarEvento({ ...ejemplos["riesgo.cambiado"], despues: mala } as never), JSON.stringify(mala)).toThrow();
  });
});
