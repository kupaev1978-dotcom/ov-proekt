/**
 * Тепловлажностные выделения от людей по категориям работ.
 * Значения справочные, статус "needs_check"; применимы при температуре помещения 20 °C.
 *
 * Явная теплота зависит от температуры помещения: при её росте явная доля снижается,
 * полная теплота считается постоянной. Принята линейная поправка 2 % на 1 °C
 * (справочно, требует сверки).
 */

export type PeopleActivity = "rest" | "light" | "moderate" | "heavy";

export interface PeopleGainData {
  activity: PeopleActivity;
  label: string;
  /** Явная теплота при t = 20 °C, Вт/чел. */
  sensibleW: number;
  /** Полная теплота, Вт/чел. */
  totalW: number;
  /** Влагопоступления, г/(ч·чел). */
  moistureGPerH: number;
  /** Поправка явной теплоты: доля на 1 К отклонения от 20 °C. */
  sensibleSlopePerK: number;
  status: "needs_check";
  source: string;
}

const SOURCE =
  "Справочные данные по тепловыделениям людей (не норматив СанПиН 1.2.3685-21 и СП 60.13330.2020); приняты как допущение — сверить со справочной литературой и методиками теплопоступлений";

export const PEOPLE_GAINS: Record<PeopleActivity, PeopleGainData> = {
  rest: {
    activity: "rest",
    label: "Покой / сидячая работа",
    sensibleW: 70,
    totalW: 120,
    moistureGPerH: 45,
    sensibleSlopePerK: 0.02,
    status: "needs_check",
    source: SOURCE,
  },
  light: {
    activity: "light",
    label: "Лёгкая работа",
    sensibleW: 75,
    totalW: 145,
    moistureGPerH: 60,
    sensibleSlopePerK: 0.02,
    status: "needs_check",
    source: SOURCE,
  },
  moderate: {
    activity: "moderate",
    label: "Работа средней тяжести",
    sensibleW: 100,
    totalW: 240,
    moistureGPerH: 110,
    sensibleSlopePerK: 0.02,
    status: "needs_check",
    source: SOURCE,
  },
  heavy: {
    activity: "heavy",
    label: "Тяжёлая работа",
    sensibleW: 190,
    totalW: 420,
    moistureGPerH: 240,
    sensibleSlopePerK: 0.02,
    status: "needs_check",
    source: SOURCE,
  },
};

export function getPeopleGain(activity: PeopleActivity): PeopleGainData {
  return PEOPLE_GAINS[activity];
}

/** Явная теплота от одного человека при заданной температуре помещения, Вт. */
export function sensiblePerPersonAt(data: PeopleGainData, tRoomC: number): number {
  const factor = 1 + data.sensibleSlopePerK * (20 - tRoomC);
  const q = data.sensibleW * Math.max(0.2, factor);
  return Math.min(data.totalW, Math.max(0, q));
}
