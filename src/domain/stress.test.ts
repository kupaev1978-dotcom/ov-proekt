import { describe, it, expect } from "vitest";
import type { FloorRow, RoomRow } from "../db/db";
import { defaultClimate } from "../norms/climate";
import { buildWorkbookSheets } from "./projectExport";
import { buildSnapshot, canonicalJson, computeSnapshotMetrics, diffSnapshots, getMetrics } from "./projectSnapshot";
import { summarizeBuilding } from "./roomCalc";
import { makeTestProjectData } from "./testFixture";

describe("стресс-тест больших проектов", () => {
  const FLOORS = 12;
  const PER_FLOOR = 100;
  const climate = defaultClimate();
  const floors: FloorRow[] = Array.from({ length: FLOORS }, (_v, i) => ({
    id: `f${i + 1}`,
    buildingId: "b1",
    number: i + 1,
    name: `${i + 1} этаж`,
  }));
  const purposes = ["office", "meeting", "corridor", "bathroom", "warehouse", "trading"] as const;
  const rooms: RoomRow[] = [];
  for (let fi = 0; fi < FLOORS; fi++) {
    for (let ri = 0; ri < PER_FLOOR; ri++) {
      const purpose = purposes[(fi + ri) % purposes.length]!;
      rooms.push({
        id: `r-${fi}-${ri}`,
        floorId: `f${fi + 1}`,
        number: `${fi + 1}${String(ri + 1).padStart(2, "0")}`,
        name: `Помещение ${fi + 1}-${ri + 1}`,
        purpose,
        areaM2: 12 + ((ri * 7) % 40),
        heightM: 3,
        people: purpose === "office" || purpose === "meeting" ? 1 + (ri % 8) : undefined,
        supplySystem: `П${(fi % 4) + 1}`,
        exhaustSystem: `В${(fi % 4) + 1}`,
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 18, resistanceM2KW: 3.5 }],
          infiltrationAirChanges: 0.3,
        },
      });
    }
  }

  it("расчёт 1200 помещений выполняется за разумное время и без ошибок", () => {
    const t0 = Date.now();
    const summary = summarizeBuilding(rooms, floors, climate);
    const elapsed = Date.now() - t0;
    expect(rooms).toHaveLength(1200);
    expect(summary.rooms).toHaveLength(1200);
    expect(summary.errorCount).toBe(0);
    expect(Number.isFinite(summary.totalSupplyM3h)).toBe(true);
    expect(Number.isFinite(summary.totalExhaustM3h)).toBe(true);
    expect(summary.totalSupplyM3h).toBeGreaterThan(0);
    expect(summary.systems.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(15000);
  }, 30_000);

  it("снимок и сравнение ревизий масштабируются на большой проект", () => {
    const data = makeTestProjectData();
    data.floors = floors;
    data.rooms = rooms;
    data.summary = summarizeBuilding(rooms, floors, climate);
    const t0 = Date.now();
    const snapA = buildSnapshot(data);
    const snapB = buildSnapshot({ ...data, rooms: data.rooms.map((r, i) => (i === 42 ? { ...r, areaM2: r.areaM2 + 5 } : r)) });
    const diff = diffSnapshots(snapA, snapB, getMetrics(data), computeSnapshotMetrics(snapB));
    const elapsed = Date.now() - t0;
    expect(diff.rooms.changed).toHaveLength(1);
    expect(diff.hasChanges).toBe(true);
    expect(canonicalJson(snapA).length).toBeGreaterThan(100_000);
    expect(elapsed).toBeLessThan(15000);
  }, 30_000);

  it("книга Excel строится для 1200 помещений", () => {
    const data = makeTestProjectData();
    data.floors = floors;
    data.rooms = rooms;
    data.summary = summarizeBuilding(rooms, floors, climate);
    const sheets = buildWorkbookSheets(data);
    const roomsSheet = sheets.find((s) => s.name === "Помещения");
    expect(roomsSheet?.rows).toHaveLength(1201);
  }, 30_000);
});
