/**
 * Наружный климат: параметры А (тёплый период) и Б (холодный период).
 * На входе — температура (°C) и энтальпия (кДж/кг) по СП 131.13330;
 * на выходе — полное состояние точки влажного воздуха (d, φ, ρ).
 */

import { airPoint, DEFAULT_PRESSURE_PA, humidityRatioFromTH, type AirPoint } from "./id";
import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export interface OutsideAirParams {
  /** Температура, °C. */
  tC: number;
  /** Энтальпия, кДж/кг. */
  hKJkg: number;
  /** Скорость ветра, м/с. */
  windMs?: number;
}

export interface OutsideClimate {
  /** Параметры Б холодного периода. */
  cold: OutsideAirParams;
  /** Параметры А тёплого периода. */
  warm: OutsideAirParams;
  /** Барометрическое давление, Па. */
  pressurePa?: number;
}

export interface OutsideAirPoints {
  cold: AirPoint;
  warm: AirPoint;
  pressurePa: number;
}

/** Точка влажного воздуха по температуре и энтальпии. */
export function outsideAirPoint(params: OutsideAirParams, pressurePa = DEFAULT_PRESSURE_PA): AirPoint {
  const raw = humidityRatioFromTH(params.hKJkg, params.tC);
  const d = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  return airPoint(params.tC, d, pressurePa);
}

export function calcOutsideAir(climate: OutsideClimate): CalcResult<OutsideAirPoints> {
  if (!Number.isFinite(climate.cold.tC) || !Number.isFinite(climate.cold.hKJkg)) {
    return failure("BAD_CLIMATE", "Параметры холодного периода должны быть числами.", "кг/кг");
  }
  if (!Number.isFinite(climate.warm.tC) || !Number.isFinite(climate.warm.hKJkg)) {
    return failure("BAD_CLIMATE", "Параметры тёплого периода должны быть числами.", "кг/кг");
  }
  const pressurePa = climate.pressurePa ?? DEFAULT_PRESSURE_PA;
  const cold = outsideAirPoint(climate.cold, pressurePa);
  const warm = outsideAirPoint(climate.warm, pressurePa);

  const steps: CalcStep[] = [
    {
      formula: "d = (h − 1,006·t) / (2501 + 1,86·t)  [холодный период, Б]",
      substitution: `h = ${formatRu(climate.cold.hKJkg, 2)} кДж/кг; t = ${formatRu(climate.cold.tC, 1)} °C`,
      result: formatRu(cold.dKgKg * 1000, 3),
      unit: "г/кг",
    },
    {
      formula: "φ = p_п / p_нас(t)  [холодный период, Б]",
      substitution: `p_п = ${formatRu(cold.pvPa, 1)} Па`,
      result: formatRu(cold.phi * 100, 1),
      unit: "%",
    },
    {
      formula: "d = (h − 1,006·t) / (2501 + 1,86·t)  [тёплый период, А]",
      substitution: `h = ${formatRu(climate.warm.hKJkg, 2)} кДж/кг; t = ${formatRu(climate.warm.tC, 1)} °C`,
      result: formatRu(warm.dKgKg * 1000, 3),
      unit: "г/кг",
    },
    {
      formula: "φ = p_п / p_нас(t)  [тёплый период, А]",
      substitution: `p_п = ${formatRu(warm.pvPa, 1)} Па`,
      result: formatRu(warm.phi * 100, 1),
      unit: "%",
    },
  ];

  const warnings: { code: string; message: string }[] = [];
  if (cold.phi > 1) {
    warnings.push({
      code: "COLD_OVER_SATURATION",
      message: "Параметры холодного периода дают φ > 100 % — проверить энтальпию и температуру по СП 131.13330.",
    });
  }
  if (warm.phi > 1) {
    warnings.push({
      code: "WARM_OVER_SATURATION",
      message: "Параметры тёплого периода дают φ > 100 % — проверить энтальпию и температуру по СП 131.13330.",
    });
  }

  return success<OutsideAirPoints>({ cold, warm, pressurePa }, "кг/кг", steps, {
    warnings,
    applicability: [
      "Параметры А и Б принимаются по СП 131.13330.2025 (раздел 16, таблицы 5.1 и 6.1).",
      "Энтальпия задаётся или рассчитывается по i-d-диаграмме при температуре и относительной влажности воздуха в 15 ч; влагосодержание из неё восстанавливается по формуле влажного воздуха.",
    ],
  });
}
