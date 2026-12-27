/**
 * Автоматическая расстановка решёток и диффузоров на плане этажа:
 * по требуемому расходу притока/вытяжки, подобранному типоразмеру и допустимой
 * скорости определяет количество и точки установки внутри контура помещения
 * с отступом от стен. Возвращает позиции для сохранения в planEquipment.
 */

import type { PlanEquipmentItem, PlanEquipmentKind, PlanPoint } from "../db/db";
import {
  evaluateGrille,
  selectGrilles,
  type GrilleCandidate,
  type GrilleCandidateResult,
} from "../core/equipmentSelection";
import { formatRu } from "../core/units";
import { parseSavedSelection } from "./equipment";
import {
  distanceToPolygonEdges,
  placementCentroid,
  placementVertices,
  planPointDistance,
  pointInPolygon,
  polygonAreaPx2,
} from "./floorPlan";
import type { ProjectData } from "./projectService";

export type AutoPlaceSide = "supply" | "exhaust" | "both";

export interface AutoPlaceAirDistributorsOptions {
  floorId: string;
  side: AutoPlaceSide;
  /** Каталог решёток/диффузоров для помещений без сохранённого подбора. */
  fallbackCandidates?: GrilleCandidate[];
  /** Принудительно выбранный типоразмер для помещений без сохранённого подбора. */
  preferredCandidateId?: string;
  /** Допустимая скорость в живом сечении, м/с; не задана — по паспорту типоразмера. */
  maxVelocityMs?: number;
  /** Отступ от стен, м (по умолчанию 0,5 м; без масштаба плана — условный). */
  wallOffsetM?: number;
}

export interface AutoPlaceRoomOutcome {
  roomId: string;
  roomNumber: string;
  roomName: string;
  side: "supply" | "exhaust";
  ok: boolean;
  placed: number;
  countCalculated: number;
  model?: string;
  kind?: PlanEquipmentKind;
  velocityMs?: number;
  issues: string[];
}

export interface AutoPlaceAirDistributorsResult {
  items: Omit<PlanEquipmentItem, "id">[];
  rooms: AutoPlaceRoomOutcome[];
  /** Помещения, в которых автоматическая расстановка дала позиции (их прежние решётки/диффузоры заменяются). */
  processedRoomIds: string[];
  issues: string[];
  assumptions: string[];
  usedRelativeOffset: boolean;
}

const DEFAULT_WALL_OFFSET_M = 0.5;
const RELATIVE_WALL_OFFSET = 0.08;

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function gridPointsInside(
  vertices: PlanPoint[],
  centroid: PlanPoint | null,
  offsetPx: number,
): PlanPoint[] {
  if (vertices.length < 3) return [];
  const xs = vertices.map((p) => p.x);
  const ys = vertices.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const width = maxX - minX;
  const height = maxY - minY;
  if (!(width > 0) || !(height > 0)) return [];
  const step = Math.max(0.5, Math.min(width, height) / 48);
  const points: PlanPoint[] = [];
  for (let y = minY + step / 2; y < maxY; y += step) {
    for (let x = minX + step / 2; x < maxX; x += step) {
      const p = { x, y };
      if (!pointInPolygon(p, vertices)) continue;
      if (distanceToPolygonEdges(p, vertices) + 1e-6 < offsetPx) continue;
      points.push(p);
    }
  }
  if (centroid && pointInPolygon(centroid, vertices) && distanceToPolygonEdges(centroid, vertices) + 1e-6 >= offsetPx) {
    points.push(centroid);
  }
  return points;
}

