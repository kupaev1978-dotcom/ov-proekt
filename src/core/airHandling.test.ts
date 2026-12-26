import { describe, it, expect } from "vitest";
import { calcAirTreatment, type AirTreatmentInput } from "./airHandling";

const coldDirect: AirTreatmentInput = {
  period: "cold",
  scheme: "direct",
  flowM3h: 1000,
  outdoor: { tC: -25, dKgKg: 0.0002 },
  indoor: { tC: 21, dKgKg: 0.0078 },
  supplyTC: 16,
  supplyDKgKg: 0.0078,
};

describe("обработка воздуха: прямоточная схема", () => {
  it("холодный период: нагреватель 1000 м³/ч с −25 до 16 °C ≈ 13,7 кВт", () => {
    const r = calcAirTreatment(coldDirect);
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.stages).toHaveLength(1);
    expect(v.stages[0]!.kind).toBe("heater");
    // G = 1000/3600·1,2 = 0,3333 кг/с; Δh = 1,006·41 ≈ 41,25 кДж/кг → 13,75 кВт
    expect(v.heatingW / 1000).toBeCloseTo(13.75, 1);
    expect(v.supply.tC).toBeCloseTo(16, 2);
    expect(v.checks.find((c) => c.code === "SUPPLY_T")!.ok).toBe(true);
  });

  it("тёплый период: охлаждение 1000 м³/ч с 22,6 до 19 °C, без конденсации", () => {
    const r = calcAirTreatment({
      period: "warm",
      scheme: "direct",
      flowM3h: 1000,
      outdoor: { tC: 22.6, dKgKg: 0.00876 },
      indoor: { tC: 24, dKgKg: 0.0094 },
      supplyTC: 19,
      supplyDKgKg: 0.008,
    });
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.stages).toHaveLength(1);
    expect(v.stages[0]!.kind).toBe("cooler");
    expect(v.coolingW).toBeGreaterThan(0);
    expect(v.condensateKgH).toBe(0);
    // Δh = 1,006·3,6 = 3,62 кДж/кг → 0,333·3,68 = 1,23 кВт
    expect(v.coolingW / 1000).toBeCloseTo(1.23, 1);
    // влажность притока выше цели — предупреждение об осушке
    expect(v.warnings.some((w) => w.code === "DEHUM_NEEDED")).toBe(true);
    expect(v.checks.find((c) => c.code === "SUPPLY_D")!.ok).toBe(false);
  });

  it("охлаждение ниже точки росы даёт конденсат", () => {
    const r = calcAirTreatment({
      period: "warm",
      scheme: "direct",
      flowM3h: 1000,
      outdoor: { tC: 24, dKgKg: 0.0094 },
      indoor: { tC: 24, dKgKg: 0.0094 },
      supplyTC: 12,
      supplyDKgKg: 0.0094,
    });
    expect(r.ok).toBe(true);
    expect(r.value!.condensateKgH).toBeGreaterThan(0);
    expect(r.value!.stages[0]!.kind).toBe("cooler");
  });

  it("двухступенчатая схема: осушка охлаждением и догрев до t_пр", () => {
    // цель d = 8,0 г/кг (точка росы ≈ 10,7 °C), t_пр = 19 °C
    const r = calcAirTreatment({
      period: "warm",
      scheme: "twoStage",
      flowM3h: 1000,
      outdoor: { tC: 24, dKgKg: 0.0094 },
      indoor: { tC: 24, dKgKg: 0.0094 },
      supplyTC: 19,
      supplyDKgKg: 0.008,
    });
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.stages.map((s) => s.kind)).toEqual(["cooler", "reheat"]);
    expect(v.supply.tC).toBeCloseTo(19, 2);
    expect(v.supply.dKgKg).toBeCloseTo(0.008, 3);
    expect(v.coolingW).toBeGreaterThan(0);
    expect(v.heatingW).toBeGreaterThan(0);
    expect(v.checks.find((c) => c.code === "SUPPLY_D")!.ok).toBe(true);
  });

  it("увлажнение паром: до 8 г/кг, температура растёт", () => {
    const r = calcAirTreatment({
      ...coldDirect,
      supplyDKgKg: 0.008,
      humidification: "steam",
      steamTempC: 100,
    });
    expect(r.ok).toBe(true);
    const v = r.value!;
    const hStage = v.stages.find((s) => s.kind === "humidifier")!;
    expect(hStage).toBeDefined();
    expect(hStage.moistureKgH).toBeCloseTo(0.3333 * 0.0078 * 3600, 1);
    expect(v.supply.dKgKg).toBeCloseTo(0.008, 4);
    expect(v.supply.tC).toBeCloseTo(16, 1);
  });

  it("увлажнение водой: температура падает сильнее", () => {
    const r = calcAirTreatment({
      ...coldDirect,
      supplyTC: 24,
      supplyDKgKg: 0.008,
      humidification: "water",
      waterTempC: 20,
    });
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.stages.map((s) => s.kind)).toContain("humidifier");
    expect(v.humidificationKgH).toBeGreaterThan(0);
  });

  it("рекуперация по температуре: η=60 %, наружный −25, внутренний 21 → приток −25+0,6·46=2,6 °C", () => {
    const r = calcAirTreatment({
      period: "cold",
      scheme: "recuperation",
      flowM3h: 1000,
      outdoor: { tC: -25, dKgKg: 0.0002 },
      indoor: { tC: 21, dKgKg: 0.0078 },
      supplyTC: 16,
      supplyDKgKg: 0.0002,
      recoveryEfficiency: 0.6,
      recoveryMode: "temperature",
    });
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.stages[0]!.kind).toBe("recovery");
    expect(v.stages[0]!.to.tC).toBeCloseTo(2.6, 1);
    // экономия ≈ 9,3 кВт
    expect(v.recoveryW / 1000).toBeCloseTo(9.26, 1);
    expect(v.heatingW / 1000).toBeCloseTo(4.5, 1);
    expect(v.checks.find((c) => c.code === "RECUPERATOR_FREEZE")!.ok).toBe(false);
  });

  it("рекуперация по энтальпии в тёплый период: наружный воздух холоднее внутреннего — подогрев, предупреждение", () => {
    const r = calcAirTreatment({
      period: "warm",
      scheme: "recuperation",
      flowM3h: 1000,
      outdoor: { tC: 22.6, dKgKg: 0.00876 },
      indoor: { tC: 24, dKgKg: 0.0094 },
      supplyTC: 19,
      supplyDKgKg: 0.0094,
      recoveryEfficiency: 0.6,
      recoveryMode: "enthalpy",
    });
    expect(r.ok).toBe(true);
    expect(r.value!.recoveryW).toBeGreaterThan(0);
    const recCheck = r.value!.checks.find((c) => c.code === "RECOVERY_HEAT");
    expect(recCheck).toBeDefined();
    expect(recCheck!.ok).toBe(false);
  });

  it("рециркуляция: 50 % наружного + 50 % внутреннего", () => {
    const r = calcAirTreatment({
      period: "cold",
      scheme: "recirculation",
      flowM3h: 1000,
      outdoor: { tC: -25, dKgKg: 0.0002 },
      indoor: { tC: 21, dKgKg: 0.0078 },
      supplyTC: 16,
      supplyDKgKg: 0.0078,
      recirculationShare: 0.5,
    });
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.stages[0]!.kind).toBe("mixing");
    // t_см ≈ −2,1 °C, d ≈ 4,0 г/кг
    expect(v.stages[0]!.to.dKgKg).toBeCloseTo(0.004, 3);
    expect(v.stages[0]!.to.tC).toBeCloseTo(-2.06, 0);
    const minCheck = v.checks.find((c) => c.code === "MIN_OUTDOOR")!;
    expect(minCheck.ok).toBe(true);
  });

  it("рециркуляция нарушает санитарный минимум наружного воздуха", () => {
    const r = calcAirTreatment({
      period: "cold",
      scheme: "recirculation",
      flowM3h: 1000,
      outdoor: { tC: -25, dKgKg: 0.0002 },
      indoor: { tC: 21, dKgKg: 0.0078 },
      supplyTC: 16,
      supplyDKgKg: 0.0078,
      recirculationShare: 0.5,
      minOutdoorM3h: 700,
    });
    expect(r.ok).toBe(true);
    expect(r.value!.checks.find((c) => c.code === "MIN_OUTDOOR")!.ok).toBe(false);
  });

  it("ошибки: нулевой расход и NaN", () => {
    expect(calcAirTreatment({ ...coldDirect, flowM3h: 0 }).ok).toBe(false);
    expect(calcAirTreatment({ ...coldDirect, supplyTC: NaN }).ok).toBe(false);
  });

  it("целевое влагосодержание выше насыщения — ограничение и предупреждение", () => {
    const r = calcAirTreatment({ ...coldDirect, supplyTC: 10, supplyDKgKg: 0.05 });
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.code === "TARGET_OVER_SATURATION")).toBe(true);
    expect(r.value!.targetDKgKg).toBeLessThan(0.05);
  });

  it("шагов расчёта не меньше, чем этапов", () => {
    const r = calcAirTreatment({ ...coldDirect, supplyDKgKg: 0.008, humidification: "steam" });
    expect(r.steps.length).toBeGreaterThanOrEqual(r.value!.stages.length * 2);
  });
});
