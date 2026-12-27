/**
 * Энергоэффективность проекта: связывает данные систем, сетей, подборов,
 * обработки воздуха и климата с ядром расчёта годового энергопотребления.
 */

import {
  calcEnergyEfficiency,
  DEFAULT_FAN_EFFICIENCY,
  DEFAULT_MOTOR_EFFICIENCY,
  DEFAULT_PRESSURE_FALLBACK_PA,
  type EnergyEfficiencyResult,
  type EnergySystemInput,
} from "../core/energyEfficiency";
import { formatRu } from "../core/units";
import { resolveAirHandling } from "./airTreatment";
import { calcNetwork } from "./ductNetwork";
import { normalizeEnergySettings, readEnergySettings, type ProjectEnergySettings } from "./energySettings";
import { parseSavedSelection } from "./equipment";
import type { ProjectData } from "./projectService";

export interface EnergyEfficiencyAssessment extends EnergyEfficiencyResult {
  settings: ProjectEnergySettings;
  missingData: string[];
  normatives: string[];
  climateCity: string;
}

export const ENERGY_NORMATIVES = [
  "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — требования к вентиляции и энергоэффективности систем (справочно, требует сверки с действующей редакцией и проектом).",
  "СП 50.13330.2024 «Тепловая защита зданий» — энергетические показатели зданий (справочно, требует сверки).",
  "СП 131.13330.2025 «Строительная климатология» — расчётные параметры наружного воздуха; среднемесячная модель — принятое допущение.",
  "Целевые удельные показатели (SFP, годового удельного потребления и КПД рекуперации) — справочные ориентиры, требуют сверки с заданием на энергоэффективность и проектом.",
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function buildEnergyEfficiency(
  data: ProjectData,
  settingsOverride?: ProjectEnergySettings,
): EnergyEfficiencyAssessment {
  const settings = settingsOverride ? normalizeEnergySettings(settingsOverride) : readEnergySettings(data.project);
  const airHandling = resolveAirHandling(data.project);
  const hasRecovery = airHandling.scheme === "recuperation";
  const recoveryEfficiency = hasRecovery ? clamp(airHandling.recoveryEfficiency, 0, 0.95) : 0;
  const parsedSelections = data.selections
    .map((row) => parseSavedSelection(row))
    .filter((sel): sel is NonNullable<ReturnType<typeof parseSavedSelection>> => sel !== null);
  const missingData: string[] = [];

  const systems: EnergySystemInput[] = data.summary.systems.map((sys) => {
    const network = data.networks.find(
      (n) => n.systemCode === sys.code && n.systemKind === sys.kind && n.sections.length > 0,
    );
    const networkPressure = network ? Math.max(0, calcNetwork(network).requiredPressurePa) : 0;
    const fanSel = parsedSelections.find((s) => s.kind === "fan" && s.systemCode === sys.code);
    const ahuSel = parsedSelections.find((s) => s.kind === "ahu" && s.systemCode === sys.code);

    let selectionPressure = 0;
    if (fanSel && fanSel.kind === "fan") {
      selectionPressure = Math.max(
        selectionPressure,
        fanSel.systemPressurePa > 0 ? fanSel.systemPressurePa : fanSel.requiredPressurePa,
      );
    }
    if (ahuSel && ahuSel.kind === "ahu") {
      selectionPressure = Math.max(selectionPressure, ahuSel.requiredPressurePa);
    }

    const pressureSource =
      networkPressure > 0 ? "network" : selectionPressure > 0 ? "selection" : "default";
    const pressurePa =
      pressureSource === "network"
        ? networkPressure
        : pressureSource === "selection"
          ? selectionPressure
          : DEFAULT_PRESSURE_FALLBACK_PA;

    let fanEfficiency = DEFAULT_FAN_EFFICIENCY;
    let fanPowerKw: number | undefined;
    if (fanSel && fanSel.kind === "fan") {
      const working = fanSel.selected.workingEfficiency;
      const peak = fanSel.selected.fan.efficiencyPeak;
      if (typeof working === "number" && Number.isFinite(working) && working > 0.05) {
        fanEfficiency = clamp(working, 0.1, 0.95);
      } else if (typeof peak === "number" && Number.isFinite(peak) && peak > 0.05) {
        fanEfficiency = clamp(peak, 0.1, 0.95);
      }
    } else if (ahuSel && ahuSel.kind === "ahu") {
      const p = ahuSel.selected.ahu.fanPowerKw;
      if (typeof p === "number" && Number.isFinite(p) && p > 0) fanPowerKw = p;
    }

    if (pressureSource === "default") {
      missingData.push(
        `Система ${sys.code} (${sys.kind === "supply" ? "приточная" : "вытяжная"}): нет сети и подобранного вентилятора/установки — напор принят ${formatRu(DEFAULT_PRESSURE_FALLBACK_PA, 0)} Па, КПД вентилятора ${formatRu(DEFAULT_FAN_EFFICIENCY * 100, 0)} %; уточнить по проекту.`,
      );
    }

    return {
      code: sys.code,
      kind: sys.kind,
      flowM3h: Math.max(0, sys.flowM3h),
      pressurePa,
      pressureSource,
      fanEfficiency,
      motorEfficiency: DEFAULT_MOTOR_EFFICIENCY,
      ...(fanPowerKw !== undefined ? { fanPowerKw } : {}),
      hasRecovery: sys.kind === "supply" && hasRecovery,
      recoveryEfficiency: sys.kind === "supply" ? recoveryEfficiency : 0,
    };
  });

  if (systems.length === 0) {
    missingData.push("Системы вентиляции не заданы — годовая оценка электроэнергии не выполнена.");
  }

  const totalAreaM2 = data.rooms.reduce(
    (sum, room) => sum + (Number.isFinite(room.areaM2) ? Math.max(0, room.areaM2) : 0),
    0,
  );

  const result = calcEnergyEfficiency({
    systems,
    tColdC: data.climate.cold.tC,
    tWarmC: data.climate.warm.tC,
    hoursPerDay: settings.hoursPerDay,
    daysPerWeek: settings.daysPerWeek,
    fanLoadFactor: settings.fanLoadFactor,
    motorEfficiency: DEFAULT_MOTOR_EFFICIENCY,
    heatingCop: settings.heatingCop,
    coolingCop: settings.coolingCop,
    indoorTempC: settings.indoorTempC,
    supplyTempC: settings.supplyTempC,
    totalAreaM2,
  });

  return {
    ...result,
    settings,
    missingData,
    normatives: ENERGY_NORMATIVES,
    climateCity: data.climate.city,
    assumptions: [...result.assumptions, ...missingData.map((m) => `Нет данных: ${m}`)],
  };
}
