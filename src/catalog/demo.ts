/**
 * Демонстрационный (справочный) каталог оборудования.
 * Характеристики синтетические: они нужны, чтобы приложение работало из коробки
 * и позволяли проверить подбор. Это НЕ каталог производителя — везде стоит пометка demo.
 */

import type {
  AhuItem,
  AhuSectionKind,
  AhuSectionSpec,
  CatalogRecord,
  ChillerItem,
  CoilItem,
  CurtainItem,
  FanCoilItem,
  FanCurvePoint,
  FanExecution,
  FanItem,
  FanType,
  FilterItem,
  GrilleItem,
  PumpItem,
  SilencerItem,
  SplitItem,
  ValveItem,
  VrfItem,
} from "./schema";
import {
  AHU_SECTION_LABELS,
  FAN_EXECUTION_LABELS,
  FAN_TYPE_LABELS,
  GRILLE_TYPE_LABELS,
  VALVE_TYPE_LABELS,
} from "./schema";
import { withCatalogChecksum } from "./checksum";

export const DEMO_SOURCE = "Демонстрационный каталог (синтетические справочные данные); не каталог производителя";
export const DEMO_DATE = "2026-12-26";
const BRAND = "ДЕМО";

function krub(v: number, digits = 0): number {
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}

// --- Вентиляторы ---------------------------------------------------------------

const MOTOR_SERIES_KW = [
  0.18, 0.25, 0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250,
];

function pickMotor(powerKw: number): number {
  for (const m of MOTOR_SERIES_KW) {
    if (m >= powerKw) return m;
  }
  return MOTOR_SERIES_KW[MOTOR_SERIES_KW.length - 1]!;
}

/** Семейство демонстрационных кривых Q–H и КПД. */
export function demoFanCurve(qMax: number, pMax: number, etaPeak: number): FanCurvePoint[] {
  const xs = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1];
  return xs.map((x) => {
    const q = Math.round(qMax * x);
    const p = Math.round(pMax * (1 - 0.92 * Math.pow(x, 1.9)));
    const etaFactor = Math.max(0.06, 1 - 1.15 * Math.pow((x - 0.62) / 0.62, 2));
    return { qM3h: q, pPa: p, efficiency: Math.round(etaPeak * etaFactor * 1000) / 1000 };
  });
}

interface FanSpec {
  id: string;
  model: string;
  fanType: FanType;
  execution: FanExecution;
  qMax: number;
  pMax: number;
  etaPeak: number;
  rpm: number;
  noiseDba: number;
  maxTempC: number;
  priceBase: number;
  voltageV?: number;
}

function buildFan(spec: FanSpec): FanItem {
  const curve = demoFanCurve(spec.qMax, spec.pMax, spec.etaPeak);
  const qDuty = spec.qMax * 0.62;
  const pDuty = spec.pMax * (1 - 0.92 * Math.pow(0.62, 1.9));
  const shaftKw = (qDuty * pDuty) / (3600 * spec.etaPeak * 1000);
  const motorPowerKw = pickMotor(shaftKw * 1.2);
  const voltageV = spec.voltageV ?? (motorPowerKw >= 1.5 ? 380 : 220);
  const currentA = voltageV === 380 ? krub(motorPowerKw * 2.1, 1) : krub(motorPowerKw * 5.2, 1);
  const sizeFactor = Math.cbrt(spec.qMax / 1000);
  const widthMm = Math.round(260 + sizeFactor * 90);
  const heightMm = Math.round(widthMm * 0.85);
  const depthMm = Math.round(widthMm * 0.9);
  const massKg = Math.round(18 + sizeFactor * 28 + motorPowerKw * 2.5);
  const priceRub = Math.round(spec.priceBase + motorPowerKw * 9000 + spec.qMax * 1.5);
  return {
    id: spec.id,
    kind: "fan",
    brand: BRAND,
    model: spec.model,
    name: `Вентилятор ${FAN_TYPE_LABELS[spec.fanType].toLowerCase()} ${spec.model} (${FAN_EXECUTION_LABELS[spec.execution].toLowerCase()})`,
    source: DEMO_SOURCE,
    date: DEMO_DATE,
    demo: true,
    priceRub,
    fanType: spec.fanType,
    execution: spec.execution,
    flowMinM3h: Math.round(spec.qMax * 0.1),
    flowMaxM3h: spec.qMax,
    pressureMaxPa: spec.pMax,
    efficiencyPeak: spec.etaPeak,
    rpm: spec.rpm,
    motorPowerKw,
    voltageV,
    currentA,
    noiseDba: spec.noiseDba,
    maxTempC: spec.maxTempC,
    curve,
    widthMm,
    heightMm,
    depthMm,
    massKg,
    notes: "Демонстрационная позиция: характеристики синтетические, не каталог производителя.",
  };
}

