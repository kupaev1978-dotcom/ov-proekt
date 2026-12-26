/**
 * Подбор оборудования (фаза 5): вентиляторы по кривой Q–H, центральные установки по секциям,
 * решётки и диффузоры. Чистые функции без React/DOM/БД.
 */

import type { CalcStep } from "./result";
import type { CatalogItemMeta, CatalogRef } from "./catalogRef";
import { formatRu } from "./units";

// --- Общие помощники -----------------------------------------------------------

function clampPositive(x: number): number {
  return Number.isFinite(x) && x > 0 ? x : 0;
}

// --- Вентиляторы ---------------------------------------------------------------

export interface FanCurvePoint {
  qM3h: number;
  pPa: number;
  efficiency?: number;
}

export interface FanCandidate extends CatalogItemMeta {
  id: string;
  brand: string;
  model: string;
  name: string;
  fanType: string;
  execution: string;
  flowMinM3h?: number;
  flowMaxM3h: number;
  pressureMaxPa: number;
  efficiencyPeak: number;
  rpm: number;
  motorPowerKw: number;
  voltageV?: number;
  currentA?: number;
  noiseDba: number;
  /** Паспортные октавные уровни звуковой мощности 63…8000 Гц, дБ. */
  soundPowerByOctaveDb?: number[];
  maxTempC: number;
  curve: FanCurvePoint[];
  dimensions?: string;
  massKg?: number;
  priceRub?: number;
  source: string;
  date: string;
  demo?: boolean;
  catalogName?: string;
  catalogRef?: CatalogRef;
}

export interface FanSelectionOptions {
  /** Расчётный расход системы, м³/ч. */
  requiredFlowM3h: number;
  /** Требуемый напор с учётом запаса, Па. */
  requiredPressurePa: number;
  /** Потери системы при расчётном расходе без запаса (для кривой сети), Па. */
  systemPressurePa: number;
  /** Коэффициент запаса мощности двигателя (по умолчанию 1,15). */
  motorReserve?: number;
  /** КПД передачи (по умолчанию 1 — прямая посадка). */
  driveEfficiency?: number;
  minEfficiency?: number;
  maxPowerKw?: number;
  maxNoiseDba?: number;
  allowedExecutions?: string[];
  fanType?: string;
  execution?: string;
  /** Отношение частоты вращения (закон подобия); 1 — номинальная. */
  speedRatio?: number;
}

export interface FanSelectionCandidateResult {
  fan: FanCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  workingQ_M3h: number | null;
  workingP_Pa: number | null;
  workingEfficiency: number | null;
  pressureAtDesignPa: number | null;
  pressureMarginPercent: number | null;
  shaftPowerKw: number | null;
  requiredMotorKw: number | null;
  motorOk: boolean;
  noiseOk: boolean;
  steps: CalcStep[];
}

export function sortedCurve(curve: FanCurvePoint[]): FanCurvePoint[] {
  return curve
    .filter((p) => Number.isFinite(p.qM3h) && Number.isFinite(p.pPa) && p.qM3h >= 0)
    .slice()
    .sort((a, b) => a.qM3h - b.qM3h);
}

/** Давление вентилятора при расходе (линейная интерполяция по точкам каталога). */
export function fanPressureAt(curve: FanCurvePoint[], qM3h: number): number | null {
  const c = sortedCurve(curve);
  if (c.length === 0) return null;
  if (qM3h < c[0]!.qM3h - 1e-6 || qM3h > c[c.length - 1]!.qM3h + 1e-6) return null;
  for (let i = 0; i < c.length - 1; i++) {
    const a = c[i]!;
    const b = c[i + 1]!;
    if (qM3h >= a.qM3h && qM3h <= b.qM3h) {
      const dq = b.qM3h - a.qM3h;
      if (dq <= 0) return a.pPa;
      const t = (qM3h - a.qM3h) / dq;
      return a.pPa + t * (b.pPa - a.pPa);
    }
  }
  return c[c.length - 1]!.pPa;
}

