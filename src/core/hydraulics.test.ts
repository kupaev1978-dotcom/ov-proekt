import { describe, it, expect } from "vitest";
import {
  availableNpshM,
  calcHydraulics,
  evaluatePump,
  findPumpWorkingPoint,
  pumpHeadAt,
  selectPumps,
  valvePressureDropPa,
  waterFlowM3h,
  waterVaporPressureKPa,
  type HydraulicInput,
  type HydraulicValveCandidate,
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

const balancingValve: HydraulicValveCandidate = {
  id: "bv-50",
  brand: "ДЕМО",
  model: "КБ-50",
  name: "Клапан балансировочный",
  valveType: "balancingValve",
  diameterMm: 50,
  kvM3h: 25,
  settingUnit: "оборот",
  settingCurve: [
    { setting: 0, kvM3h: 0 },
    { setting: 1, kvM3h: 3 },
    { setting: 2, kvM3h: 7.5 },
    { setting: 3, kvM3h: 13.75 },
    { setting: 4, kvM3h: 25 },
  ],
  source: "тест",
  date: "2026-01-01",
};

const controlValveGood: HydraulicValveCandidate = {
  id: "cv-good",
  brand: "ДЕМО",
  model: "КР-25",
  name: "Клапан регулирующий",
  valveType: "controlValve",
  diameterMm: 25,
  kvM3h: 10,
  source: "тест",
  date: "2026-01-01",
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

  it("подбирает балансировочный клапан из каталога, настройку и авторитет", () => {
    const res = calcHydraulics(
      baseInput({
        branches: [
          { name: "Ветвь A", loadKw: 50, lengthM: 5, fittingsZeta: 4, terminalLossKPa: 25, ringId: "К1" },
          { name: "Ветвь B", loadKw: 50, lengthM: 25, fittingsZeta: 4, terminalLossKPa: 25, ringId: "К1" },
        ],
      }),
      { balancingValves: [balancingValve] },
    );
    expect(res.ok).toBe(true);
    const v = res.value!;
    const a = v.branches.find((b) => b.name === "Ветвь A")!;
    expect(a.balancingValve).toBeTruthy();
    expect(a.balancingValve!.valve.id).toBe("bv-50");
    expect(a.balancingValve!.setting).not.toBeNull();
    expect(a.balancingValve!.setting!).toBeGreaterThan(0);
    expect(a.balancingValve!.setting!).toBeLessThanOrEqual(4);
    expect(a.balancingValve!.authority).not.toBeNull();
    expect(a.balancingValve!.authority!).toBeGreaterThan(0);
    expect(a.balancingValve!.ok).toBe(true);
    expect(a.balancingResidualPercent ?? 0).toBeCloseTo(0, 3);
    expect(v.checks.find((c) => c.code === "BALANCING")!.ok).toBe(true);
    const ring = v.rings![0]!;
    expect(ring.ringId).toBe("К1");
    expect(ring.maxNaturalMismatchPercent).toBeGreaterThan(0);
    expect(ring.branches.find((b) => b.branchName === "Ветвь A")!.naturalFlowM3h).toBeGreaterThan(a.flowM3h);
    expect(ring.maxFinalMismatchPercent).toBeCloseTo(0, 2);
    expect(ring.ok).toBe(true);
    expect(v.checks.find((c) => c.code === "RING_BALANCING")!.ok).toBe(true);
  });

  it("авторитет регулирующего клапана: проверка по каталогу Kvs", () => {
    const low = calcHydraulics(baseInput({ branches: [{ name: "Ветвь 1", loadKw: 100, lengthM: 10, diameterMm: 50, fittingsZeta: 4, terminalLossKPa: 25, controlValve: { ...controlValveGood, id: "cv-big", kvM3h: 160 } }] }));
    const lowValve = low.value!.branches[0]!.controlValve!;
    expect(lowValve.authority).not.toBeNull();
    expect(lowValve.authority!).toBeLessThan(0.3);
    expect(lowValve.ok).toBe(false);
    expect(low.value!.checks.find((c) => c.code === "VALVE_AUTHORITY")!.ok).toBe(false);

    const good = calcHydraulics(baseInput({ branches: [{ name: "Ветвь 1", loadKw: 100, lengthM: 10, diameterMm: 50, fittingsZeta: 4, terminalLossKPa: 25, controlValve: controlValveGood }] }));
    expect(good.value!.branches[0]!.controlValve!.ok).toBe(true);
    expect(good.value!.checks.find((c) => c.code === "VALVE_AUTHORITY")!.ok).toBe(true);
    expect(valvePressureDropPa(10, 10)).toBeCloseTo(100_000, 6);
  });

  it("автоматически подбирает регулирующие клапаны из каталога", () => {
    const res = calcHydraulics(baseInput(), { controlValves: [controlValveGood] });
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.branches.every((b) => b.controlValve?.valve.id === "cv-good")).toBe(true);
    expect(v.branches.every((b) => b.controlValve?.ok)).toBe(true);
    expect(v.checks.find((c) => c.code === "VALVE_AUTHORITY")!.ok).toBe(true);
  });

  it("учитывает потери в общем оборудовании и оборудовании ветвей", () => {
    const base = calcHydraulics(baseInput()).value!;
    const withCommon = calcHydraulics(baseInput({ equipment: [{ name: "Фильтр", location: "common", pressureDropKPa: 15 }] })).value!;
    expect(withCommon.worstPathPa - base.worstPathPa).toBeCloseTo(15_000, 3);
    expect(withCommon.commonEquipmentLossPa!).toBeCloseTo(base.chillerLossPa + 15_000, 3);
    expect(withCommon.equipmentLosses!.some((e) => e.name === "Фильтр" && e.scope === "common")).toBe(true);

    const withBranch = calcHydraulics(
      baseInput({
        branches: [
          { name: "Ветвь 1", loadKw: 50, lengthM: 10, diameterMm: 50, fittingsZeta: 4, terminalLossKPa: 25, equipmentLossKPa: 10 },
          { name: "Ветвь 2", loadKw: 50, lengthM: 10, diameterMm: 50, fittingsZeta: 4, terminalLossKPa: 25, equipmentLossKPa: 10 },
        ],
      }),
    ).value!;
    expect(withBranch.branches.every((b) => (b.equipmentLossPa ?? 0) === 10_000)).toBe(true);
    expect(withBranch.worstPathPa - base.worstPathPa).toBeCloseTo(10_000, 3);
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

  it("проверяет кавитацию по NPSHa и NPSHr каталога", () => {
    expect(waterVaporPressureKPa(20)).toBeCloseTo(2.34, 1);
    expect(waterVaporPressureKPa(70)).toBeGreaterThan(30);
    const npshOpen = availableNpshM({ fluidTempC: 7, suctionPressureKPa: 101.325 });
    expect(npshOpen).toBeGreaterThan(9);
    expect(availableNpshM({ fluidTempC: 7, suctionPressureKPa: 101.325, suctionStaticHeadM: 2 })).toBeCloseTo(npshOpen + 2, 6);
    expect(
      availableNpshM({ fluidTempC: 7, suctionPressureKPa: 101.325, suctionLossKPa: 10 }),
    ).toBeLessThan(npshOpen - 1);

    const hyd = calcHydraulics(baseInput()).value!;
    const pumpWithNpsh: PumpCandidate = { ...pumpOk, npshRequiredM: 4 };
    const badOpts = {
      requiredFlowM3h: hyd.requiredPumpFlowM3h,
      requiredHeadM: hyd.requiredPumpHeadM,
      systemHeadM: hyd.systemHeadAtDesignM,
      motorReserve: 1.15,
      fluidTempC: 70,
      suctionPressureKPa: 101.325,
      suctionStaticHeadM: 0,
      suctionLossKPa: 40,
      npshMarginM: 0.5,
    };
    const bad = evaluatePump(pumpWithNpsh, badOpts);
    expect(bad.cavitationChecked).toBe(true);
    expect(bad.cavitationOk).toBe(false);
    expect(bad.ok).toBe(false);
    expect(bad.issues.some((s) => s.includes("кавитационный запас"))).toBe(true);
    expect(bad.checks.find((c) => c.code === "PUMP_NPSH")!.ok).toBe(false);

    const good = evaluatePump(pumpWithNpsh, { ...badOpts, suctionStaticHeadM: 5 });
    expect(good.cavitationOk).toBe(true);
    expect(good.ok).toBe(true);
    expect(good.npshMarginM!).toBeGreaterThan(0.5);
    expect(good.checks.find((c) => c.code === "PUMP_NPSH")!.ok).toBe(true);
  });
});
