import { describe, it, expect } from "vitest";
import {
  evaluateChiller,
  evaluateFanCoil,
  evaluateSplit,
  selectChillers,
  selectCurtains,
  selectFanCoils,
  selectSplits,
  selectVrf,
  type ChillerCandidate,
  type CurtainCandidate,
  type FanCoilCandidate,
  type SplitCandidate,
  type VrfCandidate,
} from "./hvac";

const baseSplit = (over: Partial<SplitCandidate> = {}): SplitCandidate => ({
  id: "s1",
  kind: "split",
  brand: "Test",
  model: "Split-35",
  name: "Сплит тест",
  source: "test",
  date: "2026-01-01",
  indoorUnitType: "wall",
  multiSplit: false,
  maxIndoorUnits: 1,
  coolingKw: 3.5,
  heatingKw: 4.0,
  powerCoolingKw: 1.0,
  powerHeatingKw: 1.1,
  eer: 3.5,
  cop: 3.6,
  airflowM3h: 600,
  noiseIndoorDba: 38,
  noiseOutdoorDba: 50,
  voltageV: 220,
  refrigerant: "R32",
  maxPipeLengthM: 20,
  maxHeightDiffM: 8,
  outdoorTempMinCoolingC: -10,
  outdoorTempMaxCoolingC: 46,
  outdoorTempMinHeatingC: -15,
  maxRoomAreaM2: 35,
  priceRub: 80000,
  ...over,
});

describe("подбор сплит-систем", () => {
  it("подходящая сплит-система проходит проверки", () => {
    const r = evaluateSplit(baseSplit(), {
      requiredCoolingKw: 3.0,
      requiredHeatingKw: 3.2,
      requireHeating: true,
      outdoorTempCoolingC: 22.6,
      outdoorTempHeatingC: -10,
      pipeLengthM: 12,
      heightDiffM: 5,
      maxNoiseDba: 40,
      roomAreaM2: 30,
      marginPercent: 7,
    });
    expect(r.ok).toBe(true);
    expect(r.requiredCoolingKw).toBeCloseTo(3.21, 2);
    expect(r.coolingMarginPercent).toBeCloseTo(16.67, 1);
    expect(r.heatingMarginPercent).toBeCloseTo(25, 1);
  });

  it("недостаточная мощность, трасса, шум и площадь — замечания", () => {
    const r = evaluateSplit(baseSplit(), {
      requiredCoolingKw: 4.0,
      outdoorTempCoolingC: 50,
      outdoorTempHeatingC: -20,
      pipeLengthM: 25,
      heightDiffM: 10,
      maxNoiseDba: 32,
      roomAreaM2: 45,
      requireHeating: true,
      requiredHeatingKw: 4.0,
    });
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes("Недостаточная холодопроизводительность"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Охлаждение"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Обогрев"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Длина трассы"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Перепад высот"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Шум"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Площадь"))).toBe(true);
  });

  it("мультисплит: число внутренних блоков и мощность", () => {
    const ms = baseSplit({ multiSplit: true, maxIndoorUnits: 3, coolingKw: 7.5, heatingKw: 8.5, indoorUnitType: "wall" });
    const ok = evaluateSplit(ms, { requiredCoolingKw: 7.0, multiSplit: true, roomsCount: 3, marginPercent: 5 });
    expect(ok.ok).toBe(true);
    const tooMany = evaluateSplit(ms, { requiredCoolingKw: 7.0, multiSplit: true, roomsCount: 4, marginPercent: 5 });
    expect(tooMany.ok).toBe(false);
    expect(tooMany.issues.some((i) => i.includes("Число внутренних блоков"))).toBe(true);
  });

  it("selectSplits: одиночные и мультисплиты разделены, подходящие первыми", () => {
    const items = [
      baseSplit({ id: "small", model: "Small", coolingKw: 2.5, heatingKw: 2.8 }),
      baseSplit({ id: "ok", model: "Ok" }),
      baseSplit({ id: "multi", model: "Multi", multiSplit: true, maxIndoorUnits: 3, coolingKw: 7.5 }),
    ];
    const single = selectSplits(items, { requiredCoolingKw: 3.0 });
    expect(single).toHaveLength(2);
    expect(single[0]!.ok).toBe(true);
    expect(single[0]!.item.id).toBe("ok");
    const multi = selectSplits(items, { requiredCoolingKw: 7.0, multiSplit: true, roomsCount: 2 });
    expect(multi).toHaveLength(1);
    expect(multi[0]!.item.id).toBe("multi");
    expect(multi[0]!.ok).toBe(true);
  });
});

