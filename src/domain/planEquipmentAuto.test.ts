import { describe, it, expect } from "vitest";
import type { RoomRow, SelectionRow } from "../db/db";
import { DEMO_CATALOGS } from "../catalog/demo";
import { evaluateGrille } from "../core/equipmentSelection";
import { grilleCandidatesFromCatalogs, type SavedGrilleSelection } from "./equipment";
import { distanceToPolygonEdges, placementVertices, pointInPolygon } from "./floorPlan";
import { isValidPlanEquipment } from "./planEquipment";
import { autoPlaceAirDistributors } from "./planEquipmentAuto";
import { summarizeBuilding } from "./roomCalc";
import { buildReportDocument } from "./reportModel";
import { makeTestProjectData } from "./testFixture";
import { buildProjectDxf } from "../io/dxf";

function makePlanData() {
  const base = makeTestProjectData();
  const floor = {
    ...base.floors[0]!,
    planImage: "data:image/png;base64,AAAA",
    planWidthPx: 400,
    planHeightPx: 300,
    planPxPerM: 20,
  };
  const rooms: RoomRow[] = [
    {
      ...base.rooms[0]!,
      id: "r1",
      number: "101",
      name: "Офис",
      purpose: "office" as const,
      areaM2: 100,
      heightM: 3,
      supplySystem: "П1",
      exhaustSystem: "В1",
      planPlacement: { kind: "rect" as const, points: [{ x: 0, y: 0 }, { x: 200, y: 200 }] },
    },
    {
      id: "r2",
      floorId: floor.id,
      number: "102",
      name: "Коридор без разметки",
      purpose: "corridor" as const,
      areaM2: 20,
      heightM: 3,
      supplySystem: "П1",
      exhaustSystem: "В1",
    },
  ];
  const summary = summarizeBuilding(rooms, [floor], base.climate);
  return { ...base, floors: [floor], rooms, summary };
}

