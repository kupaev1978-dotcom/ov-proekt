import { describe, it, expect } from "vitest";
import { calcHeatLoss, calcVentilationHeatLoad } from "./heatLoss";

describe("теплопотери", () => {
  it("стена 20 м², R=3,5, tв=20, tн=−25 → 257,14 Вт", () => {
    const r = calcHeatLoss({
      tInternalC: 20,
      tOutsideC: -25,
      elements: [{ kind: "wall", areaM2: 20, rM2KW: 3.5 }],
    });
    expect(r.ok).toBe(true);
    expect(r.value!.transmissionW).toBeCloseTo(257.14, 1);
    expect(r.value!.infiltrationW).toBe(0);
    expect(r.value!.totalW).toBeCloseTo(257.14, 1);
    expect(r.steps.length).toBeGreaterThanOrEqual(4);
  });

  it("надбавка 10 % увеличивает потери на 10 %", () => {
    const r = calcHeatLoss({
      tInternalC: 20,
      tOutsideC: -25,
      elements: [{ kind: "wall", areaM2: 20, rM2KW: 3.5, addition: 0.1 }],
    });
    expect(r.value!.transmissionW).toBeCloseTo(282.86, 1);
  });

  it("инфильтрация: L=30 м³/ч, Δt=45 → 452,25 Вт", () => {
    const r = calcHeatLoss({
      tInternalC: 20,
      tOutsideC: -25,
      elements: [],
      infiltrationM3h: 30,
    });
    expect(r.value!.transmissionW).toBe(0);
    expect(r.value!.infiltrationW).toBeCloseTo(452.25, 1);
  });

  it("стена + окно + инфильтрация суммируются", () => {
    const r = calcHeatLoss({
      tInternalC: 21,
      tOutsideC: -25,
      elements: [
        { kind: "wall", areaM2: 30, rM2KW: 3.5 },
        { kind: "window", areaM2: 4, rM2KW: 0.6 },
      ],
      infiltrationM3h: 36,
    });
    // стена 30·46/3,5 = 394,29; окно 4·46/0,6 = 306,67; инфильтрация 36/3600·1,2·1005·46 = 554,76
    expect(r.value!.transmissionW).toBeCloseTo(700.95, 1);
    expect(r.value!.infiltrationW).toBeCloseTo(554.76, 1);
    expect(r.value!.totalW).toBeCloseTo(1255.71, 1);
  });

  it("нулевое R пропускается с предупреждением, без NaN", () => {
    const r = calcHeatLoss({
      tInternalC: 20,
      tOutsideC: -25,
      elements: [{ kind: "wall", areaM2: 10, rM2KW: 0 }],
    });
    expect(r.ok).toBe(true);
    expect(r.value!.totalW).toBe(0);
    expect(r.warnings.some((w) => w.code === "ENVELOPE_SKIPPED")).toBe(true);
  });

  it("температура помещения ниже наружной — потери нулевые, предупреждение", () => {
    const r = calcHeatLoss({
      tInternalC: 10,
      tOutsideC: 20,
      elements: [{ kind: "wall", areaM2: 10, rM2KW: 3 }],
    });
    expect(r.ok).toBe(true);
    expect(r.value!.totalW).toBe(0);
    expect(r.warnings.some((w) => w.code === "NO_DELTA_T")).toBe(true);
  });

  it("NaN на входе — ошибка", () => {
    const r = calcHeatLoss({ tInternalC: NaN, tOutsideC: -25, elements: [] });
    expect(r.ok).toBe(false);
  });

  it("нагрев приточного воздуха: 1000 м³/ч, Δt=45 → 15075 Вт", () => {
    const r = calcVentilationHeatLoad({ flowM3h: 1000, tInC: 20, tOutC: -25 });
    expect(r.ok).toBe(true);
    expect(r.value!.qW).toBeCloseTo(15075, 0);
  });

  it("нагрев приточного воздуха при Δt ≤ 0 → 0", () => {
    const r = calcVentilationHeatLoad({ flowM3h: 1000, tInC: 20, tOutC: 20 });
    expect(r.value!.qW).toBe(0);
  });
});
