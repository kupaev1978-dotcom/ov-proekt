/**
 * Справочные данные для акустического расчёта систем вентиляции (фаза 10).
 *
 * Предельные уровни звука и октавные пределы взяты из СП 51.13330.2011
 * (с изменениями № 1–4), таблица 1 (позиции 1–25) с учётом примечания 3
 * (поправка −5 дБ для оборудования систем вентиляции и кондиционирования)
 * и примечания 4 (поправка на тональность); значения сверены 2026-12-26.
 * Естественное затухание в прямых металлических воздуховодах принято по
 * СП 271.1325800.2016, таблица 7.1 (круглое сечение) — сверено 2026-12-26.
 * Универсальные формы октавного спектра вентилятора и распределения снижения
 * глушителя по октавам СП 271 не задаёт (таблица 6.1, прил. Б, прил. В —
 * для конкретных типов и типоразмеров), поэтому они остаются допущениями.
 */

import type { RoomPurpose } from "../db/db";

export const OCTAVE_BANDS_HZ = [63, 125, 250, 500, 1000, 2000, 4000, 8000] as const;
export const OCTAVE_BAND_COUNT = 8;

export const ACOUSTICS_SOURCE =
  "СП 51.13330.2011 (с изм. № 1–4), таблица 1, примечания 3–4 — пределы проверены 2026-12-26; СП 271.1325800.2016, таблица 5.1 и таблица 7.1 (затухание в прямых металлических воздуховодах) — проверено 2026-12-26; универсальные формы спектра вентилятора и снижения глушителя по октавам в СП 271 не заданы — справочные допущения";

/** Дата сверки значений таблицы 1 СП 51.13330.2011 с опубликованным текстом. */
export const ACOUSTICS_VERIFIED_AT = "2026-12-26";
export const ACOUSTICS_VERIFIED_SOURCE =
  "СП 51.13330.2011 с изменениями № 1–4 (изм. № 4 действует с 13.01.2024), таблица 1, поз. 1, 4, 5–7, 9, 13, 14, 19, 20 и примечания 3–4; текст сверен по открытой публикации ecotvet.ru/npa/svpr/SP_51_13330_2011; перед проектом сверить с официальным изданием";

function preset(
  id: NoisePresetId,
  label: string,
  reference: string,
  dbaLimit: number,
  octaveLimitsDb: number[],
): NoiseLimitPreset {
  return {
    id,
    label,
    reference,
    dbaLimit,
    octaveLimitsDb,
    status: "verified",
    source: ACOUSTICS_VERIFIED_SOURCE,
    verifiedAt: ACOUSTICS_VERIFIED_AT,
  };
}

export type NoisePresetId =
  | "office"
  | "residential"
  | "classroom"
  | "medical"
  | "trading"
  | "canteen"
  | "gym"
  | "production"
  | "workplaces";

export interface NoiseLimitPreset {
  id: NoisePresetId;
  label: string;
  reference: string;
  dbaLimit: number;
  /** Октавные пределы 63…8000 Гц, дБ. */
  octaveLimitsDb: number[];
  /** Статус сверки значений с первоисточником. */
  status: "verified" | "needs_check";
  source: string;
  verifiedAt?: string;
}

export const NOISE_LIMIT_PRESETS: NoiseLimitPreset[] = [
  preset("office", "Офисы, рабочие помещения, кабинеты", "СП 51.13330.2011, табл. 1, поз. 13", 50, [71, 61, 54, 49, 45, 42, 40, 38]),
  preset("residential", "Жилые комнаты (день)", "СП 51.13330.2011, табл. 1, поз. 9", 40, [63, 52, 45, 39, 35, 32, 30, 28]),
  preset("classroom", "Классные помещения, аудитории, конференц-залы", "СП 51.13330.2011, табл. 1, поз. 7", 40, [63, 52, 45, 39, 35, 32, 30, 28]),
  preset("medical", "Кабинеты врачей, палаты", "СП 51.13330.2011, табл. 1, поз. 5–6", 35, [59, 48, 40, 34, 30, 27, 25, 23]),
  preset("trading", "Торговые залы", "СП 51.13330.2011, табл. 1, поз. 20", 60, [79, 70, 63, 58, 55, 52, 50, 49]),
  preset("canteen", "Залы кафе, ресторанов", "СП 51.13330.2011, табл. 1, поз. 14", 55, [75, 66, 59, 54, 50, 47, 45, 43]),
  preset("gym", "Спортивные залы", "СП 51.13330.2011, табл. 1, поз. 19", 45, [67, 57, 49, 44, 40, 37, 35, 33]),
  preset("production", "Рабочие помещения административно-управленческого персонала производственных предприятий", "СП 51.13330.2011, табл. 1, поз. 1", 65, [83, 74, 68, 63, 60, 57, 55, 54]),
  preset("workplaces", "Помещения с постоянными рабочими местами производственных предприятий", "СП 51.13330.2011, табл. 1, поз. 4", 80, [95, 87, 82, 78, 75, 73, 71, 69]),
];

