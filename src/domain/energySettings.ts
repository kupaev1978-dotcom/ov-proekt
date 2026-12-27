/**
 * Настройки расчёта энергоэффективности и годового энергопотребления:
 * режим работы систем, коэффициент загрузки вентиляторов и коэффициенты
 * преобразования теплоты/холода в электроэнергию.
 */

export interface ProjectEnergySettings {
  /** Часов работы систем в сутки (0…24). */
  hoursPerDay: number;
  /** Дней работы в неделю (0…7). */
  daysPerWeek: number;
  /** Средний коэффициент загрузки вентиляторов 0…1. */
  fanLoadFactor: number;
  /** COP нагрева: 1 — электронагрев, 2,5–4 — тепловой насос. */
  heatingCop: number;
  /** COP охлаждения (холодильная машина/кондиционер). */
  coolingCop: number;
  /** Расчётная температура внутреннего воздуха, °C (для оценки рекуперации). */
  indoorTempC: number;
  /** Расчётная температура приточного воздуха, °C (нагрев/охлаждение). */
  supplyTempC: number;
}

export const DEFAULT_ENERGY_SETTINGS: ProjectEnergySettings = {
  hoursPerDay: 12,
  daysPerWeek: 5,
  fanLoadFactor: 0.8,
  heatingCop: 1,
  coolingCop: 2.5,
  indoorTempC: 21,
  supplyTempC: 16,
};

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Прочитать настройки из проекта с проверкой значений и подстановкой допущений по умолчанию. */
export function readEnergySettings(project?: { energy?: ProjectEnergySettings }): ProjectEnergySettings {
  const raw = project?.energy;
  return {
    hoursPerDay: clamp(finiteOr(raw?.hoursPerDay, DEFAULT_ENERGY_SETTINGS.hoursPerDay), 0, 24),
    daysPerWeek: clamp(finiteOr(raw?.daysPerWeek, DEFAULT_ENERGY_SETTINGS.daysPerWeek), 0, 7),
    fanLoadFactor: clamp(finiteOr(raw?.fanLoadFactor, DEFAULT_ENERGY_SETTINGS.fanLoadFactor), 0, 1),
    heatingCop: clamp(finiteOr(raw?.heatingCop, DEFAULT_ENERGY_SETTINGS.heatingCop), 0.5, 10),
    coolingCop: clamp(finiteOr(raw?.coolingCop, DEFAULT_ENERGY_SETTINGS.coolingCop), 0.5, 10),
    indoorTempC: clamp(finiteOr(raw?.indoorTempC, DEFAULT_ENERGY_SETTINGS.indoorTempC), -50, 60),
    supplyTempC: clamp(finiteOr(raw?.supplyTempC, DEFAULT_ENERGY_SETTINGS.supplyTempC), -50, 60),
  };
}

export function normalizeEnergySettings(settings: ProjectEnergySettings): ProjectEnergySettings {
  return readEnergySettings({ energy: settings });
}
