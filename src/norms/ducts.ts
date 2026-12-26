/**
 * Справочник по воздуховодам и фасонным частям (фаза 4).
 * Все значения имеют статус «требует сверки»: они справочные и подлежат
 * проверке по актуальной редакции СП 60.13330.2020 и справочникам по аэродинамике.
 */

import type { NormativeValue } from "../core/normative";

const SOURCE =
  "Справочное значение; сверить со справочником по аэродинамике и СП 60.13330.2020 (с изм. 1–3) — табличных значений СП 60 для этих величин не установлено";
const DATE = "2026-12-26";

function nv(value: number, unit: string, document = "СП 60.13330.2020 (с изм. 1–3)"): NormativeValue<number> {
  return {
    value,
    unit,
    document,
    edition: "2020, изм. 1–3",
    clause: "п. 7.4.1; справочное значение",
    status: "needs_check",
    source: SOURCE,
    date: DATE,
  };
}

export interface DuctMaterial {
  id: string;
  label: string;
  /** Эквивалентная шероховатость, м. */
  roughnessM: number;
  status: "needs_check";
  source: string;
}

export const DUCT_MATERIALS: DuctMaterial[] = [
  { id: "galvanized", label: "Сталь оцинкованная", roughnessM: 0.00015, status: "needs_check", source: SOURCE },
  { id: "steel", label: "Сталь чёрная", roughnessM: 0.0001, status: "needs_check", source: SOURCE },
  { id: "stainless", label: "Нержавеющая сталь", roughnessM: 0.00005, status: "needs_check", source: SOURCE },
  { id: "plastic", label: "Пластик", roughnessM: 0.00001, status: "needs_check", source: SOURCE },
];

/** Стандартный ряд диаметров круглых воздуховодов, мм (справочно). */
export const ROUND_DIAMETERS_MM: number[] = [
  100, 125, 160, 200, 250, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1120, 1250, 1400, 1600, 1800, 2000, 2240, 2500,
];

/**
 * Сортамент воздуховодов: толщина стали по максимальному размеру сечения, мм.
 * Значения ориентировочные (справочно), требуют сверки с сортаментом производителя и ГОСТ.
 */
export interface DuctSteelThicknessRow {
  maxDimensionMm: number;
  thicknessMm: number;
  status: "needs_check";
  source: string;
}

export const DUCT_SORTAMENT_SOURCE =
  "ГОСТ 14918, СП 60.13330.2020 (с изм. 1–3) — ориентировочная таблица толщин; сверить с сортаментом производителя и проектом";

export const DUCT_STEEL_THICKNESS_BY_SIZE: DuctSteelThicknessRow[] = [
  { maxDimensionMm: 250, thicknessMm: 0.5, status: "needs_check", source: DUCT_SORTAMENT_SOURCE },
  { maxDimensionMm: 1000, thicknessMm: 0.7, status: "needs_check", source: DUCT_SORTAMENT_SOURCE },
  { maxDimensionMm: 2000, thicknessMm: 0.9, status: "needs_check", source: DUCT_SORTAMENT_SOURCE },
  { maxDimensionMm: Number.POSITIVE_INFINITY, thicknessMm: 1.0, status: "needs_check", source: DUCT_SORTAMENT_SOURCE },
];

export function ductSteelThicknessMm(maxDimensionMm: number): number {
  const row = DUCT_STEEL_THICKNESS_BY_SIZE.find((r) => maxDimensionMm <= r.maxDimensionMm);
  return row?.thicknessMm ?? 1.0;
}

/** Стандартные стороны прямоугольных воздуховодов, мм (справочно). */
export const RECT_SIDE_STEPS_MM: number[] = [100, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000];

/** Пары сторон прямоугольных воздуховодов: b ≤ a, отношение сторон не более 4. */
export function rectStandardPairs(): { widthMm: number; heightMm: number }[] {
  const out: { widthMm: number; heightMm: number }[] = [];
  for (const w of RECT_SIDE_STEPS_MM) {
    for (const h of RECT_SIDE_STEPS_MM) {
      if (h > w) continue;
      if (w / h > 4) continue;
      out.push({ widthMm: w, heightMm: h });
    }
  }
  return out;
}

