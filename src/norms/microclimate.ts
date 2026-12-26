/**
 * Расчётные параметры внутреннего воздуха по назначению помещения:
 * температура холодного и тёплого периодов, влажность, подвижность,
 * категория работы людей, удельные теплопоступления от освещения и оборудования,
 * кратность инфильтрации по умолчанию.
 *
 * ВНИМАНИЕ: значения справочные (status "needs_check"), перед проектным
 * использованием сверить с СанПиН 1.2.3685-21 и СП 60.13330.2020.
 */

import type { RoomPurpose } from "../db/db";
import type { PeopleActivity } from "./people";

export interface PurposeMicroclimate {
  purpose: RoomPurpose;
  /** Расчётная температура холодного периода, °C. */
  tColdC: number;
  /** Расчётная температура тёплого периода, °C. */
  tWarmC: number;
  /** Относительная влажность, %. */
  rhPercent: number;
  /** Скорость движения воздуха в обслуживаемой зоне, м/с. */
  velocityMs: number;
  activity: PeopleActivity;
  /** Удельные теплопоступления от освещения, Вт/м². */
  lightingWm2: number;
  /** Удельные теплопоступления от оборудования, Вт/м². */
  equipmentWm2: number;
  /** Кратность инфильтрации по умолчанию, 1/ч. */
  infiltrationAirChanges: number;
  status: "needs_check";
  source: string;
}

const SOURCE =
  "СанПиН 1.2.3685-21 (ред. от 24.12.2025), таблицы 5.27, 5.28; СП 60.13330.2020 (с изм. 1–3), п. 5.1 — значения приняты как расчётные (в пределах диапазонов СанПиН) и требуют сверки с проектом";
const DATE = "2026-12-26";

function mc(
  purpose: RoomPurpose,
  tColdC: number,
  tWarmC: number,
  rhPercent: number,
  velocityMs: number,
  activity: PeopleActivity,
  lightingWm2: number,
  equipmentWm2: number,
  infiltrationAirChanges: number,
): PurposeMicroclimate {
  return {
    purpose,
    tColdC,
    tWarmC,
    rhPercent,
    velocityMs,
    activity,
    lightingWm2,
    equipmentWm2,
    infiltrationAirChanges,
    status: "needs_check",
    source: SOURCE,
  };
}

export const PURPOSE_MICROCLIMATE: PurposeMicroclimate[] = [
  mc("living", 21, 24, 50, 0.2, "rest", 10, 2, 0.5),
  mc("bedroom", 21, 24, 50, 0.2, "rest", 8, 2, 0.5),
  mc("kitchen", 18, 24, 50, 0.3, "light", 10, 10, 1.0),
  mc("bathroom", 24, 26, 60, 0.2, "light", 0, 0, 0.5),
  mc("office", 21, 24, 50, 0.2, "light", 12, 10, 0.5),
  mc("meeting", 21, 24, 50, 0.2, "light", 12, 8, 0.5),
  mc("corridor", 18, 24, 50, 0.2, "light", 8, 0, 0.5),
  mc("trading", 20, 25, 50, 0.3, "light", 15, 15, 0.5),
  mc("warehouse", 12, 24, 50, 0.3, "light", 5, 2, 0.3),
  mc("server", 18, 24, 40, 0.2, "light", 5, 200, 0.3),
  mc("electrical", 18, 24, 40, 0.2, "light", 5, 50, 0.3),
  mc("classroom", 20, 24, 50, 0.2, "rest", 12, 5, 0.5),
  mc("medical", 21, 24, 50, 0.2, "light", 12, 10, 0.5),
  mc("hotel", 21, 24, 50, 0.2, "rest", 10, 5, 0.5),
  mc("gym", 18, 24, 50, 0.3, "moderate", 12, 10, 0.5),
  mc("production", 18, 25, 50, 0.4, "moderate", 12, 30, 0.5),
  mc("canteen", 20, 25, 50, 0.3, "light", 12, 30, 0.5),
  mc("parking", 5, 22, 50, 0.3, "light", 3, 0, 0.3),
  mc("technical", 16, 24, 50, 0.3, "light", 5, 20, 0.3),
  mc("airlock", 16, 24, 50, 0.2, "light", 5, 0, 0.3),
  mc("mgnSafety", 21, 24, 50, 0.2, "rest", 10, 2, 0.5),
  mc("other", 20, 24, 50, 0.3, "light", 8, 5, 0.5),
];

const BY_PURPOSE = new Map<RoomPurpose, PurposeMicroclimate>(
  PURPOSE_MICROCLIMATE.map((m) => [m.purpose, m]),
);

export function getPurposeMicroclimate(purpose: RoomPurpose): PurposeMicroclimate {
  return BY_PURPOSE.get(purpose) ?? BY_PURPOSE.get("other")!;
}

export { SOURCE as MICROCLIMATE_SOURCE, DATE as MICROCLIMATE_DATE };
