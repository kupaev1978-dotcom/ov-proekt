import { describe, it, expect } from "vitest";
import { exportSpacesIfc, importSpacesIfc } from "./ifc";
import type { FloorRow, RoomRow } from "../db/db";

describe("упрощённый IFC-обмен помещениями", () => {
  const floors: FloorRow[] = [
    { id: "f1", buildingId: "b1", number: 1, name: "1 этаж" },
    { id: "f2", buildingId: "b1", number: 2, name: "2 этаж" },
  ];
  const rooms: RoomRow[] = [
    { id: "r1", floorId: "f1", number: "101", name: "Офис", purpose: "office", areaM2: 24, heightM: 3 },
    { id: "r2", floorId: "f2", number: "201", name: "Кухня", purpose: "kitchen", areaM2: 12, heightM: 3.2 },
  ];

  it("экспортирует и импортирует помещения с этажами", () => {
    const ifc = exportSpacesIfc("Тестовый проект", floors, rooms);
    expect(ifc).toContain("IFCSPACE(");
    expect(ifc).toContain("END-ISO-10303-21");
    const parsed = importSpacesIfc(ifc);
    expect(parsed.issues).toEqual([]);
    expect(parsed.floors).toHaveLength(2);
    const f1 = parsed.floors.find((f) => f.name === "1 этаж")!;
    expect(f1.rooms[0]!.number).toBe("101");
    expect(f1.rooms[0]!.name).toBe("Офис");
    expect(f1.rooms[0]!.areaM2).toBeCloseTo(24, 6);
    const f2 = parsed.floors.find((f) => f.name === "2 этаж")!;
    expect(f2.rooms[0]!.number).toBe("201");
    expect(f2.rooms[0]!.heightM).toBeCloseTo(3.2, 6);
  });

  it("возвращает понятную ошибку для файла без помещений", () => {
    const parsed = importSpacesIfc("ISO-10303-21; DATA; #1=IFCPROJECT(); ENDSEC;");
    expect(parsed.floors).toHaveLength(0);
    expect(parsed.issues[0]).toContain("IFCSPACE");
  });
});
