/**
 * Гидравлический расчёт водяной сети тепло-/холодоснабжения и подбор насосов (фаза 11, уточнение).
 * Двухтрубная система: магистраль (подача + обратка), ветви и кольца к потребителям (фанкойлы, чиллеры).
 * Характеристики арматуры (Kv, настройка) и насосов (Q–H, NPSHr) принимаются из каталогов.
 * Чистые функции без React, DOM и БД; свойства воды и пределы — справочные.
 */

import { altshulLambda } from "./aerodynamics";
import type { CatalogItemMeta, CatalogRef } from "./catalogRef";
import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";
import {
  getPipeMaterial,
  HYDRAULICS_SOURCE,
  NPSH_DEFAULTS,
  PIPE_VELOCITY_LIMITS,
  RING_BALANCING_LIMITS,
  VALVE_AUTHORITY_LIMITS,
  WATER_PROPERTIES,
  WATER_VAPOR_ANTOINE,
  type PipeMaterialId,
} from "../norms/hydraulics";

const G = 9.81;

export interface HydraulicCheck {
  code: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface ValveSettingPoint {
  setting: number;
  kvM3h: number;
}

/** Клапан (арматура) из каталога с гидравлической характеристикой. */
export interface HydraulicValveCandidate extends CatalogItemMeta {
  id: string;
  brand: string;
  model: string;
  name: string;
  valveType: "balancingValve" | "controlValve";
  diameterMm?: number;
  /** Kvs — максимальная пропускная способность, м³/ч. */
  kvM3h: number;
  /** Табличная характеристика Kv по настройке (для балансировочных клапанов). */
  settingCurve?: ValveSettingPoint[];
  settingUnit?: string;
  pressureDropPa?: number;
  maxVelocityMs?: number;
  actuator?: string;
  source: string;
  date: string;
  demo?: boolean;
  catalogName?: string;
  catalogRef?: CatalogRef;
}

export interface HydraulicValveOptions {
  /** Балансировочные клапаны из каталогов. */
  balancingValves?: HydraulicValveCandidate[];
  /** Регулирующие клапаны из каталогов. */
  controlValves?: HydraulicValveCandidate[];
  /** Автоматически подбирать клапаны из переданных каталогов (по умолчанию да). */
  autoSelectValves?: boolean;
  autoSelectControlValves?: boolean;
  autoSelectBalancingValves?: boolean;
}

export interface HydraulicEquipmentInput {
  name: string;
  /** Расположение: общий контур (чиллер, фильтр, теплообменник) или ветвь. */
  location?: "common" | "branch";
  branchName?: string;
  pressureDropKPa: number;
}

export interface HydraulicEquipmentLossResult {
  name: string;
  scope: "common" | "branch";
  branchName?: string;
  pressurePa: number;
}

export interface HydraulicValveResult {
  valve: HydraulicValveCandidate;
  /** Требуемый Kv (для балансировочного клапана). */
  kvRequiredM3h: number | null;
  /** Фактические потери давления клапана при расчётном расходе, Па. */
  pressurePa: number;
  /** Потери давления полностью открытого клапана при расчётном расходе, Па. */
  openPressurePa: number;
  /** Авторитет клапана: Δp_кл / (Δp_кл + Δp_регулируемого контура). */
  authority: number | null;
  /** Требуемая настройка в единицах каталога. */
  setting: number | null;
  settingUnit: string;
  /** Требуемая настройка в процентах хода. */
  settingPercent: number | null;
  ok: boolean;
  issues: string[];
  notes: string[];
}

export interface HydraulicBranchInput {
  name: string;
  /** Тепловая/холодная нагрузка ветви, кВт. */
  loadKw: number;
  lengthM: number;
  diameterMm?: number;
  fittingsZeta?: number;
  terminalLossKPa?: number;
  /** Дополнительные потери оборудования ветви (кроме потребителя), кПа. */
  equipmentLossKPa?: number;
  /** Регулирующий клапан из каталога (если не задан и передан каталог — подбирается). */
  controlValve?: HydraulicValveCandidate;
  /** Балансировочный клапан из каталога (если не задан и передан каталог — подбирается). */
  balancingValve?: HydraulicValveCandidate;
  /** Идентификатор кольца/группы параллельных ветвей. */
  ringId?: string;
}

export interface HydraulicInput {
  systemCode: string;
  name: string;
  mode: "cooling" | "heating";
  totalLoadKw: number;
  deltaTK: number;
  materialId: PipeMaterialId;
  mainLengthM: number;
  mainDiameterMm: number;
  mainFittingsZeta?: number;
  branchCount?: number;
  branchLengthM?: number;
  branchDiameterMm?: number;
  branchFittingsZeta?: number;
  terminalLossKPa: number;
  chillerLossKPa?: number;
  reservePercent: number;
  /** Дополнительные потери в оборудовании общие или по ветви. */
  equipment?: HydraulicEquipmentInput[];
  /** Индивидуальные ветви (если не заданы — создаются одинаковые по branchCount). */
  branches?: HydraulicBranchInput[];
  /** Температура воды для свойств и проверки кавитации, °C. */
  fluidTempC?: number;
  /** Абсолютное давление на всасывании (в приёмном сосуде), кПа. */
  suctionPressureKPa?: number;
  /** Геометрический подпор на всасывании (уровень над насосом), м. */
  suctionStaticHeadM?: number;
  /** Потери во всасывающей линии, кПа. */
  suctionLossKPa?: number;
  /** Требуемый запас NPSH сверх NPSHr, м. */
  npshMarginM?: number;
  /** Минимальный авторитет регулирующего клапана (справочно). */
  controlValveAuthorityMin?: number;
  /** Допустимая невязка увязки ветвей/колец, % (справочно). */
  ringTolerancePercent?: number;
}

export interface HydraulicBranchResult {
  name: string;
  loadKw: number;
  flowM3h: number;
  diameterMm: number;
  velocityMs: number;
  velocityLimitMs: number;
  velocityOk: boolean;
  reynolds: number;
  lambda: number;
  branchPipeLossPa: number;
  terminalLossPa: number;
  /** Дополнительные потери оборудования ветви, Па. */
  equipmentLossPa?: number;
  /** Суммарные потери ветви без балансировочного клапана (трубы + потребитель + оборудование + регулирующий клапан), Па. */
  totalBranchLossPa: number;
  /** Фактические потери балансировочного клапана (или требуемый перепад для него), Па. */
  balancingValvePressurePa: number;
  balancingKvRequired: number | null;
  /** Регулирующий клапан ветви с расчётом авторитета. */
  controlValve?: HydraulicValveResult | null;
  /** Балансировочный клапан ветви с настройкой и авторитетом. */
  balancingValve?: HydraulicValveResult | null;
  /** Остаточная невязка ветви после настройки клапана, %. */
  balancingResidualPercent?: number | null;
  balancingOk?: boolean;
  ringId?: string;
  notes: string[];
}

export interface HydraulicRingBranchResult {
  branchName: string;
  designFlowM3h: number;
  naturalFlowM3h: number;
  mismatchPercent: number;
  finalMismatchPercent: number;
  balancingKvRequired: number | null;
}

export interface HydraulicRingResult {
  ringId: string;
  branchNames: string[];
  totalDesignFlowM3h: number;
  totalNaturalFlowM3h: number;
  maxNaturalMismatchPercent: number;
  maxFinalMismatchPercent: number;
  ok: boolean;
  branches: HydraulicRingBranchResult[];
}

export interface HydraulicResult {
  mode: "cooling" | "heating";
  totalLoadKw: number;
  totalFlowM3h: number;
  deltaTK: number;
  densityKgM3: number;
  specificHeatKJkgK: number;
  materialLabel: string;
  main: {
    diameterMm: number;
    lengthM: number;
    flowM3h: number;
    velocityMs: number;
    velocityLimitMs: number;
    velocityOk: boolean;
    reynolds: number;
    lambda: number;
    frictionPaPerM: number;
    localPa: number;
    pipeLossPa: number;
  };
  branches: HydraulicBranchResult[];
  worstBranchName: string;
  worstPathPa: number;
  chillerLossPa: number;
  /** Потери в общем оборудовании (чиллер + общие потребители), Па. */
  commonEquipmentLossPa?: number;
  /** Учтённые потери в оборудовании (общие и по ветвям), Па. */
  equipmentLosses?: HydraulicEquipmentLossResult[];
  /** Увязка колец (групп параллельных ветвей). */
  rings?: HydraulicRingResult[];
  controlValveAuthorityMin?: number;
  ringTolerancePercent?: number;
  requiredPumpFlowM3h: number;
  requiredPumpHeadPa: number;
  requiredPumpHeadM: number;
  systemHeadAtDesignM: number;
  reservePercent: number;
  checks: HydraulicCheck[];
  steps: CalcStep[];
  warnings: string[];
}

/** Расход воды по нагрузке и перепаду температур: G = 3,6·Q / (c·ΔT). */
export function waterFlowM3h(loadKw: number, deltaTK: number): number {
  if (!(loadKw > 0) || !(deltaTK > 0)) return 0;
  return (loadKw * 3.6) / (WATER_PROPERTIES.specificHeatKJkgK * deltaTK);
}

/** Давление насыщенных паров воды, кПа (коэффициенты Антуана, 1…100 °C; справочно). */
export function waterVaporPressureKPa(tempC: number): number {
  const t = Math.min(WATER_VAPOR_ANTOINE.tMaxC, Math.max(WATER_VAPOR_ANTOINE.tMinC, tempC));
  const mmhg = 10 ** (WATER_VAPOR_ANTOINE.a - WATER_VAPOR_ANTOINE.b / (WATER_VAPOR_ANTOINE.c + t));
  return mmhg * 0.133322368;
}

/** Потери давления клапана по Kv: Δp = (G/Kv)²·1 бар, Па. */
export function valvePressureDropPa(flowM3h: number, kvM3h: number): number {
  if (!(flowM3h > 0) || !(kvM3h > 0)) return 0;
  return (flowM3h / kvM3h) ** 2 * 1e5;
}

interface ValveEvaluation {
  result: HydraulicValveResult;
  actualPressurePa: number;
}

function evaluateBalancingValve(
  valve: HydraulicValveCandidate,
  flowM3h: number,
  requiredKv: number | null,
  fixedBranchLossPa: number,
  branchDiameterMm?: number,
): ValveEvaluation {
  const issues: string[] = [];
  const notes: string[] = [];
  const openPressurePa = valvePressureDropPa(flowM3h, valve.kvM3h);
  const maxKv = valve.kvM3h;
  const curve = (valve.settingCurve ?? [])
    .filter((p) => Number.isFinite(p.setting) && Number.isFinite(p.kvM3h) && p.setting >= 0 && p.kvM3h >= 0)
    .slice()
    .sort((a, b) => a.setting - b.setting);

  if (branchDiameterMm !== undefined && valve.diameterMm !== undefined && Math.abs(valve.diameterMm - branchDiameterMm) > 0.5) {
    notes.push(`Диаметр клапана Ду${valve.diameterMm} отличается от диаметра ветви ${branchDiameterMm} мм — проверить переход.`);
  }

  let setting: number | null = null;
  let settingUnit = valve.settingUnit ?? "%";
  let settingPercent: number | null = null;
  let actualKv = maxKv;
  let ok = true;

  if (requiredKv !== null && requiredKv > 0 && flowM3h > 0) {
    if (requiredKv > maxKv + 1e-6) {
      ok = false;
      issues.push(`Требуемый Kv ${formatRu(requiredKv, 2)} м³/ч больше Kvs клапана ${formatRu(maxKv, 2)} м³/ч.`);
      actualKv = maxKv;
      if (curve.length >= 2) {
        setting = curve[curve.length - 1]!.setting;
      } else {
        setting = 100;
        settingUnit = "%";
      }
      settingPercent = 100;
    } else if (curve.length >= 2) {
      const maxSetting = curve[curve.length - 1]!.setting;
      const minSetting = curve[0]!.setting;
      const span = maxSetting - minSetting;
      settingUnit = valve.settingUnit ?? "ед.";
      const minKv = curve[0]!.kvM3h;
      if (minKv > 0 && requiredKv < minKv - 1e-6) {
        ok = false;
        issues.push(`Требуемая настройка ниже минимальной: Kv ${formatRu(requiredKv, 2)} < ${formatRu(minKv, 2)} м³/ч.`);
        setting = minSetting;
        actualKv = minKv;
      } else {
        let found = false;
        for (let i = 0; i < curve.length - 1; i++) {
          const a = curve[i]!;
          const b = curve[i + 1]!;
          const lo = Math.min(a.kvM3h, b.kvM3h);
          const hi = Math.max(a.kvM3h, b.kvM3h);
          if (requiredKv >= lo - 1e-9 && requiredKv <= hi + 1e-9) {
            const dk = b.kvM3h - a.kvM3h;
            const t = Math.abs(dk) > 1e-12 ? (requiredKv - a.kvM3h) / dk : 0;
            setting = a.setting + Math.min(1, Math.max(0, t)) * (b.setting - a.setting);
            actualKv = requiredKv;
            found = true;
            break;
          }
        }
        if (!found) {
          if (requiredKv <= curve[0]!.kvM3h + 1e-9) {
            setting = minSetting;
            actualKv = curve[0]!.kvM3h;
            if (requiredKv < curve[0]!.kvM3h - 1e-6 && curve[0]!.kvM3h > 0) {
              ok = false;
              issues.push(`Требуемая настройка ниже минимальной: Kv ${formatRu(requiredKv, 2)} < ${formatRu(curve[0]!.kvM3h, 2)} м³/ч.`);
            }
          } else {
            setting = maxSetting;
            actualKv = curve[curve.length - 1]!.kvM3h;
            if (actualKv + 1e-6 < requiredKv) {
              ok = false;
              issues.push(`Требуемый Kv ${formatRu(requiredKv, 2)} м³/ч не достигается характеристикой клапана (макс. ${formatRu(actualKv, 2)}).`);
            }
          }
        }
      }
      settingPercent = span > 0 && setting !== null ? ((setting - minSetting) / span) * 100 : null;
    } else {
      // Характеристика настройки не задана — линейная зависимость от Kv (справочное допущение).
      settingUnit = "%";
      setting = maxKv > 0 ? (requiredKv / maxKv) * 100 : 0;
      settingPercent = setting;
      actualKv = requiredKv;
      notes.push("Характеристика настройки в каталоге не задана — принята линейная зависимость Kv от настройки (справочно).");
    }
  } else if (curve.length >= 2) {
    setting = curve[curve.length - 1]!.setting;
    settingUnit = valve.settingUnit ?? "ед.";
    settingPercent = 100;
  }

  const actualPressurePa = flowM3h > 0 && actualKv > 0 ? valvePressureDropPa(flowM3h, actualKv) : 0;
  const pathWithValve = fixedBranchLossPa + actualPressurePa;
  const authority = pathWithValve > 0 ? actualPressurePa / pathWithValve : null;

  return {
    actualPressurePa,
    result: {
      valve,
      kvRequiredM3h: requiredKv,
      pressurePa: actualPressurePa,
      openPressurePa,
      authority,
      setting,
      settingUnit,
      settingPercent,
      ok,
      issues,
      notes,
    },
  };
}

function selectBalancingValve(
  candidates: HydraulicValveCandidate[],
  requiredKv: number,
  branchDiameterMm: number,
): HydraulicValveCandidate | null {
  const poolAll = candidates.filter((c) => c.valveType === "balancingValve" && c.kvM3h > 0);
  if (poolAll.length === 0) return null;
  const sameDiameter = poolAll.filter((c) => c.diameterMm !== undefined && Math.abs(c.diameterMm - branchDiameterMm) <= 0.5);
  const pool = sameDiameter.length > 0 ? sameDiameter : poolAll;
  const sufficient = pool.filter((c) => c.kvM3h + 1e-6 >= requiredKv);
  const pick = (list: HydraulicValveCandidate[]): HydraulicValveCandidate =>
    list.reduce((best, c) => {
      if (c.kvM3h < best.kvM3h - 1e-9) return c;
      if (Math.abs(c.kvM3h - best.kvM3h) <= 1e-9) {
        const cd = c.diameterMm !== undefined ? Math.abs(c.diameterMm - branchDiameterMm) : Number.POSITIVE_INFINITY;
        const bd = best.diameterMm !== undefined ? Math.abs(best.diameterMm - branchDiameterMm) : Number.POSITIVE_INFINITY;
        if (cd < bd) return c;
      }
      return best;
    });
  if (sufficient.length > 0) return pick(sufficient);
  return pool.reduce((best, c) => (c.kvM3h > best.kvM3h ? c : best));
}

function selectControlValve(
  candidates: HydraulicValveCandidate[],
  flowM3h: number,
  circuitLossPa: number,
  minAuthority: number,
  targetAuthority: number,
): HydraulicValveCandidate | null {
  const pool = candidates.filter((c) => c.valveType === "controlValve" && c.kvM3h > 0);
  if (pool.length === 0) return null;
  const scored = pool.map((c) => {
    const dp = valvePressureDropPa(flowM3h, c.kvM3h);
    const authority = circuitLossPa > 0 ? (dp + circuitLossPa > 0 ? dp / (dp + circuitLossPa) : 0) : dp > 0 ? 1 : 0;
    return { c, authority };
  });
  const aboveMin = scored.filter((s) => s.authority >= minAuthority - 1e-9);
  const list = aboveMin.length > 0 ? aboveMin : scored;
  return list.reduce((best, s) => {
    const d = Math.abs(s.authority - targetAuthority);
    const db = Math.abs(best.authority - targetAuthority);
    if (d < db - 1e-9) return s;
    if (Math.abs(d - db) <= 1e-9 && s.c.kvM3h < best.c.kvM3h) return s;
    return best;
  }).c;
}

interface PipeLoss {
  velocityMs: number;
  reynolds: number;
  lambda: number;
  frictionPaPerM: number;
  frictionPa: number;
  localPa: number;
  pipeLossPa: number;
}

function calcPipeLoss(
  flowM3h: number,
  diameterMm: number,
  lengthM: number,
  roughnessMm: number,
  zeta: number,
): PipeLoss {
  const d = diameterMm / 1000;
  const area = (Math.PI * d * d) / 4;
  const q = Math.max(0, flowM3h) / 3600;
  const v = area > 0 ? q / area : 0;
  const re = (v * d) / WATER_PROPERTIES.kinematicViscosityM2s;
  const lambda = altshulLambda(re, roughnessMm / 1000, d);
  const dynamic = (WATER_PROPERTIES.densityKgM3 * v * v) / 2;
  const frictionPaPerM = lambda * (1 / Math.max(1e-9, d)) * dynamic;
  const frictionPa = frictionPaPerM * Math.max(0, lengthM);
  const localPa = Math.max(0, zeta) * dynamic;
  return { velocityMs: v, reynolds: re, lambda, frictionPaPerM, frictionPa, localPa, pipeLossPa: frictionPa + localPa };
}

interface WorkBranch {
  input: HydraulicBranchInput;
  diameterMm: number;
  flowM3h: number;
  loss: PipeLoss;
  velocityLimitMs: number;
  velocityOk: boolean;
  branchPipeLossPa: number;
  terminalLossPa: number;
  equipmentLossPa: number;
  controlValveResult: HydraulicValveResult | null;
  controlValvePressurePa: number;
  fixedBranchLossPa: number;
  explicitBalancingValve: HydraulicValveCandidate | null;
  explicitOpenPressurePa: number;
  baseBranchLossPa: number;
  balancingValveResult: HydraulicValveResult | null;
  balancingValvePressurePa: number;
  balancingKvRequired: number | null;
  balancingResidualPercent: number | null;
  balancingOk: boolean;
  ringId?: string;
  notes: string[];
}

export function calcHydraulics(
  input: HydraulicInput,
  options?: HydraulicValveOptions,
): CalcResult<HydraulicResult> {
  const bad = (code: string, message: string) => failure<HydraulicResult>(code, message, "м³/ч");

  if (!Number.isFinite(input.totalLoadKw) || input.totalLoadKw < 0) {
    return bad("BAD_LOAD", "Нагрузка должна быть неотрицательным числом, кВт.");
  }
  if (!Number.isFinite(input.deltaTK) || input.deltaTK <= 0) {
    return bad("BAD_DELTA_T", "Перепад температур воды должен быть положительным, К.");
  }
  if (!Number.isFinite(input.mainLengthM) || input.mainLengthM < 0) {
    return bad("BAD_MAIN", "Длина магистрали должна быть неотрицательным числом, м.");
  }
  if (!Number.isFinite(input.mainDiameterMm) || input.mainDiameterMm <= 0) {
    return bad("BAD_MAIN", "Диаметр магистрали должен быть положительным, мм.");
  }
  if (!Number.isFinite(input.terminalLossKPa) || input.terminalLossKPa < 0) {
    return bad("BAD_TERMINAL", "Сопротивление потребителя должно быть неотрицательным, кПа.");
  }
  if (!Number.isFinite(input.reservePercent) || input.reservePercent < 0) {
    return bad("BAD_RESERVE", "Запас по напору должен быть неотрицательным, %.");
  }

  const branchesInput: HydraulicBranchInput[] =
    input.branches && input.branches.length > 0
      ? input.branches
      : Array.from({ length: Math.max(1, Math.round(input.branchCount ?? 1)) }, (_v, i) => ({
          name: `Ветвь ${i + 1}`,
          loadKw: input.totalLoadKw / Math.max(1, Math.round(input.branchCount ?? 1)),
          lengthM: input.branchLengthM ?? 0,
          diameterMm: input.branchDiameterMm,
          fittingsZeta: input.branchFittingsZeta,
          terminalLossKPa: input.terminalLossKPa,
        }));
  for (const b of branchesInput) {
    if (!Number.isFinite(b.loadKw) || b.loadKw < 0) {
      return bad("BAD_BRANCH", `Ветвь «${b.name}»: нагрузка должна быть неотрицательным числом.`);
    }
    if (!Number.isFinite(b.lengthM) || b.lengthM < 0) {
      return bad("BAD_BRANCH", `Ветвь «${b.name}»: длина должна быть неотрицательным числом.`);
    }
    const d = b.diameterMm ?? input.branchDiameterMm ?? input.mainDiameterMm;
    if (!Number.isFinite(d) || d <= 0) {
      return bad("BAD_BRANCH", `Ветвь «${b.name}»: диаметр должен быть положительным, мм.`);
    }
    if (b.equipmentLossKPa !== undefined && (!Number.isFinite(b.equipmentLossKPa) || b.equipmentLossKPa < 0)) {
      return bad("BAD_EQUIPMENT", `Ветвь «${b.name}»: потери оборудования должны быть неотрицательным числом, кПа.`);
    }
    if (b.controlValve && (!Number.isFinite(b.controlValve.kvM3h) || b.controlValve.kvM3h <= 0)) {
      return bad("BAD_VALVE", `Ветвь «${b.name}»: у регулирующего клапана должен быть положительный Kv.`);
    }
    if (b.balancingValve && (!Number.isFinite(b.balancingValve.kvM3h) || b.balancingValve.kvM3h <= 0)) {
      return bad("BAD_VALVE", `Ветвь «${b.name}»: у балансировочного клапана должен быть положительный Kv.`);
    }
  }

  const branchNames = new Set(branchesInput.map((b) => b.name));
  const equipmentLosses: HydraulicEquipmentLossResult[] = [];
  const branchScopedEquipment = new Map<string, { name: string; pressurePa: number }[]>();
  const chillerLossPa = Math.max(0, input.chillerLossKPa ?? 0) * 1000;
  let commonEquipmentLossPa = chillerLossPa;
  if (chillerLossPa > 0) {
    equipmentLosses.push({ name: "Чиллер / теплообменник", scope: "common", pressurePa: chillerLossPa });
  }
  for (const eq of input.equipment ?? []) {
    if (!eq || !Number.isFinite(eq.pressureDropKPa) || eq.pressureDropKPa < 0) {
      return bad("BAD_EQUIPMENT", "Потери в оборудовании должны быть неотрицательным числом, кПа.");
    }
    const name = (eq.name ?? "").trim() || "Оборудование";
    const location = eq.location ?? "common";
    const pressurePa = eq.pressureDropKPa * 1000;
    if (location === "branch") {
      const branchName = (eq.branchName ?? "").trim();
      if (!branchName || !branchNames.has(branchName)) {
        return bad("BAD_EQUIPMENT", `Оборудование «${name}»: не найдена ветвь «${eq.branchName ?? ""}».`);
      }
      const list = branchScopedEquipment.get(branchName) ?? [];
      list.push({ name, pressurePa });
      branchScopedEquipment.set(branchName, list);
      if (pressurePa > 0) equipmentLosses.push({ name, scope: "branch", branchName, pressurePa });
    } else {
      commonEquipmentLossPa += pressurePa;
      if (pressurePa > 0) equipmentLosses.push({ name, scope: "common", pressurePa });
    }
  }

  const material = getPipeMaterial(input.materialId);
  const roughnessMm = material.roughnessMm;
  const totalLoadKw = branchesInput.reduce((s, b) => s + b.loadKw, 0);
  const totalFlowM3h = waterFlowM3h(totalLoadKw, input.deltaTK);
  const mainLoss = calcPipeLoss(
    totalFlowM3h,
    input.mainDiameterMm,
    input.mainLengthM,
    roughnessMm,
    input.mainFittingsZeta ?? 0,
  );
  const mainV = mainLoss.velocityMs;
  const mainVOk = mainV <= PIPE_VELOCITY_LIMITS.mainMs + 1e-6;
  const mainPipeLossPa = 2 * mainLoss.pipeLossPa; // подача + обратка
  const minControlAuthority = input.controlValveAuthorityMin ?? VALVE_AUTHORITY_LIMITS.controlMin;
  const targetControlAuthority = VALVE_AUTHORITY_LIMITS.controlTarget;
  const ringTolerancePercent = input.ringTolerancePercent ?? RING_BALANCING_LIMITS.tolerancePercent;
  const autoControl = options?.autoSelectControlValves ?? options?.autoSelectValves ?? true;
  const autoBalancing = options?.autoSelectBalancingValves ?? options?.autoSelectValves ?? true;

  const workBranches: WorkBranch[] = branchesInput.map((b) => {
    const d = b.diameterMm ?? input.branchDiameterMm ?? input.mainDiameterMm;
    const flow = waterFlowM3h(b.loadKw, input.deltaTK);
    const loss = calcPipeLoss(flow, d, b.lengthM, roughnessMm, b.fittingsZeta ?? 0);
    const limit = PIPE_VELOCITY_LIMITS.branchMs;
    const velocityOk = loss.velocityMs <= limit + 1e-6;
    const terminalLossPa = Math.max(0, b.terminalLossKPa ?? input.terminalLossKPa) * 1000;
    const branchPipeLossPa = 2 * loss.pipeLossPa;
    const extraBranchEquipment = (branchScopedEquipment.get(b.name) ?? []).reduce((s, e) => s + e.pressurePa, 0);
    const branchEquipmentLossPa = Math.max(0, b.equipmentLossKPa ?? 0) * 1000 + extraBranchEquipment;
    if (terminalLossPa > 0) {
      equipmentLosses.push({ name: `Потребитель (${b.name})`, scope: "branch", branchName: b.name, pressurePa: terminalLossPa });
    }
    if (b.equipmentLossKPa !== undefined && b.equipmentLossKPa > 0) {
      equipmentLosses.push({ name: `Оборудование ветви (${b.name})`, scope: "branch", branchName: b.name, pressurePa: b.equipmentLossKPa * 1000 });
    }
    const controlledCircuitPa = branchPipeLossPa + terminalLossPa + branchEquipmentLossPa;
    const notes: string[] = [];
    if (!velocityOk) notes.push(`Скорость ${formatRu(loss.velocityMs, 2)} м/с выше рекомендуемой ${formatRu(limit, 1)} м/с.`);

    let controlValve: HydraulicValveCandidate | null = null;
    if (b.controlValve) {
      controlValve = b.controlValve;
    } else if (autoControl && flow > 0 && (options?.controlValves?.length ?? 0) > 0) {
      controlValve = selectControlValve(
        options!.controlValves!,
        flow,
        controlledCircuitPa,
        minControlAuthority,
        targetControlAuthority,
      );
    }
    let controlValveResult: HydraulicValveResult | null = null;
    let controlValvePressurePa = 0;
    if (controlValve) {
      const dp = valvePressureDropPa(flow, controlValve.kvM3h);
      controlValvePressurePa = dp;
      const authority = controlledCircuitPa > 0 ? (dp + controlledCircuitPa > 0 ? dp / (dp + controlledCircuitPa) : 0) : dp > 0 ? 1 : null;
      const valveIssues: string[] = [];
      const valveNotes: string[] = [];
      if (authority !== null && authority < minControlAuthority - 1e-9) {
        valveIssues.push(
          `Авторитет ${formatRu(authority, 2)} ниже рекомендуемого ${formatRu(minControlAuthority, 2)} (клапан завышен по Kv).`,
        );
        notes.push(`Регулирующий клапан ${controlValve.model}: авторитет ${formatRu(authority, 2)} ниже ${formatRu(minControlAuthority, 2)}.`);
      }
      controlValveResult = {
        valve: controlValve,
        kvRequiredM3h: null,
        pressurePa: dp,
        openPressurePa: dp,
        authority,
        setting: null,
        settingUnit: "",
        settingPercent: null,
        ok: valveIssues.length === 0,
        issues: valveIssues,
        notes: valveNotes,
      };
    }
    const fixedBranchLossPa = branchPipeLossPa + terminalLossPa + branchEquipmentLossPa + controlValvePressurePa;
    const explicitBalancingValve = b.balancingValve ?? null;
    const explicitOpenPressurePa = explicitBalancingValve ? valvePressureDropPa(flow, explicitBalancingValve.kvM3h) : 0;
    const baseBranchLossPa = fixedBranchLossPa + explicitOpenPressurePa;
    const ringId = (b.ringId ?? "").trim() || undefined;
    return {
      input: b,
      diameterMm: d,
      flowM3h: flow,
      loss,
      velocityLimitMs: limit,
      velocityOk,
      branchPipeLossPa,
      terminalLossPa,
      equipmentLossPa: branchEquipmentLossPa,
      controlValveResult,
      controlValvePressurePa,
      fixedBranchLossPa,
      explicitBalancingValve,
      explicitOpenPressurePa,
      baseBranchLossPa,
      balancingValveResult: null,
      balancingValvePressurePa: 0,
      balancingKvRequired: null,
      balancingResidualPercent: null,
      balancingOk: true,
      ringId,
      notes,
    };
  });

  let worst = workBranches[0]!;
  for (const b of workBranches) if (b.baseBranchLossPa > worst.baseBranchLossPa) worst = b;
  const worstBaseBranchLossPa = worst.baseBranchLossPa;
  const worstPathPa = mainPipeLossPa + commonEquipmentLossPa + worstBaseBranchLossPa;
  const warnings: string[] = [];
  let balancingCatalogAvailable = false;
  if (options?.balancingValves && options.balancingValves.length > 0) balancingCatalogAvailable = true;

  for (const b of workBranches) {
    const surplusPa = Math.max(0, worstBaseBranchLossPa - b.baseBranchLossPa);
    if (b.explicitBalancingValve) {
      const requiredTotalValveDp = b.explicitOpenPressurePa + surplusPa;
      const requiredKv =
        b.flowM3h > 0 && requiredTotalValveDp > 0.5
          ? b.flowM3h / Math.sqrt(requiredTotalValveDp / 1e5)
          : b.explicitOpenPressurePa > 0 && b.flowM3h > 0
            ? b.flowM3h / Math.sqrt(b.explicitOpenPressurePa / 1e5)
            : null;
      b.balancingKvRequired = requiredKv;
      const evaluated = evaluateBalancingValve(
        b.explicitBalancingValve,
        b.flowM3h,
        requiredKv,
        b.fixedBranchLossPa,
        b.diameterMm,
      );
      b.balancingValveResult = evaluated.result;
      b.balancingValvePressurePa = evaluated.actualPressurePa;
    } else if (surplusPa > 1 && b.flowM3h > 0) {
      const requiredKv = b.flowM3h / Math.sqrt(surplusPa / 1e5);
      b.balancingKvRequired = requiredKv;
      let selected: HydraulicValveCandidate | null = null;
      if (autoBalancing && (options?.balancingValves?.length ?? 0) > 0) {
        selected = selectBalancingValve(options!.balancingValves!, requiredKv, b.diameterMm);
      }
      if (selected) {
        const evaluated = evaluateBalancingValve(selected, b.flowM3h, requiredKv, b.fixedBranchLossPa, b.diameterMm);
        b.balancingValveResult = evaluated.result;
        b.balancingValvePressurePa = evaluated.actualPressurePa;
      } else {
        b.balancingValvePressurePa = surplusPa;
      }
    } else {
      b.balancingKvRequired = null;
      b.balancingValvePressurePa = 0;
    }

    if (b.balancingValveResult) {
      const finalBranchPath = b.fixedBranchLossPa + b.balancingValvePressurePa;
      const residualPa = finalBranchPath - worstBaseBranchLossPa;
      b.balancingResidualPercent = worstBaseBranchLossPa > 0 ? (residualPa / worstBaseBranchLossPa) * 100 : 0;
      b.balancingOk =
        b.balancingValveResult.ok && Math.abs(b.balancingResidualPercent) <= ringTolerancePercent + 1e-6;
      if (b.balancingKvRequired !== null) {
        b.notes.push(
          b.balancingValveResult.ok
            ? `Балансировочный клапан ${b.balancingValveResult.valve.model}: Kv ≥ ${formatRu(b.balancingKvRequired, 2)} м³/ч, настройка ${formatRu(b.balancingValveResult.setting ?? 0, 2)} ${b.balancingValveResult.settingUnit}.`
            : `Балансировочный клапан ${b.balancingValveResult.valve.model}: ${b.balancingValveResult.issues[0] ?? "не обеспечивает требуемый Kv"}.`,
        );
      }
      for (const note of b.balancingValveResult.notes) b.notes.push(note);
    } else if (b.balancingKvRequired !== null) {
      b.balancingOk = true;
      b.balancingResidualPercent = 0;
      b.notes.push(
        `Требуется балансировочный клапан: Δp ${formatRu(b.balancingValvePressurePa, 0)} Па, Kv ≥ ${formatRu(b.balancingKvRequired, 2)} м³/ч.`,
      );
    } else {
      b.balancingResidualPercent = null;
      b.balancingOk = true;
    }
  }

  // Увязка колец (групп параллельных ветвей) по равенству потерь давления.
  const ringGroups = new Map<string, WorkBranch[]>();
  for (const b of workBranches) {
    if (!b.ringId) continue;
    const list = ringGroups.get(b.ringId) ?? [];
    list.push(b);
    ringGroups.set(b.ringId, list);
  }
  const rings: HydraulicRingResult[] = [];
  for (const [ringId, group] of [...ringGroups.entries()].sort((a, b) => a[0].localeCompare(b[0], "ru"))) {
    const totalDesign = group.reduce((s, b) => s + b.flowM3h, 0);
    const canSolveNatural = totalDesign > 0 && group.every((b) => b.flowM3h > 0 && b.fixedBranchLossPa > 0);
    let naturalFlows: number[];
    if (canSolveNatural) {
      const resistances = group.map((b) => b.fixedBranchLossPa / (b.flowM3h * b.flowM3h));
      const invSqrtSum = resistances.reduce((s, r) => s + 1 / Math.sqrt(Math.max(1e-12, r)), 0);
      naturalFlows = resistances.map((r) => (totalDesign * (1 / Math.sqrt(Math.max(1e-12, r)))) / Math.max(1e-12, invSqrtSum));
    } else {
      naturalFlows = group.map((b) => b.flowM3h);
    }
    const finalPaths = group.map((b) => b.fixedBranchLossPa + b.balancingValvePressurePa);
    const maxFinal = finalPaths.reduce((m, v) => Math.max(m, v), 0);
    const ringBranches: HydraulicRingBranchResult[] = group.map((b, i) => {
      const natural = naturalFlows[i] ?? 0;
      const mismatchPercent = b.flowM3h > 0 ? ((natural - b.flowM3h) / b.flowM3h) * 100 : 0;
      const finalPath = finalPaths[i] ?? 0;
      const finalMismatchPercent = maxFinal > 0 ? ((finalPath - maxFinal) / maxFinal) * 100 : 0;
      return {
        branchName: b.input.name,
        designFlowM3h: b.flowM3h,
        naturalFlowM3h: natural,
        mismatchPercent,
        finalMismatchPercent,
        balancingKvRequired: b.balancingKvRequired,
      };
    });
    const maxNaturalMismatchPercent = ringBranches.reduce((m, b) => Math.max(m, Math.abs(b.mismatchPercent)), 0);
    const maxFinalMismatchPercent = ringBranches.reduce((m, b) => Math.max(m, Math.abs(b.finalMismatchPercent)), 0);
    const hasValveInRing = group.some((b) => b.balancingValveResult !== null);
    const ringOk = !hasValveInRing || maxFinalMismatchPercent <= ringTolerancePercent + 1e-6;
    rings.push({
      ringId,
      branchNames: ringBranches.map((b) => b.branchName),
      totalDesignFlowM3h: totalDesign,
      totalNaturalFlowM3h: naturalFlows.reduce((s, q) => s + q, 0),
      maxNaturalMismatchPercent,
      maxFinalMismatchPercent,
      ok: ringOk,
      branches: ringBranches,
    });
  }

  const reserve = Math.max(0, input.reservePercent);
  const requiredPumpHeadPa = worstPathPa * (1 + reserve / 100);
  const systemHeadAtDesignM = worstPathPa / (WATER_PROPERTIES.densityKgM3 * G);
  const requiredPumpHeadM = requiredPumpHeadPa / (WATER_PROPERTIES.densityKgM3 * G);
  const requiredPumpFlowM3h = totalFlowM3h;

  const controlValveResults = workBranches
    .map((b) => b.controlValveResult)
    .filter((v): v is HydraulicValveResult => v !== null);
  const badControlValves = controlValveResults.filter(
    (v) => !v.ok || v.authority === null || v.authority < minControlAuthority - 1e-9,
  );
  const balancingValveResults = workBranches
    .map((b) => b.balancingValveResult)
    .filter((v): v is HydraulicValveResult => v !== null);
  const balancingProblems: string[] = [];
  for (const b of workBranches) {
    if (b.balancingValveResult && !b.balancingValveResult.ok) {
      for (const issue of b.balancingValveResult.issues) balancingProblems.push(`${b.input.name}: ${issue}`);
    }
    if (b.balancingResidualPercent !== null && Math.abs(b.balancingResidualPercent) > ringTolerancePercent + 1e-6) {
      balancingProblems.push(
        `${b.input.name}: остаточная невязка ${formatRu(b.balancingResidualPercent, 1)} % (допустимо ±${formatRu(ringTolerancePercent, 1)} %).`,
      );
    }
  }
  const branchesNeedingBalancing = workBranches.filter((b) => b.balancingKvRequired !== null);
  const hasBalancingExamples = balancingValveResults.length > 0 || workBranches.some((b) => b.explicitBalancingValve !== null);
  let balancingOk = true;
  let balancingMessage: string;
  if (balancingProblems.length > 0) {
    balancingOk = false;
    balancingMessage = balancingProblems.join("; ");
  } else if (branchesNeedingBalancing.length === 0 && balancingValveResults.length === 0) {
    balancingMessage = "Потери ветвей одинаковы — балансировочные клапаны не требуются (или ветви симметричны).";
  } else if (!hasBalancingExamples) {
    balancingMessage = `Неувязанные ветви: ${branchesNeedingBalancing
      .map((b) => `${b.input.name} (Kv ≥ ${formatRu(b.balancingKvRequired ?? 0, 2)})`)
      .join("; ")}. Каталог балансировочных клапанов не передан — подбор клапана и настройки не выполнялся.`;
  } else {
    const items = workBranches
      .filter((b) => b.balancingValveResult || b.balancingKvRequired !== null)
      .map((b) =>
        b.balancingValveResult
          ? `${b.input.name}: ${b.balancingValveResult.valve.model}, Kv ≥ ${formatRu(b.balancingKvRequired ?? 0, 2)}, настройка ${formatRu(b.balancingValveResult.setting ?? 0, 2)} ${b.balancingValveResult.settingUnit}`
          : `${b.input.name}: требуется Kv ≥ ${formatRu(b.balancingKvRequired ?? 0, 2)}`,
      );
    balancingMessage = items.length > 0 ? `Увязка ветвей: ${items.join("; ")}.` : "Балансировочные клапаны подобраны.";
  }

  const hasValveInRings = workBranches.some((b) => b.ringId && b.balancingValveResult !== null);
  let ringCheckOk = true;
  let ringCheckMessage: string;
  if (rings.length === 0) {
    ringCheckMessage = "Кольца не заданы: ветви рассчитаны как параллельные между магистралью и обратной линией.";
  } else if (!hasValveInRings) {
    ringCheckOk = true;
    ringCheckMessage = `Кольца рассчитаны по равенству потерь: ${rings
      .map((r) => `${r.ringId} — естественная невязка до ${formatRu(r.maxNaturalMismatchPercent, 1)} %`)
      .join("; ")}; подбор клапанов из каталога не выполнялся.`;
  } else {
    const badRings = rings.filter((r) => !r.ok);
    ringCheckOk = badRings.length === 0;
    ringCheckMessage =
      badRings.length === 0
        ? `Кольца увязаны: ${rings.map((r) => `${r.ringId} — невязка после настройки ${formatRu(r.maxFinalMismatchPercent, 1)} %`).join("; ")}.`
        : `Кольца не увязаны: ${badRings
            .map((r) => `${r.ringId} — остаточная невязка ${formatRu(r.maxFinalMismatchPercent, 1)} % (допустимо ${formatRu(ringTolerancePercent, 1)} %)`)
            .join("; ")}.`;
  }

  const checks: HydraulicCheck[] = [
    {
      code: "MAIN_VELOCITY",
      title: "Скорость воды в магистрали",
      ok: mainVOk,
      message: `v = ${formatRu(mainV, 2)} м/с при рекомендуемой не более ${formatRu(PIPE_VELOCITY_LIMITS.mainMs, 1)} м/с (справочно).`,
    },
    {
      code: "BRANCH_VELOCITY",
      title: "Скорость воды в ветвях",
      ok: workBranches.every((b) => b.velocityOk),
      message: workBranches.every((b) => b.velocityOk)
        ? "Скорости в ветвях в рекомендуемых пределах."
        : workBranches
            .filter((b) => !b.velocityOk)
            .map((b) => `${b.input.name}: ${formatRu(b.loss.velocityMs, 2)} м/с`)
            .join("; "),
    },
    {
      code: "PUMP_HEAD",
      title: "Требуемый напор насоса",
      ok: requiredPumpHeadM > 0 ? requiredPumpHeadM <= 80 : true,
      message: `Требуется ${formatRu(requiredPumpHeadPa, 0)} Па (${formatRu(requiredPumpHeadM, 2)} м вод. ст.) при расходе ${formatRu(requiredPumpFlowM3h, 2)} м³/ч; при напоре более 80 м рассмотреть насосы в каскаде.`,
    },
    {
      code: "VALVE_AUTHORITY",
      title: "Авторитет регулирующих клапанов",
      ok: badControlValves.length === 0,
      message:
        controlValveResults.length === 0
          ? `Регулирующие клапаны не заданы — проверка авторитета не выполнялась (справочный минимум ${formatRu(minControlAuthority, 2)}).`
          : badControlValves.length === 0
            ? `Авторитет в пределах: ${controlValveResults
                .map((v) => `${v.valve.model} — ${v.authority !== null ? formatRu(v.authority, 2) : "—"}`)
                .join("; ")} (минимум ${formatRu(minControlAuthority, 2)}, справочно).`
            : `Авторитет ниже рекомендуемого ${formatRu(minControlAuthority, 2)}: ${badControlValves
                .map((v) => `${v.valve.model} — ${v.authority !== null ? formatRu(v.authority, 2) : "—"}`)
                .join("; ")}.`,
    },
    {
      code: "BALANCING",
      title: "Гидравлическая увязка ветвей и настройка клапанов",
      ok: balancingOk,
      message: balancingMessage,
    },
    {
      code: "RING_BALANCING",
      title: "Увязка колец (параллельных ветвей)",
      ok: ringCheckOk,
      message: ringCheckMessage,
    },
  ];

  const steps: CalcStep[] = [
    {
      formula: "G = 3,6 · Q / (c · ΔT)",
      substitution: `Q = ${formatRu(totalLoadKw, 2)} кВт; c = ${formatRu(WATER_PROPERTIES.specificHeatKJkgK, 3)} кДж/(кг·К); ΔT = ${formatRu(input.deltaTK, 1)} К`,
      result: formatRu(totalFlowM3h, 2),
      unit: "м³/ч",
    },
    {
      formula: "v = G / (3600 · F); Re = v·d/ν; λ = 0,11·(k/d + 68/Re)^0,25",
      substitution: `магистраль d = ${formatRu(input.mainDiameterMm, 0)} мм; l = ${formatRu(input.mainLengthM, 1)} м; k = ${formatRu(roughnessMm, 2)} мм`,
      result: `v = ${formatRu(mainV, 2)} м/с; Re = ${formatRu(mainLoss.reynolds, 0)}; λ = ${formatRu(mainLoss.lambda, 4)}`,
      unit: "",
    },
    {
      formula: "Δp_тр = λ·(l/d)·ρv²/2 + Σζ·ρv²/2; Δp_подача+обратка = 2·Δp_тр",
      substitution: `R = ${formatRu(mainLoss.frictionPaPerM, 1)} Па/м; l = ${formatRu(input.mainLengthM, 1)} м; Σζ = ${formatRu(input.mainFittingsZeta ?? 0, 1)}`,
      result: formatRu(mainPipeLossPa, 0),
      unit: "Па",
    },
    {
      formula: "Δp_ветви = 2·(Δp_тр + Δp_м) + Δp_потребителя + Δp_оборудования + Δp_кл + Δp_магистрали + Δp_общего оборудования",
      substitution: `худшая ветвь «${worst.input.name}»; магистраль ${formatRu(mainPipeLossPa, 0)} Па; общее оборудование ${formatRu(commonEquipmentLossPa, 0)} Па; потребитель ${formatRu(worst.terminalLossPa, 0)} Па; ветвь ${formatRu(worst.baseBranchLossPa, 0)} Па`,
      result: formatRu(worstPathPa, 0),
      unit: "Па",
    },
  ];
  if (controlValveResults.length > 0) {
    steps.push({
      formula: "Δp_кл = (G/Kv)²·1 бар; a = Δp_кл/(Δp_кл + Δp_контура)",
      substitution: controlValveResults
        .map((v) => `${v.valve.model}: Kv ${formatRu(v.valve.kvM3h, 2)} м³/ч, Δp ${formatRu(v.pressurePa, 0)} Па`)
        .join("; "),
      result: controlValveResults
        .map((v) => `${v.valve.model}: a = ${v.authority !== null ? formatRu(v.authority, 2) : "—"}`)
        .join("; "),
      unit: "",
    });
  }
  steps.push({
    formula: "Kv = G / √(Δp / 1 бар); настройка — по характеристике Kv каталога",
    substitution: `ветви с избытком напора: ${branchesNeedingBalancing.length}`,
    result:
      branchesNeedingBalancing
        .map((b) => {
          const setting = b.balancingValveResult
            ? `, ${b.balancingValveResult.valve.model}: ${formatRu(b.balancingValveResult.setting ?? 0, 2)} ${b.balancingValveResult.settingUnit}`
            : "";
          return `${b.input.name}: Kv ≥ ${formatRu(b.balancingKvRequired ?? 0, 2)}${setting}`;
        })
        .join("; ") || "—",
    unit: "м³/ч",
  });
  if (rings.length > 0) {
    steps.push({
      formula: "Q_ест,i = Q_Σ·(1/√S_i)/Σ(1/√S_j); S_i = Δp_i/Q_i²; невязка = (Q_ест − Q_расч)/Q_расч·100 %",
      substitution: rings.map((r) => `${r.ringId}: ветви ${r.branchNames.join(", ")}`).join("; "),
      result: rings
        .map((r) => `${r.ringId}: естественная невязка ${formatRu(r.maxNaturalMismatchPercent, 1)} %, после настройки ${formatRu(r.maxFinalMismatchPercent, 1)} %`)
        .join("; "),
      unit: "%",
    });
  }
  steps.push({
    formula: "H_насоса = Δp_худш / (ρ·g) · (1 + запас/100)",
    substitution: `${formatRu(worstPathPa, 0)} Па / (${formatRu(WATER_PROPERTIES.densityKgM3, 0)} · 9,81) · (1 + ${formatRu(reserve, 0)} / 100)`,
    result: formatRu(requiredPumpHeadM, 2),
    unit: "м вод. ст.",
  });

  warnings.push(
    "Гидравлический расчёт — оценочный: местные сопротивления заданы суммарным коэффициентом Σζ, свойства воды приняты при 20 °C; характеристики арматуры и насосов принимаются по каталогам, при отсутствии данных — по справочным допущениям.",
  );
  warnings.push(
    "Схема принята двухтрубной с симметричной магистралью; кольца рассчитываются как параллельные ветви по равенству потерь давления; для сложных многокольцевых схем требуется расчёт по узлам.",
  );
  if (branchesNeedingBalancing.length > 0 && !hasBalancingExamples && !balancingCatalogAvailable) {
    warnings.push("Каталог арматуры не передан — подбор балансировочных клапанов, настройка и авторитет не уточнены по каталогу.");
  }
  for (const b of workBranches) {
    for (const note of b.balancingValveResult?.notes ?? []) {
      const text = `Ветвь «${b.input.name}»: ${note}`;
      if (!warnings.includes(text)) warnings.push(text);
    }
  }

  const branches: HydraulicBranchResult[] = workBranches.map((b) => ({
    name: b.input.name,
    loadKw: b.input.loadKw,
    flowM3h: b.flowM3h,
    diameterMm: b.diameterMm,
    velocityMs: b.loss.velocityMs,
    velocityLimitMs: b.velocityLimitMs,
    velocityOk: b.velocityOk,
    reynolds: b.loss.reynolds,
    lambda: b.loss.lambda,
    branchPipeLossPa: b.branchPipeLossPa,
    terminalLossPa: b.terminalLossPa,
    equipmentLossPa: b.equipmentLossPa,
    totalBranchLossPa: b.fixedBranchLossPa,
    balancingValvePressurePa: b.balancingValvePressurePa,
    balancingKvRequired: b.balancingKvRequired,
    controlValve: b.controlValveResult,
    balancingValve: b.balancingValveResult,
    balancingResidualPercent: b.balancingResidualPercent,
    balancingOk: b.balancingOk,
    ringId: b.ringId,
    notes: b.notes,
  }));

  const value: HydraulicResult = {
    mode: input.mode,
    totalLoadKw,
    totalFlowM3h,
    deltaTK: input.deltaTK,
    densityKgM3: WATER_PROPERTIES.densityKgM3,
    specificHeatKJkgK: WATER_PROPERTIES.specificHeatKJkgK,
    materialLabel: material.label,
    main: {
      diameterMm: input.mainDiameterMm,
      lengthM: input.mainLengthM,
      flowM3h: totalFlowM3h,
      velocityMs: mainV,
      velocityLimitMs: PIPE_VELOCITY_LIMITS.mainMs,
      velocityOk: mainVOk,
      reynolds: mainLoss.reynolds,
      lambda: mainLoss.lambda,
      frictionPaPerM: mainLoss.frictionPaPerM,
      localPa: 2 * mainLoss.localPa,
      pipeLossPa: mainPipeLossPa,
    },
    branches,
    worstBranchName: worst.input.name,
    worstPathPa,
    chillerLossPa,
    commonEquipmentLossPa,
    equipmentLosses,
    rings,
    controlValveAuthorityMin: minControlAuthority,
    ringTolerancePercent,
    requiredPumpFlowM3h,
    requiredPumpHeadPa,
    requiredPumpHeadM,
    systemHeadAtDesignM,
    reservePercent: reserve,
    checks,
    steps,
    warnings,
  };

  return success(value, "м³/ч", steps, {
    refs: [
      { document: "СП 124.13330.2012 (с изм. 1–3)", edition: "2012, изм. 1–3", clause: "гидравлический расчёт тепловых сетей (справочно)", status: "needs_check" },
      { document: "СП 60.13330.2020 (с изм. 1–3)", edition: "2020, изм. 1–3", clause: "водяные системы отопления и холодоснабжения (справочно)", status: "needs_check" },
      { document: "СП 60.13330.2020 (с изм. 1–3)", edition: "2020, изм. 1–3", clause: "подбор насосов, проверка кавитации, регулирующие клапаны (справочно)", status: "needs_check" },
    ],
    warnings: warnings.map((message, i) => ({ code: `HYDRAULICS_WARN_${i + 1}`, message })),
    applicability: [HYDRAULICS_SOURCE],
  });
}

// --- Насосы --------------------------------------------------------------------

export interface PumpCurvePoint {
  qM3h: number;
  hM: number;
}

export interface PumpCandidate extends CatalogItemMeta {
  id: string;
  brand: string;
  model: string;
  name: string;
  pumpType: string;
  flowM3h: number;
  headM: number;
  powerKw: number;
  efficiency: number;
  maxTempC?: number;
  npshRequiredM?: number;
  curve: PumpCurvePoint[];
  massKg?: number;
  priceRub?: number;
  source: string;
  date: string;
  demo?: boolean;
  catalogName?: string;
  catalogRef?: CatalogRef;
}

export interface PumpSelectionOptions {
  requiredFlowM3h: number;
  requiredHeadM: number;
  /** Напор сети при расчётном расходе без запаса (для характеристики сети), м. */
  systemHeadM?: number;
  motorReserve?: number;
  minEfficiency?: number;
  fluidTempC?: number;
  /** Абсолютное давление на всасывании (в приёмном сосуде), кПа. */
  suctionPressureKPa?: number;
  /** Геометрический подпор на всасывании (уровень над насосом), м. */
  suctionStaticHeadM?: number;
  /** Потери во всасывающей линии, кПа. */
  suctionLossKPa?: number;
  /** Требуемый запас NPSH сверх NPSHr, м. */
  npshMarginM?: number;
  /** Готовое значение NPSHa, м (переопределяет расчёт по давлениям). */
  npshAvailableM?: number;
}

export interface PumpCandidateResult {
  item: PumpCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  checks: HydraulicCheck[];
  workingQ_M3h: number | null;
  workingH_M: number | null;
  headAtDesignM: number | null;
  headMarginPercent: number | null;
  requiredMotorKw: number | null;
  motorOk: boolean;
  efficiencyPercent: number;
  npshAvailableM: number | null;
  npshRequiredM: number | null;
  npshMarginM: number | null;
  cavitationOk: boolean;
  cavitationChecked: boolean;
  steps: CalcStep[];
}

/** Располагаемый кавитационный запас NPSHa, м: (p₀ − p_н)/(ρg) + H_ст − Δp_вс/(ρg). */
export function availableNpshM(params: {
  fluidTempC: number;
  suctionPressureKPa?: number;
  suctionStaticHeadM?: number;
  suctionLossKPa?: number;
  densityKgM3?: number;
}): number {
  const p0 = params.suctionPressureKPa ?? NPSH_DEFAULTS.atmosphericPressureKPa;
  const pv = waterVaporPressureKPa(params.fluidTempC);
  const rho = params.densityKgM3 ?? WATER_PROPERTIES.densityKgM3;
  const pressureHead = ((p0 - pv) * 1000) / (rho * G);
  const staticHead = params.suctionStaticHeadM ?? 0;
  const lossHead = ((params.suctionLossKPa ?? 0) * 1000) / (rho * G);
  return pressureHead + staticHead - lossHead;
}

export function sortedPumpCurve(curve: PumpCurvePoint[]): PumpCurvePoint[] {
  return curve
    .filter((p) => Number.isFinite(p.qM3h) && Number.isFinite(p.hM) && p.qM3h >= 0)
    .slice()
    .sort((a, b) => a.qM3h - b.qM3h);
}

export function pumpHeadAt(curve: PumpCurvePoint[], qM3h: number): number | null {
  const c = sortedPumpCurve(curve);
  if (c.length === 0) return null;
  if (qM3h < c[0]!.qM3h - 1e-6 || qM3h > c[c.length - 1]!.qM3h + 1e-6) return null;
  for (let i = 0; i < c.length - 1; i++) {
    const a = c[i]!;
    const b = c[i + 1]!;
    if (qM3h >= a.qM3h && qM3h <= b.qM3h) {
      const dq = b.qM3h - a.qM3h;
      if (dq <= 0) return a.hM;
      const t = (qM3h - a.qM3h) / dq;
      return a.hM + t * (b.hM - a.hM);
    }
  }
  return c[c.length - 1]!.hM;
}

export function pumpSystemHeadAt(qM3h: number, designFlowM3h: number, designHeadM: number): number {
  if (!(designFlowM3h > 0) || !(designHeadM > 0)) return 0;
  const x = qM3h / designFlowM3h;
  return designHeadM * x * x;
}

export function findPumpWorkingPoint(
  curve: PumpCurvePoint[],
  designFlowM3h: number,
  designHeadM: number,
): { qM3h: number; hM: number } | null {
  const c = sortedPumpCurve(curve);
  if (c.length < 2 || !(designFlowM3h > 0) || !(designHeadM > 0)) return null;
  const f = (q: number): number => {
    const h = pumpHeadAt(c, q);
    if (h === null) return NaN;
    return h - pumpSystemHeadAt(q, designFlowM3h, designHeadM);
  };
  const roots: { qM3h: number; hM: number }[] = [];
  for (let i = 0; i < c.length - 1; i++) {
    const a = c[i]!;
    const b = c[i + 1]!;
    if (b.qM3h <= a.qM3h) continue;
    const fa = f(a.qM3h);
    const fb = f(b.qM3h);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    if (Math.abs(fa) < 1e-9 && a.qM3h > 0) {
      const h = pumpHeadAt(c, a.qM3h);
      if (h !== null) roots.push({ qM3h: a.qM3h, hM: h });
      continue;
    }
    if (fa * fb < 0) {
      let lo = a.qM3h;
      let hi = b.qM3h;
      let flo = fa;
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        const fm = f(mid);
        if (Math.abs(hi - lo) < 1e-7) break;
        if ((flo < 0) === (fm < 0)) {
          lo = mid;
          flo = fm;
        } else {
          hi = mid;
        }
      }
      const q = (lo + hi) / 2;
      const h = pumpHeadAt(c, q);
      if (h !== null) roots.push({ qM3h: q, hM: h });
    }
  }
  if (roots.length === 0) return null;
  roots.sort((a, b) => b.qM3h - a.qM3h);
  return roots[0]!;
}

