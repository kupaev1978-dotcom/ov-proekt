import { describe, it, expect } from "vitest";
import { calcPressurization, type PressurizationInput } from "./pressurization";
import { PRESSURIZATION_DEFAULTS, MGN_DEFAULTS, MGN_PROJECTION_AREAS_M2 } from "../norms/pressurization";

const baseInput = (over: Partial<PressurizationInput> = {}): PressurizationInput => ({
  objectType: "stairwell",
  systemCode: "ПД1",
  name: "Тест",
  targetPressurePa: PRESSURIZATION_DEFAULTS.targetPressurePa,
  minPressurePa: PRESSURIZATION_DEFAULTS.minPressurePa,
  maxPressurePa: PRESSURIZATION_DEFAULTS.maxPressurePa,
  ambientTempC: PRESSURIZATION_DEFAULTS.ambientTempC,
  indoorTempC: PRESSURIZATION_DEFAULTS.indoorTempC,
  buildingHeightM: PRESSURIZATION_DEFAULTS.buildingHeightM,
  dischargeCoefficient: PRESSURIZATION_DEFAULTS.dischargeCoefficient,
  openDoorsCount: PRESSURIZATION_DEFAULTS.openDoorsCount,
  doorWidthM: PRESSURIZATION_DEFAULTS.doorWidthM,
  doorHeightM: PRESSURIZATION_DEFAULTS.doorHeightM,
  minOpenDoorVelocityMs: PRESSURIZATION_DEFAULTS.minOpenDoorVelocityMs,
  closedDoorsCount: PRESSURIZATION_DEFAULTS.closedDoorsCount,
  doorGapMm: PRESSURIZATION_DEFAULTS.doorGapMm,
  thresholdGapMm: PRESSURIZATION_DEFAULTS.thresholdGapMm,
  otherLeakAreaM2: 0,
  networkLossPa: PRESSURIZATION_DEFAULTS.networkLossPa,
  reservePercent: PRESSURIZATION_DEFAULTS.reservePercent,
  reliefValveCapacityM3h: 0,
  doorCloserForceN: PRESSURIZATION_DEFAULTS.doorCloserForceN,
  maxDoorForceN: PRESSURIZATION_DEFAULTS.maxDoorForceN,
  ...over,
});

describe("подпор воздуха: расходы", () => {
  it("расход через открытые двери: 1,3 м/с × 2,52 м² → 11 794 м³/ч", () => {
    const r = calcPressurization(baseInput());
    expect(r.ok).toBe(true);
    const v = r.value!;
    expect(v.openDoorAreaM2).toBeCloseTo(2.52, 6);
    expect(v.openDoorFlowM3h).toBeCloseTo(3600 * 1.3 * 2.52, 2);
    expect(v.openDoorVelocityMs).toBeCloseTo(1.3, 6);
  });

  it("подсосы через неплотности дверей считаются по формуле истечения", () => {
    const v = calcPressurization(baseInput()).value!;
    const gapPerDoor = (2 * 2.1 + 1.2) * 0.0015 + 1.2 * 0.005;
    expect(v.gapAreaPerDoorM2).toBeCloseTo(gapPerDoor, 6);
    expect(v.totalGapAreaM2).toBeCloseTo(gapPerDoor * 5, 6);
    const rho = 353 / (20 + 273.15);
    const expected = 3600 * 0.65 * gapPerDoor * 5 * Math.sqrt((2 * 30) / rho);
    expect(v.leakageFlowDoorsM3h).toBeCloseTo(expected, 1);
    expect(v.leakageFlowM3h).toBeCloseTo(expected, 1);
  });

  it("суммарный расход и расход вентилятора с запасом", () => {
    const v = calcPressurization(baseInput()).value!;
    expect(v.totalFlowM3h).toBeCloseTo(v.openDoorFlowM3h + v.leakageFlowM3h, 3);
    expect(v.requiredFlowM3h).toBeCloseTo(v.totalFlowM3h * 1.1, 3);
    expect(v.requiredPressurePa).toBeCloseTo((30 + 250) * 1.1, 6);
  });

  it("усилие открывания двери: ΔP·F/2 + доводчик", () => {
    const v = calcPressurization(baseInput()).value!;
    expect(v.doorPressureForceN).toBeCloseTo((30 * 2.52) / 2, 6);
    expect(v.doorForceN).toBeCloseTo(30 * 2.52 / 2 + 20, 6);
    expect(v.doorForceOk).toBe(true);
  });

  it("проверки проходят при корректных данных", () => {
    const v = calcPressurization(baseInput()).value!;
    const byCode = new Map(v.checks.map((c) => [c.code, c]));
    expect(byCode.get("PRESSURE_RANGE")!.ok).toBe(true);
    expect(byCode.get("OPEN_DOOR_VELOCITY")!.ok).toBe(true);
    expect(byCode.get("STACK_PRESSURE")!.ok).toBe(true);
    expect(byCode.get("DOOR_FORCE")!.ok).toBe(true);
    expect(byCode.get("RELIEF")!.ok).toBe(true);
    expect(v.mgnChecklist).toHaveLength(0);
  });
});

