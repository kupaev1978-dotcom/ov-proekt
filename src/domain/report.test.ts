import { describe, it, expect } from "vitest";
import { buildAirExchangeReport, buildAirTreatmentReport, buildEquipmentReport, buildHvacReport, buildLoadsReport, buildNetworkReport, buildPressurizationReport, buildSmokeReport } from "./report";
import { summarizeBuilding } from "./roomCalc";
import { DEFAULT_AIR_HANDLING } from "./airTreatment";
import { generateNetworkFromSystem } from "./ductNetwork";
import { defaultSmokeInput } from "./smokeData";
import { defaultMgnZone, defaultPressInput } from "./pressurizationData";
import { calcSmoke } from "../core/smoke";
import { calcPressurization } from "../core/pressurization";
import { DEMO_CATALOGS } from "../catalog/demo";
import { VERIFIED_CATALOGS } from "../catalog/verified";
import { ahuCandidatesFromCatalogs, splitCandidatesFromCatalogs, fanCandidatesFromCatalogs } from "./equipment";
import { selectAhus, selectFans } from "../core/equipmentSelection";
import { evaluateSplit } from "../core/hvac";
import { defaultClimate } from "../norms/climate";
import type { CalculationRow, DuctNetworkRow, FloorRow, RoomRow, SelectionRow } from "../db/db";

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

describe("отчёт по тепловлажностным нагрузкам", () => {
  const climate = defaultClimate();
  const summary = summarizeBuilding(rooms, floors, climate);
  const report = buildLoadsReport("Тестовый объект", summary, climate);

  it("вводная часть содержит город и параметры наружного воздуха", () => {
    expect(report.title).toBe("Тепловлажностные нагрузки помещений");
    expect(report.intro.some((s) => s.includes("Город: Москва"))).toBe(true);
    expect(report.intro.some((s) => s.includes("Холодный период"))).toBe(true);
    expect(report.intro.some((s) => s.includes("Тёплый период"))).toBe(true);
  });

  it("таблица: шапка, строка на каждое помещение, итог", () => {
    expect(report.table).toHaveLength(rooms.length + 2);
    expect(report.table[0]!.kind).toBe("header");
    expect(report.table[1]!.cells[1]).toBe("101");
    const total = report.table[report.table.length - 1]!;
    expect(total.cells[2]).toBe("Итого");
  });

  it("цифры отчёта совпадают со сводкой", () => {
    const officeRow = report.table.find((r) => r.cells[1] === "101")!;
    const office = summary.rooms.find((r) => r.room.id === "r1")!;
    expect(officeRow.cells[5]).toBe(office.loads!.value!.heatLossW.toFixed(0));
  });

  it("допущения включают предупреждения и пометку о сверке", () => {
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.assumptions.some((a) => a.includes("требует сверки"))).toBe(true);
    expect(report.assumptions.some((a) => a.includes("Ограждающие конструкции не заданы"))).toBe(true);
  });

  it("нормативы перечисляют СП 131, СП 50, СП 60 и СанПиН", () => {
    const text = report.normatives.join(" ");
    expect(text).toContain("СП 131.13330");
    expect(text).toContain("СП 50.13330");
    expect(text).toContain("СП 60.13330");
    expect(text).toContain("СанПиН 1.2.3685");
  });
});

describe("отчёт по обработке приточного воздуха", () => {
  const climate = defaultClimate();
  const report = buildAirTreatmentReport("Тестовый объект", rooms, climate, DEFAULT_AIR_HANDLING);

  it("заголовок, вводная и схема", () => {
    expect(report.title).toBe("Обработка приточного воздуха");
    expect(report.intro.some((s) => s.includes("Схема обработки"))).toBe(true);
    expect(report.intro.some((s) => s.includes("Рекуперация"))).toBe(true);
  });

  it("две таблицы: холодный и тёплый периоды", () => {
    expect(report.tables).toHaveLength(2);
    expect(report.tables[0]!.title).toContain("Холодный");
    expect(report.tables[1]!.title).toContain("Тёплый");
  });

  it("в таблицы попадают только помещения с приточным расходом", () => {
    const warm = report.tables[1]!.rows;
    expect(warm[0]!.kind).toBe("header");
    expect(warm.some((r) => r.cells[0] === "101")).toBe(true);
    expect(warm.some((r) => r.cells[0] === "102")).toBe(false);
  });

  it("допущения и нормативы не пусты", () => {
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.normatives.length).toBeGreaterThan(0);
    expect(report.assumptions.some((a) => a.includes("проектной оценкой"))).toBe(true);
  });
});