export function evaluatePump(item: PumpCandidate, opts: PumpSelectionOptions): PumpCandidateResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const steps: CalcStep[] = [];
  const checks: HydraulicCheck[] = [];
  const requiredFlow = Math.max(0, opts.requiredFlowM3h);
  const requiredHead = Math.max(0, opts.requiredHeadM);
  const systemHead = opts.systemHeadM ?? requiredHead;
  const motorReserve = opts.motorReserve ?? 1.15;
  const minEfficiency = opts.minEfficiency ?? 0.3;
  const fluidTempC = opts.fluidTempC ?? 70;
  const npshMarginRequired = opts.npshMarginM ?? NPSH_DEFAULTS.safetyMarginM;
  const npshAvailable =
    opts.npshAvailableM ??
    availableNpshM({
      fluidTempC,
      suctionPressureKPa: opts.suctionPressureKPa,
      suctionStaticHeadM: opts.suctionStaticHeadM,
      suctionLossKPa: opts.suctionLossKPa,
    });
  const npshRequired = item.npshRequiredM !== undefined && Number.isFinite(item.npshRequiredM) ? item.npshRequiredM : null;
  const npshMargin = npshRequired !== null ? npshAvailable - npshRequired : null;
  const cavitationOk = npshRequired === null ? true : (npshMargin ?? 0) >= npshMarginRequired - 1e-9;
  const cavitationChecked = npshRequired !== null;

  if (fluidTempC < WATER_VAPOR_ANTOINE.tMinC || fluidTempC > WATER_VAPOR_ANTOINE.tMaxC) {
    warnings.push(
      `Температура воды ${formatRu(fluidTempC, 1)} °C вне диапазона справочной зависимости давления насыщенных паров ${WATER_VAPOR_ANTOINE.tMinC}…${WATER_VAPOR_ANTOINE.tMaxC} °C — значение принято по границе диапазона.`,
    );
  }

  if (requiredFlow <= 0) issues.push("Не задан требуемый расход.");
  if (requiredHead <= 0) issues.push("Не задан требуемый напор.");

  const headAtDesign = requiredFlow > 0 ? pumpHeadAt(item.curve, requiredFlow) : null;
  let headMarginPercent: number | null = null;
  if (requiredFlow > 0 && headAtDesign === null) {
    issues.push(`Расчётный расход ${formatRu(requiredFlow, 2)} м³/ч вне диапазона характеристики насоса.`);
  } else if (headAtDesign !== null && requiredHead > 0) {
    headMarginPercent = ((headAtDesign - requiredHead) / requiredHead) * 100;
    if (headAtDesign + 1e-6 < requiredHead) {
      issues.push(
        `Недостаточный напор при расчётном расходе: ${formatRu(headAtDesign, 2)} м < ${formatRu(requiredHead, 2)} м.`,
      );
    }
  }
  const headOk =
    requiredFlow > 0 &&
    requiredHead > 0 &&
    headAtDesign !== null &&
    headAtDesign + 1e-6 >= requiredHead;
  checks.push({
    code: "PUMP_HEAD",
    title: "Напор при расчётном расходе",
    ok: headOk,
    message:
      headAtDesign !== null
        ? `H(${formatRu(requiredFlow, 2)} м³/ч) = ${formatRu(headAtDesign, 2)} м при требуемом ${formatRu(requiredHead, 2)} м.`
        : "Напор при расчётном расходе не определён.",
  });

  let workingQ: number | null = null;
  let workingH: number | null = null;
  const wp = requiredFlow > 0 ? findPumpWorkingPoint(item.curve, requiredFlow, systemHead) : null;
  if (!wp) {
    issues.push("Рабочая точка не найдена: характеристика насоса не пересекает характеристику сети.");
  } else {
    workingQ = wp.qM3h;
    workingH = wp.hM;
    if (wp.qM3h < requiredFlow - 1e-3) {
      warnings.push(
        `Рабочая точка ${formatRu(wp.qM3h, 2)} м³/ч левее расчётного расхода ${formatRu(requiredFlow, 2)} м³/ч.`,
      );
    }
  }
  checks.push({
    code: "PUMP_WORKING_POINT",
    title: "Рабочая точка на кривой Q–H",
    ok: wp !== null,
    message:
      wp !== null
        ? `Q = ${formatRu(wp.qM3h, 2)} м³/ч; H = ${formatRu(wp.hM, 2)} м.`
        : "Рабочая точка не найдена.",
  });

  const efficiency = item.efficiency > 0 ? item.efficiency : 0;
  if (efficiency < minEfficiency) {
    issues.push(`КПД насоса ${formatRu(efficiency * 100, 0)} % ниже требуемого ${formatRu(minEfficiency * 100, 0)} %.`);
  }
  checks.push({
    code: "PUMP_EFFICIENCY",
    title: "КПД насоса",
    ok: efficiency >= minEfficiency && efficiency > 0,
    message: `η = ${formatRu(efficiency * 100, 0)} % (требуется не менее ${formatRu(minEfficiency * 100, 0)} %).`,
  });
  if (item.maxTempC !== undefined && fluidTempC > item.maxTempC) {
    issues.push(`Температура среды ${formatRu(fluidTempC, 0)} °C выше допустимой ${formatRu(item.maxTempC, 0)} °C.`);
  }
  checks.push({
    code: "PUMP_TEMP",
    title: "Допустимая температура среды",
    ok: item.maxTempC === undefined || fluidTempC <= item.maxTempC,
    message:
      item.maxTempC !== undefined
        ? `t = ${formatRu(fluidTempC, 0)} °C при допустимой до ${formatRu(item.maxTempC, 0)} °C.`
        : `t = ${formatRu(fluidTempC, 0)} °C; ограничение по температуре в каталоге не задано.`,
  });

  if (npshRequired !== null && !cavitationOk) {
    issues.push(
      `Недостаточный кавитационный запас: NPSHa ${formatRu(npshAvailable, 2)} м < NPSHr ${formatRu(npshRequired, 2)} м + запас ${formatRu(npshMarginRequired, 2)} м.`,
    );
  }
  if (npshRequired === null) {
    warnings.push("NPSHr в каталоге не задан — проверка кавитации не выполнялась.");
  }
  checks.push({
    code: "PUMP_NPSH",
    title: "Кавитационный запас (NPSH)",
    ok: cavitationOk,
    message:
      npshRequired !== null
        ? `NPSHa = ${formatRu(npshAvailable, 2)} м; NPSHr = ${formatRu(npshRequired, 2)} м; запас ${formatRu(npshMargin ?? 0, 2)} м (требуется не менее ${formatRu(npshMarginRequired, 2)} м).`
        : `NPSHa = ${formatRu(npshAvailable, 2)} м; NPSHr в каталоге не задан — проверка не выполнялась.`,
  });

  let requiredMotorKw: number | null = null;
  let motorOk = false;
  if (workingQ !== null && workingH !== null && efficiency > 0) {
    const hydraulicKw = ((workingQ / 3600) * (workingH * WATER_PROPERTIES.densityKgM3 * G)) / 1000;
    requiredMotorKw = (hydraulicKw / efficiency) * motorReserve;
    motorOk = requiredMotorKw <= item.powerKw + 1e-9;
    if (!motorOk) {
      issues.push(
        `Недостаточная мощность электродвигателя: требуется ${formatRu(requiredMotorKw, 2)} кВт, по каталогу ${formatRu(item.powerKw, 2)} кВт.`,
      );
    }
    steps.push({
      formula: "N = Q · H · ρ · g / (3600 · η) · k_зап",
      substitution: `${formatRu(workingQ, 2)} м³/ч · ${formatRu(workingH, 2)} м · ${formatRu(WATER_PROPERTIES.densityKgM3, 0)} · 9,81 / (3600 · ${formatRu(efficiency, 3)}) · ${formatRu(motorReserve, 2)}`,
      result: formatRu(requiredMotorKw, 2),
      unit: "кВт",
    });
  }
  checks.push({
    code: "PUMP_MOTOR",
    title: "Мощность электродвигателя",
    ok: motorOk,
    message:
      requiredMotorKw !== null
        ? `Требуется ${formatRu(requiredMotorKw, 2)} кВт при номинале ${formatRu(item.powerKw, 2)} кВт.`
        : "Мощность не определена (нет рабочей точки).",
  });
  if (headAtDesign !== null) {
    steps.push({
      formula: "H(Q_расч) — линейная интерполяция по кривой Q–H каталога",
      substitution: `Q_расч = ${formatRu(requiredFlow, 2)} м³/ч`,
      result: formatRu(headAtDesign, 2),
      unit: "м вод. ст.",
    });
  }
  if (workingQ !== null && workingH !== null) {
    steps.push({
      formula: "Q_раб, H_раб — пересечение H_нас(Q) = H_сети(Q) = H_сист·(Q/Q_расч)²",
      substitution: `H_сист = ${formatRu(systemHead, 2)} м; Q_расч = ${formatRu(requiredFlow, 2)} м³/ч`,
      result: `${formatRu(workingQ, 2)} м³/ч; ${formatRu(workingH, 2)} м`,
      unit: "",
    });
  }
  const vaporPressure = waterVaporPressureKPa(fluidTempC);
  steps.push({
    formula: "NPSHa = (p₀ − p_н)/(ρ·g) + H_ст − Δp_вс/(ρ·g); запас = NPSHa − NPSHr",
    substitution: `p₀ = ${formatRu(opts.suctionPressureKPa ?? NPSH_DEFAULTS.atmosphericPressureKPa, 1)} кПа; p_н = ${formatRu(vaporPressure, 2)} кПа (t = ${formatRu(fluidTempC, 1)} °C); H_ст = ${formatRu(opts.suctionStaticHeadM ?? 0, 2)} м; Δp_вс = ${formatRu(opts.suctionLossKPa ?? 0, 1)} кПа; NPSHr = ${npshRequired !== null ? formatRu(npshRequired, 2) : "не задан"}`,
    result: `NPSHa = ${formatRu(npshAvailable, 2)} м${npshMargin !== null ? `; запас ${formatRu(npshMargin, 2)} м` : ""}`,
    unit: "м",
  });

  return {
    item,
    ok: issues.length === 0,
    issues,
    warnings,
    checks,
    workingQ_M3h: workingQ,
    workingH_M: workingH,
    headAtDesignM: headAtDesign,
    headMarginPercent,
    requiredMotorKw,
    motorOk,
    efficiencyPercent: efficiency * 100,
    npshAvailableM: npshAvailable,
    npshRequiredM: npshRequired,
    npshMarginM: npshMargin,
    cavitationOk,
    cavitationChecked,
    steps,
  };
}

export function selectPumps(candidates: PumpCandidate[], opts: PumpSelectionOptions): PumpCandidateResult[] {
  const results = candidates.map((c) => evaluatePump(c, opts));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    const pa = a.requiredMotorKw ?? Number.POSITIVE_INFINITY;
    const pb = b.requiredMotorKw ?? Number.POSITIVE_INFINITY;
    if (Math.abs(pa - pb) > 1e-6) return pa - pb;
    return a.item.model.localeCompare(b.item.model, "ru", { numeric: true });
  });
  return results;
}
