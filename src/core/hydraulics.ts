/**
 * Гидравлический расчёт водяной сети тепло-/холодоснабжения и подбор насосов (фаза 11).
 * Двухтрубная система: магистраль (подача + обратка) и ветви к потребителям (фанкойлы, чиллеры).
 * Чистые функции без React, DOM и БД; свойства воды и пределы — справочные.
 */

import { altshulLambda } from "./aerodynamics";
import type { CatalogItemMeta, CatalogRef } from "./catalogRef";
import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";
import {
  getPipeMaterial,
  HYDRAULICS_SOURCE,
  PIPE_VELOCITY_LIMITS,
  WATER_PROPERTIES,
  type PipeMaterialId,
} from "../norms/hydraulics";

const G = 9.81;

export interface HydraulicCheck {
  code: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface HydraulicBranchInput {
  name: string;
  /** Тепловая/холодная нагрузка ветви, кВт. */
  loadKw: number;
  lengthM: number;
  diameterMm?: number;
  fittingsZeta?: number;
  terminalLossKPa?: number;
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
  /** Индивидуальные ветви (если не заданы — создаются одинаковые по branchCount). */
  branches?: HydraulicBranchInput[];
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
  totalBranchLossPa: number;
  balancingValvePressurePa: number;
  balancingKvRequired: number | null;
  notes: string[];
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

export function calcHydraulics(input: HydraulicInput): CalcResult<HydraulicResult> {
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
  const chillerLossPa = Math.max(0, input.chillerLossKPa ?? 0) * 1000;

  interface TempBranch extends HydraulicBranchResult {
    fullPathPa: number;
  }
  const tempBranches: TempBranch[] = branchesInput.map((b) => {
    const d = b.diameterMm ?? input.branchDiameterMm ?? input.mainDiameterMm;
    const flow = waterFlowM3h(b.loadKw, input.deltaTK);
    const loss = calcPipeLoss(flow, d, b.lengthM, roughnessMm, b.fittingsZeta ?? 0);
    const limit = PIPE_VELOCITY_LIMITS.branchMs;
    const velocityOk = loss.velocityMs <= limit + 1e-6;
    const terminalLossPa = Math.max(0, b.terminalLossKPa ?? input.terminalLossKPa) * 1000;
    const branchPipeLossPa = 2 * loss.pipeLossPa;
    const totalBranchLossPa = branchPipeLossPa + terminalLossPa;
    const fullPathPa = mainPipeLossPa + totalBranchLossPa + chillerLossPa;
    const notes: string[] = [];
    if (!velocityOk) notes.push(`Скорость ${formatRu(loss.velocityMs, 2)} м/с выше рекомендуемой ${formatRu(limit, 1)} м/с.`);
    return {
      name: b.name,
      loadKw: b.loadKw,
      flowM3h: flow,
      diameterMm: d,
      velocityMs: loss.velocityMs,
      velocityLimitMs: limit,
      velocityOk,
      reynolds: loss.reynolds,
      lambda: loss.lambda,
      branchPipeLossPa,
      terminalLossPa,
      totalBranchLossPa,
      balancingValvePressurePa: 0,
      balancingKvRequired: null,
      notes,
      fullPathPa,
    };
  });

  let worst = tempBranches[0]!;
  for (const b of tempBranches) if (b.fullPathPa > worst.fullPathPa) worst = b;
  const worstPathPa = worst.fullPathPa;

  for (const b of tempBranches) {
    const dpValve = Math.max(0, worstPathPa - b.fullPathPa);
    b.balancingValvePressurePa = dpValve;
    b.balancingKvRequired = dpValve > 1 && b.flowM3h > 0 ? b.flowM3h / Math.sqrt(dpValve / 1e5) : null;
    if (b.balancingKvRequired !== null) {
      b.notes.push(
        `Требуется балансировочный клапан: Δp ${formatRu(dpValve, 0)} Па, Kv ≥ ${formatRu(b.balancingKvRequired, 2)} м³/ч.`,
      );
    }
  }

  const reserve = Math.max(0, input.reservePercent);
  const requiredPumpHeadPa = worstPathPa * (1 + reserve / 100);
  const systemHeadAtDesignM = worstPathPa / (WATER_PROPERTIES.densityKgM3 * G);
  const requiredPumpHeadM = requiredPumpHeadPa / (WATER_PROPERTIES.densityKgM3 * G);
  const requiredPumpFlowM3h = totalFlowM3h;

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
      ok: tempBranches.every((b) => b.velocityOk),
      message: tempBranches.every((b) => b.velocityOk)
        ? "Скорости в ветвях в рекомендуемых пределах."
        : tempBranches
            .filter((b) => !b.velocityOk)
            .map((b) => `${b.name}: ${formatRu(b.velocityMs, 2)} м/с`)
            .join("; "),
    },
    {
      code: "PUMP_HEAD",
      title: "Требуемый напор насоса",
      ok: requiredPumpHeadM > 0 ? requiredPumpHeadM <= 80 : true,
      message: `Требуется ${formatRu(requiredPumpHeadPa, 0)} Па (${formatRu(requiredPumpHeadM, 2)} м вод. ст.) при расходе ${formatRu(requiredPumpFlowM3h, 2)} м³/ч; при напоре более 80 м рассмотреть насосы в каскаде.`,
    },
    {
      code: "BALANCING",
      title: "Гидравлическая убалансировка ветвей",
      ok: true,
      message:
        tempBranches.some((b) => b.balancingKvRequired !== null)
          ? `Неувязанные ветви: ${tempBranches
              .filter((b) => b.balancingKvRequired !== null)
              .map((b) => `${b.name} (Kv ≥ ${formatRu(b.balancingKvRequired ?? 0, 2)})`)
              .join("; ")}`
          : "Потери ветвей одинаковы — балансировочные клапаны не требуются (или ветви симметричны).",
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
      formula: "Δp_ветви = 2·(Δp_тр + Δp_м) + Δp_потребителя + Δp_магистрали + Δp_чиллера",
      substitution: `худшая ветвь «${worst.name}»; магистраль ${formatRu(mainPipeLossPa, 0)} Па; потребитель ${formatRu(worst.terminalLossPa, 0)} Па; чиллер ${formatRu(chillerLossPa, 0)} Па`,
      result: formatRu(worstPathPa, 0),
      unit: "Па",
    },
    {
      formula: "Kv = G / √(Δp / 1 бар)",
      substitution: `ветви с избытком напора: ${tempBranches.filter((b) => b.balancingKvRequired !== null).length}`,
      result: tempBranches
        .filter((b) => b.balancingKvRequired !== null)
        .map((b) => `${b.name}: ${formatRu(b.balancingKvRequired ?? 0, 2)}`)
        .join("; ") || "—",
      unit: "м³/ч",
    },
    {
      formula: "H_насоса = Δp_худш / (ρ·g) · (1 + запас/100)",
      substitution: `${formatRu(worstPathPa, 0)} Па / (${formatRu(WATER_PROPERTIES.densityKgM3, 0)} · 9,81) · (1 + ${formatRu(reserve, 0)} / 100)`,
      result: formatRu(requiredPumpHeadM, 2),
      unit: "м вод. ст.",
    },
  ];

