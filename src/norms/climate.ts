/**
 * Климат городов и населённых пунктов России: параметры А (тёплый период) и
 * Б (холодный период) по СП 131.13330.2025 (раздел 16, таблицы 5.1 и 6.1).
 *
 * Сверено 26.12.2026 с официальным изданием СП 131.13330.2025 (утв. приказом
 * Минстроя России от 08.08.2025 № 470/пр, введён 09.09.2025, взамен
 * СП 131.13330.2020) и текстом таблиц 5.1, 6.1 — все 551 пункт таблиц.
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
 * Исключения (статус «требует сверки», 5 пунктов из 551):
 *  - Мариуполь, Запорожье, Аскания-Нова — скорость ветра в таблицах не указана
 *    («—»), принята 1,0 м/с по правилу раздела 16 «не менее 1 м/с»;
 *  - Биробиджан, Облучье — барометрическое давление в таблице 6.1 не указано,
 *    принято 1005 гПа по ближайшему пункту того же региона
 *    (Екатерино-Никольское, п. 4.1 СП 131.13330.2025).
 * Остальные 546 пунктов сверены и имеют статус «проверено».
 *
 * Пользователь может отредактировать параметры в проекте — они сохраняются
 * в ProjectRow.climate; после редактирования значение получает статус
 * «требует сверки».
 */

import type { OutsideClimate } from "../core/climate";
import { pointFromTRH } from "../core/id";
import { CLIMATE_RAW_ROWS, type ClimateRawRow } from "./climateData";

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
  /** Регион по таблице 5.1 СП 131.13330.2025. */
  region?: string;
  status?: ClimateVerificationStatus;
  source?: string;
  verifiedAt?: string;
  comment?: string;
}

const DATE = "2026-12-26";
const SOURCE =
  "СП 131.13330.2025, раздел 16, таблицы 5.1 (параметр Б, 0,92) и 6.1 (параметр А, 0,95) — 551 пункт; энтальпия — расчёт по i-d-диаграмме при t и φ в 15 ч; давление — таблица 6.1";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function city(row: ClimateRawRow): ClimateParams {
  const [
    name,
    region,
    coldT,
    coldRh,
    coldWind,
    warmT,
    warmRh,
    warmWind,
    pressureHpa,
    status,
    comment,
  ] = row;
  const pressurePa = pressureHpa * 100;
  const coldPoint = pointFromTRH(coldT, coldRh / 100, pressurePa);
  const warmPoint = pointFromTRH(warmT, warmRh / 100, pressurePa);
  return {
    city: name,
    region,
    cold: { tC: coldT, hKJkg: round2(coldPoint.hKJkg), windMs: coldWind },
    warm: { tC: warmT, hKJkg: round2(warmPoint.hKJkg), windMs: warmWind },
    pressurePa,
    status: status ?? "verified",
    source: SOURCE,
    verifiedAt: DATE,
    comment,
  };
}

export const CLIMATE_CITIES: ClimateParams[] = CLIMATE_RAW_ROWS.map(city);

/** Регионы справочника в алфавитном порядке (для группировки списка городов). */
export const CLIMATE_REGIONS: string[] = Array.from(
  new Set(CLIMATE_CITIES.map((c) => c.region).filter((r): r is string => Boolean(r))),
).sort((a, b) => a.localeCompare(b, "ru"));

const BY_CITY = new Map(CLIMATE_CITIES.map((c) => [c.city.toLowerCase(), c]));

export function defaultClimate(): ClimateParams {
  return findClimate("Москва") ?? CLIMATE_CITIES[0]!;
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