/** КПД вентилятора при расходе; если точек КПД нет — паспортный пиковый КПД. */
export function fanEfficiencyAt(curve: FanCurvePoint[], qM3h: number, fallbackPeak: number): number {
  const pts = sortedCurve(curve).filter((p) => p.efficiency !== undefined && Number.isFinite(p.efficiency) && p.efficiency! > 0);
  if (pts.length === 0) return fallbackPeak;
  if (qM3h <= pts[0]!.qM3h) return pts[0]!.efficiency!;
  const last = pts[pts.length - 1]!;
  if (qM3h >= last.qM3h) return last.efficiency!;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (qM3h >= a.qM3h && qM3h <= b.qM3h) {
      const dq = b.qM3h - a.qM3h;
      if (dq <= 0) return a.efficiency!;
      const t = (qM3h - a.qM3h) / dq;
      return a.efficiency! + t * (b.efficiency! - a.efficiency!);
    }
  }
  return fallbackPeak;
}

/** Характеристика сети: p = p_расч · (Q/Q_расч)². */
export function systemPressureAt(qM3h: number, designFlowM3h: number, designPressurePa: number): number {
  if (!(designFlowM3h > 0) || !(designPressurePa > 0)) return 0;
  const x = qM3h / designFlowM3h;
  return designPressurePa * x * x;
}

/** Рабочая точка: пересечение кривой вентилятора с характеристикой сети. */
export function findWorkingPoint(
  curve: FanCurvePoint[],
  designFlowM3h: number,
  systemPressureAtDesignPa: number,
): { qM3h: number; pPa: number } | null {
  const c = sortedCurve(curve);
  if (c.length < 2) return null;
  const f = (q: number): number => {
    const fp = fanPressureAt(c, q);
    if (fp === null) return NaN;
    return fp - systemPressureAt(q, designFlowM3h, systemPressureAtDesignPa);
  };
  const roots: { qM3h: number; pPa: number }[] = [];
  for (let i = 0; i < c.length - 1; i++) {
    const a = c[i]!;
    const b = c[i + 1]!;
    if (b.qM3h <= a.qM3h) continue;
    const fa = f(a.qM3h);
    const fb = f(b.qM3h);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    if (Math.abs(fa) < 1e-9 && a.qM3h > 0) {
      const p = fanPressureAt(c, a.qM3h);
      if (p !== null) roots.push({ qM3h: a.qM3h, pPa: p });
      continue;
    }
    if (fa * fb < 0) {
      let lo = a.qM3h;
      let hi = b.qM3h;
      let flo = fa;
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        const fm = f(mid);
        if (Math.abs(hi - lo) < 1e-6) break;
        if ((flo < 0) === (fm < 0)) {
          lo = mid;
          flo = fm;
        } else {
          hi = mid;
        }
      }
      const q = (lo + hi) / 2;
      const p = fanPressureAt(c, q);
      if (p !== null) roots.push({ qM3h: q, pPa: p });
    }
  }
  if (roots.length === 0) return null;
  roots.sort((a, b) => b.qM3h - a.qM3h);
  return roots[0]!;
}

/** Пересчёт кривой по закону подобия при изменении частоты вращения. */
export function scaleFanCurve(curve: FanCurvePoint[], speedRatio: number): FanCurvePoint[] {
  const r = Number.isFinite(speedRatio) && speedRatio > 0 ? speedRatio : 1;
  return curve.map((p) => ({ qM3h: p.qM3h * r, pPa: p.pPa * r * r, efficiency: p.efficiency }));
}

