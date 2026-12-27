import { describe, it, expect } from "vitest";
import type { CalculationRow, SelectionRow } from "../db/db";
import { ductSteelThicknessMm } from "../norms/ducts";
import type { ProjectData } from "./projectService";
import {
  DEFAULT_ESTIMATED_MASS_KG,
  buildMaterialStatement,
  hasMaterialStatementData,
  materialItemsTable,
  materialStatementSheetRows,
  materialSummaryTable,
  materialSystemsTable,
  materialThicknessTable,
} from "./materials";
import { buildSpecification } from "./specification";
import { buildSpecDocBlocks, buildSpecSheets, buildWorkbookSheets } from "./projectExport";
import { buildProjectDocBlocks } from "./reportDoc";
import { makeTestProjectData } from "./testFixture";

function networkData(): ProjectData {
  const base = makeTestProjectData();
  return {
    ...base,
    networks: [
      {
        id: "n1",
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
            lengthM: 10,
            kind: "main",
            shape: "round",
            sizing: "manual",
            diameterMm: 315,
            fittings: [
              { id: "airValve", count: 1 },
              { id: "supplyGrille", count: 2 },
              { id: "silencer", count: 1 },
              { id: "elbow90round", count: 3 },
            ],
          },
          {
            id: "s2",
            name: "Ответвление П1",
            parentId: "s1",
            flowM3h: 700,
            lengthM: 5,
            kind: "branch",
            shape: "rect",
            sizing: "manual",
            widthMm: 500,
            heightMm: 300,
            fittings: [{ id: "fireDamper", count: 1 }],
          },
        ],
      },
      {
        id: "n2",
        projectId: "p1",
        systemCode: "В1",
        systemKind: "exhaust",
        updatedAt: "2026-01-01T00:00:00.000Z",
        sections: [
          {
            id: "s3",
            name: "Магистраль В1",
            parentId: null,
            flowM3h: 3000,
            lengthM: 2,
            kind: "main",
            shape: "rect",
            sizing: "manual",
            widthMm: 1200,
            heightMm: 500,
            fittings: [{ id: "exhaustGrille", count: 1 }],
          },
        ],
      },
    ],
  };
}

function specSelectionData(): ProjectData {
  const base = makeTestProjectData();
  const grilleSelection: SelectionRow = {
    id: "sel-grille",
    projectId: "p1",
    kind: "grille",
    systemCode: "П2",
    createdAt: "2026-01-01T00:00:00.000Z",
    payloadJson: JSON.stringify({
      kind: "grille",
      roomId: "r1",
      roomLabel: "101 · Офис",
      side: "supply",
      flowM3h: 500,
      selected: {
        ok: true,
        issues: [],
        warnings: [],
        count: 2,
        grille: {
          model: "ДЕМО-Щ-1",
          brand: "ДЕМО",
          source: "Демонстрационный каталог",
          demo: true,
        },
      },
      alternatives: [],
    }),
  };
  const ahuSelection: SelectionRow = {
    id: "sel-ahu",
    projectId: "p1",
    kind: "ahu",
    systemCode: "П3",
    createdAt: "2026-01-01T00:00:00.000Z",
    payloadJson: JSON.stringify({
      kind: "ahu",
      systemCode: "П3",
      requiredFlowM3h: 5000,
      requiredPressurePa: 800,
      sectionKinds: [],
      selected: {
        ok: true,
        issues: [],
        warnings: [],
        ahu: { model: "TEST-AHU", brand: "TestBrand", sections: [] },
        estimatedPressurePa: null,
      },
      alternatives: [],
    }),
  };
  const silencerCalc: CalculationRow = {
    id: "ac1",
    projectId: "p1",
    kind: "acoustics",
    engineVersion: "test",
    createdAt: "2026-01-01T00:00:00.000Z",
    inputJson: JSON.stringify({ systemCode: "СП1", name: "Шумоглушитель", silencerCount: 2 }),
    resultJson: JSON.stringify({
      result: {},
      selectedSilencer: {
        item: {
          model: "ДЕМО-ШГ-1",
          brand: "ДЕМО",
          source: "Демонстрационный каталог",
          demo: true,
        },
      },
    }),
  };
  return {
    ...base,
    selections: [grilleSelection, ahuSelection],
    acousticsCalcs: [silencerCalc],
  };
}

