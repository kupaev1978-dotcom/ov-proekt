import { describe, it, expect } from "vitest";
import { calcSmoke, flameHeightM, plumeMassFlow, solveSmokeTemperature, type SmokeInput } from "./smoke";
import { SMOKE_DEFAULTS } from "../norms/smoke";

const baseInput = (over: Partial<SmokeInput> = {}): SmokeInput => ({
  scenario: "room",
  systemCode: "ДУ1",
  name: "Тест",
  roomAreaM2: SMOKE_DEFAULTS.roomAreaM2,
  roomHeightM: SMOKE_DEFAULTS.roomHeightM,
  smokeFreeHeightM: SMOKE_DEFAULTS.smokeFreeHeightM,
  fireAreaM2: SMOKE_DEFAULTS.fireAreaM2,
  burnRateKgM2s: SMOKE_DEFAULTS.burnRateKgM2s,
  heatOfCombustionKJkg: SMOKE_DEFAULTS.heatOfCombustionKJkg,
  combustionEfficiency: SMOKE_DEFAULTS.combustionEfficiency,
  convectiveShare: SMOKE_DEFAULTS.convectiveShare,
  smokeZoneAreaM2: SMOKE_DEFAULTS.smokeZoneAreaM2,
  ambientTempC: SMOKE_DEFAULTS.ambientTempC,
  buildingType: "public",
  doorAreaM2: SMOKE_DEFAULTS.doorAreaM2,
  doorHeightM: SMOKE_DEFAULTS.doorHeightM,
  corridorLengthM: SMOKE_DEFAULTS.corridorLengthM,
  corridorShape: "straight",
  airChangeRate: SMOKE_DEFAULTS.airChangeRate,
  valveCount: SMOKE_DEFAULTS.valveCount,
  valveAreaM2: SMOKE_DEFAULTS.valveAreaM2,
  maxValveVelocityMs: SMOKE_DEFAULTS.maxValveVelocityMs,
  floorsOnShaft: SMOKE_DEFAULTS.floorsOnShaft,
  shaftVacuumPa: SMOKE_DEFAULTS.shaftVacuumPa,
  valveLeakageS: SMOKE_DEFAULTS.valveLeakageS,
  shaftWallAreaM2: SMOKE_DEFAULTS.shaftWallAreaM2,
  shaftLeakClass: "B",
  shaftMaxVelocityMs: SMOKE_DEFAULTS.shaftMaxVelocityMs,
  networkLossPa: SMOKE_DEFAULTS.networkLossPa,
  fanReservePercent: SMOKE_DEFAULTS.fanReservePercent,
  compensationRatio: SMOKE_DEFAULTS.compensationRatio,
  ...over,
});

describe("конвективная колонка", () => {
  it("высота факела и расход при Q_к = 305 кВт, y = 2,5 м", () => {
    const qk = 305.109;
    expect(flameHeightM(qk)).toBeCloseTo(1.636, 2);
    const p = plumeMassFlow(qk, 2.5);
    expect(p.branch).toBe("plume");
    expect(p.g).toBeCloseTo(2.75, 2);
  });

  it("ниже факела — ветвь 0,032·Q_к^(3/5)·y", () => {
    const p = plumeMassFlow(305.109, 1.0);
    expect(p.branch).toBe("flame-zone");
    expect(p.g).toBeCloseTo(0.032 * Math.pow(305.109, 0.6) * 1.0, 4);
  });

  it("температура дымового слоя удовлетворяет тепловому балансу", () => {
    const qk = 305.109;
    const g = 2.7501;
    const t = solveSmokeTemperature(qk, g, 60, 20);
    expect(t).toBeGreaterThan(90);
    expect(t).toBeLessThan(120);
    const alpha = 0.01163 * Math.exp(0.0023 * t);
    const residual = (g * 1.0 + alpha * 60) * (t - 20);
    expect(residual).toBeCloseTo(qk, 0);
  });

  it("нулевая теплота пожара — температура равна температуре воздуха", () => {
    expect(solveSmokeTemperature(0, 2, 50, 20)).toBe(20);
  });
});

