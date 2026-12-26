import { describe, it, expect } from "vitest";
import { purposeLabel, findPurpose, PURPOSE_NORMS } from "./purposes";
import { calcRoomAir, roomVolumeM3, summarizeBuilding } from "../domain/roomCalc";
import type { RoomRow } from "../db/db";

const room = (over: Partial<RoomRow> = {}): RoomRow => ({
  id: "r1",
  floorId: "f1",
  number: "101",
  name: "Офис",
  purpose: "office",
  areaM2: 24,
  heightM: 3,
  ...over,
});

describe("справочник назначений", () => {
  it("у каждого назначения есть хотя бы одна норма", () => {
    for (const p of PURPOSE_NORMS) {
      const hasNorm =
        p.airChangesSupply !== undefined ||
        p.airChangesExhaust !== undefined ||
        p.normPerPersonM3h !== undefined ||
        p.normPerAreaM3h !== undefined;
      expect(hasNorm).toBe(true);
    }
  });

  it("все значения справочника помечены как требующие сверки", () => {
    for (const p of PURPOSE_NORMS) {
      for (const v of [p.airChangesSupply, p.airChangesExhaust, p.normPerPersonM3h, p.normPerAreaM3h]) {
        if (v) expect(v.status).toBe("needs_check");
      }
    }
  });

  it("подпись и синонимы", () => {
    expect(purposeLabel("office")).toBe("Офис");
    expect(findPurpose("санузел")).toBe("bathroom");
    expect(findPurpose("Офис")).toBe("office");
    expect(findPurpose("зона безопасности МГН")).toBe("mgnSafety");
    expect(findPurpose("")).toBeNull();
    expect(findPurpose("марс")).toBeNull();
  });
});

describe("расчёт помещения", () => {
  it("объём = площадь × высота", () => {
    expect(roomVolumeM3({ areaM2: 24, heightM: 3 })).toBe(72);
    expect(roomVolumeM3({ areaM2: -1, heightM: 3 })).toBe(0);
    expect(roomVolumeM3({ areaM2: 24, heightM: NaN })).toBe(0);
  });

  it("офис 24 м² × 3 м, 4 человека: определяющим становится расчёт по полным теплоизбыткам (≈782 м³/ч)", () => {
    const r = calcRoomAir(room({ people: 4 }));
    expect(r.ok).toBe(true);
    expect(r.value!.supplyM3h).toBeCloseTo(782, -1);
    expect(r.value!.exhaustM3h).toBeCloseTo(r.value!.supplyM3h, 1);
    expect(r.value!.chosenBasis).toBe("totalHeat");
    expect(r.value!.bases.length).toBeGreaterThanOrEqual(5);
    expect(r.value!.bases.some((b) => b.kind === "sensibleHeat")).toBe(true);
    // При параметрах А тёплого периода Москвы (t = 23 °C, φ = 55 %) влагосодержание наружного воздуха
    // выше влагосодержания помещения (24 °C, 50 %) — расчёт по влаге не даёт положительной разности d.
    expect(r.warnings.some((w) => w.code === "BAD_DD")).toBe(true);
  });

  it("офис без людей: определяющим становится расчёт по полным теплоизбыткам (≈373 м³/ч)", () => {
    const r = calcRoomAir(room());
    expect(r.ok).toBe(true);
    expect(r.value!.supplyM3h).toBeCloseTo(373, -1);
    expect(r.value!.exhaustM3h).toBeCloseTo(r.value!.supplyM3h, 1);
    expect(r.value!.chosenBasis).toBe("totalHeat");
  });

  it("санузел: только вытяжка 5/ч → 60 м³/ч", () => {
    const r = calcRoomAir(room({ purpose: "bathroom", areaM2: 4 }));
    expect(r.ok).toBe(true);
    expect(r.value!.supplyM3h).toBe(0);
    expect(r.value!.exhaustM3h).toBeCloseTo(60, 1);
  });

  it("кухня: приток 1/ч, вытяжка 6/ч → дисбаланс отрицательный", () => {
    const r = calcRoomAir(room({ purpose: "kitchen", areaM2: 12 }));
    expect(r.ok).toBe(true);
    expect(r.value!.supplyM3h).toBeCloseTo(36, 1);
    expect(r.value!.exhaustM3h).toBeCloseTo(216, 1);
    expect(r.value!.imbalanceM3h).toBeCloseTo(-180, 1);
  });
});

describe("сводка по зданию", () => {
  it("суммирует расходы и группирует системы", () => {
    const rooms = [
      room({ id: "r1", people: 4, supplySystem: "П1", exhaustSystem: "В1" }),
      room({ id: "r2", number: "102", purpose: "bathroom", areaM2: 4, supplySystem: "П1", exhaustSystem: "В1" }),
    ];
    const s = summarizeBuilding(rooms, []);
    expect(s.totalSupplyM3h).toBeCloseTo(782, -1);
    expect(s.totalExhaustM3h).toBeCloseTo(842, -1);
    expect(s.imbalanceM3h).toBeCloseTo(-60, 1);
    const supply = s.systems.find((x) => x.kind === "supply")!;
    const exhaust = s.systems.find((x) => x.kind === "exhaust")!;
    expect(supply.code).toBe("П1");
    expect(supply.roomIds).toEqual(["r1"]);
    expect(exhaust.roomIds).toEqual(["r1", "r2"]);
  });

  it("системы по умолчанию — П1 и В1", () => {
    const s = summarizeBuilding([room({ people: 4 })], []);
    expect(s.systems.map((x) => x.code).sort()).toEqual(["В1", "П1"]);
  });

  it("помещение с нулевым объёмом не валит сводку", () => {
    const s = summarizeBuilding([{ ...room(), areaM2: 0, heightM: 0, people: 0 }], []);
    expect(s.errorCount).toBe(0);
    expect(s.totalSupplyM3h).toBe(0);
    expect(s.totalExhaustM3h).toBe(0);
  });
});
