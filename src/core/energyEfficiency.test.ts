import { describe, it, expect } from "vitest";
import {
  calcEnergyEfficiency,
  monthlyOutdoorTemperatures,
  DEFAULT_ENERGY_TARGETS,
  type EnergyEfficiencyInput,
} from "./energyEfficiency";

function baseInput(overrides: Partial<EnergyEfficiencyInput> = {}): EnergyEfficiencyInput {
  return {
    systems: [
      {
        code: "П1",
        kind: "supply",
        flowM3h: 3600,
        pressurePa: 500,
        pressureSource: "network",
        fanEfficiency: 0.65,
        motorEfficiency: 0.9,
      },
    ],
    tColdC: -25,
    tWarmC: 25,
    hoursPerDay: 12,
    daysPerWeek: 5,
    fanLoadFactor: 0.8,
    motorEfficiency: 0.9,
    heatingCop: 1,
    coolingCop: 2.5,
    indoorTempC: 21,
    supplyTempC: 16,
    totalAreaM2: 100,
    ...overrides,
  };
}

describe("расчёт энергоэффективности и годового энергопотребления", () => {
  it("среднемесячная температура: январь — холодный период, июль — тёплый", () => {
    const temps = monthlyOutdoorTemperatures(-25, 25);
    expect(temps).toHaveLength(12);
    expect(temps[0]).toBeCloseTo(-25, 6);
    expect(temps[6]).toBeCloseTo(25, 6);
  });

  it("пустой проект: нулевые показатели и проверки без данных", () => {
    const res = calcEnergyEfficiency(baseInput({ systems: [] }));
    expect(res.annualTotalKwh).toBe(0);
    expect(res.specificFanPowerKwPerM3s).toBe(0);
    expect(res.monthly).toHaveLength(12);
    expect(res.checks.find((c) => c.code === "sfp")?.ok).toBeNull();
    expect(res.checks.every((c) => c.status === "needs_check")).toBe(true);
    expect(res.specificAnnualKwhPerM2).toBe(0);
  });

  it("мощность вентилятора, SFP и годовое потребление считаются по расходу, напору и режиму", () => {
    const res = calcEnergyEfficiency(baseInput());
    const designPower = 500 / (1000 * 0.65 * 0.9);
    const hours = 365 * (5 / 7) * 12;
    expect(res.designFanPowerKw).toBeCloseTo(designPower, 6);
    expect(res.specificFanPowerKwPerM3s).toBeCloseTo(designPower, 6);
    expect(res.annualHours).toBeCloseTo(hours, 6);
    expect(res.annualFanKwh).toBeCloseTo(designPower * 0.8 * hours, 4);
    expect(res.monthly.reduce((s, m) => s + m.totalKwh, 0)).toBeCloseTo(res.annualTotalKwh, 4);
    expect(res.annualTotalKwh).toBeCloseTo(
      res.annualFanKwh + res.annualHeatingKwh + res.annualCoolingKwh,
      4,
    );
    expect(res.annualHeatingKwh).toBeGreaterThan(0);
    expect(res.annualCoolingKwh).toBeGreaterThan(0);
    expect(res.specificAnnualKwhPerM2).toBeCloseTo(res.annualTotalKwh / 100, 6);
    expect(res.checks.find((c) => c.code === "sfp")?.ok).toBe(true);
    expect(res.checks.find((c) => c.code === "recovery")?.ok).toBe(false);
    expect(res.assumptions.length).toBeGreaterThan(0);
  });

  it("рекуперация снижает годовое потребление, а экономия равна разнице без рекуперации", () => {
    const without = calcEnergyEfficiency(baseInput({ systems: [{ ...baseInput().systems[0]!, hasRecovery: false }] }));
    const withRec = calcEnergyEfficiency(
      baseInput({
        systems: [{ ...baseInput().systems[0]!, hasRecovery: true, recoveryEfficiency: 0.6 }],
      }),
    );
    expect(withRec.annualHeatingKwh).toBeLessThan(without.annualHeatingKwh);
    expect(withRec.annualCoolingKwh).toBeLessThan(without.annualCoolingKwh);
    expect(withRec.annualRecoverySavingKwh).toBeGreaterThan(0);
    expect(withRec.annualTotalKwh + withRec.annualRecoverySavingKwh).toBeCloseTo(without.annualTotalKwh, 4);
    expect(withRec.checks.find((c) => c.code === "recovery")?.ok).toBe(true);
  });

  it("высокий напор и низкий КПД дают превышение целевого SFP", () => {
    const res = calcEnergyEfficiency(
      baseInput({
        systems: [
          {
            code: "В1",
            kind: "exhaust",
            flowM3h: 3600,
            pressurePa: 3000,
            pressureSource: "network",
            fanEfficiency: 0.6,
          },
        ],
      }),
    );
    const sys = res.systems[0]!;
    expect(sys.specificFanPowerKwPerM3s).toBeGreaterThan(DEFAULT_ENERGY_TARGETS.sfpMaxKwPerM3s);
    expect(sys.checkOk).toBe(false);
    expect(res.checks.find((c) => c.code === "sfp")?.ok).toBe(false);
    expect(sys.annualHeatingKwh).toBe(0);
    expect(sys.annualCoolingKwh).toBe(0);
  });
});