describe("дымоудаление из помещения", () => {
  it("расход, температура, плотность и объёмный расход", () => {
    const r = calcSmoke(baseInput());
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.fireHeatKw).toBeCloseTo(360.18, 1);
    expect(v.convectiveKw).toBeCloseTo(252.13, 1);
    expect(v.massFlowKgS).toBeCloseTo(2.52, 1);
    expect(v.smokeTempC).toBeGreaterThan(85);
    expect(v.smokeTempC).toBeLessThan(110);
    expect(v.densityKgM3).toBeCloseTo(353 / v.smokeTempK, 6);
    expect(v.volumeFlowM3h).toBeCloseTo((v.massFlowKgS * 3600) / v.densityKgM3, 3);
    expect(v.volumeFlowM3h).toBeGreaterThan(9000);
    expect(v.recommendedInlets).toBe(1);
    expect(v.plumeBranch).toBe("plume");
  });

  it("значения по умолчанию соответствуют приложению 1 МР («мебель + бытовые изделия»)", () => {
    expect(SMOKE_DEFAULTS.heatOfCombustionKJkg).toBe(13800);
    expect(SMOKE_DEFAULTS.burnRateKgM2s).toBe(0.0145);
  });

  it("подсосы увеличивают расход вентилятора и снижают его температуру", () => {
    const v = calcSmoke(baseInput()).value!;
    expect(v.leaksTotalKgS).toBeGreaterThan(0);
    expect(v.fanMassFlowKgS).toBeGreaterThan(v.massFlowKgS);
    expect(v.fanTempC).toBeLessThan(v.smokeTempC);
    expect(v.fanVolumeFlowM3h).toBeGreaterThan(v.volumeFlowM3h);
    expect(v.compensationM3h).toBeGreaterThan(5000);
    expect(v.requiredPressurePa).toBeCloseTo(350 * 1.15, 6);
  });

  it("проверки проходят при корректных данных", () => {
    const v = calcSmoke(baseInput()).value!;
    const byCode = new Map(v.checks.map((c) => [c.code, c]));
    expect(byCode.get("VALVE_VELOCITY")!.ok).toBe(true);
    expect(byCode.get("VALVE_AREA")!.ok).toBe(true);
    expect(byCode.get("INLET_COUNT")!.ok).toBe(true);
    expect(byCode.get("FAN_TEMP")!.ok).toBe(true);
    expect(byCode.get("FAN_TEMP")!.message).toContain("F400");
    expect(byCode.get("COMPENSATION")!.ok).toBe(true);
    expect(byCode.get("IMBALANCE")!.ok).toBe(true);
  });

  it("заниженные клапаны не проходят проверки скорости и площади", () => {
    const v = calcSmoke(baseInput({ valveAreaM2: 0.05, valveCount: 1 })).value!;
    const byCode = new Map(v.checks.map((c) => [c.code, c]));
    expect(byCode.get("VALVE_VELOCITY")!.ok).toBe(false);
    expect(byCode.get("VALVE_AREA")!.ok).toBe(false);
    expect(v.requiredValveCount).toBeGreaterThan(1);
  });

  it("недостаточная компенсация не проходит проверки", () => {
    const v = calcSmoke(baseInput({ compensationRatio: 0.5 })).value!;
    const byCode = new Map(v.checks.map((c) => [c.code, c]));
    expect(byCode.get("COMPENSATION")!.ok).toBe(false);
    expect(byCode.get("IMBALANCE")!.ok).toBe(false);
  });

  it("высота незадымляемой зоны больше высоты помещения — предупреждение", () => {
    const r = calcSmoke(baseInput({ smokeFreeHeightM: 5 }));
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.code === "SMOKE_FREE_HEIGHT")).toBe(true);
  });

  it("ошибки: нулевая площадь помещения", () => {
    const r = calcSmoke(baseInput({ roomAreaM2: 0 }));
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("BAD_GEOMETRY");
  });
});