function buildFans(): FanItem[] {
  const items: FanItem[] = [];
  let n = 0;
  const add = (spec: Omit<FanSpec, "id" | "model"> & { model: string }) => {
    items.push(buildFan({ ...spec, id: `demo-fan-${++n}` }));
  };

  const radial: [number, number, number, number, number][] = [
    [1500, 1200, 0.68, 2900, 74],
    [2500, 1400, 0.72, 2900, 76],
    [4000, 1600, 0.75, 2900, 78],
    [6300, 1800, 0.78, 1450, 80],
    [10000, 2200, 0.8, 1450, 82],
    [16000, 2600, 0.82, 1450, 84],
  ];
  for (const [qMax, pMax, eta, rpm, noise] of radial) {
    add({ model: `ДЕМО-Р-${qMax}`, fanType: "radial", execution: "normal", qMax, pMax, etaPeak: eta, rpm, noiseDba: noise, maxTempC: 80, priceBase: 28000 });
  }
  for (const [qMax, pMax, eta, rpm, noise] of [
    [2500, 1400, 0.7, 2900, 78],
    [6300, 1800, 0.76, 1450, 82],
    [10000, 2200, 0.78, 1450, 84],
  ] as [number, number, number, number, number][]) {
    add({ model: `ДЕМО-РВ-${qMax}`, fanType: "radial", execution: "explosion", qMax, pMax, etaPeak: eta, rpm, noiseDba: noise, maxTempC: 80, priceBase: 52000 });
  }
  for (const [qMax, pMax, eta, rpm, noise] of [
    [800, 450, 0.56, 2850, 56],
    [1250, 480, 0.58, 2850, 58],
    [2000, 520, 0.6, 1450, 60],
    [3150, 560, 0.62, 1450, 63],
    [5000, 620, 0.64, 1450, 66],
    [8000, 680, 0.65, 1450, 69],
  ] as [number, number, number, number, number][]) {
    add({ model: `ДЕМО-К-${qMax}`, fanType: "duct", execution: "normal", qMax, pMax, etaPeak: eta, rpm, noiseDba: noise, maxTempC: 60, priceBase: 14000 });
  }
  for (const [qMax, pMax, eta, rpm, noise] of [
    [3000, 180, 0.5, 1450, 70],
    [6300, 200, 0.54, 1450, 72],
    [10000, 230, 0.57, 960, 74],
    [16000, 260, 0.6, 960, 78],
    [25000, 320, 0.62, 960, 82],
  ] as [number, number, number, number, number][]) {
    add({ model: `ДЕМО-О-${qMax}`, fanType: "axial", execution: "normal", qMax, pMax, etaPeak: eta, rpm, noiseDba: noise, maxTempC: 45, priceBase: 19000 });
  }
  for (const [qMax, pMax, eta, rpm, noise] of [
    [6300, 200, 0.54, 1450, 74],
    [10000, 230, 0.57, 960, 76],
  ] as [number, number, number, number, number][]) {
    add({ model: `ДЕМО-ОВ-${qMax}`, fanType: "axial", execution: "explosion", qMax, pMax, etaPeak: eta, rpm, noiseDba: noise, maxTempC: 45, priceBase: 42000 });
  }
  for (const [qMax, pMax, eta, rpm, noise] of [
    [2500, 300, 0.54, 1450, 64],
    [5000, 320, 0.56, 960, 66],
    [8000, 360, 0.58, 960, 69],
  ] as [number, number, number, number, number][]) {
    add({ model: `ДЕМО-КР-${qMax}`, fanType: "roof", execution: "normal", qMax, pMax, etaPeak: eta, rpm, noiseDba: noise, maxTempC: 60, priceBase: 32000 });
  }
  for (const [qMax, pMax, eta, rpm, noise, temp] of [
    [5000, 600, 0.64, 1450, 80, 400],
    [10000, 700, 0.66, 1450, 82, 400],
    [16000, 800, 0.68, 1450, 84, 400],
  ] as [number, number, number, number, number, number][]) {
    add({ model: `ДЕМО-ДУ-${qMax}-400`, fanType: "smoke", execution: "smokeF400", qMax, pMax, etaPeak: eta, rpm, noiseDba: noise, maxTempC: temp, priceBase: 58000 });
  }
  for (const [qMax, pMax, eta, rpm, noise, temp] of [
    [6300, 700, 0.65, 1450, 81, 600],
    [12500, 850, 0.67, 1450, 84, 600],
  ] as [number, number, number, number, number, number][]) {
    add({ model: `ДЕМО-ДУ-${qMax}-600`, fanType: "smoke", execution: "smokeF600", qMax, pMax, etaPeak: eta, rpm, noiseDba: noise, maxTempC: temp, priceBase: 74000 });
  }
  return items;
}

// --- Центральные установки ----------------------------------------------------

const AHU_FLOWS = [1000, 1600, 2500, 4000, 6300, 8000, 10000, 12500, 16000, 20000, 25000, 32000];

function buildAhus(): AhuItem[] {
  return AHU_FLOWS.map((q, i) => {
    const faceAreaM2 = krub(q / 3600 / 2.0, 3);
    const maxPressurePa = 700 + i * 70;
    const maxSectionVelocityMs = 2.5;
    const sections: AhuSectionSpec[] = [
      { kind: "valve", label: `${AHU_SECTION_LABELS.valve} с электроприводом`, pressureAtRatedPa: 30 },
      { kind: "filter", label: `${AHU_SECTION_LABELS.filter} карманный F5`, pressureAtRatedPa: 150 },
      { kind: "heater", label: `${AHU_SECTION_LABELS.heater} водяной`, pressureAtRatedPa: 90 },
      { kind: "cooler", label: `${AHU_SECTION_LABELS.cooler} водяной`, pressureAtRatedPa: 130 },
      { kind: "humidifier", label: `${AHU_SECTION_LABELS.humidifier} паровой`, pressureAtRatedPa: 60 },
      { kind: "recovery", label: `${AHU_SECTION_LABELS.recovery} пластинчатый`, pressureAtRatedPa: 180 },
      { kind: "fan", label: `${AHU_SECTION_LABELS.fan} (свободно стоящий)`, pressureAtRatedPa: 350 },
      { kind: "silencer", label: AHU_SECTION_LABELS.silencer, pressureAtRatedPa: 50 },
    ];
    const fanPowerKw = krub((q / 3600) * (maxPressurePa * 0.55) / (1000 * 0.62), 1);
    const heatingPowerKw = krub(q * 0.012, 1);
    const coolingPowerKw = krub(q * 0.008, 1);
    const widthMm = Math.round(Math.sqrt(faceAreaM2 * 1.5) * 1000);
    const heightMm = Math.round(Math.sqrt(faceAreaM2 / 1.5) * 1000);
    const lengthMm = Math.round(1200 + i * 180);
    const massKg = Math.round(140 + q * 0.045);
    return {
      id: `demo-ahu-${i + 1}`,
      kind: "ahu",
      brand: BRAND,
      model: `ДЕМО-ПВУ-${q}`,
      name: `Установка приточная секционная ДЕМО-ПВУ-${q}`,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      priceRub: Math.round(180000 + q * 35 + i * 20000),
      ratedFlowM3h: q,
      flowMinM3h: Math.round(q * 0.5),
      flowMaxM3h: Math.round(q * 1.25),
      maxPressurePa,
      faceAreaM2,
      maxSectionVelocityMs,
      sections,
      widthMm,
      heightMm,
      lengthMm,
      massKg,
      fanPowerKw,
      heatingPowerKw,
      coolingPowerKw,
      recoveryEfficiency: 0.55,
      notes: "Демонстрационная позиция: состав секций и потери синтетические, не каталог производителя.",
    };
  });
}

// --- Решётки и диффузоры -------------------------------------------------------

