/**
 * Геометрия разметки помещений на подложке плана этажа:
 * площади в пикселях и метрах, центроиды, проверка соответствия площади таблице.
 * Все координаты — в пикселях исходного изображения плана.
 */

import type { FloorRow, PlanPoint, RoomPlanPlacement, RoomRow } from "../db/db";

/** Допуск проверки площади: 5 % площади помещения, но не менее 0,5 м². */
export const PLAN_AREA_TOLERANCE_REL = 0.05;
export const PLAN_AREA_TOLERANCE_ABS_M2 = 0.5;

export function rectCorners(a: PlanPoint, b: PlanPoint): PlanPoint[] {
  const x1 = Math.min(a.x, b.x);
  const x2 = Math.max(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const y2 = Math.max(a.y, b.y);
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

/** Вершины контура помещения: для прямоугольника — четыре угла по двум противоположным точкам. */
export function placementVertices(placement: RoomPlanPlacement): PlanPoint[] {
  if (placement.kind === "rect") {
    const a = placement.points[0];
    const b = placement.points[1];
    if (!a || !b) return [];
    return rectCorners(a, b);
  }
  return placement.points;
}

/** Площадь многоугольника по формуле шнурования, в квадратных пикселях. */
export function polygonAreaPx2(points: PlanPoint[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** Площадь размещения в м² при известном масштабе px/м; null, если масштаб не задан. */
export function planPlacementAreaM2(placement: RoomPlanPlacement, pxPerM: number | undefined): number | null {
  if (!pxPerM || !Number.isFinite(pxPerM) || pxPerM <= 0) return null;
  const vertices = placementVertices(placement);
  if (vertices.length < 3) return null;
  return polygonAreaPx2(vertices) / (pxPerM * pxPerM);
}

/** Центроид контура (для подписи марки помещения); при вырожденном контуре — среднее вершин. */
export function placementCentroid(placement: RoomPlanPlacement): PlanPoint | null {
  const points = placementVertices(placement);
  if (points.length === 0) return null;
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const cross = a.x * b.y - b.x * a.y;
    area2 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area2) > 1e-6 && points.length >= 3) {
    return { x: cx / (3 * area2), y: cy / (3 * area2) };
  }
  const sx = points.reduce((s, p) => s + p.x, 0);
  const sy = points.reduce((s, p) => s + p.y, 0);
  return { x: sx / points.length, y: sy / points.length };
}

export function planPointDistance(a: PlanPoint, b: PlanPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Принадлежность точки многоугольнику (алгоритм трассировки луча). */
export function pointInPolygon(point: PlanPoint, polygon: PlanPoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    const crosses = a.y > point.y !== b.y > point.y;
    if (crosses && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Расстояние от точки до отрезка, px. */
export function distancePointToSegment(point: PlanPoint, a: PlanPoint, b: PlanPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq <= 1e-12) return planPointDistance(point, a);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** Минимальное расстояние от точки до рёбер контура (отступ от стен), px. */
export function distanceToPolygonEdges(point: PlanPoint, polygon: PlanPoint[]): number {
  if (polygon.length < 2) return Infinity;
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const dist = distancePointToSegment(point, a, b);
    if (dist < min) min = dist;
  }
  return min;
}

export interface PlanAreaCheck {
  planAreaM2: number;
  tableAreaM2: number;
  deltaM2: number;
  deltaPercent: number;
  mismatch: boolean;
}

/** Сравнить площадь помещения на плане (по разметке и масштабу) с площадью в таблице. */
export function checkRoomPlanArea(
  room: Pick<RoomRow, "areaM2" | "planPlacement">,
  floor: Pick<FloorRow, "planPxPerM">,
): PlanAreaCheck | null {
  if (!room.planPlacement) return null;
  const planAreaM2 = planPlacementAreaM2(room.planPlacement, floor.planPxPerM);
  if (planAreaM2 === null) return null;
  const tableAreaM2 = Number.isFinite(room.areaM2) ? Math.max(0, room.areaM2) : 0;
  const deltaM2 = planAreaM2 - tableAreaM2;
  const deltaPercent = tableAreaM2 > 0 ? (Math.abs(deltaM2) / tableAreaM2) * 100 : Math.abs(deltaM2) > 0 ? 100 : 0;
  const tolerance = Math.max(PLAN_AREA_TOLERANCE_ABS_M2, tableAreaM2 * PLAN_AREA_TOLERANCE_REL);
  return {
    planAreaM2,
    tableAreaM2,
    deltaM2,
    deltaPercent,
    mismatch: Math.abs(deltaM2) > tolerance,
  };
}
