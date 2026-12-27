import { describe, it, expect } from "vitest";
import type { DuctNetworkRow, FloorRow, RoomRow } from "../db/db";
import type { ProjectData } from "../domain/projectService";
import { isValidPlanEquipment, planEquipmentKindLabel } from "../domain/planEquipment";
import { makeTestProjectData } from "../domain/testFixture";
import { buildProjectDxf, dxfFileName, encodeDxfCp1251 } from "./dxf";

function makeDxfDemoData(): ProjectData {
  const base = makeTestProjectData();
  const rooms: RoomRow[] = [
    {
      ...base.rooms[0]!,
      planPlacement: { kind: "rect", points: [{ x: 40, y: 40 }, { x: 240, y: 240 }] },
    },
    {
      ...base.rooms[1]!,
      planPlacement: {
        kind: "polygon",
        points: [{ x: 300, y: 40 }, { x: 420, y: 40 }, { x: 360, y: 160 }],
      },
    },
  ];
  const floors: FloorRow[] = [
    {
      ...base.floors[0]!,
      planWidthPx: 600,
      planHeightPx: 400,
      planPxPerM: 20,
      planEquipment: [
        { id: "eq1", kind: "grille", systemCode: "П1", roomId: "r1", label: "АМН 500×300", x: 100, y: 120 },
        { id: "eq2", kind: "diffuser", systemCode: "В1", roomId: "r1", label: "ДПУ-1", x: 180, y: 120 },
        { id: "eq3", kind: "valve", systemCode: "П1", roomId: "r2", label: "КП-1", x: 340, y: 90 },
        { id: "eq4", kind: "equipment", systemCode: "П1", roomId: "r1", label: "Вент-1", x: 80, y: 200 },
        { id: "bad", kind: "grille", systemCode: "П1", roomId: "r1", label: "NaN", x: Number.NaN, y: 100 },
      ],
    },
  ];
  const networks: DuctNetworkRow[] = [
    {
      id: "net1",
      projectId: "p1",
      systemCode: "П1",
      systemKind: "supply",
      updatedAt: "2026-01-01T00:00:00.000Z",
      sections: [
        {
          id: "s1",
          name: "Магистраль П1",
          parentId: null,
          flowM3h: 1000,
          lengthM: 12,
          kind: "main",
          shape: "round",
          sizing: "auto",
          fittings: [{ id: "elbow90round", count: 2 }],
        },
        {
          id: "s2",
          name: "Ветвь 101 · Офис",
          parentId: "s1",
          flowM3h: 600,
          lengthM: 6,
          kind: "branch",
          shape: "round",
          sizing: "auto",
          fittings: [{ id: "supplyGrille", count: 1 }],
          roomId: "r1",
        },
        {
          id: "s3",
          name: "Ветвь 102 · Санузел",
          parentId: "s1",
          flowM3h: 400,
          lengthM: 5,
          kind: "branch",
          shape: "round",
          sizing: "auto",
          fittings: [{ id: "supplyGrille", count: 1 }],
          roomId: "r2",
        },
      ],
    },
  ];
  return { ...base, floors, rooms, networks };
}

describe("экспорт плана этажа и схем сетей в DXF", () => {
  it("формирует ASCII DXF R12 с помещениями, оборудованием и сетями", () => {
    const data = makeDxfDemoData();
    const dxf = buildProjectDxf(data);
    expect(dxf).toContain("$ACADVER");
    expect(dxf).toContain("AC1009");
    expect(dxf).toContain("ANSI_1251");
    expect(dxf).toContain("SECTION");
    expect(dxf).toContain("TABLES");
    expect(dxf).toContain("ENTITIES");
    expect(dxf).toContain("\n2\nROOMS\n");
    expect(dxf).toContain("\n2\nROOM_LABELS\n");
    expect(dxf).toContain("\n2\nEQUIPMENT\n");
    expect(dxf).toContain("\n2\nEQUIP_LABELS\n");
    expect(dxf).toContain("\n2\nNETWORK_ROUTES\n");
    expect(dxf).toContain("\n2\nNETWORK_NODES\n");

    expect(dxf).toContain("\n0\nPOLYLINE\n");
    expect(dxf).toContain("\n0\nVERTEX\n");
    expect(dxf).toContain("\n0\nSEQEND\n");
    expect(dxf).toContain("\n0\nTEXT\n");
    expect(dxf).toContain("\n0\nCIRCLE\n");
    expect(dxf).toContain("\n0\nLINE\n");

    expect(dxf).toContain("101 · Офис");
    expect(dxf).toContain("102 · Санузел");
    expect(dxf).toContain("S = 24 м2");
    expect(dxf).toContain("Решётка АМН 500x300");
    expect(dxf).toContain("Диффузор ДПУ-1");
    expect(dxf).toContain("Клапан КП-1");
    expect(dxf).toContain("Оборудование Вент-1");
    expect(dxf).toContain("Система П1 · пом. 101");
    expect(dxf).toContain("Система П1 · пом. 102");
    expect(dxf).toContain("Схема сети П1 - приточная");
    expect(dxf).toContain("Магистраль П1");
    expect(dxf).toContain("Ветвь 101 · Офис");
    expect(dxf).toContain("Помещение 101 · Офис");
    expect(dxf).toContain("м3/ч");
    expect(dxf).toContain("м/с");

    expect(dxf).not.toContain("NaN");
    expect(dxf).not.toContain("undefined");
    expect(dxf).not.toContain("Infinity");
    expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
    const lines = dxf.trimEnd().split("\n");
    expect(lines.length % 2).toBe(0);
    for (let i = 0; i < lines.length; i += 2) {
      expect(/^\d+$/.test(lines[i] ?? "")).toBe(true);
    }
    expect(dxf).toContain("\n70\n1\n");
    expect(dxf).toContain("\n66\n1\n");
  });

  it("строит условную схему помещений, если разметка на плане не задана", () => {
    const data = makeTestProjectData();
    const dxf = buildProjectDxf(data);
    expect(dxf).toContain("План этажа 1");
    expect(dxf).toContain("101 · Офис");
    expect(dxf).toContain("102 · Санузел");
    expect(dxf).toContain("условной схемой");
    expect(dxf).toContain("Схемы сетей воздуховодов не созданы.");
    expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
  });

  it("кодирует кириллицу в CP1251 и формирует безопасное имя файла", () => {
    const bytes = encodeDxfCp1251("П1·Ёж");
    expect(Array.from(bytes)).toEqual([0xcf, 0x31, 0xb7, 0xa8, 0xe6]);
    const name = dxfFileName("ЖК «Северный», корпус 2");
    expect(name.startsWith("ov-proekt-")).toBe(true);
    expect(name.endsWith("-plan-networks.dxf")).toBe(true);
    expect(name.includes(" ")).toBe(false);
  });

  it("проверяет вид и корректность размещения оборудования", () => {
    expect(planEquipmentKindLabel("grille")).toBe("Решётка");
    expect(planEquipmentKindLabel("valve")).toBe("Клапан");
    expect(isValidPlanEquipment({ id: "1", kind: "diffuser", systemCode: "В1", x: 1, y: 2 })).toBe(true);
    expect(isValidPlanEquipment({ id: "1", kind: "unknown", systemCode: "В1", x: 1, y: 2 })).toBe(false);
    expect(isValidPlanEquipment({ id: "1", kind: "grille", systemCode: "", x: 1, y: 2 })).toBe(false);
    expect(isValidPlanEquipment({ id: "1", kind: "grille", systemCode: "П1", x: Number.NaN, y: 2 })).toBe(false);
  });
});
