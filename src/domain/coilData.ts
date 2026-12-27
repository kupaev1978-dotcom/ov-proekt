/**
 * Расчётные параметры для подбора калориферов и охладителей по результатам
 * обработки воздуха (i-d расчёт по периодам года) и сохранённые подборы.
 */

import type { AirPeriod, AirTreatmentResult } from "../core/airHandling";
import type { CoilCandidateResult, CoilKind, CoilMedium, CoilSelectionInput } from "../core/coilSelection";
import type { CalcResult } from "../core/result";
import type { RoomRow, SelectionRow } from "../db/db";
import { AIR_PERIODS, type PeriodResults } from "./airTreatment";

export const COIL_SELECTION_KINDS: CoilKind[] = ["heater", "cooler"];

export function isCoilSelectionKind(kind: string): kind is CoilKind {
  return kind === "heater" || kind === "cooler";
}

export interface CoilRequirement {
  coilKind: CoilKind;
  /** Требуемая мощность по определяющему периоду, кВт. */
  requiredPowerKw: number;
  /** Расчётный расход воздуха через аппарат, м³/ч. */
  requiredAirflowM3h: number;
  /** Требуемый расход теплоносителя/холодоносителя, м³/ч (для водяных аппаратов). */
  requiredWaterFlowM3h: number;
  /** Параметры воздуха из i-d расчёта на входе/выходе определяющего этапа. */
  airInletTC: number;
  airOutletTC: number;
  airInletHKJkg: number;
  airOutletHKJkg: number;
  governingPeriod: AirPeriod;
  stageTitle: string;
}

export interface CoilPeriodLoad {
  period: AirPeriod;
  available: boolean;
  error?: string;
  heatingKw: number;
  coolingKw: number;
}

export interface CoilRequirements {
  roomId: string;
  roomLabel: string;
  airflowM3h: number;
  heating: CoilRequirement | null;
  cooling: CoilRequirement | null;
  periodLoads: CoilPeriodLoad[];
}

function finiteOrZero(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? value : 0;
}

function sumPositiveLoad(stages: AirTreatmentResult["stages"], kind: CoilKind): number {
  let sum = 0;
  for (const s of stages) {
    if (kind === "heater") {
      if ((s.kind === "heater" || s.kind === "reheat") && s.loadW > 0.5) sum += s.loadW / 1000;
    } else if (s.kind === "cooler" && s.loadW < -0.5) {
      sum += -s.loadW / 1000;
    }
  }
  return sum;
}

/**
 * Собрать требования к нагревателю и охладителю по трём периодам года:
 * нагрузки и параметры воздуха берутся из результатов i-d расчёта обработки.
 */
