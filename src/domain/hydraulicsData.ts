/**
 * Сохранённые гидравлические расчёты (фаза 11).
 */

import type { HydraulicInput, HydraulicResult, PumpCandidateResult } from "../core/hydraulics";
import type { CalculationRow } from "../db/db";

export interface SavedHydraulicsData {
  input: HydraulicInput;
  result: HydraulicResult;
  selectedPump: PumpCandidateResult | null;
  pumpAlternatives: PumpCandidateResult[];
}

export function parseHydraulicsCalc(row: CalculationRow): SavedHydraulicsData | null {
  try {
    const input = JSON.parse(row.inputJson) as HydraulicInput;
    const parsed = JSON.parse(row.resultJson ?? "{}") as {
      result?: HydraulicResult;
      selectedPump?: PumpCandidateResult | null;
      pumpAlternatives?: PumpCandidateResult[];
    };
    if (!input || !parsed.result) return null;
    return {
      input,
      result: parsed.result,
      selectedPump: parsed.selectedPump ?? null,
      pumpAlternatives: parsed.pumpAlternatives ?? [],
    };
  } catch {
    return null;
  }
}

export function defaultHydraulicsInput(): HydraulicInput {
  return {
    systemCode: "ХС1",
    name: "Система холодоснабжения",
    mode: "cooling",
    totalLoadKw: 100,
    deltaTK: 5,
    materialId: "steel",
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
    fluidTempC: 7,
    suctionPressureKPa: 101.325,
    suctionStaticHeadM: 0,
    suctionLossKPa: 0,
    npshMarginM: 0.5,
    controlValveAuthorityMin: 0.3,
    ringTolerancePercent: 5,
  };
}