const indoor = (over: Partial<VrfCandidate> = {}): VrfCandidate => ({
  id: "vi",
  kind: "vrf",
  brand: "Test",
  model: "VRF-in",
  name: "Внутренний блок",
  source: "test",
  date: "2026-01-01",
  component: "indoor",
  indoorUnitType: "wall",
  coolingKw: 2.8,
  heatingKw: 3.1,
  airflowM3h: 480,
  noiseDba: 32,
  ...over,
});

const outdoor = (over: Partial<VrfCandidate> = {}): VrfCandidate => ({
  id: "vo",
  kind: "vrf",
  brand: "Test",
  model: "VRF-out",
  name: "Наружный блок",
  source: "test",
  date: "2026-01-01",
  component: "outdoor",
  coolingKw: 8,
  heatingKw: 8.8,
  powerCoolingKw: 2.4,
  noiseDba: 55,
  maxIndoorUnits: 4,
  maxPipeLengthM: 150,
  maxHeightDiffM: 50,
  outdoorTempMinCoolingC: -10,
  outdoorTempMaxCoolingC: 46,
  outdoorTempMinHeatingC: -20,
  maxConnectionRatio: 1.3,
  ...over,
});

describe("подбор VRF", () => {
  const rooms = [
    { roomId: "r1", label: "101", coolingKw: 2.5, heatingKw: 2.0 },
    { roomId: "r2", label: "102", coolingKw: 2.5, heatingKw: 2.0 },
  ];

  it("подбирает внутренние блоки и наружный блок с проверкой одновременности и подключения", () => {
    const res = selectVrf([indoor(), indoor({ id: "vi2", coolingKw: 5.6, heatingKw: 6.2, noiseDba: 38 })], [outdoor()], {
      rooms,
      simultaneity: 0.9,
      marginPercent: 5,
      outdoorTempCoolingC: 22.6,
      outdoorTempHeatingC: -20,
      pipeLengthM: 80,
      heightDiffM: 20,
    });
    expect(res.assignments).toHaveLength(2);
    expect(res.assignments.every((a) => a.ok)).toBe(true);
    expect(res.assignments[0]!.indoor!.coolingKw).toBe(2.8);
    expect(res.designCoolingKw).toBeCloseTo(4.5, 6);
    expect(res.designHeatingKw).toBeCloseTo(3.6, 6);
    expect(res.indoorTotalCoolingKw).toBeCloseTo(5.6, 6);
    const out = res.outdoorOptions[0]!;
    expect(out.ok).toBe(true);
    expect(out.connectionRatio).toBeCloseTo(0.7, 3);
    expect(out.coolingMarginPercent).toBeCloseTo(((8 - 4.5) / 4.5) * 100, 1);
  });

  it("превышение коэффициента подключения и числа внутренних блоков — замечания", () => {
    const res = selectVrf(
      [indoor(), indoor({ id: "vi2", coolingKw: 5.6, heatingKw: 6.2 })],
      [outdoor({ coolingKw: 4.2, heatingKw: 5.0, maxIndoorUnits: 1, maxConnectionRatio: 1.2 })],
      { rooms, simultaneity: 0.9, marginPercent: 5 },
    );
    const out = res.outdoorOptions[0]!;
    expect(out.ok).toBe(false);
    expect(out.issues.some((i) => i.includes("Коэффициент подключения"))).toBe(true);
    expect(out.issues.some((i) => i.includes("Число внутренних блоков"))).toBe(true);
    expect(out.issues.some((i) => i.includes("Холодопроизводительность"))).toBe(true);
  });

  it("если внутреннего блока не хватает — назначение не проходит", () => {
    const res = selectVrf([indoor()], [outdoor()], {
      rooms: [...rooms, { roomId: "r3", label: "103", coolingKw: 10, heatingKw: 8 }],
      simultaneity: 0.9,
    });
    const failed = res.assignments.find((a) => a.roomId === "r3")!;
    expect(failed.ok).toBe(false);
    expect(failed.indoor).not.toBeNull();
    expect(res.outdoorOptions[0]!.ok).toBe(false);
    expect(res.outdoorOptions[0]!.issues.some((i) => i.includes("Не для всех помещений"))).toBe(true);
  });
});

const chiller = (over: Partial<ChillerCandidate> = {}): ChillerCandidate => ({
  id: "c1",
  kind: "chiller",
  brand: "Test",
  model: "Chiller-100",
  name: "Чиллер тест",
  source: "test",
  date: "2026-01-01",
  compressorType: "винтовой",
  refrigerant: "R410A",
  coolingKw: 100,
  powerCoolingKw: 34,
  waterFlowM3h: 17.2,
  minOutdoorTempC: -20,
  maxOutdoorTempC: 45,
  ...over,
});

