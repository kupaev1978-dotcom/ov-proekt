import { describe, it, expect } from "vitest";
import { calcRoomLoads } from "./loads";
import { defaultClimate } from "../norms/climate";
import type { RoomRow } from "../db/db";

const baseRoom: RoomRow = {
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

describe("тепловлажностные нагрузки помещения", () => {
  it("теплопотери: стена + окно + инфильтрация (Москва, офис 21 °C)", () => {
    const r = calcRoomLoads(baseRoom, defaultClimate());
    expect(r.ok).toBe(true);
    const l = r.value!;
    // Москва (СП 131.13330.2025): t_н холодного периода = −23 °C, Δt = 21 − (−23) = 44 К
    // стена 30·44/3,5 = 377,14 Вт; окно 4·44/0,6 = 293,33 Вт
    expect(l.transmissionW).toBeCloseTo(670.48, 1);
    // инфильтрация 0,5·72 = 36 м³/ч → 0,01·1,2·1005·44 = 530,64 Вт
    expect(l.infiltrationW).toBeCloseTo(530.64, 1);
    expect(l.heatLossW).toBeCloseTo(1201.12, 1);
  });

  it("теплоизбытки: люди, свет, оборудование, солнце", () => {
    const r = calcRoomLoads(baseRoom, defaultClimate());
    const l = r.value!;
    // люди 4 чел., лёгкая работа при 24 °C: 75·(1 − 0,02·4) = 69 Вт/чел → 276 явн., 580 полн.
    expect(l.peopleSensibleW).toBeCloseTo(276, 1);
    expect(l.peopleTotalW).toBeCloseTo(580, 1);
    // свет 12 Вт/м² × 24 м² = 288 Вт; оборудование задано 500 Вт
    expect(l.lightingW).toBeCloseTo(288, 1);
    expect(l.equipmentW).toBeCloseTo(500, 1);
    // солнце: окно 4 м², юг 420 Вт/м², затенение 0,5 → 840 Вт
    expect(l.solarW).toBeCloseTo(840, 1);
    expect(l.gainSensibleW).toBeCloseTo(276 + 288 + 500 + 840, 1);
    expect(l.gainTotalW).toBeCloseTo(580 + 288 + 500 + 840, 1);
    expect(l.moistureGPerH).toBeCloseTo(4 * 60, 1);
  });

  it("солнечные поступления берутся по окнам ограждений, если площадь остекления не задана", () => {
    const rDefault = calcRoomLoads(baseRoom, defaultClimate());
    const rExplicit = calcRoomLoads({ ...baseRoom, loads: { ...baseRoom.loads, glazingAreaM2: 4, glazingOrientation: "S" } }, defaultClimate());
    expect(rDefault.value!.solarW).toBeCloseTo(rExplicit.value!.solarW, 6);
  });

  it("вредные вещества: 3600 мг/ч, ПДК 20 мг/м³, фон 0 → 180 м³/ч", () => {
    const r = calcRoomLoads(
      { ...baseRoom, loads: { harmful: [{ name: "CO₂", emissionMgPerH: 3600, pdkMgM3: 20, backgroundMgM3: 0 }] } },
      defaultClimate(),
    );
    expect(r.ok).toBe(true);
    const h = r.value!.harmful[0]!;
    expect(h.requiredFlowM3h).toBeCloseTo(180, 1);
    expect(h.steps.length).toBe(1);
  });

  it("без ограждений — предупреждение и только инфильтрация", () => {
    const r = calcRoomLoads({ ...baseRoom, loads: {} }, defaultClimate());
    expect(r.ok).toBe(true);
    expect(r.value!.transmissionW).toBe(0);
    expect(r.value!.infiltrationW).toBeGreaterThan(0);
    expect(r.warnings.some((w) => w.code === "NO_ENVELOPE")).toBe(true);
  });

  it("нулевые данные не дают NaN", () => {
    const r = calcRoomLoads({ ...baseRoom, areaM2: 0, heightM: 0, people: 0, loads: {} }, defaultClimate());
    expect(r.ok).toBe(true);
    expect(r.value!.heatLossW).toBe(0);
    expect(r.value!.gainSensibleW).toBe(0);
    expect(r.value!.gainTotalW).toBe(0);
    expect(r.value!.moistureGPerH).toBe(0);
    expect(Number.isFinite(r.value!.gainTotalW)).toBe(true);
  });

  it("шаги расчёта подписаны по группам", () => {
    const r = calcRoomLoads(baseRoom, defaultClimate());
    expect(r.steps.length).toBeGreaterThan(5);
    expect(r.steps.some((s) => s.note === "Теплопотери")).toBe(true);
    expect(r.steps.some((s) => s.note === "Теплопоступления")).toBe(true);
  });
});