export function evaluateFan(fan: FanCandidate, opts: FanSelectionOptions): FanSelectionCandidateResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const steps: CalcStep[] = [];
  const requiredFlow = clampPositive(opts.requiredFlowM3h);
  const requiredP = clampPositive(opts.requiredPressurePa);
  const systemP = clampPositive(opts.systemPressurePa);
  const motorReserve = opts.motorReserve ?? 1.15;
  const driveEfficiency = opts.driveEfficiency ?? 1;
  const minEfficiency = opts.minEfficiency ?? 0.25;
  const speedRatio = opts.speedRatio ?? 1;

  if (requiredFlow <= 0) issues.push("Не задан расчётный расход воздуха.");
  if (requiredP <= 0) issues.push("Не задан требуемый напор.");

  const curve = Math.abs(speedRatio - 1) > 1e-9 ? scaleFanCurve(fan.curve, speedRatio) : fan.curve;
  const pressureAtDesign = requiredFlow > 0 ? fanPressureAt(curve, requiredFlow) : null;
  let pressureMarginPercent: number | null = null;
  if (requiredFlow > 0 && pressureAtDesign === null) {
    issues.push(`Расчётный расход ${formatRu(requiredFlow, 0)} м³/ч вне диапазона характеристики вентилятора.`);
  } else if (pressureAtDesign !== null && requiredP > 0) {
    pressureMarginPercent = ((pressureAtDesign - requiredP) / requiredP) * 100;
    if (pressureAtDesign + 1e-6 < requiredP) {
      issues.push(
        `Недостаточный напор при расчётном расходе: ${formatRu(pressureAtDesign, 0)} Па < ${formatRu(requiredP, 0)} Па.`,
      );
    }
  }

  let workingQ: number | null = null;
  let workingP: number | null = null;
  let workingEfficiency: number | null = null;
  const wp = requiredFlow > 0 ? findWorkingPoint(curve, requiredFlow, systemP) : null;
  if (!wp) {
    issues.push("Рабочая точка не найдена: характеристика вентилятора не пересекает характеристику сети.");
  } else {
    workingQ = wp.qM3h;
    workingP = wp.pPa;
    workingEfficiency = fanEfficiencyAt(curve, wp.qM3h, fan.efficiencyPeak);
    if (fan.flowMinM3h !== undefined && Math.abs(speedRatio - 1) < 1e-9 && wp.qM3h < fan.flowMinM3h) {
      issues.push(`Рабочая точка левее границы рабочей области (${formatRu(fan.flowMinM3h, 0)} м³/ч).`);
    }
    if (requiredFlow > 0 && wp.qM3h < requiredFlow - 0.5) {
      warnings.push(`Рабочая точка ${formatRu(wp.qM3h, 0)} м³/ч левее расчётного расхода ${formatRu(requiredFlow, 0)} м³/ч.`);
    }
    if (workingEfficiency < minEfficiency) {
      issues.push(
        `КПД в рабочей точке ${formatRu(workingEfficiency * 100, 0)} % ниже требуемого ${formatRu(minEfficiency * 100, 0)} %.`,
      );
    }
  }

  let shaftPowerKw: number | null = null;
  let requiredMotorKw: number | null = null;
  let motorOk = false;
  if (workingQ !== null && workingP !== null && workingEfficiency !== null && workingEfficiency > 0) {
    shaftPowerKw = (workingQ * workingP) / (3600 * workingEfficiency * 1000);
    requiredMotorKw = (shaftPowerKw / Math.max(1e-6, driveEfficiency)) * motorReserve;
    motorOk = requiredMotorKw <= fan.motorPowerKw + 1e-9;
    if (!motorOk) {
      issues.push(
        `Недостаточная мощность двигателя: требуется ${formatRu(requiredMotorKw, 2)} кВт, по каталогу ${formatRu(fan.motorPowerKw, 2)} кВт.`,
      );
    }
    if (opts.maxPowerKw !== undefined && requiredMotorKw > opts.maxPowerKw) {
      issues.push(`Требуемая мощность ${formatRu(requiredMotorKw, 2)} кВт выше заданного предела ${formatRu(opts.maxPowerKw, 2)} кВт.`);
    }
  }

  const noiseOk = opts.maxNoiseDba === undefined || fan.noiseDba <= opts.maxNoiseDba + 1e-9;
  if (!noiseOk) {
    issues.push(`Уровень шума ${formatRu(fan.noiseDba, 0)} дБА выше допустимого ${formatRu(opts.maxNoiseDba!, 0)} дБА.`);
  }
  if (opts.allowedExecutions && opts.allowedExecutions.length > 0 && !opts.allowedExecutions.includes(fan.execution)) {
    issues.push("Исполнение вентилятора не входит в заданный перечень.");
  }

  if (pressureAtDesign !== null) {
    steps.push({
      formula: "p_в(Q_расч) — линейная интерполяция по кривой Q–H каталога",
      substitution: `Q_расч = ${formatRu(requiredFlow, 0)} м³/ч`,
      result: formatRu(pressureAtDesign, 1),
      unit: "Па",
    });
  }
  if (workingQ !== null && workingP !== null) {
    steps.push({
      formula: "Q_раб, p_раб — пересечение p_в(Q) = p_сети(Q) = p_сист·(Q/Q_расч)²",
      substitution: `p_сист = ${formatRu(systemP, 0)} Па; Q_расч = ${formatRu(requiredFlow, 0)} м³/ч`,
      result: `${formatRu(workingQ, 0)} м³/ч; ${formatRu(workingP, 1)}`,
      unit: "Па",
    });
  }
  if (workingEfficiency !== null) {
    steps.push({
      formula: "η_раб — по кривой КПД или паспортный η_пик",
      substitution: `${formatRu(fan.efficiencyPeak * 100, 0)} % (паспорт)`,
      result: formatRu(workingEfficiency * 100, 0),
      unit: "%",
    });
  }
  if (shaftPowerKw !== null && requiredMotorKw !== null) {
    steps.push({
      formula: "N = Q · p / (3600 · η_в · η_пр · 1000)",
      substitution: `${formatRu(workingQ ?? 0, 0)} м³/ч · ${formatRu(workingP ?? 0, 1)} Па / (3600 · ${formatRu(workingEfficiency ?? 0, 3)} · ${formatRu(driveEfficiency, 2)} · 1000)`,
      result: formatRu(shaftPowerKw, 2),
      unit: "кВт",
    });
    steps.push({
      formula: "N_дв = N · k_зап / η_пр",
      substitution: `${formatRu(shaftPowerKw, 2)} · ${formatRu(motorReserve, 2)} / ${formatRu(driveEfficiency, 2)}`,
      result: `${formatRu(requiredMotorKw, 2)} кВт (двигатель ${formatRu(fan.motorPowerKw, 2)} кВт)`,
      unit: "кВт",
    });
  }

  return {
    fan,
    ok: issues.length === 0,
    issues,
    warnings,
    workingQ_M3h: workingQ,
    workingP_Pa: workingP,
    workingEfficiency,
    pressureAtDesignPa: pressureAtDesign,
    pressureMarginPercent,
    shaftPowerKw,
    requiredMotorKw,
    motorOk,
    noiseOk,
    steps,
  };
}

