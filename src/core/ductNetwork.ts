/**
 * Аэродинамический расчёт сети воздуховодов (фаза 4).
 * Топология — дерево участков: магистраль от установки и ответвления к помещениям.
 * Все размеры в СИ; расход на входе в м³/ч, внутри переводится в м³/с.
 */

import { calcDuctSection, type DuctSectionResult } from "./aerodynamics";
import type { CalcResult } from "./result";
import { formatRu } from "./units";

export type DuctShape = "round" | "rect";
export type SectionKind = "main" | "branch";

/** Точка осевой геометрии участка/элемента сети (м, локальные координаты здания). */
export interface DuctAxisPoint {
  x: number;
  y: number;
  z: number;
}

/** Осевая геометрия участка сети (для упрощённого IFC-обмена). */
export interface DuctAxisGeometry {
  start: DuctAxisPoint;
  end: DuctAxisPoint;
}

export interface DuctFittingRef {
  id: string;
  count: number;
  /** Индивидуальное ζ, если отличается от справочного. */
  zetaOverride?: number;
  /** Точка установки на оси участка (для IFC-обмена), м. */
  axis?: DuctAxisPoint;
}

export interface DuctSectionData {
  id: string;
  name: string;
  /** Родительский участок; null — начало сети (от вентилятора/установки). */
  parentId: string | null;
  /** Расход, м³/ч. */
  flowM3h: number;
  /** Длина, м. */
  lengthM: number;
  kind: SectionKind;
  shape: DuctShape;
  sizing: "auto" | "manual";
  diameterMm?: number;
  widthMm?: number;
  heightMm?: number;
  /** Эквивалентная шероховатость, м. */
  roughnessM?: number;
  fittings: DuctFittingRef[];
  /** Дополнительное Σζ, заданное инженером. */
  extraZeta?: number;
  /** Допустимая скорость, м/с; если не задана — по виду участка. */
  velocityLimitMs?: number;
  /** Помещение, обслуживаемое ветвью. */
  roomId?: string;
  notes?: string;
  /** Осевая геометрия участка (м), если задана или импортирована из IFC. */
  axis?: DuctAxisGeometry;
}

export interface DuctSize {
  shape: DuctShape;
  /** Читаемая подпись: «⌀ 315 мм» или «400×200 мм». */
  label: string;
  areaM2: number;
  diameterM?: number;
  widthM?: number;
  heightM?: number;
  diameterMm?: number;
  widthMm?: number;
  heightMm?: number;
}

export interface NetworkOptions {
  sizes: DuctSize[];
  zetaLibrary: Record<string, number>;
  velocityLimitMainMs?: number;
  velocityLimitBranchMs?: number;
  /** Допустимая невязка ветвей, %. */
  maxMismatchPercent?: number;
  /** Запас напора, %. */
  reservePercent?: number;
  /** Потери в оборудовании установки, Па. */
  equipmentLossPa?: number;
  rhoKgM3?: number;
  roughnessM?: number;
}

export interface SectionResult {
  section: DuctSectionData;
  index: number;
  depth: number;
  isLeaf: boolean;
  size: DuctSize;
  sizeLabel: string;
  autoSelected: boolean;
  velocityMs: number;
  velocityLimitMs: number;
  velocityOk: boolean;
  zetaTotal: number;
  areaM2: number;
  dynamicPa: number;
  frictionPa: number;
  localPa: number;
  totalPa: number;
  /** Потери по пути от начала сети до конца участка, Па. */
  pathLossPa: number;
  calc: CalcResult<DuctSectionResult>;
  warnings: string[];
}

export interface MismatchRow {
  sectionId: string;
  name: string;
  pathLossPa: number;
  requiredDampingPa: number;
  mismatchPercent: number;
  ok: boolean;
  recommendation: string;
}

