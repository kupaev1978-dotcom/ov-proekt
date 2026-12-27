import { describe, it, expect } from "vitest";
import {
  aWeightedLevelDb,
  calcSystemAcoustics,
  ductAttenuationPerM,
  fanOctavePowerFromDba,
  selectSilencers,
  silencerFlowAreaM2,
  type AcousticInput,
  type SilencerCandidate,
} from "./acoustics";
import { OCTAVE_BAND_COUNT } from "../norms/acoustics";

function baseInput(overrides: Partial<AcousticInput> = {}): AcousticInput {
  return {
    systemCode: "П1",
    name: "Приточная система П1",
    sourceDba: 80,
    ductLengthM: 10,
    ductEquivalentDiameterMm: 315,
    receiverDistanceM: 2,
    terminalCount: 1,
    silencerCount: 0,
    silencerReductionDba: 0,
    presetId: "office",
    applyHvacCorrection: true,
    ...overrides,
  };
}

const strongSilencer: SilencerCandidate = {
  id: "s-strong",
  brand: "ДЕМО",
  model: "ШГ-315-900",
  name: "Шумоглушитель 315",
  shape: "round",
  diameterMm: 315,
  lengthMm: 900,
  ratedFlowM3h: 2000,
  pressureDropPa: 28,
  noiseReductionDba: 30,
  maxVelocityMs: 8,
  source: "тест",
  date: "2026-01-01",
};

const weakSilencer: SilencerCandidate = {
  ...strongSilencer,
  id: "s-weak",
  model: "ШГ-315-слабый",
  noiseReductionDba: 10,
};

const smallSilencer: SilencerCandidate = {
  ...strongSilencer,
  id: "s-small",
  model: "ШГ-100",
  diameterMm: 100,
  ratedFlowM3h: 150,
  noiseReductionDba: 30,
};

