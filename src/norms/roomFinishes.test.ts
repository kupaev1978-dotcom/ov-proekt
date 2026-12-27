import { describe, it, expect } from "vitest";
import { OCTAVE_BAND_COUNT } from "./acoustics";
import { ROOM_FINISH_PRESETS, estimatedRoomSurfaceM2, getRoomFinishPreset } from "./roomFinishes";
import { buildVerificationReport } from "./verification";

describe("справочник отделки и верификация акустики помещения", () => {
  it("содержит материалы с коэффициентами по 8 полосам и помечает их «требует сверки»", () => {
    expect(ROOM_FINISH_PRESETS.length).toBeGreaterThanOrEqual(10);
    const ids = new Set(ROOM_FINISH_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(ROOM_FINISH_PRESETS.length);
    for (const preset of ROOM_FINISH_PRESETS) {
      expect(preset.label.length).toBeGreaterThan(3);
      expect(preset.absorption).toHaveLength(OCTAVE_BAND_COUNT);
      expect(preset.absorption.every((v) => v >= 0 && v <= 1)).toBe(true);
      expect(preset.status).toBe("needs_check");
      expect(preset.source.length).toBeGreaterThan(10);
    }
    expect(getRoomFinishPreset("unknown").id).toBe("mixed");
    expect(estimatedRoomSurfaceM2(64)).toBeCloseTo(6 * Math.pow(64, 2 / 3), 9);
    expect(estimatedRoomSurfaceM2(0)).toBe(0);
  });

  it("в отчёте верификации есть новые позиции акустики помещения и сети", () => {
    const report = buildVerificationReport();
    const acoustics = report.groups.find((g) => g.id === "acoustics")!;
    const room = acoustics.items.find((i) => i.name.includes("Эквивалентная площадь звукопоглощения"));
    expect(room?.status).toBe("needs_check");
    expect(room?.valueSummary).toContain("0,161");
    const finishes = acoustics.items.find((i) => i.name.includes("Коэффициенты звукопоглощения"));
    expect(finishes?.status).toBe("needs_check");
    expect(finishes?.valueSummary).toContain("Смешанная отделка");
    const network = acoustics.items.find((i) => i.name.includes("Распространение шума по сети"));
    expect(network?.status).toBe("needs_check");
    expect(network?.valueSummary).toContain("L_Σ");
    // Существующие проверенные значения сохранены.
    expect(acoustics.items.find((i) => i.name.includes("Офисы"))?.status).toBe("verified");
  });
});
