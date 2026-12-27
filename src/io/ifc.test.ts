import { describe, it, expect } from "vitest";
import { exportProjectIfc, exportSpacesIfc, importProjectIfc, importSpacesIfc } from "./ifc";
import type { DuctNetworkRow, FloorRow, PlanEquipmentItem, RoomRow } from "../db/db";

function splitArgs(text: string): string[] {
  const args: string[] = [];
  let cur = "";
  let inStr = false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inStr) {
      if (ch === "'" && text[i + 1] === "'") {
        cur += "''";
        i++;
      } else {
        if (ch === "'") inStr = false;
        cur += ch;
      }
      continue;
    }
    if (ch === "'") {
      inStr = true;
      cur += ch;
    } else if (ch === "(") {
      depth++;
      cur += ch;
    } else if (ch === ")") {
      depth--;
      cur += ch;
    } else if (ch === "," && depth === 0) {
      args.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  args.push(cur.trim());
  return args;
}

const ARG_COUNTS: Record<string, number> = {
  IFCPROJECT: 9,
  IFCSITE: 14,
  IFCBUILDING: 12,
  IFCBUILDINGSTOREY: 10,
  IFCSPACE: 11,
  IFCDUCTSEGMENT: 9,
  IFCDUCTFITTING: 9,
  IFCVALVE: 9,
  IFCAIRTERMINAL: 9,
  IFCBUILDINGELEMENTPROXY: 9,
  IFCDISTRIBUTIONSYSTEM: 7,
  IFCUNITASSIGNMENT: 1,
  IFCRELAGGREGATES: 6,
  IFCRELCONTAINEDINSPATIALSTRUCTURE: 6,
  IFCRELASSIGNSTOGROUP: 7,
  IFCRELDEFINESBYPROPERTIES: 6,
  IFCPROPERTYSET: 5,
  IFCPROPERTYSINGLEVALUE: 4,
  IFCGEOMETRICREPRESENTATIONCONTEXT: 6,
  IFCLOCALPLACEMENT: 2,
  IFCAXIS2PLACEMENT3D: 3,
  IFCCARTESIANPOINT: 1,
  IFCPOLYLINE: 1,
  IFCGEOMETRICCURVESET: 1,
  IFCSHAPEREPRESENTATION: 4,
  IFCPRODUCTDEFINITIONSHAPE: 3,
  IFCSIUNIT: 4,
};

