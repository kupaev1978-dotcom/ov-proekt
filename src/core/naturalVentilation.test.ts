import { describe, it, expect } from "vitest";
import { calcNaturalVentilation, type NaturalVentInput } from "./naturalVentilation";

function baseInput(overrides: Partial<NaturalVentInput> = {}): NaturalVentInput {
  return {
    systemCode: "ЕВ1",
    name: "Естественная вентиляция",
    heightM: 6,
    indoorTempC: 24,
    outdoorTempC: 20,
    windSpeedMs: 3,
    windCoefficient: 0.6,
    dischargeCoefficient: 0.6,
    inletAreaM2: 1.5,
    outletAreaM2: 1.5,
    requiredFlowM3h: 1000,
    networkLossPa: 0,
    ...overrides,
  };
}

describe("естественная вентиляция", () => {
  it("считает тепловой и ветровой напор и расход через проёмы", () => {
    const res = calcNaturalVentilation(baseInput());
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.indoorDensityKgM3).toBeLessThan(v.outdoorDensityKgM3);
    expect(v.thermalPressurePa).toBeGreaterThan(0);
    expect(v.windPressurePa).toBeCloseTo(0.5 * v.outdoorDensityKgM3 * 9 * 0.6, 6);
    expect(v.totalPressurePa).toBeCloseTo(v.thermalPressurePa + v.windPressurePa, 6);
    expect(v.equivalentAreaM2).toBeCloseTo(1.5 / Math.SQRT2, 6);
    expect(v.flowM3h).toBeGreaterThan(1000);
    expect(v.direction).toBe("up");
    expect(v.meetsRequirements).toBe(true);
    expect(v.requiredEquivalentAreaM2).not.toBeNull();
    expect(v.requiredEquivalentAreaM2!).toBeLessThan(v.equivalentAreaM2);
    expect(v.checks.every((c) => c.ok)).toBe(true);
  });

  it("при обратном перепаде температур и без ветра тяга опрокидывается", () => {
    const res = calcNaturalVentilation(
      baseInput({ indoorTempC: 16, outdoorTempC: 30, windSpeedMs: 0, requiredFlowM3h: 500 }),
    );
    const v = res.value!;
    expect(v.thermalPressurePa).toBeLessThan(0);
    expect(v.windPressurePa).toBe(0);
    expect(v.direction).toBe("down");
    const dirCheck = v.checks.find((c) => c.code === "direction")!;
    expect(dirCheck.ok).toBe(false);
    expect(v.meetsRequirements).toBe(false);
  });

  it("учитывает сопротивление тракта и показывает дефицит расхода", () => {
    const res = calcNaturalVentilation(baseInput({ networkLossPa: 100, requiredFlowM3h: 5000 }));
    const v = res.value!;
    expect(v.openingPressurePa).toBe(0);
    expect(v.flowM3h).toBe(0);
    expect(v.pressureMarginPa).toBeLessThan(0);
    expect(v.checks.find((c) => c.code === "pressure")?.ok).toBe(false);
    expect(v.checks.find((c) => c.code === "flow")?.ok).toBe(false);
    expect(v.meetsRequirements).toBe(false);
  });

  it("возвращает ошибку при нулевой высоте", () => {
    const res = calcNaturalVentilation(baseInput({ heightM: 0 }));
    expect(res.ok).toBe(false);
    expect(res.errors[0]?.code).toBe("BAD_HEIGHT");
  });
});