function pickDevicePoints(
  vertices: PlanPoint[],
  count: number,
  offsetPx: number,
  centroid: PlanPoint | null,
  avoidPoints: PlanPoint[],
): PlanPoint[] {
  const candidates = gridPointsInside(vertices, centroid, offsetPx);
  if (candidates.length === 0 || count <= 0) return [];
  const selected: PlanPoint[] = [];
  while (selected.length < count && candidates.length > 0) {
    let bestIndex = 0;
    if (selected.length === 0 && avoidPoints.length === 0) {
      const ref = centroid ?? candidates[0]!;
      let bestDist = Infinity;
      for (let i = 0; i < candidates.length; i++) {
        const d = planPointDistance(candidates[i]!, ref);
        if (d < bestDist) {
          bestDist = d;
          bestIndex = i;
        }
      }
    } else {
      let bestMinDist = -1;
      for (let i = 0; i < candidates.length; i++) {
        const p = candidates[i]!;
        let minDist = Infinity;
        for (const s of selected) minDist = Math.min(minDist, planPointDistance(p, s));
        for (const a of avoidPoints) minDist = Math.min(minDist, planPointDistance(p, a));
        if (minDist > bestMinDist) {
          bestMinDist = minDist;
          bestIndex = i;
        }
      }
    }
    selected.push(candidates[bestIndex]!);
    candidates.splice(bestIndex, 1);
  }
  return selected;
}

function sideLabel(side: "supply" | "exhaust"): string {
  return side === "supply" ? "приток" : "вытяжка";
}

function planKindOf(grille: GrilleCandidate): PlanEquipmentKind {
  return grille.grilleType === "ceilingDiffuser" || grille.grilleType === "slotDiffuser" ? "diffuser" : "grille";
}

function candidateLabel(grille: GrilleCandidate): string {
  const brand = grille.brand && grille.brand !== "—" ? `${grille.brand} ` : "";
  return `${brand}${grille.model}`.trim() || grille.name;
}

function selectCatalogCandidate(
  candidates: GrilleCandidate[],
  side: "supply" | "exhaust",
  flowM3h: number,
  maxVelocityMs: number | undefined,
  preferredId: string | undefined,
): { grille: GrilleCandidate; evaluated: GrilleCandidateResult } | null {
  if (preferredId) {
    const preferred = candidates.find((c) => c.id === preferredId);
    if (preferred) {
      return { grille: preferred, evaluated: evaluateGrille(preferred, { flowM3h, maxVelocityMs }) };
    }
  }
  const matching = candidates.filter((c) =>
    side === "supply"
      ? c.grilleType === "supplyGrille" || c.grilleType === "ceilingDiffuser" || c.grilleType === "slotDiffuser"
      : c.grilleType === "exhaustGrille",
  );
  const pool = matching.length > 0 ? matching : candidates;
  if (pool.length === 0) return null;
  const results = selectGrilles(pool, { flowM3h, maxVelocityMs });
  const chosen = results.find((r) => r.ok) ?? results[0];
  return chosen ? { grille: chosen.grille, evaluated: chosen } : null;
}

