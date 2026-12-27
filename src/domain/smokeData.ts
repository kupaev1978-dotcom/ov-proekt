/**
 * Чистые данные расчёта дымоудаления: значения по умолчанию и разбор сохранённого расчёта.
 * Не зависит от Dexie — используется в отчёте и тестах.
 */

import type { FanSelectionCandidateResult } from "../core/equipmentSelection";
import type { SmokeFireSourceInput, SmokeInput, SmokeResult } from "../core/smoke";
import type { CalculationRow } from "../db/db";
import { SMOKE_DEFAULTS, SMOKE_SCENARIO_LABELS, type SmokeScenario } from "../norms/smoke";

export interface SavedSmokeData {
  input: SmokeInput;
  result: SmokeResult;
  selectedFan: FanSelectionCandidateResult | null;
  fanAlternatives: FanSelectionCandidateResult[];
}

/** Очаги по умолчанию для многоочагового сценария (расположение демонстрационное, редактируется). */
export function defaultFireSources(fireAreaM2: number = SMOKE_DEFAULTS.fireAreaM2): SmokeFireSourceInput[] {
  return [
    { name: "Очаг 1", xM: 0, yM: 0, fireAreaM2 },
    { name: "Очаг 2", xM: SMOKE_DEFAULTS.multiFireSpacingM, yM: 0, fireAreaM2 },
  ];
}

export function defaultSmokeInput(scenario: SmokeScenario = "room", systemCode = "ДУ1"): SmokeInput {
  return {
    scenario,
    systemCode,
    name: `Дымоудаление: ${SMOKE_SCENARIO_LABELS[scenario].toLowerCase()}`,
    roomAreaM2: SMOKE_DEFAULTS.roomAreaM2,
    roomHeightM: SMOKE_DEFAULTS.roomHeightM,
    smokeFreeHeightM: SMOKE_DEFAULTS.smokeFreeHeightM,
    fireAreaM2: SMOKE_DEFAULTS.fireAreaM2,
    burnRateKgM2s: SMOKE_DEFAULTS.burnRateKgM2s,
    heatOfCombustionKJkg: SMOKE_DEFAULTS.heatOfCombustionKJkg,
    combustionEfficiency: SMOKE_DEFAULTS.combustionEfficiency,
    convectiveShare: SMOKE_DEFAULTS.convectiveShare,
    smokeZoneAreaM2: SMOKE_DEFAULTS.smokeZoneAreaM2,
    ambientTempC: SMOKE_DEFAULTS.ambientTempC,
    buildingType: "public",
    doorAreaM2: SMOKE_DEFAULTS.doorAreaM2,
    doorHeightM: SMOKE_DEFAULTS.doorHeightM,
    corridorLengthM: SMOKE_DEFAULTS.corridorLengthM,
    corridorShape: "straight",
    airChangeRate: SMOKE_DEFAULTS.airChangeRate,
    parkingMethod: "airChange",
    parkingStorage: "maneuver",
    parkingFirePowerKw: SMOKE_DEFAULTS.parkingFirePowerKw,
    parkingUpperTierCarTopM: SMOKE_DEFAULTS.parkingUpperTierCarTopM,
    evacuationPathHeightM: SMOKE_DEFAULTS.evacuationPathHeightM,
    firePlumeMode: scenario === "multi" ? "auto" : undefined,
    fireSources: scenario === "multi" ? defaultFireSources() : undefined,
    valveCount: SMOKE_DEFAULTS.valveCount,
    valveAreaM2: SMOKE_DEFAULTS.valveAreaM2,
    maxValveVelocityMs: SMOKE_DEFAULTS.maxValveVelocityMs,
    floorsOnShaft: SMOKE_DEFAULTS.floorsOnShaft,
    shaftVacuumPa: SMOKE_DEFAULTS.shaftVacuumPa,
    valveLeakageS: SMOKE_DEFAULTS.valveLeakageS,
    shaftWallAreaM2: SMOKE_DEFAULTS.shaftWallAreaM2,
    shaftLeakClass: "B",
    shaftMaxVelocityMs: SMOKE_DEFAULTS.shaftMaxVelocityMs,
    shaftHeightM: SMOKE_DEFAULTS.shaftHeightM,
    shaftRoughnessM: SMOKE_DEFAULTS.shaftRoughnessM,
    shaftLocalZeta: SMOKE_DEFAULTS.shaftLocalZeta,
    networkLossPa: SMOKE_DEFAULTS.networkLossPa,
    fanReservePercent: SMOKE_DEFAULTS.fanReservePercent,
    compensationRatio: SMOKE_DEFAULTS.compensationRatio,
  };
}

export function parseSmokeCalc(row: CalculationRow): SavedSmokeData | null {
  try {
    const input = JSON.parse(row.inputJson) as SmokeInput;
    const parsed = JSON.parse(row.resultJson ?? "{}") as {
      result?: SmokeResult;
      selectedFan?: FanSelectionCandidateResult | null;
      fanAlternatives?: FanSelectionCandidateResult[];
    };
    if (!input || !parsed.result) return null;
    return {
      input,
      result: parsed.result,
      selectedFan: parsed.selectedFan ?? null,
      fanAlternatives: parsed.fanAlternatives ?? [],
    };
  } catch {
    return null;
  }
}
