import { describe, it, expect } from "vitest";
import { DEMO_CATALOGS } from "../catalog/demo";
import { VERIFIED_CATALOGS } from "../catalog/verified";
import { selectAhus, selectFans } from "../core/equipmentSelection";
import type { SelectionRow } from "../db/db";
import { ahuCandidatesFromCatalogs, fanCandidatesFromCatalogs } from "./equipment";
import {
  buildSpecification,
  specToSheetRows,
  specToTable,
  vorToSheetRows,
  vorToTable,
  type SpecSource,
} from "./specification";

const source: SpecSource = {
  networks: [
    {
      id: "n1",
      projectId: "p1",
      systemCode: "П1",
      systemKind: "supply",
      sections: [
        {
          id: "s1",
          name: "Магистраль П1",
          parentId: null,
          flowM3h: 1000,
          lengthM: 10,
          kind: "main",
          shape: "round",
          sizing: "manual",
          diameterMm: 315,
          fittings: [],
        },
      ],
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  selections: [],
  smokeCalcs: [],
  pressCalcs: [],
  acousticsCalcs: [],
  hydraulicsCalcs: [],
};

describe("спецификация и ВОР", () => {
  it("воздуховод из сети попадает в спецификацию с площадью и массой", () => {
    const spec = buildSpecification(source);
    const item = spec.items.find((i) => i.category === "Воздуховоды")!;
    expect(item).toBeDefined();
    expect(item.unit).toBe("м²");
    // π·0,315·10 ≈ 9,9 м²
    expect(item.qty).toBeCloseTo(Math.PI * 0.315 * 10, 1);
    expect(item.massKg).toBeGreaterThan(0);
    expect(item.note).toContain("масса");
    expect(item.note).toContain("справочно");
    expect(spec.vor.some((v) => v.name.startsWith("Устройство воздуховодов"))).toBe(true);
    expect(spec.notes.length).toBeGreaterThan(0);
    // Результаты автоматики и электрики также включаются в спецификацию
    expect(spec.items.some((i) => i.category === "Контроллеры и шкафы автоматики")).toBe(true);
    expect(spec.items.some((i) => i.category === "Датчики и приборы КИП")).toBe(true);
    expect(spec.items.some((i) => i.category === "Исполнительные механизмы")).toBe(true);
    expect(spec.items.some((i) => i.category === "Кабели и провода")).toBe(true);
    expect(spec.items.some((i) => i.category === "Электрические аппараты и щиты")).toBe(true);
  });

  it("пустой проект даёт пустую спецификацию с примечаниями", () => {
    const spec = buildSpecification({ networks: [], selections: [], smokeCalcs: [], pressCalcs: [], acousticsCalcs: [], hydraulicsCalcs: [] });
    expect(spec.items).toHaveLength(0);
    expect(spec.vor).toHaveLength(0);
    expect(spec.notes.length).toBeGreaterThan(0);
  });

  it("таблицы для экрана и Excel имеют шапку", () => {
    const spec = buildSpecification(source);
    const table = specToTable(spec.items);
    expect(table[0]?.[0]).toBe("Поз.");
    expect(table).toHaveLength(spec.items.length + 1);
    const vorTable = vorToTable(spec.vor);
    expect(vorTable[0]?.[0]).toBe("Наименование работ");
    const sheet = specToSheetRows(spec.items);
    expect(typeof sheet[1]?.[4]).toBe("number");
    const vorSheet = vorToSheetRows(spec.vor);
    expect(vorSheet.length).toBe(spec.vor.length + 1);
  });

  it("спецификация показывает производителя, модель и паспорт источника", () => {
    const candidate = fanCandidatesFromCatalogs(DEMO_CATALOGS)[0]!;
    const selected = selectFans([candidate], {
      requiredFlowM3h: 1000,
      requiredPressurePa: 200,
      systemPressurePa: 180,
    })[0]!;
    const selection: SelectionRow = {
      id: "sel-fan-1",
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
    const spec = buildSpecification({
      networks: [],
      selections: [selection],
      smokeCalcs: [],
      pressCalcs: [],
      acousticsCalcs: [],
      hydraulicsCalcs: [],
    });
    const item = spec.items.find((i) => i.category === "Вентиляторы")!;
    expect(item).toBeDefined();
    expect(item.model).toContain(candidate.model);
    expect(item.model).toContain("ДЕМО");
    expect(item.note).toContain("источник:");
    expect(item.note).toContain("Демонстрационный");
    expect(item.note).toContain("демо");
    expect(item.note).toContain("требует сверки");
    expect(spec.items.some((i) => i.category === "Кабели и провода")).toBe(true);
    expect(spec.items.some((i) => i.category === "Электрические аппараты и щиты")).toBe(true);
  });

  it("спецификация выводит установку «Интех» с производителем, источником и пометкой «нет данных»", () => {
    const ahus = VERIFIED_CATALOGS.find((c) => c.id === "intech-ahus")!;
    const selected = selectAhus(ahuCandidatesFromCatalogs([ahus]), {
      flowM3h: 5000,
      requiredPressurePa: 800,
      sectionKinds: ["filter", "heater", "cooler"],
    }).find((r) => r.ok);
    expect(selected).toBeDefined();
    const selection: SelectionRow = {
      id: "sel-ahu-intech",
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
    const spec = buildSpecification({
      networks: [],
      selections: [selection],
      smokeCalcs: [],
      pressCalcs: [],
      acousticsCalcs: [],
      hydraulicsCalcs: [],
    });
    const item = spec.items.find((i) => i.category === "Центральные установки")!;
    expect(item).toBeDefined();
    expect(item.model).toContain("Интех");
    expect(item.note).toContain("intechvent.ru");
    expect(item.note).toContain("проверено");
    expect(item.note).toContain("нет данных");
  });
});