export interface DuctFitting {
  id: string;
  label: string;
  /** Типовой коэффициент местного сопротивления ζ. */
  zeta: number;
  status: "needs_check";
  source: string;
  note?: string;
}

export const DUCT_FITTINGS: DuctFitting[] = [
  { id: "elbow90round", label: "Отвод 90° круглый (R ≈ 1d)", zeta: 0.2, status: "needs_check", source: SOURCE },
  { id: "elbow90rect", label: "Отвод 90° прямоугольный", zeta: 0.3, status: "needs_check", source: SOURCE },
  { id: "elbow45round", label: "Отвод 45° круглый", zeta: 0.1, status: "needs_check", source: SOURCE },
  { id: "teeStraight", label: "Тройник на проход", zeta: 0.3, status: "needs_check", source: SOURCE },
  { id: "teeBranch", label: "Тройник на ответвление", zeta: 1.0, status: "needs_check", source: SOURCE },
  { id: "transition", label: "Переход (диффузор/конфузор)", zeta: 0.15, status: "needs_check", source: SOURCE },
  { id: "supplyGrille", label: "Решётка приточная", zeta: 1.5, status: "needs_check", source: SOURCE },
  { id: "exhaustGrille", label: "Решётка вытяжная", zeta: 1.5, status: "needs_check", source: SOURCE },
  { id: "diffuser", label: "Диффузор потолочный", zeta: 1.0, status: "needs_check", source: SOURCE },
  { id: "airValve", label: "Клапан воздушный", zeta: 0.2, status: "needs_check", source: SOURCE },
  { id: "checkValve", label: "Клапан обратный", zeta: 0.5, status: "needs_check", source: SOURCE },
  { id: "fireDamper", label: "Клапан противопожарный", zeta: 0.3, status: "needs_check", source: SOURCE },
  { id: "flexConnector", label: "Гибкая вставка", zeta: 0.2, status: "needs_check", source: SOURCE },
  { id: "silencer", label: "Шумоглушитель (местное сопротивление)", zeta: 0.5, status: "needs_check", source: SOURCE },
];

export const DUCT_ZETA_LIBRARY: Record<string, number> = Object.fromEntries(
  DUCT_FITTINGS.map((f) => [f.id, f.zeta]),
);

export interface DuctVelocityLimit {
  kind: "main" | "branch";
  label: string;
  limit: NormativeValue<number>;
}

export const DUCT_VELOCITY_LIMITS: DuctVelocityLimit[] = [
  {
    kind: "main",
    label: "Магистраль общеобменной вентиляции",
    limit: nv(8, "м/с"),
  },
  {
    kind: "branch",
    label: "Ответвление",
    limit: nv(5, "м/с"),
  },
];

export function defaultVelocityLimitMs(kind: "main" | "branch"): number {
  return DUCT_VELOCITY_LIMITS.find((l) => l.kind === kind)?.limit.value ?? (kind === "main" ? 8 : 5);
}

/** Справочные значения потерь давления в оборудовании установки, Па (для графы «потери в оборудовании»). */
export interface EquipmentLossPreset {
  id: string;
  label: string;
  pressurePa: number;
  status: "needs_check";
  source: string;
}

export const EQUIPMENT_LOSS_PRESETS: EquipmentLossPreset[] = [
  { id: "filter", label: "Фильтр (начальное/конечное сопротивление — по каталогу)", pressurePa: 150, status: "needs_check", source: SOURCE },
  { id: "heater", label: "Калорифер", pressurePa: 80, status: "needs_check", source: SOURCE },
  { id: "cooler", label: "Охладитель", pressurePa: 120, status: "needs_check", source: SOURCE },
  { id: "silencer", label: "Шумоглушитель установки", pressurePa: 50, status: "needs_check", source: SOURCE },
  { id: "valve", label: "Клапан и прочие элементы установки", pressurePa: 50, status: "needs_check", source: SOURCE },
];