export function computeCoilRequirements(
  room: RoomRow,
  results: PeriodResults,
): CoilRequirements {
  const roomLabel = `${room.number} · ${room.name}`;
  const periodLoads: CoilPeriodLoad[] = [];
  let airflowM3h = 0;
  let heatingBest: CoilRequirement | null = null;
  let coolingBest: CoilRequirement | null = null;

  for (const period of AIR_PERIODS) {
    const res: CalcResult<AirTreatmentResult> | undefined = results[period];
    if (!res || !res.ok || !res.value) {
      periodLoads.push({
        period,
        available: false,
        error: res?.errors[0]?.message ?? "Расчёт обработки воздуха не выполнен.",
        heatingKw: 0,
        coolingKw: 0,
      });
      continue;
    }
    const v = res.value;
    if (!(airflowM3h > 0)) airflowM3h = v.flowM3h;
    const heatingKw = sumPositiveLoad(v.stages, "heater");
    const coolingKw = sumPositiveLoad(v.stages, "cooler");
    periodLoads.push({ period, available: true, heatingKw, coolingKw });

    const heatingStages = v.stages.filter((s) => (s.kind === "heater" || s.kind === "reheat") && s.loadW > 0.5);
    if (heatingStages.length > 0) {
      const totalKw = heatingStages.reduce((sum, s) => sum + s.loadW / 1000, 0);
      const waterFlow = heatingStages.reduce((sum, s) => sum + finiteOrZero(s.mediumFlowM3h), 0);
      const inlet = heatingStages.reduce(
        (acc, s) => ({
          tC: Math.min(acc.tC, s.from.tC),
          hKJkg: Math.min(acc.hKJkg, s.from.hKJkg),
        }),
        { tC: Number.POSITIVE_INFINITY, hKJkg: Number.POSITIVE_INFINITY },
      );
      const outlet = heatingStages.reduce(
        (acc, s) => ({
          tC: Math.max(acc.tC, s.to.tC),
          hKJkg: Math.max(acc.hKJkg, s.to.hKJkg),
        }),
        { tC: Number.NEGATIVE_INFINITY, hKJkg: Number.NEGATIVE_INFINITY },
      );
      const candidate: CoilRequirement = {
        coilKind: "heater",
        requiredPowerKw: totalKw,
        requiredAirflowM3h: v.flowM3h,
        requiredWaterFlowM3h: waterFlow > 0 ? waterFlow : (totalKw / (4.186 * 25)) * 3.6,
        airInletTC: inlet.tC,
        airOutletTC: outlet.tC,
        airInletHKJkg: inlet.hKJkg,
        airOutletHKJkg: outlet.hKJkg,
        governingPeriod: period,
        stageTitle: heatingStages.map((s) => s.title).join("; "),
      };
      if (!heatingBest || candidate.requiredPowerKw > heatingBest.requiredPowerKw + 1e-9) {
        heatingBest = candidate;
      }
    }

    const coolingStages = v.stages.filter((s) => s.kind === "cooler" && s.loadW < -0.5);
    if (coolingStages.length > 0) {
      const totalKw = coolingStages.reduce((sum, s) => sum + -s.loadW / 1000, 0);
      const waterFlow = coolingStages.reduce((sum, s) => sum + finiteOrZero(s.mediumFlowM3h), 0);
      const inlet = coolingStages.reduce(
        (acc, s) => ({
          tC: Math.max(acc.tC, s.from.tC),
          hKJkg: Math.max(acc.hKJkg, s.from.hKJkg),
        }),
        { tC: Number.NEGATIVE_INFINITY, hKJkg: Number.NEGATIVE_INFINITY },
      );
      const outlet = coolingStages.reduce(
        (acc, s) => ({
          tC: Math.min(acc.tC, s.to.tC),
          hKJkg: Math.min(acc.hKJkg, s.to.hKJkg),
        }),
        { tC: Number.POSITIVE_INFINITY, hKJkg: Number.POSITIVE_INFINITY },
      );
      const candidate: CoilRequirement = {
        coilKind: "cooler",
        requiredPowerKw: totalKw,
        requiredAirflowM3h: v.flowM3h,
        requiredWaterFlowM3h: waterFlow > 0 ? waterFlow : (totalKw / (4.186 * 5)) * 3.6,
        airInletTC: inlet.tC,
        airOutletTC: outlet.tC,
        airInletHKJkg: inlet.hKJkg,
        airOutletHKJkg: outlet.hKJkg,
        governingPeriod: period,
        stageTitle: coolingStages.map((s) => s.title).join("; "),
      };
      if (!coolingBest || candidate.requiredPowerKw > coolingBest.requiredPowerKw + 1e-9) {
        coolingBest = candidate;
      }
    }
  }

  return {
    roomId: room.id,
    roomLabel,
    airflowM3h,
    heating: heatingBest,
    cooling: coolingBest,
    periodLoads,
  };
}

export interface SavedCoilSelection {
  kind: CoilKind;
  roomId: string;
  roomLabel: string;
  medium: CoilMedium;
  input: CoilSelectionInput;
  selected: CoilCandidateResult;
  alternatives: CoilCandidateResult[];
  savedAt: string;
}

export function parseSavedCoilSelection(row: SelectionRow): SavedCoilSelection | null {
  if (!isCoilSelectionKind(row.kind)) return null;
  try {
    const parsed = JSON.parse(row.payloadJson) as SavedCoilSelection;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.kind !== row.kind) return null;
    if (!parsed.selected || typeof parsed.selected !== "object" || !parsed.selected.item) return null;
    if (typeof parsed.roomId !== "string" || parsed.roomId === "") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function findSavedCoilSelection(
  selections: SelectionRow[],
  roomId: string,
  kind: CoilKind,
): SavedCoilSelection | null {
  for (const row of selections) {
    if (row.kind !== kind) continue;
    const parsed = parseSavedCoilSelection(row);
    if (parsed && (parsed.roomId === roomId || row.roomId === roomId)) return parsed;
  }
  return null;
}
