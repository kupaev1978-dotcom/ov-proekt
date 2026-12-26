import { describe, it, expect } from "vitest";
import { calcRoomAirTreatment, calcRoomAirTreatmentAll, DEFAULT_AIR_HANDLING } from "./airTreatment";
import { defaultClimate } from "../norms/climate";
import type { RoomRow } from "../db/db";

const office: RoomRow = {
  id: "r1",
  floorId: "f1",
  number: "101",
  name: "Офис",
  purpose: "office",
  areaM2: 24,
  heightM: 3,
  people: 4,
  loads: {
    envelope: [
      { kind: "wall", name: "Наружная стена", areaM2: 30, resistanceM2KW: 3.5 },
      { kind: "window", name: "Окно", areaM2: 4, resistanceM2KW: 0.6, orientation: "S" },
    ],
    glazingShading: 0.5,
    equipmentW: 500,
  },
};

const climate = defaultClimate();

describe("обработка воздуха помещения", () => {
  it("прямоточная схема, холодный период: нагрев и увлажнение паром", () => {
    const r = calcRoomAirTreatment(
      office,
      climate,
      { ...DEFAULT_AIR_HANDLING, scheme: "direct", humidification: "steam" },
      "cold",
    );
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.flowM3h).toBeGreaterThan(0);
    expect(v.heatingW).toBeGreaterThan(0);
    expect(v.humidificationKgH).toBeGreaterThan(0);
    expect(v.supply.tC).toBeCloseTo(21, 0);
    expect(v.stages.some((s) => s.kind === "humidifier")).toBe(true);
    expect(v.stages.some((s) => s.kind === "heater")).toBe(true);
  });

  it("рекуперация снижает нагрузку холодного периода", () => {
    const direct = calcRoomAirTreatment(
      office,
      climate,
      { ...DEFAULT_AIR_HANDLING, scheme: "direct", humidification: "steam" },
      "cold",
    );
    const rec = calcRoomAirTreatment(
      office,
      climate,
      { ...DEFAULT_AIR_HANDLING, scheme: "recuperation", recoveryEfficiency: 0.6, humidification: "steam" },
      "cold",
    );
    expect(rec.ok).toBe(true);
    expect(rec.value!.recoveryW).toBeGreaterThan(0);
    expect(rec.value!.heatingW).toBeLessThan(direct.value!.heatingW);
    expect(rec.value!.stages[0]!.kind).toBe("recovery");
  });

  it("тёплый период: охлаждение приточного воздуха", () => {
    const r = calcRoomAirTreatment(
      office,
      climate,
      { ...DEFAULT_AIR_HANDLING, scheme: "direct", humidification: "none" },
      "warm",
    );
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.coolingW).toBeGreaterThan(0);
    expect(v.supply.tC).toBeCloseTo(19, 0);
    expect(v.stages.some((s) => s.kind === "cooler")).toBe(true);
  });

  it("все три периода считаются", () => {
    const all = calcRoomAirTreatmentAll(office, climate, DEFAULT_AIR_HANDLING);
    expect(all.cold.ok).toBe(true);
    expect(all.warm.ok).toBe(true);
    expect(all.transition.ok).toBe(true);
    // переходный период: наружный +8 °C, приток 21 °C — нагрев
    expect(all.transition.value!.outdoor.tC).toBeCloseTo(8, 1);
    expect(all.transition.value!.heatingW).toBeGreaterThan(0);
  });

  it("помещение без приточного расхода (санузел) — ошибка NO_SUPPLY", () => {
    const bath: RoomRow = {
      id: "r2",
      floorId: "f1",
      number: "105",
      name: "Санузел",
      purpose: "bathroom",
      areaM2: 6,
      heightM: 3,
    };
    const r = calcRoomAirTreatment(bath, climate, DEFAULT_AIR_HANDLING, "warm");
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("NO_SUPPLY");
  });

  it("в схеме с рециркуляцией проверяется санитарный минимум наружного воздуха", () => {
    const r = calcRoomAirTreatment(
      office,
      climate,
      { ...DEFAULT_AIR_HANDLING, scheme: "recirculation", recirculationShare: 0.8, humidification: "none" },
      "cold",
    );
    expect(r.ok).toBe(true);
    const check = r.value!.checks.find((c) => c.code === "MIN_OUTDOOR")!;
    expect(check.ok).toBe(false);
  });
});
