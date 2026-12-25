import { describe, it, expect } from "vitest";
import {
  airPoint,
  calcCooling,
  calcHeating,
  calcMixing,
  calcPointFromTRH,
  dewPointC,
  humidityRatioFromRH,
  saturationPressurePa,
  saturationD,
} from "./id";

describe("влажный воздух (i-d)", () => {
  it("давление насыщения при 20 °C ≈ 2333 Па", () => {
    expect(saturationPressurePa(20)).toBeCloseTo(2333, -1);
  });

  it("точка t=20 °C, φ=50 %: d≈7,25 г/кг, h≈38,53 кДж/кг, ρ≈1,199 кг/м³", () => {
    const p = airPoint(20, humidityRatioFromRH(20, 0.5));
    expect(p.dKgKg * 1000).toBeCloseTo(7.25, 1);
    expect(p.hKJkg).toBeCloseTo(38.53, 1);
    expect(p.rhoKgM3).toBeCloseTo(1.199, 2);
    expect(p.phi).toBeCloseTo(0.5, 3);
  });

  it("нагрев 20 → 30 °C: q ≈ 10,19 кДж/кг, d не меняется", () => {
    const r = calcHeating({ tC: 20, dKgKg: 0.007253 }, 30);
    expect(r.ok).toBe(true);
    expect(r.value!.qKJkg).toBeCloseTo(10.19, 1);
    expect(r.value!.to.dKgKg).toBeCloseTo(0.007253, 6);
    expect(r.steps.length).toBeGreaterThanOrEqual(3);
  });

  it("охлаждение ниже точки росы даёт конденсат", () => {
    const r = calcCooling({ tC: 20, dKgKg: 0.007253 }, 5);
    expect(r.ok).toBe(true);
    expect(r.value!.condensateKgKg * 1000).toBeCloseTo(1.85, 1);
    expect(r.value!.qKJkg).toBeCloseTo(-19.95, 0);
  });

  it("охлаждение выше точки росы — без конденсата", () => {
    const r = calcCooling({ tC: 20, dKgKg: 0.007253 }, 15);
    expect(r.ok).toBe(true);
    expect(r.value!.condensateKgKg).toBe(0);
  });

  it("точка росы для d=7,25 г/кг ≈ 9,5 °C", () => {
    expect(dewPointC(0.007253)).toBeCloseTo(9.5, 0);
  });

  it("смешение равных долей 20 °C/7,25 г/кг и 0 °C/3 г/кг: t≈10,0 °C", () => {
    const r = calcMixing({ tC: 20, dKgKg: 0.007253 }, { tC: 0, dKgKg: 0.003 }, 0.5);
    expect(r.ok).toBe(true);
    expect(r.value!.to.tC).toBeCloseTo(10.04, 0);
    expect(r.value!.to.dKgKg * 1000).toBeCloseTo(5.13, 1);
  });

  it("насыщенный воздух при 20 °C: d≈14,66 г/кг", () => {
    expect(saturationD(20) * 1000).toBeCloseTo(14.66, 2);
  });

  it("относительная влажность 100 % даёт d насыщения", () => {
    const r = calcPointFromTRH(20, 1);
    expect(r.ok).toBe(true);
    expect(r.value!.dKgKg).toBeCloseTo(saturationD(20), 6);
  });

  it("ошибки: влажность > 100 % и NaN", () => {
    expect(calcPointFromTRH(20, 1.2).ok).toBe(false);
    expect(calcPointFromTRH(NaN, 0.5).ok).toBe(false);
    expect(calcHeating({ tC: 20, dKgKg: 0.007 }, 10).ok).toBe(false);
    expect(calcCooling({ tC: 20, dKgKg: 0.007 }, 30).ok).toBe(false);
  });
});
