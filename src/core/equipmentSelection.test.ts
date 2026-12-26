import { describe, it, expect } from "vitest";
import {
  evaluateAhu,
  evaluateFan,
  evaluateGrille,
  fanEfficiencyAt,
  fanPressureAt,
  findWorkingPoint,
  scaleFanCurve,
  selectFans,
  selectGrilles,
  type AhuCandidate,
  type FanCandidate,
  type FanCurvePoint,
  type GrilleCandidate,
} from "./equipmentSelection";

const fanCurve: FanCurvePoint[] = [
  { qM3h: 0, pPa: 500, efficiency: 0.1 },
  { qM3h: 1000, pPa: 400, efficiency: 0.7 },
  { qM3h: 2000, pPa: 200, efficiency: 0.6 },
  { qM3h: 3000, pPa: 0, efficiency: 0.2 },
];

const fan: FanCandidate = {
  id: "f1",
  brand: "Test",
  model: "T-1",
  name: "Вентилятор тестовый",
  fanType: "radial",
  execution: "normal",
  flowMinM3h: 300,
  flowMaxM3h: 3000,
  pressureMaxPa: 500,
  efficiencyPeak: 0.7,
  rpm: 1450,
  motorPowerKw: 0.25,
  noiseDba: 70,
  maxTempC: 80,
  curve: fanCurve,
  source: "test",
  date: "2026-01-01",
};

describe("кривая вентилятора и рабочая точка", () => {
  it("интерполяция давления по точкам каталога", () => {
    expect(fanPressureAt(fanCurve, 0)).toBeCloseTo(500, 6);
    expect(fanPressureAt(fanCurve, 500)).toBeCloseTo(450, 6);
    expect(fanPressureAt(fanCurve, 1500)).toBeCloseTo(300, 6);
    expect(fanPressureAt(fanCurve, 3000)).toBeCloseTo(0, 6);
    expect(fanPressureAt(fanCurve, 4000)).toBeNull();
  });

  it("КПД интерполируется по кривой, вне точек — паспортный", () => {
    expect(fanEfficiencyAt(fanCurve, 1000, 0.7)).toBeCloseTo(0.7, 6);
    expect(fanEfficiencyAt(fanCurve, 1500, 0.7)).toBeCloseTo(0.65, 6);
    expect(fanEfficiencyAt([{ qM3h: 0, pPa: 100 }, { qM3h: 1000, pPa: 0 }], 500, 0.55)).toBe(0.55);
  });

  it("рабочая точка — пересечение кривой вентилятора и характеристики сети", () => {
    const wp = findWorkingPoint(fanCurve, 1500, 250);
    expect(wp).not.toBeNull();
    // в точке пересечения напор вентилятора равен напору сети
    expect(wp!.qM3h).toBeGreaterThan(1500);
    expect(wp!.qM3h).toBeLessThan(1700);
    const fanP = fanPressureAt(fanCurve, wp!.qM3h)!;
    const sysP = 250 * Math.pow(wp!.qM3h / 1500, 2);
    expect(fanP).toBeCloseTo(sysP, 1);
  });

  it("если кривая не пересекает сеть — null", () => {
    expect(findWorkingPoint([{ qM3h: 0, pPa: 100 }, { qM3h: 1000, pPa: 100 }], 500, 0)).toBeNull();
  });

  it("закон подобия: Q ∝ n, p ∝ n²", () => {
    const scaled = scaleFanCurve(fanCurve, 0.8);
    expect(scaled[1]!.qM3h).toBeCloseTo(800, 6);
    expect(scaled[1]!.pPa).toBeCloseTo(400 * 0.64, 6);
  });
});

