/**
 * Расчёт подпора воздуха и чек-лист зоны безопасности МГН (фаза 7).
 * Методика: расход через открытые двери по минимальной скорости 1,3/1,5 м/с,
 * подсосы через неплотности закрытых дверей по формуле истечения,
 * тепловой (стековый) напор по высоте здания, усилие открывания двери.
 * Нормативные пределы и скорости сверены с СП 7.13130.2013 (с изм. № 1–3),
 * СП 59.13330.2020 (с изм. № 1–4), СП 1.13130.2020 (с изм. № 1–3),
 * ГОСТ Р 57327-2016 и МР к СП 7.13130.2013 (МД 137-13); μ, щели дверей
 * и тепловой напор — принятые допущения (поэтажные зависимости МР не реализованы).
 */

import { type CalcResult, type CalcStep, failure, success } from "./result";
import { calcShaftLoss } from "./shaftAerodynamics";
import { formatRu } from "./units";
import {
  MGN_PROJECTION_AREAS_M2,
  NORM_LIFT_SHAFT_PRESSURE_MAX_PA,
  NORM_MIN_OPEN_VELOCITY_MS,
  NORM_MIN_OPEN_VELOCITY_SAFE_ZONE_MS,
  NORM_PRESSURE_MAX_PA,
  NORM_PRESSURE_MIN_PA,
  type PressureObjectType,
} from "../norms/pressurization";

export interface MgnZoneInput {
  areaM2: number;
  widthM: number;
  depthM: number;
  places: number;
  companions?: number;
  doorWidthM: number;
  nearEvacuationExit: boolean;
  fireResistanceOk: boolean;
  autonomyOk: boolean;
  pressurizationProvided: boolean;
  smokeRemovalProvided: boolean;
  communicationOk: boolean;
  lightingOk: boolean;
  signageOk: boolean;
  areaPerPlaceM2?: number;
  minWidthM?: number;
  minDoorWidthM?: number;
  maxDoorForceN?: number;
}

export interface PressurizationInput {
  objectType: PressureObjectType;
  systemCode: string;
  name: string;
  /** Целевой перепад давления при закрытых дверях, Па. */
  targetPressurePa: number;
  minPressurePa: number;
  maxPressurePa: number;
  ambientTempC: number;
  indoorTempC: number;
  /** Высота здания (шахты) для учёта теплового напора, м. */
  buildingHeightM: number;
  /** Коэффициент расхода μ. */
  dischargeCoefficient: number;
  /** Открытые двери (одновременно). */
  openDoorsCount: number;
  doorWidthM: number;
  doorHeightM: number;
  /** Минимальная скорость в открытом проёме, м/с. */
  minOpenDoorVelocityMs: number;
  /** Закрытые двери (неплотности). */
  closedDoorsCount: number;
  doorGapMm: number;
  thresholdGapMm: number;
  otherLeakAreaM2: number;
  networkLossPa: number;
  reservePercent: number;
  /** Аэродинамика шахты подпора: высота, площадь, шероховатость, местные сопротивления (факультативно). */
  shaftHeightM?: number;
  shaftAreaM2?: number;
  shaftRoughnessM?: number;
  shaftLocalZeta?: number;
  reliefValveCapacityM3h: number;
  doorCloserForceN: number;
  maxDoorForceN: number;
  mgn?: MgnZoneInput;
}

