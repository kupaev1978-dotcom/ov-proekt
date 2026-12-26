/**
 * Влажный воздух и i-d процессы.
 * Все формулы — в СИ: t (°C), d (кг/кг сухого воздуха), h (кДж/кг сухого воздуха),
 * давление (Па), плотность (кг/м³).
 *
 * Источники формул:
 *  - давление насыщения — аппроксимация Болтона (Bolton, 1980), -40…50 °C;
 *  - влагосодержание d = 0,622 · p_п / (p_б − p_п);
 *  - энтальпия h = 1,006·t + d·(2501 + 1,86·t);
 *  - плотность — по парциальным давлениям сухого воздуха и пара.
 */

import { CalcResult, CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export const R_DRY_AIR = 287.058; // Дж/(кг·К)
export const R_VAPOR = 461.52; // Дж/(кг·К)
export const DEFAULT_PRESSURE_PA = 101325;

const CP_DRY = 1.006; // кДж/(кг·К)
const CP_VAPOR = 1.86; // кДж/(кг·К)
const R_LATENT = 2501; // кДж/кг

export interface MoistAirState {
  tC: number;
  dKgKg: number;
}

export interface AirPoint extends MoistAirState {
  /** Относительная влажность, доля 0…1. */
  phi: number;
  /** Энтальпия, кДж/кг сухого воздуха. */
  hKJkg: number;
  /** Плотность влажного воздуха, кг/м³. */
  rhoKgM3: number;
  /** Парциальное давление водяного пара, Па. */
  pvPa: number;
}

/** Давление насыщения водяного пара над водой, Па. Аппроксимация Болтона. */
export function saturationPressurePa(tC: number): number {
  return 611.2 * Math.exp((17.62 * tC) / (243.12 + tC));
}

/** Влагосодержание по температуре и относительной влажности, кг/кг. */
export function humidityRatioFromRH(tC: number, phi: number, pB = DEFAULT_PRESSURE_PA): number {
  const pv = phi * saturationPressurePa(tC);
  return (0.622 * pv) / (pB - pv);
}

/** Относительная влажность по температуре и влагосодержанию, доля. */
export function relativeHumidityFromD(tC: number, dKgKg: number, pB = DEFAULT_PRESSURE_PA): number {
  const pv = (pB * dKgKg) / (0.622 + dKgKg);
  return pv / saturationPressurePa(tC);
}

/** Энтальпия влажного воздуха, кДж/кг сухого воздуха. */
export function enthalpyKJkg(tC: number, dKgKg: number): number {
  return CP_DRY * tC + dKgKg * (R_LATENT + CP_VAPOR * tC);
}

/** Температура по энтальпии и влагосодержанию, °C. */
export function temperatureFromEnthalpy(hKJkg: number, dKgKg: number): number {
  return (hKJkg - R_LATENT * dKgKg) / (CP_DRY + CP_VAPOR * dKgKg);
}

/**
 * Влагосодержание по энтальпии и температуре, кг/кг.
 * Обратная к enthalpyKJkg: d = (h − 1,006·t) / (2501 + 1,86·t).
 */
export function humidityRatioFromTH(hKJkg: number, tC: number): number {
  const d = (hKJkg - CP_DRY * tC) / (R_LATENT + CP_VAPOR * tC);
  return Number.isFinite(d) ? d : 0;
}

/** Плотность влажного воздуха по t и d, кг/м³. */
export function airDensity(tC: number, dKgKg: number, pB = DEFAULT_PRESSURE_PA): number {
  const tK = tC + 273.15;
  const pv = (pB * dKgKg) / (0.622 + dKgKg);
  return (pB - pv) / (R_DRY_AIR * tK) + pv / (R_VAPOR * tK);
}

/** Полное состояние точки влажного воздуха. */
export function airPoint(tC: number, dKgKg: number, pB = DEFAULT_PRESSURE_PA): AirPoint {
  const pvPa = (pB * dKgKg) / (0.622 + dKgKg);
  return {
    tC,
    dKgKg,
    pvPa,
    phi: relativeHumidityFromD(tC, dKgKg, pB),
    hKJkg: enthalpyKJkg(tC, dKgKg),
    rhoKgM3: airDensity(tC, dKgKg, pB),
  };
}

/** Точка по температуре и относительной влажности. */
export function pointFromTRH(tC: number, phi: number, pB = DEFAULT_PRESSURE_PA): AirPoint {
  return airPoint(tC, humidityRatioFromRH(tC, phi, pB), pB);
}

/** Точка по энтальпии и влагосодержанию. */
export function pointFromHD(hKJkg: number, dKgKg: number, pB = DEFAULT_PRESSURE_PA): AirPoint {
  return airPoint(temperatureFromEnthalpy(hKJkg, dKgKg), dKgKg, pB);
}

/** Влагосодержание насыщенного воздуха при температуре, кг/кг. */
export function saturationD(tC: number, pB = DEFAULT_PRESSURE_PA): number {
  const pv = saturationPressurePa(tC);
  return (0.622 * pv) / (pB - pv);
}

/** Температура точки росы по влагосодержанию, °C (бисекция). */
export function dewPointC(dKgKg: number, pB = DEFAULT_PRESSURE_PA): number {
  let lo = -60;
  let hi = 60;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (saturationD(mid, pB) < dKgKg) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function stateSteps(p: AirPoint): CalcStep[] {
  return [
    {
      formula: "d = 0,622 · p_п / (p_б − p_п)",
      substitution: `p_п = ${formatRu(p.pvPa, 1)} Па; p_б = ${formatRu(DEFAULT_PRESSURE_PA, 0)} Па`,
      result: formatRu(p.dKgKg * 1000, 3),
      unit: "г/кг",
    },
    {
      formula: "h = 1,006·t + d·(2501 + 1,86·t)",
      substitution: `1,006·${formatRu(p.tC, 1)} + ${formatRu(p.dKgKg, 5)}·(2501 + 1,86·${formatRu(p.tC, 1)})`,
      result: formatRu(p.hKJkg, 2),
      unit: "кДж/кг",
    },
    {
      formula: "ρ = (p_б − p_п)/(R_с.в·T) + p_п/(R_п·T)",
      substitution: `R_с.в = 287,058; R_п = 461,52; T = ${formatRu(p.tC + 273.15, 2)} К`,
      result: formatRu(p.rhoKgM3, 3),
      unit: "кг/м³",
    },
  ];
}

/** Состояние точки по t и φ. */
export function calcPointFromTRH(tC: number, phi: number, pB = DEFAULT_PRESSURE_PA): CalcResult<AirPoint> {
  if (!Number.isFinite(tC) || !Number.isFinite(phi)) {
    return failure("BAD_INPUT", "Температура и влажность должны быть числами.", "кг/кг");
  }
  if (phi < 0 || phi > 1) {
    return failure("BAD_RH", "Относительная влажность должна быть в пределах 0…100 %.", "кг/кг");
  }
  const p = pointFromTRH(tC, phi, pB);
  return success(p, "кг/кг", stateSteps(p), {
    applicability: ["Аппроксимация Болтона применима при t = −40…50 °C."],
  });
}

/** Состояние точки по h и d. */
export function calcPointFromHD(hKJkg: number, dKgKg: number, pB = DEFAULT_PRESSURE_PA): CalcResult<AirPoint> {
  if (!Number.isFinite(hKJkg) || !Number.isFinite(dKgKg)) {
    return failure("BAD_INPUT", "Энтальпия и влагосодержание должны быть числами.", "кг/кг");
  }
  const p = pointFromHD(hKJkg, dKgKg, pB);
  return success(p, "кг/кг", stateSteps(p), {
    applicability: ["Аппроксимация Болтона применима при t = −40…50 °C."],
  });
}

export interface ProcessResult {
  from: AirPoint;
  to: AirPoint;
  /** Тепловая нагрузка на 1 кг сухого воздуха, кДж/кг (положительная — нагрев). */
  qKJkg: number;
  /** Выделившаяся влага при охлаждении/осушке, кг/кг (положительная — конденсат). */
  condensateKgKg: number;
}

/** Нагрев: d = const. */
export function calcHeating(from: MoistAirState, t2C: number, pB = DEFAULT_PRESSURE_PA): CalcResult<ProcessResult> {
  if (!Number.isFinite(t2C)) return failure("BAD_INPUT", "Конечная температура должна быть числом.", "кДж/кг");
  if (t2C < from.tC) {
    return failure("BAD_PROCESS", "Нагрев: конечная температура ниже начальной.", "кДж/кг");
  }
  const p1 = airPoint(from.tC, from.dKgKg, pB);
  const p2 = airPoint(t2C, from.dKgKg, pB);
  const q = p2.hKJkg - p1.hKJkg;
  return success<ProcessResult>(
    { from: p1, to: p2, qKJkg: q, condensateKgKg: 0 },
    "кДж/кг",
    [
      {
        formula: "d₂ = d₁ = const",
        substitution: `${formatRu(p1.dKgKg * 1000, 3)} г/кг`,
        result: formatRu(p2.dKgKg * 1000, 3),
        unit: "г/кг",
      },
      {
        formula: "h₂ = 1,006·t₂ + d·(2501 + 1,86·t₂)",
        substitution: `t₂ = ${formatRu(t2C, 1)} °C`,
        result: formatRu(p2.hKJkg, 2),
        unit: "кДж/кг",
      },
      {
        formula: "q = h₂ − h₁",
        substitution: `${formatRu(p2.hKJkg, 2)} − ${formatRu(p1.hKJkg, 2)}`,
        result: formatRu(q, 2),
        unit: "кДж/кг",
      },
    ],
  );
}

/** Охлаждение: до точки росы по d = const, далее по φ = 100 % (с конденсацией). */
export function calcCooling(from: MoistAirState, t2C: number, pB = DEFAULT_PRESSURE_PA): CalcResult<ProcessResult> {
  if (!Number.isFinite(t2C)) return failure("BAD_INPUT", "Конечная температура должна быть числом.", "кДж/кг");
  if (t2C > from.tC) {
    return failure("BAD_PROCESS", "Охлаждение: конечная температура выше начальной.", "кДж/кг");
  }
  const p1 = airPoint(from.tC, from.dKgKg, pB);
  const dew = dewPointC(from.dKgKg, pB);
  const dSat2 = saturationD(t2C, pB);
  const condensate = Math.max(0, from.dKgKg - dSat2);
  const d2 = Math.min(from.dKgKg, dSat2);
  const p2 = airPoint(t2C, d2, pB);
  const q = p2.hKJkg - p1.hKJkg;
  const steps: CalcStep[] = [
    {
      formula: "t_росы = f(d₁)",
      substitution: `d₁ = ${formatRu(from.dKgKg * 1000, 3)} г/кг`,
      result: formatRu(dew, 1),
      unit: "°C",
    },
  ];
  if (t2C < dew) {
    steps.push({
      formula: "d₂ = d_нас(t₂); Δd = d₁ − d₂",
      substitution: `t₂ = ${formatRu(t2C, 1)} °C`,
      result: formatRu(condensate * 1000, 3),
      unit: "г/кг (конденсат)",
    });
  } else {
    steps.push({
      formula: "d₂ = d₁ = const (конденсации нет)",
      substitution: `${formatRu(d2 * 1000, 3)} г/кг`,
      result: formatRu(d2 * 1000, 3),
      unit: "г/кг",
    });
  }
  steps.push({
    formula: "q = h₂ − h₁",
    substitution: `${formatRu(p2.hKJkg, 2)} − ${formatRu(p1.hKJkg, 2)}`,
    result: formatRu(q, 2),
    unit: "кДж/кг",
  });
  return success<ProcessResult>({ from: p1, to: p2, qKJkg: q, condensateKgKg: condensate }, "кДж/кг", steps);
}

/**
 * Смешение двух потоков (рециркуляция).
 * share1 — доля первого потока по массе сухого воздуха, 0…1.
 */
export function calcMixing(
  s1: MoistAirState,
  s2: MoistAirState,
  share1: number,
  pB = DEFAULT_PRESSURE_PA,
): CalcResult<ProcessResult> {
  if (!Number.isFinite(share1) || share1 < 0 || share1 > 1) {
    return failure("BAD_SHARE", "Доля смешения должна быть в пределах 0…1.", "кДж/кг");
  }
  const p1 = airPoint(s1.tC, s1.dKgKg, pB);
  const p2 = airPoint(s2.tC, s2.dKgKg, pB);
  const dMix = share1 * s1.dKgKg + (1 - share1) * s2.dKgKg;
  const hMix = share1 * p1.hKJkg + (1 - share1) * p2.hKJkg;
  const tMix = temperatureFromEnthalpy(hMix, dMix);
  const mix = airPoint(tMix, dMix, pB);
  return success<ProcessResult>(
    { from: p1, to: mix, qKJkg: 0, condensateKgKg: 0 },
    "кДж/кг",
    [
      {
        formula: "d_см = G₁·d₁ + G₂·d₂",
        substitution: `${formatRu(share1, 3)}·${formatRu(s1.dKgKg * 1000, 3)} + ${formatRu(1 - share1, 3)}·${formatRu(s2.dKgKg * 1000, 3)}`,
        result: formatRu(dMix * 1000, 3),
        unit: "г/кг",
      },
      {
        formula: "h_см = G₁·h₁ + G₂·h₂",
        substitution: `${formatRu(share1, 3)}·${formatRu(p1.hKJkg, 2)} + ${formatRu(1 - share1, 3)}·${formatRu(p2.hKJkg, 2)}`,
        result: formatRu(hMix, 2),
        unit: "кДж/кг",
      },
      {
        formula: "t_см = (h_см − 2501·d_см)/(1,006 + 1,86·d_см)",
        substitution: `d_см = ${formatRu(dMix, 5)} кг/кг`,
        result: formatRu(tMix, 2),
        unit: "°C",
      },
    ],
    {
      warnings: mix.phi > 1 ? [{ code: "MIX_CONDENSATION", message: "Точка смешения выше насыщения — возможна конденсация." }] : [],
    },
  );
}

/** Увлажнение паром (h_пара ≈ 2501 + 1,86·t_пара, кДж/кг). */
export function calcSteamHumidification(
  from: MoistAirState,
  d2KgKg: number,
  tSteamC = 100,
  pB = DEFAULT_PRESSURE_PA,
): CalcResult<ProcessResult> {
  if (!Number.isFinite(d2KgKg)) return failure("BAD_INPUT", "Влагосодержание должно быть числом.", "кДж/кг");
  if (d2KgKg < from.dKgKg) {
    return failure("BAD_PROCESS", "Увлажнение паром: конечное влагосодержание ниже начального.", "кДж/кг");
  }
  const p1 = airPoint(from.tC, from.dKgKg, pB);
  const hSteam = R_LATENT + CP_VAPOR * tSteamC;
  const h2 = p1.hKJkg + (d2KgKg - from.dKgKg) * hSteam;
  const t2 = temperatureFromEnthalpy(h2, d2KgKg);
  const p2 = airPoint(t2, d2KgKg, pB);
  return success<ProcessResult>(
    { from: p1, to: p2, qKJkg: h2 - p1.hKJkg, condensateKgKg: 0 },
    "кДж/кг",
    [
      {
        formula: "h_пара = 2501 + 1,86·t_пара",
        substitution: `t_пара = ${formatRu(tSteamC, 1)} °C`,
        result: formatRu(hSteam, 1),
        unit: "кДж/кг",
      },
      {
        formula: "h₂ = h₁ + (d₂ − d₁)·h_пара",
        substitution: `Δd = ${formatRu((d2KgKg - from.dKgKg) * 1000, 3)} г/кг`,
        result: formatRu(h2, 2),
        unit: "кДж/кг",
      },
      {
        formula: "t₂ = (h₂ − 2501·d₂)/(1,006 + 1,86·d₂)",
        substitution: `d₂ = ${formatRu(d2KgKg * 1000, 3)} г/кг`,
        result: formatRu(t2, 2),
        unit: "°C",
      },
    ],
    { warnings: p2.phi > 1 ? [{ code: "OVER_SATURATION", message: "Влажность выше 100 % — увлажнение избыточно." }] : [] },
  );
}

/** Увлажнение водой (h_воды ≈ 4,19·t_воды, кДж/кг). */
export function calcWaterHumidification(
  from: MoistAirState,
  d2KgKg: number,
  tWaterC = 20,
  pB = DEFAULT_PRESSURE_PA,
): CalcResult<ProcessResult> {
  if (!Number.isFinite(d2KgKg)) return failure("BAD_INPUT", "Влагосодержание должно быть числом.", "кДж/кг");
  if (d2KgKg < from.dKgKg) {
    return failure("BAD_PROCESS", "Увлажнение водой: конечное влагосодержание ниже начального.", "кДж/кг");
  }
  const p1 = airPoint(from.tC, from.dKgKg, pB);
  const hWater = 4.19 * tWaterC;
  const h2 = p1.hKJkg + (d2KgKg - from.dKgKg) * hWater;
  const t2 = temperatureFromEnthalpy(h2, d2KgKg);
  const p2 = airPoint(t2, d2KgKg, pB);
  return success<ProcessResult>(
    { from: p1, to: p2, qKJkg: h2 - p1.hKJkg, condensateKgKg: 0 },
    "кДж/кг",
    [
      {
        formula: "h_воды = 4,19·t_воды",
        substitution: `t_воды = ${formatRu(tWaterC, 1)} °C`,
        result: formatRu(hWater, 2),
        unit: "кДж/кг",
      },
      {
        formula: "h₂ = h₁ + (d₂ − d₁)·h_воды",
        substitution: `Δd = ${formatRu((d2KgKg - from.dKgKg) * 1000, 3)} г/кг`,
        result: formatRu(h2, 2),
        unit: "кДж/кг",
      },
      {
        formula: "t₂ = (h₂ − 2501·d₂)/(1,006 + 1,86·d₂)",
        substitution: `d₂ = ${formatRu(d2KgKg * 1000, 3)} г/кг`,
        result: formatRu(t2, 2),
        unit: "°C",
      },
    ],
    { warnings: p2.phi > 1 ? [{ code: "OVER_SATURATION", message: "Влажность выше 100 % — увлажнение избыточно." }] : [] },
  );
}

/**
 * Рекуперация: эффективность по температуре или энтальпии, η в долях 0…1.
 * Возвращает состояние приточного воздуха после рекуператора.
 */
export function calcRecovery(
  outdoor: MoistAirState,
  exhaust: MoistAirState,
  efficiency: number,
  mode: "temperature" | "enthalpy" = "temperature",
  pB = DEFAULT_PRESSURE_PA,
): CalcResult<AirPoint> {
  if (!Number.isFinite(efficiency) || efficiency < 0 || efficiency > 1) {
    return failure("BAD_EFFICIENCY", "КПД рекуперации должен быть в пределах 0…1.", "кг/кг");
  }
  const po = airPoint(outdoor.tC, outdoor.dKgKg, pB);
  const pe = airPoint(exhaust.tC, exhaust.dKgKg, pB);
  let t2: number;
  let d2: number;
  if (mode === "temperature") {
    t2 = outdoor.tC + efficiency * (exhaust.tC - outdoor.tC);
    d2 = outdoor.dKgKg;
  } else {
    const h2 = po.hKJkg + efficiency * (pe.hKJkg - po.hKJkg);
    d2 = outdoor.dKgKg + efficiency * (exhaust.dKgKg - outdoor.dKgKg);
    t2 = temperatureFromEnthalpy(h2, d2);
  }
  const p2 = airPoint(t2, d2, pB);
  return success(
    p2,
    "кг/кг",
    [
      {
        formula: mode === "temperature" ? "t₂ = t_н + η·(t_ух − t_н)" : "h₂ = h_н + η·(h_ух − h_н)",
        substitution: `η = ${formatRu(efficiency * 100, 0)} %`,
        result: formatRu(p2.tC, 2),
        unit: "°C",
      },
      {
        formula: "d₂ = d_н + η·(d_ух − d_н)",
        substitution: `${formatRu(d2 * 1000, 3)} г/кг`,
        result: formatRu(p2.dKgKg * 1000, 3),
        unit: "г/кг",
      },
    ],
    {
      warnings:
        mode === "temperature" && p2.phi > 1
          ? [{ code: "RECOVERY_CONDENSATION", message: "После рекуператора влажность выше 100 % — возможна конденсация и обледенение." }]
          : [],
    },
  );
}
