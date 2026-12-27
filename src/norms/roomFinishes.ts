/**
 * Справочная библиотека отделочных материалов для расчёта акустики помещения:
 * коэффициенты звукопоглощения по октавным полосам 63…8000 Гц.
 *
 * Значения являются типовыми справочными (не нормируемыми) и требуют сверки
 * с паспортами материалов и справочниками; в системе верификации отмечены
 * статусом «требует сверки». Пользователь может изменить коэффициенты и площади.
 */

import { OCTAVE_BAND_COUNT } from "./acoustics";

export const ROOM_ACOUSTICS_VERIFIED_AT = "2026-12-26";
export const ROOM_ACOUSTICS_METHOD_SOURCE =
  "Стандартная инженерная методика акустики помещений: эквивалентная площадь звукопоглощения A = Σ(α_i·S_i), формула Сэбина T = 0,161·V/A; СП 51.13330.2011 (с изм. № 1–4) задаёт допустимые уровни шума, но не унифицирует расчёт времени реверберации — методика принята справочно и требует сверки";
export const ROOM_FINISHES_SOURCE =
  "Типовые справочные коэффициенты звукопоглощения отделочных материалов (63…8000 Гц); не являются нормируемыми значениями — уточнять по паспортам материалов, справочникам и СП 51.13330.2011 / СП 271.1325800.2016";
export const ROOM_ACOUSTICS_SOURCE =
  "Акустика помещения: A = Σ(α_i·S_i), T = 0,161·V/A (формула Сэбина) — справочная методика; коэффициенты отделки — типовые справочные значения, требуют сверки";

export interface RoomFinishPreset {
  id: string;
  label: string;
  /** Коэффициенты звукопоглощения 63…8000 Гц, 0…1. */
  absorption: number[];
  source: string;
  status: "needs_check";
  comment?: string;
}

function finish(id: string, label: string, absorption: number[], comment?: string): RoomFinishPreset {
  if (absorption.length !== OCTAVE_BAND_COUNT) {
    throw new Error(`Для отделки «${label}» должно быть ${OCTAVE_BAND_COUNT} коэффициентов звукопоглощения.`);
  }
  return { id, label, absorption: absorption.slice(), source: ROOM_FINISHES_SOURCE, status: "needs_check", comment };
}

export const ROOM_FINISH_PRESETS: RoomFinishPreset[] = [
  finish("mixed", "Смешанная отделка (справочно)", [0.1, 0.12, 0.15, 0.18, 0.2, 0.22, 0.24, 0.24], "Значение по умолчанию для оценки; заменить фактической отделкой по поверхностям."),
  finish("concrete", "Бетон неокрашенный", [0.01, 0.01, 0.02, 0.02, 0.03, 0.04, 0.05, 0.05]),
  finish("brick", "Кирпичная кладка неокрашенная", [0.02, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08]),
  finish("plaster", "Штукатурка по кирпичу / бетону", [0.02, 0.02, 0.03, 0.04, 0.05, 0.05, 0.06, 0.06]),
  finish("paint", "Окрашенная штукатурка", [0.01, 0.01, 0.02, 0.02, 0.03, 0.04, 0.05, 0.05]),
  finish("gypsum", "Гипсокартон по каркасу", [0.1, 0.1, 0.08, 0.05, 0.04, 0.04, 0.05, 0.06]),
  finish("linoleum", "Линолеум по бетону", [0.02, 0.02, 0.03, 0.04, 0.05, 0.05, 0.06, 0.06]),
  finish("carpet", "Ковровое покрытие (ворс)", [0.1, 0.15, 0.25, 0.35, 0.4, 0.45, 0.5, 0.5]),
  finish("ceiling", "Подвесной потолок (минеральная плита)", [0.2, 0.45, 0.65, 0.75, 0.8, 0.8, 0.8, 0.75]),
  finish("acousticPanel", "Акустическая панель", [0.15, 0.35, 0.6, 0.8, 0.85, 0.85, 0.8, 0.75]),
  finish("wood", "Деревянная отделка", [0.1, 0.1, 0.08, 0.07, 0.06, 0.06, 0.06, 0.06]),
  finish("glass", "Остекление (стекло)", [0.03, 0.03, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02]),
  finish("door", "Дверь деревянная", [0.1, 0.1, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08]),
];

export const DEFAULT_ROOM_FINISH_ID = "mixed";

export function getRoomFinishPreset(id: string | undefined): RoomFinishPreset {
  return ROOM_FINISH_PRESETS.find((p) => p.id === id) ?? ROOM_FINISH_PRESETS.find((p) => p.id === DEFAULT_ROOM_FINISH_ID)!;
}

/** Ориентировочная площадь внутренних поверхностей по объёму (куб), м²: S ≈ 6·V^(2/3). */
export function estimatedRoomSurfaceM2(volumeM3: number): number {
  if (!Number.isFinite(volumeM3) || volumeM3 <= 0) return 0;
  return 6 * Math.pow(volumeM3, 2 / 3);
}
