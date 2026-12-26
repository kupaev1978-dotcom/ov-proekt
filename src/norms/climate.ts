/**
 * Климат городов России: параметры А (тёплый период) и Б (холодный период)
 * по СП 131.13330.2020.
 *
 * ВНИМАНИЕ: значения носят справочный характер и помечены status "needs_check".
 * Перед проектным использованием сверить с актуальной редакцией СП 131.13330.2020.
 * Пользователь может отредактировать параметры в проекте — они сохраняются в ProjectRow.climate.
 */

import type { OutsideClimate } from "../core/climate";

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
  status?: "needs_check";
  source?: string;
}

const SOURCE = "СП 131.13330.2020, таблица параметров А и Б; значения справочные — сверить с актуальной редакцией";
const DATE = "2026-12-25";

function city(
  name: string,
  coldT: number,
  coldH: number,
  coldWind: number,
  warmT: number,
  warmH: number,
  warmWind: number,
  pressurePa = 101325,
): ClimateParams {
  return {
    city: name,
    cold: { tC: coldT, hKJkg: coldH, windMs: coldWind },
    warm: { tC: warmT, hKJkg: warmH, windMs: warmWind },
    pressurePa,
    status: "needs_check",
    source: SOURCE,
  };
}

export const CLIMATE_CITIES: ClimateParams[] = [
  city("Москва", -25, -25.1, 4.9, 22.6, 45.0, 3.4),
  city("Санкт-Петербург", -24, -24.1, 4.5, 21.0, 45.5, 3.5),
  city("Екатеринбург", -32, -32.2, 4.0, 21.3, 44.0, 3.2),
  city("Новосибирск", -37, -37.2, 4.2, 22.0, 48.0, 3.0),
  city("Казань", -30, -30.2, 4.6, 22.5, 47.0, 3.3),
  city("Краснодар", -19, -19.1, 4.7, 25.0, 54.0, 3.3),
  city("Сочи", -4, -3.5, 4.2, 25.0, 62.0, 3.0),
  city("Ростов-на-Дону", -22, -22.1, 4.6, 24.5, 52.0, 3.3),
  city("Нижний Новгород", -28, -28.2, 4.6, 22.5, 46.5, 3.2),
  city("Самара", -28, -28.2, 4.7, 23.0, 49.0, 3.2),
  city("Уфа", -32, -32.2, 4.5, 22.0, 46.0, 3.1),
  city("Пермь", -31, -31.2, 4.3, 21.5, 45.0, 3.1),
  city("Красноярск", -37, -37.2, 4.2, 21.5, 47.0, 2.8),
  city("Омск", -35, -35.2, 4.2, 22.0, 48.5, 3.0),
  city("Тюмень", -34, -34.2, 4.1, 21.5, 46.5, 3.0),
  city("Владивосток", -21, -21.1, 5.0, 22.0, 51.0, 3.6, 101000),
  city("Иркутск", -33, -33.2, 4.3, 21.0, 46.5, 2.9),
  city("Мурманск", -26, -26.1, 5.0, 16.0, 41.0, 3.8),
  city("Сургут", -41, -41.2, 4.4, 20.0, 45.0, 3.0),
  city("Якутск", -47, -47.2, 3.8, 20.5, 46.0, 2.7),
  city("Астрахань", -19, -19.1, 4.5, 26.0, 53.0, 3.4),
  city("Калининград", -18, -18.1, 4.6, 21.5, 46.0, 4.0),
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