/** Поправка к пределам для оборудования систем вентиляции и кондиционирования (примечание 3). */
export const HVAC_NOISE_CORRECTION_DB = -5;

/** Поправка на тональный и импульсный шум (примечание 4). */
export const TONAL_NOISE_CORRECTION_DB = -5;

export function getNoisePreset(id: NoisePresetId): NoiseLimitPreset {
  return NOISE_LIMIT_PRESETS.find((p) => p.id === id) ?? NOISE_LIMIT_PRESETS[0]!;
}

export const NOISE_PRESET_LABELS: Record<NoisePresetId, string> = Object.fromEntries(
  NOISE_LIMIT_PRESETS.map((p) => [p.id, p.label]),
) as Record<NoisePresetId, string>;

export function noisePresetForPurpose(purpose: RoomPurpose): NoisePresetId {
  switch (purpose) {
    case "living":
    case "bedroom":
    case "hotel":
      return "residential";
    case "classroom":
    case "meeting":
      return "classroom";
    case "medical":
      return "medical";
    case "trading":
      return "trading";
    case "canteen":
    case "kitchen":
      return "canteen";
    case "gym":
      return "gym";
    case "production":
    case "warehouse":
    case "parking":
      return "production";
    default:
      return "office";
  }
}

/**
 * Коррекция А на среднегеометрических частотах октавных полос 63…8000 Гц, дБ
 * (стандартная частотная характеристика A).
 */
export const A_WEIGHTING_DB: number[] = [-26.2, -16.1, -8.6, -3.2, 0, 1.2, 1.0, -1.1];

/**
 * Справочная (допущение) форма октавного спектра вентилятора относительно уровня звука L_A, дБ.
 * СП 271.1325800.2016 не задаёт универсальную форму: спектр определяется по критерию шумности
 * с поправкой по типу и частоте вращения (п. 6.3.2, таблица 6.1) или по УУЗМ типа вентилятора
 * (прил. Б, таблица Б.1). Нормируется в ядре так, чтобы сумма с коррекцией А точно равнялась L_A.
 */
export const FAN_SPECTRUM_SHAPE_DB: number[] = [-9, -6, -4, -3, -3, -5, -8, -12];

/**
 * Справочное (допущение) распределение вносимого снижения шумоглушителя по октавам
 * (относительно паспортного снижения в дБА): на низких частотах ниже, на средних максимально.
 * СП 271 задаёт октавные снижения для конкретных типов, размеров и длин глушителей
 * (прил. В, таблицы В.1–В.4); при наличии паспортных октавных значений используются они.
 */
export const SILENCER_SPECTRUM_SHAPE: number[] = [0.45, 0.6, 0.8, 0.95, 1.0, 1.05, 1.0, 0.9];

/**
 * Естественное затухание звука в прямых металлических воздуховодах круглого сечения, дБ/м,
 * по гидравлическому диаметру, полосы 63…8000 Гц (СП 271.1325800.2016, п. 7.2.1, таблица 7.1 — проверено).
 * Для прямоугольных воздуховодов таблица даёт большие значения на низких частотах;
 * при теплоизоляции значения увеличиваются в 2 раза (примечание к таблице 7.1).
 * Для диаметров свыше 1600 мм данных в таблице нет — принята строка 810–1600 мм (допущение).
 */
export const DUCT_ATTENUATION_CLASSES: { maxMm: number; values: number[] }[] = [
  { maxMm: 200, values: [0.1, 0.1, 0.15, 0.15, 0.3, 0.3, 0.3, 0.3] },
  { maxMm: 400, values: [0.06, 0.1, 0.1, 0.15, 0.2, 0.2, 0.2, 0.2] },
  { maxMm: 800, values: [0.03, 0.06, 0.06, 0.1, 0.15, 0.15, 0.15, 0.15] },
  { maxMm: 1600, values: [0.03, 0.03, 0.03, 0.06, 0.06, 0.06, 0.06, 0.06] },
  { maxMm: Number.POSITIVE_INFINITY, values: [0.03, 0.03, 0.03, 0.06, 0.06, 0.06, 0.06, 0.06] },
];

/** Константа формулы Сэбина T = 0,161·V/A (справочная методика). */
export const SABINE_CONSTANT = 0.161;

export const ACOUSTICS_DEFAULTS = {
  sourceDba: 78,
  ductLengthM: 12,
  ductEquivalentDiameterMm: 315,
  receiverDistanceM: 2,
  terminalCount: 1,
  flowM3h: 1000,
};
