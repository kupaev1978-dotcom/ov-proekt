/**
 * Обработка воздуха помещения (фаза 3): связывает нагрузки и воздухообмен
 * с параметрами наружного/внутреннего воздуха и схемой обработки.
 */

import {
  calcAirTreatment,
  type AirPeriod,
  type AirScheme,
  type AirTreatmentResult,
  type HumidificationMode,
  type RecoveryMode,
} from "../core/airHandling";
import { outsideAirPoint } from "../core/climate";
import { pointFromTRH, type AirPoint } from "../core/id";
import { type CalcResult, failure } from "../core/result";
import type { AirHandlingSettings, ProjectRow, RoomRow } from "../db/db";
import type { ClimateParams } from "../norms/climate";
import { getPurposeMicroclimate } from "../norms/microclimate";
import { getPurposeNorm } from "../norms/purposes";
import { calcRoomLoads } from "./loads";
import { calcRoomAir, SUPPLY_DELTA_T_K } from "./roomCalc";

export const DEFAULT_AIR_HANDLING: AirHandlingSettings = {
  scheme: "recuperation",
  recoveryEfficiency: 0.6,
  recoveryMode: "temperature",
  recirculationShare: 0,
  humidification: "steam",
};

export const AIR_PERIODS: AirPeriod[] = ["cold", "warm", "transition"];

export const AIR_PERIOD_LABELS: Record<AirPeriod, string> = {
  cold: "Холодный период",
  warm: "Тёплый период",
  transition: "Переходный период",
};

export const AIR_SCHEME_LABELS: Record<AirScheme, string> = {
  direct: "Прямоточная",
  recirculation: "С рециркуляцией",
  recuperation: "С рекуперацией",
  twoStage: "Двухступенчатая (осушка + догрев)",
};

export const HUMIDIFICATION_LABELS: Record<HumidificationMode, string> = {
  none: "Без увлажнения",
  steam: "Паром",
  water: "Водой",
};

export const RECOVERY_MODE_LABELS: Record<RecoveryMode, string> = {
  temperature: "По температуре",
  enthalpy: "По энтальпии",
};

/** Переходный период: принято +8 °C и φ = 70 % (граница отопительного сезона). */
export const TRANSITION_T_C = 8;
export const TRANSITION_RH = 0.7;

export function resolveAirHandling(project: Pick<ProjectRow, "airHandling">): AirHandlingSettings {
  const s = project.airHandling;
  if (!s) return DEFAULT_AIR_HANDLING;
  return {
    scheme: s.scheme ?? DEFAULT_AIR_HANDLING.scheme,
    recoveryEfficiency: Number.isFinite(s.recoveryEfficiency) ? s.recoveryEfficiency : DEFAULT_AIR_HANDLING.recoveryEfficiency,
    recoveryMode: s.recoveryMode ?? DEFAULT_AIR_HANDLING.recoveryMode,
    recirculationShare: Number.isFinite(s.recirculationShare) ? s.recirculationShare : DEFAULT_AIR_HANDLING.recirculationShare,
    humidification: s.humidification ?? DEFAULT_AIR_HANDLING.humidification,
  };
}

export interface PeriodAirParams {
  indoor: AirPoint;
  outdoor: AirPoint;
  /** Типовая температура приточного воздуха, °C. */
  supplyTC: number;
  /** Температура внутреннего воздуха, °C. */
  indoorTC: number;
}

/** Параметры наружного и внутреннего воздуха для периода. */
export function airParamsForPeriod(room: RoomRow, climate: ClimateParams, period: AirPeriod): PeriodAirParams {
  const micro = getPurposeMicroclimate(room.purpose);
  const pB = climate.pressurePa ?? 101325;
  const indoorTC = period === "warm" ? micro.tWarmC : micro.tColdC;
  const indoor = pointFromTRH(indoorTC, micro.rhPercent / 100, pB);
  let outdoor: AirPoint;
  if (period === "cold") outdoor = outsideAirPoint(climate.cold, pB);
  else if (period === "warm") outdoor = outsideAirPoint(climate.warm, pB);
  else outdoor = pointFromTRH(TRANSITION_T_C, TRANSITION_RH, pB);
  const supplyTC = period === "warm" ? micro.tWarmC - SUPPLY_DELTA_T_K : micro.tColdC;
  return { indoor, outdoor, supplyTC, indoorTC };
}

/** Расчёт обработки приточного воздуха помещения за один период. */
export function calcRoomAirTreatment(
  room: RoomRow,
  climate: ClimateParams,
  settings: AirHandlingSettings,
  period: AirPeriod,
): CalcResult<AirTreatmentResult> {
  const airRes = calcRoomAir(room, climate);
  if (!airRes.ok || !airRes.value) {
    return failure("NO_AIR", "Не удалось рассчитать воздухообмен помещения.", "Вт");
  }
  const flowM3h = airRes.value.supplyM3h;
  if (!(flowM3h > 0)) {
    return failure("NO_SUPPLY", "Помещение не имеет приточного расхода — обработка воздуха не рассчитывается.", "Вт");
  }
  const loadsRes = calcRoomLoads(room, climate);
  if (!loadsRes.ok || !loadsRes.value) {
    return failure("NO_LOADS", "Не удалось рассчитать нагрузки помещения.", "Вт");
  }
  const params = airParamsForPeriod(room, climate, period);
  const norm = getPurposeNorm(room.purpose);
  const pB = climate.pressurePa ?? 101325;

  // Массовый расход притового воздуха при ρ = 1,2 кг/м³ (как в ядре обработки).
  const G = (flowM3h / 3600) * 1.2;
  const W = loadsRes.value.moistureKgS;
  let supplyD = params.indoor.dKgKg - W / G;
  if (supplyD < 0) supplyD = 0;

  const minOutdoorM3h = (norm.normPerPersonM3h?.value ?? 0) * (room.people ?? 0);

  return calcAirTreatment({
    period,
    scheme: settings.scheme,
    flowM3h,
    outdoor: { tC: params.outdoor.tC, dKgKg: params.outdoor.dKgKg },
    indoor: { tC: params.indoor.tC, dKgKg: params.indoor.dKgKg },
    supplyTC: params.supplyTC,
    supplyDKgKg: supplyD,
    recirculationShare: settings.recirculationShare,
    recoveryEfficiency: settings.recoveryEfficiency,
    recoveryMode: settings.recoveryMode,
    humidification: settings.humidification,
    pressurePa: pB,
    minOutdoorM3h,
  });
}

export type PeriodResults = Record<AirPeriod, CalcResult<AirTreatmentResult>>;

/** Расчёт всех трёх периодов для помещения. */
export function calcRoomAirTreatmentAll(
  room: RoomRow,
  climate: ClimateParams,
  settings: AirHandlingSettings,
): PeriodResults {
  return {
    cold: calcRoomAirTreatment(room, climate, settings, "cold"),
    warm: calcRoomAirTreatment(room, climate, settings, "warm"),
    transition: calcRoomAirTreatment(room, climate, settings, "transition"),
  };
}

/** Краткие подписи этапов для схемы i-d. */
export const STAGE_SHORT_LABELS: Record<string, string> = {
  recovery: "Рекуп.",
  mixing: "Смесь",
  heater: "Нагрев",
  cooler: "Охл.",
  humidifier: "Увлажн.",
  reheat: "Догрев",
};