export interface PressurizationCheck {
  code: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface MgnChecklistItem {
  code: string;
  title: string;
  status: "ok" | "fail";
  message: string;
  ref: string;
}

export interface PressurizationResult {
  objectType: PressureObjectType;
  densityKgM3: number;
  indoorDensityKgM3: number;
  targetPressurePa: number;
  openDoorAreaM2: number;
  openDoorFlowM3h: number;
  openDoorVelocityMs: number;
  gapAreaPerDoorM2: number;
  totalGapAreaM2: number;
  leakageFlowDoorsM3h: number;
  leakageFlowOtherM3h: number;
  leakageFlowM3h: number;
  totalFlowM3h: number;
  requiredFlowM3h: number;
  reservePercent: number;
  stackEffectPa: number;
  maxEstimatedPressurePa: number;
  networkLossPa: number;
  shaftLossPa: number;
  requiredPressurePa: number;
  reliefRequiredM3h: number;
  reliefValveCapacityM3h: number;
  doorPressureForceN: number;
  doorForceN: number;
  doorForceLimitN: number;
  doorForceOk: boolean;
  mgnChecklist: MgnChecklistItem[];
  mgnSummary: { ok: number; fail: number; total: number } | null;
  checks: PressurizationCheck[];
  steps: CalcStep[];
  warnings: { code: string; message: string }[];
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function buildMgnChecklist(
  input: PressurizationInput,
  doorForceN: number,
): { checklist: MgnChecklistItem[]; summary: { ok: number; fail: number; total: number } } {
  const m = input.mgn;
  if (!m) return { checklist: [], summary: { ok: 0, fail: 0, total: 0 } };
  const ref = "СП 59.13330.2020 (с изм. 1–4) пп. 6.1.5, 6.2.4, 6.2.21, 6.2.25–6.2.28; СП 1.13130.2020 (с изм. 1–3) пп. 4.2.19, 5.2.3, 9.2.1–9.2.6, 9.3.8; СП 7.13130.2013 (с изм. 1–3) пп. 7.15–7.16; МР к СП 7.13130.2013 пп. 4.3.1, 4.5";
  const areaPerPlace = m.areaPerPlaceM2 && m.areaPerPlaceM2 > 0 ? m.areaPerPlaceM2 : 3;
  const m4Projection = MGN_PROJECTION_AREAS_M2.wheelchair;
  const minWidth = m.minWidthM && m.minWidthM > 0 ? m.minWidthM : 1.5;
  const minDoorWidth = m.minDoorWidthM && m.minDoorWidthM > 0 ? m.minDoorWidthM : 0.9;
  const maxForce = m.maxDoorForceN && m.maxDoorForceN > 0 ? m.maxDoorForceN : 50;
  const items: MgnChecklistItem[] = [];
  const add = (code: string, title: string, ok: boolean, okMsg: string, failMsg: string) => {
    items.push({ code, title, status: ok ? "ok" : "fail", message: ok ? okMsg : failMsg, ref });
  };

  const requiredArea = Math.max(0, m.places) * areaPerPlace;
  add(
    "MGN_AREA",
    "Площадь зоны безопасности",
    m.places <= 0 ? m.areaM2 > 0 : m.areaM2 + 1e-6 >= requiredArea,
    m.places <= 0
      ? `Площадь ${formatRu(m.areaM2, 1)} м²; число мест не задано`
      : `Площадь ${formatRu(m.areaM2, 1)} м² ≥ требуемой ${formatRu(requiredArea, 1)} м² (${m.places} мест × ${formatRu(areaPerPlace, 1)} м²; проекция М4 по методике [2] — ${formatRu(m4Projection, 2)} м²/чел.)`,
    `Площадь ${formatRu(m.areaM2, 1)} м² меньше требуемой ${formatRu(requiredArea, 1)} м² (${m.places} мест × ${formatRu(areaPerPlace, 1)} м²; по методике [2] площадь определяется по проекциям МГН, М4 — ${formatRu(m4Projection, 2)} м²/чел., с учётом маневрирования)`,
  );
  add(
    "MGN_SIZE",
    "Минимальные размеры зоны",
    m.widthM + 1e-6 >= minWidth && m.depthM + 1e-6 >= minWidth,
    `Размеры ${formatRu(m.widthM, 2)} × ${formatRu(m.depthM, 2)} м (не менее ${formatRu(minWidth, 1)} × ${formatRu(minWidth, 1)} м)`,
    `Размеры ${formatRu(m.widthM, 2)} × ${formatRu(m.depthM, 2)} м меньше минимальных ${formatRu(minWidth, 1)} × ${formatRu(minWidth, 1)} м`,
  );
  add(
    "MGN_LOCATION",
    "Расположение зоны",
    m.nearEvacuationExit,
    "Зона размещена у эвакуационного выхода / в лифтовом холле",
    "Зона не привязана к эвакуационному выходу — проверить размещение",
  );
  add(
    "MGN_FIRE",
    "Огнестойкость ограждающих конструкций",
    m.fireResistanceOk,
    "Ограждающие конструкции зоны соответствуют требуемому пределу огнестойкости (подтверждено)",
    "Не подтверждена требуемая огнестойкость ограждающих конструкций зоны",
  );
  add(
    "MGN_AUTONOMY",
    "Автономность зоны",
    m.autonomyOk,
    "Автономность зоны (отдельный выход/возможность ожидания) обеспечена",
    "Не подтверждена автономность зоны безопасности",
  );
  add(
    "MGN_PRESSURIZATION",
    "Подпор воздуха в зоне",
    m.pressurizationProvided,
    "Подпор воздуха предусмотрен",
    "Подпор воздуха в зоне безопасности не предусмотрен",
  );
  add(
    "MGN_SMOKE",
    "Дымоудаление / защита от дыма",
    m.smokeRemovalProvided,
    "Защита зоны от проникновения дыма предусмотрена",
    "Не предусмотрено дымоудаление или защита зоны от дыма",
  );
  add(
    "MGN_COMM",
    "Связь и оповещение",
    m.communicationOk,
    "Связь и оповещение предусмотрены",
    "Не предусмотрены связь/оповещение зоны",
  );
  add(
    "MGN_LIGHT",
    "Аварийное освещение",
    m.lightingOk,
    "Аварийное освещение предусмотрено",
    "Не предусмотрено аварийное освещение зоны",
  );
  add(
    "MGN_SIGNAGE",
    "Знаки и разметка",
    m.signageOk,
    "Знаки и разметка зоны предусмотрены",
    "Не предусмотрены знаки/разметка зоны безопасности",
  );
  add(
    "MGN_DOOR_WIDTH",
    "Ширина дверного проёма в зону",
    m.doorWidthM + 1e-6 >= minDoorWidth,
    `Ширина двери ${formatRu(m.doorWidthM, 2)} м ≥ ${formatRu(minDoorWidth, 2)} м`,
    `Ширина двери ${formatRu(m.doorWidthM, 2)} м меньше ${formatRu(minDoorWidth, 2)} м`,
  );
  add(
    "MGN_DOOR_FORCE",
    "Усилие открывания двери в зону",
    doorForceN <= maxForce + 1e-6,
    `Расчётное усилие ${formatRu(doorForceN, 1)} Н ≤ ${formatRu(maxForce, 0)} Н`,
    `Расчётное усилие ${formatRu(doorForceN, 1)} Н превышает ${formatRu(maxForce, 0)} Н — предусмотреть КИД/регулирование`,
  );

  const ok = items.filter((i) => i.status === "ok").length;
  return { checklist: items, summary: { ok, fail: items.length - ok, total: items.length } };
}

export function calcPressurization(input: PressurizationInput): CalcResult<PressurizationResult> {
  if (!(input.doorWidthM > 0) || !(input.doorHeightM > 0)) {
    return failure("BAD_DOOR", "Ширина и высота двери должны быть положительными числами.", "м³/ч");
  }
  if (!(input.targetPressurePa > 0)) {
    return failure("BAD_PRESSURE", "Целевой перепад давления должен быть положительным.", "м³/ч");
  }
  if (!(input.ambientTempC > -273) || !(input.indoorTempC > -273)) {
    return failure("BAD_TEMP", "Температура должна быть выше абсолютного нуля.", "м³/ч");
  }

  const warnings: { code: string; message: string }[] = [];
  const steps: CalcStep[] = [];
  const checks: PressurizationCheck[] = [];

  const rhoAmb = 353 / (input.ambientTempC + 273.15);
  const rhoIndoor = 353 / (input.indoorTempC + 273.15);
  const mu = clamp(input.dischargeCoefficient > 0 ? input.dischargeCoefficient : 0.65, 0.1, 1);
  const dp = Math.max(0, input.targetPressurePa);
  const minPressure = input.minPressurePa > 0 ? input.minPressurePa : NORM_PRESSURE_MIN_PA;
  const maxPressure = input.maxPressurePa > 0 ? input.maxPressurePa : NORM_PRESSURE_MAX_PA;
  const pressureMaxForCheck =
    input.objectType === "liftShaft" ? Math.min(maxPressure, NORM_LIFT_SHAFT_PRESSURE_MAX_PA) : maxPressure;
  const vMin = input.minOpenDoorVelocityMs > 0 ? input.minOpenDoorVelocityMs : NORM_MIN_OPEN_VELOCITY_MS;
  const requiredVelocityMs =
    input.objectType === "mgnSafety" ? NORM_MIN_OPEN_VELOCITY_SAFE_ZONE_MS : NORM_MIN_OPEN_VELOCITY_MS;
  const reserve = Math.max(0, input.reservePercent);
  const networkLossPa = Math.max(0, input.networkLossPa);

  const openDoors = Math.max(0, input.openDoorsCount);
  const openDoorAreaM2 = openDoors * input.doorWidthM * input.doorHeightM;
  const openDoorFlowM3h = 3600 * vMin * openDoorAreaM2;
  const openDoorVelocityMs = openDoorAreaM2 > 0 ? openDoorFlowM3h / 3600 / openDoorAreaM2 : 0;

  steps.push({
    formula: "L_откр = 3600 · v_мин · F_откр; F_откр = N_откр · b · h",
    substitution: `v_мин = ${formatRu(vMin, 2)} м/с; N = ${openDoors}; ${formatRu(input.doorWidthM, 2)} × ${formatRu(input.doorHeightM, 2)} м`,
    result: formatRu(openDoorFlowM3h, 0),
    unit: "м³/ч",
  });

  const gapWidthM = Math.max(0, input.doorGapMm) / 1000;
  const thresholdM = Math.max(0, input.thresholdGapMm) / 1000;
  const perimeterM = 2 * input.doorHeightM + input.doorWidthM;
  const gapAreaPerDoorM2 = perimeterM * gapWidthM + input.doorWidthM * thresholdM;
  const closedDoors = Math.max(0, input.closedDoorsCount);
  const otherLeakAreaM2 = Math.max(0, input.otherLeakAreaM2);
  const totalGapAreaM2 = closedDoors * gapAreaPerDoorM2 + otherLeakAreaM2;

  const orificeVelocity = Math.sqrt((2 * dp) / rhoAmb);
  const leakageFlowDoorsM3h = 3600 * mu * closedDoors * gapAreaPerDoorM2 * orificeVelocity;
  const leakageFlowOtherM3h = 3600 * mu * otherLeakAreaM2 * orificeVelocity;
  const leakageFlowM3h = leakageFlowDoorsM3h + leakageFlowOtherM3h;

  steps.push({
    formula: "F_щел = (2·h + b)·δ_пер + b·δ_пор",
    substitution: `(2·${formatRu(input.doorHeightM, 2)} + ${formatRu(input.doorWidthM, 2)}) · ${formatRu(gapWidthM * 1000, 2)} мм + ${formatRu(input.doorWidthM, 2)} · ${formatRu(thresholdM * 1000, 1)} мм`,
    result: formatRu(gapAreaPerDoorM2, 4),
    unit: "м²/дверь",
  });
  steps.push({
    formula: "L_щел = 3600 · μ · F_щел · √(2·ΔP/ρ)",
    substitution: `μ = ${formatRu(mu, 2)}; F_щел = ${formatRu(totalGapAreaM2, 4)} м²; ΔP = ${formatRu(dp, 0)} Па; ρ = ${formatRu(rhoAmb, 3)} кг/м³`,
    result: formatRu(leakageFlowM3h, 0),
    unit: "м³/ч",
  });

  const totalFlowM3h = openDoorFlowM3h + leakageFlowM3h;
  const requiredFlowM3h = totalFlowM3h * (1 + reserve / 100);
  steps.push({
    formula: "L_расч = L_откр + L_щел; L_вент = L_расч · (1 + запас/100)",
    substitution: `${formatRu(openDoorFlowM3h, 0)} + ${formatRu(leakageFlowM3h, 0)} = ${formatRu(totalFlowM3h, 0)} м³/ч; запас ${formatRu(reserve, 0)} %`,
    result: formatRu(requiredFlowM3h, 0),
    unit: "м³/ч",
  });

  const shaftHeightM = Math.max(0, input.shaftHeightM ?? 0);
  const shaftAreaM2 = Math.max(0, input.shaftAreaM2 ?? 0);
  let shaftLossPa = 0;
  if (shaftHeightM > 0 && shaftAreaM2 > 0) {
    const shaftCalc = calcShaftLoss({
      heightM: shaftHeightM,
      areaM2: shaftAreaM2,
      flowM3h: requiredFlowM3h,
      tempC: input.indoorTempC,
      roughnessM: input.shaftRoughnessM ?? 0.00015,
      localZeta: input.shaftLocalZeta ?? 1.5,
    });
    if (shaftCalc.ok && shaftCalc.value) {
      shaftLossPa = shaftCalc.value.totalPa;
      steps.push({
        formula: "Δp_шахты = λ·(H/d_экв)·ρv²/2 + Σζ·ρv²/2",
        substitution: `H = ${formatRu(shaftHeightM, 1)} м; F = ${formatRu(shaftAreaM2, 3)} м²; v = ${formatRu(shaftCalc.value.velocityMs, 2)} м/с`,
        result: formatRu(shaftLossPa, 1),
        unit: "Па",
      });
      checks.push({
        code: "SHAFT_LOSS",
        title: "Аэродинамика шахты подпора",
        ok: true,
        message: `Потери в шахте: ${formatRu(shaftLossPa, 0)} Па (трение ${formatRu(shaftCalc.value.frictionPa, 0)} Па, местные ${formatRu(shaftCalc.value.localPa, 0)} Па).`,
      });
    }
  }
  const requiredPressurePa = (dp + networkLossPa + shaftLossPa) * (1 + reserve / 100);
  steps.push({
    formula: "p_тр = (ΔP + Δp_сети + Δp_шахты) · (1 + запас/100)",
    substitution: `(${formatRu(dp, 0)} + ${formatRu(networkLossPa, 0)} + ${formatRu(shaftLossPa, 0)}) Па · (1 + ${formatRu(reserve, 0)} / 100)`,
    result: formatRu(requiredPressurePa, 1),
    unit: "Па",
  });

  const stackEffectPa =
    (Math.max(0, input.buildingHeightM) * 9.81 * Math.abs(rhoAmb - rhoIndoor)) / 2;
  const maxEstimatedPressurePa = dp + stackEffectPa;
  if (input.buildingHeightM > 0) {
    steps.push({
      formula: "Δp_т = g · H · |ρ_н − ρ_в| / 2",
      substitution: `9,81 · ${formatRu(input.buildingHeightM, 1)} м · |${formatRu(rhoAmb, 3)} − ${formatRu(rhoIndoor, 3)}| / 2`,
      result: formatRu(stackEffectPa, 1),
      unit: "Па",
    });
  }

  const doorAreaM2 = input.doorWidthM * input.doorHeightM;
  const doorPressureForceN = (dp * doorAreaM2) / 2;
  const closerForce = Math.max(0, input.doorCloserForceN);
  const doorForceN = doorPressureForceN + closerForce;
  const doorForceLimitN = input.maxDoorForceN > 0 ? input.maxDoorForceN : 100;
  const doorForceOk = doorForceN <= doorForceLimitN + 1e-6;
  steps.push({
    formula: "F_двери = ΔP · F_дв / 2 + F_доводчика",
    substitution: `${formatRu(dp, 0)} Па · ${formatRu(doorAreaM2, 2)} м² / 2 + ${formatRu(closerForce, 0)} Н`,
    result: formatRu(doorForceN, 1),
    unit: "Н",
  });

  const reliefRequiredM3h = Math.max(0, requiredFlowM3h - leakageFlowM3h);
  const reliefCapacity = Math.max(0, input.reliefValveCapacityM3h);

  checks.push({
    code: "PRESSURE_RANGE",
    title: "Перепад давления при закрытых дверях",
    ok: dp >= minPressure - 1e-6 && dp <= pressureMaxForCheck + 1e-6,
    message: `ΔP = ${formatRu(dp, 0)} Па при допустимом диапазоне ${formatRu(minPressure, 0)}…${formatRu(pressureMaxForCheck, 0)} Па (СП 7.13130.2013 с изм. 1–3, пп. 7.15–7.16${input.objectType === "liftShaft" ? "; для шахт лифтов — 20…70 Па по п. 7.16 б" : ""})`,
  });
  checks.push({
    code: "OPEN_DOOR_VELOCITY",
    title: "Скорость в открытом дверном проёме",
    ok: openDoorAreaM2 > 0 && openDoorVelocityMs >= requiredVelocityMs - 1e-6,
    message:
      openDoorAreaM2 > 0
        ? `v = ${formatRu(openDoorVelocityMs, 2)} м/с (требуется не менее ${formatRu(requiredVelocityMs, 1)} м/с по СП 7.13130.2013 п. 7.15); расход через открытые двери ${formatRu(openDoorFlowM3h, 0)} м³/ч`
        : "Открытые двери не заданы",
  });
  checks.push({
    code: "STACK_PRESSURE",
    title: "Тепловой напор и верхняя зона",
    ok: updateOk(input.buildingHeightM, maxEstimatedPressurePa, maxPressure),
    message:
      input.buildingHeightM > 0
        ? `С учётом теплового напора ${formatRu(stackEffectPa, 1)} Па расчётный перепад в верхней зоне ${formatRu(maxEstimatedPressurePa, 1)} Па (допустимо ≤ ${formatRu(maxPressure, 0)} Па)`
        : "Высота здания не задана — тепловой напор не учитывается",
  });
  checks.push({
    code: "DOOR_FORCE",
    title: "Усилие открывания двери",
    ok: doorForceOk,
    message: `Усилие ${formatRu(doorForceN, 1)} Н (давление ${formatRu(doorPressureForceN, 1)} Н + доводчик ${formatRu(closerForce, 0)} Н) при пределе ${formatRu(doorForceLimitN, 0)} Н`,
  });
  if (reliefCapacity > 0) {
    checks.push({
      code: "RELIEF",
      title: "Клапан избыточного давления (КИД)",
      ok: reliefCapacity + 1e-6 >= reliefRequiredM3h,
      message: `Принято ${formatRu(reliefCapacity, 0)} м³/ч; требуется не менее ${formatRu(reliefRequiredM3h, 0)} м³/ч для сброса избытка при закрытых дверях`,
    });
  } else {
    checks.push({
      code: "RELIEF",
      title: "Клапан избыточного давления (КИД)",
      ok: true,
      message: `Предусмотреть КИД производительностью не менее ${formatRu(reliefRequiredM3h, 0)} м³/ч (в исходных данных не задан)`,
    });
  }

  if (!doorForceOk) {
    warnings.push({
      code: "DOOR_FORCE_HIGH",
      message: `Усилие открывания двери ${formatRu(doorForceN, 1)} Н выше ${formatRu(doorForceLimitN, 0)} Н — предусмотреть КИД или снизить перепад.`,
    });
  }
  if (maxEstimatedPressurePa > maxPressure + 1e-6) {
    warnings.push({
      code: "STACK_OVERPRESSURE",
      message: `С учётом теплового напора перепад в верхней зоне ${formatRu(maxEstimatedPressurePa, 1)} Па превышает ${formatRu(maxPressure, 0)} Па — требуется регулирование давления (КИД).`,
    });
  }
  if (totalGapAreaM2 <= 0) {
    warnings.push({
      code: "NO_LEAK_AREA",
      message: "Площадь неплотностей закрытых дверей не задана — подсосы не учитываются.",
    });
  }

  const mgnResult = buildMgnChecklist(input, doorForceN);

  const result: PressurizationResult = {
    objectType: input.objectType,
    densityKgM3: rhoAmb,
    indoorDensityKgM3: rhoIndoor,
    targetPressurePa: dp,
    openDoorAreaM2,
    openDoorFlowM3h,
    openDoorVelocityMs,
    gapAreaPerDoorM2,
    totalGapAreaM2,
    leakageFlowDoorsM3h,
    leakageFlowOtherM3h,
    leakageFlowM3h,
    totalFlowM3h,
    requiredFlowM3h,
    reservePercent: reserve,
    stackEffectPa,
    maxEstimatedPressurePa,
    networkLossPa,
    shaftLossPa,
    requiredPressurePa,
    reliefRequiredM3h,
    reliefValveCapacityM3h: reliefCapacity,
    doorPressureForceN,
    doorForceN,
    doorForceLimitN,
    doorForceOk,
    mgnChecklist: mgnResult.checklist,
    mgnSummary: input.mgn ? mgnResult.summary : null,
    checks,
    steps,
    warnings,
  };

  return success(result, "м³/ч", steps, {
    warnings,
    applicability: [
      "Расчёт — проектная оценка (МР к СП 7.13130.2013): расход через открытые двери по минимальной скорости 1,3 м/с (тамбур-шлюзы, п. 4.3.1) или 1,5 м/с (безопасные зоны, п. 4.5), подсосы через неплотности по формуле истечения, тепловой напор по высоте здания.",
      "Нормативный диапазон 20…150 Па (в шахтах лифтов 20…70 Па), скорости 1,3/1,5 м/с и предел 150 Па на закрытых дверях лестничной клетки приняты по СП 7.13130.2013 (с изм. 1–3, пп. 7.4, 7.15–7.16) и подтверждены МР к СП 7.13130.2013 (пп. 4.1.1, 4.3.1, 4.5); воздушные завесы — 10 м/с и 0,03 м (п. 4.3.2); дисбаланс компенсации −0,3 ≤ λ ≤ 0,3 (п. 4.4); воздух в зоне безопасности — не ниже 18 °C (п. 4.5).",
      "Усилие открывания двери для МГН 50 Н — по СП 59.13330.2020 п. 6.1.5, СП 1.13130.2020 п. 9.3.8 и ГОСТ Р 57327-2016 п. 5.8 (в текстах СП — «50 Нм»); для металлических противопожарных дверей — не более 100 Н (ГОСТ Р 57327-2016 п. 5.8); для обычных дверей нормативное значение не установлено — 100 Н принято по аналогии как допущение.",
      "Модель упрощённая: μ = 0,65, щели 1,5/5 мм, тепловой напор по высоте — принятые допущения; поэтажные зависимости МР (формулы (23)–(58), (62)–(69)) и сопротивление воздухопроницанию дверей S_d по паспортам не реализованы — для ответственных объектов уточнить по полной методике и проекту.",
    ],
  });
}

function updateOk(buildingHeightM: number, maxEstimatedPa: number, maxPressurePa: number): boolean {
  if (!(buildingHeightM > 0)) return true;
  return maxEstimatedPa <= maxPressurePa + 1e-6;
}
