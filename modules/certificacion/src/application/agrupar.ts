/** Agrupa filas por riesgo, en el orden en que llegan. */
export const porRiesgo = <T extends { readonly riesgoId: string }>(filas: readonly T[]): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const f of filas) m.set(f.riesgoId, [...(m.get(f.riesgoId) ?? []), f]);
  return m;
};