describe("дымоудаление из коридора", () => {
  it("G = 1,2·A_д·√H_д для общественного здания: дверь 2,52 м², H = 2,1 м → 4,38 кг/с", () => {
    const v = calcSmoke(baseInput({ scenario: "corridor", buildingType: "public" })).value!;
    expect(v.massFlowKgS).toBeCloseTo(1.2 * 2.52 * Math.sqrt(2.1), 3);
    expect(v.plumeBranch).toBe("corridor");
    expect(v.recommendedInlets).toBe(1);
  });

  it("жилое здание: k = 1,0", () => {
    const v = calcSmoke(baseInput({ scenario: "corridor", buildingType: "residential" })).value!;
    expect(v.massFlowKgS).toBeCloseTo(2.52 * Math.sqrt(2.1), 3);
  });

  it("длина коридора 100 м → 3 дымоприёмника", () => {
    const v = calcSmoke(baseInput({ scenario: "corridor", corridorLengthM: 100 })).value!;
    expect(v.recommendedInlets).toBe(3);
  });

  it("без двери — ошибка", () => {
    const r = calcSmoke(baseInput({ scenario: "corridor", doorAreaM2: 0 }));
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("BAD_DOOR");
  });
});

describe("дымоудаление из паркинга", () => {
  it("по кратности: 100 м² × 3 м, n = 6 → 0,6 кг/с", () => {
    const v = calcSmoke(baseInput({ scenario: "parking", roomAreaM2: 100, roomHeightM: 3, airChangeRate: 6 })).value!;
    expect(v.massFlowKgS).toBeCloseTo(0.6, 6);
    expect(v.plumeBranch).toBe("rate");
    expect(v.smokeTempC).toBeGreaterThan(20);
    expect(v.parkingMethod).toBe("airChange");
    expect(v.checks.find((c) => c.code === "EVACUATION_SMOKE_FREE")!.ok).toBe(true);
  });

  it("нулевая кратность — ошибка", () => {
    const r = calcSmoke(baseInput({ scenario: "parking", airChangeRate: 0 }));
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("BAD_RATE");
  });

  it("по методике ВНИИПО: Q_f = 5,0 МВт, формула (8), проверка незадымления", () => {
    const v = calcSmoke(
      baseInput({
        scenario: "parking",
        parkingMethod: "vniiipo",
        parkingStorage: "maneuver",
        parkingFirePowerKw: 5000,
        roomHeightM: 3.5,
        smokeFreeHeightM: 2.5,
      }),
    ).value!;
    expect(v.fireHeatKw).toBeCloseTo(5000, 6);
    expect(v.convectiveKw).toBeCloseTo(3500, 6);
    const expectedG = 0.032 * Math.pow(3500, 3 / 5) * 2.5;
    expect(v.massFlowKgS).toBeCloseTo(expectedG, 3);
    expect(v.plumeBranch).toBe("flame-zone");
    expect(v.parkingTierFactor).toBe(1);
    expect(v.smokeTempC).toBeGreaterThan(20);
    expect(v.checks.find((c) => c.code === "EVACUATION_SMOKE_FREE")!.ok).toBe(true);
    expect(v.checks.find((c) => c.code === "PARKING_FIRE_POWER")!.ok).toBe(true);
    expect(v.warnings.some((w) => w.code === "PARKING_VNIIPO_ASSUMPTIONS")).toBe(true);
  });

  it("механизированное хранение: мощность 2·Q_f и ограничение по верху автомобилей", () => {
    const v = calcSmoke(
      baseInput({
        scenario: "parking",
        parkingMethod: "vniiipo",
        parkingStorage: "mechanical2",
        parkingFirePowerKw: 5000,
        roomHeightM: 4,
        smokeFreeHeightM: 2.5,
        parkingUpperTierCarTopM: 2.6,
      }),
    ).value!;
    expect(v.fireHeatKw).toBeCloseTo(10_000, 6);
    expect(v.parkingTierFactor).toBe(2);
    expect(v.massFlowKgS).toBeCloseTo(0.032 * Math.pow(7000, 3 / 5) * 2.5, 3);
    expect(v.checks.find((c) => c.code === "EVACUATION_SMOKE_FREE")!.ok).toBe(false);

    const ok = calcSmoke(
      baseInput({
        scenario: "parking",
        parkingMethod: "vniiipo",
        parkingStorage: "mechanical2",
        roomHeightM: 4,
        smokeFreeHeightM: 2.8,
        parkingUpperTierCarTopM: 2.6,
      }),
    ).value!;
    expect(ok.checks.find((c) => c.code === "EVACUATION_SMOKE_FREE")!.ok).toBe(true);
  });
});