function buildGrilles(): GrilleItem[] {
  const items: GrilleItem[] = [];
  let n = 0;
  const nextId = () => `demo-grille-${++n}`;

  const grilleSizes: [number, number][] = [
    [200, 100],
    [300, 150],
    [400, 200],
    [500, 250],
    [600, 300],
    [800, 400],
    [1000, 500],
  ];
  for (const [w, h] of grilleSizes) {
    const face = (w / 1000) * (h / 1000);
    const freeAreaM2 = krub(face * 0.55, 4);
    items.push({
      id: nextId(),
      kind: "grille",
      brand: BRAND,
      model: `ДЕМО-РП-${w}×${h}`,
      name: `${GRILLE_TYPE_LABELS.supplyGrille} ДЕМО-РП-${w}×${h}`,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      grilleType: "supplyGrille",
      widthMm: w,
      heightMm: h,
      freeAreaM2,
      ratedFlowM3h: Math.round(freeAreaM2 * 2.0 * 3600),
      pressureDropPa: 20,
      maxVelocityMs: 3.0,
      noiseDba: Math.round(30 + (w / 1000) * 10),
      throwM: krub(2 + w / 160, 1),
      material: "Алюминий, окраска",
      priceRub: Math.round(2400 + w * 5 + h * 4),
      notes: "Демонстрационная позиция (расчётные данные).",
    });
  }
  for (const [w, h] of grilleSizes) {
    const face = (w / 1000) * (h / 1000);
    const freeAreaM2 = krub(face * 0.62, 4);
    items.push({
      id: nextId(),
      kind: "grille",
      brand: BRAND,
      model: `ДЕМО-РВ-${w}×${h}`,
      name: `${GRILLE_TYPE_LABELS.exhaustGrille} ДЕМО-РВ-${w}×${h}`,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      grilleType: "exhaustGrille",
      widthMm: w,
      heightMm: h,
      freeAreaM2,
      ratedFlowM3h: Math.round(freeAreaM2 * 2.5 * 3600),
      pressureDropPa: 15,
      maxVelocityMs: 3.5,
      noiseDba: Math.round(28 + (w / 1000) * 8),
      material: "Алюминий, окраска",
      priceRub: Math.round(2200 + w * 4 + h * 3),
      notes: "Демонстрационная позиция (расчётные данные).",
    });
  }
  const diffuserSizes = [200, 300, 400, 500, 600, 700];
  for (const s of diffuserSizes) {
    const face = (s / 1000) * (s / 1000);
    const freeAreaM2 = krub(face * 0.45, 4);
    items.push({
      id: nextId(),
      kind: "grille",
      brand: BRAND,
      model: `ДЕМО-ДП-${s}×${s}`,
      name: `${GRILLE_TYPE_LABELS.ceilingDiffuser} 4-сторонний ДЕМО-ДП-${s}×${s}`,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      grilleType: "ceilingDiffuser",
      widthMm: s,
      heightMm: s,
      freeAreaM2,
      ratedFlowM3h: Math.round(freeAreaM2 * 1.5 * 3600),
      pressureDropPa: 25,
      maxVelocityMs: 2.5,
      noiseDba: Math.round(28 + (s / 100) * 1.9),
      throwM: krub(2 + s / 120, 1),
      material: "Сталь, порошковая окраска",
      priceRub: Math.round(3200 + s * 9),
      notes: "Демонстрационная позиция (расчётные данные).",
    });
  }
  for (const len of [1000, 1500, 2000]) {
    const freeAreaM2 = krub((len / 1000) * 0.03, 4);
    items.push({
      id: nextId(),
      kind: "grille",
      brand: BRAND,
      model: `ДЕМО-ДЩ-${len}`,
      name: `${GRILLE_TYPE_LABELS.slotDiffuser} ДЕМО-ДЩ-${len}`,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      grilleType: "slotDiffuser",
      widthMm: len,
      heightMm: 120,
      freeAreaM2,
      ratedFlowM3h: Math.round(freeAreaM2 * 1.5 * 3600),
      pressureDropPa: 30,
      maxVelocityMs: 2.2,
      noiseDba: 30 + Math.round((len - 1000) / 500) * 2,
      throwM: 4.5 + (len - 1000) / 1000,
      material: "Алюминий",
      priceRub: Math.round(6500 + len * 2),
      notes: "Демонстрационная позиция (расчётные данные).",
    });
  }
  return items;
}

// --- Клапаны и арматура --------------------------------------------------------

function buildValves(): ValveItem[] {
  const items: ValveItem[] = [];
  let n = 0;
  const add = (v: Omit<ValveItem, "id" | "kind" | "brand" | "source" | "date" | "demo">) => {
    items.push({
      id: `demo-valve-${++n}`,
      kind: "valve",
      brand: BRAND,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      notes: v.notes ?? "Демонстрационная позиция (расчётные данные).",
      ...v,
    });
  };

  for (const d of [125, 160, 200, 250, 315, 400, 500]) {
    add({
      model: `ДЕМО-КВ-${d}`,
      name: `${VALVE_TYPE_LABELS.airDamper} круглый ДЕМО-КВ-${d}`,
      valveType: "airDamper",
      diameterMm: d,
      pressureDropPa: 5,
      maxVelocityMs: 12,
      actuator: "Электропривод 24 В",
      voltageV: 24,
      priceRub: Math.round(3800 + d * 22),
    });
  }
  for (const [w, h] of [
    [400, 200],
    [600, 300],
    [800, 500],
    [1000, 600],
  ] as [number, number][]) {
    add({
      model: `ДЕМО-КВ-${w}×${h}`,
      name: `${VALVE_TYPE_LABELS.airDamper} прямоугольный ДЕМО-КВ-${w}×${h}`,
      valveType: "airDamper",
      widthMm: w,
      heightMm: h,
      pressureDropPa: 5,
      maxVelocityMs: 12,
      actuator: "Электропривод 24 В",
      voltageV: 24,
      priceRub: Math.round(5200 + (w * h) / 50),
    });
  }
  for (const d of [160, 250, 315, 400]) {
    add({
      model: `ДЕМО-КО-${d}`,
      name: `${VALVE_TYPE_LABELS.checkValve} ДЕМО-КО-${d}`,
      valveType: "checkValve",
      diameterMm: d,
      pressureDropPa: 15,
      maxVelocityMs: 12,
      priceRub: Math.round(2600 + d * 14),
    });
  }
  for (const d of [160, 200, 250, 315]) {
    add({
      model: `ДЕМО-КП-${d}-EI60`,
      name: `${VALVE_TYPE_LABELS.fireDamper} EI60 ДЕМО-КП-${d}`,
      valveType: "fireDamper",
      diameterMm: d,
      fireResistanceClass: "EI60",
      pressureDropPa: 12,
      maxVelocityMs: 10,
      actuator: "Термозамыкатель + электропривод 24 В",
      voltageV: 24,
      priceRub: Math.round(7500 + d * 25),
    });
  }
  for (const [w, h] of [
    [400, 200],
    [600, 300],
  ] as [number, number][]) {
    add({
      model: `ДЕМО-КП-${w}×${h}-EI60`,
      name: `${VALVE_TYPE_LABELS.fireDamper} EI60 ДЕМО-КП-${w}×${h}`,
      valveType: "fireDamper",
      widthMm: w,
      heightMm: h,
      fireResistanceClass: "EI60",
      pressureDropPa: 12,
      maxVelocityMs: 10,
      actuator: "Термозамыкатель + электропривод 24 В",
      voltageV: 24,
      priceRub: Math.round(9800 + (w * h) / 45),
    });
  }
  for (const d of [250, 315]) {
    add({
      model: `ДЕМО-КД-${d}-F400`,
      name: `${VALVE_TYPE_LABELS.smokeDamper} F400 ДЕМО-КД-${d}`,
      valveType: "smokeDamper",
      diameterMm: d,
      fireResistanceClass: "F400",
      pressureDropPa: 15,
      maxVelocityMs: 15,
      actuator: "Электропривод 24 В, возвратная пружина",
      voltageV: 24,
      priceRub: Math.round(11500 + d * 28),
    });
  }
  for (const [w, h] of [
    [500, 300],
    [800, 500],
  ] as [number, number][]) {
    add({
      model: `ДЕМО-КД-${w}×${h}-F400`,
      name: `${VALVE_TYPE_LABELS.smokeDamper} F400 ДЕМО-КД-${w}×${h}`,
      valveType: "smokeDamper",
      widthMm: w,
      heightMm: h,
      fireResistanceClass: "F400",
      pressureDropPa: 15,
      maxVelocityMs: 15,
      actuator: "Электропривод 24 В, возвратная пружина",
      voltageV: 24,
      priceRub: Math.round(16500 + (w * h) / 40),
    });
  }
  for (const d of [160, 200, 250, 315]) {
    add({
      model: `ДЕМО-КБ-${d}`,
      name: `${VALVE_TYPE_LABELS.balancingValve} ДЕМО-КБ-${d}`,
      valveType: "balancingValve",
      diameterMm: d,
      pressureDropPa: 25,
      maxVelocityMs: 8,
      priceRub: Math.round(4200 + d * 18),
      notes: "Демонстрационная позиция; ручная настройка.",
    });
  }
  const waterKvs: [number, number, number][] = [
    [15, 2.5, 4],
    [20, 4, 6.3],
    [25, 6.5, 10],
    [32, 10, 16],
    [40, 16, 25],
    [50, 25, 40],
    [65, 40, 63],
    [80, 63, 100],
  ];
  for (const [d, balKvs, ctrlKvs] of waterKvs) {
    add({
      model: `ДЕМО-КБ-Ду${d}`,
      name: `${VALVE_TYPE_LABELS.balancingValve} ДЕМО-КБ-Ду${d}`,
      valveType: "balancingValve",
      diameterMm: d,
      kvM3h: balKvs,
      settingUnit: "оборот",
      settingCurve: [0, 0.12, 0.3, 0.55, 1].map((k, i) => ({ setting: i, kvM3h: krub(balKvs * k, 2) })),
      pressureDropPa: 20,
      maxVelocityMs: 3,
      priceRub: Math.round(3200 + d * 45),
      notes: "Демонстрационная позиция (синтетическая характеристика Kv по настройке).",
    });
    add({
      model: `ДЕМО-КР-Ду${d}`,
      name: `${VALVE_TYPE_LABELS.controlValve} ДЕМО-КР-Ду${d}`,
      valveType: "controlValve",
      diameterMm: d,
      kvM3h: ctrlKvs,
      pressureDropPa: 30,
      maxVelocityMs: 3,
      actuator: "Электропривод 24 В, аналоговый сигнал",
      voltageV: 24,
      priceRub: Math.round(8500 + d * 70),
      notes: "Демонстрационная позиция (синтетическая Kvs).",
    });
  }
  return items;
}

