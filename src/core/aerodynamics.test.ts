import { describe, it, expect } from "vitest";
import { altshulLambda, calcDuctSection, equivalentDiameterRect } from "./aerodynamics";

describe("аэродинамика участка", () => {
  it("эквивалентный диаметр 0,4×0,2 м = 0,267 м", () => {
    expect(equivalentDiameterRect(0.4, 0.2)).toBeCloseTo(0.2667, 3);
  });

  it("λ по Альтшулю для Re=169100, k=0,1 мм, d=0,5 м ≈ 0,0172", () => {
    expect(altshulLambda(169100, 0.0001, 0.5)).toBeCloseTo(0.01723, 4);
  });

  it("круглый участок d=0,5 м, L=1 м³/с, l=10 м, Σζ=2: v≈5,09 м/с, Δp≈36,5 Па", () => {
    const r = calcDuctSection({
      flowM3s: 1,
      lengthM: 10,
      diameterM: 0.5,
      sumZeta: 2,
      rhoKgM3: 1.2,
    });
    expect(r.ok).toBe(true);
    expect(r.value!.velocityMs).toBeCloseTo(5.09, 2);
    expect(r.value!.frictionPa).toBeCloseTo(5.36, 1);
    expect(r.value!.localPa).toBeCloseTo(31.12, 1);
    expect(r.value!.totalPa).toBeCloseTo(36.48, 0);
    expect(r.steps.length).toBe(8);
  });

  it("прямоугольный участок 0,4×0,2 м, L=0,5 м³/с: A=0,08 м², v=6,25 м/с", () => {
    const r = calcDuctSection({ flowM3s: 0.5, lengthM: 5, widthM: 0.4, heightM: 0.2 });
    expect(r.ok).toBe(true);
    expect(r.value!.areaM2).toBeCloseTo(0.08, 6);
    expect(r.value!.velocityMs).toBeCloseTo(6.25, 2);
  });

  it("нулевой расход даёт нулевые потери, без NaN", () => {
    const r = calcDuctSection({ flowM3s: 0, lengthM: 5, diameterM: 0.3 });
    expect(r.ok).toBe(true);
    expect(r.value!.totalPa).toBe(0);
    expect(Number.isFinite(r.value!.lambda)).toBe(true);
  });

  it("ошибки: нет размеров, отрицательный расход, нулевой диаметр", () => {
    expect(calcDuctSection({ flowM3s: 1, lengthM: 5 }).ok).toBe(false);
    expect(calcDuctSection({ flowM3s: -1, lengthM: 5, diameterM: 0.3 }).ok).toBe(false);
    expect(calcDuctSection({ flowM3s: 1, lengthM: 5, diameterM: 0 }).ok).toBe(false);
  });

  it("потери растут с расходом", () => {
    const a = calcDuctSection({ flowM3s: 0.5, lengthM: 5, diameterM: 0.4 });
    const b = calcDuctSection({ flowM3s: 1.0, lengthM: 5, diameterM: 0.4 });
    expect(b.value!.totalPa).toBeGreaterThan(a.value!.totalPa);
  });
});
