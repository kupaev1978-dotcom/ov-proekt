/**
 * Справочные данные для акустического расчёта систем вентиляции (фаза 10).
 *
 * Предельные уровни звука и октавные пределы взяты из СП 51.13330.2011, таблица 1
 * (позиции 1–25) с учётом примечания 3 (поправка −5 дБ для оборудования систем
 * вентиляции и кондиционирования) и примечания 4 (поправка на тональность).
 * Спектры источника, шумоглушителя и затухание в воздуховодах — справочные
 * значения, требуют сверки с паспортами оборудования и СП 271.1325800.2016.
 */

import type { RoomPurpose } from "../db/db";

export const OCTAVE_BANDS_HZ = [63, 125, 250, 500, 1000, 2000, 4000, 8000] as const;
export const OCTAVE_BAND_COUNT = 8;

export const ACOUSTICS_SOURCE =
  "СП 51.13330.2011, таблица 1 (с изменениями), примечания 3–4; СП 271.1325800.2016 — справочно, сверить актуальные редакции";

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
}

export const NOISE_LIMIT_PRESETS: NoiseLimitPreset[] = [
  {
    id: "office",
    label: "Офисы, рабочие помещения, кабинеты",
    reference: "СП 51.13330.2011, табл. 1, поз. 13",
    dbaLimit: 50,
    octaveLimitsDb: [71, 61, 54, 49, 45, 42, 40, 38],
  },
  {
    id: "residential",
    label: "Жилые комнаты (день)",
    reference: "СП 51.13330.2011, табл. 1, поз. 9",
    dbaLimit: 40,
    octaveLimitsDb: [63, 52, 45, 39, 35, 32, 30, 28],
  },
  {
    id: "classroom",
    label: "Классные помещения, аудитории, конференц-залы",
    reference: "СП 51.13330.2011, табл. 1, поз. 7",
    dbaLimit: 40,
    octaveLimitsDb: [63, 52, 45, 39, 35, 32, 30, 28],
  },
  {
    id: "medical",
    label: "Кабинеты врачей, палаты",
    reference: "СП 51.13330.2011, табл. 1, поз. 5–6",
    dbaLimit: 35,
    octaveLimitsDb: [59, 48, 40, 34, 30, 27, 25, 23],
  },
  {
    id: "trading",
    label: "Торговые залы",
    reference: "СП 51.13330.2011, табл. 1, поз. 20",
    dbaLimit: 60,
    octaveLimitsDb: [79, 70, 63, 58, 55, 52, 50, 49],
  },
  {
    id: "canteen",
    label: "Залы кафе, ресторанов",
    reference: "СП 51.13330.2011, табл. 1, поз. 14",
    dbaLimit: 55,
    octaveLimitsDb: [75, 66, 59, 54, 50, 47, 45, 43],
  },
  {
    id: "gym",
    label: "Спортивные залы",
    reference: "СП 51.13330.2011, табл. 1, поз. 19",
    dbaLimit: 45,
    octaveLimitsDb: [67, 57, 49, 44, 40, 37, 35, 33],
  },
  {
    id: "production",
    label: "Рабочие помещения производственных предприятий",
    reference: "СП 51.13330.2011, табл. 1, поз. 1",
    dbaLimit: 65,
    octaveLimitsDb: [83, 74, 68, 63, 60, 57, 55, 54],
  },
  {
    id: "workplaces",
    label: "Помещения с постоянными рабочими местами",
    reference: "СП 51.13330.2011, табл. 1, поз. 4",
    dbaLimit: 80,
    octaveLimitsDb: [95, 87, 82, 78, 75, 73, 71, 69],
  },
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
 * Справочная форма октавного спектра вентилятора относительно уровня звука L_A, дБ.
 * Нормируется в ядре так, чтобы сумма с коррекцией А точно равнялась паспортному L_A.
 */
export const FAN_SPECTRUM_SHAPE_DB: number[] = [-9, -6, -4, -3, -3, -5, -8, -12];

/**
 * Справочное распределение вносимого снижения шумоглушителя по октавам
 * (относительно паспортного снижения в дБА): на низких частотах ниже, на средних максимально.
 */
export const SILENCER_SPECTRUM_SHAPE: number[] = [0.45, 0.6, 0.8, 0.95, 1.0, 1.05, 1.0, 0.9];

/** Справочное естественное затухание звука в воздуховодах, дБ/м, по классам диаметра (63…8000 Гц). */
export const DUCT_ATTENUATION_CLASSES: { maxMm: number; values: number[] }[] = [
  { maxMm: 200, values: [0.1, 0.18, 0.32, 0.55, 0.8, 1.1, 1.4, 1.8] },
  { maxMm: 400, values: [0.06, 0.12, 0.22, 0.38, 0.55, 0.78, 1.0, 1.3] },
  { maxMm: 800, values: [0.04, 0.08, 0.15, 0.26, 0.38, 0.53, 0.68, 0.88] },
  { maxMm: Number.POSITIVE_INFINITY, values: [0.03, 0.06, 0.1, 0.18, 0.26, 0.36, 0.46, 0.6] },
];

export const ACOUSTICS_DEFAULTS = {
  sourceDba: 78,
  ductLengthM: 12,
  ductEquivalentDiameterMm: 315,
  receiverDistanceM: 2,
  terminalCount: 1,
  flowM3h: 1000,
};
