import { describe, it, expect } from "vitest";
import {
  checkRoomPlanArea,
  placementCentroid,
  placementVertices,
  planPlacementAreaM2,
  planPointDistance,
  polygonAreaPx2,
  rectCorners,
} from "./floorPlan";

describe("геометрия разметки помещений на плане", () => {
  it("прямоугольник по двум точкам даёт четыре угла и площадь", () => {
    const placement = { kind: "rect" as const, points: [{ x: 400, y: 300 }, { x: 0, y: 0 }] };
    expect(rectCorners({ x: 400, y: 300 }, { x: 0, y: 0 })).toEqual([
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 300 },
      { x: 0, y: 300 },
    ]);
    const vertices = placementVertices(placement);
    expect(vertices).toHaveLength(4);
    expect(polygonAreaPx2(vertices)).toBe(120000);
    expect(planPlacementAreaM2(placement, 20)).toBe(300);
    expect(planPlacementAreaM2(placement, 0)).toBeNull();
    expect(planPlacementAreaM2(placement, undefined)).toBeNull();
    expect(placementCentroid(placement)).toEqual({ x: 200, y: 150 });
  });

  it("контур произвольной формы считает площадь и центроид", () => {
    const triangle = { kind: "polygon" as const, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 0, y: 100 }] };
    expect(polygonAreaPx2(triangle.points)).toBeCloseTo(10000, 6);
    expect(planPlacementAreaM2(triangle, 10)).toBeCloseTo(100, 6);
    const centroid = placementCentroid(triangle);
    expect(centroid?.x).toBeCloseTo(66.6667, 3);
    expect(centroid?.y).toBeCloseTo(33.3333, 3);
    expect(planPointDistance({ x: 0, y: 0 }, { x: 300, y: 400 })).toBe(500);
  });

  it("проверяет соответствие площади на плане и в таблице с допуском", () => {
    const floor = { planPxPerM: 20 };
    const placement = { kind: "rect" as const, points: [{ x: 0, y: 0 }, { x: 200, y: 100 }] };
    const ok = checkRoomPlanArea({ areaM2: 50, planPlacement: placement }, floor);
    expect(ok?.planAreaM2).toBe(50);
    expect(ok?.mismatch).toBe(false);
    const bad = checkRoomPlanArea({ areaM2: 60, planPlacement: placement }, floor);
    expect(bad?.mismatch).toBe(true);
    expect(bad?.deltaM2).toBe(-10);
    expect(bad?.deltaPercent).toBeCloseTo(16.6667, 3);
    expect(checkRoomPlanArea({ areaM2: 50 }, floor)).toBeNull();
    expect(checkRoomPlanArea({ areaM2: 50, planPlacement: placement }, {})).toBeNull();
    const small = checkRoomPlanArea(
      { areaM2: 4, planPlacement: { kind: "rect", points: [{ x: 0, y: 0 }, { x: 40, y: 40 }] } },
      { planPxPerM: 20 },
    );
    expect(small?.planAreaM2).toBe(4);
    expect(small?.mismatch).toBe(false);
  });
});