// --- Фильтры -------------------------------------------------------------------

function buildFilters(): FilterItem[] {
  const items: FilterItem[] = [];
  let n = 0;
  const classes: { cls: string; initial: number; final: number; capG: number; depth: number; price: number; maxV: number }[] = [
    { cls: "G4", initial: 50, final: 150, capG: 350, depth: 50, price: 700, maxV: 3.0 },
    { cls: "F5", initial: 90, final: 250, capG: 400, depth: 100, price: 1200, maxV: 3.0 },
    { cls: "F7", initial: 120, final: 350, capG: 350, depth: 100, price: 1700, maxV: 3.0 },
    { cls: "F9", initial: 160, final: 450, capG: 300, depth: 150, price: 2400, maxV: 3.0 },
    { cls: "H11", initial: 220, final: 600, capG: 250, depth: 300, price: 4200, maxV: 2.5 },
  ];
  const sizes: [number, number][] = [
    [500, 500],
    [600, 600],
    [600, 300],
  ];
  for (const c of classes) {
    for (const [w, h] of sizes) {
      const faceAreaM2 = krub((w / 1000) * (h / 1000), 4);
      items.push({
        id: `demo-filter-${++n}`,
        kind: "filter",
        brand: BRAND,
        model: `ДЕМО-Ф-${c.cls}-${w}×${h}`,
        name: `Фильтр класса ${c.cls} ДЕМО-Ф-${w}×${h}`,
        source: DEMO_SOURCE,
        date: DEMO_DATE,
        demo: true,
        filterClass: c.cls,
        widthMm: w,
        heightMm: h,
        depthMm: c.depth,
        faceAreaM2,
        ratedFlowM3h: Math.round(faceAreaM2 * 2.5 * 3600),
        initialPressurePa: c.initial,
        finalPressurePa: c.final,
        dustCapacityG: Math.round(c.capG * (faceAreaM2 / 0.25)),
        maxVelocityMs: c.maxV,
        priceRub: Math.round(c.price * (0.6 + faceAreaM2 / 0.36)),
        notes: "Демонстрационная позиция (расчётные данные).",
      });
    }
  }
  return items;
}

// --- Шумоглушители -------------------------------------------------------------

function buildSilencers(): SilencerItem[] {
  const items: SilencerItem[] = [];
  let n = 0;
  const nextId = () => `demo-silencer-${++n}`;

  for (const d of [200, 250, 315, 400, 500, 630]) {
    const area = Math.PI * Math.pow(d / 1000, 2) / 4;
    items.push({
      id: nextId(),
      kind: "silencer",
      brand: BRAND,
      model: `ДЕМО-ШГ-К-${d}`,
      name: `Шумоглушитель круглый ДЕМО-ШГ-К-${d}`,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      shape: "round",
      diameterMm: d,
      lengthMm: 900,
      ratedFlowM3h: Math.round(area * 4 * 3600),
      pressureDropPa: Math.round(20 + d / 40),
      noiseReductionDba: Math.min(24, Math.round(14 + d / 90)),
      maxVelocityMs: 8,
      priceRub: Math.round(4800 + d * 22),
      notes: "Демонстрационная позиция (расчётные данные).",
    });
  }
  for (const [w, h] of [
    [400, 200],
    [600, 300],
    [800, 500],
  ] as [number, number][]) {
    const area = (w / 1000) * (h / 1000);
    items.push({
      id: nextId(),
      kind: "silencer",
      brand: BRAND,
      model: `ДЕМО-ШГ-П-${w}×${h}`,
      name: `Шумоглушитель прямоугольный ДЕМО-ШГ-П-${w}×${h}`,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      shape: "rect",
      widthMm: w,
      heightMm: h,
      lengthMm: 900,
      ratedFlowM3h: Math.round(area * 4 * 3600),
      pressureDropPa: 30,
      noiseReductionDba: 20,
      maxVelocityMs: 8,
      priceRub: Math.round(6200 + (w + h) * 9),
      notes: "Демонстрационная позиция (расчётные данные).",
    });
  }
  return items;
}

// --- Кондиционирование и холодоснабжение --------------------------------------

