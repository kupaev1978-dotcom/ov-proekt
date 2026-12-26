/**
 * Климат городов России: параметры А (тёплый период) и Б (холодный период)
 * по СП 131.13330.2025 (раздел 16, таблицы 5.1 и 6.1).
 *
 * Сверено 26.12.2026 с официальным изданием СП 131.13330.2025 (утв. приказом
 * Минстроя России от 08.08.2025 № 470/пр, введён 09.09.2025, взамен
 * СП 131.13330.2020) и текстом таблиц 5.1, 6.1.
 *
 * Состав параметров:
 *  - холодный период (Б): температура наиболее холодной пятидневки
 *    обеспеченностью 0,92 (таблица 5.1); скорость ветра — максимальная из
 *    средних скоростей ветра по румбам за январь, но не менее 1 м/с; энтальпия —
 *    расчёт по i-d-диаграмме при температуре параметра Б и относительной
 *    влажности воздуха в 15 ч наиболее холодного месяца (таблица 5.1);
 *  - тёплый период (А): температура воздуха обеспеченностью 0,95 (таблица 6.1);
 *    скорость ветра — минимальная из средних скоростей ветра по румбам за июль,
 *    но не менее 1 м/с; энтальпия — расчёт по i-d-диаграмме при температуре
 *    параметра А и относительной влажности воздуха в 15 ч наиболее тёплого
 *    месяца (таблица 6.1);
 *  - барометрическое давление — по таблице 6.1.
 *
 * Пользователь может отредактировать параметры в проекте — они сохраняются
 * в ProjectRow.climate; после редактирования значение получает статус
 * «требует сверки».
 */

import type { OutsideClimate } from "../core/climate";
import { pointFromTRH } from "../core/id";

export type ClimateVerificationStatus = "verified" | "needs_check";

export interface OutsideAirParamsData {
  /** Температура, °C. */
  tC: number;
  /** Энтальпия, кДж/кг. */
  hKJkg: number;
  /** Скорость ветра, м/с. */
  windMs?: number;
}

export interface ClimateParams extends OutsideClimate {
  city: string;
  status?: ClimateVerificationStatus;
  source?: string;
  verifiedAt?: string;
  comment?: string;
}

const DATE = "2026-12-26";
const SOURCE =
  "СП 131.13330.2025, раздел 16, таблицы 5.1 (параметр Б, 0,92) и 6.1 (параметр А, 0,95); энтальпия — расчёт по i-d-диаграмме при t и φ в 15 ч; давление — таблица 6.1";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function city(
  name: string,
  /** Температура холодного периода (пятидневка 0,92), °C. */
  coldT: number,
  /** Относительная влажность в 15 ч наиболее холодного месяца, %. */
  coldRh: number,
  /** Скорость ветра холодного периода (максимальная по румбам за январь), м/с. */
  coldWind: number,
  /** Температура тёплого периода (обеспеченность 0,95), °C. */
  warmT: number,
  /** Относительная влажность в 15 ч наиболее тёплого месяца, %. */
  warmRh: number,
  /** Скорость ветра тёплого периода (минимальная по румбам за июль), м/с. */
  warmWind: number,
  pressureHpa: number,
  opts?: { status?: ClimateVerificationStatus; comment?: string },
): ClimateParams {
  const pressurePa = pressureHpa * 100;
  const coldPoint = pointFromTRH(coldT, coldRh / 100, pressurePa);
  const warmPoint = pointFromTRH(warmT, warmRh / 100, pressurePa);
  return {
    city: name,
    cold: { tC: coldT, hKJkg: round2(coldPoint.hKJkg), windMs: coldWind },
    warm: { tC: warmT, hKJkg: round2(warmPoint.hKJkg), windMs: warmWind },
    pressurePa,
    status: opts?.status ?? "verified",
    source: SOURCE,
    verifiedAt: DATE,
    comment: opts?.comment,
  };
}

export const CLIMATE_CITIES: ClimateParams[] = [
  city("Москва", -23, 76, 2.0, 23, 55, 1.0, 997),
  city("Санкт-Петербург", -23, 81, 3.1, 21, 57, 2.2, 1013),
  city("Екатеринбург", -30, 72, 4.0, 23, 50, 2.5, 982),
  city("Новосибирск", -36, 73, 4.5, 23, 51, 2.6, 1003),
  city("Казань", -28, 77, 3.5, 24, 50, 1.0, 1002),
  city("Краснодар", -15, 71, 4.0, 28, 43, 1.0, 1013),
  city("Сочи", -2, 69, 2.8, 26, 67, 1.5, 1009),
  city("Ростов-на-Дону", -18, 75, 3.3, 28, 41, 1.0, 1008),
  city("Нижний Новгород", -26, 78, 2.8, 23, 53, 1.9, 997),
  city("Самара", -27, 80, 3.6, 29, 48, 2.3, 1001),
  city("Уфа", -31, 75, 3.8, 24, 50, 1.0, 1005),
  city("Пермь", -32, 77, 3.4, 22, 54, 1.0, 995),
  city(
    "Красноярск",
    -37,
    70,
    3.8,
    22,
    54,
    1.0,
    985,
    {
      status: "needs_check",
      comment:
        "Температура, влажность, давление и холодный ветер сверены; скорость ветра тёплого периода в таблице 6.1 не считана однозначно — принята 1,0 м/с по правилу раздела 16 (не менее 1 м/с), требует сверки.",
    },
  ),
  city("Омск", -34, 74, 2.7, 24, 49, 2.7, 1003),
  city("Тюмень", -33, 74, 2.7, 23, 53, 2.3, 1004),
  city("Владивосток", -22, 52, 7.4, 21, 78, 6.0, 993),
  city("Иркутск", -33, 74, 3.0, 22, 56, 2.1, 963),
  city("Мурманск", -28, 83, 5.2, 16, 62, 3.9, 1004),
  city("Сургут", -42, 78, 2.4, 22, 59, 4.5, 1005),
  city("Якутск", -51, 74, 1.7, 23, 44, 1.0, 1003),
  city("Астрахань", -19, 69, 3.8, 30, 34, 2.8, 1021),
  city("Калининград", -18, 80, 3.5, 22, 58, 2.6, 1013),
];

const BY_CITY = new Map(CLIMATE_CITIES.map((c) => [c.city.toLowerCase(), c]));

export function defaultClimate(): ClimateParams {
  return CLIMATE_CITIES[0]!;
}

/** Найти город по названию (без учёта регистра и лишних пробелов). */
export function findClimate(cityName: string | undefined): ClimateParams | null {
  if (!cityName) return null;
  return BY_CITY.get(cityName.trim().toLowerCase()) ?? null;
}

/** Климат проекта: сохранённые пользователем параметры или город из проекта или Москва. */
export function resolveClimate(project: { city?: string; climate?: ClimateParams }): ClimateParams {
  if (project.climate && Number.isFinite(project.climate.cold?.tC) && Number.isFinite(project.climate.warm?.tC)) {
    return project.climate;
  }
  return findClimate(project.city) ?? defaultClimate();
}

export { SOURCE as CLIMATE_SOURCE, DATE as CLIMATE_DATE };
