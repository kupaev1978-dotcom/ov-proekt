/**
 * Справочные данные для гидравлического расчёта систем тепло- и холодоснабжения (фаза 11).
 * Значения требуют сверки с СП 124.13330.2012 (с изм. 1–3), СП 60.13330.2020 (с изм. 1–3) и сортаментами труб.
 * Ранее в ссылках ошибочно указывался СП 84.13330.2016 («Трамвайные пути»).
 */

export type PipeMaterialId = "steel" | "copper" | "ppr" | "pex";

export interface PipeMaterial {
  id: PipeMaterialId;
  label: string;
  roughnessMm: number;
  status: "needs_check";
  source: string;
}

export const HYDRAULICS_SOURCE =
  "СП 124.13330.2012 (с изм. 1–3), СП 60.13330.2020 (с изм. 1–3), сортаменты труб — справочные значения, сверить с актуальными редакциями и проектом";

export const PIPE_MATERIALS: PipeMaterial[] = [
  { id: "steel", label: "Сталь", roughnessMm: 0.1, status: "needs_check", source: HYDRAULICS_SOURCE },
  { id: "copper", label: "Медь", roughnessMm: 0.01, status: "needs_check", source: HYDRAULICS_SOURCE },
  { id: "ppr", label: "Полипропилен", roughnessMm: 0.01, status: "needs_check", source: HYDRAULICS_SOURCE },
  { id: "pex", label: "PEX / PE-X", roughnessMm: 0.007, status: "needs_check", source: HYDRAULICS_SOURCE },
];

export function getPipeMaterial(id: PipeMaterialId): PipeMaterial {
  return PIPE_MATERIALS.find((m) => m.id === id) ?? PIPE_MATERIALS[0]!;
}

/** Справочные предельные скорости воды в трубах, м/с. */
export const PIPE_VELOCITY_LIMITS = {
  mainMs: 2.0,
  branchMs: 1.5,
  status: "needs_check" as const,
  source: HYDRAULICS_SOURCE,
};

/** Свойства воды при 20 °C (справочно). */
export const WATER_PROPERTIES = {
  densityKgM3: 998,
  specificHeatKJkgK: 4.186,
  kinematicViscosityM2s: 1.004e-6,
  tempC: 20,
  status: "needs_check" as const,
  source: HYDRAULICS_SOURCE,
};

export const HYDRAULICS_DEFAULTS = {
  mode: "cooling" as const,
  totalLoadKw: 100,
  deltaTK: 5,
  materialId: "steel" as PipeMaterialId,
  mainLengthM: 30,
  mainDiameterMm: 65,
  mainFittingsZeta: 5,
  branchCount: 2,
  branchLengthM: 10,
  branchDiameterMm: 50,
  branchFittingsZeta: 4,
  terminalLossKPa: 25,
  chillerLossKPa: 40,
  reservePercent: 10,
  motorReserve: 1.15,
  fluidTempC: 70,
  pumpCount: 1,
};