export function selectFans(fans: FanCandidate[], opts: FanSelectionOptions): FanSelectionCandidateResult[] {
  const filtered = fans.filter(
    (f) => (!opts.fanType || f.fanType === opts.fanType) && (!opts.execution || f.execution === opts.execution),
  );
  const results = filtered.map((f) => evaluateFan(f, opts));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    const ea = a.workingEfficiency ?? 0;
    const eb = b.workingEfficiency ?? 0;
    if (Math.abs(eb - ea) > 1e-6) return eb - ea;
    return (a.requiredMotorKw ?? 1e9) - (b.requiredMotorKw ?? 1e9);
  });
  return results;
}

// --- Центральные установки -----------------------------------------------------

export interface AhuSectionCandidate {
  kind: string;
  label: string;
  pressureAtRatedPa?: number;
  note?: string;
}

export interface AhuCandidate extends CatalogItemMeta {
  id: string;
  brand: string;
  model: string;
  name: string;
  ratedFlowM3h?: number;
  flowMinM3h: number;
  flowMaxM3h: number;
  maxPressurePa?: number;
  faceAreaM2?: number;
  maxSectionVelocityMs?: number;
  sections: AhuSectionCandidate[];
  fanPowerKw?: number;
  heatingPowerKw?: number;
  coolingPowerKw?: number;
  recoveryEfficiency?: number;
  dimensions?: string;
  massKg?: number;
  priceRub?: number;
  source: string;
  date: string;
  demo?: boolean;
  catalogName?: string;
  catalogRef?: CatalogRef;
}

