/**
 * Аэродинамика шахты (фаза 11): потери давления в шахте дымоудаления или подпора
 * по длине и в местных сопротивлениях с учётом температуры и плотности воздуха.
 */

import { calcDuctSection } from "./aerodynamics";
import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export interface ShaftLossInput {
  heightM: number;
  areaM2: number;
  flowM3h: number;
  tempC: number;
  roughnessM?: number;
  localZeta?: number;
}

export interface ShaftLossResult {
  densityKgM3: number;
  equivalentDiameterM: number;
  velocityMs: number;
  reynolds: number;
  lambda: number;
  dynamicPa: number;
  frictionPa: number;
  localPa: number;
  totalPa: number;
  steps: CalcStep[];
}

export function calcShaftLoss(input: ShaftLossInput): CalcResult<ShaftLossResult> {
  const unit = "Па";
  if (!Number.isFinite(input.heightM) || input.heightM < 0) {
    return failure("BAD_HEIGHT", "Высота шахты должна быть неотрицательным числом, м.", unit);
  }
  if (!Number.isFinite(input.areaM2) || input.areaM2 <= 0) {
    return failure("BAD_AREA", "Площадь сечения шахты должна быть положительной, м².", unit);
  }
  if (!Number.isFinite(input.flowM3h) || input.flowM3h < 0) {
    return failure("BAD_FLOW", "Расход шахты должен быть неотрицательным числом, м³/ч.", unit);
  }
  if (!Number.isFinite(input.tempC) || input.tempC <= -273) {
    return failure("BAD_TEMP", "Температура воздуха должна быть выше абсолютного нуля, °C.", unit);
  }
  const density = 353 / (input.tempC + 273.15);
  const equivalentDiameterM = Math.sqrt((4 * input.areaM2) / Math.PI);
  const flowM3s = input.flowM3h / 3600;
  const section = calcDuctSection({
    flowM3s,
    lengthM: input.heightM,
    diameterM: equivalentDiameterM,
    roughnessM: input.roughnessM ?? 0.00015,
    sumZeta: input.localZeta ?? 1.5,
    rhoKgM3: density,
  });
  if (!section.ok || !section.value) {
    return failure("SHAFT_CALC", section.errors[0]?.message ?? "Не удалось выполнить расчёт шахты.", unit);
  }
  const s = section.value;
  const steps: CalcStep[] = [
    {
      formula: "ρ = 353 / (t + 273,15); d_экв = √(4·F_ш/π)",
      substitution: `t = ${formatRu(input.tempC, 1)} °C; F_ш = ${formatRu(input.areaM2, 3)} м²`,
      result: `ρ = ${formatRu(density, 3)} кг/м³; d_экв = ${formatRu(equivalentDiameterM, 3)} м`,
      unit: "",
    },
    {
      formula: "Δp_шахты = λ·(H/d)·ρv²/2 + Σζ·ρv²/2",
      substitution: `H = ${formatRu(input.heightM, 1)} м; v = ${formatRu(s.velocityMs, 2)} м/с; λ = ${formatRu(s.lambda, 4)}; Σζ = ${formatRu(input.localZeta ?? 1.5, 1)}`,
      result: formatRu(s.totalPa, 1),
      unit: "Па",
    },
  ];
  const value: ShaftLossResult = {
    densityKgM3: density,
    equivalentDiameterM,
    velocityMs: s.velocityMs,
    reynolds: s.reynolds,
    lambda: s.lambda,
    dynamicPa: s.dynamicPressurePa,
    frictionPa: s.frictionPa,
    localPa: s.localPa,
    totalPa: s.totalPa,
    steps,
  };
  return success(value, unit, steps, {
    warnings: [
      {
        code: "SHAFT_ESTIMATE",
        message: "Потери в шахте оценены по эквивалентному круглому сечению и суммарному ζ; уточнить по конструкции шахты и СП 7.13130.2013.",
      },
    ],
  });
}
