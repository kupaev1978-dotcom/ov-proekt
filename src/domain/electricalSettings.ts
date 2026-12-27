/**
 * Настройки расчёта электрических нагрузок проекта (фаза 11): коэффициент
 * одновременности, параметры линий и дополнительные потребители.
 */

import type { ElectricalConsumer } from "../core/electrical";

export interface ProjectElectricalSettings {
  /** Коэффициент одновременности группы потребителей 0…1. */
  simultaneityFactor: number;
  /** Длина кабельной линии по умолчанию для проверки падения напряжения, м. */
  cableLengthM: number;
  /** Допустимое падение напряжения, %. */
  maxVoltageDropPercent: number;
  /** Дополнительные потребители, не учтённые в подобранном оборудовании (нагреватели, приводы и др.). */
  extraConsumers?: ElectricalConsumer[];
}

/** Коэффициент одновременности по умолчанию — принятое допущение, редактируется. */
export const DEFAULT_ELECTRICAL_SIMULTANEITY = 0.9;
/** Мощность одного электропривода по умолчанию, кВт — принятое допущение при отсутствии каталога. */
export const ACTUATOR_DEFAULT_POWER_KW = 0.05;

export const DEFAULT_ELECTRICAL_SETTINGS: ProjectElectricalSettings = {
  simultaneityFactor: DEFAULT_ELECTRICAL_SIMULTANEITY,
  cableLengthM: 30,
  maxVoltageDropPercent: 5,
  extraConsumers: [],
};

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeConsumer(raw: ElectricalConsumer): ElectricalConsumer | null {
  if (!raw || typeof raw.name !== "string" || raw.name.trim() === "") return null;
  const ratedPowerKw = finiteOr(raw.ratedPowerKw, NaN);
  const quantity = finiteOr(raw.quantity, 1);
  if (!Number.isFinite(ratedPowerKw) || ratedPowerKw < 0 || !Number.isFinite(quantity) || quantity < 1) return null;
  return {
    name: raw.name.trim(),
    ratedPowerKw,
    quantity: Math.max(1, Math.round(quantity)),
    demandFactor:
      raw.demandFactor !== undefined ? Math.min(1, Math.max(0, finiteOr(raw.demandFactor, 0.8))) : 0.8,
    cosPhi: raw.cosPhi !== undefined ? Math.min(1, Math.max(0.1, finiteOr(raw.cosPhi, 0.85))) : 0.85,
    efficiency:
      raw.efficiency !== undefined ? Math.min(1, Math.max(0.1, finiteOr(raw.efficiency, 1))) : 1,
    voltageV: raw.voltageV !== undefined ? Math.max(1, finiteOr(raw.voltageV, 220)) : undefined,
    phases: raw.phases === 1 || raw.phases === 3 ? raw.phases : undefined,
    cableLengthM:
      raw.cableLengthM !== undefined && Number.isFinite(raw.cableLengthM)
        ? Math.max(0, raw.cableLengthM)
        : undefined,
  };
}

/** Прочитать настройки из проекта с проверкой значений и подстановкой допущений по умолчанию. */
export function readElectricalSettings(project?: { electrical?: ProjectElectricalSettings }): ProjectElectricalSettings {
  const raw = project?.electrical;
  const rawFactor = finiteOr(raw?.simultaneityFactor, DEFAULT_ELECTRICAL_SIMULTANEITY);
  const rawLength = finiteOr(raw?.cableLengthM, DEFAULT_ELECTRICAL_SETTINGS.cableLengthM);
  const rawDrop = finiteOr(raw?.maxVoltageDropPercent, DEFAULT_ELECTRICAL_SETTINGS.maxVoltageDropPercent);
  const extraRaw = Array.isArray(raw?.extraConsumers) ? raw.extraConsumers : [];
  const extraConsumers = extraRaw
    .map((c) => normalizeConsumer(c))
    .filter((c): c is ElectricalConsumer => c !== null);
  return {
    simultaneityFactor: Math.min(1, Math.max(0, rawFactor)),
    cableLengthM: Math.max(0, rawLength),
    maxVoltageDropPercent: rawDrop > 0 ? rawDrop : DEFAULT_ELECTRICAL_SETTINGS.maxVoltageDropPercent,
    extraConsumers,
  };
}

export function normalizeElectricalSettings(settings: ProjectElectricalSettings): ProjectElectricalSettings {
  return readElectricalSettings({ electrical: settings });
}
