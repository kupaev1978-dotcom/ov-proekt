import { describe, it, expect } from "vitest";
import { DEMO_CATALOGS, demoFanCurve } from "./demo";
import { VERIFIED_CATALOGS } from "./verified";
import { catalogItemsChecksum } from "./checksum";
import { catalogTemplateCsv, catalogToCsv, catalogToJson, parseCatalogCsv, parseCatalogJson } from "./io";
import { CATALOG_KINDS, type AhuItem, type CatalogRecord, type FanItem } from "./schema";
import { catalogSourceText } from "../core/catalogRef";
import { fanCandidatesFromCatalogs, ahuCandidatesFromCatalogs, grilleCandidatesFromCatalogs, pumpCandidatesFromCatalogs, valveCandidatesFromCatalogs } from "../domain/equipment";
import { selectAhus, selectFans, selectGrilles } from "../core/equipmentSelection";

const VERIFIED_FAN: FanItem = {
  id: "verified-fan-1",
  kind: "fan",
  brand: "ИНТЕХ",
  manufacturer: "ИНТЕХ",
  model: "Р-1000",
  name: "Вентилятор радиальный Р-1000",
  source: "Официальный каталог производителя",
  sourceUrl: "https://example.org/catalog/fans",
  documentRevision: "2025-01",
  date: "2025-01-15",
  verifiedAt: "2026-12-26",
  verificationStatus: "verified",
  demo: false,
  fanType: "radial",
  execution: "normal",
  flowMinM3h: 100,
  flowMaxM3h: 1000,
  pressureMaxPa: 500,
  efficiencyPeak: 0.7,
  rpm: 1450,
  motorPowerKw: 0.75,
  noiseDba: 70,
  maxTempC: 80,
  curve: demoFanCurve(1000, 500, 0.7),
};

const VERIFIED_FAN_CATALOG: CatalogRecord = {
  id: "verified-fans-test",
  name: "Вентиляторы ИНТЕХ (проверено)",
  kind: "fans",
  manufacturer: "ИНТЕХ",
  source: "Официальный каталог производителя",
  sourceUrl: "https://example.org/catalog/fans",
  date: "2025-01-15",
  version: "2025-01",
  verifiedAt: "2026-12-26",
  verificationStatus: "verified",
  checksum: catalogItemsChecksum([VERIFIED_FAN]),
  demo: false,
  items: [VERIFIED_FAN],
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
};