describe("подпор воздуха: проверки и пределы", () => {
  it("перепад вне диапазона 20…150 Па — замечание", () => {
    const low = calcPressurization(baseInput({ targetPressurePa: 10 })).value!;
    expect(low.checks.find((c) => c.code === "PRESSURE_RANGE")!.ok).toBe(false);
    const high = calcPressurization(baseInput({ targetPressurePa: 160 })).value!;
    expect(high.checks.find((c) => c.code === "PRESSURE_RANGE")!.ok).toBe(false);
  });

  it("скорость в открытом проёме ниже 1,3 м/с — замечание", () => {
    const v = calcPressurization(baseInput({ minOpenDoorVelocityMs: 1.0 })).value!;
    expect(v.openDoorFlowM3h).toBeCloseTo(3600 * 1.0 * 2.52, 2);
    expect(v.checks.find((c) => c.code === "OPEN_DOOR_VELOCITY")!.ok).toBe(false);
  });

  it("тепловой напор учитывает высоту и температуру", () => {
    const v = calcPressurization(baseInput({ buildingHeightM: 30, ambientTempC: -25, indoorTempC: 20 })).value!;
    const rhoAmb = 353 / (-25 + 273.15);
    const rhoIn = 353 / (20 + 273.15);
    expect(v.stackEffectPa).toBeCloseTo((30 * 9.81 * Math.abs(rhoAmb - rhoIn)) / 2, 3);
    expect(v.maxEstimatedPressurePa).toBeCloseTo(30 + v.stackEffectPa, 6);
    const over = calcPressurization(
      baseInput({ buildingHeightM: 30, ambientTempC: -25, indoorTempC: 20, targetPressurePa: 140 }),
    ).value!;
    expect(over.checks.find((c) => c.code === "STACK_PRESSURE")!.ok).toBe(false);
    expect(over.warnings.some((w) => w.code === "STACK_OVERPRESSURE")).toBe(true);
  });

  it("превышение усилия открывания двери — замечание", () => {
    const v = calcPressurization(baseInput({ maxDoorForceN: 50 })).value!;
    expect(v.doorForceOk).toBe(false);
    expect(v.checks.find((c) => c.code === "DOOR_FORCE")!.ok).toBe(false);
    expect(v.warnings.some((w) => w.code === "DOOR_FORCE_HIGH")).toBe(true);
  });

  it("недостаточная производительность КИД — замечание", () => {
    const v = calcPressurization(baseInput({ reliefValveCapacityM3h: 5000 })).value!;
    expect(v.reliefRequiredM3h).toBeGreaterThan(10000);
    expect(v.checks.find((c) => c.code === "RELIEF")!.ok).toBe(false);
  });

  it("ошибки: нулевая дверь и нулевой перепад", () => {
    expect(calcPressurization(baseInput({ doorWidthM: 0 })).ok).toBe(false);
    expect(calcPressurization(baseInput({ targetPressurePa: 0 })).ok).toBe(false);
  });
});

describe("чек-лист зоны безопасности МГН", () => {
  const mgn = {
    areaM2: MGN_DEFAULTS.areaM2,
    widthM: MGN_DEFAULTS.widthM,
    depthM: MGN_DEFAULTS.depthM,
    places: MGN_DEFAULTS.places,
    companions: MGN_DEFAULTS.companions,
    doorWidthM: MGN_DEFAULTS.doorWidthM,
    nearEvacuationExit: true,
    fireResistanceOk: true,
    autonomyOk: true,
    pressurizationProvided: true,
    smokeRemovalProvided: true,
    communicationOk: true,
    lightingOk: true,
    signageOk: true,
  };

  it("соответствующая зона проходит все пункты", () => {
    const v = calcPressurization(baseInput({ objectType: "mgnSafety", targetPressurePa: 20, mgn })).value!;
    expect(v.mgnSummary).not.toBeNull();
    expect(v.mgnSummary!.total).toBeGreaterThanOrEqual(10);
    expect(v.mgnSummary!.fail).toBe(0);
    expect(v.mgnChecklist.every((i) => i.status === "ok")).toBe(true);
  });

  it("малая площадь и отсутствие подпора — несоответствия", () => {
    const v = calcPressurization(
      baseInput({
        objectType: "mgnSafety",
        targetPressurePa: 20,
        mgn: { ...mgn, areaM2: 2, pressurizationProvided: false },
      }),
    ).value!;
    const area = v.mgnChecklist.find((i) => i.code === "MGN_AREA")!;
    expect(area.status).toBe("fail");
    expect(v.mgnChecklist.find((i) => i.code === "MGN_PRESSURIZATION")!.status).toBe("fail");
    expect(v.mgnSummary!.fail).toBe(2);
  });

  it("усилие открывания более 50 Н — несоответствие для МГН", () => {
    const v = calcPressurization(baseInput({ objectType: "mgnSafety", targetPressurePa: 60, mgn })).value!;
    // F = 60·2,52/2 + 20 = 95,6 Н > 50 Н
    expect(v.mgnChecklist.find((i) => i.code === "MGN_DOOR_FORCE")!.status).toBe("fail");
  });

  it("площади проекций МГН соответствуют методике № 1140 (прил. 2, п. 10, табл. П2.5)", () => {
    expect(MGN_PROJECTION_AREAS_M2.wheelchair).toBe(0.96);
    expect(MGN_PROJECTION_AREAS_M2.blindWithCane).toBe(0.4);
    expect(MGN_PROJECTION_AREAS_M2.m3OneSupport).toBe(0.2);
    expect(MGN_PROJECTION_AREAS_M2.m3TwoSupports).toBe(0.3);
    expect(MGN_PROJECTION_AREAS_M2.elderlyFrail).toBe(0.2);
    expect(MGN_PROJECTION_AREAS_M2.carriedOnStretcher).toBe(1.05);
    expect(MGN_PROJECTION_AREAS_M2.carriedOnGurney).toBe(1.58);
    const v = calcPressurization(baseInput({ objectType: "mgnSafety", targetPressurePa: 20, mgn })).value!;
    expect(v.mgnChecklist.find((i) => i.code === "MGN_AREA")!.ref).toContain("9.2");
  });
});
