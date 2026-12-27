/**
 * Связь каталогов оборудования с ядром подбора (фаза 5):
 * преобразование позиций каталогов в кандидатов и типы сохранённых подборов.
 */

import type {
  AhuItem,
  CatalogItem,
  CatalogRecord,
  FanItem,
  GrilleItem,
  ChillerItem,
  CoilItem,
  CurtainItem,
  FanCoilItem,
  PumpItem,
  SilencerItem,
  SplitItem,
  ValveItem,
  VrfItem,
} from "../catalog/schema";
import { catalogItemsChecksum } from "../catalog/checksum";
import type { SilencerCandidate } from "../core/acoustics";
import type { CatalogRef } from "../core/catalogRef";
import type { HydraulicValveCandidate, PumpCandidate } from "../core/hydraulics";
import type {
  AhuCandidate,
  AhuCandidateResult,
  FanCandidate,
  FanSelectionCandidateResult,
  GrilleCandidate,
  GrilleCandidateResult,
} from "../core/equipmentSelection";
import type { CoilCandidate } from "../core/coilSelection";
import type {
  ChillerCandidate,
  CurtainCandidate,
  FanCoilCandidate,
  SplitCandidate,
  VrfCandidate,
} from "../core/hvac";
import type { SelectionRow } from "../db/db";

/** Ссылка на каталог и версию для сохранения вместе с подбором. */
export function catalogRefOf(cat: CatalogRecord): CatalogRef {
  return {
    id: cat.id,
    name: cat.name,
    manufacturer: cat.manufacturer,
    version: cat.version,
    date: cat.date,
    source: cat.source,
    sourceUrl: cat.sourceUrl,
    verifiedAt: cat.verifiedAt,
    verificationStatus: cat.verificationStatus,
    checksum: cat.checksum ?? catalogItemsChecksum(cat.items),
    demo: cat.demo,
  };
}

function itemSourceMeta(item: CatalogItem, cat: CatalogRecord) {
  return {
    manufacturer: item.manufacturer ?? cat.manufacturer,
    sourceUrl: item.sourceUrl ?? cat.sourceUrl,
    documentRevision: item.documentRevision ?? cat.version,
    verifiedAt: item.verifiedAt ?? cat.verifiedAt,
    verificationStatus: item.verificationStatus ?? cat.verificationStatus,
  };
}

export function splitCandidatesFromCatalogs(catalogs: CatalogRecord[]): SplitCandidate[] {
  const out: SplitCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "splits") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "split") continue;
      out.push({ ...(raw as SplitItem), catalogName: cat.name, catalogRef: catalogRefOf(cat), ...itemSourceMeta(raw, cat) });
    }
  }
  return out;
}

export function vrfCandidatesFromCatalogs(catalogs: CatalogRecord[]): VrfCandidate[] {
  const out: VrfCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "vrf") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "vrf") continue;
      out.push({ ...(raw as VrfItem), catalogName: cat.name, catalogRef: catalogRefOf(cat), ...itemSourceMeta(raw, cat) });
    }
  }
  return out;
}

export function chillerCandidatesFromCatalogs(catalogs: CatalogRecord[]): ChillerCandidate[] {
  const out: ChillerCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "chillers") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "chiller") continue;
      out.push({ ...(raw as ChillerItem), catalogName: cat.name, catalogRef: catalogRefOf(cat), ...itemSourceMeta(raw, cat) });
    }
  }
  return out;
}

export function fanCoilCandidatesFromCatalogs(catalogs: CatalogRecord[]): FanCoilCandidate[] {
  const out: FanCoilCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "fanCoils") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "fanCoil") continue;
      out.push({ ...(raw as FanCoilItem), catalogName: cat.name, catalogRef: catalogRefOf(cat), ...itemSourceMeta(raw, cat) });
    }
  }
  return out;
}

export function curtainCandidatesFromCatalogs(catalogs: CatalogRecord[]): CurtainCandidate[] {
  const out: CurtainCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "curtains") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "curtain") continue;
      out.push({ ...(raw as CurtainItem), catalogName: cat.name, catalogRef: catalogRefOf(cat), ...itemSourceMeta(raw, cat) });
    }
  }
  return out;
}