describe("акустика: октавный расчёт", () => {
  it("восстанавливает спектр по L_A так, что сумма с коррекцией A совпадает", () => {
    const levels = fanOctavePowerFromDba(78);
    expect(levels).toHaveLength(OCTAVE_BAND_COUNT);
    expect(aWeightedLevelDb(levels)).toBeCloseTo(78, 6);
  });

  it("естественное затухание растёт с частотой и уменьшается с диаметром", () => {
    expect(ductAttenuationPerM(315, 4)).toBeGreaterThan(ductAttenuationPerM(315, 0));
    expect(ductAttenuationPerM(200, 4)).toBeGreaterThan(ductAttenuationPerM(1000, 4));
  });

  it("затухание в воздуховодах соответствует таблице 7.1 СП 271 (круглое сечение)", () => {
    // Полосы 63…8000 Гц; строки 75–200, 210–400, 410–800, 810–1600 мм.
    expect(ductAttenuationPerM(200, 4)).toBeCloseTo(0.3, 6);
    expect(ductAttenuationPerM(315, 0)).toBeCloseTo(0.06, 6);
    expect(ductAttenuationPerM(315, 1)).toBeCloseTo(0.1, 6);
    expect(ductAttenuationPerM(315, 4)).toBeCloseTo(0.2, 6);
    expect(ductAttenuationPerM(500, 6)).toBeCloseTo(0.15, 6);
    expect(ductAttenuationPerM(1000, 4)).toBeCloseTo(0.06, 6);
    expect(ductAttenuationPerM(1600, 0)).toBeCloseTo(0.03, 6);
    // Для диаметров свыше 1600 мм принята строка 810–1600 мм (допущение).
    expect(ductAttenuationPerM(2000, 4)).toBeCloseTo(0.06, 6);
  });

  it("без глушителя уровень выше предела, с глушителем — в пределах", () => {
    const noSilencer = calcSystemAcoustics(baseInput());
    expect(noSilencer.ok).toBe(true);
    expect(noSilencer.value).not.toBeNull();
    const v0 = noSilencer.value!;
    expect(v0.estimatedDba).toBeGreaterThan(v0.limitDba);
    expect(v0.checks.every((c) => c.ok)).toBe(false);
    expect(v0.requiredReductionDba).toBeGreaterThan(10);
    // печать с поправкой −5 дБ для систем вентиляции: предел 45 дБА вместо 50
    expect(v0.limitDba).toBe(45);
    expect(v0.limitDb[0]).toBe(66);

    const withSilencer = calcSystemAcoustics(baseInput({ silencerCount: 1, silencerReductionDba: 30 }));
    const v1 = withSilencer.value!;
    expect(v1.checks.every((c) => c.ok)).toBe(true);
    expect(v1.estimatedDba).toBeLessThan(v0.estimatedDba);
  });

  it("учитывает количество выпусков и расстояние до расчётной точки", () => {
    const single = calcSystemAcoustics(baseInput({ receiverDistanceM: 1, terminalCount: 1 })).value!;
    const double = calcSystemAcoustics(baseInput({ receiverDistanceM: 1, terminalCount: 2 })).value!;
    const farther = calcSystemAcoustics(baseInput({ receiverDistanceM: 4, terminalCount: 1 })).value!;
    expect(double.estimatedDba - single.estimatedDba).toBeCloseTo(10 * Math.log10(2), 5);
    expect(single.estimatedDba - farther.estimatedDba).toBeCloseTo(20 * Math.log10(4), 5);
  });

  it("возвращает ошибку при некорректных данных", () => {
    const bad = calcSystemAcoustics(baseInput({ sourceDba: -1 }));
    expect(bad.ok).toBe(false);
    expect(bad.errors[0]?.code).toBe("BAD_SOURCE");
    const badDuct = calcSystemAcoustics(baseInput({ ductEquivalentDiameterMm: 0 }));
    expect(badDuct.ok).toBe(false);
  });

  it("учитывает отделку помещения по октавам: A, T, R и отражённый звук", () => {
    const finishes = [
      { name: "Стены", areaM2: 80, absorption: [0.1, 0.12, 0.15, 0.18, 0.2, 0.22, 0.24, 0.24] },
      { name: "Потолок", areaM2: 20, absorption: [0.2, 0.45, 0.65, 0.75, 0.8, 0.8, 0.8, 0.75] },
    ];
    const free = calcSystemAcoustics(baseInput({ receiverDistanceM: 2 })).value!;
    const room = calcSystemAcoustics(
      baseInput({ receiverDistanceM: 2, roomVolumeM3: 100, roomFinishes: finishes }),
    ).value!;
    expect(room.roomAcoustics).not.toBeNull();
    expect(room.spreadingModel).toBe("room");
    expect(room.roomConstantByBandM2).toHaveLength(8);
    const ra = room.roomAcoustics!;
    expect(ra.totalSurfaceM2).toBe(100);
    const area500 = 80 * 0.18 + 20 * 0.75;
    expect(ra.equivalentAbsorptionAreaM2[3]).toBeCloseTo(area500, 9);
    expect(ra.reverberationTimeSec[3]).toBeCloseTo((0.161 * 100) / area500, 9);
    expect(room.roomConstantM2).toBeCloseTo((100 * (area500 / 100)) / (1 - area500 / 100), 6);
    // Отражённый звук помещения повышает уровень по сравнению со свободным полем.
    expect(room.estimatedDba).toBeGreaterThan(free.estimatedDba);
    expect(room.warnings.some((w) => w.includes("отделке"))).toBe(true);
    const badRoom = calcSystemAcoustics(baseInput({ roomFinishes: finishes }));
    expect(badRoom.ok).toBe(false);
    expect(badRoom.errors[0]?.code).toBe("BAD_ROOM");
  });

  it("распространяет октавные уровни по сети до выпусков и суммирует источники", () => {
    const networkSections = [
      { id: "s1", name: "Магистраль", parentId: null, lengthM: 10, equivalentDiameterMm: 400 },
      {
        id: "s2",
        name: "Ветвь 1",
        parentId: "s1",
        lengthM: 5,
        equivalentDiameterMm: 250,
        roomId: "r1",
        terminalKind: "grille" as const,
        terminalLabel: "Решётка П1",
      },
      {
        id: "s3",
        name: "Ветвь 2",
        parentId: "s1",
        lengthM: 20,
        equivalentDiameterMm: 250,
        roomId: "r2",
        terminalKind: "diffuser" as const,
        terminalLabel: "Диффузор П1",
      },
    ];
    const input = baseInput({
      ductLengthM: 0,
      networkSections,
      receiverDistanceM: 2,
    });
    const res = calcSystemAcoustics(input);
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.network).not.toBeNull();
    const net = v.network!;
    expect(net.terminals).toHaveLength(2);
    const t1 = net.terminals.find((t) => t.sectionId === "s2")!;
    const t2 = net.terminals.find((t) => t.sectionId === "s3")!;
    expect(t1.pathSectionIds).toEqual(["s1", "s2"]);
    expect(t2.pathSectionIds).toEqual(["s1", "s3"]);
    expect(t1.pathDuctAttenuationDb[4]!).toBeGreaterThan(0);
    expect(t2.terminalPowerDb[4]!).toBeLessThan(t1.terminalPowerDb[4]!);
    const expectedSum =
      10 * Math.log10(Math.pow(10, t1.receiverLpDb[4]! / 10) + Math.pow(10, t2.receiverLpDb[4]! / 10));
    expect(net.summedLpDb[4]).toBeCloseTo(expectedSum, 6);
    expect(v.estimatedLpDb[4]).toBeCloseTo(expectedSum, 6);
    expect(net.includedTerminalIds).toEqual(["s2", "s3"]);

    const onlyRoom2 = calcSystemAcoustics({ ...input, roomId: "r2" }).value!;
    expect(onlyRoom2.network!.targetRoomMatched).toBe(true);
    expect(onlyRoom2.network!.includedTerminalIds).toEqual(["s3"]);
    expect(onlyRoom2.estimatedLpDb[4]).toBeCloseTo(t2.receiverLpDb[4]!, 6);

    const noDuct = baseInput({ ductLengthM: 0, receiverDistanceM: 2, terminalCount: 1 });
    const one = calcSystemAcoustics(noDuct).value!;
    const two = calcSystemAcoustics({
      ...noDuct,
      extraSources: [{ id: "x2", label: "Второй источник", sourceDba: 80 }],
    }).value!;
    expect(two.sourceDba - one.sourceDba).toBeCloseTo(10 * Math.log10(2), 6);
    expect(two.estimatedDba - one.estimatedDba).toBeCloseTo(10 * Math.log10(2), 6);
    expect(two.warnings.some((w) => w.includes("Дополнительные источники"))).toBe(true);
  });
});

