import { describe, it, expect } from "vitest";
import { SABINE_CONSTANT } from "../norms/acoustics";
import { calcRoomAcoustics } from "./roomAcoustics";

describe("акустика помещения по отделке", () => {
  it("считает эквивалентную площадь звукопоглощения и время реверберации по полосам", () => {
    const res = calcRoomAcoustics({
      roomLabel: "101 · Офис",
      volumeM3: 100,
      finishes: [
        { name: "Стены", areaM2: 60, absorption: Array(8).fill(0.2) },
        { name: "Пол", areaM2: 40, absorption: Array(8).fill(0.1) },
      ],
    });
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
    const v = res.value!;
    expect(v.volumeM3).toBe(100);
    expect(v.totalSurfaceM2).toBe(100);
    expect(v.finishCount).toBe(2);
    for (let i = 0; i < 8; i++) {
      expect(v.equivalentAbsorptionAreaM2[i]).toBeCloseTo(60 * 0.2 + 40 * 0.1, 9);
      expect(v.meanAbsorption[i]).toBeCloseTo(0.16, 9);
      expect(v.reverberationTimeSec[i]).toBeCloseTo((SABINE_CONSTANT * 100) / 16, 9);
    }
    expect(res.warnings.some((w) => w.message.includes("справоч"))).toBe(true);
    expect(res.steps.map((s) => s.formula).join(" ")).toContain("0,161");
  });

  it("учитывает разные коэффициенты по октавам и проверяет исходные данные", () => {
    const res = calcRoomAcoustics({
      volumeM3: 50,
      finishes: [
        {
          name: "Акустическая отделка",
          areaM2: 80,
          absorption: [0.1, 0.2, 0.4, 0.6, 0.8, 0.8, 0.7, 0.6],
        },
      ],
    });
    const v = res.value!;
    expect(v.equivalentAbsorptionAreaM2[0]).toBeCloseTo(8, 9);
    expect(v.equivalentAbsorptionAreaM2[4]).toBeCloseTo(64, 9);
    expect(v.reverberationTimeSec[4]!).toBeCloseTo((SABINE_CONSTANT * 50) / 64, 9);
    expect(v.reverberationTimeSec[0]!).toBeGreaterThan(v.reverberationTimeSec[4]!);

    expect(calcRoomAcoustics({ volumeM3: 0, finishes: [] }).ok).toBe(false);
    expect(calcRoomAcoustics({ volumeM3: 50, finishes: [] }).ok).toBe(false);
    expect(
      calcRoomAcoustics({ volumeM3: 50, finishes: [{ name: "x", areaM2: 0, absorption: Array(8).fill(0.2) }] }).ok,
    ).toBe(false);
    expect(
      calcRoomAcoustics({ volumeM3: 50, finishes: [{ name: "x", areaM2: 10, absorption: [0.2, 0.2] }] }).ok,
    ).toBe(false);
    expect(
      calcRoomAcoustics({ volumeM3: 50, finishes: [{ name: "x", areaM2: 10, absorption: Array(8).fill(1.2) }] }).ok,
    ).toBe(false);
  });
});
