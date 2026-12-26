/**
 * Справочные данные для проверки естественной вентиляции (фаза 10).
 * Методика — проверка располагаемого напора от теплового (стекового) и ветрового
 * давления и расхода через проёмы; значения требуют сверки с СП 60.13330.2020.
 */

export const NATURAL_VENT_SOURCE =
  "СП 60.13330.2020 (с изм. 1–3); СП 131.13330.2025; СП 20.13330.2016 (с изм. 1–6) — справочные значения (аэродинамические коэффициенты и коэффициент расхода приняты как допущение), требуют сверки";

export const NATURAL_VENT_DEFAULTS = {
  heightM: 6,
  outdoorTempC: 20,
  indoorTempC: 24,
  windSpeedMs: 3,
  /** Аэродинамический коэффициент (разность наветренного и подветренного), справочно. */
  windCoefficient: 0.6,
  dischargeCoefficient: 0.6,
  inletAreaM2: 1.5,
  outletAreaM2: 1.5,
  requiredFlowM3h: 1000,
  networkLossPa: 0,
};

export const NATURAL_VENT_WIND_COEFFICIENT_DEFAULT = 0.6;
export const NATURAL_VENT_DISCHARGE_COEFFICIENT_DEFAULT = 0.6;
