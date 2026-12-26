/**
 * Солнечная радиация через остекление по ориентациям.
 * Удельные теплопоступления для тёплого периода года, Вт/м² площади остекления.
 *
 * ВНИМАНИЕ: значения справочные, ориентировочные для средней полосы (≈56° с.ш.),
 * status "needs_check" — сверить с СП 131.13330.2025 (раздел 13) и методиками теплопоступлений.
 */

import type { Orientation } from "../core/heatLoss";

export interface SolarOrientationData {
  orientation: Orientation;
  label: string;
  /** Удельные теплопоступления через 1 м² остекления, Вт/м². */
  qWm2: number;
  status: "needs_check";
  source: string;
}

const SOURCE =
  "СП 131.13330.2025 (раздел 13, суммарная солнечная радиация); значения ориентировочные для 56° с.ш. по методике теплопоступлений и требуют сверки";

export const SOLAR_ORIENTATION: SolarOrientationData[] = [
  { orientation: "N", label: "Север", qWm2: 45, status: "needs_check", source: SOURCE },
  { orientation: "NE", label: "Северо-восток", qWm2: 120, status: "needs_check", source: SOURCE },
  { orientation: "E", label: "Восток", qWm2: 300, status: "needs_check", source: SOURCE },
  { orientation: "SE", label: "Юго-восток", qWm2: 380, status: "needs_check", source: SOURCE },
  { orientation: "S", label: "Юг", qWm2: 420, status: "needs_check", source: SOURCE },
  { orientation: "SW", label: "Юго-запад", qWm2: 380, status: "needs_check", source: SOURCE },
  { orientation: "W", label: "Запад", qWm2: 300, status: "needs_check", source: SOURCE },
  { orientation: "NW", label: "Северо-запад", qWm2: 120, status: "needs_check", source: SOURCE },
];

const BY_ORIENTATION = new Map<Orientation, SolarOrientationData>(
  SOLAR_ORIENTATION.map((s) => [s.orientation, s]),
);

export function getSolarData(orientation: Orientation): SolarOrientationData {
  return BY_ORIENTATION.get(orientation) ?? BY_ORIENTATION.get("S")!;
}
