/**
 * Теплопотери помещения: трансмиссионные через ограждающие конструкции и инфильтрация.
 * СИ: площадь м², сопротивление м²·К/Вт, температуры °C, мощность Вт, расход м³/ч.
 *
 * Q = (A / R) · Δt · n · (1 + β) — по каждому элементу ограждения.
 * Q_инф = (L / 3600) · ρ · c · Δt
 */

import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export type EnvelopeKind = "wall" | "window" | "roof" | "floor" | "door";

export type Orientation = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

export const ENVELOPE_KIND_LABELS: Record<EnvelopeKind, string> = {
  wall: "Наружная стена",
  window: "Окно / витраж",
  roof: "Покрытие",
  floor: "Перекрытие / пол",
  door: "Наружная дверь",
};

export const ORIENTATION_LABELS: Record<Orientation, string> = {
  N: "Север",
  NE: "Северо-восток",
  E: "Восток",
  SE: "Юго-восток",
  S: "Юг",
  SW: "Юго-запад",
  W: "Запад",
  NW: "Северо-запад",
};

export interface EnvelopeElement {
  kind: EnvelopeKind;
  /** Площадь, м². */
  areaM2: number;
  /** Сопротивление теплопередаче, м²·К/Вт. */
  rM2KW: number;
  /** Коэффициент n (покрытия, полы, перекрытия над холодными помещениями). */
  correction?: number;
  /** Надбавка β (ориентация, неучтённые потери), доля. */
  addition?: number;
  /** Ориентация — для солнечных поступлений через остекление. */
  orientation?: Orientation;
}

export interface HeatLossInput {
  /** Температура внутреннего воздуха, °C. */
  tInternalC: number;
  /** Расчётная температура наружного воздуха, °C. */
  tOutsideC: number;
  elements: EnvelopeElement[];
  /** Расход инфильтрующегося воздуха, м³/ч. */
  infiltrationM3h?: number;
  rhoKgM3?: number;
  cpKJkgK?: number;
}

export interface ElementLoss {
  kind: EnvelopeKind;
  areaM2: number;
  rM2KW: number;
  correction: number;
  addition: number;
  qW: number;
}

export interface HeatLossResult {
  deltaTK: number;
  elements: ElementLoss[];
  transmissionW: number;
  infiltrationW: number;
  totalW: number;
}

const DEFAULT_RHO = 1.2;
const DEFAULT_CP = 1.005;

export function calcHeatLoss(input: HeatLossInput): CalcResult<HeatLossResult> {
  if (!Number.isFinite(input.tInternalC) || !Number.isFinite(input.tOutsideC)) {
    return failure("BAD_T", "Температуры должны быть числами.", "Вт");
  }
  const dt = input.tInternalC - input.tOutsideC;
  const warnings: { code: string; message: string }[] = [];
  if (dt <= 0) {
    warnings.push({
      code: "NO_DELTA_T",
      message: "Температура помещения не выше наружной — теплопотери приняты нулевыми.",
    });
  }

  const elements: ElementLoss[] = [];
  let transmission = 0;
  let skipped = 0;

  for (const el of input.elements) {
    if (!Number.isFinite(el.areaM2) || el.areaM2 <= 0) {
      skipped++;
      continue;
    }
    if (!Number.isFinite(el.rM2KW) || el.rM2KW <= 0) {
      skipped++;
      continue;
    }
    const n = el.correction !== undefined && Number.isFinite(el.correction) ? el.correction : 1;
    const beta = el.addition !== undefined && Number.isFinite(el.addition) ? el.addition : 0;
    const q = dt > 0 ? (el.areaM2 / el.rM2KW) * dt * n * (1 + beta) : 0;
    transmission += q;
    elements.push({ kind: el.kind, areaM2: el.areaM2, rM2KW: el.rM2KW, correction: n, addition: beta, qW: q });
  }

  if (skipped > 0) {
    warnings.push({
      code: "ENVELOPE_SKIPPED",
      message: `Элементов ограждений пропущено (нулевая площадь или R): ${skipped}.`,
    });
  }

  const rho = input.rhoKgM3 ?? DEFAULT_RHO;
  const cp = input.cpKJkgK ?? DEFAULT_CP;
  const infFlow = input.infiltrationM3h ?? 0;
  const infiltration = dt > 0 && infFlow > 0 ? (infFlow / 3600) * rho * cp * 1000 * dt : 0;
  const total = transmission + infiltration;

  const steps: CalcStep[] = [
    {
      formula: "Δ t = t_в − t_н",
      substitution: `${formatRu(input.tInternalC, 1)} − (${formatRu(input.tOutsideC, 1)})`,
      result: formatRu(dt, 1),
      unit: "К",
    },
    {
      formula: "Q_пр = Σ (A/R) · Δt · n · (1 + β)",
      substitution: `${elements.length} элем.; A/R = ${formatRu(
        elements.reduce((s, e) => s + e.areaM2 / e.rM2KW, 0),
        2,
      )} Вт/К`,
      result: formatRu(transmission, 1),
      unit: "Вт",
    },
    {
      formula: "Q_инф = (L/3600) · ρ · c · Δt",
      substitution: `${formatRu(infFlow, 1)} м³/ч · ${formatRu(rho, 3)} кг/м³ · ${formatRu(cp, 3)} кДж/(кг·К) · ${formatRu(dt, 1)} К`,
      result: formatRu(infiltration, 1),
      unit: "Вт",
    },
    {
      formula: "Q_тп = Q_пр + Q_инф",
      substitution: `${formatRu(transmission, 1)} + ${formatRu(infiltration, 1)}`,
      result: formatRu(total, 1),
      unit: "Вт",
    },
  ];

  return success<HeatLossResult>(
    { deltaTK: dt, elements, transmissionW: transmission, infiltrationW: infiltration, totalW: total },
    "Вт",
    steps,
    {
      warnings,
      applicability: [
        "Стационарный расчёт при расчётной температуре наружного воздуха (параметры Б).",
        "Сопротивление теплопередаче и коэффициент n задаются по СП 50.13330 и СП 60.13330.",
      ],
    },
  );
}

export interface VentilationHeatInput {
  /** Расход приточного воздуха, м³/ч. */
  flowM3h: number;
  tInC: number;
  tOutC: number;
  rhoKgM3?: number;
  cpKJkgK?: number;
}

export interface VentilationHeatResult {
  qW: number;
}

/** Тепловая мощность на нагрев приточного воздуха (холодный период). */
export function calcVentilationHeatLoad(input: VentilationHeatInput): CalcResult<VentilationHeatResult> {
  if (!Number.isFinite(input.flowM3h) || input.flowM3h < 0) {
    return failure("BAD_FLOW", "Расход воздуха должен быть неотрицательным числом.", "Вт");
  }
  const rho = input.rhoKgM3 ?? 1.2;
  const cp = input.cpKJkgK ?? 1.005;
  const dt = input.tInC - input.tOutC;
  const qW = dt > 0 ? (input.flowM3h / 3600) * rho * cp * 1000 * dt : 0;
  return success<VentilationHeatResult>({ qW }, "Вт", [
    {
      formula: "Q_вент = (L/3600) · ρ · c · (t_в − t_н)",
      substitution: `${formatRu(input.flowM3h, 0)} м³/ч · ${formatRu(rho, 3)} кг/м³ · ${formatRu(cp, 3)} кДж/(кг·К) · ${formatRu(dt, 1)} К`,
      result: formatRu(qW, 1),
      unit: "Вт",
    },
  ]);
}
