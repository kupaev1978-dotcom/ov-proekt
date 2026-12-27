/**
 * Расчёт дымоудаления (фаза 6): помещение, коридор, атриум, паркинг, зона МГН.
 * Методики — МР к СП 7.13130.2013 (МД 137-13, 2013): формулы (3), (7), (8), (17),
 * высота факела и коэффициент теплоотдачи проверены; температура дымового слоя —
 * упрощённый стационарный баланс, формулы (9), (16), (18) не реализованы;
 * коэффициенты η, r, F_очага и подсосы через шахту — принятые допущения.
 * СИ: кг/с, °C, K, м, Па, м³/ч.
 */

import { type CalcResult, type CalcStep, failure, success } from "./result";
import { calcShaftLoss } from "./shaftAerodynamics";
import { formatRu } from "./units";
import {
  CORRIDOR_INLET_SEGMENT_M,
  DOOR_PRESSURE_MAX_PA,
  MULTI_FIRE_DEFAULTS,
  NEGATIVE_IMBALANCE_MAX_PERCENT,
  PARKING_VNIIPO,
  SMOKE_AREA_PER_INLET_M2,
  SMOKE_DEFAULT_EVACUATION_PATH_HEIGHT_M,
} from "../norms/smoke";

export type SmokeScenario = "room" | "corridor" | "atrium" | "parking" | "mgn" | "multi";
export type ParkingCalculationMethod = "airChange" | "vniiipo";
export type ParkingStorageType = "maneuver" | "mechanical2" | "mechanical3";
export type FirePlumeMode = "auto" | "separate" | "merged";

export interface SmokeFireSourceInput {
  name?: string;
  /** Координаты очага в плане помещения (для оценки взаимного расположения), м. */
  xM: number;
  yM: number;
  /** Площадь очага пожара, м². */
  fireAreaM2: number;
}

export interface SmokeFireSourceResult {
  name: string;
  xM: number;
  yM: number;
  fireAreaM2: number;
  fireHeatKw: number;
  convectiveKw: number;
  massFlowKgS: number;
  flameHeightM: number;
  branch: "plume" | "flame-zone";
}

export interface SmokeInput {
  scenario: SmokeScenario;
  systemCode: string;
  name: string;
  roomAreaM2: number;
  roomHeightM: number;
  /** Высота незадымляемой зоны (от пола до низа дымового слоя), м. */
  smokeFreeHeightM: number;
  fireAreaM2: number;
  /** Удельная скорость выгорания, кг/(м²·с). */
  burnRateKgM2s: number;
  /** Низшая теплота сгорания, кДж/кг. */
  heatOfCombustionKJkg: number;
  combustionEfficiency: number;
  convectiveShare: number;
  /** Площадь поверхности теплообмена дымового слоя (потолок/стены), м². */
  smokeZoneAreaM2: number;
  ambientTempC: number;
  /** Коридор. */
  buildingType?: "residential" | "public";
  doorAreaM2?: number;
  doorHeightM?: number;
  corridorLengthM?: number;
  corridorShape?: "straight" | "angled" | "ring";
  /** Паркинг. */
  airChangeRate?: number;
  roomVolumeM3?: number;
  /** Вариант расчёта паркинга: по кратности (сохранён) или по методике ВНИИПО. */
  parkingMethod?: ParkingCalculationMethod;
  /** Тип хранения автомобилей для методики ВНИИПО (Q_f = 5,0 МВт × 1/2/3). */
  parkingStorage?: ParkingStorageType;
  /** Расчётная мощность очага Q_f для манежного паркинга, кВт (по МР до 5,0 МВт). */
  parkingFirePowerKw?: number;
  /** Верх автомобилей верхнего яруса механизированной парковки, м (0 — не задано). */
  parkingUpperTierCarTopM?: number;
  /** Многоочаговый сценарий: очаги с координатами и площадями. */
  fireSources?: SmokeFireSourceInput[];
  /** Многоочаговый сценарий: режим учёта взаимного влияния очагов. */
  firePlumeMode?: FirePlumeMode;
  /** Высота путей эвакуации (верх дверных проёмов) до низа дымового слоя, м. */
  evacuationPathHeightM?: number;
  /** Клапаны / дымоприёмники. */
  valveCount: number;
  valveAreaM2: number;
  maxValveVelocityMs?: number;
  /** Подсосы и шахта. */
  floorsOnShaft?: number;
  shaftVacuumPa?: number;
  valveLeakageS?: number;
  shaftWallAreaM2?: number;
  shaftLeakClass?: "A" | "B";
  shaftMaxVelocityMs?: number;
  /** Аэродинамика шахты: высота, шероховатость и местные сопротивления (факультативно). */
  shaftHeightM?: number;
  shaftRoughnessM?: number;
  shaftLocalZeta?: number;
  /** Вентилятор и компенсация. */
  networkLossPa?: number;
  fanReservePercent?: number;
  compensationRatio?: number;
}