function buildSplits(): SplitItem[] {
  const items: SplitItem[] = [];
  let n = 0;
  const add = (v: Omit<SplitItem, "id" | "kind" | "brand" | "source" | "date" | "demo">) => {
    items.push({
      id: `demo-split-${++n}`,
      kind: "split",
      brand: BRAND,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      notes: v.notes ?? "Демонстрационная позиция: характеристики синтетические, не каталог производителя.",
      ...v,
    });
  };

  for (const q of [2.0, 2.5, 3.5, 5.0, 7.0]) {
    const idx = [2.0, 2.5, 3.5, 5.0, 7.0].indexOf(q);
    const heatingKw = krub(q * 1.15, 1);
    const powerCoolingKw = krub(q / 3.4, 2);
    const powerHeatingKw = krub(heatingKw / 3.6, 2);
    add({
      model: `ДЕМО-СН-${Math.round(q * 10)}`,
      name: `Сплит-система настенная ДЕМО-СН-${Math.round(q * 10)}`,
      indoorUnitType: "wall",
      multiSplit: false,
      maxIndoorUnits: 1,
      coolingKw: q,
      heatingKw,
      powerCoolingKw,
      powerHeatingKw,
      eer: krub(q / powerCoolingKw, 2),
      cop: krub(heatingKw / powerHeatingKw, 2),
      airflowM3h: Math.round(q * 170),
      noiseIndoorDba: 32 + idx * 2,
      noiseOutdoorDba: 48 + idx * 2,
      voltageV: 220,
      refrigerant: "R32",
      maxPipeLengthM: 15 + idx * 2,
      maxHeightDiffM: 8 + idx,
      outdoorTempMinCoolingC: -10,
      outdoorTempMaxCoolingC: 46,
      outdoorTempMinHeatingC: idx >= 3 ? -25 : -15,
      maxRoomAreaM2: Math.round(q * 10),
      widthMm: 800 + idx * 40,
      heightMm: 290,
      depthMm: 220,
      massKg: 9 + idx * 2,
      priceRub: Math.round(42000 + q * 9000),
    });
  }
  for (const q of [3.5, 5.0, 7.0, 10.0]) {
    const idx = [3.5, 5.0, 7.0, 10.0].indexOf(q);
    const heatingKw = krub(q * 1.15, 1);
    const powerCoolingKw = krub(q / 3.1, 2);
    add({
      model: `ДЕМО-СК-${Math.round(q * 10)}`,
      name: `Сплит-система канальная ДЕМО-СК-${Math.round(q * 10)}`,
      indoorUnitType: "duct",
      multiSplit: false,
      maxIndoorUnits: 1,
      coolingKw: q,
      heatingKw,
      powerCoolingKw,
      powerHeatingKw: krub(heatingKw / 3.3, 2),
      eer: krub(q / powerCoolingKw, 2),
      cop: krub(heatingKw / (heatingKw / 3.3), 2),
      airflowM3h: Math.round(q * 200),
      noiseIndoorDba: 38 + idx * 2,
      noiseOutdoorDba: 50 + idx * 2,
      voltageV: 380,
      refrigerant: "R410A",
      maxPipeLengthM: 30,
      maxHeightDiffM: 10,
      outdoorTempMinCoolingC: -15,
      outdoorTempMaxCoolingC: 48,
      outdoorTempMinHeatingC: -20,
      widthMm: 900 + idx * 80,
      heightMm: 300,
      depthMm: 700,
      massKg: 25 + idx * 6,
      priceRub: Math.round(68000 + q * 12000),
    });
  }
  for (const q of [3.5, 5.0, 7.0, 10.0]) {
    const idx = [3.5, 5.0, 7.0, 10.0].indexOf(q);
    const heatingKw = krub(q * 1.15, 1);
    const powerCoolingKw = krub(q / 3.2, 2);
    add({
      model: `ДЕМО-СС-${Math.round(q * 10)}`,
      name: `Сплит-система кассетная ДЕМО-СС-${Math.round(q * 10)}`,
      indoorUnitType: "cassette",
      multiSplit: false,
      maxIndoorUnits: 1,
      coolingKw: q,
      heatingKw,
      powerCoolingKw,
      powerHeatingKw: krub(heatingKw / 3.4, 2),
      eer: krub(q / powerCoolingKw, 2),
      cop: krub(heatingKw / (heatingKw / 3.4), 2),
      airflowM3h: Math.round(q * 180),
      noiseIndoorDba: 36 + idx * 2,
      noiseOutdoorDba: 50 + idx * 2,
      voltageV: 380,
      refrigerant: "R410A",
      maxPipeLengthM: 25,
      maxHeightDiffM: 10,
      outdoorTempMinCoolingC: -10,
      outdoorTempMaxCoolingC: 46,
      outdoorTempMinHeatingC: -15,
      widthMm: 840,
      heightMm: 260,
      depthMm: 840,
      massKg: 22 + idx * 4,
      priceRub: Math.round(64000 + q * 11000),
    });
  }
  for (const q of [5.0, 7.0]) {
    const heatingKw = krub(q * 1.15, 1);
    const powerCoolingKw = krub(q / 3.0, 2);
    add({
      model: `ДЕМО-СП-${Math.round(q * 10)}`,
      name: `Сплит-система напольно-потолочная ДЕМО-СП-${Math.round(q * 10)}`,
      indoorUnitType: "floorCeiling",
      multiSplit: false,
      maxIndoorUnits: 1,
      coolingKw: q,
      heatingKw,
      powerCoolingKw,
      powerHeatingKw: krub(heatingKw / 3.2, 2),
      eer: krub(q / powerCoolingKw, 2),
      cop: krub(heatingKw / (heatingKw / 3.2), 2),
      airflowM3h: Math.round(q * 190),
      noiseIndoorDba: q >= 7 ? 42 : 40,
      noiseOutdoorDba: 52,
      voltageV: 380,
      refrigerant: "R410A",
      maxPipeLengthM: 25,
      maxHeightDiffM: 10,
      outdoorTempMinCoolingC: -10,
      outdoorTempMaxCoolingC: 46,
      outdoorTempMinHeatingC: -15,
      priceRub: Math.round(60000 + q * 10000),
    });
  }
  for (const q of [5.0, 7.0, 10.0, 15.0, 20.0]) {
    const powerCoolingKw = krub(q / 3.0, 2);
    add({
      model: `ДЕМО-ПР-${Math.round(q * 10)}`,
      name: `Кондиционер прецизионный ДЕМО-ПР-${Math.round(q * 10)}`,
      indoorUnitType: "precision",
      multiSplit: false,
      maxIndoorUnits: 1,
      coolingKw: q,
      heatingKw: 0,
      powerCoolingKw,
      eer: krub(q / powerCoolingKw, 2),
      airflowM3h: Math.round(q * 250),
      noiseIndoorDba: Math.round(46 + q * 0.4),
      voltageV: 380,
      refrigerant: "R410A",
      maxPipeLengthM: 30,
      maxHeightDiffM: 15,
      outdoorTempMinCoolingC: -40,
      outdoorTempMaxCoolingC: 50,
      widthMm: 900,
      heightMm: 1900,
      depthMm: 700,
      massKg: 120 + q * 5,
      priceRub: Math.round(180000 + q * 24000),
    });
  }
  for (const [q, units] of [
    [5.0, 2],
    [7.0, 3],
    [10.0, 4],
    [12.0, 5],
  ] as [number, number][]) {
    const heatingKw = krub(q * 1.1, 1);
    const powerCoolingKw = krub(q / 3.2, 2);
    add({
      model: `ДЕМО-МС-${Math.round(q * 10)}`,
      name: `Мультисплит-система ДЕМО-МС-${Math.round(q * 10)} (до ${units} внутренних блоков)`,
      indoorUnitType: "wall",
      multiSplit: true,
      maxIndoorUnits: units,
      coolingKw: q,
      heatingKw,
      powerCoolingKw,
      powerHeatingKw: krub(heatingKw / 3.4, 2),
      eer: krub(q / powerCoolingKw, 2),
      cop: krub(heatingKw / (heatingKw / 3.4), 2),
      airflowM3h: Math.round(q * 110),
      noiseIndoorDba: 36,
      noiseOutdoorDba: 52,
      voltageV: 380,
      refrigerant: "R32",
      maxPipeLengthM: 30,
      maxHeightDiffM: 12,
      outdoorTempMinCoolingC: -15,
      outdoorTempMaxCoolingC: 46,
      outdoorTempMinHeatingC: -20,
      priceRub: Math.round(90000 + q * 14000),
      notes: "Демонстрационная позиция: наружный блок мультисплита; внутренние блоки подбираются по помещениям.",
    });
  }
  return items;
}