describe("упрощённый IFC-обмен", () => {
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

  it("экспортирует валидную структуру IFC4 с сетями, фасонными частями, клапанами, решётками и оборудованием", () => {
    const floorWithPlan: FloorRow = {
      ...floors[0]!,
      planPxPerM: 100,
      planEquipment: [
        { id: "pe-grille", kind: "grille", systemCode: "П1", roomId: "r1", label: "Решётка П1-1", x: 300, y: 200 },
        { id: "pe-valve", kind: "valve", systemCode: "П1", roomId: "r1", label: "Клапан П1-1", x: 350, y: 250 },
        { id: "pe-equip", kind: "equipment", systemCode: "В1", label: "Вентилятор В1", x: 400, y: 150 },
      ] satisfies PlanEquipmentItem[],
    };
    const roomWithPlan: RoomRow = {
      ...rooms[0]!,
      planPlacement: {
        kind: "rect",
        points: [
          { x: 1200, y: 100 },
          { x: 1800, y: 400 },
        ],
      },
    };
    const networks: DuctNetworkRow[] = [
      {
        id: "net-p1",
        projectId: "p1",
        systemCode: "П1",
        systemKind: "supply",
        equipmentLossPa: 120,
        reservePercent: 15,
        maxMismatchPercent: 8,
        sections: [
          {
            id: "s-main",
            name: "Магистраль П1",
            parentId: null,
            flowM3h: 1000,
            lengthM: 10,
            kind: "main",
            shape: "rect",
            sizing: "manual",
            widthMm: 500,
            heightMm: 300,
            fittings: [{ id: "elbow90rect", count: 2, zetaOverride: 0.35 }],
            notes: "Магистраль П1",
            axis: { start: { x: 0, y: 0, z: 0 }, end: { x: 10, y: 0, z: 0 } },
          },
          {
            id: "s-branch",
            name: "Ветвь 101",
            parentId: "s-main",
            flowM3h: 500,
            lengthM: 6,
            kind: "branch",
            shape: "round",
            sizing: "auto",
            diameterMm: 250,
            roomId: "r1",
            fittings: [
              { id: "teeBranch", count: 1 },
              { id: "supplyGrille", count: 1 },
              { id: "airValve", count: 2 },
            ],
          },
        ],
        updatedAt: "2026-12-27T00:00:00.000Z",
      },
    ];
    const ifc = exportProjectIfc({
      projectName: "Проект IFC",
      buildingName: "Корпус 1",
      floors: [floorWithPlan, floors[1]!],
      rooms: [roomWithPlan, rooms[1]!],
      networks,
    });
    for (const token of [
      "IFCPROJECT(",
      "IFCSITE(",
      "IFCBUILDING(",
      "IFCBUILDINGSTOREY(",
      "IFCSPACE(",
      "IFCDUCTSEGMENT(",
      "IFCDUCTFITTING(",
      "IFCVALVE(",
      "IFCAIRTERMINAL(",
      "IFCBUILDINGELEMENTPROXY(",
      "IFCDISTRIBUTIONSYSTEM(",
      "IFCRELASSIGNSTOGROUP(",
      "IFCRELCONTAINEDINSPATIALSTRUCTURE(",
      "IFCPOLYLINE(",
      "IFCGEOMETRICCURVESET(",
      "IFCUNITASSIGNMENT((",
      "Pset_OVProekt",
    ]) {
      expect(ifc).toContain(token);
    }
    expect(ifc).not.toContain("NaN");
    expect(ifc).not.toContain("undefined");
    expect(ifc).not.toContain("Infinity");
    expect(ifc).not.toContain("IFCUNITASSIGNMENT(((");

    const lines = ifc.split("\n").filter((line) => line.startsWith("#"));
    expect(lines.length).toBeGreaterThan(50);
    for (const line of lines) {
      const m = /^#(\d+)=([A-Z0-9_]+)\((.*)\);$/.exec(line);
      expect(m, `строка IFC: ${line.slice(0, 80)}`).not.toBeNull();
      const type = m![2]!;
      const expected = ARG_COUNTS[type];
      if (expected !== undefined) {
        expect(splitArgs(m![3]!), `${type} #${m![1]}`).toHaveLength(expected);
      }
    }
  });

  it("round-trip сохраняет помещения, сети, фасонные части, привязки, расходы и осевую геометрию", () => {
    const floorWithPlan: FloorRow = {
      ...floors[0]!,
      planPxPerM: 100,
      planEquipment: [
        { id: "pe-grille", kind: "grille", systemCode: "П1", roomId: "r1", label: "Решётка П1-1", x: 300, y: 200 },
        { id: "pe-valve", kind: "valve", systemCode: "П1", roomId: "r1", label: "Клапан П1-1", x: 350, y: 250 },
        { id: "pe-equip", kind: "equipment", systemCode: "В1", label: "Вентилятор В1", x: 400, y: 150 },
      ],
    };
    const roomWithPlan: RoomRow = {
      ...rooms[0]!,
      planPlacement: {
        kind: "rect",
        points: [
          { x: 1200, y: 100 },
          { x: 1800, y: 400 },
        ],
      },
    };
    const networks: DuctNetworkRow[] = [
      {
        id: "net-p1",
        projectId: "p1",
        systemCode: "П1",
        systemKind: "supply",
        equipmentLossPa: 120,
        reservePercent: 15,
        maxMismatchPercent: 8,
        sections: [
          {
            id: "s-main",
            name: "Магистраль П1",
            parentId: null,
            flowM3h: 1000,
            lengthM: 10,
            kind: "main",
            shape: "rect",
            sizing: "manual",
            widthMm: 500,
            heightMm: 300,
            fittings: [{ id: "elbow90rect", count: 2, zetaOverride: 0.35 }],
            notes: "Магистраль П1",
            axis: { start: { x: 0, y: 0, z: 0 }, end: { x: 10, y: 0, z: 0 } },
          },
          {
            id: "s-branch",
            name: "Ветвь 101",
            parentId: "s-main",
            flowM3h: 500,
            lengthM: 6,
            kind: "branch",
            shape: "round",
            sizing: "auto",
            diameterMm: 250,
            roomId: "r1",
            fittings: [
              { id: "teeBranch", count: 1 },
              { id: "supplyGrille", count: 1 },
              { id: "airValve", count: 2 },
            ],
          },
        ],
        updatedAt: "2026-12-27T00:00:00.000Z",
      },
    ];
    const ifc = exportProjectIfc({
      projectName: "Проект IFC",
      buildingName: "Корпус 1",
      floors: [floorWithPlan, floors[1]!],
      rooms: [roomWithPlan, rooms[1]!],
      networks,
    });
    const parsed = importProjectIfc(ifc);
    expect(parsed.issues).toEqual([]);
    expect(parsed.floors).toHaveLength(2);
    expect(parsed.networks).toHaveLength(1);
    const net = parsed.networks[0]!;
    expect(net.id).toBe("net-p1");
    expect(net.systemCode).toBe("П1");
    expect(net.systemKind).toBe("supply");
    expect(net.equipmentLossPa).toBe(120);
    expect(net.reservePercent).toBe(15);
    expect(net.maxMismatchPercent).toBe(8);
    expect(net.sections).toHaveLength(2);
    const main = net.sections.find((s) => s.id === "s-main")!;
    expect(main.name).toBe("Магистраль П1");
    expect(main.parentId).toBeNull();
    expect(main.flowM3h).toBe(1000);
    expect(main.lengthM).toBe(10);
    expect(main.kind).toBe("main");
    expect(main.shape).toBe("rect");
    expect(main.sizing).toBe("manual");
    expect(main.widthMm).toBe(500);
    expect(main.heightMm).toBe(300);
    expect(main.notes).toBe("Магистраль П1");
    expect(main.axis!.start).toEqual({ x: 0, y: 0, z: 0 });
    expect(main.axis!.end).toEqual({ x: 10, y: 0, z: 0 });
    expect(main.fittings).toHaveLength(1);
    expect(main.fittings[0]!.id).toBe("elbow90rect");
    expect(main.fittings[0]!.count).toBe(2);
    expect(main.fittings[0]!.zetaOverride).toBe(0.35);
    expect(main.fittings[0]!.axis).toBeDefined();

    const branch = net.sections.find((s) => s.id === "s-branch")!;
    expect(branch.parentId).toBe("s-main");
    expect(branch.flowM3h).toBe(500);
    expect(branch.lengthM).toBe(6);
    expect(branch.kind).toBe("branch");
    expect(branch.shape).toBe("round");
    expect(branch.sizing).toBe("auto");
    expect(branch.diameterMm).toBe(250);
    expect(branch.roomId).toBe("r1");
    expect(branch.roomNumber).toBe("101");
    expect(branch.floorName).toBe("1 этаж");
    expect(branch.axis!.start).toEqual({ x: 10, y: 0, z: 0 });
    expect(branch.axis!.end.x).toBeCloseTo(15, 6);
    expect(branch.axis!.end.y).toBeCloseTo(2.5, 6);
    expect(branch.axis!.end.z).toBe(0);
    expect(branch.fittings.map((f) => f.id)).toEqual(["teeBranch", "supplyGrille", "airValve"]);
    expect(branch.fittings.map((f) => f.count)).toEqual([1, 1, 2]);
    expect(branch.fittings.every((f) => f.axis !== undefined)).toBe(true);

    expect(parsed.equipment).toHaveLength(3);
    const grille = parsed.equipment.find((e) => e.id === "pe-grille")!;
    expect(grille.kind).toBe("grille");
    expect(grille.ifcType).toBe("IFCAIRTERMINAL");
    expect(grille.systemCode).toBe("П1");
    expect(grille.roomId).toBe("r1");
    expect(grille.roomNumber).toBe("101");
    expect(grille.label).toBe("Решётка П1-1");
    expect(grille.x).toBe(300);
    expect(grille.y).toBe(200);
    expect(grille.pxPerM).toBe(100);
    expect(grille.floorName).toBe("1 этаж");
    expect(grille.floorNumber).toBe(1);
    expect(grille.flowM3h).toBe(500);
    expect(grille.axis!.x).toBeCloseTo(3, 6);
    expect(grille.axis!.y).toBeCloseTo(2, 6);
    expect(grille.axisUnits).toBe("m");
    const valve = parsed.equipment.find((e) => e.id === "pe-valve")!;
    expect(valve.kind).toBe("valve");
    expect(valve.ifcType).toBe("IFCVALVE");
    expect(valve.flowM3h).toBe(500);
    const equipment = parsed.equipment.find((e) => e.id === "pe-equip")!;
    expect(equipment.kind).toBe("equipment");
    expect(equipment.ifcType).toBe("IFCBUILDINGELEMENTPROXY");
    expect(equipment.systemCode).toBe("В1");
    expect(equipment.x).toBe(400);
    expect(equipment.y).toBe(150);
    expect(equipment.flowM3h).toBeUndefined();
  });

  it("читает внешний упрощённый IFC с участком по осевой геометрии и без Pset_OVProekt", () => {
    const external = [
      "ISO-10303-21;",
      "HEADER;",
      "FILE_DESCRIPTION(('external'),'2;1');",
      "FILE_NAME('ext.ifc','2026-01-01T00:00:00',('A'),('B'),'C','D','');",
      "FILE_SCHEMA(('IFC4'));",
      "ENDSEC;",
      "DATA;",
      "#1=IFCCARTESIANPOINT((1.,2.,0.));",
      "#2=IFCAXIS2PLACEMENT3D(#1,$,$);",
      "#3=IFCLOCALPLACEMENT($,#2);",
      "#4=IFCCARTESIANPOINT((0.,0.,0.));",
      "#5=IFCCARTESIANPOINT((5.,0.,0.));",
      "#6=IFCPOLYLINE((#4,#5));",
      "#7=IFCSHAPEREPRESENTATION($,'Axis','Curve3D',(#6));",
      "#8=IFCPRODUCTDEFINITIONSHAPE($,$,(#7));",
      "#9=IFCBUILDINGSTOREY('0000000000000000000001',$,'1 этаж',$,$,$,$,'1',.ELEMENT.,$);",
      "#10=IFCSPACE('0000000000000000000002',$,'Офис','1 этаж','AREA=20;H=3;PURPOSE=office',$,$,'101',.ELEMENT.,$,$);",
      "#11=IFCDUCTSEGMENT('0000000000000000000003',$,'Участок A','',$,#3,#8,$,.RIGIDSEGMENT.);",
      "#12=IFCRELCONTAINEDINSPATIALSTRUCTURE('0000000000000000000004',$,$,$,(#11),#9);",
      "#13=IFCAIRTERMINAL('0000000000000000000005',$,'Решётка 1',$,$,#3,#8,$,.GRILLE.);",
      "#14=IFCDUCTFITTING('0000000000000000000006',$,'Отвод 90','',$,#3,#8,$,.BEND.);",
      "#15=IFCVALVE('0000000000000000000007',$,'Клапан 1',$,$,#3,#8,$,$);",
      "ENDSEC;",
      "END-ISO-10303-21;",
    ].join("\n");
    const parsed = importProjectIfc(external);
    expect(parsed.issues).toEqual([]);
    expect(parsed.floors.find((f) => f.name === "1 этаж")!.rooms[0]!.number).toBe("101");
    expect(parsed.networks).toHaveLength(1);
    const section = parsed.networks[0]!.sections[0]!;
    expect(section.name).toBe("Участок A");
    expect(section.axis!.start).toEqual({ x: 1, y: 2, z: 0 });
    expect(section.axis!.end).toEqual({ x: 6, y: 2, z: 0 });
    expect(parsed.equipment.some((e) => e.kind === "grille" && e.name === "Решётка 1")).toBe(true);
    expect(parsed.equipment.some((e) => e.kind === "valve" && e.name === "Клапан 1")).toBe(true);
    expect(parsed.equipment.some((e) => e.kind === "equipment" && e.name === "Отвод 90")).toBe(true);
  });
});
