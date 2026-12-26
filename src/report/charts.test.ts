import { describe, it, expect } from "vitest";
import type { FloorRow, RoomRow } from "../db/db";
import { floorPlanUnderlaySvg } from "./charts";
import { svgImageDataUrls } from "./svgToPdf";

describe("подложка плана этажа с марками помещений", () => {
  it("вставляет изображение подложки, контур и марку помещения", () => {
    const floor: FloorRow = {
      id: "f1",
      buildingId: "b1",
      number: 1,
      planImage: "data:image/png;base64,AAAA",
      planWidthPx: 400,
      planHeightPx: 300,
      planPxPerM: 20,
    };
    const rooms: RoomRow[] = [
      {
        id: "r1",
        floorId: "f1",
        number: "101",
        name: "Офис",
        purpose: "office",
        areaM2: 25,
        heightM: 3,
        planPlacement: { kind: "rect", points: [{ x: 0, y: 0 }, { x: 100, y: 100 }] },
      },
      { id: "r2", floorId: "f1", number: "102", name: "Коридор", purpose: "corridor", areaM2: 12, heightM: 3 },
    ];
    const svg = floorPlanUnderlaySvg(floor, rooms);
    expect(svg).toContain('viewBox="0 0 400 300"');
    expect(svg).toContain('<image href="data:image/png;base64,AAAA"');
    expect(svg).toContain('points="0.0,0.0 100.0,0.0 100.0,100.0 0.0,100.0"');
    expect(svg).toContain("101 · Офис");
    expect(svg).toContain("#0f766e");
    expect(svg).not.toContain("102 · Коридор");
    expect(svgImageDataUrls(svg)).toEqual(["data:image/png;base64,AAAA"]);

    const mismatched = floorPlanUnderlaySvg(floor, [
      { ...rooms[0]!, areaM2: 10 },
    ]);
    expect(mismatched).toContain("#b45309");
  });
});