export interface AhuSelectionOptions {
  flowM3h: number;
  requiredPressurePa: number;
  /** Виды секций, включаемых в установку (клапан и вентилятор включаются всегда). */
  sectionKinds?: string[];
}

export interface AhuSectionResult {
  kind: string;
  label: string;
  pressurePa: number | null;
  note?: string;
}

export interface AhuCandidateResult {
  ahu: AhuCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  sectionVelocityMs: number | null;
  estimatedPressurePa: number | null;
  pressureMarginPercent: number | null;
  sections: AhuSectionResult[];
  steps: CalcStep[];
}

export function evaluateAhu(ahu: AhuCandidate, opts: AhuSelectionOptions): AhuCandidateResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const steps: CalcStep[] = [];
  const flow = clampPositive(opts.flowM3h);
  const requiredP = clampPositive(opts.requiredPressurePa);
  const selectedKinds = new Set<string>(["valve", "fan", ...(opts.sectionKinds ?? [])]);

  if (flow <= 0) issues.push("Не задан расчётный расход воздуха.");
  if (flow > 0 && (flow < ahu.flowMinM3h || flow > ahu.flowMaxM3h)) {
    issues.push(
      `Расход ${formatRu(flow, 0)} м³/ч вне рабочего диапазона установки ${formatRu(ahu.flowMinM3h, 0)}…${formatRu(ahu.flowMaxM3h, 0)} м³/ч.`,
    );
  }

  let sectionVelocityMs: number | null = null;
  if (ahu.faceAreaM2 !== undefined && ahu.faceAreaM2 > 0) {
    sectionVelocityMs = flow / 3600 / ahu.faceAreaM2;
    if (ahu.maxSectionVelocityMs === undefined) {
      warnings.push("Допустимая скорость в сечении: нет данных — проверка скорости не выполнена.");
    } else if (sectionVelocityMs > ahu.maxSectionVelocityMs + 1e-9) {
      issues.push(
        `Скорость в сечении ${formatRu(sectionVelocityMs, 2)} м/с выше допустимой ${formatRu(ahu.maxSectionVelocityMs, 1)} м/с.`,
      );
    }
  } else {
    warnings.push("Площадь сечения: нет данных — скорость в сечении не определена.");
  }

  const scale = ahu.ratedFlowM3h !== undefined && ahu.ratedFlowM3h > 0 ? Math.pow(flow / ahu.ratedFlowM3h, 2) : null;
  const sections: AhuSectionResult[] = ahu.sections
    .filter((s) => selectedKinds.has(s.kind))
    .map((s) => ({
      kind: s.kind,
      label: s.label,
      note: s.note,
      pressurePa: s.pressureAtRatedPa !== undefined && scale !== null ? s.pressureAtRatedPa * scale : null,
    }));
  const hasSectionPressure = sections.some((s) => s.pressurePa !== null);
  const estimatedPressurePa = hasSectionPressure
    ? sections.reduce((sum, s) => sum + (s.pressurePa ?? 0), 0)
    : null;
  if (sections.length > 0 && estimatedPressurePa === null) {
    warnings.push("Потери секций: нет данных — подтвердить по паспорту установки или конструктору производителя.");
  } else if (sections.some((s) => s.pressurePa === null)) {
    warnings.push("Потери части секций: нет данных.");
  }

  let pressureMarginPercent: number | null = null;
  if (ahu.maxPressurePa !== undefined && ahu.maxPressurePa > 0) {
    if (requiredP > 0) {
      pressureMarginPercent = ((ahu.maxPressurePa - requiredP) / requiredP) * 100;
      if (ahu.maxPressurePa + 1e-6 < requiredP) {
        issues.push(
          `Максимальный напор установки ${formatRu(ahu.maxPressurePa, 0)} Па ниже требуемого ${formatRu(requiredP, 0)} Па.`,
        );
      }
    }
  } else {
    warnings.push("Максимальный напор установки: нет данных — проверка по напору не выполнена.");
  }
  if (warnings.length === 0 && sections.length === 0) {
    warnings.push("Секции не заданы.");
  }

  steps.push({
    formula: "v_сеч = L / (3600 · F_сеч)",
    substitution: `${formatRu(flow, 0)} м³/ч / (3600 · ${
      ahu.faceAreaM2 !== undefined ? `${formatRu(ahu.faceAreaM2, 3)} м²` : "нет данных"
    })`,
    result: sectionVelocityMs !== null ? formatRu(sectionVelocityMs, 2) : "нет данных",
    unit: "м/с",
  });
  steps.push({
    formula: "ΣΔp_секций = Σ Δp_ном · (L/L_ном)²",
    substitution: `${
      ahu.ratedFlowM3h !== undefined ? `${formatRu(ahu.ratedFlowM3h, 0)} м³/ч` : "Lном: нет данных"
    }; секций: ${sections.length}`,
    result: estimatedPressurePa !== null ? formatRu(estimatedPressurePa, 0) : "нет данных",
    unit: "Па",
  });
  steps.push({
    formula: "Запас по напору = (p_макс − p_треб)/p_треб · 100 %",
    substitution: `${
      ahu.maxPressurePa !== undefined ? `${formatRu(ahu.maxPressurePa, 0)} Па` : "pмакс: нет данных"
    } / ${formatRu(requiredP, 0)} Па`,
    result: pressureMarginPercent === null ? "нет данных" : formatRu(pressureMarginPercent, 0),
    unit: "%",
  });

  return {
    ahu,
    ok: issues.length === 0,
    issues,
    warnings,
    sectionVelocityMs,
    estimatedPressurePa,
    pressureMarginPercent,
    sections,
    steps,
  };
}

