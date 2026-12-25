import { describe, it, expect } from "vitest";
import { calcAirExchange, flowFromHarmful, flowFromMoisture, flowFromSensibleHeat } from "./airExchange";

describe("воздухообмен", () => {
  it("по явным теплоизбыткам: 5000 Вт, Δt=6 K → ≈ 2488 м³/ч", () => {
    const flow = flowFromSensibleHeat(5000, 1.2, 1.005, 26, 20)!;
    expect(flow * 3600).toBeCloseTo(2488, -1);
  });

  it("по влаге: 0,01 кг/с, Δd=0,004 кг/кг → ≈ 7500 м³/ч", () => {
    const flow = flowFromMoisture(0.01, 1.2, 0.01, 0.006)!;
    expect(flow * 3600).toBeCloseTo(7500, -1);
  });

  it("по вредностям: M=2400 мг/ч, ПДК=20 мг/м³, фон=0 → 120 м³/ч", () => {
    const flow = flowFromHarmful(2400e-6 / 3600, 20e-6, 0)!;
    expect(flow * 3600).toBeCloseTo(120, 0);
  });

  it("выбор максимума: кратность 3/ч (270 м³/ч) против 60 м³/ч на человека (240 м³/ч)", () => {
    const r = calcAirExchange({
      volumeM3: 90,
      people: 4,
      areaM2: 30,
      airChangesSupply: 3,
      airChangesExhaust: 2,
      normPerPersonM3h: 60,
      normPerAreaM3h: 3,
    });
    expect(r.ok).toBe(true);
    expect(r.value!.supplyM3h).toBeCloseTo(270, 1);
    expect(r.value!.exhaustM3h).toBeCloseTo(240, 1);
    expect(r.value!.chosenBasis).toBe("airChanges");
    expect(r.value!.bases.length).toBeGreaterThanOrEqual(4);
    expect(r.value!.imbalanceM3h).toBeCloseTo(30, 1);
    expect(r.value!.explanation).toContain("270");
  });

  it("теплоизбытки становятся определяющими, если больше", () => {
    const r = calcAirExchange({
      volumeM3: 90,
      people: 4,
      areaM2: 30,
      airChangesSupply: 3,
      normPerPersonM3h: 60,
      qSensibleW: 5000,
      tExhaustC: 26,
      tSupplyC: 20,
    });
    expect(r.ok).toBe(true);
    expect(r.value!.chosenBasis).toBe("sensibleHeat");
    expect(r.value!.supplyM3h).toBeCloseTo(2488, -1);
  });

  it("нулевые площади и люди не дают NaN", () => {
    const r = calcAirExchange({
      volumeM3: 0,
      people: 0,
      areaM2: 0,
      airChangesSupply: 2,
      airChangesExhaust: 2,
    });
    expect(r.ok).toBe(true);
    expect(Number.isFinite(r.value!.supplyM3s)).toBe(true);
    expect(r.value!.supplyM3h).toBe(0);
  });

  it("нет обоснований — ошибка", () => {
    const r = calcAirExchange({ volumeM3: 50, people: 2, areaM2: 10 });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("NO_BASIS");
  });

  it("только приток без обоснований вытяжки: вытяжка берётся из санитарной нормы", () => {
    const r = calcAirExchange({ volumeM3: 90, people: 4, areaM2: 30, normPerPersonM3h: 60 });
    expect(r.ok).toBe(true);
    expect(r.value!.supplyM3h).toBeCloseTo(240, 1);
    expect(r.value!.exhaustM3h).toBeCloseTo(240, 1);
    expect(r.value!.imbalanceM3h).toBeCloseTo(0, 1);
  });

  it("санитарная норма без людей: поток нулевой, предупреждения нет об ошибке", () => {
    const r = calcAirExchange({ volumeM3: 90, people: 0, areaM2: 0, normPerPersonM3h: 60 });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("NO_BASIS");
  });

  it("отрицательный объём — ошибка", () => {
    expect(calcAirExchange({ volumeM3: -1, people: 0, areaM2: 0, airChangesSupply: 1 }).ok).toBe(false);
  });

  it("обоснование вытяжки показывается отдельно от притока", () => {
    const r = calcAirExchange({
      volumeM3: 18,
      people: 0,
      areaM2: 6,
      airChangesSupply: 0,
      airChangesExhaust: 5,
    });
    expect(r.ok).toBe(true);
    expect(r.value!.supplyM3h).toBe(0);
    expect(r.value!.exhaustM3h).toBeCloseTo(90, 1);
    expect(r.value!.supplyBasisTitle).toBe("По кратности (приток)");
    expect(r.value!.exhaustBasisTitle).toBe("По кратности (вытяжка)");
    expect(r.value!.exhaustBasis).toBe("airChanges");
  });

  it("Δt ≤ 0 — предупреждение, а не деление на ноль", () => {
    const r = calcAirExchange({
      volumeM3: 90,
      people: 0,
      areaM2: 0,
      airChangesSupply: 3,
      qSensibleW: 5000,
      tExhaustC: 20,
      tSupplyC: 20,
    });
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.code === "BAD_DT")).toBe(true);
  });
});