export interface NetworkResult {
  sections: SectionResult[];
  totalFlowM3h: number;
  worstLeafId: string | null;
  worstPathIds: string[];
  /** Потери сети по наиболее нагруженной ветви, Па. */
  networkLossPa: number;
  equipmentLossPa: number;
  reservePercent: number;
  requiredPressurePa: number;
  requiredFlowM3h: number;
  maxMismatchPercent: number;
  mismatches: MismatchRow[];
  errors: string[];
  warnings: string[];
  velocityWarnings: number;
}

export function makeRoundSize(diameterMm: number): DuctSize {
  const d = diameterMm / 1000;
  return {
    shape: "round",
    label: `⌀ ${formatRu(diameterMm, 0)} мм`,
    areaM2: (Math.PI * d * d) / 4,
    diameterM: d,
    diameterMm,
  };
}

export function makeRectSize(widthMm: number, heightMm: number): DuctSize {
  const w = widthMm / 1000;
  const h = heightMm / 1000;
  return {
    shape: "rect",
    label: `${formatRu(widthMm, 0)}×${formatRu(heightMm, 0)} мм`,
    areaM2: w * h,
    widthM: w,
    heightM: h,
    widthMm,
    heightMm,
  };
}

export function buildSizeCatalog(
  roundDiametersMm: number[],
  rectPairs: { widthMm: number; heightMm: number }[],
): DuctSize[] {
  const list: DuctSize[] = [
    ...roundDiametersMm.map(makeRoundSize),
    ...rectPairs.map((p) => makeRectSize(p.widthMm, p.heightMm)),
  ];
  return list.sort((a, b) => a.areaM2 - b.areaM2);
}

/**
 * Минимальный стандартный типоразмер, при котором скорость не превышает допустимую.
 * Если расхода нет — наименьший типоразмер. Если не хватает даже наибольшего — возвращается наибольший.
 */
export function selectStandardSize(
  flowM3h: number,
  vmaxMs: number,
  shape: DuctShape,
  sizes: DuctSize[],
): DuctSize | null {
  const candidates = sizes.filter((s) => s.shape === shape).sort((a, b) => a.areaM2 - b.areaM2);
  if (candidates.length === 0) return null;
  const flowM3s = Math.max(0, flowM3h) / 3600;
  if (flowM3s <= 0) return candidates[0]!;
  if (!(vmaxMs > 0)) return candidates[candidates.length - 1]!;
  for (const s of candidates) {
    if (flowM3s / s.areaM2 <= vmaxMs + 1e-9) return s;
  }
  return candidates[candidates.length - 1]!;
}

export function sectionZetaTotal(section: DuctSectionData, zetaLibrary: Record<string, number>): number {
  let sum = Number.isFinite(section.extraZeta) ? Math.max(0, section.extraZeta ?? 0) : 0;
  for (const f of section.fittings) {
    if (!Number.isFinite(f.count) || f.count <= 0) continue;
    const z = f.zetaOverride !== undefined && Number.isFinite(f.zetaOverride)
      ? f.zetaOverride
      : zetaLibrary[f.id] ?? 0;
    sum += z * f.count;
  }
  return sum;
}

