/**
 * Сохранённые подборы оборудования кондиционирования (фаза 8): типы, разбор и сводка.
 */

import type {
  ChillerCandidateResult,
  ChillerSelectionInput,
  CurtainCandidateResult,
  CurtainSelectionInput,
  FanCoilCandidateResult,
  FanCoilSelectionInput,
  SplitCandidateResult,
  SplitSelectionInput,
  VrfIndoorAssignment,
  VrfOutdoorResult,
  VrfSelectionInput,
} from "../core/hvac";
import type { SelectionRow } from "../db/db";

export const HVAC_KINDS = ["split", "precision", "multisplit", "vrf", "chiller", "fanCoil", "curtain"] as const;
export type HvacKind = (typeof HVAC_KINDS)[number];

export function isHvacKind(kind: string): kind is HvacKind {
  return (HVAC_KINDS as readonly string[]).includes(kind);
}

export interface SavedSplitSelection {
  kind: "split" | "precision" | "multisplit";
  targetId: string;
  targetLabel: string;
  input: SplitSelectionInput;
  selected: SplitCandidateResult;
  alternatives: SplitCandidateResult[];
}

export interface SavedVrfSelection {
  kind: "vrf";
  input: VrfSelectionInput;
  assignments: VrfIndoorAssignment[];
  selectedOutdoor: VrfOutdoorResult | null;
  alternatives: VrfOutdoorResult[];
}

export interface SavedChillerSelection {
  kind: "chiller";
  input: ChillerSelectionInput;
  selected: ChillerCandidateResult;
  alternatives: ChillerCandidateResult[];
}

export interface SavedFanCoilSelection {
  kind: "fanCoil";
  roomId: string;
  roomLabel: string;
  input: FanCoilSelectionInput;
  selected: FanCoilCandidateResult;
  alternatives: FanCoilCandidateResult[];
}

export interface SavedCurtainSelection {
  kind: "curtain";
  openingLabel: string;
  input: CurtainSelectionInput;
  selected: CurtainCandidateResult;
  alternatives: CurtainCandidateResult[];
}

export type SavedHvacSelection =
  | SavedSplitSelection
  | SavedVrfSelection
  | SavedChillerSelection
  | SavedFanCoilSelection
  | SavedCurtainSelection;

export function parseHvacSelection(row: SelectionRow): SavedHvacSelection | null {
  if (!isHvacKind(row.kind)) return null;
  try {
    const parsed = JSON.parse(row.payloadJson) as SavedHvacSelection;
    if (!parsed || typeof parsed !== "object" || parsed.kind !== row.kind) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface HvacTotals {
  count: number;
  coolingKw: number;
  heatingKw: number;
  electricKw: number;
  airflowM3h: number;
}

/** Сводка по сохранённым подборам оборудования кондиционирования. */
export function summarizeHvacSelections(rows: SelectionRow[]): { items: SavedHvacSelection[]; totals: HvacTotals } {
  const items: SavedHvacSelection[] = [];
  const totals: HvacTotals = { count: 0, coolingKw: 0, heatingKw: 0, electricKw: 0, airflowM3h: 0 };

  for (const row of rows) {
    const parsed = parseHvacSelection(row);
    if (!parsed) continue;
    items.push(parsed);
    totals.count += 1;

    if (parsed.kind === "split" || parsed.kind === "precision" || parsed.kind === "multisplit") {
      const it = parsed.selected.item;
      totals.coolingKw += it.coolingKw;
      totals.heatingKw += it.heatingKw;
      totals.electricKw += it.powerCoolingKw;
      totals.airflowM3h += it.airflowM3h;
    } else if (parsed.kind === "vrf") {
      const out = parsed.selectedOutdoor?.outdoor;
      if (out) {
        totals.coolingKw += out.coolingKw;
        totals.heatingKw += out.heatingKw;
        totals.electricKw += out.powerCoolingKw ?? out.coolingKw / 3.2;
      }
      for (const a of parsed.assignments) {
        if (a.indoor?.airflowM3h) totals.airflowM3h += a.indoor.airflowM3h;
      }
    } else if (parsed.kind === "chiller") {
      const it = parsed.selected.item;
      totals.coolingKw += it.coolingKw;
      totals.heatingKw += it.heatingKw ?? 0;
      totals.electricKw += it.powerCoolingKw;
    } else if (parsed.kind === "fanCoil") {
      const it = parsed.selected.item;
      totals.coolingKw += it.coolingKw;
      totals.heatingKw += it.heatingKw;
      totals.electricKw += it.powerKw ?? 0;
      totals.airflowM3h += it.airflowM3h;
    } else if (parsed.kind === "curtain") {
      const it = parsed.selected.item;
      totals.heatingKw += it.heatingKw;
      totals.electricKw += it.curtainType === "electric" ? it.heatingKw + (it.fanPowerKw ?? 0) : it.fanPowerKw ?? 0;
      totals.airflowM3h += it.airflowM3h;
    }
  }

  return { items, totals };
}
