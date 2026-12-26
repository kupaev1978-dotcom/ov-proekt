import { describe, it, expect } from "vitest";
import { flowFromSensibleHeat } from "./airExchange";
import { enthalpyKJkg, pointFromTRH } from "./id";
import { calcHeatLoss } from "./heatLoss";
import { calcDuctSection } from "./aerodynamics";
import { calcSmoke } from "./smoke";
import { calcPressurization } from "./pressurization";
import { calcNaturalVentilation } from "./naturalVentilation";
import { aWeightedLevelDb, fanOctavePowerFromDba } from "./acoustics";
import { evaluateChiller, type ChillerCandidate } from "./hvac";
import { defaultSmokeInput } from "../domain/smokeData";
import { defaultPressInput } from "../domain/pressurizationData";

/**
 * Эталонные примеры расчётов (фаза 11). Каждый тест сравнивает результат ядра
 * с независимым ручным расчётом по формуле; перечень — в src/norms/verification.ts.
 */

describe("эталонные примеры расчётов", () => {
  it("воздухообмен по явным теплоизбыткам: L = Q / (ρ·c·Δt)", () => {
    const q = 5000;
    const rho = 1.2;
    const cp = 1.005;
    const dt = 5;
    const expectedM3s = q / (rho * cp * 1000 * dt);
    const flow = flowFromSensibleHeat(q, rho, cp, 25, 20);
    expect(flow).not.toBeNull();
    expect(flow!).toBeCloseTo(expectedM3s, 9);
    expect(flow! * 3600).toBeCloseTo(2985.0746, 3);
  });

  it("теплопотери через стену: Q = A·Δt / R", () => {
    const res = calcHeatLoss({
      tInternalC: 20,
      tOutsideC: -20,
      elements: [{ kind: "wall", areaM2: 10, rM2KW: 2.0 }],
    });
    expect(res.ok).toBe(true);
    expect(res.value!.transmissionW).toBeCloseTo(200, 9);
    expect(res.value!.totalW).toBeCloseTo(200, 9);
  });

  it("энтальпия влажного воздуха: h = 1,006·t + d·(2501 + 1,86·t)", () => {
    const expected = 1.006 * 20 + 0.01 * (2501 + 1.86 * 20);
    expect(enthalpyKJkg(20, 0.01)).toBeCloseTo(expected, 9);
    expect(expected).toBeCloseTo(45.502, 6);
    const p = pointFromTRH(20, 0.5, 101325);
    expect(p.phi).toBeCloseTo(0.5, 2);
    expect(p.tC).toBeCloseTo(20, 6);
  });

  it("трение в круглом воздуховоде по Альтшулю", () => {
    const flowM3s = 1000 / 3600;
    const d = 0.315;
    const lengthM = 10;
    const rho = 1.2;
    const nu = 15.06e-6;
    const roughness = 0.0001;
    const area = (Math.PI * d * d) / 4;
    const v = flowM3s / area;
    const re = (v * d) / nu;
    const lambda = 0.11 * Math.pow(roughness / d + 68 / re, 0.25);
    const dynamic = (rho * v * v) / 2;
    const expectedFriction = lambda * (lengthM / d) * dynamic;

    const res = calcDuctSection({ flowM3s, lengthM, diameterM: d, roughnessM: roughness, rhoKgM3: rho });
    expect(res.ok).toBe(true);
    expect(res.value!.velocityMs).toBeCloseTo(v, 9);
    expect(res.value!.dynamicPressurePa).toBeCloseTo(dynamic, 9);
    expect(res.value!.frictionPa).toBeCloseTo(expectedFriction, 6);
  });

  it("дымоудаление из коридора: G = k·A_д·√H_д", () => {
    const input = defaultSmokeInput("corridor", "ДУ-1");
    input.doorAreaM2 = 2.52;
    input.doorHeightM = 2.1;
    input.buildingType = "public";
    const expected = 1.2 * 2.52 * Math.sqrt(2.1);
    const res = calcSmoke(input);
    expect(res.ok).toBe(true);
    expect(res.value!.massFlowKgS).toBeCloseTo(expected, 9);
  });

  it("подпор: расход через открытые двери L = 3600·v·F и подсосы через щели", () => {
    const input = defaultPressInput("stairwell", "ПД-1");
    input.doorWidthM = 1.2;
    input.doorHeightM = 2.1;
    input.openDoorsCount = 1;
    input.minOpenDoorVelocityMs = 1.3;
    const res = calcPressurization(input);
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.openDoorAreaM2).toBeCloseTo(2.52, 9);
    expect(v.openDoorFlowM3h).toBeCloseTo(3600 * 1.3 * 2.52, 6);

    const rhoAmb = 353 / (input.ambientTempC + 273.15);
    const perimeter = 2 * input.doorHeightM + input.doorWidthM;
    const gapArea = perimeter * (input.doorGapMm / 1000) + input.doorWidthM * (input.thresholdGapMm / 1000);
    const totalGap = input.closedDoorsCount * gapArea + input.otherLeakAreaM2;
    const expectedLeak = 3600 * input.dischargeCoefficient * totalGap * Math.sqrt((2 * input.targetPressurePa) / rhoAmb);
    expect(v.leakageFlowM3h).toBeCloseTo(expectedLeak, 6);
  });

  it("естественная вентиляция: тепловой напор, ветровой напор и расход через проёмы", () => {
    const input = {
      systemCode: "ЕВ1",
      name: "Эталон",
      heightM: 6,
      indoorTempC: 24,
      outdoorTempC: 20,
      windSpeedMs: 3,
      windCoefficient: 0.6,
      dischargeCoefficient: 0.6,
      inletAreaM2: 1.5,
      outletAreaM2: 1.5,
      requiredFlowM3h: 1000,
      networkLossPa: 0,
    };
    const rhoOut = 353 / (20 + 273.15);
    const rhoIn = 353 / (24 + 273.15);
    const thermal = 9.81 * 6 * (rhoOut - rhoIn);
    const wind = 0.5 * rhoOut * 9 * 0.6;
    const total = thermal + wind;
    const aEq = (1.5 * 1.5) / Math.sqrt(1.5 * 1.5 + 1.5 * 1.5);
    const rhoMean = (rhoOut + rhoIn) / 2;
    const flow = 0.6 * aEq * Math.sqrt((2 * total) / rhoMean) * 3600;
    const res = calcNaturalVentilation(input);
    expect(res.ok).toBe(true);
    expect(res.value!.thermalPressurePa).toBeCloseTo(thermal, 9);
    expect(res.value!.windPressurePa).toBeCloseTo(wind, 9);
    expect(res.value!.totalPressurePa).toBeCloseTo(total, 9);
    expect(res.value!.flowM3h).toBeCloseTo(flow, 6);
  });

  it("акустика: коррекция А и нормировка октавного спектра по L_A", () => {
    const levels = fanOctavePowerFromDba(75);
    expect(aWeightedLevelDb(levels)).toBeCloseTo(75, 9);
    const aCorr = [-26.2, -16.1, -8.6, -3.2, 0, 1.2, 1.0, -1.1];
    const flat = [60, 60, 60, 60, 60, 60, 60, 60];
    const expected = 10 * Math.log10(flat.reduce((s, l, i) => s + Math.pow(10, (l + aCorr[i]!) / 10), 0));
    expect(aWeightedLevelDb(flat)).toBeCloseTo(expected, 9);
  });

  it("расход воды чиллера: G = 3,6·Q / (c·ΔT)", () => {
    const item: ChillerCandidate = {
      id: "bench-chiller",
      kind: "chiller",
      brand: "test",
      model: "T-100",
      name: "Чиллер 100 кВт",
      source: "эталон",
      date: "2026-01-01",
      coolingKw: 110,
      powerCoolingKw: 30,
      waterFlowM3h: 20,
    };
    const res = evaluateChiller(item, { requiredCoolingKw: 100, chilledWaterDeltaTK: 5, marginPercent: 0 });
    expect(res.waterFlowM3h).toBeCloseTo((100 / (4.186 * 5)) * 3.6, 6);
    expect(res.waterFlowM3h).toBeCloseTo(17.2002, 3);
  });
});
