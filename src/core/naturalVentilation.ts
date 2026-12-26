/**
 * Проверка естественной вентиляции (фаза 10): располагаемый напор от теплового
 * (стекового) и ветрового давления, расход через приточный и вытяжной проёмы,
 * требуемая эквивалентная площадь проёмов. Чистые функции без React, DOM и БД.
 */

import { type CalcResult, type CalcStep, type NormativeRef, failure, success } from "./result";
import { formatRu } from "./units";
import { NATURAL_VENT_SOURCE } from "../norms/naturalVentilation";

export interface NaturalVentInput {
  systemCode: string;
  name: string;
  /** Высота между центрами приточного и вытяжного проёмов, м. */
  heightM: number;
  indoorTempC: number;
  outdoorTempC: number;
  windSpeedMs: number;
  /** Аэродинамический коэффициент (положительный — ветер помогает тяге), справочно. */
  windCoefficient: number;
  /** Коэффициент расхода μ. */
  dischargeCoefficient: number;
  inletAreaM2: number;
  outletAreaM2: number;
  /** Требуемый расход воздуха, м³/ч. */
  requiredFlowM3h: number;
  /** Сопротивление тракта при требуемом расходе, Па (0 — не учитывать). */
  networkLossPa: number;
}

export interface NaturalVentCheck {
  code: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface NaturalVentResult {
  outdoorDensityKgM3: number;
  indoorDensityKgM3: number;
  meanDensityKgM3: number;
  /** Тепловой (стековый) напор, Па (положительный — тяга вверх). */
  thermalPressurePa: number;
  windPressurePa: number;
  totalPressurePa: number;
  /** Напор, приходящийся на проёмы после вычитания сопротивления тракта, Па. */
  openingPressurePa: number;
  equivalentAreaM2: number;
  flowM3h: number;
  requiredFlowM3h: number;
  flowMarginPercent: number | null;
  requiredEquivalentAreaM2: number | null;
  networkLossPa: number;
  pressureMarginPa: number;
  direction: "up" | "down" | "none";
  meetsRequirements: boolean;
  checks: NaturalVentCheck[];
  steps: CalcStep[];
  warnings: string[];
}

const G = 9.81;
const RHO_353 = 353;

function airDensity(tC: number): number {
  return RHO_353 / (tC + 273.15);
}

function naturalRefs(): NormativeRef[] {
  return [
    {
      document: "СП 60.13330.2020 (с изм. 1–3)",
      edition: "2020, изм. 1–3",
      clause: "естественная вентиляция, воздухообмен",
      status: "needs_check",
    },
    {
      document: "СП 131.13330.2025",
      edition: "2025",
      clause: "расчётные параметры наружного воздуха",
      status: "needs_check",
    },
  ];
}

export function calcNaturalVentilation(input: NaturalVentInput): CalcResult<NaturalVentResult> {
  const unit = "м³/ч";
  const bad = (code: string, message: string) => failure<NaturalVentResult>(code, message, unit);

  if (!Number.isFinite(input.heightM) || input.heightM <= 0) {
    return bad("BAD_HEIGHT", "Высота между проёмами должна быть положительным числом, м.");
  }
  if (!Number.isFinite(input.indoorTempC) || !Number.isFinite(input.outdoorTempC)) {
    return bad("BAD_TEMP", "Температуры воздуха должны быть числами, °C.");
  }
  if (!Number.isFinite(input.windSpeedMs) || input.windSpeedMs < 0) {
    return bad("BAD_WIND", "Скорость ветра должна быть неотрицательным числом, м/с.");
  }
  if (!Number.isFinite(input.windCoefficient)) {
    return bad("BAD_WIND", "Аэродинамический коэффициент должен быть числом.");
  }
  if (!Number.isFinite(input.dischargeCoefficient) || input.dischargeCoefficient <= 0) {
    return bad("BAD_MU", "Коэффициент расхода μ должен быть положительным числом.");
  }
  if (!Number.isFinite(input.inletAreaM2) || input.inletAreaM2 < 0) {
    return bad("BAD_AREA", "Площадь приточного проёма должна быть неотрицательным числом, м².");
  }
  if (!Number.isFinite(input.outletAreaM2) || input.outletAreaM2 < 0) {
    return bad("BAD_AREA", "Площадь вытяжного проёма должна быть неотрицательным числом, м².");
  }
  if (!Number.isFinite(input.requiredFlowM3h) || input.requiredFlowM3h < 0) {
    return bad("BAD_FLOW", "Требуемый расход должен быть неотрицательным числом, м³/ч.");
  }
  if (!Number.isFinite(input.networkLossPa) || input.networkLossPa < 0) {
    return bad("BAD_NETWORK", "Сопротивление тракта должно быть неотрицательным числом, Па.");
  }

  const rhoOut = airDensity(input.outdoorTempC);
  const rhoIn = airDensity(input.indoorTempC);
  const rhoMean = (rhoOut + rhoIn) / 2;

  const thermalPressurePa = G * input.heightM * (rhoOut - rhoIn);
  const windPressurePa = 0.5 * rhoOut * input.windSpeedMs * input.windSpeedMs * input.windCoefficient;
  const totalPressurePa = thermalPressurePa + windPressurePa;
  const absTotal = Math.abs(totalPressurePa);
  const openingPressurePa = Math.max(0, absTotal - input.networkLossPa);

  const inlet = input.inletAreaM2;
  const outlet = input.outletAreaM2;
  const equivalentAreaM2 =
    inlet > 0 && outlet > 0 ? (inlet * outlet) / Math.sqrt(inlet * inlet + outlet * outlet) : 0;

  const flowM3s =
    equivalentAreaM2 > 0 && openingPressurePa > 0
      ? input.dischargeCoefficient * equivalentAreaM2 * Math.sqrt((2 * openingPressurePa) / rhoMean)
      : 0;
  const flowM3h = flowM3s * 3600;

  const requiredEquivalentAreaM2 =
    input.requiredFlowM3h > 0 && openingPressurePa > 0
      ? input.requiredFlowM3h / 3600 / (input.dischargeCoefficient * Math.sqrt((2 * openingPressurePa) / rhoMean))
      : null;

  const flowMarginPercent =
    input.requiredFlowM3h > 0 ? ((flowM3h - input.requiredFlowM3h) / input.requiredFlowM3h) * 100 : null;
  const pressureMarginPa = absTotal - input.networkLossPa;

  const direction: NaturalVentResult["direction"] =
    Math.abs(totalPressurePa) <= 0.05 ? "none" : totalPressurePa > 0 ? "up" : "down";

  const checks: NaturalVentCheck[] = [];
  checks.push({
    code: "direction",
    title: "Направление тяги",
    ok: direction === "up",
    message:
      direction === "up"
        ? "Располагаемый напор положительный — движение воздуха снизу вверх (приток через нижний проём, вытяжка через верхний)."
        : direction === "down"
          ? "Располагаемый напор отрицательный — возможно опрокидывание тяги (движение сверху вниз)."
          : "Располагаемый напор близок к нулю — естественная тяга отсутствует.",
  });
  checks.push({
    code: "flow",
    title: "Расход через проёмы",
    ok: input.requiredFlowM3h <= 0 ? true : flowM3h + 1e-6 >= input.requiredFlowM3h,
    message:
      input.requiredFlowM3h > 0
        ? `Расчётный расход ${formatRu(flowM3h, 0)} м³/ч, требуемый ${formatRu(input.requiredFlowM3h, 0)} м³/ч (запас ${formatRu(flowMarginPercent ?? 0, 0)} %).`
        : "Требуемый расход не задан — проверка расхода не выполняется.",
  });
  if (input.networkLossPa > 0) {
    checks.push({
      code: "pressure",
      title: "Располагаемый напор и сопротивление тракта",
      ok: pressureMarginPa >= -1e-6,
      message: `Располагаемый напор ${formatRu(absTotal, 2)} Па, сопротивление тракта ${formatRu(input.networkLossPa, 2)} Па, запас ${formatRu(pressureMarginPa, 2)} Па.`,
    });
  }
  checks.push({
    code: "area",
    title: "Площадь проёмов",
    ok: requiredEquivalentAreaM2 === null ? equivalentAreaM2 > 0 : equivalentAreaM2 + 1e-9 >= requiredEquivalentAreaM2,
    message:
      requiredEquivalentAreaM2 === null
        ? `Эквивалентная площадь проёмов ${formatRu(equivalentAreaM2, 3)} м².`
        : `Эквивалентная площадь ${formatRu(equivalentAreaM2, 3)} м², требуется не менее ${formatRu(requiredEquivalentAreaM2, 3)} м².`,
  });

  const meetsRequirements = checks.every((c) => c.ok);

  const steps: CalcStep[] = [
    {
      formula: "ρ = 353 / (t + 273,15)",
      substitution: `t_н = ${formatRu(input.outdoorTempC, 1)} °C; t_в = ${formatRu(input.indoorTempC, 1)} °C`,
      result: `ρ_н = ${formatRu(rhoOut, 3)}; ρ_в = ${formatRu(rhoIn, 3)}`,
      unit: "кг/м³",
    },
    {
      formula: "Δp_т = g · h · (ρ_н − ρ_в)",
      substitution: `h = ${formatRu(input.heightM, 2)} м`,
      result: formatRu(thermalPressurePa, 2),
      unit: "Па",
    },
    {
      formula: "Δp_в = 0,5 · ρ_н · v² · C_в",
      substitution: `v = ${formatRu(input.windSpeedMs, 1)} м/с; C_в = ${formatRu(input.windCoefficient, 2)}`,
      result: formatRu(windPressurePa, 2),
      unit: "Па",
    },
    {
      formula: "Δp_расп = Δp_т + Δp_в",
      substitution: `${formatRu(thermalPressurePa, 2)} + ${formatRu(windPressurePa, 2)}`,
      result: formatRu(totalPressurePa, 2),
      unit: "Па",
    },
    {
      formula: "F_экв = (F_пр · F_выт) / √(F_пр² + F_выт²)",
      substitution: `F_пр = ${formatRu(inlet, 2)} м²; F_выт = ${formatRu(outlet, 2)} м²`,
      result: formatRu(equivalentAreaM2, 3),
      unit: "м²",
    },
    {
      formula: "L = 3600 · μ · F_экв · √(2 · Δp_проёмы / ρ_ср)",
      substitution: `μ = ${formatRu(input.dischargeCoefficient, 2)}; Δp_проёмы = ${formatRu(openingPressurePa, 2)} Па; ρ_ср = ${formatRu(rhoMean, 3)} кг/м³`,
      result: formatRu(flowM3h, 0),
      unit: "м³/ч",
    },
  ];

  const warnings = [
    "Расчёт — оценочная проверка тяги по тепловому и ветровому напору; аэродинамические коэффициенты, коэффициент расхода и распределение давлений по фасадам требуют уточнения по СП 60.13330.2020 и проекту.",
    "Сопротивление тракта учитывается как постоянная величина при требуемом расходе; при существенном отклонении расхода уточнить по аэродинамическому расчёту сети.",
  ];

  const value: NaturalVentResult = {
    outdoorDensityKgM3: rhoOut,
    indoorDensityKgM3: rhoIn,
    meanDensityKgM3: rhoMean,
    thermalPressurePa,
    windPressurePa,
    totalPressurePa,
    openingPressurePa,
    equivalentAreaM2,
    flowM3h,
    requiredFlowM3h: input.requiredFlowM3h,
    flowMarginPercent,
    requiredEquivalentAreaM2,
    networkLossPa: input.networkLossPa,
    pressureMarginPa,
    direction,
    meetsRequirements,
    checks,
    steps,
    warnings,
  };

  return success(value, unit, steps, {
    refs: naturalRefs(),
    warnings: warnings.map((message, i) => ({ code: `NATURAL_WARN_${i + 1}`, message })),
    applicability: [NATURAL_VENT_SOURCE],
  });
}