export function selectAhus(ahus: AhuCandidate[], opts: AhuSelectionOptions): AhuCandidateResult[] {
  const results = ahus.map((a) => evaluateAhu(a, opts));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    return a.ahu.flowMaxM3h - b.ahu.flowMaxM3h;
  });
  return results;
}

// --- Решётки и диффузоры -------------------------------------------------------

export interface GrilleCandidate extends CatalogItemMeta {
  id: string;
  brand: string;
  model: string;
  name: string;
  grilleType: string;
  widthMm: number;
  heightMm: number;
  freeAreaM2: number;
  ratedFlowM3h: number;
  pressureDropPa: number;
  maxVelocityMs: number;
  noiseDba: number;
  throwM?: number;
  material?: string;
  priceRub?: number;
  source: string;
  date: string;
  demo?: boolean;
  catalogName?: string;
  catalogRef?: CatalogRef;
}

export interface GrilleSelectionOptions {
  flowM3h: number;
  maxVelocityMs?: number;
  grilleType?: string;
  maxNoiseDba?: number;
}

export interface GrilleCandidateResult {
  grille: GrilleCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  count: number;
  flowPerGrilleM3h: number;
  velocityMs: number;
  pressureDropPa: number;
  noiseTotalDba: number;
  throwM: number | null;
  priceTotalRub?: number;
  steps: CalcStep[];
}

