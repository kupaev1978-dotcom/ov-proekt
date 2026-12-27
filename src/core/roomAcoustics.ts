/**
 * Акустика помещения: эквивалентная площадь звукопоглощения и время реверберации
 * по октавным полосам 63…8000 Гц по заданной отделке поверхностей.
 * A_i = Σ(α_ij · S_j), α_i = A_i / S, T_i = 0,161·V/A_i (формула Сэбина, справочная методика).
 */

import { OCTAVE_BAND_COUNT, OCTAVE_BANDS_HZ, SABINE_CONSTANT } from "../norms/acoustics";
import { ROOM_ACOUSTICS_METHOD_SOURCE, ROOM_FINISHES_SOURCE } from "../norms/roomFinishes";
import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export interface RoomFinishRow {
  id?: string;
  name: string;
  presetId?: string;
  areaM2: number;
  /** Коэффициенты звукопоглощения 63…8000 Гц (0…1). */
  absorption: number[];
}

export interface RoomAcousticsInput {
  roomId?: string;
  roomLabel?: string;
  volumeM3: number;
  finishes: RoomFinishRow[];
}

export interface RoomAcousticsResult {
  bandsHz: number[];
  volumeM3: number;
  totalSurfaceM2: number;
  finishCount: number;
  /** Эквивалентная площадь звукопоглощения A, м², по полосам. */
  equivalentAbsorptionAreaM2: number[];
  /** Средний коэффициент звукопоглощения α = A/S. */
  meanAbsorption: number[];
  /** Время реверберации T, с, по полосам. */
  reverberationTimeSec: (number | null)[];
}

export function calcRoomAcoustics(input: RoomAcousticsInput): CalcResult<RoomAcousticsResult> {
  const unit = "с";
  const bad = (code: string, message: string) => failure<RoomAcousticsResult>(code, message, unit);

  if (!Number.isFinite(input.volumeM3) || input.volumeM3 <= 0) {
    return bad("BAD_VOLUME", "Объём помещения должен быть положительным числом, м³.");
  }
  if (!Array.isArray(input.finishes) || input.finishes.length === 0) {
    return bad("BAD_FINISHES", "Добавьте хотя бы одну строку отделки помещения (материал, площадь, коэффициенты звукопоглощения).");
  }

  const rows: { name: string; areaM2: number; absorption: number[] }[] = [];
  for (let i = 0; i < input.finishes.length; i++) {
    const row = input.finishes[i]!;
    const n = i + 1;
    const name = (row.name ?? "").trim() || `Отделка ${n}`;
    if (!Number.isFinite(row.areaM2) || row.areaM2 < 0) {
      return bad("BAD_FINISHES", `Строка отделки ${n} («${name}»): площадь должна быть неотрицательным числом, м².`);
    }
    if (!Array.isArray(row.absorption) || row.absorption.length !== OCTAVE_BAND_COUNT) {
      return bad("BAD_FINISHES", `Строка отделки ${n} («${name}»): задайте коэффициенты звукопоглощения по ${OCTAVE_BAND_COUNT} октавным полосам.`);
    }
    if (!row.absorption.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) {
      return bad("BAD_FINISHES", `Строка отделки ${n} («${name}»): коэффициенты звукопоглощения должны быть в пределах 0…1.`);
    }
    if (row.areaM2 > 0) {
      rows.push({ name, areaM2: row.areaM2, absorption: row.absorption.slice() });
    }
  }
  const totalSurfaceM2 = rows.reduce((sum, r) => sum + r.areaM2, 0);
  if (!(totalSurfaceM2 > 0)) {
    return bad("BAD_FINISHES", "Суммарная площадь отделки должна быть больше нуля.");
  }

  const equivalentAbsorptionAreaM2 = OCTAVE_BANDS_HZ.map((_f, i) =>
    rows.reduce((sum, row) => sum + row.areaM2 * (row.absorption[i] ?? 0), 0),
  );
  const meanAbsorption = equivalentAbsorptionAreaM2.map((a) => a / totalSurfaceM2);
  const reverberationTimeSec = equivalentAbsorptionAreaM2.map((a) =>
    a > 1e-9 ? (SABINE_CONSTANT * input.volumeM3) / a : null,
  );

  const midIndex = OCTAVE_BANDS_HZ.indexOf(500);
  const midA = equivalentAbsorptionAreaM2[midIndex] ?? 0;
  const midT = reverberationTimeSec[midIndex];

  const steps: CalcStep[] = [
    {
      formula: "A_i = Σ(α_ij · S_j)",
      substitution: `V = ${formatRu(input.volumeM3, 1)} м³; S = ${formatRu(totalSurfaceM2, 1)} м²; строк отделки: ${rows.length}`,
      result: `${formatRu(equivalentAbsorptionAreaM2[0] ?? 0, 2)} … ${formatRu(equivalentAbsorptionAreaM2[OCTAVE_BAND_COUNT - 1] ?? 0, 2)}`,
      unit: "м²",
      note: "Эквивалентная площадь звукопоглощения по октавам 63…8000 Гц.",
    },
    {
      formula: "T_i = 0,161 · V / A_i",
      substitution: `V = ${formatRu(input.volumeM3, 1)} м³; A(500 Гц) = ${formatRu(midA, 2)} м²`,
      result: midT !== null && midT !== undefined ? formatRu(midT, 2) : "—",
      unit: "с",
      note: "Формула Сэбина для диффузного поля; коэффициенты звукопоглощения отделки — справочные, требуют сверки.",
    },
  ];

  const warnings = [
    `Коэффициенты звукопоглощения отделки приняты по справочным значениям (${ROOM_FINISHES_SOURCE}); для проектного расчёта уточнить по паспортам материалов.`,
    "Время реверберации рассчитано по формуле Сэбина для диффузного поля; при сильно неоднородном распределении поглощения и для помещений сложной формы требуется проверка по детальной методике.",
  ];

  const value: RoomAcousticsResult = {
    bandsHz: [...OCTAVE_BANDS_HZ],
    volumeM3: input.volumeM3,
    totalSurfaceM2,
    finishCount: rows.length,
    equivalentAbsorptionAreaM2,
    meanAbsorption,
    reverberationTimeSec,
  };

  return success(value, unit, steps, {
    refs: [
      {
        document: "СП 51.13330.2011",
        edition: "2011, с изменениями № 1–4",
        clause: "допустимые уровни шума; расчёт времени реверберации — справочная методика (формула Сэбина)",
        status: "needs_check",
      },
    ],
    warnings: warnings.map((message, i) => ({ code: `ROOM_ACOUSTICS_WARN_${i + 1}`, message })),
    applicability: [ROOM_ACOUSTICS_METHOD_SOURCE],
  });
}
