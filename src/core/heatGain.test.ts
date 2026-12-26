import { describe, it, expect } from "vitest";
import { calcGains } from "./heatGain";

describe("теплопоступления и влагопоступления", () => {
  it("люди: 10 чел × 75/145 Вт → 750 явн., 1450 полн., 600 г/ч", () => {
    const r = calcGains({
      people: { count: 10, qSensiblePerPersonW: 75, qTotalPerPersonW: 145, moistureGPerH: 60 },
    });
    expect(r.ok).toBe(true);
    expect(r.value!.peopleSensibleW).toBe(750);
    expect(r.value!.peopleTotalW).toBe(1450);
    expect(r.value!.moistureKgS).toBeCloseTo(600 / 3.6e6, 10);
  });

  it("освещение: 288 Вт при коэффициенте 1", () => {
    const r = calcGains({ lighting: { powerW: 288, coef: 1 } });
    expect(r.value!.lightingW).toBeCloseTo(288, 6);
  });

  it("освещение по умолчанию: коэффициент 0,7", () => {
    const r = calcGains({ lighting: { powerW: 1000 } });
    expect(r.value!.lightingW).toBeCloseTo(700, 6);
  });

  it("оборудование: 1000 Вт × 0,8 × 0,5 = 400 Вт", () => {
    const r = calcGains({ equipment: { powerW: 1000 } });
    expect(r.value!.equipmentW).toBeCloseTo(400, 6);
  });

  it("солнце: 4 м² × 420 Вт/м² × 0,5 = 840 Вт", () => {
    const r = calcGains({ solar: [{ areaM2: 4, qWm2: 420, shading: 0.5 }] });
    expect(r.value!.solarW).toBeCloseTo(840, 6);
  });

  it("итог явной и полной теплоты, влага", () => {
    const r = calcGains({
      people: { count: 4, qSensiblePerPersonW: 75, qTotalPerPersonW: 145, moistureGPerH: 60 },
      lighting: { powerW: 200, coef: 1 },
      equipment: { powerW: 500, coef: 1, usage: 1 },
      solar: [{ areaM2: 2, qWm2: 300, shading: 1 }],
      otherMoistureGPerH: 100,
    });
    expect(r.value!.totalSensibleW).toBeCloseTo(300 + 200 + 500 + 600, 6);
    expect(r.value!.totalFullW).toBeCloseTo(580 + 200 + 500 + 600, 6);
    expect(r.value!.moistureKgS).toBeCloseTo((240 + 100) / 3.6e6, 10);
  });

  it("отрицательные и NaN значения обнуляются, без NaN в итоге", () => {
    const r = calcGains({
      people: { count: -5, qSensiblePerPersonW: 75, qTotalPerPersonW: 145 },
      lighting: { powerW: NaN, coef: 1 },
      equipment: { powerW: -100, coef: 1, usage: 1 },
      solar: [{ areaM2: -1, qWm2: 400 }],
    });
    expect(r.ok).toBe(true);
    expect(r.value!.totalSensibleW).toBe(0);
    expect(r.value!.totalFullW).toBe(0);
    expect(Number.isFinite(r.value!.moistureKgS)).toBe(true);
  });

  it("коэффициенты вне 0…1 — предупреждение", () => {
    const r = calcGains({ lighting: { powerW: 1000, coef: 5 }, equipment: { powerW: 1000, coef: 2, usage: 3 } });
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.code === "BAD_LIGHT_COEF")).toBe(true);
    expect(r.warnings.some((w) => w.code === "BAD_EQUIP_COEF")).toBe(true);
    expect(r.warnings.some((w) => w.code === "BAD_EQUIP_USAGE")).toBe(true);
  });
});
