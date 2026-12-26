import { describe, it, expect } from "vitest";
import {
  aWeightedLevelDb,
  calcSystemAcoustics,
  ductAttenuationPerM,
  fanOctavePowerFromDba,
  selectSilencers,
  silencerFlowAreaM2,
  type AcousticInput,
  type SilencerCandidate,
} from "./acoustics";
import { OCTAVE_BAND_COUNT } from "../norms/acoustics";

function baseInput(overrides: Partial<AcousticInput> = {}): AcousticInput {
  return {
    systemCode: "П1",
    name: "Приточная система П1",
    sourceDba: 80,
    ductLengthM: 10,
    ductEquivalentDiameterMm: 315,
    receiverDistanceM: 2,
    terminalCount: 1,
    silencerCount: 0,
    silencerReductionDba: 0,
    presetId: "office",
    applyHvacCorrection: true,
    ...overrides,
  };
}

const strongSilencer: SilencerCandidate = {
  id: "s-strong",
  brand: "ДЕМО",
  model: "ШГ-315-900",
  name: "Шумоглушитель 315",
  shape: "round",
  diameterMm: 315,
  lengthMm: 900,
  ratedFlowM3h: 2000,
  pressureDropPa: 28,
  noiseReductionDba: 30,
  maxVelocityMs: 8,
  source: "тест",
  date: "2026-01-01",
};

const weakSilencer: SilencerCandidate = {
  ...strongSilencer,
  id: "s-weak",
  model: "ШГ-315-слабый",
  noiseReductionDba: 10,
};

const smallSilencer: SilencerCandidate = {
  ...strongSilencer,
  id: "s-small",
  model: "ШГ-100",
  diameterMm: 100,
  ratedFlowM3h: 150,
  noiseReductionDba: 30,
};

describe("акустика: октавный расчёт", () => {
  it("восстанавливает спектр по L_A так, что сумма с коррекцией A совпадает", () => {
    const levels = fanOctavePowerFromDba(78);
    expect(levels).toHaveLength(OCTAVE_BAND_COUNT);
    expect(aWeightedLevelDb(levels)).toBeCloseTo(78, 6);
  });

  it("естественное затухание растёт с частотой и уменьшается с диаметром", () => {
    expect(ductAttenuationPerM(315, 4)).toBeGreaterThan(ductAttenuationPerM(315, 0));
    expect(ductAttenuationPerM(200, 4)).toBeGreaterThan(ductAttenuationPerM(1000, 4));
  });

  it("затухание в воздуховодах соответствует таблице 7.1 СП 271 (круглое сечение)", () => {
    // Полосы 63…8000 Гц; строки 75–200, 210–400, 410–800, 810–1600 мм.
    expect(ductAttenuationPerM(200, 4)).toBeCloseTo(0.3, 6);
    expect(ductAttenuationPerM(315, 0)).toBeCloseTo(0.06, 6);
    expect(ductAttenuationPerM(315, 1)).toBeCloseTo(0.1, 6);
    expect(ductAttenuationPerM(315, 4)).toBeCloseTo(0.2, 6);
    expect(ductAttenuationPerM(500, 6)).toBeCloseTo(0.15, 6);
    expect(ductAttenuationPerM(1000, 4)).toBeCloseTo(0.06, 6);
    expect(ductAttenuationPerM(1600, 0)).toBeCloseTo(0.03, 6);
    // Для диаметров свыше 1600 мм принята строка 810–1600 мм (допущение).
    expect(ductAttenuationPerM(2000, 4)).toBeCloseTo(0.06, 6);
  });

  it("без глушителя уровень выше предела, с глушителем — в пределах", () => {
    const noSilencer = calcSystemAcoustics(baseInput());
    expect(noSilencer.ok).toBe(true);
    expect(noSilencer.value).not.toBeNull();
    const v0 = noSilencer.value!;
    expect(v0.estimatedDba).toBeGreaterThan(v0.limitDba);
    expect(v0.checks.every((c) => c.ok)).toBe(false);
    expect(v0.requiredReductionDba).toBeGreaterThan(10);
    // печать с поправкой −5 дБ для систем вентиляции: предел 45 дБА вместо 50
    expect(v0.limitDba).toBe(45);
    expect(v0.limitDb[0]).toBe(66);

    const withSilencer = calcSystemAcoustics(baseInput({ silencerCount: 1, silencerReductionDba: 30 }));
    const v1 = withSilencer.value!;
    expect(v1.checks.every((c) => c.ok)).toBe(true);
    expect(v1.estimatedDba).toBeLessThan(v0.estimatedDba);
  });

  it("учитывает количество выпусков и расстояние до расчётной точки", () => {
    const single = calcSystemAcoustics(baseInput({ receiverDistanceM: 1, terminalCount: 1 })).value!;
    const double = calcSystemAcoustics(baseInput({ receiverDistanceM: 1, terminalCount: 2 })).value!;
    const farther = calcSystemAcoustics(baseInput({ receiverDistanceM: 4, terminalCount: 1 })).value!;
    expect(double.estimatedDba - single.estimatedDba).toBeCloseTo(10 * Math.log10(2), 5);
    expect(single.estimatedDba - farther.estimatedDba).toBeCloseTo(20 * Math.log10(4), 5);
  });

  it("возвращает ошибку при некорректных данных", () => {
    const bad = calcSystemAcoustics(baseInput({ sourceDba: -1 }));
    expect(bad.ok).toBe(false);
    expect(bad.errors[0]?.code).toBe("BAD_SOURCE");
    const badDuct = calcSystemAcoustics(baseInput({ ductEquivalentDiameterMm: 0 }));
    expect(badDuct.ok).toBe(false);
  });
});

describe("подбор шумоглушителей", () => {
  it("считает площадь живого сечения и скорость", () => {
    expect(silencerFlowAreaM2(strongSilencer)).toBeCloseTo((Math.PI * 0.315 * 0.315) / 4, 6);
    expect(silencerFlowAreaM2({ ...strongSilencer, shape: "rect", widthMm: 400, heightMm: 200 })).toBeCloseTo(0.08, 6);
  });

  it("выбирает глушитель, обеспечивающий предельные уровни", () => {
    const results = selectSilencers([weakSilencer, strongSilencer, smallSilencer], baseInput(), {
      flowM3h: 1000,
      ductEquivalentDiameterMm: 315,
      count: 1,
    });
    expect(results).toHaveLength(3);
    expect(results[0]!.item.id).toBe("s-strong");
    expect(results[0]!.ok).toBe(true);
    expect(results[0]!.estimatedDba).not.toBeNull();
    expect(results[0]!.achievedReductionDba).toBeGreaterThan(10);

    const weak = results.find((r) => r.item.id === "s-weak")!;
    expect(weak.ok).toBe(false);
    expect(weak.issues.some((s) => s.includes("Не обеспечивает"))).toBe(true);

    const small = results.find((r) => r.item.id === "s-small")!;
    expect(small.velocityMs).not.toBeNull();
    expect(small.velocityOk).toBe(false);
    expect(small.flowOk).toBe(false);
    expect(small.issues.some((s) => s.includes("Скорость"))).toBe(true);
    expect(small.warnings.some((s) => s.includes("Типоразмер"))).toBe(true);
  });
});
