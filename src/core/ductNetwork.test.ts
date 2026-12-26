import { describe, it, expect } from "vitest";
import {
  buildSizeCatalog,
  calcDuctNetwork,
  makeRectSize,
  makeRoundSize,
  selectStandardSize,
  type DuctSectionData,
  type NetworkOptions,
} from "./ductNetwork";
import { DUCT_ZETA_LIBRARY, ROUND_DIAMETERS_MM } from "../norms/ducts";

const sizes = buildSizeCatalog(ROUND_DIAMETERS_MM, []);
const baseOptions: NetworkOptions = {
  sizes,
  zetaLibrary: DUCT_ZETA_LIBRARY,
  velocityLimitMainMs: 8,
  velocityLimitBranchMs: 5,
  maxMismatchPercent: 10,
  reservePercent: 10,
  equipmentLossPa: 100,
  roughnessM: 0.00015,
};

const section = (over: Partial<DuctSectionData> & { id: string; name: string }): DuctSectionData => ({
  parentId: null,
  flowM3h: 0,
  lengthM: 5,
  kind: "branch",
  shape: "round",
  sizing: "auto",
  fittings: [],
  ...over,
});

describe("типоразмеры", () => {
  it("каталог отсортирован по площади", () => {
    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i]!.areaM2).toBeGreaterThanOrEqual(sizes[i - 1]!.areaM2);
    }
  });

  it("1000 м³/ч при v ≤ 8 м/с → минимальный круглый ⌀ 250 мм", () => {
    const s = selectStandardSize(1000, 8, "round", sizes)!;
    expect(s.shape).toBe("round");
    expect(s.diameterMm).toBe(250);
    expect(1000 / 3600 / s.areaM2).toBeLessThanOrEqual(8);
  });

  it("500 м³/ч при v ≤ 5 м/с → ⌀ 200 мм (⌀ 160 не проходит)", () => {
    const s = selectStandardSize(500, 5, "round", sizes)!;
    expect(s.diameterMm).toBe(200);
    expect(500 / 3600 / s.areaM2).toBeLessThanOrEqual(5);
    expect(500 / 3600 / makeRoundSize(160).areaM2).toBeGreaterThan(5);
  });

  it("нулевой расход → наименьший типоразмер", () => {
    const s = selectStandardSize(0, 5, "round", sizes)!;
    expect(s.diameterMm).toBe(100);
  });

  it("прямоугольный типоразмер подбирается по площади", () => {
    const s = selectStandardSize(1000, 5, "rect", buildSizeCatalog([], [{ widthMm: 200, heightMm: 200 }, { widthMm: 300, heightMm: 200 }]))!;
    expect(s.shape).toBe("rect");
    expect(s.widthMm).toBe(300);
    expect(s.heightMm).toBe(200);
  });
});

