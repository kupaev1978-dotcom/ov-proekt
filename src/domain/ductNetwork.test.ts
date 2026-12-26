import { describe, it, expect } from "vitest";
import { calcNetwork, collectDescendantIds, generateNetworkFromSystem, previewSection } from "./ductNetwork";
import { summarizeBuilding } from "./roomCalc";
import { defaultClimate } from "../norms/climate";
import type { DuctNetworkRow, FloorRow, RoomRow } from "../db/db";

const floors: FloorRow[] = [{ id: "f1", buildingId: "b1", number: 1, name: "1 этаж" }];
const rooms: RoomRow[] = [
  {
    id: "r1",
    floorId: "f1",
    number: "101",
    name: "Офис",
    purpose: "office",
    areaM2: 24,
    heightM: 3,
    people: 4,
    supplySystem: "П1",
    exhaustSystem: "В1",
  },
  {
    id: "r2",
    floorId: "f1",
    number: "102",
    name: "Кабинет",
    purpose: "office",
    areaM2: 18,
    heightM: 3,
    people: 2,
    supplySystem: "П1",
    exhaustSystem: "В1",
  },
  {
    id: "r3",
    floorId: "f1",
    number: "103",
    name: "Кухня",
    purpose: "kitchen",
    areaM2: 12,
    heightM: 3,
    supplySystem: "П2",
    exhaustSystem: "В2",
  },
];

const summary = summarizeBuilding(rooms, floors, defaultClimate());

describe("сеть по помещениям системы", () => {
  it("создаёт магистраль и ветви на каждое помещение системы", () => {
    const sections = generateNetworkFromSystem(summary, "П1", "supply");
    expect(sections).toHaveLength(3);
    const main = sections[0]!;
    expect(main.kind).toBe("main");
    expect(main.parentId).toBeNull();
    const branches = sections.slice(1);
    expect(branches.every((b) => b.parentId === main.id)).toBe(true);
    const flowSum = branches.reduce((s, b) => s + b.flowM3h, 0);
    expect(main.flowM3h).toBeCloseTo(flowSum, 0);
    expect(branches.map((b) => b.roomId).sort()).toEqual(["r1", "r2"]);
  });

  it("рассчитанная сеть имеет положительные потери и требуемый напор", () => {
    const sections = generateNetworkFromSystem(summary, "П1", "supply");
    const network: DuctNetworkRow = {
      id: "n1",
      projectId: "p1",
      systemCode: "П1",
      systemKind: "supply",
      sections,
      reservePercent: 10,
      maxMismatchPercent: 10,
      equipmentLossPa: 200,
      updatedAt: "",
    };
    const net = calcNetwork(network);
    expect(net.errors).toEqual([]);
    expect(net.sections).toHaveLength(3);
    expect(net.networkLossPa).toBeGreaterThan(0);
    expect(net.requiredPressurePa).toBeCloseTo((net.networkLossPa + 200) * 1.1, 4);
    const system = summary.systems.find((s) => s.code === "П1" && s.kind === "supply")!;
    expect(net.totalFlowM3h).toBeCloseTo(system.flowM3h, 0);
    expect(net.mismatches).toHaveLength(2);
  });

  it("неизвестная система — пустой список", () => {
    expect(generateNetworkFromSystem(summary, "П9", "supply")).toEqual([]);
  });

  it("предварительный расчёт участка подбирает сечение и даёт скорость", () => {
    const sections = generateNetworkFromSystem(summary, "П1", "supply");
    const r = previewSection(sections[1]!);
    expect(r).not.toBeNull();
    expect(r!.velocityMs).toBeGreaterThan(0);
    expect(r!.sizeLabel).toContain("мм");
  });

  it("collectDescendantIds находит вложенные участки", () => {
    const sections = [
      { id: "a", parentId: null },
      { id: "b", parentId: "a" },
      { id: "c", parentId: "b" },
      { id: "d", parentId: "a" },
    ] as { id: string; parentId: string | null }[];
    const desc = collectDescendantIds(
      sections.map((s) => ({
        ...s,
        name: s.id,
        flowM3h: 0,
        lengthM: 1,
        kind: "branch" as const,
        shape: "round" as const,
        sizing: "auto" as const,
        fittings: [],
      })),
      "a",
    );
    expect([...desc].sort()).toEqual(["b", "c", "d"]);
  });
});