describe("подбор вентилятора", () => {
  const opts = {
    requiredFlowM3h: 1500,
    requiredPressurePa: 275,
    systemPressurePa: 250,
    motorReserve: 1.15,
  };

  it("подходящий вентилятор проходит проверки и получает рабочую точку", () => {
    const r = evaluateFan(fan, opts);
    expect(r.ok).toBe(true);
    expect(r.issues).toEqual([]);
    expect(r.workingQ_M3h).not.toBeNull();
    expect(r.workingQ_M3h!).toBeGreaterThan(1500);
    expect(r.workingEfficiency).toBeGreaterThan(0.6);
    expect(r.pressureMarginPercent).toBeCloseTo(((300 - 275) / 275) * 100, 1);
    expect(r.shaftPowerKw).not.toBeNull();
    expect(r.requiredMotorKw).not.toBeNull();
    expect(r.requiredMotorKw!).toBeLessThan(r.fan.motorPowerKw);
    expect(r.motorOk).toBe(true);
    expect(r.steps.length).toBeGreaterThanOrEqual(4);
  });

  it("недостаточный напор — ошибка", () => {
    const r = evaluateFan(fan, { ...opts, requiredPressurePa: 350, systemPressurePa: 310 });
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes("Недостаточный напор"))).toBe(true);
  });

  it("недостаточная мощность двигателя — ошибка", () => {
    const r = evaluateFan({ ...fan, motorPowerKw: 0.1 }, opts);
    expect(r.ok).toBe(false);
    expect(r.motorOk).toBe(false);
    expect(r.issues.some((i) => i.includes("мощность двигателя"))).toBe(true);
  });

  it("шум выше предела и недопустимое исполнение — ошибки", () => {
    const r = evaluateFan(fan, { ...opts, maxNoiseDba: 60, allowedExecutions: ["explosion"] });
    expect(r.ok).toBe(false);
    expect(r.noiseOk).toBe(false);
    expect(r.issues.some((i) => i.includes("шума"))).toBe(true);
    expect(r.issues.some((i) => i.includes("Исполнение"))).toBe(true);
  });

  it("расход вне диапазона кривой — ошибка", () => {
    const r = evaluateFan(fan, { ...opts, requiredFlowM3h: 4000 });
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes("вне диапазона"))).toBe(true);
  });

  it("снижение частоты вращения меняет рабочую точку", () => {
    const full = evaluateFan(fan, opts);
    const reduced = evaluateFan(fan, { ...opts, speedRatio: 0.85 });
    expect(full.workingQ_M3h).not.toBeNull();
    if (reduced.workingQ_M3h !== null) {
      expect(reduced.workingQ_M3h).toBeLessThan(full.workingQ_M3h!);
    }
  });

  it("selectFans фильтрует по типу и сортирует подходящие первыми", () => {
    const list: FanCandidate[] = [
      { ...fan, id: "small", model: "Small", motorPowerKw: 0.05 },
      { ...fan, id: "ok", model: "Ok" },
      { ...fan, id: "axial", model: "Axial", fanType: "axial" },
    ];
    const results = selectFans(list, { ...opts, fanType: "radial" });
    expect(results).toHaveLength(2);
    expect(results[0]!.ok).toBe(true);
    expect(results[0]!.fan.id).toBe("ok");
    expect(results[1]!.ok).toBe(false);
  });
});

