import { describe, it, expect } from "vitest";
import { calcFireCategory, classifyBySpecificLoad } from "./fireCategory";

describe("категорирование помещений по пожарной нагрузке", () => {
  it("классифицирует удельную пожарную нагрузку по диапазонам СП 12.13130", () => {
    expect(classifyBySpecificLoad(0)).toBe("Д");
    expect(classifyBySpecificLoad(100)).toBe("В4");
    expect(classifyBySpecificLoad(180)).toBe("В4");
    expect(classifyBySpecificLoad(181)).toBe("В3");
    expect(classifyBySpecificLoad(1400)).toBe("В3");
    expect(classifyBySpecificLoad(1401)).toBe("В2");
    expect(classifyBySpecificLoad(2200)).toBe("В2");
    expect(classifyBySpecificLoad(2201)).toBe("В1");
  });

  it("считает пожарную нагрузку и категорию", () => {
    const res = calcFireCategory({
      roomAreaM2: 20,
      placementAreaM2: 10,
      materials: [{ name: "Древесина", massKg: 100, heatOfCombustionMJkg: 16.7 }],
    });
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.totalFireLoadMJ).toBeCloseTo(1670, 6);
    expect(v.specificLoadMJm2).toBeCloseTo(167, 6);
    expect(v.category).toBe("В4");
    expect(v.steps.length).toBeGreaterThanOrEqual(3);
    expect(res.refs[0]?.clause).toContain("таблица Б.1");
    expect(res.refs[0]?.status).toBe("verified");
    expect(v.warnings.join(" ")).toContain("Б.5");
  });

  it("пустая нагрузка даёт категорию Д, наличие газов — А", () => {
    const empty = calcFireCategory({ roomAreaM2: 20, materials: [] }).value!;
    expect(empty.category).toBe("Д");
    const gas = calcFireCategory({ roomAreaM2: 20, materials: [], hasFlammableGases: true }).value!;
    expect(gas.category).toBe("А");
    expect(gas.warnings.length).toBeGreaterThan(0);
  });

  it("ошибки исходных данных", () => {
    expect(calcFireCategory({ roomAreaM2: 0, materials: [] }).ok).toBe(false);
    expect(calcFireCategory({ roomAreaM2: 10, materials: [{ name: "x", massKg: -1, heatOfCombustionMJkg: 10 }] }).ok).toBe(false);
  });
});