describe("сеть воздуховодов", () => {
  const sections: DuctSectionData[] = [
    section({ id: "main", name: "Магистраль", flowM3h: 1500, lengthM: 10, kind: "main" }),
    section({
      id: "a",
      name: "Ветвь A",
      parentId: "main",
      flowM3h: 1000,
      lengthM: 20,
      fittings: [{ id: "elbow90round", count: 4 }],
    }),
    section({
      id: "b",
      name: "Ветвь B",
      parentId: "main",
      flowM3h: 500,
      lengthM: 3,
      fittings: [{ id: "elbow90round", count: 2 }],
    }),
  ];

  it("считает участки, подбирает минимальные сечения по скорости", () => {
    const r = calcDuctNetwork(sections, baseOptions);
    expect(r.errors).toEqual([]);
    expect(r.sections).toHaveLength(3);
    const main = r.sections.find((s) => s.section.id === "main")!;
    const a = r.sections.find((s) => s.section.id === "a")!;
    const b = r.sections.find((s) => s.section.id === "b")!;
    expect(main.size.diameterMm).toBe(315);
    expect(a.size.diameterMm).toBe(315);
    expect(b.size.diameterMm).toBe(200);
    expect(main.autoSelected).toBe(true);
    expect(main.velocityOk).toBe(true);
    expect(a.velocityOk).toBe(true);
    expect(b.velocityOk).toBe(true);
    expect(main.zetaTotal).toBe(0);
    expect(a.zetaTotal).toBeCloseTo(0.8, 6);
  });

  it("потери по пути и требуемый напор", () => {
    const r = calcDuctNetwork(sections, baseOptions);
    const main = r.sections.find((s) => s.section.id === "main")!;
    const a = r.sections.find((s) => s.section.id === "a")!;
    const worst = r.sections.find((s) => s.section.id === r.worstLeafId)!;
    expect(r.worstLeafId).toBe("a");
    expect(worst.pathLossPa).toBeCloseTo(a.pathLossPa, 6);
    expect(r.networkLossPa).toBeCloseTo(main.totalPa + a.totalPa, 6);
    expect(r.requiredPressurePa).toBeCloseTo((r.networkLossPa + 100) * 1.1, 6);
    expect(r.totalFlowM3h).toBeCloseTo(1500, 6);
    expect(r.requiredFlowM3h).toBeCloseTo(1500, 6);
    expect(r.worstPathIds).toEqual(["main", "a"]);
  });

  it("увязка ветвей: невязка считается от наиболее нагруженной ветви", () => {
    const r = calcDuctNetwork(sections, baseOptions);
    const rowA = r.mismatches.find((m) => m.sectionId === "a")!;
    const rowB = r.mismatches.find((m) => m.sectionId === "b")!;
    expect(rowA.ok).toBe(true);
    expect(rowA.mismatchPercent).toBeCloseTo(0, 6);
    expect(rowB.mismatchPercent).toBeGreaterThan(10);
    expect(rowB.ok).toBe(false);
    expect(rowB.requiredDampingPa).toBeGreaterThan(0);
    expect(rowB.recommendation).toContain("Диафрагма");
  });

  it("ручное сечение: скорость выше допустимой даёт предупреждение", () => {
    const manual: DuctSectionData[] = [
      section({
        id: "small",
        name: "Тесная ветвь",
        flowM3h: 1000,
        kind: "branch",
        sizing: "manual",
        diameterMm: 100,
      }),
    ];
    const r = calcDuctNetwork(manual, baseOptions);
    expect(r.sections).toHaveLength(1);
    const s = r.sections[0]!;
    expect(s.autoSelected).toBe(false);
    expect(s.velocityMs).toBeGreaterThan(30);
    expect(s.velocityOk).toBe(false);
    expect(r.velocityWarnings).toBe(1);
    expect(r.warnings[0]).toContain("выше допустимой");
  });

  it("пустая сеть — ошибка в errors", () => {
    const r = calcDuctNetwork([], baseOptions);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.sections).toHaveLength(0);
  });

  it("цикл в топологии не вешает расчёт", () => {
    const cyclic: DuctSectionData[] = [
      section({ id: "x", name: "X", parentId: "y", flowM3h: 100 }),
      section({ id: "y", name: "Y", parentId: "x", flowM3h: 100 }),
    ];
    const r = calcDuctNetwork(cyclic, baseOptions);
    expect(r.errors.some((e) => e.includes("циклическая"))).toBe(true);
    expect(r.sections.length).toBeGreaterThan(0);
  });

  it("прямоугольное сечение задаётся и считается", () => {
    const rect: DuctSectionData[] = [
      section({
        id: "r",
        name: "Прямоугольная ветвь",
        flowM3h: 1000,
        kind: "branch",
        sizing: "manual",
        shape: "rect",
        widthMm: 400,
        heightMm: 200,
      }),
    ];
    const r = calcDuctNetwork(rect, baseOptions);
    expect(r.sections[0]!.sizeLabel).toBe("400×200 мм");
    expect(makeRectSize(400, 200).areaM2).toBeCloseTo(0.08, 6);
  });

  it("одиночный участок без ответвлений: невязка 0", () => {
    const r = calcDuctNetwork([section({ id: "one", name: "Один", flowM3h: 500 })], baseOptions);
    expect(r.sections).toHaveLength(1);
    expect(r.mismatches).toHaveLength(1);
    expect(r.mismatches[0]!.mismatchPercent).toBeCloseTo(0, 6);
    expect(r.mismatches[0]!.ok).toBe(true);
  });
});