describe("подбор чиллеров", () => {
  it("подходящий чиллер и расход воды", () => {
    const r = evaluateChiller(chiller(), {
      requiredCoolingKw: 90,
      marginPercent: 7,
      outdoorTempCoolingC: 22.6,
      chilledWaterDeltaTK: 5,
    });
    expect(r.ok).toBe(true);
    expect(r.requiredCoolingKw).toBeCloseTo(96.3, 3);
    expect(r.waterFlowM3h).toBeCloseTo((90 / (4.186 * 5)) * 3.6, 4);
    expect(r.steps.some((s) => s.formula.includes("EER"))).toBe(true);
  });

  it("недостаточная мощность, температура и расход воды — замечания", () => {
    const r = evaluateChiller(chiller({ waterFlowM3h: 10 }), {
      requiredCoolingKw: 95,
      outdoorTempCoolingC: 50,
    });
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes("Холодопроизводительность"))).toBe(true);
    expect(r.issues.some((i) => i.includes("температура"))).toBe(true);
    expect(r.issues.some((i) => i.includes("расход воды"))).toBe(true);
  });

  it("selectChillers сортирует подходящие первыми", () => {
    const list = [chiller({ id: "small", coolingKw: 60, powerCoolingKw: 22 }), chiller({ id: "ok" })];
    const res = selectChillers(list, { requiredCoolingKw: 90 });
    expect(res[0]!.item.id).toBe("ok");
    expect(res[0]!.ok).toBe(true);
  });
});

const fanCoil = (over: Partial<FanCoilCandidate> = {}): FanCoilCandidate => ({
  id: "fc1",
  kind: "fanCoil",
  brand: "Test",
  model: "FC-50",
  name: "Фанкойл тест",
  source: "test",
  date: "2026-01-01",
  fcType: "cassette",
  coolingKw: 5.0,
  heatingKw: 6.2,
  airflowM3h: 750,
  waterFlowM3h: 0.86,
  waterPressureDropKPa: 20,
  noiseDba: 36,
  powerKw: 0.15,
  ...over,
});

describe("подбор фанкойлов", () => {
  it("подходящий фанкойл: расход воды и потери давления", () => {
    const r = evaluateFanCoil(fanCoil(), {
      requiredCoolingKw: 4.5,
      requiredHeatingKw: 5.5,
      requireHeating: true,
      marginPercent: 7,
      waterDeltaTK: 5,
      maxNoiseDba: 40,
    });
    expect(r.ok).toBe(true);
    expect(r.waterFlowM3h).toBeCloseTo((4.5 / (4.186 * 5)) * 3.6, 4);
    const ratio = r.waterFlowM3h / 0.86;
    expect(r.pressureDropKPa).toBeCloseTo(20 * ratio * ratio, 4);
  });

  it("шум, потери давления и мощность — замечания", () => {
    const r = evaluateFanCoil(fanCoil({ waterFlowM3h: 0.5 }), {
      requiredCoolingKw: 6.0,
      maxNoiseDba: 30,
      maxWaterPressureDropKPa: 10,
    });
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes("Холодопроизводительность"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Шум"))).toBe(true);
    expect(r.issues.some((i) => i.includes("расход воды"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Потери давления"))).toBe(true);
  });

  it("selectFanCoils фильтрует по типу", () => {
    const res = selectFanCoils([fanCoil(), fanCoil({ id: "fc2", fcType: "duct" })], {
      requiredCoolingKw: 4.5,
      fcType: "duct",
    });
    expect(res).toHaveLength(1);
    expect(res[0]!.item.id).toBe("fc2");
  });
});

const curtain = (over: Partial<CurtainCandidate> = {}): CurtainCandidate => ({
  id: "cu1",
  kind: "curtain",
  brand: "Test",
  model: "Curtain-15",
  name: "Завеса тест",
  source: "test",
  date: "2026-01-01",
  curtainType: "electric",
  mounting: "horizontal",
  maxDoorWidthM: 1.5,
  maxDoorHeightM: 2.5,
  airflowM3h: 2200,
  heatingKw: 4.5,
  fanPowerKw: 0.28,
  noiseDba: 52,
  ...over,
});

describe("подбор воздушно-тепловых завес", () => {
  it("проходит по геометрии проёма и типу", () => {
    const res = selectCurtains([curtain()], {
      doorWidthM: 1.2,
      doorHeightM: 2.1,
      curtainType: "electric",
      mounting: "horizontal",
    });
    expect(res[0]!.ok).toBe(true);
  });

  it("слишком широкий проём и другой тип — замечания", () => {
    const res = selectCurtains([curtain()], {
      doorWidthM: 2.0,
      doorHeightM: 2.4,
      curtainType: "water",
    });
    expect(res[0]!.ok).toBe(false);
    expect(res[0]!.issues.some((i) => i.includes("Тип завесы"))).toBe(true);
    expect(res[0]!.issues.some((i) => i.includes("ширина проёма"))).toBe(true);
  });
});