export function silencerCandidatesFromCatalogs(catalogs: CatalogRecord[]): SilencerCandidate[] {
  const out: SilencerCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "silencers") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "silencer") continue;
      const s = raw as SilencerItem;
      if (s.noiseReductionDba === undefined && !s.insertionLossDb) continue;
      out.push({
        id: s.id,
        brand: s.brand,
        model: s.model,
        name: s.name,
        shape: s.shape,
        diameterMm: s.diameterMm,
        widthMm: s.widthMm,
        heightMm: s.heightMm,
        lengthMm: s.lengthMm,
        ratedFlowM3h: s.ratedFlowM3h,
        pressureDropPa: s.pressureDropPa,
        noiseReductionDba: s.noiseReductionDba,
        insertionLossDb: s.insertionLossDb,
        maxVelocityMs: s.maxVelocityMs,
        priceRub: s.priceRub,
        source: s.source,
        date: s.date,
        demo: s.demo,
        ...itemSourceMeta(s, cat),
        catalogName: cat.name,
        catalogRef: catalogRefOf(cat),
      });
    }
  }
  return out;
}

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
        soundPowerByOctaveDb: item.soundPowerByOctaveDb,
        maxTempC: item.maxTempC,
        curve: item.curve,
        dimensions: dims.every((v) => v !== undefined) ? `${item.widthMm}×${item.heightMm}×${item.depthMm} мм` : undefined,
        massKg: item.massKg,
        priceRub: item.priceRub,
        source: item.source,
        date: item.date,
        demo: item.demo,
        ...itemSourceMeta(item, cat),
        catalogName: cat.name,
        catalogRef: catalogRefOf(cat),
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
        sections: item.sections.map((s) => ({
          kind: s.kind,
          label: s.label,
          pressureAtRatedPa: s.pressureAtRatedPa,
          note: s.note,
        })),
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
        ...itemSourceMeta(item, cat),
        catalogName: cat.name,
        catalogRef: catalogRefOf(cat),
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
        ...itemSourceMeta(item, cat),
        catalogName: cat.name,
        catalogRef: catalogRefOf(cat),
      });
    }
  }
  return out;
}

export function coilCandidatesFromCatalogs(catalogs: CatalogRecord[]): CoilCandidate[] {
  const out: CoilCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "coils") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "coil") continue;
      const item = raw as CoilItem;
      const dims = [item.widthMm, item.heightMm, item.depthMm];
      out.push({
        id: item.id,
        brand: item.brand,
        model: item.model,
        name: item.name,
        coilKind: item.coilKind,
        medium: item.medium,
        ratedAirflowM3h: item.ratedAirflowM3h,
        airflowMinM3h: item.airflowMinM3h,
        airflowMaxM3h: item.airflowMaxM3h,
        powerKw: item.powerKw,
        faceAreaM2: item.faceAreaM2,
        maxFaceVelocityMs: item.maxFaceVelocityMs,
        airPressureDropPa: item.airPressureDropPa,
        waterFlowM3h: item.waterFlowM3h,
        waterPressureDropKPa: item.waterPressureDropKPa,
        nominalTempHeadK: item.nominalTempHeadK,
        maxAirTempC: item.maxAirTempC,
        dimensions: dims.every((v) => v !== undefined) ? `${item.widthMm}×${item.heightMm}×${item.depthMm} мм` : undefined,
        massKg: item.massKg,
        priceRub: item.priceRub,
        notes: item.notes,
        source: item.source,
        date: item.date,
        demo: item.demo,
        ...itemSourceMeta(item, cat),
        catalogName: cat.name,
        catalogRef: catalogRefOf(cat),
      });
    }
  }
  return out;
}

export function pumpCandidatesFromCatalogs(catalogs: CatalogRecord[]): PumpCandidate[] {
  const out: PumpCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "pumps") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "pump") continue;
      const p = raw as PumpItem;
      out.push({
        id: p.id,
        brand: p.brand,
        model: p.model,
        name: p.name,
        pumpType: p.pumpType,
        flowM3h: p.flowM3h,
        headM: p.headM,
        powerKw: p.powerKw,
        efficiency: p.efficiency,
        maxTempC: p.maxTempC,
        npshRequiredM: p.npshRequiredM,
        curve: p.curve,
        massKg: p.massKg,
        priceRub: p.priceRub,
        source: p.source,
        date: p.date,
        demo: p.demo,
        ...itemSourceMeta(p, cat),
        catalogName: cat.name,
        catalogRef: catalogRefOf(cat),
      });
    }
  }
  return out;
}

export function valveCandidatesFromCatalogs(catalogs: CatalogRecord[]): HydraulicValveCandidate[] {
  const out: HydraulicValveCandidate[] = [];
  for (const cat of catalogs) {
    if (cat.kind !== "valves") continue;
    for (const raw of cat.items) {
      if (raw.kind !== "valve") continue;
      const v = raw as ValveItem;
      if (v.valveType !== "balancingValve" && v.valveType !== "controlValve") continue;
      if (!(typeof v.kvM3h === "number" && v.kvM3h > 0)) continue;
      out.push({
        id: v.id,
        brand: v.brand,
        model: v.model,
        name: v.name,
        valveType: v.valveType,
        diameterMm: v.diameterMm,
        kvM3h: v.kvM3h,
        settingCurve: v.settingCurve,
        settingUnit: v.settingUnit,
        pressureDropPa: v.pressureDropPa,
        maxVelocityMs: v.maxVelocityMs,
        actuator: v.actuator,
        source: v.source,
        date: v.date,
        demo: v.demo,
        ...itemSourceMeta(v, cat),
        catalogName: cat.name,
        catalogRef: catalogRefOf(cat),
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