describe("подбор центральной установки", () => {
  const ahu: AhuCandidate = {
    id: "a1",
    brand: "Test",
    model: "AHU-2500",
    name: "Установка тестовая",
    ratedFlowM3h: 2500,
    flowMinM3h: 1250,
    flowMaxM3h: 3125,
    maxPressurePa: 900,
    faceAreaM2: 0.347,
    maxSectionVelocityMs: 2.5,
    sections: [
      { kind: "valve", label: "Клапан", pressureAtRatedPa: 30 },
      { kind: "filter", label: "Фильтр", pressureAtRatedPa: 150 },
      { kind: "heater", label: "Калорифер", pressureAtRatedPa: 90 },
      { kind: "fan", label: "Вентилятор", pressureAtRatedPa: 350 },
      { kind: "silencer", label: "Шумоглушитель", pressureAtRatedPa: 50 },
    ],
    source: "test",
    date: "2026-01-01",
  };

  it("установка подходит по расходу, напору и скорости в сечении", () => {
    const r = evaluateAhu(ahu, { flowM3h: 2500, requiredPressurePa: 800, sectionKinds: ["filter", "heater"] });
    expect(r.ok).toBe(true);
    expect(r.sectionVelocityMs).not.toBeNull();
    expect(r.sectionVelocityMs!).toBeCloseTo(2500 / 3600 / 0.347, 2);
    expect(r.sectionVelocityMs!).toBeLessThanOrEqual(2.5);
    // клапан + вентилятор + фильтр + калорифер = 30 + 350 + 150 + 90 = 620 Па
    expect(r.estimatedPressurePa).not.toBeNull();
    expect(r.estimatedPressurePa!).toBeCloseTo(620, 3);
    expect(r.sections.map((s) => s.kind).sort()).toEqual(["fan", "filter", "heater", "valve"]);
    expect(r.pressureMarginPercent).toBeCloseTo(12.5, 1);
  });

  it("расход вне диапазона — ошибка", () => {
    const r = evaluateAhu(ahu, { flowM3h: 5000, requiredPressurePa: 800, sectionKinds: [] });
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes("вне рабочего диапазона"))).toBe(true);
  });

  it("недостаточный максимальный напор — ошибка", () => {
    const r = evaluateAhu(ahu, { flowM3h: 2000, requiredPressurePa: 1000, sectionKinds: [] });
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes("ниже требуемого"))).toBe(true);
  });

  it("отсутствующие характеристики помечаются «нет данных» и не выдумываются", () => {
    const incomplete: AhuCandidate = {
      id: "a2",
      brand: "Интех",
      model: "Тест 1000-2000",
      name: "Установка без опубликованного напора",
      flowMinM3h: 1000,
      flowMaxM3h: 2000,
      sections: [
        { kind: "valve", label: "Клапан" },
        { kind: "filter", label: "Фильтр", note: "нет данных о потерях" },
        { kind: "fan", label: "Вентилятор" },
      ],
      source: "test",
      date: "2026-01-01",
    };
    const r = evaluateAhu(incomplete, { flowM3h: 1500, requiredPressurePa: 600, sectionKinds: ["filter"] });
    expect(r.ok).toBe(true);
    expect(r.sectionVelocityMs).toBeNull();
    expect(r.estimatedPressurePa).toBeNull();
    expect(r.pressureMarginPercent).toBeNull();
    expect(r.warnings.join(" ")).toContain("Площадь сечения: нет данных");
    expect(r.warnings.join(" ")).toContain("Потери секций: нет данных");
    expect(r.warnings.join(" ")).toContain("Максимальный напор установки: нет данных");
    expect(r.sections.every((s) => s.pressurePa === null)).toBe(true);
  });
});

describe("подбор решёток и диффузоров", () => {
  const grille: GrilleCandidate = {
    id: "g1",
    brand: "Test",
    model: "G-1",
    name: "Решётка тестовая",
    grilleType: "supplyGrille",
    widthMm: 400,
    heightMm: 200,
    freeAreaM2: 0.02,
    ratedFlowM3h: 200,
    pressureDropPa: 20,
    maxVelocityMs: 3,
    noiseDba: 35,
    source: "test",
    date: "2026-01-01",
  };

  it("число решёток определяется по допустимой скорости", () => {
    const r = evaluateGrille(grille, { flowM3h: 500 });
    // ёмкость одной решётки 0,02·3·3600 = 216 м³/ч → 3 шт.
    expect(r.count).toBe(3);
    expect(r.flowPerGrilleM3h).toBeCloseTo(500 / 3, 4);
    expect(r.velocityMs).toBeCloseTo(500 / 3 / 3600 / 0.02, 4);
    expect(r.velocityMs).toBeLessThanOrEqual(3);
    expect(r.pressureDropPa).toBeCloseTo(20 * Math.pow(500 / 3 / 200, 2), 3);
    expect(r.noiseTotalDba).toBeCloseTo(35 + 10 * Math.log10(3), 3);
    expect(r.ok).toBe(true);
  });

  it("заданное ограничение скорости увеличивает число решёток", () => {
    const r = evaluateGrille(grille, { flowM3h: 500, maxVelocityMs: 2 });
    expect(r.count).toBe(4);
    expect(r.velocityMs).toBeLessThanOrEqual(2);
  });

  it("превышение шума — ошибка", () => {
    const r = evaluateGrille(grille, { flowM3h: 100, maxNoiseDba: 30 });
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.includes("шума"))).toBe(true);
  });

  it("selectGrilles фильтрует по типу", () => {
    const list: GrilleCandidate[] = [
      grille,
      { ...grille, id: "g2", grilleType: "ceilingDiffuser" },
    ];
    const r = selectGrilles(list, { flowM3h: 300, grilleType: "ceilingDiffuser" });
    expect(r).toHaveLength(1);
    expect(r[0]!.grille.id).toBe("g2");
  });
});