describe("сводная ведомость материалов", () => {
  it("пустой проект не содержит данных ведомости и таблицы остаются с шапками", () => {
    const data = makeTestProjectData();
    const statement = buildMaterialStatement(data);
    expect(hasMaterialStatementData(statement)).toBe(false);
    expect(statement.ducts).toHaveLength(0);
    expect(statement.items).toHaveLength(0);
    expect(statement.totals.totalMassKg).toBe(0);
    expect(materialSummaryTable(statement)[0]?.[0]).toBe("Категория");
    expect(materialThicknessTable(statement)[0]?.[0]).toBe("Толщина стали, мм");
    expect(materialSystemsTable(statement).at(-1)?.[0]).toBe("Итого");
    expect(materialStatementSheetRows(statement).length).toBeGreaterThan(3);
  });

  it("воздуховоды раскладываются по толщине стали, а fittings считаются по категориям и системам", () => {
    const data = networkData();
    const statement = buildMaterialStatement(data);
    expect(hasMaterialStatementData(statement)).toBe(true);
    expect(statement.hasEstimatedMass).toBe(true);
    expect(statement.hasDemo).toBe(false);
    expect(statement.thicknessBreakdown.map((r) => r.thicknessMm)).toEqual([
      ductSteelThicknessMm(500),
      ductSteelThicknessMm(1200),
    ]);
    expect(statement.thicknessBreakdown[0]?.thicknessMm).toBe(0.7);
    expect(statement.thicknessBreakdown[1]?.thicknessMm).toBe(0.9);
    const area07 = statement.thicknessBreakdown[0]!.areaM2;
    const area09 = statement.thicknessBreakdown[1]!.areaM2;
    expect(area07).toBeCloseTo(Math.PI * 0.315 * 10 + 2 * (0.5 + 0.3) * 5, 1);
    expect(area09).toBeCloseTo(2 * (1.2 + 0.5) * 2, 1);
    expect(statement.totals.ductAreaM2).toBeCloseTo(area07 + area09, 1);
    expect(statement.totals.ductMassKg).toBeGreaterThan(0);

    const p1 = statement.systems.find((s) => s.system === "П1")!;
    const v1 = statement.systems.find((s) => s.system === "В1")!;
    expect(p1).toBeDefined();
    expect(v1).toBeDefined();
    expect(p1.ductAreaM2).toBeCloseTo(area07, 1);
    expect(v1.ductAreaM2).toBeCloseTo(area09, 1);
    expect(p1.valveQty).toBe(2); // воздушный и противопожарный клапаны
    expect(p1.grilleQty).toBe(2);
    expect(p1.silencerQty).toBe(1);
    expect(p1.fittingQty).toBe(3);
    expect(v1.grilleQty).toBe(1);
    expect(p1.ductMassKg).toBeCloseTo(area07 * 0.0007 * 7850, 0);
    expect(v1.ductMassKg).toBeCloseTo(area09 * 0.0009 * 7850, 0);
    expect(statement.totals.totalMassKg).toBeGreaterThan(statement.totals.ductMassKg);

    const rows = materialItemsTable(statement);
    expect(rows.some((r) => r[1] === "Фасонные части")).toBe(true);
    expect(rows.some((r) => r[1] === "Клапаны")).toBe(true);
    expect(rows.some((r) => r[1] === "Решётки и диффузоры")).toBe(true);
    expect(rows.some((r) => r[1] === "Шумоглушители")).toBe(true);
    expect(rows.slice(1).every((r) => r[7] === "оценка")).toBe(true);
    expect(materialSummaryTable(statement).some((r) => r[0] === "Итого" && r[3] === statement.totals.totalMassKg)).toBe(true);
    expect(materialSystemsTable(statement).some((r) => r[0] === "П1")).toBe(true);
  });

  it("позиции спецификации помечаются как демо и оценка, а оборудование без массы не включается в итог", () => {
    const data = specSelectionData();
    const statement = buildMaterialStatement(data);
    expect(statement.hasDemo).toBe(true);
    const grille = statement.items.find((it) => it.name === "Решётка / диффузор")!;
    expect(grille).toBeDefined();
    expect(grille.demo).toBe(true);
    expect(grille.massEstimated).toBe(true);
    expect(grille.massKg).toBeCloseTo(2 * DEFAULT_ESTIMATED_MASS_KG.grille, 1);
    expect(grille.system).toBe("П2");
    expect(grille.note).toContain("масса оценочная");

    const silencer = statement.items.find((it) => it.category === "Шумоглушители")!;
    expect(silencer).toBeDefined();
    expect(silencer.demo).toBe(true);
    expect(silencer.massEstimated).toBe(true);
    expect(silencer.massKg).toBeCloseTo(2 * DEFAULT_ESTIMATED_MASS_KG.silencer, 1);
    expect(silencer.system).toBe("СП1");

    const ahu = statement.items.find((it) => it.category === "Оборудование")!;
    expect(ahu).toBeDefined();
    expect(ahu.massKg).toBeUndefined();
    expect(ahu.massEstimated).toBe(false);
    expect(ahu.note).toContain("масса в каталоге не указана");
    expect(statement.totals.equipmentQty).toBe(1);
    expect(statement.totals.equipmentMassKg).toBe(0);
    expect(statement.totals.hasMissingMass).toBe(true);
    expect(statement.totals.totalMassKg).toBeCloseTo(grille.massKg! + silencer.massKg!, 1);

    const table = materialItemsTable(statement);
    expect(table.some((r) => String(r[7]).includes("демо") && String(r[7]).includes("оценка"))).toBe(true);
    expect(table.some((r) => String(r[7]).includes("нет данных о массе"))).toBe(true);
    expect(statement.notes.join(" ")).toContain("демонстрационного каталога");
  });

  it("ведомость включается в Word/Excel, экспорт спецификации и отчёт", () => {
    const data = networkData();
    const spec = buildSpecification(data);
    const statement = buildMaterialStatement(data, spec);
    expect(hasMaterialStatementData(statement)).toBe(true);

    const specSheets = buildSpecSheets(spec, statement);
    expect(specSheets.map((s) => s.name)).toEqual(["Спецификация", "ВОР", "Ведомость материалов"]);
    const materialSheet = specSheets.find((s) => s.name === "Ведомость материалов")!;
    const sheetText = materialSheet.rows.flat().map(String).join("\n");
    expect(sheetText).toContain("Сводная ведомость материалов");
    expect(sheetText).toContain("Площадь и масса воздуховодов по толщине стали");
    expect(sheetText).toContain("Суммарные показатели по системам");
    expect(sheetText).toContain("оценка");

    expect(buildWorkbookSheets(data).map((s) => s.name)).toContain("Ведомость материалов");

    const specBlocks = buildSpecDocBlocks(data);
    expect(
      specBlocks.filter((b) => b.type === "heading").map((b) => (b.type === "heading" ? b.text : "")),
    ).toContain("3. Сводная ведомость материалов");
    expect(
      specBlocks.some(
        (b) =>
          b.type === "table" &&
          b.rows.some((r) => r[0] === "Итого" || r.includes("Итого")),
      ),
    ).toBe(true);

    const reportBlocks = buildProjectDocBlocks(data);
    expect(
      reportBlocks
        .filter((b) => b.type === "heading")
        .map((b) => (b.type === "heading" ? b.text : ""))
        .join("\n"),
    ).toContain("Сводная ведомость материалов");
    expect(reportBlocks.some((b) => b.type === "table" && b.rows.length > 1)).toBe(true);
  });

  it("лист ведомости материалов содержит числовые площади и массы", () => {
    const statement = buildMaterialStatement(networkData());
    const rows = materialStatementSheetRows(statement);
    const header = rows.find((r) => r[0] === "Толщина стали, мм");
    expect(header).toBeDefined();
    const dataRows = rows.filter((r) => typeof r[0] === "number" && typeof r[1] === "number");
    expect(dataRows.length).toBeGreaterThan(0);
  });
});