  const warnings: string[] = [
    "Гидравлический расчёт — оценочный: местные сопротивления заданы суммарным коэффициентом Σζ, свойства воды приняты при 20 °C, потери в арматуре и балансировка уточняются по каталогу арматуры.",
    "Схема принята двухтрубной с симметричной магистралью; для сложных кольцевых схем требуется расчёт по узлам.",
  ];

  const branches: HydraulicBranchResult[] = tempBranches.map((b) => {
    const { fullPathPa: _fullPath, ...rest } = b;
    void _fullPath;
    return rest;
  });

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
    worstBranchName: worst.name,
    worstPathPa,
    chillerLossPa,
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
}

export interface PumpCandidateResult {
  item: PumpCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  workingQ_M3h: number | null;
  workingH_M: number | null;
  headAtDesignM: number | null;
  headMarginPercent: number | null;
  requiredMotorKw: number | null;
  motorOk: boolean;
  steps: CalcStep[];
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
  const requiredFlow = Math.max(0, opts.requiredFlowM3h);
  const requiredHead = Math.max(0, opts.requiredHeadM);
  const systemHead = opts.systemHeadM ?? requiredHead;
  const motorReserve = opts.motorReserve ?? 1.15;
  const minEfficiency = opts.minEfficiency ?? 0.3;
  const fluidTempC = opts.fluidTempC ?? 70;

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

  const efficiency = item.efficiency > 0 ? item.efficiency : 0;
  if (efficiency < minEfficiency) {
    issues.push(`КПД насоса ${formatRu(efficiency * 100, 0)} % ниже требуемого ${formatRu(minEfficiency * 100, 0)} %.`);
  }
  if (item.maxTempC !== undefined && fluidTempC > item.maxTempC) {
    issues.push(`Температура среды ${formatRu(fluidTempC, 0)} °C выше допустимой ${formatRu(item.maxTempC, 0)} °C.`);
  }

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

  return {
    item,
    ok: issues.length === 0,
    issues,
    warnings,
    workingQ_M3h: workingQ,
    workingH_M: workingH,
    headAtDesignM: headAtDesign,
    headMarginPercent,
    requiredMotorKw,
    motorOk,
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
