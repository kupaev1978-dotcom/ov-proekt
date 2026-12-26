/**
 * Справочные параметры расчёта подпора воздуха (фаза 7).
 * Нормативные пределы сверены с СП 7.13130.2013 (с изм. № 1–3, пп. 7.4, 7.15–7.16),
 * СП 59.13330.2020 (с изм. № 1–4) и СП 1.13130.2020 (с изм. № 1–3);
 * расчётные коэффициенты требуют сверки.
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
  "СП 7.13130.2013 (с изм. № 1–3), пп. 7.4, 7.15–7.16; СП 59.13330.2020 (с изм. № 1–4), пп. 6.1.5, 6.2.4, 6.2.21, 6.2.25–6.2.28; СП 1.13130.2020 (с изм. № 1–3), пп. 4.2.19, 5.2.3; ГОСТ Р 53300-2009 (с изм. № 1), табл. 1 — проверено 2026-12-26";

/** Нормативный диапазон избыточного давления при закрытых дверях, Па (СП 7.13130.2013, п. 7.15, п. 7.16 б — проверено). */
export const NORM_PRESSURE_MIN_PA = 20;
export const NORM_PRESSURE_MAX_PA = 150;

/** Максимальное избыточное давление в шахтах лифтов, Па (СП 7.13130.2013, п. 7.16 б — проверено: 20…70 Па). */
export const NORM_LIFT_SHAFT_PRESSURE_MAX_PA = 70;

/** Минимальная скорость истечения воздуха в открытом дверном проёме тамбур-шлюза, м/с (СП 7.13130.2013, п. 7.15 — проверено). */
export const NORM_MIN_OPEN_VELOCITY_MS = 1.3;

/** Минимальная скорость истечения через одну открытую дверь безопасной зоны, м/с (СП 7.13130.2013, п. 7.15 — проверено). */
export const NORM_MIN_OPEN_VELOCITY_SAFE_ZONE_MS = 1.5;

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
  /** Площадь на одно место, м²: норматив задаёт расчёт по таблице Б.2 и методике [5]; 3 м² — принятое допущение. */
  areaPerPlaceM2: 3,
  /** Минимальный размер зоны, м: прямое требование норматива отсутствует; 1,5×1,5 м — принятое допущение. */
  minWidthM: 1.5,
  /** Ширина двери в зону, м: СП 59.13330.2020 п. 6.1.5 (≥ 0,9 м) — проверено. */
  minDoorWidthM: 0.9,
  /** Предельное усилие открывания двери для МГН, Н: СП 59.13330.2020 п. 6.1.5 — «не более 50 Нм» (проверено). */
  maxDoorForceN: 50,
};