describe("подбор шумоглушителей", () => {
  it("считает площадь живого сечения и скорость", () => {
    expect(silencerFlowAreaM2(strongSilencer)).toBeCloseTo((Math.PI * 0.315 * 0.315) / 4, 6);
    expect(silencerFlowAreaM2({ ...strongSilencer, shape: "rect", widthMm: 400, heightMm: 200 })).toBeCloseTo(0.08, 6);
  });

  it("выбирает глушитель, обеспечивающий предельные уровни", () => {
    const results = selectSilencers([weakSilencer, strongSilencer, smallSilencer], baseInput(), {
      flowM3h: 1000,
      ductEquivalentDiameterMm: 315,
      count: 1,
    });
    expect(results).toHaveLength(3);
    expect(results[0]!.item.id).toBe("s-strong");
    expect(results[0]!.ok).toBe(true);
    expect(results[0]!.estimatedDba).not.toBeNull();
    expect(results[0]!.achievedReductionDba).toBeGreaterThan(10);

    const weak = results.find((r) => r.item.id === "s-weak")!;
    expect(weak.ok).toBe(false);
    expect(weak.issues.some((s) => s.includes("Не обеспечивает"))).toBe(true);

    const small = results.find((r) => r.item.id === "s-small")!;
    expect(small.velocityMs).not.toBeNull();
    expect(small.velocityOk).toBe(false);
    expect(small.flowOk).toBe(false);
    expect(small.issues.some((s) => s.includes("Скорость"))).toBe(true);
    expect(small.warnings.some((s) => s.includes("Типоразмер"))).toBe(true);
  });

  it("учитывает сеть и отделку помещения при подборе шумоглушителя", () => {
    const input = baseInput({
      ductLengthM: 0,
      receiverDistanceM: 2,
      roomVolumeM3: 72,
      roomLabel: "101 · Офис",
      roomFinishes: [
        {
          name: "Смешанная отделка",
          areaM2: 54,
          absorption: [0.1, 0.12, 0.15, 0.18, 0.2, 0.22, 0.24, 0.24],
        },
      ],
      networkSections: [
        { id: "m", name: "Магистраль", parentId: null, lengthM: 8, equivalentDiameterMm: 400 },
        {
          id: "b1",
          name: "Ветвь 1",
          parentId: "m",
          lengthM: 4,
          equivalentDiameterMm: 250,
          roomId: "r1",
          terminalKind: "grille",
          terminalLabel: "Решётка П1",
        },
      ],
    });
    const results = selectSilencers([weakSilencer, strongSilencer], input, {
      flowM3h: 1000,
      ductEquivalentDiameterMm: 315,
      count: 1,
    });
    const weak = results.find((r) => r.item.id === "s-weak")!;
    const strong = results.find((r) => r.item.id === "s-strong")!;
    expect(strong.acoustics?.network?.terminals).toHaveLength(1);
    expect(strong.acoustics?.roomAcoustics).not.toBeNull();
    expect(strong.acoustics?.network?.includedTerminalIds).toEqual(["b1"]);
    expect(weak.estimatedDba).not.toBeNull();
    expect(strong.estimatedDba).not.toBeNull();
    expect(weak.estimatedDba!).toBeGreaterThan(strong.estimatedDba!);
    expect(strong.estimatedDba!).toBeLessThan(calcSystemAcoustics(input).value!.estimatedDba);
  });
});
