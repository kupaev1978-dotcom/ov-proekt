import { describe, it, expect } from "vitest";
import {
  calcHydraulics,
  evaluatePump,
  findPumpWorkingPoint,
  pumpHeadAt,
  selectPumps,
  waterFlowM3h,
  type HydraulicInput,
  type PumpCandidate,
} from "./hydraulics";

function baseInput(overrides: Partial<HydraulicInput> = {}): HydraulicInput {
  return {
    systemCode: "ХС1",
    name: "Холодоснабжение",
    mode: "cooling",
    totalLoadKw: 100,
    deltaTK: 5,
    materialId: "steel",
    mainLengthM: 30,
    mainDiameterMm: 65,
    mainFittingsZeta: 5,
    branchCount: 2,
    branchLengthM: 10,
    branchDiameterMm: 50,
    branchFittingsZeta: 4,
    terminalLossKPa: 25,
    chillerLossKPa: 40,
    reservePercent: 10,
    ...overrides,
  };
}

const pumpOk: PumpCandidate = {
  id: "p-ok",
  brand: "ДЕМО",
  model: "Н-25",
  name: "Насос циркуляционный",
  pumpType: "circulation",
  flowM3h: 20,
  headM: 14,
  powerKw: 2.2,
  efficiency: 0.6,
  maxTempC: 110,
  curve: [
    { qM3h: 0, hM: 20 },
    { qM3h: 15, hM: 16 },
    { qM3h: 25, hM: 10 },
    { qM3h: 35, hM: 2 },
  ],
  source: "тест",
  date: "2026-01-01",
};

const pumpWeak: PumpCandidate = {
  ...pumpOk,
  id: "p-weak",
  model: "Н-слабый",
  curve: [
    { qM3h: 0, hM: 11 },
    { qM3h: 15, hM: 9 },
    { qM3h: 25, hM: 5 },
    { qM3h: 35, hM: 1 },
  ],
};

describe("гидравлика водяной сети", () => {
  it("расход воды: G = 3,6·Q / (c·ΔT)", () => {
    expect(waterFlowM3h(100, 5)).toBeCloseTo(17.2, 2);
    expect(waterFlowM3h(0, 5)).toBe(0);
    expect(waterFlowM3h(100, 0)).toBe(0);
  });

  it("двухтрубная схема: скорости, потери и требуемый напор насоса", () => {
    const res = calcHydraulics(baseInput());
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.totalLoadKw).toBeCloseTo(100, 6);
    expect(v.totalFlowM3h).toBeCloseTo(17.2, 2);
    expect(v.branches).toHaveLength(2);
    expect(v.main.velocityMs).toBeLessThan(2);
    expect(v.main.velocityOk).toBe(true);
    expect(v.branches.every((b) => b.velocityOk)).toBe(true);
    expect(v.worstPathPa).toBeGreaterThan(50_000);
    expect(v.requiredPumpHeadPa).toBeCloseTo(v.worstPathPa * 1.1, 3);
    expect(v.requiredPumpHeadM).toBeCloseTo(v.requiredPumpHeadPa / (998 * 9.81), 3);
    expect(v.requiredPumpFlowM3h).toBeCloseTo(v.totalFlowM3h, 6);
    // симметричные ветви — балансировочные клапаны не требуются
    expect(v.branches.every((b) => b.balancingKvRequired === null)).toBe(true);
    expect(v.checks.every((c) => c.ok)).toBe(true);
  });

  it("несимметричные ветви: определяется худшая ветвь и Kv балансировочного клапана", () => {
    const res = calcHydraulics(
      baseInput({
        branches: [
          { name: "Ветвь A", loadKw: 50, lengthM: 5, fittingsZeta: 4, terminalLossKPa: 25 },
          { name: "Ветвь B", loadKw: 50, lengthM: 25, fittingsZeta: 4, terminalLossKPa: 25 },
        ],
      }),
    );
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.worstBranchName).toBe("Ветвь B");
    const a = v.branches.find((b) => b.name === "Ветвь A")!;
    const b = v.branches.find((b) => b.name === "Ветвь B")!;
    expect(a.balancingValvePressurePa).toBeGreaterThan(0);
    expect(a.balancingKvRequired).not.toBeNull();
    expect(a.balancingKvRequired!).toBeGreaterThan(0);
    expect(b.balancingValvePressurePa).toBeCloseTo(0, 6);
    expect(b.balancingKvRequired).toBeNull();
    // проверка формулы Kv = G / √(Δp, бар)
    expect(a.balancingKvRequired!).toBeCloseTo(a.flowM3h / Math.sqrt(a.balancingValvePressurePa / 1e5), 6);
  });

  it("возвращает ошибку при некорректных исходных данных", () => {
    const bad = calcHydraulics(baseInput({ deltaTK: 0 }));
    expect(bad.ok).toBe(false);
    expect(bad.errors[0]?.code).toBe("BAD_DELTA_T");
  });
});

describe("подбор насосов", () => {
  it("интерполирует кривую и находит рабочую точку", () => {
    expect(pumpHeadAt(pumpOk.curve, 15)).toBeCloseTo(16, 6);
    expect(pumpHeadAt(pumpOk.curve, 20)).toBeCloseTo(13, 6);
    const wp = findPumpWorkingPoint(pumpOk.curve, 17.2, 11.42);
    expect(wp).not.toBeNull();
    expect(wp!.qM3h).toBeGreaterThan(15);
    expect(wp!.hM).toBeGreaterThan(11.42);
  });

  it("выбирает подходящий насос и отклоняет слабый", () => {
    const hyd = calcHydraulics(baseInput()).value!;
    const opts = {
      requiredFlowM3h: hyd.requiredPumpFlowM3h,
      requiredHeadM: hyd.requiredPumpHeadM,
      systemHeadM: hyd.systemHeadAtDesignM,
      motorReserve: 1.15,
      fluidTempC: 70,
    };
    const okRes = evaluatePump(pumpOk, opts);
    expect(okRes.ok).toBe(true);
    expect(okRes.workingQ_M3h).not.toBeNull();
    expect(okRes.requiredMotorKw).not.toBeNull();
    expect(okRes.requiredMotorKw!).toBeLessThanOrEqual(pumpOk.powerKw);
    expect(okRes.requiredMotorKw!).toBeCloseTo(
      ((okRes.workingQ_M3h! / 3600) * (okRes.workingH_M! * 998 * 9.81)) / 1000 / pumpOk.efficiency * 1.15,
      5,
    );

    const weakRes = evaluatePump(pumpWeak, opts);
    expect(weakRes.ok).toBe(false);
    expect(weakRes.issues.some((s) => s.includes("Недостаточный напор"))).toBe(true);

    const list = selectPumps([pumpWeak, pumpOk], opts);
    expect(list[0]!.item.id).toBe("p-ok");
    expect(list[0]!.ok).toBe(true);
  });
});