function buildVrf(): VrfItem[] {
  const items: VrfItem[] = [];
  let n = 0;
  const add = (v: Omit<VrfItem, "id" | "kind" | "brand" | "source" | "date" | "demo">) => {
    items.push({
      id: `demo-vrf-${++n}`,
      kind: "vrf",
      brand: BRAND,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      notes: v.notes ?? "Демонстрационная позиция: характеристики синтетические, не каталог производителя.",
      ...v,
    });
  };

  const indoorTypes: { type: "wall" | "duct" | "cassette" | "floorCeiling"; values: [number, number][] }[] = [
    { type: "wall", values: [[2.2, 400], [2.8, 480], [3.6, 560], [4.5, 680], [5.6, 800]] },
    { type: "cassette", values: [[2.8, 520], [3.6, 620], [5.6, 900], [7.1, 1050]] },
    { type: "duct", values: [[3.6, 700], [5.6, 950], [9.0, 1500], [11.2, 1800]] },
    { type: "floorCeiling", values: [[5.6, 850], [7.1, 980], [9.0, 1200]] },
  ];
  for (const t of indoorTypes) {
    for (const [q, airflow] of t.values) {
      add({
        component: "indoor",
        indoorUnitType: t.type,
        model: `ДЕМО-VRF-В-${t.type === "wall" ? "Н" : t.type === "duct" ? "К" : t.type === "cassette" ? "С" : "П"}-${Math.round(q * 10)}`,
        name: `Внутренний блок VRF ${t.type} ДЕМО-VRF-В-${Math.round(q * 10)}`,
        coolingKw: q,
        heatingKw: krub(q * 1.12, 1),
        powerCoolingKw: krub(q / 3.6, 2),
        airflowM3h: airflow,
        noiseDba: t.type === "duct" ? 38 : 30 + Math.round(q),
        voltageV: 220,
      });
    }
  }
  const outdoorFlows: [number, number, number][] = [
    [8, 8, 150],
    [10, 10, 160],
    [12.5, 12, 170],
    [14, 14, 180],
    [16, 16, 180],
    [20, 20, 190],
    [25, 24, 200],
    [30, 28, 200],
  ];
  for (const [q, maxUnits, pipe] of outdoorFlows) {
    add({
      component: "outdoor",
      model: `ДЕМО-VRF-Н-${Math.round(q * 10)}`,
      name: `Наружный блок VRF ДЕМО-VRF-Н-${Math.round(q * 10)}`,
      coolingKw: q,
      heatingKw: krub(q * 1.15, 1),
      powerCoolingKw: krub(q / 3.4, 2),
      powerHeatingKw: krub(q / 3.2, 2),
      eer: krub(q / (q / 3.4), 2),
      cop: 3.2,
      noiseDba: 55 + Math.round(q / 5),
      voltageV: 380,
      refrigerant: "R410A",
      maxIndoorUnits: maxUnits,
      maxPipeLengthM: pipe,
      maxHeightDiffM: 50,
      outdoorTempMinCoolingC: -15,
      outdoorTempMaxCoolingC: 46,
      outdoorTempMinHeatingC: -20,
      maxConnectionRatio: 1.3,
      widthMm: 1100,
      heightMm: 1600,
      depthMm: 750,
      massKg: 180 + q * 6,
      priceRub: Math.round(240000 + q * 20000),
    });
  }
  return items;
}

function buildChillers(): ChillerItem[] {
  const flows: [number, string, number, boolean][] = [
    [60, "спиральный", 55, false],
    [100, "спиральный", 85, false],
    [150, "винтовой", 120, false],
    [220, "винтовой", 175, true],
    [300, "винтовой", 240, true],
    [400, "винтовой", 330, false],
  ];
  return flows.map(([q, compressor, mass, heatPump], i) => {
    const power = krub(q / 2.9, 1);
    return {
      id: `demo-chiller-${i + 1}`,
      kind: "chiller",
      brand: BRAND,
      model: `ДЕМО-Ч-${q}`,
      name: `Чиллер воздушный ДЕМО-Ч-${q} (${compressor})`,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      priceRub: Math.round(850000 + q * 8500),
      compressorType: compressor,
      refrigerant: "R410A",
      coolingKw: q,
      heatingKw: heatPump ? krub(q * 0.9, 1) : undefined,
      powerCoolingKw: power,
      powerHeatingKw: heatPump ? krub((q * 0.9) / 3.0, 1) : undefined,
      eer: 2.9,
      cop: heatPump ? 3.0 : undefined,
      waterFlowM3h: krub((q / (4.186 * 5)) * 3.6, 2),
      minOutdoorTempC: -20,
      maxOutdoorTempC: 45,
      voltageV: 380,
      widthMm: 1200 + i * 200,
      heightMm: 1600 + i * 150,
      depthMm: 900,
      massKg: mass,
      notes: "Демонстрационная позиция: характеристики синтетические, не каталог производителя.",
    };
  });
}

function buildFanCoils(): FanCoilItem[] {
  const items: FanCoilItem[] = [];
  let n = 0;
  const groups: { type: "wall" | "duct" | "cassette"; values: number[] }[] = [
    { type: "wall", values: [2.0, 2.5, 3.5] },
    { type: "duct", values: [3.5, 5.0, 7.0, 10.0] },
    { type: "cassette", values: [2.5, 3.5, 5.0, 7.0] },
  ];
  for (const g of groups) {
    for (const q of g.values) {
      const waterFlow = krub((q / (4.186 * 5)) * 3.6, 2);
      items.push({
        id: `demo-fancoil-${++n}`,
        kind: "fanCoil",
        brand: BRAND,
        model: `ДЕМО-ФК-${g.type === "wall" ? "Н" : g.type === "duct" ? "К" : "С"}-${Math.round(q * 10)}`,
        name: `Фанкойл ${g.type === "wall" ? "настенный" : g.type === "duct" ? "канальный" : "кассетный"} ДЕМО-ФК-${Math.round(q * 10)}`,
        source: DEMO_SOURCE,
        date: DEMO_DATE,
        demo: true,
        fcType: g.type,
        coolingKw: q,
        heatingKw: krub(q * 1.25, 1),
        airflowM3h: Math.round(q * 150),
        waterFlowM3h: waterFlow,
        waterPressureDropKPa: 18 + n,
        noiseDba: g.type === "duct" ? 40 : 32 + Math.round(q),
        powerKw: krub(q * 0.035, 2),
        voltageV: 220,
        priceRub: Math.round(22000 + q * 6500),
        notes: "Демонстрационная позиция: характеристики синтетические, не каталог производителя.",
      });
    }
  }
  return items;
}