export function evaluateGrille(item: GrilleCandidate, opts: GrilleSelectionOptions): GrilleCandidateResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const steps: CalcStep[] = [];
  const flow = clampPositive(opts.flowM3h);
  const area = clampPositive(item.freeAreaM2);
  const itemVmax = item.maxVelocityMs > 0 ? item.maxVelocityMs : 3;
  const vmax = opts.maxVelocityMs && opts.maxVelocityMs > 0 ? Math.min(itemVmax, opts.maxVelocityMs) : itemVmax;

  if (flow <= 0) issues.push("Не задан расчётный расход воздуха.");
  if (area <= 0) issues.push("Не задано живое сечение решётки.");

  const capacityPer = 3600 * area * vmax;
  const count = capacityPer > 0 && flow > 0 ? Math.max(1, Math.ceil(flow / capacityPer - 1e-9)) : 1;
  const flowPer = count > 0 ? flow / count : 0;
  const velocityMs = area > 0 ? flowPer / 3600 / area : 0;
  const pressureDropPa =
    item.ratedFlowM3h > 0 && flowPer > 0 ? item.pressureDropPa * Math.pow(flowPer / item.ratedFlowM3h, 2) : item.pressureDropPa;
  const noiseTotalDba = item.noiseDba + 10 * Math.log10(Math.max(1, count));

  if (velocityMs > vmax + 1e-6) {
    issues.push(`Скорость в живом сечении ${formatRu(velocityMs, 2)} м/с выше допустимой ${formatRu(vmax, 1)} м/с.`);
  }
  if (item.ratedFlowM3h > 0 && flowPer > item.ratedFlowM3h * 1.2) {
    warnings.push("Расход на одну решётку выше номинального — сопротивление и шум уточнить по каталогу.");
  }
  if (opts.maxNoiseDba !== undefined && noiseTotalDba > opts.maxNoiseDba + 1e-9) {
    issues.push(`Суммарный уровень шума ${formatRu(noiseTotalDba, 1)} дБА выше допустимого ${formatRu(opts.maxNoiseDba, 0)} дБА.`);
  }

  steps.push({
    formula: "N = ceil(L / (3600 · A_жив · v_доп))",
    substitution: `${formatRu(flow, 0)} м³/ч / (3600 · ${formatRu(area, 4)} м² · ${formatRu(vmax, 1)} м/с)`,
    result: String(count),
    unit: "шт.",
  });
  steps.push({
    formula: "v = (L/N) / (3600 · A_жив)",
    substitution: `(${formatRu(flow, 0)} / ${count}) м³/ч / (3600 · ${formatRu(area, 4)})`,
    result: formatRu(velocityMs, 2),
    unit: "м/с",
  });
  steps.push({
    formula: "Δp = Δp_ном · (L_1/L_ном)²",
    substitution: `${formatRu(item.pressureDropPa, 0)} Па · (${formatRu(flowPer, 0)}/${formatRu(item.ratedFlowM3h, 0)})²`,
    result: formatRu(pressureDropPa, 1),
    unit: "Па",
  });
  steps.push({
    formula: "L_Σ = L_1 + 10·lg N",
    substitution: `${formatRu(item.noiseDba, 0)} + 10·lg ${count}`,
    result: formatRu(noiseTotalDba, 1),
    unit: "дБА",
  });

  return {
    grille: item,
    ok: issues.length === 0,
    issues,
    warnings,
    count,
    flowPerGrilleM3h: flowPer,
    velocityMs,
    pressureDropPa,
    noiseTotalDba,
    throwM: item.throwM ?? null,
    priceTotalRub: item.priceRub !== undefined ? item.priceRub * count : undefined,
    steps,
  };
}

export function selectGrilles(items: GrilleCandidate[], opts: GrilleSelectionOptions): GrilleCandidateResult[] {
  const filtered = items.filter((g) => !opts.grilleType || g.grilleType === opts.grilleType);
  const results = filtered.map((g) => evaluateGrille(g, opts));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (a.count !== b.count) return a.count - b.count;
    if (Math.abs(a.noiseTotalDba - b.noiseTotalDba) > 1e-6) return a.noiseTotalDba - b.noiseTotalDba;
    return a.pressureDropPa - b.pressureDropPa;
  });
  return results;
}
