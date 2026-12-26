/**
 * Сеть воздуховодов проекта (фаза 4): связь расчётного ядра с данными помещений,
 * справочниками и хранением в IndexedDB.
 */

import {
  buildSizeCatalog,
  calcDuctNetwork,
  type DuctSectionData,
  type DuctSize,
  type NetworkResult,
  type SectionResult,
} from "../core/ductNetwork";
import type { DuctNetworkRow } from "../db/db";
import {
  DUCT_ZETA_LIBRARY,
  ROUND_DIAMETERS_MM,
  defaultVelocityLimitMs,
  rectStandardPairs,
} from "../norms/ducts";
import type { BuildingSummary } from "./roomCalc";

/** Единый каталог стандартных типоразмеров (круглые и прямоугольные), отсортирован по площади. */
export const DUCT_SIZE_CATALOG: DuctSize[] = buildSizeCatalog(ROUND_DIAMETERS_MM, rectStandardPairs());

export const NETWORK_DEFAULTS = {
  reservePercent: 10,
  maxMismatchPercent: 10,
  equipmentLossPa: 0,
};

/** Расчёт сети по сохранённой строке. */
export function calcNetwork(network: DuctNetworkRow): NetworkResult {
  return calcDuctNetwork(network.sections, {
    sizes: DUCT_SIZE_CATALOG,
    zetaLibrary: DUCT_ZETA_LIBRARY,
    velocityLimitMainMs: defaultVelocityLimitMs("main"),
    velocityLimitBranchMs: defaultVelocityLimitMs("branch"),
    maxMismatchPercent: network.maxMismatchPercent ?? NETWORK_DEFAULTS.maxMismatchPercent,
    reservePercent: network.reservePercent ?? NETWORK_DEFAULTS.reservePercent,
    equipmentLossPa: network.equipmentLossPa ?? NETWORK_DEFAULTS.equipmentLossPa,
    roughnessM: 0.00015,
  });
}

/** Предварительный расчёт одного участка (для редактора и подсказки подобранного сечения). */
export function previewSection(section: DuctSectionData): SectionResult | null {
  const r = calcDuctNetwork([{ ...section, parentId: null }], {
    sizes: DUCT_SIZE_CATALOG,
    zetaLibrary: DUCT_ZETA_LIBRARY,
    velocityLimitMainMs: defaultVelocityLimitMs("main"),
    velocityLimitBranchMs: defaultVelocityLimitMs("branch"),
    roughnessM: 0.00015,
  });
  return r.sections[0] ?? null;
}

/** Создать сеть по помещениям системы: магистраль + ветви к помещениям. */
export function generateNetworkFromSystem(
  summary: BuildingSummary,
  systemCode: string,
  kind: "supply" | "exhaust",
): DuctSectionData[] {
  const members: { roomId: string; code: string; name: string; flowM3h: number }[] = [];
  for (const { room, result } of summary.rooms) {
    if (!result.ok || !result.value) continue;
    const flow = kind === "supply" ? result.value.supplyM3h : result.value.exhaustM3h;
    if (!(flow > 0)) continue;
    const code = kind === "supply" ? room.supplySystem?.trim() || "П1" : room.exhaustSystem?.trim() || "В1";
    if (code !== systemCode) continue;
    members.push({ roomId: room.id, code, name: `${room.number} · ${room.name}`, flowM3h: flow });
  }
  if (members.length === 0) return [];

  const mainId = crypto.randomUUID();
  const totalFlow = members.reduce((sum, m) => sum + m.flowM3h, 0);
  const sections: DuctSectionData[] = [
    {
      id: mainId,
      name: `Магистраль ${systemCode}`,
      parentId: null,
      flowM3h: Math.round(totalFlow * 10) / 10,
      lengthM: 12,
      kind: "main",
      shape: "round",
      sizing: "auto",
      fittings: [
        { id: "elbow90round", count: 2 },
        { id: "teeStraight", count: members.length },
      ],
    },
  ];

  for (const m of members) {
    sections.push({
      id: crypto.randomUUID(),
      name: `Ветвь ${m.name}`,
      parentId: mainId,
      flowM3h: Math.round(m.flowM3h * 10) / 10,
      lengthM: 6,
      kind: "branch",
      shape: "round",
      sizing: "auto",
      fittings: [
        { id: "teeBranch", count: 1 },
        { id: "elbow90round", count: 2 },
        { id: kind === "supply" ? "supplyGrille" : "exhaustGrille", count: 1 },
      ],
      roomId: m.roomId,
    });
  }

  return sections;
}

/** Все потомки участка (для каскадного удаления и проверки циклов в редакторе). */
export function collectDescendantIds(sections: DuctSectionData[], rootId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const s of sections) {
    if (!s.parentId) continue;
    const arr = children.get(s.parentId) ?? [];
    arr.push(s.id);
    children.set(s.parentId, arr);
  }
  const out = new Set<string>();
  const stack = [...(children.get(rootId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const c of children.get(id) ?? []) stack.push(c);
  }
  return out;
}
