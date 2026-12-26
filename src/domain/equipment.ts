/**
 * Связь каталогов оборудования с ядром подбора (фаза 5):
 * преобразование позиций каталогов в кандидатов и типы сохранённых подборов.
 */

import type { AhuItem, CatalogRecord, FanItem, GrilleItem } from "../catalog/schema";
import type {
  AhuCandidate,
  AhuCandidateResult,
  FanCandidate,
  FanSelectionCandidateResult,
  GrilleCandidate,
  GrilleCandidateResult,
} from "../core/equipmentSelection";
import type { SelectionRow } from "../db/db";

export function fanCandidatesFromCatalogs(catalogs: CatalogRecord[]): FanCandidate[] {
  const out: FanCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "fans") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "fan") continue;
      const item = raw as FanItem;
      const dims = [item.widthMm, item.heightMm, item.depthMm];
      out.push({
        id: item.id,
        brand: item.brand,
        model: item.model,
        name: item.name,
        fanType: item.fanType,
        execution: item.execution,
        flowMinM3h: item.flowMinM3h,
        flowMaxM3h: item.flowMaxM3h,
        pressureMaxPa: item.pressureMaxPa,
        efficiencyPeak: item.efficiencyPeak,
        rpm: item.rpm,
        motorPowerKw: item.motorPowerKw,
        voltageV: item.voltageV,
        currentA: item.currentA,
        noiseDba: item.noiseDba,
        maxTempC: item.maxTempC,
        curve: item.curve,
        dimensions: dims.every((v) => v !== undefined) ? `${item.widthMm}×${item.heightMm}×${item.depthMm} мм` : undefined,
        massKg: item.massKg,
        priceRub: item.priceRub,
        source: item.source,
        date: item.date,
        demo: item.demo,
        catalogName: cat.name,
      });
    }
  }
  return out;
}

export function ahuCandidatesFromCatalogs(catalogs: CatalogRecord[]): AhuCandidate[] {
  const out: AhuCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "ahus") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "ahu") continue;
      const item = raw as AhuItem;
      const dims = [item.widthMm, item.heightMm, item.lengthMm];
      out.push({
        id: item.id,
        brand: item.brand,
        model: item.model,
        name: item.name,
        ratedFlowM3h: item.ratedFlowM3h,
        flowMinM3h: item.flowMinM3h,
        flowMaxM3h: item.flowMaxM3h,
        maxPressurePa: item.maxPressurePa,
        faceAreaM2: item.faceAreaM2,
        maxSectionVelocityMs: item.maxSectionVelocityMs,
        sections: item.sections.map((s) => ({ kind: s.kind, label: s.label, pressureAtRatedPa: s.pressureAtRatedPa })),
        fanPowerKw: item.fanPowerKw,
        heatingPowerKw: item.heatingPowerKw,
        coolingPowerKw: item.coolingPowerKw,
        recoveryEfficiency: item.recoveryEfficiency,
        dimensions: dims.every((v) => v !== undefined) ? `${item.widthMm}×${item.heightMm}×${item.lengthMm} мм` : undefined,
        massKg: item.massKg,
        priceRub: item.priceRub,
        source: item.source,
        date: item.date,
        demo: item.demo,
        catalogName: cat.name,
      });
    }
  }
  return out;
}

export function grilleCandidatesFromCatalogs(catalogs: CatalogRecord[]): GrilleCandidate[] {
  const out: GrilleCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "grilles") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "grille") continue;
      const item = raw as GrilleItem;
      out.push({
        id: item.id,
        brand: item.brand,
        model: item.model,
        name: item.name,
        grilleType: item.grilleType,
        widthMm: item.widthMm,
        heightMm: item.heightMm,
        freeAreaM2: item.freeAreaM2,
        ratedFlowM3h: item.ratedFlowM3h,
        pressureDropPa: item.pressureDropPa,
        maxVelocityMs: item.maxVelocityMs,
        noiseDba: item.noiseDba,
        throwM: item.throwM,
        material: item.material,
        priceRub: item.priceRub,
        source: item.source,
        date: item.date,
        demo: item.demo,
        catalogName: cat.name,
      });
    }
  }
  return out;
}

// --- Сохранённые подборы -------------------------------------------------------

export interface SavedFanSelection {
  kind: "fan";
  systemCode: string;
  requiredFlowM3h: number;
  requiredPressurePa: number;
  systemPressurePa: number;
  optionsNote?: string;
  selected: FanSelectionCandidateResult;
  alternatives: FanSelectionCandidateResult[];
}

export interface SavedAhuSelection {
  kind: "ahu";
  systemCode: string;
  requiredFlowM3h: number;
  requiredPressurePa: number;
  sectionKinds: string[];
  selected: AhuCandidateResult;
  alternatives: AhuCandidateResult[];
}

export interface SavedGrilleSelection {
  kind: "grille";
  roomId: string;
  roomLabel: string;
  side: "supply" | "exhaust";
  flowM3h: number;
  selected: GrilleCandidateResult;
  alternatives: GrilleCandidateResult[];
}

export type SavedSelection = SavedFanSelection | SavedAhuSelection | SavedGrilleSelection;

export function parseSavedSelection(row: SelectionRow): SavedSelection | null {
  try {
    const parsed = JSON.parse(row.payloadJson) as SavedSelection;
    if (!parsed || (parsed.kind !== "fan" && parsed.kind !== "ahu" && parsed.kind !== "grille")) return null;
    return parsed;
  } catch {
    return null;
  }
}