/** Рассчитать и разместить решётки/диффузоры на плане этажа. */
export function autoPlaceAirDistributors(
  data: ProjectData,
  opts: AutoPlaceAirDistributorsOptions,
): AutoPlaceAirDistributorsResult {
  const floor = data.floors.find((f) => f.id === opts.floorId);
  const issues: string[] = [];
  const outcomes: AutoPlaceRoomOutcome[] = [];
  const items: Omit<PlanEquipmentItem, "id">[] = [];
  const assumptions: string[] = [
    "Количество воздухораспределителей определено по N = ceil(L / (3600·A_жив·v_доп)), где v_доп — минимальная из паспортной скорости типоразмера и заданного предела; скорость в живом сечении проверена.",
    "Точки установки выбраны внутри контура помещения с отступом от стен; при наличии масштаба плана отступ задаётся в метрах, без масштаба — условно 8 % от меньшего размера помещения.",
    "Типоразмеры взяты из сохранённых подборов решёток/диффузоров помещений; при их отсутствии — из каталога по требуемому расходу и допустимой скорости (или выбранный пользователем типоразмер).",
    "Автоматически размещённые решётки и диффузоры сохраняются в planEquipment с привязкой к системе и помещению и учитываются в DXF-экспорте, IFC-обмене и отчёте; позиции можно перетаскивать и удалять.",
  ];

  if (!floor) {
    return { items, rooms: outcomes, processedRoomIds: [], issues: ["Этаж не найден."], assumptions, usedRelativeOffset: false };
  }
  const floorRooms = data.rooms.filter((r) => r.floorId === floor.id);
  if (floorRooms.length === 0) {
    return {
      items,
      rooms: outcomes,
      processedRoomIds: [],
      issues: ["На этаже нет помещений — добавьте помещения и разметку на плане."],
      assumptions,
      usedRelativeOffset: false,
    };
  }

  const sides: ("supply" | "exhaust")[] = opts.side === "both" ? ["supply", "exhaust"] : [opts.side];
  const maxVelocityMs =
    opts.maxVelocityMs !== undefined && Number.isFinite(opts.maxVelocityMs) && opts.maxVelocityMs > 0
      ? opts.maxVelocityMs
      : undefined;
  const wallOffsetM = Math.max(0, finiteOr(opts.wallOffsetM, DEFAULT_WALL_OFFSET_M));
  const hasScale = Boolean(floor.planPxPerM && Number.isFinite(floor.planPxPerM) && floor.planPxPerM > 0);
  const candidates = opts.fallbackCandidates ?? [];
  const parsedSelections = data.selections
    .map((row) => parseSavedSelection(row))
    .filter((sel): sel is NonNullable<ReturnType<typeof parseSavedSelection>> => sel !== null);
  const summaryByRoom = new Map(data.summary.rooms.map((r) => [r.room.id, r]));
  const placedByRoom = new Map<string, PlanPoint[]>();
  let usedRelativeOffset = false;

  for (const room of floorRooms) {
    const summaryEntry = summaryByRoom.get(room.id);
    const placement = room.planPlacement;
    const vertices = placement ? placementVertices(placement) : [];
    const polygonValid = vertices.length >= 3 && polygonAreaPx2(vertices) > 1e-6;
    const centroid = placement && polygonValid ? placementCentroid(placement) : null;
    for (const side of sides) {
      const flowM3h =
        summaryEntry?.result.ok && summaryEntry.result.value
          ? side === "supply"
            ? summaryEntry.result.value.supplyM3h
            : summaryEntry.result.value.exhaustM3h
          : 0;
      const sideTitle = sideLabel(side);
      const baseOutcome: AutoPlaceRoomOutcome = {
        roomId: room.id,
        roomNumber: room.number,
        roomName: room.name,
        side,
        ok: false,
        placed: 0,
        countCalculated: 0,
        issues: [],
      };
      if (!(flowM3h > 0) || !polygonValid) {
        const parts: string[] = [];
        if (!(flowM3h > 0)) parts.push(`отсутствует требуемый расход (${sideTitle})`);
        if (!polygonValid) parts.push("разметка помещения на плане не задана");
        const message = `Помещение ${room.number}: ${parts.join(", ")} — автоматическая расстановка (${sideTitle}) не выполнена.`;
        baseOutcome.issues.push(message);
        outcomes.push(baseOutcome);
        issues.push(message);
        continue;
      }

      const saved = parsedSelections.find(
        (s) => s.kind === "grille" && s.roomId === room.id && s.side === side,
      );
      let chosen: GrilleCandidate | undefined;
      let evaluated: GrilleCandidateResult | undefined;
      let sourceLabel = "";
      if (saved && saved.kind === "grille") {
        chosen = saved.selected.grille;
        evaluated = evaluateGrille(chosen, { flowM3h, maxVelocityMs });
        sourceLabel = "сохранённый подбор";
      } else {
        const picked = selectCatalogCandidate(
          candidates,
          side,
          flowM3h,
          maxVelocityMs,
          opts.preferredCandidateId,
        );
        if (picked) {
          chosen = picked.grille;
          evaluated = picked.evaluated;
          sourceLabel = opts.preferredCandidateId ? "выбранный типоразмер" : "подбор по каталогу";
        }
      }
      if (!chosen || !evaluated) {
        const message = `Помещение ${room.number}: не подобран типоразмер решётки/диффузора (${sideTitle}) — выполните подбор в разделе «Оборудование» или выберите типоразмер из каталога.`;
        baseOutcome.issues.push(message);
        outcomes.push(baseOutcome);
        issues.push(message);
        continue;
      }
      if (!(chosen.freeAreaM2 > 0)) {
        const message = `Помещение ${room.number}: у типоразмера ${candidateLabel(chosen)} не задано живое сечение — расстановка (${sideTitle}) не выполнена.`;
        baseOutcome.issues.push(message);
        outcomes.push(baseOutcome);
        issues.push(message);
        continue;
      }

      const count = Math.max(1, evaluated.count);
      const offsetPx = hasScale
        ? wallOffsetM * (floor.planPxPerM ?? 0)
        : Math.min(
            Math.max(...vertices.map((p) => p.x)) - Math.min(...vertices.map((p) => p.x)),
            Math.max(...vertices.map((p) => p.y)) - Math.min(...vertices.map((p) => p.y)),
          ) * RELATIVE_WALL_OFFSET;
      if (!hasScale && offsetPx > 0) usedRelativeOffset = true;
      const avoid = placedByRoom.get(room.id) ?? [];
      const points = pickDevicePoints(vertices, count, offsetPx, centroid, avoid);
      const outcome: AutoPlaceRoomOutcome = {
        ...baseOutcome,
        countCalculated: count,
        model: candidateLabel(chosen),
        kind: planKindOf(chosen),
        velocityMs: evaluated.velocityMs,
      };
      if (points.length === 0) {
        const message = `Помещение ${room.number} (${sideTitle}): не удалось разместить воздухораспределители внутри контура с отступом ${hasScale ? `${formatRu(wallOffsetM, 2)} м` : "от стен"} — уменьшите отступ или проверьте разметку.`;
        outcome.issues.push(message);
        outcomes.push(outcome);
        issues.push(message);
        continue;
      }
      if (points.length < count) {
        const message = `Помещение ${room.number} (${sideTitle}): размещено ${points.length} из ${count} — внутри контура с отступом недостаточно места для остальных.`;
        outcome.issues.push(message);
        issues.push(message);
      }
      const systemCode = side === "supply" ? room.supplySystem?.trim() || "П1" : room.exhaustSystem?.trim() || "В1";
      const label = candidateLabel(chosen);
      const kind = planKindOf(chosen);
      for (const p of points) {
        items.push({
          kind,
          systemCode,
          roomId: room.id,
          label,
          x: round1(p.x),
          y: round1(p.y),
        });
      }
      placedByRoom.set(room.id, [...avoid, ...points]);
      outcome.placed = points.length;
      outcome.ok = points.length === count && outcome.issues.length === 0;
      if (!outcome.ok && outcome.issues.length === 0) {
        outcome.issues.push(
          `Помещение ${room.number} (${sideTitle}): размещено ${points.length} из ${count} (${sourceLabel}).`,
        );
      }
      outcomes.push(outcome);
    }
  }

  if (issues.length === 0 && items.length === 0) {
    issues.push("Нет помещений, для которых выполнены условия расстановки (разметка плана и требуемый расход).");
  }
  const processedRoomIds = [...new Set(items.map((it) => it.roomId).filter((id): id is string => Boolean(id)))];
  if (usedRelativeOffset) {
    assumptions.push(
      "Масштаб плана этажа не задан — отступ от стен принят условно (8 % от меньшего размера помещения); для точного отступа откалибруйте масштаб плана.",
    );
  }
  return { items, rooms: outcomes, processedRoomIds, issues, assumptions, usedRelativeOffset };
}