describe("многоочаговый сценарий", () => {
  const sources = [
    { name: "Очаг A", xM: 0, yM: 0, fireAreaM2: 2 },
    { name: "Очаг B", xM: 6, yM: 0, fireAreaM2: 2 },
  ];

  it("независимые очаги: расход равен сумме колонок", () => {
    const v = calcSmoke(
      baseInput({ scenario: "multi", fireSources: sources, firePlumeMode: "auto", roomHeightM: 3.5, smokeFreeHeightM: 2.5 }),
    ).value!;
    expect(v.fireSources).toHaveLength(2);
    expect(v.minFireSourceSpacingM).toBeCloseTo(6, 6);
    expect(v.firePlumeModeUsed).toBe("separate");
    const single = plumeMassFlow(v.fireSources![0]!.convectiveKw, 2.5).g;
    expect(v.fireSources![0]!.massFlowKgS).toBeCloseTo(single, 6);
    expect(v.massFlowKgS).toBeCloseTo(2 * single, 6);
    expect(v.checks.find((c) => c.code === "EVACUATION_SMOKE_FREE")!.ok).toBe(true);
    expect(v.warnings.some((w) => w.code === "MULTI_FIRE_MODEL")).toBe(true);
  });

  it("близко расположенные очаги объединяются в один факел (авто)", () => {
    const closeSources = [
      { name: "Очаг A", xM: 0, yM: 0, fireAreaM2: 2 },
      { name: "Очаг B", xM: 3, yM: 0, fireAreaM2: 2 },
    ];
    const v = calcSmoke(
      baseInput({ scenario: "multi", fireSources: closeSources, firePlumeMode: "auto", roomHeightM: 3.5, smokeFreeHeightM: 2.5 }),
    ).value!;
    expect(v.firePlumeModeUsed).toBe("merged");
    expect(v.massFlowKgS).toBeCloseTo(plumeMassFlow(v.convectiveKw, 2.5).g, 6);
    expect(v.massFlowKgS).toBeLessThan(2 * plumeMassFlow(v.fireSources![0]!.convectiveKw, 2.5).g);
  });

  it("низкая граница дымового слоя не проходит проверку путей эвакуации", () => {
    const v = calcSmoke(
      baseInput({ scenario: "multi", fireSources: sources, roomHeightM: 3.5, smokeFreeHeightM: 2.0 }),
    ).value!;
    const check = v.checks.find((c) => c.code === "EVACUATION_SMOKE_FREE")!;
    expect(check.ok).toBe(false);
    expect(v.evacuationSmokeFreeOk).toBe(false);
  });

  it("некорректная площадь очага — ошибка", () => {
    const r = calcSmoke(
      baseInput({ scenario: "multi", fireSources: [{ name: "Очаг", xM: 0, yM: 0, fireAreaM2: 0 }] }),
    );
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("BAD_FIRE_SOURCES");
  });
});
