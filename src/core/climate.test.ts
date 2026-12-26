import { describe, it, expect } from "vitest";
import { calcOutsideAir, outsideAirPoint } from "./climate";

describe("наружный климат", () => {
  const r = calcOutsideAir({
    cold: { tC: -25, hKJkg: -25.1, windMs: 4.9 },
    warm: { tC: 22.6, hKJkg: 45.0, windMs: 3.4 },
  });

  it("расчёт успешен", () => {
    expect(r.ok).toBe(true);
    expect(r.steps.length).toBe(4);
  });

  it("тёплый период: d ≈ 8,76 г/кг, φ ≈ 51 %", () => {
    const warm = r.value!.warm;
    expect(warm.dKgKg * 1000).toBeCloseTo(8.76, 1);
    expect(warm.phi * 100).toBeCloseTo(51, 0);
    expect(warm.rhoKgM3).toBeCloseTo(1.19, 2);
  });

  it("холодный период: влагосодержание около 0,02 г/кг, φ мала", () => {
    const cold = r.value!.cold;
    expect(cold.dKgKg * 1000).toBeCloseTo(0.02, 1);
    expect(cold.phi).toBeLessThan(0.1);
  });

  it("точка по t и h даёт исходную энтальпию", () => {
    const p = outsideAirPoint({ tC: 22.6, hKJkg: 45 });
    expect(p.hKJkg).toBeCloseTo(45, 6);
    expect(p.tC).toBeCloseTo(22.6, 6);
  });

  it("NaN на входе — ошибка", () => {
    const bad = calcOutsideAir({ cold: { tC: NaN, hKJkg: -25 }, warm: { tC: 22, hKJkg: 45 } });
    expect(bad.ok).toBe(false);
  });

  it("нефизичная энтальпия даёт предупреждение о φ > 100 %", () => {
    const over = calcOutsideAir({ cold: { tC: -25, hKJkg: -25 }, warm: { tC: 20, hKJkg: 120 } });
    expect(over.ok).toBe(true);
    expect(over.warnings.length).toBeGreaterThan(0);
  });
});