describe("отчёт по сети воздуховодов", () => {
  const climate = defaultClimate();
  const summary = summarizeBuilding(rooms, floors, climate);
  const network: DuctNetworkRow = {
    id: "n1",
    projectId: "p1",
    systemCode: "П1",
    systemKind: "supply",
    sections: generateNetworkFromSystem(summary, "П1", "supply"),
    equipmentLossPa: 150,
    reservePercent: 10,
    maxMismatchPercent: 10,
    updatedAt: "",
  };
  const report = buildNetworkReport("Тестовый объект", [network], rooms);

  it("формирует раздел по системе с таблицами участков и увязки", () => {
    expect(report.title).toContain("Аэродинамический");
    expect(report.entries).toHaveLength(1);
    const e = report.entries[0]!;
    expect(e.systemCode).toBe("П1");
    expect(e.intro.some((l) => l.includes("Требуемый напор"))).toBe(true);
    expect(e.sectionRows[0]!.kind).toBe("header");
    expect(e.sectionRows.length).toBeGreaterThan(1);
    expect(e.mismatchRows[0]!.kind).toBe("header");
    expect(e.mismatchRows.length).toBeGreaterThan(1);
  });

  it("сети без участков пропускаются", () => {
    const empty: DuctNetworkRow = { ...network, sections: [] };
    expect(buildNetworkReport("X", [empty], rooms).entries).toHaveLength(0);
  });

  it("допущения и нормативы заполнены", () => {
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.normatives.some((n) => n.includes("СП 60.13330"))).toBe(true);
  });
});

describe("отчёт по дымоудалению", () => {
  const input = defaultSmokeInput("room", "ДУ1");
  const result = calcSmoke(input).value!;
  const row: CalculationRow = {
    id: "s1",
    projectId: "p1",
    kind: "smoke",
    inputJson: JSON.stringify(input),
    resultJson: JSON.stringify({ result, selectedFan: null, fanAlternatives: [] }),
    engineVersion: "0.1.0",
    createdAt: "",
  };
  const report = buildSmokeReport([row]);

  it("формирует раздел по сохранённому расчёту", () => {
    expect(report.title).toBe("Дымоудаление");
    expect(report.entries).toHaveLength(1);
    const e = report.entries[0]!;
    expect(e.title).toContain("ДУ1");
    expect(e.intro.some((l) => l.includes("Расход вентилятора"))).toBe(true);
    expect(e.paramsRows[0]!.kind).toBe("header");
    expect(e.paramsRows.length).toBeGreaterThan(10);
    expect(e.checksRows[0]!.kind).toBe("header");
    expect(e.checksRows.length).toBeGreaterThan(3);
    expect(e.checksRows.some((r) => r.cells[1] === "проходит")).toBe(true);
  });

  it("допущения и нормативы содержат ссылки на СП 7.13130", () => {
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.normatives.join(" ")).toContain("СП 7.13130");
  });

  it("битые расчёты пропускаются", () => {
    const broken: CalculationRow = { ...row, id: "bad", resultJson: "not-json" };
    expect(buildSmokeReport([broken]).entries).toHaveLength(0);
  });

  it("паркинг ВНИИПО и многоочаговый сценарий выводятся в отчёт с таблицей очагов и проверками", () => {
    const parkingInput = {
      ...defaultSmokeInput("parking", "ДУ-П"),
      parkingMethod: "vniiipo" as const,
      parkingStorage: "mechanical2" as const,
      roomHeightM: 4,
      smokeFreeHeightM: 2.8,
      parkingUpperTierCarTopM: 2.6,
    };
    const parkingResult = calcSmoke(parkingInput).value!;
    const multiInput = defaultSmokeInput("multi", "ДУ-М");
    const multiResult = calcSmoke(multiInput).value!;
    const makeRow = (id: string, inputObj: object, resultObj: object): CalculationRow => ({
      id,
      projectId: "p1",
      kind: "smoke",
      inputJson: JSON.stringify(inputObj),
      resultJson: JSON.stringify({ result: resultObj, selectedFan: null, fanAlternatives: [] }),
      engineVersion: "0.1.0",
      createdAt: "",
    });
    const rep = buildSmokeReport([
      makeRow("sp", parkingInput, parkingResult),
      makeRow("sm", multiInput, multiResult),
    ]);
    expect(rep.entries).toHaveLength(2);
    const parkingEntry = rep.entries.find((e) => e.title.includes("ДУ-П"))!;
    expect(parkingEntry.paramsRows.some((r) => r.cells[0]?.includes("Расчётная мощность очага"))).toBe(true);
    expect(parkingEntry.checksRows.some((r) => r.cells[0]?.includes("Незадымление"))).toBe(true);
    const multiEntry = rep.entries.find((e) => e.title.includes("ДУ-М"))!;
    expect(multiEntry.fireSourcesRows.length).toBeGreaterThan(2);
    expect(multiEntry.paramsRows.some((r) => r.cells[0]?.includes("Количество очагов"))).toBe(true);
    expect(rep.assumptions.join(" ")).toContain("Многоочаговый сценарий");
  });
});

