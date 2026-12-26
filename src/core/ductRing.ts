/**
 * Кольцевые и параллельные сети воздуховодов и работа вентилятора в сети (фаза 11).
 * Распределение расходов в параллельных ветвях — по равенству потерь давления (итерации).
 */

import { calcDuctSection } from "./aerodynamics";
import { fanPressureAt, type FanCurvePoint } from "./equipmentSelection";
import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export interface ParallelBranchInput {
  name: string;
  lengthM: number;
  diameterMm: number;
  roughnessM?: number;
  zeta?: number;
}

export interface ParallelBranchesInput {
  totalFlowM3h: number;
  branches: ParallelBranchInput[];
  rhoKgM3?: number;
}

export interface ParallelBranchResult {
  name: string;
  flowM3h: number;
  sharePercent: number;
  velocityMs: number;
  pressureLossPa: number;
  frictionPa: number;
  localPa: number;
  ok: boolean;
}

export interface ParallelBranchesResult {
  totalFlowM3h: number;
  commonPressurePa: number;
  branches: ParallelBranchResult[];
  iterations: number;
  converged: boolean;
  steps: CalcStep[];
  warnings: string[];
}

function branchLoss(branch: ParallelBranchInput, flowM3h: number, rho: number): CalcResult<{ totalPa: number; frictionPa: number; localPa: number; velocityMs: number }> {
  const sec = calcDuctSection({
    flowM3s: flowM3h / 3600,
    lengthM: branch.lengthM,
    diameterM: branch.diameterMm / 1000,
    roughnessM: branch.roughnessM ?? 0.00015,
    sumZeta: branch.zeta ?? 0,
    rhoKgM3: rho,
  });
  if (!sec.ok || !sec.value) return failure("BRANCH_CALC", sec.errors[0]?.message ?? "Ошибка расчёта ветви.", "Па");
  return success(
    {
      totalPa: sec.value.totalPa,
      frictionPa: sec.value.frictionPa,
      localPa: sec.value.localPa,
      velocityMs: sec.value.velocityMs,
    },
    "Па",
    [],
  );
}

/** Распределение общего расхода по параллельным ветвям (кольцо) из условия равенства потерь. */
export function solveParallelBranches(input: ParallelBranchesInput): CalcResult<ParallelBranchesResult> {
  if (!Number.isFinite(input.totalFlowM3h) || input.totalFlowM3h < 0) {
    return failure("BAD_FLOW", "Суммарный расход должен быть неотрицательным, м³/ч.", "м³/ч");
  }
  if (!input.branches || input.branches.length < 2) {
    return failure("BAD_BRANCHES", "Для кольцевого расчёта нужно не менее двух параллельных ветвей.", "м³/ч");
  }
  for (const b of input.branches) {
    if (!(b.diameterMm > 0) || !(b.lengthM >= 0)) {
      return failure("BAD_BRANCH", `Ветвь «${b.name}»: проверьте длину и диаметр.`, "м³/ч");
    }
  }
  const rho = input.rhoKgM3 ?? 1.2;
  const n = input.branches.length;
  let flows = input.branches.map(() => input.totalFlowM3h / n);
  let converged = false;
  let iterations = 0;
  let commonPressurePa = 0;
  const branchResults: ParallelBranchResult[] = [];
  const branchPressureAt = (i: number, q: number): number => {
    const r = branchLoss(input.branches[i]!, q, rho);
    return r.ok && r.value ? r.value.totalPa : 0;
  };
  if (input.totalFlowM3h > 0) {
    for (let iter = 0; iter < 80; iter++) {
      iterations = iter + 1;
      const resistances = input.branches.map((_b, i) => {
        const q = Math.max(flows[i] ?? 0, 1e-6);
        const dp = branchPressureAt(i, q);
        return dp / (q * q);
      });
      const weights = resistances.map((s) => (s > 0 ? 1 / Math.sqrt(s) : 0));
      const sumW = weights.reduce((a, b) => a + b, 0);
      if (!(sumW > 0)) break;
      const next = weights.map((w) => (w / sumW) * input.totalFlowM3h);
      const maxDiff = next.reduce((m, q, i) => Math.max(m, Math.abs(q - (flows[i] ?? 0))), 0);
      flows = next;
      if (maxDiff < 1e-4) {
        converged = true;
        break;
      }
    }
  } else {
    converged = true;
  }

  const pressures: number[] = [];
  input.branches.forEach((b, i) => {
    const q = flows[i] ?? 0;
    const res = branchLoss(b, q, rho);
    if (!res.ok || !res.value) {
      branchResults.push({
        name: b.name,
        flowM3h: q,
        sharePercent: input.totalFlowM3h > 0 ? (q / input.totalFlowM3h) * 100 : 0,
        velocityMs: 0,
        pressureLossPa: 0,
        frictionPa: 0,
        localPa: 0,
        ok: false,
      });
      return;
    }
    pressures.push(res.value.totalPa);
    branchResults.push({
      name: b.name,
      flowM3h: q,
      sharePercent: input.totalFlowM3h > 0 ? (q / input.totalFlowM3h) * 100 : 0,
      velocityMs: res.value.velocityMs,
      pressureLossPa: res.value.totalPa,
      frictionPa: res.value.frictionPa,
      localPa: res.value.localPa,
      ok: true,
    });
  });
  commonPressurePa = pressures.length > 0 ? pressures.reduce((a, b) => a + b, 0) / pressures.length : 0;
  const spread = pressures.length > 1 ? Math.max(...pressures) - Math.min(...pressures) : 0;
  const maxP = Math.max(1, ...pressures);
  const balanced = spread / maxP <= 0.02;

  const steps: CalcStep[] = [
    {
      formula: "Δp_i = λ_i·(l_i/d_i)·ρv_i²/2 + Σζ_i·ρv_i²/2; Δp_1 = Δp_2 = …",
      substitution: `ветвей: ${input.branches.length}; общий расход ${formatRu(input.totalFlowM3h, 0)} м³/ч; итераций: ${iterations}`,
      result: `${branchResults.map((b) => `${b.name}: ${formatRu(b.flowM3h, 0)} м³/ч`).join("; ")}`,
      unit: "м³/ч",
    },
    {
      formula: "Δp_кольца — среднее по ветвям",
      substitution: `разброс потерь ${formatRu(spread, 2)} Па`,
      result: formatRu(commonPressurePa, 1),
      unit: "Па",
    },
  ];
  const warnings: string[] = [];
  if (!balanced) warnings.push("Итерации не сошлись по потерям давления — проверьте исходные данные ветвей.");
  if (!converged && input.totalFlowM3h > 0) warnings.push("Распределение расходов не сошлось за 80 итераций; результат ориентировочный.");

  return success(
    {
      totalFlowM3h: input.totalFlowM3h,
      commonPressurePa,
      branches: branchResults,
      iterations,
      converged: converged && balanced,
      steps,
      warnings,
    },
    "м³/ч",
    steps,
    { warnings: warnings.map((message, i) => ({ code: `RING_WARN_${i + 1}`, message })) },
  );
}