describe("автоматическая расстановка воздухораспределителей на плане", () => {
  it("рассчитывает количество и размещает решётки/диффузоры внутри контура с отступом от стен", () => {
    const data = makePlanData();
    const candidates = grilleCandidatesFromCatalogs(DEMO_CATALOGS);
    const smallestSupply = candidates
      .filter((c) => c.grilleType === "supplyGrille")
      .sort((a, b) => a.freeAreaM2 - b.freeAreaM2)[0]!;
    const result = autoPlaceAirDistributors(data, {
      floorId: "f1",
      side: "supply",
      fallbackCandidates: candidates,
      preferredCandidateId: smallestSupply.id,
      wallOffsetM: 0.5,
    });
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.every((it) => it.roomId === "r1" && it.systemCode === "П1")).toBe(true);
    expect(result.items.every((it) => it.kind === "grille" || it.kind === "diffuser")).toBe(true);
    expect(result.items.every((it) => isValidPlanEquipment({ ...it, id: "x" }))).toBe(true);
    const room1 = data.rooms.find((r) => r.id === "r1")!;
    const polygon = placementVertices(room1.planPlacement!);
    const offsetPx = 0.5 * 20;
    for (const item of result.items) {
      expect(pointInPolygon(item, polygon)).toBe(true);
      expect(distanceToPolygonEdges(item, polygon)).toBeGreaterThanOrEqual(offsetPx - 0.2);
    }
    const expected = evaluateGrille(smallestSupply, {
      flowM3h: data.summary.rooms.find((r) => r.room.id === "r1")!.result.value!.supplyM3h,
    });
    expect(result.items.length).toBe(expected.count);
    expect(result.items[0]?.label).toContain(smallestSupply.model);
    const success = result.rooms.find((r) => r.roomId === "r1" && r.side === "supply");
    expect(success?.ok).toBe(true);
    expect(success?.placed).toBe(expected.count);
    // Помещение без разметки получает понятное пояснение.
    expect(result.issues.some((i) => i.includes("102") && i.includes("разметка"))).toBe(true);
    expect(result.processedRoomIds).toEqual(["r1"]);
  });

  it("использует сохранённый подбор типоразмера и не размещает оборудование без расхода", () => {
    const data = makePlanData();
    const candidate = grilleCandidatesFromCatalogs(DEMO_CATALOGS).find(
      (c) => c.grilleType === "supplyGrille" && c.freeAreaM2 >= 0.02,
    )!;
    const flow = data.summary.rooms.find((r) => r.room.id === "r1")!.result.value!.supplyM3h;
    const evaluated = evaluateGrille(candidate, { flowM3h: flow });
    const payload: SavedGrilleSelection = {
      kind: "grille",
      roomId: "r1",
      roomLabel: "101 · Офис",
      side: "supply",
      flowM3h: flow,
      selected: evaluated,
      alternatives: [],
    };
    const sel: SelectionRow = {
      id: "p1:grille:r1:supply",
      projectId: "p1",
      kind: "grille",
      roomId: "r1",
      createdAt: "2026-01-01T00:00:00.000Z",
      payloadJson: JSON.stringify(payload),
    };
    const withSelection = { ...data, selections: [sel] };
    const res = autoPlaceAirDistributors(withSelection, {
      floorId: "f1",
      side: "supply",
      fallbackCandidates: grilleCandidatesFromCatalogs(DEMO_CATALOGS),
      wallOffsetM: 0.5,
    });
    expect(res.items.length).toBe(evaluated.count);
    expect(res.items[0]?.label).toContain(candidate.model);

    const noFlowRooms = [
      {
        ...data.rooms[0]!,
        id: "r3",
        number: "103",
        name: "Санузел",
        purpose: "bathroom" as const,
        areaM2: 5,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        planPlacement: { kind: "rect" as const, points: [{ x: 0, y: 0 }, { x: 100, y: 100 }] },
      },
    ];
    const noSupplySummary = summarizeBuilding(noFlowRooms, data.floors, data.climate);
    const noFlowRes = autoPlaceAirDistributors(
      { ...data, rooms: noFlowRooms, summary: noSupplySummary, selections: [] },
      { floorId: "f1", side: "supply", fallbackCandidates: grilleCandidatesFromCatalogs(DEMO_CATALOGS) },
    );
    expect(noFlowRes.items).toHaveLength(0);
    expect(noFlowRes.issues.some((i) => i.includes("103") && i.includes("расход"))).toBe(true);
  });

  it("расставляет приток и вытяжку без совпадения точек и учитывает расстановку в DXF и отчёте", () => {
    const data = makePlanData();
    const candidates = grilleCandidatesFromCatalogs(DEMO_CATALOGS);
    const result = autoPlaceAirDistributors(data, {
      floorId: "f1",
      side: "both",
      fallbackCandidates: candidates,
      maxVelocityMs: 3,
      wallOffsetM: 0.5,
    });
    const supply = result.items.filter((it) => it.systemCode === "П1");
    const exhaust = result.items.filter((it) => it.systemCode === "В1");
    expect(supply.length).toBeGreaterThan(0);
    expect(exhaust.length).toBeGreaterThan(0);
    const supplyPoints = new Set(supply.map((it) => `${it.x},${it.y}`));
    expect(exhaust.every((it) => !supplyPoints.has(`${it.x},${it.y}`))).toBe(true);

    const withEquipment = {
      ...data,
      floors: [
        {
          ...data.floors[0]!,
          planEquipment: result.items.map((it, i) => ({ ...it, id: `auto-${i}` })),
        },
      ],
    };
    const dxf = buildProjectDxf(withEquipment);
    expect(dxf).toContain("\n2\nEQUIPMENT\n");
    expect(dxf).toContain((result.items[0]!.label ?? "").replace(/×/g, "x"));
    const model = buildReportDocument(withEquipment);
    const tables = model.blocks.filter((b) => b.kind === "table");
    expect(
      tables.some(
        (b) =>
          b.kind === "table" &&
          b.rows.some((r) => r.cells.includes("Тип") && r.cells.includes("Марка / подпись")) &&
          b.rows.some((r) => r.cells.includes("П1") || r.cells.includes("В1")),
      ),
    ).toBe(true);
    const headings = model.blocks
      .filter((b) => b.kind === "heading")
      .map((b) => (b.kind === "heading" ? b.text : ""));
    expect(headings).toContain("Оборудование на планах этажей");
    const figures = model.blocks.filter((b) => b.kind === "figure");
    expect(figures.some((f) => f.kind === "figure" && f.svg !== undefined && f.svg.includes("П1"))).toBe(true);
  });
});