export interface SmokeCheck {
  code: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface SmokeResult {
  scenario: SmokeScenario;
  fireHeatKw: number;
  convectiveKw: number;
  massFlowKgS: number;
  smokeTempC: number;
  smokeTempK: number;
  densityKgM3: number;
  volumeFlowM3h: number;
  flameHeightM: number | null;
  plumeBranch: "plume" | "flame-zone" | "corridor" | "rate";
  /** Вариант/метод расчёта для отчёта и проверок. */
  calculationMethod?: string;
  /** Паркинг по методике ВНИИПО. */
  parkingMethod?: ParkingCalculationMethod;
  parkingStorage?: ParkingStorageType;
  parkingFirePowerKw?: number | null;
  parkingTierFactor?: number | null;
  /** Толщина дымового слоя и нижняя граница незадымляемой зоны, м. */
  smokeLayerThicknessM?: number | null;
  requiredEvacuationHeightM?: number | null;
  evacuationSmokeFreeOk?: boolean | null;
  /** Многоочаговый сценарий. */
  fireSources?: SmokeFireSourceResult[];
  minFireSourceSpacingM?: number | null;
  firePlumeModeUsed?: "separate" | "merged" | null;
  recommendedInlets: number | null;
  valveCount: number;
  valveAreaM2: number;
  totalValveAreaM2: number;
  valveVelocityMs: number;
  requiredValveAreaM2: number;
  requiredValveCount: number;
  leaksValveKgS: number;
  leaksShaftKgS: number;
  leaksTotalKgS: number;
  fanMassFlowKgS: number;
  fanTempC: number;
  fanTempK: number;
  fanDensityKgM3: number;
  fanVolumeFlowM3h: number;
  shaftAreaM2: number;
  shaftVelocityMs: number;
  shaftLossPa: number;
  compensationMassKgS: number;
  compensationM3h: number;
  compensationRatio: number;
  networkLossPa: number;
  fanReservePercent: number;
  requiredPressurePa: number;
  checks: SmokeCheck[];
  steps: CalcStep[];
  warnings: { code: string; message: string }[];
}

const RHO_353 = 353;

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Высота факела, м (МР к СП 7.13130.2013, п. 3.1.2: z_l = 0,166·(r·Q_f)^(2/5); r·Q_f — конвективная мощность Q_к). */
export function flameHeightM(convectiveKw: number): number {
  if (!(convectiveKw > 0)) return 0;
  return 0.166 * Math.pow(convectiveKw, 2 / 5);
}

/**
 * Массовый расход дыма в конвективной колонке по высоте незадымляемой зоны, кг/с.
 * Формула (7) МР — при уровне дымового слоя выше факела (z_l < z),
 * формула (8) МР — при заходе факела в дымовой слой (z_l > z).
 */
export function plumeMassFlow(convectiveKw: number, yM: number): { g: number; flameHeight: number; branch: "plume" | "flame-zone" } {
  const zl = flameHeightM(convectiveKw);
  if (!(convectiveKw > 0) || !(yM > 0)) return { g: 0, flameHeight: zl, branch: "plume" };
  if (yM < zl) {
    return { g: 0.032 * Math.pow(convectiveKw, 3 / 5) * yM, flameHeight: zl, branch: "flame-zone" };
  }
  return {
    g: 0.071 * Math.cbrt(convectiveKw) * Math.pow(yM, 5 / 3) + 0.0018 * convectiveKw,
    flameHeight: zl,
    branch: "plume",
  };
}

/**
 * Температура дымового слоя из упрощённого стационарного теплового баланса:
 * Q_к = (G·c_p + α(T)·F)·(T − T_в), α(T) = 0,01163·exp(0,0023·T) кВт/(м²·К) —
 * коэффициент теплоотдачи по МР к СП 7.13130.2013 (п. 3.1, формула (4));
 * полная формула (4) с периметром дымового слоя и экспоненциальным членом не реализована.
 */
export function solveSmokeTemperature(
  convectiveKw: number,
  massFlowKgS: number,
  exchangeAreaM2: number,
  ambientTempC: number,
): number {
  if (!(convectiveKw > 0)) return ambientTempC;
  let t = ambientTempC + 100;
  for (let i = 0; i < 100; i++) {
    const alpha = 0.01163 * Math.exp(0.0023 * t);
    const denom = massFlowKgS * 1.0 + alpha * Math.max(0, exchangeAreaM2);
    const next = denom > 0 ? ambientTempC + convectiveKw / denom : ambientTempC + 1200;
    const clamped = clamp(next, ambientTempC + 1, 1200);
    if (Math.abs(clamped - t) < 0.01) return clamped;
    t = clamped;
  }
  return t;
}

export function calcSmoke(input: SmokeInput): CalcResult<SmokeResult> {
  if (!Number.isFinite(input.roomAreaM2) || input.roomAreaM2 <= 0 || !Number.isFinite(input.roomHeightM) || input.roomHeightM <= 0) {
    return failure("BAD_GEOMETRY", "Площадь и высота помещения должны быть положительными числами.", "кг/с");
  }

  const warnings: { code: string; message: string }[] = [];
  const steps: CalcStep[] = [];
  const checks: SmokeCheck[] = [];
  const scenario = input.scenario;
  const tAmb = Number.isFinite(input.ambientTempC) ? input.ambientTempC : 20;
  const maxValveVelocity = input.maxValveVelocityMs && input.maxValveVelocityMs > 0 ? input.maxValveVelocityMs : 10;

  const parkingMethod: ParkingCalculationMethod = input.parkingMethod ?? "airChange";
  const parkingStorage: ParkingStorageType = input.parkingStorage ?? "maneuver";
  const evacuationPathHeightM =
    input.evacuationPathHeightM !== undefined && input.evacuationPathHeightM > 0
      ? input.evacuationPathHeightM
      : input.doorHeightM !== undefined && input.doorHeightM > 0
        ? input.doorHeightM
        : SMOKE_DEFAULT_EVACUATION_PATH_HEIGHT_M;
  const convectiveShare = clamp(input.convectiveShare, 0, 1);
  const combustionEfficiency = Math.max(0, input.combustionEfficiency);
  const heatOfCombustionKJkg = Math.max(0, input.heatOfCombustionKJkg);
  const burnRateKgM2s = Math.max(0, input.burnRateKgM2s);

  let fireHeatKw = 0;
  let convectiveKw = 0;
  let fireSourcesResult: SmokeFireSourceResult[] | undefined;
  let minFireSourceSpacingM: number | null = null;
  let firePlumeModeUsed: "separate" | "merged" | null = null;
  let parkingFirePowerKwResult: number | null = null;
  let parkingTierFactorResult: number | null = null;
  let calculationMethod = scenario as string;
  let baseFireSources: {
    name: string;
    xM: number;
    yM: number;
    fireAreaM2: number;
    fireHeatKw: number;
    convectiveKw: number;
  }[] = [];

  if (scenario === "parking" && parkingMethod === "vniiipo") {
    const basePowerKw = Math.max(0, input.parkingFirePowerKw ?? PARKING_VNIIPO.firePowerKw);
    const tierFactor = PARKING_VNIIPO.tierFactor[parkingStorage] ?? 1;
    parkingFirePowerKwResult = basePowerKw;
    parkingTierFactorResult = tierFactor;
    fireHeatKw = basePowerKw * tierFactor;
    convectiveKw = convectiveShare * fireHeatKw;
    if (fireHeatKw > 0) {
      steps.push({
        formula: "Q_пож = Q_f · k_ярус (МР к СП 7.13130.2013, п. 3.1.2: Q_f до 5,0 МВт; для 2-/3-ярусного хранения — 2·Q_f / 3·Q_f)",
        substitution: `Q_f = ${formatRu(basePowerKw / 1000, 2)} МВт; k_ярус = ${tierFactor} (${parkingStorage})`,
        result: formatRu(fireHeatKw / 1000, 2),
        unit: "МВт",
      });
      steps.push({
        formula: "Q_к = r · Q_пож",
        substitution: `${formatRu(convectiveShare, 2)} · ${formatRu(fireHeatKw / 1000, 2)} МВт`,
        result: formatRu(convectiveKw, 1),
        unit: "кВт",
      });
    } else {
      warnings.push({ code: "NO_FIRE", message: "Расчётная мощность очага пожара не задана — теплота пожара равна нулю." });
    }
  } else if (scenario === "multi") {
    const rawSources: SmokeFireSourceInput[] =
      input.fireSources && input.fireSources.length > 0
        ? input.fireSources
        : [{ name: "Очаг 1", xM: 0, yM: 0, fireAreaM2: input.fireAreaM2 }];
    if (rawSources.length > 50) {
      return failure("BAD_FIRE_SOURCES", "Количество очагов пожара не должно превышать 50.", "кг/с");
    }
    for (let i = 0; i < rawSources.length; i++) {
      const s = rawSources[i]!;
      if (!Number.isFinite(s.xM) || !Number.isFinite(s.yM)) {
        return failure("BAD_FIRE_SOURCES", `Очаг ${i + 1}: координаты должны быть числами, м.`, "кг/с");
      }
      if (!Number.isFinite(s.fireAreaM2) || s.fireAreaM2 <= 0) {
        return failure("BAD_FIRE_SOURCES", `Очаг ${i + 1}: площадь очага должна быть положительной, м².`, "кг/с");
      }
    }
    baseFireSources = rawSources.map((s, i) => {
      const fireArea = Math.max(0, s.fireAreaM2);
      const qf = combustionEfficiency * heatOfCombustionKJkg * burnRateKgM2s * fireArea;
      return {
        name: (s.name ?? "").trim() || `Очаг ${i + 1}`,
        xM: s.xM,
        yM: s.yM,
        fireAreaM2: fireArea,
        fireHeatKw: qf,
        convectiveKw: convectiveShare * qf,
      };
    });
    fireHeatKw = baseFireSources.reduce((sum, s) => sum + s.fireHeatKw, 0);
    convectiveKw = baseFireSources.reduce((sum, s) => sum + s.convectiveKw, 0);
    if (fireHeatKw > 0) {
      steps.push({
        formula: "Q_пож = Σ (η · Q_н · ψ_уд · F_i) (МР к СП 7.13130.2013, ф. (3))",
        substitution: `очагов ${baseFireSources.length}: ${baseFireSources.map((s) => `F=${formatRu(s.fireAreaM2, 2)} м²`).join("; ")}; η = ${formatRu(input.combustionEfficiency, 2)}; Q_н = ${formatRu(input.heatOfCombustionKJkg, 0)} кДж/кг; ψ_уд = ${formatRu(input.burnRateKgM2s, 4)} кг/(м²·с)`,
        result: formatRu(fireHeatKw / 1000, 2),
        unit: "МВт",
      });
      steps.push({
        formula: "Q_к = r · Q_пож",
        substitution: `${formatRu(convectiveShare, 2)} · ${formatRu(fireHeatKw / 1000, 2)} МВт`,
        result: formatRu(convectiveKw, 1),
        unit: "кВт",
      });
    } else {
      warnings.push({ code: "NO_FIRE", message: "Параметры очагов пожара не заданы — теплота пожара равна нулю." });
    }
  } else {
    fireHeatKw = combustionEfficiency * heatOfCombustionKJkg * burnRateKgM2s * Math.max(0, input.fireAreaM2);
    convectiveKw = convectiveShare * fireHeatKw;
    if (fireHeatKw > 0) {
      steps.push({
        formula: "Q_пож = η · Q_н · ψ_уд · F_очага (МР к СП 7.13130.2013, ф. (3))",
        substitution: `${formatRu(input.combustionEfficiency, 2)} · ${formatRu(input.heatOfCombustionKJkg, 0)} кДж/кг · ${formatRu(input.burnRateKgM2s, 4)} кг/(м²·с) · ${formatRu(input.fireAreaM2, 2)} м²`,
        result: formatRu(fireHeatKw / 1000, 2),
        unit: "МВт",
      });
      steps.push({
        formula: "Q_к = r · Q_пож",
        substitution: `${formatRu(input.convectiveShare, 2)} · ${formatRu(fireHeatKw / 1000, 2)} МВт`,
        result: formatRu(convectiveKw, 1),
        unit: "кВт",
      });
    } else {
      warnings.push({ code: "NO_FIRE", message: "Параметры очага пожара не заданы — теплота пожара равна нулю." });
    }
  }

  let massFlowKgS = 0;
  let smokeTempC = tAmb;
  let flameHeightMValue: number | null = null;
  let plumeBranch: SmokeResult["plumeBranch"] = "plume";
  let recommendedInlets: number | null = null;
  let effectiveSmokeFreeHeightM: number | null = null;

  if (scenario === "room" || scenario === "atrium" || scenario === "mgn") {
    let y = input.smokeFreeHeightM;
    if (!Number.isFinite(y) || y <= 0) {
      return failure("BAD_HEIGHT", "Высота незадымляемой зоны должна быть положительной.", "кг/с");
    }
    if (y >= input.roomHeightM) {
      warnings.push({
        code: "SMOKE_FREE_HEIGHT",
        message: "Высота незадымляемой зоны не меньше высоты помещения — принято 90 % высоты помещения.",
      });
      y = input.roomHeightM * 0.9;
    }
    effectiveSmokeFreeHeightM = y;
    const plume = plumeMassFlow(convectiveKw, y);
    massFlowKgS = plume.g;
    flameHeightMValue = plume.flameHeight;
    plumeBranch = plume.branch;
    if (plume.branch === "flame-zone") {
      warnings.push({
        code: "FLAME_ZONE",
        message: "Низ дымового слоя ниже высоты факела — применена ветвь формулы для зоны факела 0,032·Q_к^(3/5)·y.",
      });
    }
    smokeTempC = solveSmokeTemperature(convectiveKw, massFlowKgS, input.smokeZoneAreaM2, tAmb);
    recommendedInlets = Math.max(1, Math.ceil(input.roomAreaM2 / SMOKE_AREA_PER_INLET_M2));
    steps.push({
      formula: "z_ф = 0,166 · Q_к^(2/5) (МР, п. 3.1.2)",
      substitution: `Q_к = ${formatRu(convectiveKw, 1)} кВт`,
      result: formatRu(plume.flameHeight, 2),
      unit: "м",
    });
    steps.push({
      formula:
        plume.branch === "flame-zone"
          ? "G_к = 0,032 · Q_к^(3/5) · y (МР, ф. (8))"
          : "G_к = 0,071 · Q_к^(1/3) · y^(5/3) + 0,0018 · Q_к (МР, ф. (7))",
      substitution: `Q_к = ${formatRu(convectiveKw, 1)} кВт; y = ${formatRu(y, 2)} м`,
      result: formatRu(massFlowKgS, 3),
      unit: "кг/с",
    });
  } else if (scenario === "corridor") {
    const k = input.buildingType === "residential" ? 1.0 : 1.2;
    const aDoor = Math.max(0, input.doorAreaM2 ?? 0);
    const hDoor = Math.max(0, input.doorHeightM ?? 0);
    if (!(aDoor > 0) || !(hDoor > 0)) {
      return failure("BAD_DOOR", "Для коридора задайте площадь и высоту двери выхода из коридора.", "кг/с");
    }
    massFlowKgS = k * aDoor * Math.sqrt(hDoor);
    smokeTempC = solveSmokeTemperature(convectiveKw, massFlowKgS, input.smokeZoneAreaM2, tAmb);
    const len = Math.max(0, input.corridorLengthM ?? 0);
    const shape = input.corridorShape ?? "straight";
    const segment = shape === "ring" ? CORRIDOR_INLET_SEGMENT_M.ring : shape === "angled" ? CORRIDOR_INLET_SEGMENT_M.angled : CORRIDOR_INLET_SEGMENT_M.straight;
    recommendedInlets = Math.max(1, Math.ceil(len / segment));
    plumeBranch = "corridor";
    calculationMethod = "corridor";
    steps.push({
      formula: "G_см = k · A_д · √H_д (МР, ф. (17))",
      substitution: `k = ${formatRu(k, 1)}; A_д = ${formatRu(aDoor, 2)} м²; H_д = ${formatRu(hDoor, 2)} м`,
      result: formatRu(massFlowKgS, 3),
      unit: "кг/с",
    });
  } else if (scenario === "parking") {
    if (parkingMethod === "vniiipo") {
      let y = input.smokeFreeHeightM;
      if (!Number.isFinite(y) || y <= 0) {
        return failure("BAD_HEIGHT", "Для паркинга по методике ВНИИПО задайте высоту незадымляемой зоны (низ дымового слоя), м.", "кг/с");
      }
      if (y >= input.roomHeightM) {
        warnings.push({
          code: "SMOKE_FREE_HEIGHT",
          message: "Высота незадымляемой зоны не меньше высоты помещения — принято 90 % высоты помещения.",
        });
        y = input.roomHeightM * 0.9;
      }
      effectiveSmokeFreeHeightM = y;
      const plume = plumeMassFlow(convectiveKw, y);
      massFlowKgS = plume.g;
      flameHeightMValue = plume.flameHeight;
      plumeBranch = plume.branch;
      if (plume.branch === "flame-zone") {
        warnings.push({
          code: "FLAME_ZONE",
          message: "Низ дымового слоя ниже высоты факела — применена зависимость (8) МР для зоны факела: G_к = 0,032·(r·Q_f)^(3/5)·(H − h).",
        });
      }
      smokeTempC = solveSmokeTemperature(convectiveKw, massFlowKgS, input.smokeZoneAreaM2, tAmb);
      recommendedInlets = Math.max(1, Math.ceil(input.roomAreaM2 / SMOKE_AREA_PER_INLET_M2));
      calculationMethod = "parking-vniiipo";
      steps.push({
        formula: "z_ф = 0,166 · (r · Q_f)^(2/5) (МР к СП 7.13130.2013, п. 3.1.2)",
        substitution: `r·Q_f = ${formatRu(convectiveKw, 1)} кВт`,
        result: formatRu(plume.flameHeight, 2),
        unit: "м",
      });
      steps.push({
        formula:
          plume.branch === "flame-zone"
            ? "G_к = 0,032 · (r·Q_f)^(3/5) · (H − h) (МР, п. 3.1.2, ф. (8); для закрытых автостоянок)"
            : "G_к = 0,071 · (r·Q_f)^(1/3) · y^(5/3) + 0,0018 · (r·Q_f) (МР, ф. (7))",
        substitution: `r·Q_f = ${formatRu(convectiveKw, 1)} кВт; y = H − h = ${formatRu(y, 2)} м; Q_f = ${formatRu(fireHeatKw / 1000, 2)} МВт`,
        result: formatRu(massFlowKgS, 3),
        unit: "кг/с",
      });
      warnings.push({
        code: "PARKING_VNIIPO_ASSUMPTIONS",
        message:
          "Паркинг по методике ВНИИПО: Q_f и зависимость (8) приняты по МР к СП 7.13130.2013 (п. 3.1.2); доля конвективной теплоты r = " +
          formatRu(convectiveShare, 2) +
          " и температура дымового слоя — принятые допущения, требуют сверки с проектом и полной методикой.",
      });
    } else {
      const rate = Math.max(0, input.airChangeRate ?? 0);
      if (!(rate > 0)) {
        return failure("BAD_RATE", "Для паркинга задайте кратность воздухообмена.", "кг/с");
      }
      const volume =
        input.roomVolumeM3 && input.roomVolumeM3 > 0 ? input.roomVolumeM3 : input.roomAreaM2 * input.roomHeightM;
      const rhoNorm = 1.2;
      massFlowKgS = (rate * volume * rhoNorm) / 3600;
      smokeTempC = solveSmokeTemperature(convectiveKw, massFlowKgS, input.smokeZoneAreaM2, tAmb);
      recommendedInlets = Math.max(1, Math.ceil(input.roomAreaM2 / SMOKE_AREA_PER_INLET_M2));
      plumeBranch = "rate";
      calculationMethod = "parking-rate";
      if (Number.isFinite(input.smokeFreeHeightM) && input.smokeFreeHeightM > 0) {
        let y = input.smokeFreeHeightM;
        if (y >= input.roomHeightM) {
          warnings.push({
            code: "SMOKE_FREE_HEIGHT",
            message: "Высота незадымляемой зоны не меньше высоты помещения — принято 90 % высоты помещения.",
          });
          y = input.roomHeightM * 0.9;
        }
        effectiveSmokeFreeHeightM = y;
      }
      steps.push({
        formula: "G = n · V · ρ_н / 3600",
        substitution: `${formatRu(rate, 1)} 1/ч · ${formatRu(volume, 0)} м³ · ${formatRu(rhoNorm, 1)} кг/м³ / 3600`,
        result: formatRu(massFlowKgS, 3),
        unit: "кг/с",
      });
    }
  } else if (scenario === "multi") {
    let y = input.smokeFreeHeightM;
    if (!Number.isFinite(y) || y <= 0) {
      return failure("BAD_HEIGHT", "Для многоочагового сценария задайте высоту незадымляемой зоны, м.", "кг/с");
    }
    if (y >= input.roomHeightM) {
      warnings.push({
        code: "SMOKE_FREE_HEIGHT",
        message: "Высота незадымляемой зоны не меньше высоты помещения — принято 90 % высоты помещения.",
      });
      y = input.roomHeightM * 0.9;
    }
    effectiveSmokeFreeHeightM = y;
    const plumes = baseFireSources.map((s) => {
      const p = plumeMassFlow(s.convectiveKw, y);
      return { ...s, massFlowKgS: p.g, flameHeightM: p.flameHeight, branch: p.branch };
    });
    if (plumes.length > 1) {
      let min = Number.POSITIVE_INFINITY;
      for (let i = 0; i < plumes.length; i++) {
        for (let j = i + 1; j < plumes.length; j++) {
          const a = plumes[i]!;
          const b = plumes[j]!;
          const d = Math.hypot(a.xM - b.xM, a.yM - b.yM);
          if (d < min) min = d;
        }
      }
      minFireSourceSpacingM = Number.isFinite(min) ? min : null;
    }
    const mergeThresholdM = MULTI_FIRE_DEFAULTS.mergeDistanceFactor * y;
    const requestedMode: FirePlumeMode = input.firePlumeMode ?? "auto";
    let mode: "separate" | "merged";
    if (requestedMode === "auto") {
      mode =
        plumes.length > 1 && minFireSourceSpacingM !== null && minFireSourceSpacingM < mergeThresholdM - 1e-9
          ? "merged"
          : "separate";
    } else {
      mode = requestedMode;
    }
    firePlumeModeUsed = mode;
    if (mode === "merged") {
      const merged = plumeMassFlow(convectiveKw, y);
      massFlowKgS = merged.g;
      flameHeightMValue = merged.flameHeight;
      plumeBranch = merged.branch;
      steps.push({
        formula: "G_Σ = G_к(Q_к,Σ, y) — объединённый факел (МР, ф. (7)/(8))",
        substitution: `Q_к,Σ = ${formatRu(convectiveKw, 1)} кВт; y = ${formatRu(y, 2)} м`,
        result: formatRu(massFlowKgS, 3),
        unit: "кг/с",
      });
    } else {
      massFlowKgS = plumes.reduce((sum, p) => sum + p.massFlowKgS, 0);
      flameHeightMValue = plumes.reduce((m, p) => Math.max(m, p.flameHeightM), 0);
      plumeBranch = plumes.some((p) => p.branch === "flame-zone") ? "flame-zone" : "plume";
      steps.push({
        formula: "G_Σ = Σ G_i — независимые конвективные колонки (МР, ф. (7)/(8))",
        substitution: `очагов ${plumes.length}: ${plumes.map((p) => `${p.name} G=${formatRu(p.massFlowKgS, 3)} кг/с`).join("; ")}`,
        result: formatRu(massFlowKgS, 3),
        unit: "кг/с",
      });
    }
    fireSourcesResult = plumes.map((p) => ({
      name: p.name,
      xM: p.xM,
      yM: p.yM,
      fireAreaM2: p.fireAreaM2,
      fireHeatKw: p.fireHeatKw,
      convectiveKw: p.convectiveKw,
      massFlowKgS: p.massFlowKgS,
      flameHeightM: p.flameHeightM,
      branch: p.branch,
    }));
    smokeTempC = solveSmokeTemperature(convectiveKw, massFlowKgS, input.smokeZoneAreaM2, tAmb);
    recommendedInlets = Math.max(1, Math.ceil(input.roomAreaM2 / SMOKE_AREA_PER_INLET_M2));
    calculationMethod = "multi-fire";
    if (plumes.some((p) => p.branch === "flame-zone")) {
      warnings.push({
        code: "FLAME_ZONE",
        message: "Хотя бы один очаг имеет факел, входящий в дымовой слой — для него применена ветвь формулы (8) 0,032·Q_к^(3/5)·y.",
      });
    }
    warnings.push({
      code: "MULTI_FIRE_MODEL",
      message:
        `Многоочаговый сценарий (${plumes.length} очаг(ов)): отдельной методики в МР к СП 7.13130.2013 нет; применена оценочная модель — ` +
        (mode === "merged"
          ? "объединённый факел с суммарной Q_к."
          : "сумма независимых конвективных колонок.") +
        (requestedMode === "auto"
          ? ` Режим выбран автоматически: минимальное расстояние между очагами ${minFireSourceSpacingM !== null ? formatRu(minFireSourceSpacingM, 2) : "—"} м, порог слияния 2·z = ${formatRu(mergeThresholdM, 2)} м (геометрическое допущение).`
          : " Режим задан пользователем.") +
        " Требуется сверка с проектом/СТУ.",
    });
    if (minFireSourceSpacingM !== null && minFireSourceSpacingM < 1e-6) {
      warnings.push({ code: "FIRE_SOURCE_OVERLAP", message: "Координаты очагов совпадают — проверьте расположение очагов пожара." });
    }
  }

  if (!(massFlowKgS > 0)) {
    return failure("ZERO_FLOW", "Расчётный расход дыма получился нулевым — проверьте исходные данные.", "кг/с");
  }

  const smokeTempK = smokeTempC + 273.15;
  const densityKgM3 = RHO_353 / smokeTempK;
  const volumeFlowM3h = (massFlowKgS * 3600) / densityKgM3;

  steps.push({
    formula: "T_дыма: Q_к = (G·c_p + α(T)·F)·(T − T_в); α(T) = 0,01163·exp(0,0023·T) (упрощённый баланс, α — МР ф. (4))",
    substitution: `Q_к = ${formatRu(convectiveKw, 1)} кВт; G = ${formatRu(massFlowKgS, 3)} кг/с; F = ${formatRu(input.smokeZoneAreaM2, 0)} м²`,
    result: formatRu(smokeTempC, 1),
    unit: "°C",
  });
  steps.push({
    formula: "ρ = 353 / T",
    substitution: `T = ${formatRu(smokeTempK, 1)} К`,
    result: formatRu(densityKgM3, 3),
    unit: "кг/м³",
  });
  steps.push({
    formula: "L_дыма = 3600 · G / ρ",
    substitution: `3600 · ${formatRu(massFlowKgS, 3)} / ${formatRu(densityKgM3, 3)}`,
    result: formatRu(volumeFlowM3h, 0),
    unit: "м³/ч",
  });

  // --- Клапаны / дымоприёмники -------------------------------------------------
  const valveCount = Math.max(0, Math.round(input.valveCount));
  const valveAreaM2 = Math.max(0, input.valveAreaM2);
  const totalValveAreaM2 = valveCount * valveAreaM2;
  const valveVelocityMs = totalValveAreaM2 > 0 ? volumeFlowM3h / 3600 / totalValveAreaM2 : 0;
  const requiredValveAreaM2 = volumeFlowM3h / 3600 / maxValveVelocity;
  const requiredValveCount = Math.max(1, Math.ceil(volumeFlowM3h / 3600 / Math.max(1e-6, valveAreaM2 * maxValveVelocity)));

  steps.push({
    formula: "v_кл = L_дыма / (3600 · F_кл)",
    substitution: `${formatRu(volumeFlowM3h, 0)} м³/ч / (3600 · ${formatRu(totalValveAreaM2, 3)} м²)`,
    result: formatRu(valveVelocityMs, 2),
    unit: "м/с",
  });
  steps.push({
    formula: "F_треб = L_дыма / (3600 · v_доп)",
    substitution: `${formatRu(volumeFlowM3h, 0)} м³/ч / (3600 · ${formatRu(maxValveVelocity, 1)} м/с)`,
    result: formatRu(requiredValveAreaM2, 3),
    unit: "м²",
  });

  checks.push({
    code: "VALVE_VELOCITY",
    title: "Скорость в дымовом клапане",
    ok: totalValveAreaM2 > 0 && valveVelocityMs <= maxValveVelocity + 1e-6,
    message:
      totalValveAreaM2 > 0
        ? `v = ${formatRu(valveVelocityMs, 2)} м/с при допустимой ${formatRu(maxValveVelocity, 1)} м/с`
        : "Площадь клапанов не задана",
  });
  checks.push({
    code: "VALVE_AREA",
    title: "Площадь проходного сечения клапанов",
    ok: totalValveAreaM2 + 1e-9 >= requiredValveAreaM2,
    message: `Принято ${formatRu(totalValveAreaM2, 3)} м²; требуется не менее ${formatRu(requiredValveAreaM2, 3)} м² (${requiredValveCount} шт. при принятой площади клапана)`,
  });
    if (recommendedInlets !== null) {
      checks.push({
        code: "INLET_COUNT",
        title: "Количество дымоприёмников",
        ok: valveCount >= recommendedInlets,
        message: `Принято ${valveCount} шт.; по площади/длине рекомендуется не менее ${recommendedInlets} шт.`,
      });
    }

  // --- Незадымление путей эвакуации ---------------------------------------------
  const requiredEvacuationHeightM =
    scenario === "parking" && parkingMethod === "vniiipo" && parkingStorage !== "maneuver"
      ? Math.max(evacuationPathHeightM, input.parkingUpperTierCarTopM && input.parkingUpperTierCarTopM > 0 ? input.parkingUpperTierCarTopM : 0)
      : evacuationPathHeightM;
  const smokeLayerThicknessM = effectiveSmokeFreeHeightM !== null ? input.roomHeightM - effectiveSmokeFreeHeightM : null;
  let evacuationSmokeFreeOk: boolean | null = null;
  if (scenario !== "corridor" && effectiveSmokeFreeHeightM !== null) {
    evacuationSmokeFreeOk = effectiveSmokeFreeHeightM >= requiredEvacuationHeightM - 1e-6;
    const boundaryLabel =
      scenario === "parking" && parkingMethod === "vniiipo"
        ? parkingStorage !== "maneuver"
          ? "верх дверных проёмов эвакуационных выходов и верх автомобилей верхнего яруса"
          : "верх дверных проёмов эвакуационных выходов"
        : "высота путей эвакуации";
    checks.push({
      code: "EVACUATION_SMOKE_FREE",
      title: "Незадымление путей эвакуации (нижняя граница дымового слоя)",
      ok: evacuationSmokeFreeOk,
      message: `Нижняя граница дымового слоя z = ${formatRu(effectiveSmokeFreeHeightM, 2)} м; требуется не ниже ${formatRu(requiredEvacuationHeightM, 2)} м (${boundaryLabel}); толщина слоя ${formatRu(Math.max(0, smokeLayerThicknessM ?? 0), 2)} м.`,
    });
  }
  if (
    scenario === "parking" &&
    parkingMethod === "vniiipo" &&
    parkingStorage !== "maneuver" &&
    (!input.parkingUpperTierCarTopM || input.parkingUpperTierCarTopM <= 0)
  ) {
    warnings.push({
      code: "UPPER_TIER_CAR_TOP",
      message:
        "Для механизированной парковки не задана высота верха автомобилей верхнего яруса — проверка незадымления выполнена по высоте путей эвакуации; уточнить по проекту.",
    });
  }
  if (scenario === "parking" && parkingMethod === "vniiipo") {
    checks.push({
      code: "PARKING_FIRE_POWER",
      title: "Расчётная мощность очага пожара паркинга",
      ok: (parkingFirePowerKwResult ?? 0) <= PARKING_VNIIPO.firePowerLimitKw + 1e-6,
      message: `Q_f = ${formatRu((parkingFirePowerKwResult ?? 0) / 1000, 2)} МВт (${parkingStorage}, k = ${parkingTierFactorResult ?? 1}); по МР к СП 7.13130.2013 п. 3.1.2 для манежного паркинга — до ${formatRu(PARKING_VNIIPO.firePowerLimitKw / 1000, 1)} МВт; для 2-/3-ярусного хранения мощность удваивается/утраивается.`,
    });
  }

  // --- Подсосы и шахта ---------------------------------------------------------
  const nFloors = Math.max(1, Math.round(input.floorsOnShaft ?? 1));
  const vacuumPa = Math.max(0, input.shaftVacuumPa ?? 50);
  const sDm = Math.max(1, input.valveLeakageS ?? 2400);
  const leaksValveKgS =
    nFloors > 1 && totalValveAreaM2 > 0 && vacuumPa > 0
      ? (nFloors - 1) * totalValveAreaM2 * Math.sqrt(vacuumPa / sDm)
      : 0;
  const leakClass = input.shaftLeakClass ?? "B";
  const fClass = leakClass === "A" ? 0.027 : 0.009;
  const aw = Math.max(0, input.shaftWallAreaM2 ?? 0);
  const shaftLeakLps = fClass * Math.pow(vacuumPa, 0.65) * aw;
  const leaksShaftKgS = (shaftLeakLps / 1000) * 1.2;
  const leaksTotalKgS = leaksValveKgS + leaksShaftKgS;
  const fanMassFlowKgS = massFlowKgS + leaksTotalKgS;
  const fanTempK =
    (massFlowKgS * smokeTempK + leaksTotalKgS * (tAmb + 273.15)) / Math.max(1e-9, fanMassFlowKgS);
  const fanTempC = fanTempK - 273.15;
  const fanDensityKgM3 = RHO_353 / fanTempK;
  const fanVolumeFlowM3h = (fanMassFlowKgS * 3600) / fanDensityKgM3;

  steps.push({
    formula: "ΔG_кл = (n − 1) · F_кл · √(P_c / S_dm)",
    substitution: `n = ${nFloors}; F_кл = ${formatRu(totalValveAreaM2, 3)} м²; P_c = ${formatRu(vacuumPa, 0)} Па; S_dm = ${formatRu(sDm, 0)} м³/кг`,
    result: formatRu(leaksValveKgS, 3),
    unit: "кг/с",
  });
  steps.push({
    formula: "ΔL_ш = f · P_c^0,65 · A_ш",
    substitution: `f = ${formatRu(fClass, 3)} л/(с·м²) (класс ${leakClass}); P_c = ${formatRu(vacuumPa, 0)} Па; A_ш = ${formatRu(aw, 1)} м²`,
    result: formatRu(shaftLeakLps, 2),
    unit: "л/с",
  });
  steps.push({
    formula: "G_в = G + ΔG_кл + ΔG_ш",
    substitution: `${formatRu(massFlowKgS, 3)} + ${formatRu(leaksValveKgS, 3)} + ${formatRu(leaksShaftKgS, 3)}`,
    result: formatRu(fanMassFlowKgS, 3),
    unit: "кг/с",
  });
  steps.push({
    formula: "T_вент = (G·T_дыма + G_подс·T_нар) / G_в",
    substitution: `${formatRu(massFlowKgS, 3)}·${formatRu(smokeTempK, 1)} + ${formatRu(leaksTotalKgS, 3)}·${formatRu(tAmb + 273.15, 1)}`,
    result: formatRu(fanTempC, 1),
    unit: "°C",
  });
  steps.push({
    formula: "L_вент = 3600 · G_в / ρ_вент; ρ_вент = 353/T_вент",
    substitution: `T_вент = ${formatRu(fanTempK, 1)} К`,
    result: formatRu(fanVolumeFlowM3h, 0),
    unit: "м³/ч",
  });

  // --- Шахта, компенсация, напор ----------------------------------------------
  const shaftMaxVelocity = input.shaftMaxVelocityMs && input.shaftMaxVelocityMs > 0 ? input.shaftMaxVelocityMs : 15;
  const shaftAreaM2 = fanVolumeFlowM3h / 3600 / shaftMaxVelocity;
  checks.push({
    code: "SHAFT_AREA",
    title: "Сечение шахты дымоудаления",
    ok: true,
    message: `Требуемая площадь сечения шахты ${formatRu(shaftAreaM2, 3)} м² при скорости ${formatRu(shaftMaxVelocity, 1)} м/с`,
  });

  const ratio = clamp(input.compensationRatio ?? 0.85, 0, 1.5);
  const compensationMassKgS = massFlowKgS * ratio;
  const rhoAmb = RHO_353 / (tAmb + 273.15);
  const compensationM3h = (compensationMassKgS * 3600) / rhoAmb;
  const imbalancePercent = (1 - ratio) * 100;
  steps.push({
    formula: "G_пр = r · G; L_пр = 3600 · G_пр / ρ_нар",
    substitution: `r = ${formatRu(ratio, 2)}; G = ${formatRu(massFlowKgS, 3)} кг/с; ρ_нар = ${formatRu(rhoAmb, 3)} кг/м³`,
    result: formatRu(compensationM3h, 0),
    unit: "м³/ч",
  });
  checks.push({
    code: "COMPENSATION",
    title: "Компенсационный приток",
    ok: ratio >= 0.7 - 1e-9 && ratio <= 1 + 1e-9,
    message: `Принято ${formatRu(ratio * 100, 0)} % от расхода дыма (${formatRu(compensationM3h, 0)} м³/ч); рекомендуется 70…100 %`,
  });
  checks.push({
    code: "IMBALANCE",
    title: "Отрицательный дисбаланс",
    ok: imbalancePercent <= NEGATIVE_IMBALANCE_MAX_PERCENT + 1e-9,
    message: `${formatRu(imbalancePercent, 0)} % (допустимо не более ${NEGATIVE_IMBALANCE_MAX_PERCENT} %)`,
  });

  const networkLossPa = Math.max(0, input.networkLossPa ?? 0);
  const fanReservePercent = Math.max(0, input.fanReservePercent ?? 15);
  const shaftHeightM = Math.max(0, input.shaftHeightM ?? 0);
  let shaftLossPa = 0;
  if (shaftHeightM > 0) {
    const shaftCalc = calcShaftLoss({
      heightM: shaftHeightM,
      areaM2: shaftAreaM2,
      flowM3h: fanVolumeFlowM3h,
      tempC: fanTempC,
      roughnessM: input.shaftRoughnessM ?? 0.00015,
      localZeta: input.shaftLocalZeta ?? 1.5,
    });
    if (shaftCalc.ok && shaftCalc.value) {
      shaftLossPa = shaftCalc.value.totalPa;
      steps.push({
        formula: "Δp_шахты = λ·(H/d_экв)·ρv²/2 + Σζ·ρv²/2",
        substitution: `H = ${formatRu(shaftHeightM, 1)} м; F_ш = ${formatRu(shaftAreaM2, 3)} м²; v = ${formatRu(shaftCalc.value.velocityMs, 2)} м/с; ρ = ${formatRu(shaftCalc.value.densityKgM3, 3)} кг/м³`,
        result: formatRu(shaftLossPa, 1),
        unit: "Па",
      });
      checks.push({
        code: "SHAFT_AERODYNAMICS",
        title: "Аэродинамика шахты дымоудаления",
        ok: true,
        message: `Потери в шахте высотой ${formatRu(shaftHeightM, 1)} м: ${formatRu(shaftLossPa, 0)} Па (трение ${formatRu(shaftCalc.value.frictionPa, 0)} Па, местные ${formatRu(shaftCalc.value.localPa, 0)} Па).`,
      });
    }
  }
  const requiredPressurePa = (networkLossPa + shaftLossPa) * (1 + fanReservePercent / 100);
  steps.push({
    formula: "p_тр = (Δp_сети + Δp_шахты) · (1 + запас / 100)",
    substitution: `(${formatRu(networkLossPa, 0)} + ${formatRu(shaftLossPa, 0)}) Па · (1 + ${formatRu(fanReservePercent, 0)} / 100)`,
    result: formatRu(requiredPressurePa, 1),
    unit: "Па",
  });

  const fanTempOk = fanTempC <= 600 + 1e-6;
  checks.push({
    code: "FAN_TEMP",
    title: "Температура среды у вентилятора",
    ok: fanTempOk,
    message:
      fanTempC <= 400
        ? `${formatRu(fanTempC, 0)} °C — достаточно исполнения F400 (400 °C); допустимо F600`
        : fanTempC <= 600
          ? `${formatRu(fanTempC, 0)} °C — требуется исполнение F600 (600 °C)`
          : `${formatRu(fanTempC, 0)} °C — выше 600 °C, требуется специальное исполнение и проверка`,
  });
  checks.push({
    code: "DOOR_PRESSURE",
    title: "Перепад давления на дверях эвакуации",
    ok: true,
    message: `Не более ${DOOR_PRESSURE_MAX_PA} Па на закрытых дверях эвакуационных выходов (СП 7.13130.2013, пп. 7.4, 7.16) — проверяется совместно с подпором (фаза 7)`,
  });

  const result: SmokeResult = {
    scenario,
    fireHeatKw,
    convectiveKw,
    massFlowKgS,
    smokeTempC,
    smokeTempK,
    densityKgM3,
    volumeFlowM3h,
    flameHeightM: flameHeightMValue,
    plumeBranch,
    calculationMethod,
    parkingMethod: scenario === "parking" ? parkingMethod : undefined,
    parkingStorage: scenario === "parking" ? parkingStorage : undefined,
    parkingFirePowerKw: parkingFirePowerKwResult,
    parkingTierFactor: parkingTierFactorResult,
    smokeLayerThicknessM,
    requiredEvacuationHeightM,
    evacuationSmokeFreeOk,
    fireSources: fireSourcesResult,
    minFireSourceSpacingM,
    firePlumeModeUsed,
    recommendedInlets,
    valveCount,
    valveAreaM2,
    totalValveAreaM2,
    valveVelocityMs,
    requiredValveAreaM2,
    requiredValveCount,
    leaksValveKgS,
    leaksShaftKgS,
    leaksTotalKgS,
    fanMassFlowKgS,
    fanTempC,
    fanTempK,
    fanDensityKgM3,
    fanVolumeFlowM3h,
    shaftAreaM2,
    shaftVelocityMs: shaftMaxVelocity,
    shaftLossPa,
    compensationMassKgS,
    compensationM3h,
    compensationRatio: ratio,
    networkLossPa,
    fanReservePercent,
    requiredPressurePa,
    checks,
    steps,
    warnings,
  };

  return success(result, "кг/с", steps, {
    warnings,
    applicability: [
      "Расчёт — проектная оценка: нормативные пределы (дымовая зона ≤ 3000 м², 500 м² на дымоприёмник, шаг 45/30/20 м, дисбаланс ≤ 30 %, перепад на дверях эвакуации ≤ 150 Па, исполнения вентиляторов) приняты по СП 7.13130.2013 (с изм. № 1–3); методики сверены с МР к СП 7.13130.2013 (МД 137-13, 2013): формулы (3), (7), (8), (17), высота факела и коэффициент α(T).",
      "Для закрытых надземных и подземных автостоянок применяется отдельный вариант по методике ВНИИПО (МР к СП 7.13130.2013, п. 3.1.2): зависимость (8), Q_f до 5,0 МВт для манежного паркинга, для двух-/трёхъярусного механизированного хранения — 2·Q_f / 3·Q_f; нижняя граница дымового слоя принимается не ниже верха дверных проёмов эвакуационных выходов (и верха автомобилей верхнего яруса). Вариант расчёта паркинга по кратности 6 1/ч сохранён как отдельный.",
      "Многоочаговый сценарий — оценочная модель: отдельной методики в МР нет; расход дыма определяется суммированием независимых колонок (7)/(8) или объединением в один факел с суммарной Q_к; порог слияния 2·z — геометрическое допущение. Проверка незадымления путей эвакуации выполняется по положению нижней границы дымового слоя относительно принятой высоты путей эвакуации; время эвакуации и динамика опускания слоя не моделируются.",
      "Формула конвективной колонки применима при высоте незадымляемой зоны выше факела (z_l < z); при заходе факела в дымовой слой используется формула (8) МР. Формулы (9) для пожара под галереей атриума, (16) для температуры в коридоре и (18) для вестибюлей и моллов не реализованы.",
      "Температура дымового слоя определяется по упрощённому стационарному тепловому балансу с коэффициентом теплоотдачи α(T) по МР; полная формула (4) МР (с периметром слоя и экспоненциальным членом) не реализована — для ответственных объектов уточнить расчётом по полной методике.",
      "Коэффициенты η = 0,9, r = 0,7 и площадь очага F = 2 м² — принятые допущения (МР их не задаёт), редактируются; Q_н = 13,8 МДж/кг и ψ_уд = 0,0145 кг/(м²·с) — прил. 1 МР, «мебель + бытовые изделия».",
    ],
  });
}