function buildCurtains(): CurtainItem[] {
  const items: CurtainItem[] = [];
  let n = 0;
  const add = (v: Omit<CurtainItem, "id" | "kind" | "brand" | "source" | "date" | "demo">) => {
    items.push({
      id: `demo-curtain-${++n}`,
      kind: "curtain",
      brand: BRAND,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      notes: "Демонстрационная позиция: характеристики синтетические, не каталог производителя.",
      ...v,
    });
  };
  const electric: [number, number, number, number][] = [
    [1.0, 2.2, 3.0, 1500],
    [1.5, 2.5, 4.5, 2200],
    [2.0, 2.5, 6.0, 3000],
    [2.5, 3.0, 7.5, 3600],
  ];
  for (const [w, h, kw, flow] of electric) {
    add({
      model: `ДЕМО-ЗЭ-${Math.round(w * 10)}`,
      name: `Завеса воздушно-тепловая электрическая ДЕМО-ЗЭ-${Math.round(w * 10)}`,
      curtainType: "electric",
      mounting: "horizontal",
      maxDoorWidthM: w,
      maxDoorHeightM: h,
      airflowM3h: flow,
      heatingKw: kw,
      fanPowerKw: krub(0.1 + kw * 0.04, 2),
      noiseDba: 50 + Math.round(w * 2),
      voltageV: 380,
      priceRub: Math.round(30000 + kw * 5000),
    });
  }
  const water: [number, number, number, number][] = [
    [1.5, 2.5, 8.0, 2500],
    [2.0, 3.0, 12.0, 3500],
    [2.5, 3.0, 16.0, 4500],
    [3.0, 3.5, 20.0, 5500],
  ];
  for (const [w, h, kw, flow] of water) {
    add({
      model: `ДЕМО-ЗВ-${Math.round(w * 10)}`,
      name: `Завеса воздушно-тепловая водяная ДЕМО-ЗВ-${Math.round(w * 10)}`,
      curtainType: "water",
      mounting: "horizontal",
      maxDoorWidthM: w,
      maxDoorHeightM: h,
      airflowM3h: flow,
      heatingKw: kw,
      fanPowerKw: krub(0.15 + kw * 0.02, 2),
      noiseDba: 52 + Math.round(w * 2),
      voltageV: 380,
      priceRub: Math.round(65000 + kw * 4000),
    });
  }
  return items;
}

const CREATED = "2026-12-26T00:00:00.000Z";

const DEMO_FAN_SPECTRUM_SHAPE = [-9, -6, -4, -3, -3, -5, -8, -12];
const DEMO_SILENCER_SHAPE = [0.45, 0.6, 0.8, 0.95, 1, 1.05, 1, 0.9];

function buildPumps(): PumpItem[] {
  const specs: { model: string; flow: number; head: number; power: number; eff: number; maxTemp: number; npsh: number }[] = [
    { model: "ДЕМО-Н-25/15", flow: 8, head: 15, power: 0.75, eff: 0.45, maxTemp: 110, npsh: 1.5 },
    { model: "ДЕМО-Н-32/20", flow: 12, head: 20, power: 1.1, eff: 0.5, maxTemp: 110, npsh: 1.8 },
    { model: "ДЕМО-Н-40/25", flow: 20, head: 25, power: 2.2, eff: 0.55, maxTemp: 110, npsh: 2.2 },
    { model: "ДЕМО-Н-50/30", flow: 32, head: 30, power: 3.0, eff: 0.6, maxTemp: 110, npsh: 2.8 },
    { model: "ДЕМО-Н-65/35", flow: 45, head: 35, power: 5.5, eff: 0.62, maxTemp: 110, npsh: 3.2 },
    { model: "ДЕМО-Н-80/40", flow: 60, head: 40, power: 7.5, eff: 0.65, maxTemp: 110, npsh: 3.8 },
  ];
  return specs.map((s, i) => ({
    id: `demo-pump-${i + 1}`,
    kind: "pump",
    brand: BRAND,
    model: s.model,
    name: `Насос циркуляционный ${s.model}`,
    source: DEMO_SOURCE,
    date: DEMO_DATE,
    demo: true,
    pumpType: "circulation",
    flowM3h: s.flow,
    headM: s.head,
    powerKw: s.power,
    efficiency: s.eff,
    maxTempC: s.maxTemp,
    npshRequiredM: s.npsh,
    curve: [
      { qM3h: 0, hM: krub(s.head * 1.2, 1) },
      { qM3h: krub(s.flow * 0.5, 1), hM: krub(s.head * 1.12, 1) },
      { qM3h: s.flow, hM: s.head },
      { qM3h: krub(s.flow * 1.3, 1), hM: krub(s.head * 0.75, 1) },
    ],
    massKg: Math.round(12 + s.power * 6),
    widthMm: 240 + i * 20,
    heightMm: 280 + i * 25,
    depthMm: 420 + i * 30,
    priceRub: Math.round(28000 + s.power * 9000),
    notes: "Демонстрационная позиция (синтетическая характеристика).",
  }));
}