describe("отчёт по подпору воздуха и зонам МГН", () => {
  const pressInput = {
    ...defaultPressInput("mgnSafety", "ПД2", { ambientTempC: -20, closedDoorsCount: 3, buildingHeightM: 12 }),
    mgn: { ...defaultMgnZone(), areaM2: 9 },
  };
  const pressResult = calcPressurization(pressInput).value!;
  const row: CalculationRow = {
    id: "p1",
    projectId: "p1",
    kind: "pressurization",
    inputJson: JSON.stringify(pressInput),
    resultJson: JSON.stringify({ result: pressResult, selectedFan: null, fanAlternatives: [] }),
    engineVersion: "0.1.0",
    createdAt: "",
  };
  const report = buildPressurizationReport([row]);

  it("формирует раздел с параметрами, проверками и чек-листом МГН", () => {
    expect(report.title).toContain("Подпор");
    expect(report.entries).toHaveLength(1);
    const e = report.entries[0]!;
    expect(e.title).toContain("ПД2");
    expect(e.intro.some((l) => l.includes("Чек-лист зоны МГН"))).toBe(true);
    expect(e.paramsRows.length).toBeGreaterThan(8);
    expect(e.checksRows[0]!.kind).toBe("header");
    expect(e.checksRows.some((r) => r.cells[1] === "проходит")).toBe(true);
    expect(e.mgnRows.length).toBeGreaterThan(5);
    expect(e.mgnRows[0]!.kind).toBe("header");
  });

  it("допущения и нормативы ссылаются на СП 7.13130 и СП 59.13330", () => {
    expect(report.assumptions.length).toBeGreaterThan(0);
    const text = report.normatives.join(" ");
    expect(text).toContain("СП 7.13130");
    expect(text).toContain("СП 59.13330");
  });

  it("битые расчёты пропускаются", () => {
    const broken: CalculationRow = { ...row, id: "bad", resultJson: "[]" };
    expect(buildPressurizationReport([broken]).entries).toHaveLength(0);
  });
});

