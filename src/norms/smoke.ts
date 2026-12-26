/**
 * Справочные параметры и исходные значения для расчёта дымоудаления (фаза 6).
 * Все значения требуют сверки с актуальной редакцией СП 7.13130.2013 и методиками.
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

export const SMOKE_SOURCE = "Справочно; методики расчёта дымоудаления (МР к СП 7.13130.2013), сверить с актуальной редакцией";

/** Значения по умолчанию для формы и расчёта (справочные, редактируются). */
export const SMOKE_DEFAULTS = {
  roomAreaM2: 60,
  roomHeightM: 3.5,
  smokeFreeHeightM: 2.5,
  fireAreaM2: 2,
  burnRateKgM2s: 0.0145,
  heatOfCombustionKJkg: 16700,
  combustionEfficiency: 0.9,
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

/** Требуемая продолжительность работы и температура вентиляторов дымоудаления (справочно, сверить). */
export const SMOKE_FAN_EXECUTIONS: { label: string; hours: number; tempC: number }[] = [
  { label: "0,5 ч / 200 °C", hours: 0.5, tempC: 200 },
  { label: "0,5 ч / 300 °C", hours: 0.5, tempC: 300 },
  { label: "1,0 ч / 300 °C", hours: 1.0, tempC: 300 },
  { label: "2,0 ч / 400 °C", hours: 2.0, tempC: 400 },
  { label: "1,0 ч / 600 °C", hours: 1.0, tempC: 600 },
  { label: "1,5 ч / 600 °C", hours: 1.5, tempC: 600 },
];

/** Площадь помещения на один дымоприёмник, м² (справочно, п. 7.9 СП 7.13130.2013 — сверить). */
export const SMOKE_AREA_PER_INLET_M2 = 500;

/** Шаг расстановки дымоприёмников в коридоре, м (справочно). */
export const CORRIDOR_INLET_SEGMENT_M: Record<"straight" | "angled" | "ring", number> = {
  straight: 45,
  angled: 30,
  ring: 20,
};