function buildCoils(): CoilItem[] {
  const items: CoilItem[] = [];
  const flows = [1000, 2500, 5000, 10000, 20000];
  let n = 0;
  const add = (
    spec: Omit<
      CoilItem,
      "id" | "kind" | "brand" | "source" | "date" | "demo" | "name" | "notes" | "manufacturer" | "verificationStatus"
    > & { name: string },
  ) => {
    items.push({
      ...spec,
      id: `demo-coil-${++n}`,
      kind: "coil",
      brand: BRAND,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      demo: true,
      notes: "Демонстрационная позиция: характеристики синтетические, не каталог производителя; теплоноситель 95/70 °C, холодоноситель 7/12 °C.",
    });
  };
  flows.forEach((flow, index) => {
    const faceAreaM2 = krub(flow / 3600 / 2.0, 3);
    const heaterPowerKw = [16, 40, 80, 160, 320][index]!;
    const heaterWaterFlow = krub((heaterPowerKw / (4.186 * 25)) * 3.6, 3);
    add({
      coilKind: "heater",
      medium: "water",
      model: `ДЕМО-КВ-${flow}`,
      name: `Калорифер водяной ДЕМО-КВ-${flow}`,
      ratedAirflowM3h: flow,
      airflowMinM3h: Math.round(flow * 0.5),
      airflowMaxM3h: Math.round(flow * 1.25),
      powerKw: heaterPowerKw,
      faceAreaM2,
      maxFaceVelocityMs: 2.5,
      airPressureDropPa: Math.round(70 + flow * 0.002),
      waterFlowM3h: heaterWaterFlow,
      waterPressureDropKPa: Math.round(18 + heaterPowerKw * 0.12),
      nominalTempHeadK: 25,
      maxAirTempC: 120,
      widthMm: Math.round(Math.sqrt(faceAreaM2 * 1.2) * 1000),
      heightMm: Math.round(Math.sqrt(faceAreaM2 / 1.2) * 1000),
      depthMm: 220 + index * 30,
      massKg: Math.round(35 + heaterPowerKw * 0.8),
      priceRub: Math.round(38000 + heaterPowerKw * 2200),
    });
    add({
      coilKind: "heater",
      medium: "electric",
      model: `ДЕМО-КЭ-${flow}`,
      name: `Нагреватель электрический ДЕМО-КЭ-${flow}`,
      ratedAirflowM3h: flow,
      airflowMinM3h: Math.round(flow * 0.5),
      airflowMaxM3h: Math.round(flow * 1.25),
      powerKw: heaterPowerKw,
      faceAreaM2,
      maxFaceVelocityMs: 2.5,
      airPressureDropPa: Math.round(28 + flow * 0.001),
      nominalTempHeadK: 25,
      maxAirTempC: 100,
      widthMm: Math.round(Math.sqrt(faceAreaM2 * 1.2) * 1000),
      heightMm: Math.round(Math.sqrt(faceAreaM2 / 1.2) * 1000),
      depthMm: 160 + index * 20,
      massKg: Math.round(18 + heaterPowerKw * 0.35),
      priceRub: Math.round(24000 + heaterPowerKw * 1400),
    });
    const coolerPowerKw = [15, 38, 75, 150, 300][index]!;
    const coolerWaterFlow = krub((coolerPowerKw / (4.186 * 5)) * 3.6, 3);
    add({
      coilKind: "cooler",
      medium: "water",
      model: `ДЕМО-ОХ-${flow}`,
      name: `Охладитель водяной ДЕМО-ОХ-${flow}`,
      ratedAirflowM3h: flow,
      airflowMinM3h: Math.round(flow * 0.5),
      airflowMaxM3h: Math.round(flow * 1.25),
      powerKw: coolerPowerKw,
      faceAreaM2,
      maxFaceVelocityMs: 2.5,
      airPressureDropPa: Math.round(105 + flow * 0.003),
      waterFlowM3h: coolerWaterFlow,
      waterPressureDropKPa: Math.round(24 + coolerPowerKw * 0.14),
      nominalTempHeadK: 8,
      maxAirTempC: 60,
      widthMm: Math.round(Math.sqrt(faceAreaM2 * 1.2) * 1000),
      heightMm: Math.round(Math.sqrt(faceAreaM2 / 1.2) * 1000),
      depthMm: 240 + index * 35,
      massKg: Math.round(32 + coolerPowerKw * 0.7),
      priceRub: Math.round(41000 + coolerPowerKw * 2400),
    });
  });
  return items;
}

function enrichDemoCatalog(cat: CatalogRecord): CatalogRecord {
  const withExtras = cat.items.map((item) => {
    if (item.kind === "fan" && !item.soundPowerByOctaveDb) {
      return {
        ...item,
        soundPowerByOctaveDb: DEMO_FAN_SPECTRUM_SHAPE.map((v) => krub(item.noiseDba + v - 1.7, 1)),
      };
    }
    if (item.kind === "silencer" && !item.insertionLossDb && item.noiseReductionDba !== undefined) {
      return {
        ...item,
        insertionLossDb: DEMO_SILENCER_SHAPE.map((k) => krub(item.noiseReductionDba! * k, 1)),
      };
    }
    if (item.kind === "valve" && item.kvM3h === undefined && item.diameterMm) {
      return { ...item, kvM3h: krub(item.diameterMm * 1.5, 1) };
    }
    if (item.kind === "chiller" && item.waterPressureDropKPa === undefined) {
      return { ...item, waterPressureDropKPa: Math.round(25 + item.coolingKw * 0.3) };
    }
    return item;
  });
  const items = withExtras.map((item) => ({
    ...item,
    manufacturer: item.manufacturer ?? item.brand ?? BRAND,
    verificationStatus: item.verificationStatus ?? "needs_check",
    demo: true,
  })) as CatalogRecord["items"];
  return { ...cat, items };
}

export function buildDemoCatalogs(): CatalogRecord[] {
  const mk = (id: string, name: string, kind: CatalogRecord["kind"], items: CatalogRecord["items"], version: string): CatalogRecord =>
    enrichDemoCatalog({
      id,
      name,
      kind,
      manufacturer: BRAND,
      source: DEMO_SOURCE,
      date: DEMO_DATE,
      version,
      verificationStatus: "needs_check",
      demo: true,
      items,
      createdAt: CREATED,
      updatedAt: CREATED,
    });

  return [
    mk("demo-fans", "Демонстрационный каталог вентиляторов", "fans", buildFans(), "1.0"),
    mk("demo-ahus", "Демонстрационный каталог центральных установок", "ahus", buildAhus(), "1.0"),
    mk("demo-grilles", "Демонстрационный каталог решёток и диффузоров", "grilles", buildGrilles(), "1.0"),
    mk("demo-valves", "Демонстрационный каталог клапанов и арматуры", "valves", buildValves(), "1.0"),
    mk("demo-filters", "Демонстрационный каталог фильтров", "filters", buildFilters(), "1.0"),
    mk("demo-silencers", "Демонстрационный каталог шумоглушителей", "silencers", buildSilencers(), "1.0"),
    mk("demo-coils", "Демонстрационный каталог калориферов и охладителей", "coils", buildCoils(), "1.0"),
    mk("demo-pumps", "Демонстрационный каталог насосов", "pumps", buildPumps(), "1.0"),
    mk("demo-splits", "Демонстрационный каталог кондиционеров", "splits", buildSplits(), "1.0"),
    mk("demo-vrf", "Демонстрационный каталог VRF/VRV", "vrf", buildVrf(), "1.0"),
    mk("demo-chillers", "Демонстрационный каталог чиллеров", "chillers", buildChillers(), "1.0"),
    mk("demo-fancoils", "Демонстрационный каталог фанкойлов", "fanCoils", buildFanCoils(), "1.0"),
    mk("demo-curtains", "Демонстрационный каталог воздушно-тепловых завес", "curtains", buildCurtains(), "1.0"),
  ].map((c) => withCatalogChecksum(c));
}

/** Демонстрационный каталог (собирается один раз при загрузке модуля). */
export const DEMO_CATALOGS: CatalogRecord[] = buildDemoCatalogs();

export { AHU_SECTION_LABELS };
export type { AhuSectionKind };