describe("отчёт по кондиционированию", () => {
  const climate = defaultClimate();
  const buildingSummary = summarizeBuilding(rooms, floors, climate);
  const candidate = splitCandidatesFromCatalogs(DEMO_CATALOGS)[0]!;
  const splitResult = evaluateSplit(candidate, { requiredCoolingKw: 2.0 });
  const selectionRow: SelectionRow = {
    id: "sel-hvac-1",
    projectId: "p1",
    kind: "split",
    roomId: "r1",
    createdAt: "",
    payloadJson: JSON.stringify({
      kind: "split",
      targetId: "r1",
      targetLabel: "101 · Офис",
      input: { requiredCoolingKw: 2.0 },
      selected: splitResult,
      alternatives: [],
    }),
  };
  const report = buildHvacReport([selectionRow], buildingSummary);

  it("содержит сводку по зданию и таблицу сплит-систем", () => {
    expect(report.title).toContain("Кондиционирование");
    expect(report.intro.some((l) => l.includes("Подобрано оборудованием"))).toBe(true);
    const titles = report.tables.map((t) => t.title);
    expect(titles).toContain("Сводка по зданию");
    expect(titles.some((t) => t.includes("Сплит"))).toBe(true);
    const splitTable = report.tables.find((t) => t.title.includes("Сплит"))!;
    expect(splitTable.rows.length).toBeGreaterThan(1);
    expect(splitTable.rows[1]!.cells[0]).toBe("101 · Офис");
    expect(splitTable.rows[0]!.cells).toContain("Производитель, каталог, источник");
    expect(splitTable.rows[1]!.cells[2]).toContain("ДЕМО");
    expect(splitTable.rows[1]!.cells[2]).toContain("демо");
  });

  it("отчёт по подбору оборудования показывает производителя, модель и источник", () => {
    const candidate = fanCandidatesFromCatalogs(DEMO_CATALOGS)[0]!;
    const selected = selectFans([candidate], {
      requiredFlowM3h: 1000,
      requiredPressurePa: 200,
      systemPressurePa: 180,
    })[0]!;
    const row: SelectionRow = {
      id: "sel-fan-report",
      projectId: "p1",
      kind: "fan",
      createdAt: "",
      payloadJson: JSON.stringify({
        kind: "fan",
        systemCode: "П1",
        requiredFlowM3h: 1000,
        requiredPressurePa: 200,
        systemPressurePa: 180,
        selected,
        alternatives: [],
      }),
    };
    const equipmentReport = buildEquipmentReport([row]);
    const table = equipmentReport.tables.find((t) => t.title === "Вентиляторы")!;
    expect(table).toBeDefined();
    expect(table.rows[0]!.cells).toContain("Производитель, каталог, источник");
    expect(table.rows[1]!.cells[3]).toContain(candidate.model);
    expect(table.rows[1]!.cells[3]).toContain("ДЕМО");
    expect(table.rows[1]!.cells[4]).toContain("Демонстрационный");
    expect(table.rows[1]!.cells[4]).toContain("демо");
    expect(table.rows[1]!.cells[4]).toContain("требует сверки");
  });

  it("отчёт по подбору установки «Интех» показывает производителя, источник и «нет данных»", () => {
    const ahus = VERIFIED_CATALOGS.find((c) => c.id === "intech-ahus")!;
    const selected = selectAhus(ahuCandidatesFromCatalogs([ahus]), {
      flowM3h: 5000,
      requiredPressurePa: 800,
      sectionKinds: ["filter", "heater", "cooler"],
    }).find((r) => r.ok);
    expect(selected).toBeDefined();
    const row: SelectionRow = {
      id: "sel-ahu-report-intech",
      projectId: "p1",
      kind: "ahu",
      createdAt: "",
      payloadJson: JSON.stringify({
        kind: "ahu",
        systemCode: "П1",
        requiredFlowM3h: 5000,
        requiredPressurePa: 800,
        sectionKinds: ["filter", "heater", "cooler"],
        selected,
        alternatives: [],
      }),
    };
    const equipmentReport = buildEquipmentReport([row]);
    const table = equipmentReport.tables.find((t) => t.title === "Центральные установки")!;
    expect(table).toBeDefined();
    expect(table.rows[1]!.cells[3]).toContain("Интех");
    expect(table.rows[1]!.cells[4]).toContain("intechvent.ru");
    expect(table.rows[1]!.cells[4]).toContain("проверено");
    expect(table.rows[1]!.cells[5]).toBe("нет данных");
    expect(table.rows[1]!.cells[6]).toBe("нет данных");
    expect(table.rows[1]!.cells[7]).toBe("нет данных");
    expect(table.rows[1]!.cells[8]).toContain("нет данных");
  });

  it("допущения и нормативы заполнены", () => {
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.normatives.some((n) => n.includes("СП 60.13330"))).toBe(true);
  });

  it("без подборов — только сводка по зданию", () => {
    const empty = buildHvacReport([], buildingSummary);
    expect(empty.tables).toHaveLength(1);
    expect(empty.tables[0]!.title).toBe("Сводка по зданию");
  });
});
