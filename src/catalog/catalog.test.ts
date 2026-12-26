import { describe, it, expect } from "vitest";
import { DEMO_CATALOGS } from "./demo";
import { catalogTemplateCsv, catalogToCsv, catalogToJson, parseCatalogCsv, parseCatalogJson } from "./io";
import { CATALOG_KINDS, type AhuItem, type FanItem } from "./schema";
import { fanCandidatesFromCatalogs, ahuCandidatesFromCatalogs, grilleCandidatesFromCatalogs } from "../domain/equipment";
import { selectAhus, selectFans, selectGrilles } from "../core/equipmentSelection";

describe("демонстрационный каталог", () => {
  it("содержит все виды каталогов и помечен как демонстрационный", () => {
    for (const kind of CATALOG_KINDS) {
      const cat = DEMO_CATALOGS.find((c) => c.kind === kind);
      expect(cat).toBeDefined();
      expect(cat!.items.length).toBeGreaterThan(3);
      expect(cat!.demo).toBe(true);
      expect(cat!.source).toContain("Демонстрационный");
      expect(cat!.date).not.toBe("");
      for (const item of cat!.items) {
        expect(item.demo).toBe(true);
        expect(item.kind).toBeTruthy();
        expect(item.model.length).toBeGreaterThan(0);
      }
    }
  });

  it("идентификаторы позиций уникальны", () => {
    const ids = DEMO_CATALOGS.flatMap((c) => c.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("кривые вентиляторов корректны: ≥ 5 точек, напор убывает, КПД и мощность заданы", () => {
    const fans = DEMO_CATALOGS.find((c) => c.kind === "fans")!.items as FanItem[];
    expect(fans.length).toBeGreaterThanOrEqual(25);
    for (const f of fans) {
      expect(f.curve.length).toBeGreaterThanOrEqual(5);
      for (let i = 1; i < f.curve.length; i++) {
        expect(f.curve[i]!.qM3h).toBeGreaterThan(f.curve[i - 1]!.qM3h);
        expect(f.curve[i]!.pPa).toBeLessThan(f.curve[i - 1]!.pPa);
      }
      expect(f.efficiencyPeak).toBeGreaterThan(0.4);
      expect(f.motorPowerKw).toBeGreaterThan(0);
      expect(f.noiseDba).toBeGreaterThan(40);
    }
  });

  it("демо-каталоги дают подходящие варианты подбора", () => {
    const fanRes = selectFans(fanCandidatesFromCatalogs(DEMO_CATALOGS), {
      requiredFlowM3h: 2000,
      requiredPressurePa: 400,
      systemPressurePa: 370,
      motorReserve: 1.15,
    });
    expect(fanRes.some((r) => r.ok)).toBe(true);
    expect(fanRes[0]!.fan.catalogName).toContain("Демонстрационный");

    const ahuRes = selectAhus(ahuCandidatesFromCatalogs(DEMO_CATALOGS), {
      flowM3h: 5000,
      requiredPressurePa: 600,
      sectionKinds: ["filter", "heater", "cooler", "fan"],
    });
    expect(ahuRes.some((r) => r.ok)).toBe(true);

    const grilleRes = selectGrilles(grilleCandidatesFromCatalogs(DEMO_CATALOGS), {
      flowM3h: 500,
      grilleType: "supplyGrille",
    });
    expect(grilleRes.some((r) => r.ok)).toBe(true);
    expect(grilleRes.filter((r) => r.ok).every((r) => r.velocityMs <= r.grille.maxVelocityMs)).toBe(true);
  });
});

describe("импорт и экспорт каталогов", () => {
  for (const kind of CATALOG_KINDS) {
    it(`CSV: экспорт → импорт сохраняет позиции (${kind})`, () => {
      const catalog = DEMO_CATALOGS.find((c) => c.kind === kind)!;
      const csv = catalogToCsv(catalog);
      const parsed = parseCatalogCsv(kind, csv, { name: "Импорт", source: "unit-test", date: "2026-01-01" });
      expect(parsed.issues).toEqual([]);
      expect(parsed.catalog).not.toBeNull();
      expect(parsed.catalog!.items).toHaveLength(catalog.items.length);
      expect(parsed.catalog!.items[0]!.model).toBe(catalog.items[0]!.model);
      expect(parsed.catalog!.items[0]!.kind).toBe(catalog.items[0]!.kind);
      expect(parsed.catalog!.source).toBe("unit-test");
    });

    it(`JSON: экспорт → импорт сохраняет позиции (${kind})`, () => {
      const catalog = DEMO_CATALOGS.find((c) => c.kind === kind)!;
      const json = catalogToJson(catalog);
      const parsed = parseCatalogJson(json);
      expect(parsed.issues).toEqual([]);
      expect(parsed.catalog).not.toBeNull();
      expect(parsed.catalog!.kind).toBe(kind);
      expect(parsed.catalog!.items).toHaveLength(catalog.items.length);
    });

    it(`шаблон CSV разбирается без ошибок (${kind})`, () => {
      const parsed = parseCatalogCsv(kind, catalogTemplateCsv(kind), { name: "Шаблон" });
      expect(parsed.issues).toEqual([]);
      expect(parsed.catalog!.items.length).toBeGreaterThan(0);
    });
  }

  it("CSV вентилятора сохраняет кривую Q–H, КПД и мощность", () => {
    const fans = DEMO_CATALOGS.find((c) => c.kind === "fans")!;
    const orig = fans.items[0] as FanItem;
    const parsed = parseCatalogCsv("fans", catalogToCsv(fans));
    const imported = parsed.catalog!.items[0] as FanItem;
    expect(imported.curve).toHaveLength(orig.curve.length);
    expect(imported.curve[0]!.pPa).toBeCloseTo(orig.curve[0]!.pPa, 2);
    expect(imported.motorPowerKw).toBeCloseTo(orig.motorPowerKw, 2);
    expect(imported.efficiencyPeak).toBeCloseTo(orig.efficiencyPeak, 2);
    expect(imported.fanType).toBe(orig.fanType);
    expect(imported.execution).toBe(orig.execution);
  });

  it("JSON установки сохраняет секции", () => {
    const ahus = DEMO_CATALOGS.find((c) => c.kind === "ahus")!;
    const orig = ahus.items[0] as AhuItem;
    const parsed = parseCatalogJson(catalogToJson(ahus));
    const imported = parsed.catalog!.items[0] as AhuItem;
    expect(imported.sections.length).toBe(orig.sections.length);
    expect(imported.sections.map((s) => s.kind)).toEqual(orig.sections.map((s) => s.kind));
    expect(imported.ratedFlowM3h).toBeCloseTo(orig.ratedFlowM3h, 1);
  });

  it("понятные ошибки: нет колонки «Модель», битая кривая, некорректный JSON", () => {
    const noModel = parseCatalogCsv("fans", "Бренд;Расход\nX;1000");
    expect(noModel.catalog).toBeNull();
    expect(noModel.issues[0]).toContain("Модель");

    const broken = parseCatalogCsv("fans", "Модель;Кривая Q–H;Мощность двигателя\nF-1;0:100;1,5");
    expect(broken.catalog).toBeNull();
    expect(broken.issues.some((i) => i.includes("кривая Q–H"))).toBe(true);

    const badJson = parseCatalogJson("{это не json}");
    expect(badJson.catalog).toBeNull();
    expect(badJson.issues[0]).toContain("JSON");

    const wrongKind = parseCatalogJson(JSON.stringify({ kind: "rockets", items: [] }));
    expect(wrongKind.catalog).toBeNull();
    expect(wrongKind.issues[0]).toContain("kind");
  });
});