describe("демонстрационный каталог", () => {
  it("содержит все виды каталогов и помечен как демонстрационный", () => {
    for (const kind of CATALOG_KINDS) {
      const cat = DEMO_CATALOGS.find((c) => c.kind === kind);
      expect(cat).toBeDefined();
      expect(cat!.items.length).toBeGreaterThan(3);
      expect(cat!.demo).toBe(true);
      expect(cat!.source).toContain("Демонстрационный");
      expect(cat!.date).not.toBe("");
      expect(cat!.manufacturer).toBe("ДЕМО");
      expect(cat!.verificationStatus).toBe("needs_check");
      expect(cat!.checksum).toBe(catalogItemsChecksum(cat!.items));
      for (const item of cat!.items) {
        expect(item.demo).toBe(true);
        expect(item.kind).toBeTruthy();
        expect(item.model.length).toBeGreaterThan(0);
        expect(item.manufacturer).toBeTruthy();
        expect(item.verificationStatus).toBe("needs_check");
      }
    }
  });

  it("встроенные проверенные каталоги хранятся отдельно от демонстрационных", () => {
    expect(Array.isArray(VERIFIED_CATALOGS)).toBe(true);
    const demoIds = new Set(DEMO_CATALOGS.map((c) => c.id));
    for (const cat of VERIFIED_CATALOGS) {
      expect(demoIds.has(cat.id)).toBe(false);
      expect(cat.demo).toBe(false);
      expect(cat.verificationStatus).toBe("verified");
      expect(cat.manufacturer.trim().length).toBeGreaterThan(0);
      expect(cat.sourceUrl).toBeTruthy();
      expect(cat.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(cat.version || cat.date).toBeTruthy();
      expect(cat.checksum).toBe(catalogItemsChecksum(cat.items));
      for (const item of cat.items) {
        expect(item.demo).not.toBe(true);
        expect(item.verificationStatus).toBe("verified");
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

  it("демо-каталоги содержат арматуру с Kv/настройкой и насосы с NPSHr", () => {
    const valves = valveCandidatesFromCatalogs(DEMO_CATALOGS);
    expect(valves.some((v) => v.valveType === "balancingValve" && (v.settingCurve?.length ?? 0) >= 2)).toBe(true);
    expect(valves.some((v) => v.valveType === "controlValve" && v.kvM3h > 0)).toBe(true);
    const pumps = pumpCandidatesFromCatalogs(DEMO_CATALOGS);
    expect(pumps.length).toBeGreaterThan(3);
    expect(pumps.every((p) => p.npshRequiredM !== undefined && p.npshRequiredM > 0)).toBe(true);

    const valvesCatalog = DEMO_CATALOGS.find((c) => c.kind === "valves")!;
    const parsedValves = parseCatalogCsv("valves", catalogToCsv(valvesCatalog));
    expect(parsedValves.issues).toEqual([]);
    const balancing = parsedValves.catalog!.items.find(
      (i) => i.kind === "valve" && i.valveType === "balancingValve" && (i.settingCurve?.length ?? 0) >= 2,
    );
    expect(balancing).toBeDefined();

    const pumpsCatalog = DEMO_CATALOGS.find((c) => c.kind === "pumps")!;
    const parsedPumps = parseCatalogCsv("pumps", catalogToCsv(pumpsCatalog));
    expect(parsedPumps.issues).toEqual([]);
    const firstPump = parsedPumps.catalog!.items[0]!;
    expect(firstPump.kind).toBe("pump");
    if (firstPump.kind === "pump") expect(firstPump.npshRequiredM).toBeGreaterThan(0);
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
    expect(orig.ratedFlowM3h).toBeDefined();
    expect(imported.ratedFlowM3h).toBeCloseTo(orig.ratedFlowM3h!, 1);
  });

  it("JSON и CSV сохраняют паспорт источника проверенного каталога и контрольную сумму", () => {
    const fromJson = parseCatalogJson(catalogToJson(VERIFIED_FAN_CATALOG));
    expect(fromJson.issues).toEqual([]);
    const catJson = fromJson.catalog!;
    expect(catJson.manufacturer).toBe("ИНТЕХ");
    expect(catJson.sourceUrl).toBe("https://example.org/catalog/fans");
    expect(catJson.version).toBe("2025-01");
    expect(catJson.date).toBe("2025-01-15");
    expect(catJson.verifiedAt).toBe("2026-12-26");
    expect(catJson.verificationStatus).toBe("verified");
    expect(catJson.demo).toBe(false);
    expect(catJson.checksum).toBe(catalogItemsChecksum(catJson.items));
    const itemJson = catJson.items[0] as FanItem;
    expect(itemJson.manufacturer).toBe("ИНТЕХ");
    expect(itemJson.sourceUrl).toBe("https://example.org/catalog/fans");
    expect(itemJson.verificationStatus).toBe("verified");
    expect(itemJson.verifiedAt).toBe("2026-12-26");

    const fromCsv = parseCatalogCsv("fans", catalogToCsv(VERIFIED_FAN_CATALOG));
    expect(fromCsv.issues).toEqual([]);
    const catCsv = fromCsv.catalog!;
    expect(catCsv.manufacturer).toBe("ИНТЕХ");
    expect(catCsv.sourceUrl).toBe("https://example.org/catalog/fans");
    expect(catCsv.version).toBe("2025-01");
    expect(catCsv.verifiedAt).toBe("2026-12-26");
    expect(catCsv.verificationStatus).toBe("verified");
    expect(catCsv.demo).toBe(false);
    expect(catCsv.checksum).toBe(catalogItemsChecksum(catCsv.items));
    const itemCsv = catCsv.items[0] as FanItem;
    expect(itemCsv.manufacturer).toBe("ИНТЕХ");
    expect(itemCsv.sourceUrl).toBe("https://example.org/catalog/fans");
    expect(itemCsv.verificationStatus).toBe("verified");
    expect(itemCsv.demo).toBe(false);
  });

  it("импорт не смешивает проверенные и непроверенные позиции", () => {
    const mixedJson = JSON.stringify({
      kind: "fans",
      meta: { name: "Смешанный каталог", source: "test" },
      items: [
        { ...VERIFIED_FAN, id: "f-verified", model: "F-VER", verificationStatus: "verified", demo: false },
        { ...VERIFIED_FAN, id: "f-check", model: "F-CHECK", verificationStatus: "needs_check", verifiedAt: undefined, demo: false },
      ],
    });
    const json = parseCatalogJson(mixedJson);
    expect(json.issues).toEqual([]);
    expect(json.catalog!.verificationStatus).toBe("verified");
    expect(json.catalog!.items.map((i) => i.model)).toEqual(["F-VER"]);
    expect(json.additionalCatalogs).toHaveLength(1);
    expect(json.additionalCatalogs![0]!.verificationStatus).toBe("needs_check");
    expect(json.additionalCatalogs![0]!.items.map((i) => i.model)).toEqual(["F-CHECK"]);
    for (const cat of [json.catalog!, ...json.additionalCatalogs!]) {
      expect(cat.items.every((i) => i.verificationStatus === cat.verificationStatus)).toBe(true);
    }

    const csv = parseCatalogCsv(
      "fans",
      [
        "Модель;Производитель;Кривая Q–H;Мощность двигателя;Статус проверки;Дата проверки;Демо",
        'F-VER;ИНТЕХ;"0:500;100:200";0,75;проверено;2026-12-26;нет',
        'F-CHECK;ИНТЕХ;"0:400;100:150";0,55;требует сверки;;нет',
      ].join("\n"),
    );
    expect(csv.issues).toEqual([]);
    expect(csv.catalog!.items).toHaveLength(1);
    expect(csv.catalog!.items[0]!.model).toBe("F-VER");
    expect(csv.catalog!.verificationStatus).toBe("verified");
    expect(csv.additionalCatalogs).toHaveLength(1);
    expect(csv.additionalCatalogs![0]!.verificationStatus).toBe("needs_check");
    expect(csv.additionalCatalogs![0]!.items[0]!.model).toBe("F-CHECK");
  });

  it("подбор и строка источника показывают производителя, модель, источник и статус проверки", () => {
    const verified = fanCandidatesFromCatalogs([VERIFIED_FAN_CATALOG])[0]!;
    expect(verified.catalogRef?.manufacturer).toBe("ИНТЕХ");
    expect(verified.catalogRef?.sourceUrl).toBe("https://example.org/catalog/fans");
    expect(verified.catalogRef?.verificationStatus).toBe("verified");
    const text = catalogSourceText(verified);
    expect(text).toContain("ИНТЕХ");
    expect(text).toContain("https://example.org/catalog/fans");
    expect(text).toContain("проверено");
    expect(text).toContain("2026-12-26");
    expect(text).not.toContain("демо");

    const demo = fanCandidatesFromCatalogs(DEMO_CATALOGS)[0]!;
    const demoText = catalogSourceText(demo);
    expect(demoText).toContain("ДЕМО");
    expect(demoText).toContain("демо");
    expect(demoText).toContain("требует сверки");
  });

  it("каталог «Интех» содержит установки ИНТЕХ и ЭКОТЕХ с официальными источниками и пометками «нет данных»", () => {
    const ahus = VERIFIED_CATALOGS.find((c) => c.id === "intech-ahus");
    expect(ahus).toBeDefined();
    expect(ahus!.manufacturer).toContain("Интех");
    expect(ahus!.sourceUrl).toContain("intechvent.ru");
    expect(ahus!.verificationStatus).toBe("verified");
    expect(ahus!.demo).toBe(false);
    expect(ahus!.items.length).toBeGreaterThanOrEqual(90);

    const models = ahus!.items.map((i) => i.model);
    expect(models.some((m) => m.includes("ИНТЕХ") && m.includes("МВУ ПР"))).toBe(true);
    expect(models.some((m) => m.includes("ЭКОТЕХ") && m.includes("МВУ ПР"))).toBe(true);
    expect(models.some((m) => m.includes("ЭКОТЕХ") && m.includes("МВУ ПРВТ"))).toBe(true);
    expect(models.some((m) => m.includes("ВУПР"))).toBe(true);
    expect(models.some((m) => m.includes("ВУВТ"))).toBe(true);
    const ahuItems = ahus!.items.filter((i): i is AhuItem => i.kind === "ahu");
    expect(ahuItems).toHaveLength(ahus!.items.length);
    expect(Math.min(...ahuItems.map((i) => i.flowMinM3h))).toBeLessThanOrEqual(300);
    expect(Math.max(...ahuItems.map((i) => i.flowMaxM3h))).toBeGreaterThanOrEqual(100000);

    for (const raw of ahus!.items) {
      expect(raw.kind).toBe("ahu");
      if (raw.kind !== "ahu") continue;
      expect(raw.manufacturer).toBe("Вентиляционный завод «Интех»");
      expect(raw.source).toContain("intechvent.ru");
      expect(raw.sourceUrl).toContain("intechvent.ru");
      expect(raw.verifiedAt).toBe("2026-12-26");
      expect(raw.verificationStatus).toBe("verified");
      expect(raw.demo).toBe(false);
      expect(raw.ratedFlowM3h).toBeUndefined();
      expect(raw.maxPressurePa).toBeUndefined();
      expect(raw.faceAreaM2).toBeUndefined();
      expect(raw.maxSectionVelocityMs).toBeUndefined();
      expect(raw.notes).toContain("нет данных");
      const kinds = raw.sections.map((s) => s.kind);
      expect(kinds).toContain("filter");
      expect(kinds).toContain("fan");
      expect(kinds).toContain("valve");
      expect(raw.sections.every((s) => s.pressureAtRatedPa === undefined)).toBe(true);
      expect(raw.sections.every((s) => typeof s.note === "string" && s.note.length > 0)).toBe(true);
      const isSupplyExhaust =
        raw.model.includes("ПРВТ") || (raw.model.includes(" ВУ ") && !raw.model.includes("ВУПР") && !raw.model.includes("ВУВТ"));
      if (isSupplyExhaust) {
        expect(kinds).toContain("recovery");
        expect(raw.recoveryEfficiency).toBeCloseTo(0.87, 2);
      }
      if (raw.model.includes("МВУ ПР ") || raw.model.includes("ВУПР ")) {
        expect(kinds).toContain("heater");
        expect(kinds).toContain("cooler");
      }
    }

    const filters = VERIFIED_CATALOGS.find((c) => c.id === "intech-filters");
    expect(filters).toBeDefined();
    expect(filters!.items.length).toBeGreaterThanOrEqual(3);
    expect(filters!.items.some((i) => i.kind === "filter" && i.model.includes("ФБО"))).toBe(true);
    const valves = VERIFIED_CATALOGS.find((c) => c.id === "intech-valves");
    expect(valves).toBeDefined();
    expect(valves!.items.some((i) => i.kind === "valve" && i.model.includes("Клапан-жалюзи"))).toBe(true);
    const silencers = VERIFIED_CATALOGS.find((c) => c.id === "intech-silencers");
    expect(silencers).toBeDefined();
    expect(silencers!.items.filter((i) => i.kind === "silencer").map((i) => i.kind === "silencer" ? i.lengthMm : 0).sort((a, b) => a - b)).toEqual([500, 1000]);
    for (const cat of [filters!, valves!, silencers!]) {
      expect(cat.manufacturer).toContain("Интех");
      expect(cat.sourceUrl).toContain("intechvent.ru");
      expect(cat.verifiedAt).toBe("2026-12-26");
      expect(cat.verificationStatus).toBe("verified");
    }
  });

  it("подбор установки использует каталог «Интех» и не выдумывает отсутствующие характеристики", () => {
    const ahus = VERIFIED_CATALOGS.find((c) => c.id === "intech-ahus")!;
    const candidates = ahuCandidatesFromCatalogs([ahus]);
    const results = selectAhus(candidates, {
      flowM3h: 5000,
      requiredPressurePa: 800,
      sectionKinds: ["filter", "heater", "cooler", "recovery"],
    });
    const ok = results.filter((r) => r.ok);
    expect(ok.length).toBeGreaterThan(0);
    const r = ok[0]!;
    expect(r.ahu.manufacturer).toContain("Интех");
    expect(r.ahu.sourceUrl).toContain("intechvent.ru");
    expect(r.ahu.maxPressurePa).toBeUndefined();
    expect(r.sectionVelocityMs).toBeNull();
    expect(r.estimatedPressurePa).toBeNull();
    expect(r.pressureMarginPercent).toBeNull();
    expect(r.warnings.join(" ")).toContain("нет данных");
    expect(r.sections.every((s) => s.pressurePa === null)).toBe(true);
    expect(r.sections.some((s) => typeof s.note === "string" && s.note.length > 0)).toBe(true);
    const source = catalogSourceText(r.ahu);
    expect(source).toContain("Интех");
    expect(source).toContain("intechvent.ru");
    expect(source).toContain("проверено");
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