export interface FanNetworkOperatingPoint {
  qM3h: number;
  pPa: number;
}

/**
 * Пересечение кривой вентилятора с фактической характеристикой сети p_сети(Q),
 * заданной функцией (например, результатом аэродинамического расчёта при масштабировании расходов).
 */
export function findOperatingPointWithNetwork(
  curve: FanCurvePoint[],
  networkPressureAt: (qM3h: number) => number,
  maxFlowM3h?: number,
): FanNetworkOperatingPoint | null {
  const pts = curve
    .filter((p) => Number.isFinite(p.qM3h) && Number.isFinite(p.pPa) && p.qM3h >= 0)
    .slice()
    .sort((a, b) => a.qM3h - b.qM3h);
  if (pts.length < 2) return null;
  const qMin = pts[0]!.qM3h;
  const qMax = maxFlowM3h && maxFlowM3h > qMin ? maxFlowM3h : pts[pts.length - 1]!.qM3h;
  const f = (q: number): number => {
    const fp = fanPressureAt(pts, q);
    if (fp === null) return NaN;
    const net = networkPressureAt(q);
    return fp - net;
  };
  const samples = 60;
  const roots: FanNetworkOperatingPoint[] = [];
  let prevQ = Math.max(qMin, 1e-6);
  let prevF = f(prevQ);
  for (let i = 1; i <= samples; i++) {
    const q = Math.max(prevQ, (qMax * i) / samples);
    const fq = f(q);
    if (Number.isFinite(prevF) && Number.isFinite(fq)) {
      if (Math.abs(fq) < 1e-6) {
        const p = fanPressureAt(pts, q);
        if (p !== null) roots.push({ qM3h: q, pPa: p });
      } else if (prevF * fq < 0) {
        let lo = prevQ;
        let hi = q;
        let flo = prevF;
        for (let k = 0; k < 60; k++) {
          const mid = (lo + hi) / 2;
          const fm = f(mid);
          if (Math.abs(hi - lo) < 1e-4) break;
          if ((flo < 0) === (fm < 0)) {
            lo = mid;
            flo = fm;
          } else {
            hi = mid;
          }
        }
        const qr = (lo + hi) / 2;
        const pr = fanPressureAt(pts, qr);
        if (pr !== null) roots.push({ qM3h: qr, pPa: pr });
      }
    }
    prevQ = q;
    prevF = fq;
  }
  if (roots.length === 0) return null;
  roots.sort((a, b) => b.qM3h - a.qM3h);
  return roots[0]!;
}
