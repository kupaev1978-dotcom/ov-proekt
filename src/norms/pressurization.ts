/**
 * Справочные параметры расчёта подпора воздуха (фаза 7).
 * Значения требуют сверки с СП 7.13130.2013 (пп. 7.15–7.16) и СП 59.13330.2020.
 */

export type PressureObjectType =
  | "stairwell"
  | "liftShaft"
  | "airlock"
  | "mgnSafety"
  | "transitionZone"
  | "liftHall";

export const PRESSURE_OBJECTS: PressureObjectType[] = [
  "stairwell",
  "liftShaft",
  "airlock",
  "mgnSafety",
  "transitionZone",
  "liftHall",
];

export const PRESSURE_OBJECT_LABELS: Record<PressureObjectType, string> = {
  stairwell: "Лестничная клетка Н1/Н2",
  liftShaft: "Шахта лифта",
  airlock: "Тамбур-шлюз",
  mgnSafety: "Зона безопасности МГН",
  transitionZone: "Переходная зона",
  liftHall: "Лифтовой холл",
};

export const PRESSURIZATION_SOURCE =
  "СП 7.13130.2013 пп. 7.15–7.16; СП 59.13330.2020; СП 1.13130.2020 — справочно, сверить редакции и пункты";

/** Нормативный диапазон избыточного давления при закрытых дверях, Па (СП 7.13130.2013, пп. 7.15–7.16). */
export const NORM_PRESSURE_MIN_PA = 20;
export const NORM_PRESSURE_MAX_PA = 150;

/** Минимальная скорость истечения воздуха в открытом дверном проёме, м/с (справочно, сверить). */
export const NORM_MIN_OPEN_VELOCITY_MS = 1.3;

/** Значения по умолчанию (редактируются в расчёте). */
export const PRESSURIZATION_DEFAULTS = {
  targetPressurePa: 30,
  minPressurePa: NORM_PRESSURE_MIN_PA,
  maxPressurePa: NORM_PRESSURE_MAX_PA,
  ambientTempC: 20,
  indoorTempC: 20,
  buildingHeightM: 15,
  dischargeCoefficient: 0.65,
  openDoorsCount: 1,
  doorWidthM: 1.2,
  doorHeightM: 2.1,
  minOpenDoorVelocityMs: NORM_MIN_OPEN_VELOCITY_MS,
  closedDoorsCount: 5,
  doorGapMm: 1.5,
  thresholdGapMm: 5,
  otherLeakAreaM2: 0,
  networkLossPa: 250,
  reservePercent: 10,
  shaftHeightM: 0,
  shaftAreaM2: 0,
  shaftRoughnessM: 0.00015,
  shaftLocalZeta: 1.5,
  reliefValveCapacityM3h: 0,
  doorCloserForceN: 20,
  maxDoorForceN: 100,
};

/** Значения по умолчанию для чек-листа зоны безопасности МГН. */
export const MGN_DEFAULTS = {
  areaM2: 9,
  widthM: 3,
  depthM: 3,
  places: 1,
  companions: 1,
  doorWidthM: 1.2,
  areaPerPlaceM2: 3,
  minWidthM: 1.5,
  minDoorWidthM: 0.9,
  maxDoorForceN: 50,
};
