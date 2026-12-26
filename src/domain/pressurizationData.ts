/**
 * Чистые данные расчёта подпора: значения по умолчанию и разбор сохранённого расчёта.
 * Не зависит от Dexie — используется в отчёте и тестах.
 */

import type { FanSelectionCandidateResult } from "../core/equipmentSelection";
import type { MgnZoneInput, PressurizationInput, PressurizationResult } from "../core/pressurization";
import type { CalculationRow } from "../db/db";
import {
  MGN_DEFAULTS,
  PRESSURE_OBJECT_LABELS,
  PRESSURIZATION_DEFAULTS,
  type PressureObjectType,
} from "../norms/pressurization";

export interface SavedPressurizationData {
  input: PressurizationInput;
  result: PressurizationResult;
  selectedFan: FanSelectionCandidateResult | null;
  fanAlternatives: FanSelectionCandidateResult[];
}

export function defaultMgnZone(): MgnZoneInput {
  return {
    areaM2: MGN_DEFAULTS.areaM2,
    widthM: MGN_DEFAULTS.widthM,
    depthM: MGN_DEFAULTS.depthM,
    places: MGN_DEFAULTS.places,
    companions: MGN_DEFAULTS.companions,
    doorWidthM: MGN_DEFAULTS.doorWidthM,
    nearEvacuationExit: true,
    fireResistanceOk: true,
    autonomyOk: true,
    pressurizationProvided: true,
    smokeRemovalProvided: true,
    communicationOk: true,
    lightingOk: true,
    signageOk: true,
  };
}

export function defaultPressInput(
  objectType: PressureObjectType = "stairwell",
  systemCode = "ПД1",
  opts: { ambientTempC?: number; closedDoorsCount?: number; buildingHeightM?: number } = {},
): PressurizationInput {
  return {
    objectType,
    systemCode,
    name: `Подпор воздуха: ${PRESSURE_OBJECT_LABELS[objectType].toLowerCase()}`,
    targetPressurePa: PRESSURIZATION_DEFAULTS.targetPressurePa,
    minPressurePa: PRESSURIZATION_DEFAULTS.minPressurePa,
    maxPressurePa: PRESSURIZATION_DEFAULTS.maxPressurePa,
    ambientTempC: opts.ambientTempC ?? PRESSURIZATION_DEFAULTS.ambientTempC,
    indoorTempC: PRESSURIZATION_DEFAULTS.indoorTempC,
    buildingHeightM: opts.buildingHeightM ?? PRESSURIZATION_DEFAULTS.buildingHeightM,
    dischargeCoefficient: PRESSURIZATION_DEFAULTS.dischargeCoefficient,
    openDoorsCount: PRESSURIZATION_DEFAULTS.openDoorsCount,
    doorWidthM: PRESSURIZATION_DEFAULTS.doorWidthM,
    doorHeightM: PRESSURIZATION_DEFAULTS.doorHeightM,
    minOpenDoorVelocityMs: PRESSURIZATION_DEFAULTS.minOpenDoorVelocityMs,
    closedDoorsCount: opts.closedDoorsCount ?? PRESSURIZATION_DEFAULTS.closedDoorsCount,
    doorGapMm: PRESSURIZATION_DEFAULTS.doorGapMm,
    thresholdGapMm: PRESSURIZATION_DEFAULTS.thresholdGapMm,
    otherLeakAreaM2: PRESSURIZATION_DEFAULTS.otherLeakAreaM2,
    networkLossPa: PRESSURIZATION_DEFAULTS.networkLossPa,
    reservePercent: PRESSURIZATION_DEFAULTS.reservePercent,
    shaftHeightM: PRESSURIZATION_DEFAULTS.shaftHeightM,
    shaftAreaM2: PRESSURIZATION_DEFAULTS.shaftAreaM2,
    shaftRoughnessM: PRESSURIZATION_DEFAULTS.shaftRoughnessM,
    shaftLocalZeta: PRESSURIZATION_DEFAULTS.shaftLocalZeta,
    reliefValveCapacityM3h: PRESSURIZATION_DEFAULTS.reliefValveCapacityM3h,
    doorCloserForceN: PRESSURIZATION_DEFAULTS.doorCloserForceN,
    maxDoorForceN: PRESSURIZATION_DEFAULTS.maxDoorForceN,
    mgn: objectType === "mgnSafety" ? defaultMgnZone() : undefined,
  };
}

export function parsePressCalc(row: CalculationRow): SavedPressurizationData | null {
  try {
    const input = JSON.parse(row.inputJson) as PressurizationInput;
    const parsed = JSON.parse(row.resultJson ?? "{}") as {
      result?: PressurizationResult;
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
