/**
 * Сохранённые расчёты естественной вентиляции (фаза 10): значения по умолчанию и разбор.
 */

import type { NaturalVentInput, NaturalVentResult } from "../core/naturalVentilation";
import type { CalculationRow } from "../db/db";
import { NATURAL_VENT_DEFAULTS } from "../norms/naturalVentilation";

export interface SavedNaturalData {
  input: NaturalVentInput;
  result: NaturalVentResult;
}

export function defaultNaturalInput(systemCode = "ЕВ1", name = "Естественная вентиляция"): NaturalVentInput {
  return {
    systemCode,
    name,
    heightM: NATURAL_VENT_DEFAULTS.heightM,
    indoorTempC: NATURAL_VENT_DEFAULTS.indoorTempC,
    outdoorTempC: NATURAL_VENT_DEFAULTS.outdoorTempC,
    windSpeedMs: NATURAL_VENT_DEFAULTS.windSpeedMs,
    windCoefficient: NATURAL_VENT_DEFAULTS.windCoefficient,
    dischargeCoefficient: NATURAL_VENT_DEFAULTS.dischargeCoefficient,
    inletAreaM2: NATURAL_VENT_DEFAULTS.inletAreaM2,
    outletAreaM2: NATURAL_VENT_DEFAULTS.outletAreaM2,
    requiredFlowM3h: NATURAL_VENT_DEFAULTS.requiredFlowM3h,
    networkLossPa: NATURAL_VENT_DEFAULTS.networkLossPa,
  };
}

export function parseNaturalCalc(row: CalculationRow): SavedNaturalData | null {
  try {
    const input = JSON.parse(row.inputJson) as NaturalVentInput;
    const parsed = JSON.parse(row.resultJson ?? "{}") as { result?: NaturalVentResult };
    if (!input || !parsed.result) return null;
    return { input, result: parsed.result };
  } catch {
    return null;
  }
}
