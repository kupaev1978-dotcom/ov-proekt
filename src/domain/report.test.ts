import { describe, it, expect } from "vitest";
import { buildAirExchangeReport } from "./report";
import { summarizeBuilding } from "./roomCalc";
import type { FloorRow, RoomRow } from "../db/db";

const floors: FloorRow[] = [
  { id: "f1", buildingId: "b1", number: 1, name: "1 этаж" },
  { id: "f2", buildingId: "b1", number: 2, name: "2 этаж" },
];

const rooms: RoomRow[] = [
  { id: "r1", floorId: "f1", number: "101", name: "Офис", purpose: "office", areaM2: 24, heightM: 3, people: 4 },
  { id: "r2", floorId: "f1", number: "102", name: "Санузел", purpose: "bathroom", areaM2: 4, heightM: 3 },
  { id: "r3", floorId: "f2", number: "201", name: "Кухня", purpose: "kitchen", areaM2: 12, heightM: 3 },
];

describe("отчёт по воздухообмену", () => {
  const summary = summarizeBuilding(rooms, floors);
  const report = buildAirExchangeReport("Тестовый объект", summary, floors);

  it("содержит заголовок и вводную часть", () => {
    expect(report.title).toBe("Расчёт воздухообмена");
    expect(report.intro[0]).toContain("Тестовый объект");
    expect(report.intro.some((s) => s.includes("Количество помещений: 3"))).toBe(true);
  });

  it("таблица содержит строку на каждое помещение плюс заголовок", () => {
    expect(report.table).toHaveLength(rooms.length + 1);
    expect(report.table[0]!.kind).toBe("header");
    expect(report.table[1]!.cells[1]).toBe("101");
  });

  it("цифры в отчёте совпадают с расчётом", () => {
    const office = summary.rooms.find((r) => r.room.id === "r1")!;
    const row = report.table.find((r) => r.cells[1] === "101")!;
    expect(row.cells[7]).toBe(office.result.value!.supplyM3h.toFixed(0));
  });

  it("системы попадают в сводку, включая системы по умолчанию", () => {
    expect(report.systemTable[0]!.kind).toBe("header");
    expect(report.systemTable.length).toBeGreaterThan(1);
  });

  it("допущения и нормативы не пусты", () => {
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.normatives.length).toBeGreaterThan(0);
    expect(report.assumptions.some((a) => a.includes("требует сверки") || a.includes("справочный"))).toBe(true);
  });
});
