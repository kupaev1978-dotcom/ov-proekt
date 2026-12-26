/**
 * Справочные параметры и исходные значения для расчёта дымоудаления (фаза 6).
 * Нормативные пределы сверены с СП 7.13130.2013 (с изм. № 1–3), методики
 * и коэффициенты — с МР к СП 7.13130.2013 (МД 137-13, 2013); принятые
 * допущения (η, r, площадь очага, подсосы через шахту) отмечены в расчёте.
 */

export type SmokeScenario = "room" | "corridor" | "atrium" | "parking" | "mgn";

export const SMOKE_SCENARIO_LABELS: Record<SmokeScenario, string> = {
  room: "Помещение (горение в помещении)",
  corridor: "Коридор / холл (смежное помещение)",
  atrium: "Атриум / многосветное пространство",
  parking: "Подземная автостоянка (по кратности)",
  mgn: "Зона безопасности МГН",
};

export const SMOKE_SCENARIOS: SmokeScenario[] = ["room", "corridor", "atrium", "parking", "mgn"];

export const SMOKE_SOURCE =
  "СП 7.13130.2013 (с изм. № 1–3), пп. 7.4, 7.5, 7.8, 7.9, 7.11 а, 7.15–7.16, 8.8–8.10 — проверено 2026-12-26; МР к СП 7.13130.2013 (МД 137-13, 2013), формулы (3), (7), (8), (17), (59), приложения 1 и 3 — проверено 2026-12-26; η, r, F_очага, подсосы через шахту — допущения";

/** Значения по умолчанию для формы и расчёта (справочные, редактируются). */
export const SMOKE_DEFAULTS = {
  roomAreaM2: 60,
  roomHeightM: 3.5,
  smokeFreeHeightM: 2.5,
  /** Площадь очага пожара, м² — принятое допущение (МР площадь очага не задаёт). */
  fireAreaM2: 2,
  /** Удельная скорость выгорания, кг/(м²·с): прил. 1 МР, «мебель + бытовые изделия» (0,0145). */
  burnRateKgM2s: 0.0145,
  /** Низшая теплота сгорания, кДж/кг: прил. 1 МР, «мебель + бытовые изделия» (13,8 МДж/кг). */
  heatOfCombustionKJkg: 13800,
  /** Полнота сгорания η — принятое допущение (МР коэффициент не задаёт). */
  combustionEfficiency: 0.9,
  /** Доля конвективной составляющей r (коэффициент теплопотерь на излучение) — принятое допущение. */
  convectiveShare: 0.7,
  smokeZoneAreaM2: 60,
  ambientTempC: 20,
  doorAreaM2: 2.52,
  doorHeightM: 2.1,
  corridorLengthM: 30,
  airChangeRate: 6,
  valveCount: 1,
  valveAreaM2: 0.5,
  maxValveVelocityMs: 10,
  floorsOnShaft: 2,
  shaftVacuumPa: 50,
  valveLeakageS: 2400,
  shaftWallAreaM2: 40,
  networkLossPa: 350,
  fanReservePercent: 15,
  compensationRatio: 0.85,
  shaftMaxVelocityMs: 15,
  shaftHeightM: 0,
  shaftRoughnessM: 0.00015,
  shaftLocalZeta: 1.5,
};

/** Требуемая продолжительность работы и температура вентиляторов дымоудаления (СП 7.13130.2013, п. 7.11 а — проверено). */
export const SMOKE_FAN_EXECUTIONS: { label: string; hours: number; tempC: number }[] = [
  { label: "0,5 ч / 200 °C", hours: 0.5, tempC: 200 },
  { label: "0,5 ч / 300 °C", hours: 0.5, tempC: 300 },
  { label: "1,0 ч / 300 °C", hours: 1.0, tempC: 300 },
  { label: "2,0 ч / 400 °C", hours: 2.0, tempC: 400 },
  { label: "1,0 ч / 600 °C", hours: 1.0, tempC: 600 },
  { label: "1,5 ч / 600 °C", hours: 1.5, tempC: 600 },
];

/** Площадь помещения на один дымоприёмник, м² (СП 7.13130.2013, п. 7.9 — проверено). */
export const SMOKE_AREA_PER_INLET_M2 = 500;

/** Максимальная площадь дымовой зоны, м² (СП 7.13130.2013, пп. 7.4, 7.9 — проверено). */
export const SMOKE_ZONE_MAX_AREA_M2 = 3000;

/** Максимальная длина коридора на одну систему, м (СП 7.13130.2013, п. 7.4 — проверено). */
export const CORRIDOR_MAX_LENGTH_M = 60;

/** Шаг расстановки дымоприёмников в коридоре, м (СП 7.13130.2013, п. 7.8 — проверено). */
export const CORRIDOR_INLET_SEGMENT_M: Record<"straight" | "angled" | "ring", number> = {
  straight: 45,
  angled: 30,
  ring: 20,
};

/** Допустимый отрицательный дисбаланс при совместной работе притока и вытяжки, % (СП 7.13130.2013, п. 7.4 — проверено). */
export const NEGATIVE_IMBALANCE_MAX_PERCENT = 30;

/** Предельный перепад давления на закрытых дверях эвакуационных выходов, Па (СП 7.13130.2013, пп. 7.4, 7.16 — проверено). */
export const DOOR_PRESSURE_MAX_PA = 150;

/** Минимальное сопротивление дымогазопроницанию клапана, м³/кг (СП 7.13130.2013, п. 7.5 — проверено: 2,4·10³). */
export const VALVE_MIN_SMOKE_RESISTANCE_M3KG = 2400;