export function calcDuctNetwork(sections: DuctSectionData[], options: NetworkOptions): NetworkResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const byId = new Map<string, DuctSectionData>();
  for (const s of sections) byId.set(s.id, s);

  const children = new Map<string, string[]>();
  for (const s of sections) {
    if (s.parentId !== null && byId.has(s.parentId)) {
      const arr = children.get(s.parentId) ?? [];
      arr.push(s.id);
      children.set(s.parentId, arr);
    }
  }

  for (const s of sections) {
    if (s.parentId !== null && !byId.has(s.parentId)) {
      errors.push(`Участок «${s.name}»: не найден родительский участок.`);
    }
  }

  const roots = sections.filter((s) => s.parentId === null || !byId.has(s.parentId));

  // Обход дерева: родитель всегда раньше детей; циклы ловим по посещённым.
  const order: DuctSectionData[] = [];
  const depthById = new Map<string, number>();
  const visited = new Set<string>();
  for (const root of roots) {
    const stack: { s: DuctSectionData; depth: number }[] = [{ s: root, depth: 0 }];
    while (stack.length > 0) {
      const item = stack.pop()!;
      if (visited.has(item.s.id)) continue;
      visited.add(item.s.id);
      depthById.set(item.s.id, item.depth);
      order.push(item.s);
      const kids = children.get(item.s.id) ?? [];
      for (let i = kids.length - 1; i >= 0; i--) {
        const child = byId.get(kids[i]!);
        if (child) stack.push({ s: child, depth: item.depth + 1 });
      }
    }
  }
  for (const s of sections) {
    if (!visited.has(s.id)) {
      errors.push(`Участок «${s.name}»: циклическая или недостижимая связь в сети.`);
      visited.add(s.id);
      depthById.set(s.id, 0);
      order.push(s);
    }
  }

  const resultById = new Map<string, SectionResult>();
  let index = 0;

  for (const s of order) {
    index++;
    const depth = depthById.get(s.id) ?? 0;
    const vmax =
      s.velocityLimitMs !== undefined && Number.isFinite(s.velocityLimitMs) && s.velocityLimitMs > 0
        ? s.velocityLimitMs
        : s.kind === "main"
          ? options.velocityLimitMainMs ?? 8
          : options.velocityLimitBranchMs ?? 5;

    let size: DuctSize | null = null;
    let autoSelected = false;
    if (s.sizing === "manual" && s.shape === "round" && s.diameterMm !== undefined && s.diameterMm > 0) {
      size = makeRoundSize(s.diameterMm);
    } else if (
      s.sizing === "manual" &&
      s.shape === "rect" &&
      s.widthMm !== undefined &&
      s.heightMm !== undefined &&
      s.widthMm > 0 &&
      s.heightMm > 0
    ) {
      size = makeRectSize(s.widthMm, s.heightMm);
    } else {
      size = selectStandardSize(s.flowM3h, vmax, s.shape, options.sizes);
      autoSelected = true;
    }

    if (!size) {
      errors.push(`Участок «${s.name}»: не удалось подобрать сечение — нет типоразмеров.`);
      continue;
    }

    const flowM3h = Number.isFinite(s.flowM3h) ? Math.max(0, s.flowM3h) : 0;
    const lengthM = Number.isFinite(s.lengthM) ? Math.max(0, s.lengthM) : 0;
    const zetaTotal = sectionZetaTotal(s, options.zetaLibrary);

    const calc = calcDuctSection({
      flowM3s: flowM3h / 3600,
      lengthM,
      ...(size.shape === "round"
        ? { diameterM: size.diameterM }
        : { widthM: size.widthM, heightM: size.heightM }),
      roughnessM: s.roughnessM ?? options.roughnessM ?? 0.0001,
      sumZeta: zetaTotal,
      rhoKgM3: options.rhoKgM3 ?? 1.2,
    });

    if (!calc.ok || !calc.value) {
      errors.push(`Участок «${s.name}»: ${calc.errors[0]?.message ?? "ошибка расчёта"}`);
      continue;
    }

    const value = calc.value;
    const sectionWarnings: string[] = [];
    let velocityOk = true;
    if (value.velocityMs > vmax + 1e-6) {
      velocityOk = false;
      const msg = `Участок «${s.name}» (${size.label}): скорость ${formatRu(value.velocityMs, 2)} м/с выше допустимой ${formatRu(vmax, 1)} м/с.`;
      sectionWarnings.push(msg);
      warnings.push(msg);
    }

    const parentResult = s.parentId ? resultById.get(s.parentId) : undefined;
    const pathLossPa = (parentResult?.pathLossPa ?? 0) + value.totalPa;

    resultById.set(s.id, {
      section: s,
      index,
      depth,
      isLeaf: (children.get(s.id)?.length ?? 0) === 0,
      size,
      sizeLabel: size.label,
      autoSelected,
      velocityMs: value.velocityMs,
      velocityLimitMs: vmax,
      velocityOk,
      zetaTotal,
      areaM2: value.areaM2,
      dynamicPa: value.dynamicPressurePa,
      frictionPa: value.frictionPa,
      localPa: value.localPa,
      totalPa: value.totalPa,
      pathLossPa,
      calc,
      warnings: sectionWarnings,
    });
  }

  const results = [...resultById.values()].sort((a, b) => a.index - b.index);
  const leaves = results.filter((r) => r.isLeaf);

  let worst: SectionResult | null = null;
  for (const l of leaves) {
    if (!worst || l.pathLossPa > worst.pathLossPa) worst = l;
  }

  const worstPathIds: string[] = [];
  if (worst) {
    let cur: SectionResult | undefined = worst;
    const guard = new Set<string>();
    while (cur && !guard.has(cur.section.id)) {
      guard.add(cur.section.id);
      worstPathIds.push(cur.section.id);
      cur = cur.section.parentId ? resultById.get(cur.section.parentId) : undefined;
    }
    worstPathIds.reverse();
  }

  const maxMismatchPercent = options.maxMismatchPercent ?? 10;
  const worstLoss = worst?.pathLossPa ?? 0;
  const mismatches: MismatchRow[] = leaves
    .map((l) => {
      const mismatchPercent = worstLoss > 0 ? ((worstLoss - l.pathLossPa) / worstLoss) * 100 : 0;
      const requiredDampingPa = Math.max(0, worstLoss - l.pathLossPa);
      const ok = mismatchPercent <= maxMismatchPercent + 1e-6;
      const recommendation = ok
        ? "В пределах допуска"
        : requiredDampingPa > 0.5
          ? `Диафрагма или балансировочный клапан на Δp ≈ ${formatRu(requiredDampingPa, 0)} Па (либо уменьшить сечение ветви)`
          : "Увеличить сечение ветви";
      return {
        sectionId: l.section.id,
        name: l.section.name,
        pathLossPa: l.pathLossPa,
        requiredDampingPa,
        mismatchPercent,
        ok,
        recommendation,
      };
    })
    .sort((a, b) => b.mismatchPercent - a.mismatchPercent);

  const totalFlowM3h = results
    .filter((r) => r.section.parentId === null || !byId.has(r.section.parentId))
    .reduce((sum, r) => sum + (Number.isFinite(r.section.flowM3h) ? Math.max(0, r.section.flowM3h) : 0), 0);

  const equipmentLossPa = Math.max(0, options.equipmentLossPa ?? 0);
  const reservePercent = Math.max(0, options.reservePercent ?? 0);
  const requiredPressurePa = (worstLoss + equipmentLossPa) * (1 + reservePercent / 100);

  if (sections.length === 0) {
    return {
      sections: results,
      totalFlowM3h: 0,
      worstLeafId: null,
      worstPathIds: [],
      networkLossPa: 0,
      equipmentLossPa,
      reservePercent,
      requiredPressurePa: 0,
      requiredFlowM3h: 0,
      maxMismatchPercent,
      mismatches: [],
      errors: ["Сеть пуста — добавьте участки или создайте сеть по помещениям системы."],
      warnings: [],
      velocityWarnings: 0,
    };
  }

  return {
    sections: results,
    totalFlowM3h,
    worstLeafId: worst?.section.id ?? null,
    worstPathIds,
    networkLossPa: worstLoss,
    equipmentLossPa,
    reservePercent,
    requiredPressurePa,
    requiredFlowM3h: totalFlowM3h,
    maxMismatchPercent,
    mismatches,
    errors,
    warnings,
    velocityWarnings: results.filter((r) => !r.velocityOk).length,
  };
}
