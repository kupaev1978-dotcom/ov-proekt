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

/** Справочные требования к авторитету регулирующего клапана (отношение Δp клапана к потерям регулируемого контура). */
export const VALVE_AUTHORITY_LIMITS = {
  controlMin: 0.3,
  controlTarget: 0.5,
  status: "needs_check" as const,
  source:
    "Справочные рекомендации по выбору регулирующих клапанов (авторитет не менее 0,3; оптимум около 0,5); сверить с методиками производителей и СП 60.13330.2020",
};

/** Справочная допустимая невязка увязки ветвей и колец, %. */
export const RING_BALANCING_LIMITS = {
  tolerancePercent: 5,
  status: "needs_check" as const,
  source: HYDRAULICS_SOURCE,
};

/** Справочные параметры для проверки кавитации насоса. */
export const NPSH_DEFAULTS = {
  atmosphericPressureKPa: 101.325,
  safetyMarginM: 0.5,
  status: "needs_check" as const,
  source:
    "Справочные рекомендации по кавитационному запасу насосов; давление насыщенных паров — по коэффициентам Антуана; сверить с паспортами насосов и СП 60.13330.2020",
};

/** Коэффициенты Антуана для давления насыщенных паров воды (1…100 °C), P в мм рт. ст. */
export const WATER_VAPOR_ANTOINE = {
  a: 8.07131,
  b: 1730.63,
  c: 233.426,
  tMinC: 1,
  tMaxC: 100,
  status: "needs_check" as const,
  source: "Справочная зависимость давления насыщенных паров воды (коэффициенты Антуана, 1…100 °C)",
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
  fluidTempCoolingC: 7,
  npshMarginM: NPSH_DEFAULTS.safetyMarginM,
  suctionPressureKPa: NPSH_DEFAULTS.atmosphericPressureKPa,
  suctionStaticHeadM: 0,
  suctionLossKPa: 0,
  controlValveAuthorityMin: VALVE_AUTHORITY_LIMITS.controlMin,
  controlValveAuthorityTarget: VALVE_AUTHORITY_LIMITS.controlTarget,
  ringTolerancePercent: RING_BALANCING_LIMITS.tolerancePercent,
  pumpCount: 1,
};
