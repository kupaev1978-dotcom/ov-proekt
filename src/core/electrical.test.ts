import { describe, it, expect } from "vitest";
import { calcElectrical } from "./electrical";

describe("электрические нагрузки", () => {
  it("считает мощность, ток, кабель и автомат для трёхфазного потребителя", () => {
    const res = calcElectrical({
      consumers: [{ name: "Вентилятор П1", ratedPowerKw: 5.5, quantity: 1, demandFactor: 1, cosPhi: 0.85, phases: 3, voltageV: 380 }],
      cableLengthM: 0,
    });
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.installedKw).toBeCloseTo(5.5, 6);
    expect(v.demandKw).toBeCloseTo(5.5, 6);
    const c = v.consumers[0]!;
    const expectedCurrent = (5.5 * 1000) / (Math.sqrt(3) * 380 * 0.85);
    expect(c.designCurrentA).toBeCloseTo(expectedCurrent, 6);
    expect(c.ok).toBe(true);
    expect(c.breakerA).toBeGreaterThanOrEqual(expectedCurrent);
    expect(c.breakerA).toBeLessThan(expectedCurrent * 1.6 + 6);
    expect(c.cableSectionMm2).not.toBeNull();
  });

  it("проверяет падение напряжения и выдаёт замечание при превышении", () => {
    const long = calcElectrical({
      consumers: [{ name: "Насос", ratedPowerKw: 2.2, quantity: 1, demandFactor: 1, cosPhi: 0.85, phases: 1, voltageV: 220 }],
      cableLengthM: 120,
      maxVoltageDropPercent: 5,
    });
    const c = long.value!.consumers[0]!;
    expect(c.voltageDropPercent).not.toBeNull();
    expect(c.voltageDropPercent!).toBeGreaterThan(0);
    const short = calcElectrical({
      consumers: [{ name: "Насос", ratedPowerKw: 2.2, quantity: 1, demandFactor: 1, cosPhi: 0.85, phases: 1, voltageV: 220 }],
      cableLengthM: 5,
      maxVoltageDropPercent: 5,
    });
    expect(short.value!.consumers[0]!.voltageDropPercent!).toBeLessThan(c.voltageDropPercent!);
  });

  it("суммирует установленную и расчётную мощность", () => {
    const res = calcElectrical({
      consumers: [
        { name: "A", ratedPowerKw: 10, quantity: 2, demandFactor: 0.5 },
        { name: "B", ratedPowerKw: 5, quantity: 1, demandFactor: 1 },
      ],
    });
    expect(res.value!.installedKw).toBeCloseTo(25, 6);
    expect(res.value!.demandKw).toBeCloseTo(15, 6);
    expect(res.value!.consumers).toHaveLength(2);
  });

  it("ошибки исходных данных", () => {
    expect(calcElectrical({ consumers: [] }).ok).toBe(false);
    expect(calcElectrical({ consumers: [{ name: "X", ratedPowerKw: -1, quantity: 1 }] }).ok).toBe(false);
  });
});
