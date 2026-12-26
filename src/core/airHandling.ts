/**
 * Обработка приточного воздуха: набор процессов от наружного воздуха до притока.
 * СИ: температуры °C, влагосодержание кг/кг, энтальпия кДж/кг, расход м³/ч, мощность Вт.
 *
 * Схемы: прямоточная, с рециркуляцией, с рекуперацией, двухступенчатая (осушка + догрев).
 * Секции: рекуператор, смеситель, нагреватель, охладитель, увлажнитель, догрев.
 */

import {
  airPoint,
  dewPointC,
  enthalpyKJkg,
  relativeHumidityFromD,
  saturationD,
  temperatureFromEnthalpy,
  type AirPoint,
} from "./id";
import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export type AirScheme = "direct" | "recirculation" | "recuperation" | "twoStage";
export type AirPeriod = "cold" | "warm" | "transition";
export type HumidificationMode = "none" | "steam" | "water";
export type RecoveryMode = "temperature" | "enthalpy";

export interface AirStateInput {
  tC: number;
  dKgKg: number;
}

export interface AirTreatmentInput {
  period: AirPeriod;
  scheme: AirScheme;
  /** Расход приточного воздуха, м³/ч. */
  flowM3h: number;
  outdoor: AirStateInput;
  indoor: AirStateInput;
  /** Требуемая температура приточного воздуха, °C. */
  supplyTC: number;
  /** Требуемое влагосодержание приточного воздуха, кг/кг. */
  supplyDKgKg: number;
  /** Доля рециркуляции 0…0,9 (только для схемы с рециркуляцией). */
  recirculationShare?: number;
  /** КПД рекуперации 0…0,95 (только для схемы с рекуперацией). */
  recoveryEfficiency?: number;
  recoveryMode?: RecoveryMode;
  humidification?: HumidificationMode;
  steamTempC?: number;
  waterTempC?: number;
  pressurePa?: number;
  /** Минимальный расход наружного воздуха (санитарная норма), м³/ч. */
  minOutdoorM3h?: number;
  heatingWaterSupplyC?: number;
  heatingWaterReturnC?: number;
  coolingWaterSupplyC?: number;
  coolingWaterReturnC?: number;
  /** Допустимое переохлаждение в тёплый период, К. */
  maxSupplyOvercoolK?: number;
  /** Допустимый перегрев в холодный период, К. */
  maxSupplyOverheatK?: number;
  rhoKgM3?: number;
}

export type StageKind = "recovery" | "mixing" | "heater" | "cooler" | "humidifier" | "reheat";

export interface TreatmentStage {
  kind: StageKind;
  title: string;
  from: AirPoint;
  to: AirPoint;
  /** + нагрев (в т.ч. тепло увлажнителя), − охлаждение, Вт. */
  loadW: number;
  /** Расход теплоносителя/холодоносителя, м³/ч. */
  mediumFlowM3h?: number;
  /** + увлажнение, − конденсат, кг/ч. */
  moistureKgH?: number;
  steps: CalcStep[];
}

export interface TreatmentCheck {
  code: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface AirTreatmentResult {
  period: AirPeriod;
  scheme: AirScheme;
  /** Расход приточного воздуха, м³/ч. */
  flowM3h: number;
  outdoor: AirPoint;
  indoor: AirPoint;
  supply: AirPoint;
  targetTC: number;
  targetDKgKg: number;
  stages: TreatmentStage[];
  heatingW: number;
  humidifierW: number;
  coolingW: number;
  humidificationKgH: number;
  condensateKgH: number;
  /** Теплота рекуператора, Вт: положительная — экономия, отрицательная — нагрев наружного воздуха. */
  recoveryW: number;
  checks: TreatmentCheck[];
  steps: CalcStep[];
  warnings: { code: string; message: string }[];
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

export function calcAirTreatment(input: AirTreatmentInput): CalcResult<AirTreatmentResult> {
  if (!Number.isFinite(input.flowM3h) || input.flowM3h <= 0) {
    return failure("BAD_FLOW", "Расход приточного воздуха должен быть положительным.", "Вт");
  }
  if (
    !Number.isFinite(input.outdoor.tC) ||
    !Number.isFinite(input.outdoor.dKgKg) ||
    !Number.isFinite(input.indoor.tC) ||
    !Number.isFinite(input.indoor.dKgKg) ||
    !Number.isFinite(input.supplyTC) ||
    !Number.isFinite(input.supplyDKgKg)
  ) {
    return failure("BAD_INPUT", "Параметры воздуха должны быть числами.", "Вт");
  }

  const P = input.pressurePa ?? 101325;
  const rho = input.rhoKgM3 ?? 1.2;
  const G = (input.flowM3h / 3600) * rho;
  const outdoor = airPoint(input.outdoor.tC, Math.max(0, input.outdoor.dKgKg), P);
  const indoor = airPoint(input.indoor.tC, Math.max(0, input.indoor.dKgKg), P);
  const targetT = input.supplyTC;
  let targetD = Math.max(0, input.supplyDKgKg);

  const warnings: { code: string; message: string }[] = [];
  const steps: CalcStep[] = [];
  const checks: TreatmentCheck[] = [];
  const stages: TreatmentStage[] = [];

  const satAtTarget = saturationD(targetT, P);
  if (targetD > satAtTarget) {
    targetD = satAtTarget;
    warnings.push({
      code: "TARGET_OVER_SATURATION",
      message: "Требуемое влагосодержание притока выше насыщения при заданной температуре — принято насыщение.",
    });
  }

  let state = outdoor;
  let recoveryW = 0;

  const addStage = (
    kind: StageKind,
    title: string,
    from: AirPoint,
    to: AirPoint,
    loadW: number,
    opts: { mediumFlowM3h?: number; moistureKgH?: number; steps?: CalcStep[] } = {},
  ) => {
    const stageSteps = opts.steps ?? [];
    stages.push({
      kind,
      title,
      from,
      to,
      loadW,
      mediumFlowM3h: opts.mediumFlowM3h,
      moistureKgH: opts.moistureKgH,
      steps: stageSteps,
    });
    steps.push(...stageSteps);
    state = to;
  };

  const recShare = input.scheme === "recirculation" ? clamp(input.recirculationShare ?? 0, 0, 0.9) : 0;
  if ((input.scheme === "recirculation" && (input.recirculationShare ?? 0) > 0.9) || (input.recirculationShare ?? 0) < 0) {
    warnings.push({ code: "RECIRCLATION_RANGE", message: "Доля рециркуляции ограничена диапазоном 0…90 %." });
  }

  // --- Рекуперация или смешение -------------------------------------------------
  if (input.scheme === "recuperation") {
    const etaRaw = input.recoveryEfficiency ?? 0.6;
    const eta = clamp(etaRaw, 0, 0.95);
    if (!Number.isFinite(etaRaw) || etaRaw > 0.95) {
      warnings.push({ code: "RECOVERY_RANGE", message: "КПД рекуперации ограничен диапазоном 0…95 %." });
    }
    const mode = input.recoveryMode ?? "temperature";
    let after: AirPoint;
    if (mode === "temperature") {
      const t2 = outdoor.tC + eta * (indoor.tC - outdoor.tC);
      let d2 = outdoor.dKgKg;
      if (relativeHumidityFromD(t2, d2, P) > 1) d2 = saturationD(t2, P);
      after = airPoint(t2, d2, P);
    } else {
      const h2 = outdoor.hKJkg + eta * (indoor.hKJkg - outdoor.hKJkg);
      let d2 = outdoor.dKgKg + eta * (indoor.dKgKg - outdoor.dKgKg);
      const t2raw = temperatureFromEnthalpy(h2, d2);
      if (relativeHumidityFromD(t2raw, d2, P) > 1) d2 = saturationD(t2raw, P);
      after = airPoint(temperatureFromEnthalpy(h2, d2), d2, P);
    }
    const savedW = (after.hKJkg - outdoor.hKJkg) * G * 1000;
    recoveryW = savedW;
    const stepsR: CalcStep[] = [
      {
        formula:
          mode === "temperature"
            ? "t₂ = t_н + η·(t_ух − t_н); d₂ = d_н"
            : "h₂ = h_н + η·(h_ух − h_н); d₂ = d_н + η·(d_ух − d_н)",
        substitution: `η = ${formatRu(eta * 100, 0)} %; t_н = ${formatRu(outdoor.tC, 1)} °C; t_ух = ${formatRu(indoor.tC, 1)} °C`,
        result: formatRu(after.tC, 2),
        unit: "°C",
      },
      {
        formula: "Q_рек = G · (h₂ − h_н)",
        substitution: `${formatRu(G, 4)} кг/с · (${formatRu(after.hKJkg, 2)} − ${formatRu(outdoor.hKJkg, 2)}) кДж/кг`,
        result: formatRu(savedW / 1000, 2),
        unit: "кВт",
      },
    ];
    addStage(
      "recovery",
      mode === "temperature" ? "Рекуперация по температуре" : "Рекуперация по энтальпии",
      outdoor,
      after,
      savedW,
      { steps: stepsR },
    );
  } else if (input.scheme === "recirculation") {
    const shareIn = 1 - recShare;
    const dMix = shareIn * outdoor.dKgKg + recShare * indoor.dKgKg;
    const hMix = shareIn * outdoor.hKJkg + recShare * indoor.hKJkg;
    const tMix = temperatureFromEnthalpy(hMix, dMix);
    const after = airPoint(tMix, dMix, P);
    const stepsM: CalcStep[] = [
      {
        formula: "d_см = (1 − r)·d_н + r·d_в",
        substitution: `r = ${formatRu(recShare * 100, 0)} %`,
        result: formatRu(dMix * 1000, 3),
        unit: "г/кг",
      },
      {
        formula: "h_см = (1 − r)·h_н + r·h_в",
        substitution: `${formatRu(shareIn, 2)}·${formatRu(outdoor.hKJkg, 2)} + ${formatRu(recShare, 2)}·${formatRu(indoor.hKJkg, 2)}`,
        result: formatRu(hMix, 2),
        unit: "кДж/кг",
      },
      {
        formula: "t_см = (h_см − 2501·d_см)/(1,006 + 1,86·d_см)",
        substitution: `d_см = ${formatRu(dMix, 5)} кг/кг`,
        result: formatRu(tMix, 2),
        unit: "°C",
      },
    ];
    addStage("mixing", "Смешение с рециркуляцией", outdoor, after, 0, { steps: stepsM });
  }

  // --- Секции обработки ---------------------------------------------------------
  const humidMode: HumidificationMode = input.humidification ?? "none";
  const humidTempC = humidMode === "steam" ? (input.steamTempC ?? 100) : (input.waterTempC ?? 20);
  const hHumid = humidMode === "steam" ? 2501 + 1.86 * humidTempC : 4.19 * humidTempC;
  const heatWaterSupply = input.heatingWaterSupplyC ?? 95;
  const heatWaterReturn = input.heatingWaterReturnC ?? 70;
  const coolWaterSupply = input.coolingWaterSupplyC ?? 7;
  const coolWaterReturn = input.coolingWaterReturnC ?? 12;

  const mediumFlowM3h = (loadW: number, deltaT: number): number =>
    ((Math.abs(loadW) / 1000) / (4.186 * Math.max(1, deltaT))) * 3.6;

  const addHeater = (kind: "heater" | "reheat", title: string, toT: number): void => {
    const from = state;
    if (toT <= from.tC + 0.02) return;
    const to = airPoint(toT, from.dKgKg, P);
    const loadW = (to.hKJkg - from.hKJkg) * G * 1000;
    if (loadW <= 0.5) return;
    const mediumFlow = mediumFlowM3h(loadW, heatWaterSupply - heatWaterReturn);
    const stepsH: CalcStep[] = [
      {
        formula: "Q = G · (h₂ − h₁)",
        substitution: `${formatRu(G, 4)} кг/с · (${formatRu(to.hKJkg, 2)} − ${formatRu(from.hKJkg, 2)}) кДж/кг`,
        result: formatRu(loadW / 1000, 2),
        unit: "кВт",
      },
      {
        formula: "G_т = Q / (c_в · Δt_т)",
        substitution: `${formatRu(loadW / 1000, 2)} кВт / (4,186 · ${formatRu(heatWaterSupply - heatWaterReturn, 0)} К)`,
        result: formatRu(mediumFlow, 3),
        unit: "м³/ч",
      },
    ];
    addStage(kind, title, from, to, loadW, { mediumFlowM3h: mediumFlow, steps: stepsH });
  };

  const addHumidifier = (): void => {
    const from = state;
    const dd = targetD - from.dKgKg;
    if (dd <= 1e-9) return;
    const hAfter = from.hKJkg + dd * hHumid;
    const tAfter = temperatureFromEnthalpy(hAfter, targetD);
    const to = airPoint(tAfter, targetD, P);
    const loadW = Math.max(0, (to.hKJkg - from.hKJkg) * G * 1000);
    const moistureKgH = dd * G * 3600;
    const stepsH: CalcStep[] = [
      {
        formula: "Δd = G_вл / G",
        substitution: `${formatRu(moistureKgH, 2)} кг/ч / ${formatRu(G * 3600, 1)} кг/ч`,
        result: formatRu(dd * 1000, 3),
        unit: "г/кг",
      },
      {
        formula: humidMode === "steam" ? "h_пара = 2501 + 1,86·t_пара" : "h_воды = 4,19·t_воды",
        substitution: `${formatRu(humidTempC, 0)} °C`,
        result: formatRu(hHumid, 1),
        unit: "кДж/кг",
      },
      {
        formula: "t₂ = (h₁ + Δd·h_вл − 2501·d₂)/(1,006 + 1,86·d₂)",
        substitution: `d₂ = ${formatRu(targetD * 1000, 3)} г/кг`,
        result: formatRu(tAfter, 2),
        unit: "°C",
      },
      {
        formula: "G_вл = G · Δd",
        substitution: `${formatRu(G, 4)} кг/с · ${formatRu(dd, 5)} кг/кг`,
        result: formatRu(moistureKgH, 2),
        unit: "кг/ч",
      },
    ];
    addStage(
      "humidifier",
      humidMode === "steam" ? "Увлажнение паром" : "Увлажнение водой",
      from,
      to,
      loadW,
      { moistureKgH, steps: stepsH },
    );
  };

  const needCooling = state.tC > targetT + 0.05;
  const tooHumid = state.dKgKg > targetD + 1e-6;

  if (!needCooling && !tooHumid) {
    // Нагрев и/или увлажнение.
    const tooDry = state.dKgKg < targetD - 1e-6;
    if (tooDry && humidMode !== "none") {
      const dd = targetD - state.dKgKg;
      const hTarget = enthalpyKJkg(targetT, targetD);
      const hPre = hTarget - dd * hHumid;
      const tPre = temperatureFromEnthalpy(hPre, state.dKgKg);
      if (tPre > state.tC + 0.05) {
        addHeater("heater", "Подогрев перед увлажнением", tPre);
      }
      addHumidifier();
      if (state.tC < targetT - 0.1) addHeater("reheat", "Догрев после увлажнения", targetT);
      if (state.tC > targetT + 0.5) {
        warnings.push({
          code: "SUPPLY_TEMP_HIGH",
          message: `После увлажнения температура притока ${formatRu(state.tC, 1)} °C выше заданной ${formatRu(targetT, 1)} °C.`,
        });
      }
    } else {
      if (state.tC < targetT - 0.05) addHeater("heater", "Подогрев", targetT);
      if (tooDry && humidMode === "none") {
        warnings.push({
          code: "HUMIDIFICATION_OFF",
          message: "Влагосодержание притока ниже требуемого; увлажнение не предусмотрено.",
        });
      }
    }
  } else {
    // Охлаждение (в двухступенчатой схеме — с осушкой и догревом).
    const from = state;
    let tCool = Math.min(from.tC, targetT);
    if (tooHumid && input.scheme === "twoStage") {
      tCool = Math.min(targetT, dewPointC(targetD, P));
    }
    const dSatCool = saturationD(tCool, P);
    const dCooled = Math.min(from.dKgKg, dSatCool);
    const cooled = airPoint(tCool, dCooled, P);
    const coolerLoadW = (cooled.hKJkg - from.hKJkg) * G * 1000;
    if (coolerLoadW < -0.5) {
      const condKgH = Math.max(0, (from.dKgKg - dCooled) * G * 3600);
      const mediumFlow = mediumFlowM3h(coolerLoadW, coolWaterReturn - coolWaterSupply);
      const stepsC: CalcStep[] = [
        {
          formula: "Q = G · (h₂ − h₁)",
          substitution: `${formatRu(G, 4)} кг/с · (${formatRu(cooled.hKJkg, 2)} − ${formatRu(from.hKJkg, 2)}) кДж/кг`,
          result: formatRu(coolerLoadW / 1000, 2),
          unit: "кВт",
        },
        {
          formula: "G_х = Q / (c_в · Δt_х)",
          substitution: `${formatRu(Math.abs(coolerLoadW) / 1000, 2)} кВт / (4,186 · ${formatRu(coolWaterReturn - coolWaterSupply, 0)} К)`,
          result: formatRu(mediumFlow, 3),
          unit: "м³/ч",
        },
      ];
      if (condKgH > 0.001) {
        stepsC.push({
          formula: "W_конд = G · (d₁ − d₂)",
          substitution: `${formatRu(G, 4)} кг/с · (${formatRu(from.dKgKg, 5)} − ${formatRu(dCooled, 5)}) кг/кг`,
          result: formatRu(condKgH, 2),
          unit: "кг/ч",
        });
      }
      addStage("cooler", condKgH > 0.001 ? "Охлаждение с осушкой" : "Охлаждение", from, cooled, coolerLoadW, {
        mediumFlowM3h: mediumFlow,
        moistureKgH: condKgH > 0.001 ? -condKgH : undefined,
        steps: stepsC,
      });
    }
    if (state.tC < targetT - 0.05) addHeater("reheat", "Догрев после охлаждения", targetT);
    if (state.dKgKg > targetD + 1e-6) {
      if (input.scheme === "twoStage") {
        warnings.push({
          code: "DEHUM_NOT_REACHED",
          message: `Требуемое влагосодержание ${formatRu(targetD * 1000, 2)} г/кг не достигается после охлаждения: получено ${formatRu(state.dKgKg * 1000, 2)} г/кг.`,
        });
      } else {
        warnings.push({
          code: "DEHUM_NEEDED",
          message: `Влагосодержание притока ${formatRu(state.dKgKg * 1000, 2)} г/кг выше требуемого ${formatRu(targetD * 1000, 2)} г/кг — нужна осушка (двухступенчатая схема: охлаждение ниже точки росы и догрев).`,
        });
      }
    } else if (state.dKgKg < targetD - 1e-6 && humidMode !== "none" && state.tC <= targetT + 0.05) {
      addHumidifier();
      if (state.tC > targetT + 0.5) {
        warnings.push({
          code: "SUPPLY_TEMP_HIGH",
          message: `После увлажнения температура притока ${formatRu(state.tC, 1)} °C выше заданной ${formatRu(targetT, 1)} °C.`,
        });
      }
    }
  }

  const supply = state;

  // --- Проверки -----------------------------------------------------------------
  const outdoorFlowM3h = input.scheme === "recirculation" ? input.flowM3h * (1 - recShare) : input.flowM3h;
  const minOutdoor = input.minOutdoorM3h ?? 0;
  checks.push({
    code: "MIN_OUTDOOR",
    title: "Подача наружного воздуха",
    ok: minOutdoor <= 0 ? true : outdoorFlowM3h + 1e-6 >= minOutdoor,
    message:
      minOutdoor > 0
        ? `Наружный воздух ${formatRu(outdoorFlowM3h, 0)} м³/ч при санитарном минимуме ${formatRu(minOutdoor, 0)} м³/ч`
        : `Наружный воздух ${formatRu(outdoorFlowM3h, 0)} м³/ч (минимум не задан)`,
  });

  const maxOvercool = input.maxSupplyOvercoolK ?? 10;
  const maxOverheat = input.maxSupplyOverheatK ?? 6;
  if (input.period === "warm") {
    const diff = indoor.tC - supply.tC;
    checks.push({
      code: "SUPPLY_T",
      title: "Температура притока (переохлаждение)",
      ok: diff <= maxOvercool + 1e-6,
      message: `t_пр = ${formatRu(supply.tC, 1)} °C, t_в = ${formatRu(indoor.tC, 1)} °C, Δt = ${formatRu(diff, 1)} К (допустимо ≤ ${formatRu(maxOvercool, 0)} К)`,
    });
  } else {
    const diff = supply.tC - indoor.tC;
    checks.push({
      code: "SUPPLY_T",
      title: "Температура притока (перегрев)",
      ok: diff <= maxOverheat + 1e-6,
      message: `t_пр = ${formatRu(supply.tC, 1)} °C, t_в = ${formatRu(indoor.tC, 1)} °C, Δt = ${formatRu(diff, 1)} К (допустимо ≤ ${formatRu(maxOverheat, 0)} К)`,
    });
  }

  const dTol = Math.max(0.0002, targetD * 0.05);
  const dOk = Math.abs(supply.dKgKg - targetD) <= dTol;
  checks.push({
    code: "SUPPLY_D",
    title: "Влагосодержание притока",
    ok: dOk,
    message:
      supply.dKgKg < targetD - dTol
        ? `Приток ${formatRu(supply.dKgKg * 1000, 2)} г/кг ниже требуемого ${formatRu(targetD * 1000, 2)} г/кг${humidMode === "none" ? " — увлажнение не предусмотрено" : ""}`
        : supply.dKgKg > targetD + dTol
          ? `Приток ${formatRu(supply.dKgKg * 1000, 2)} г/кг выше требуемого ${formatRu(targetD * 1000, 2)} г/кг — требуется осушка`
          : `Приток ${formatRu(supply.dKgKg * 1000, 2)} г/кг соответствует требуемому ${formatRu(targetD * 1000, 2)} г/кг`,
  });

  checks.push({
    code: "SUPPLY_RH",
    title: "Относительная влажность притока",
    ok: supply.phi <= 1.0001,
    message: `φ = ${formatRu(supply.phi * 100, 0)} %`,
  });

  if (input.scheme === "recuperation") {
    const eta = clamp(input.recoveryEfficiency ?? 0.6, 0, 0.95);
    const tExhaustOut = indoor.tC - eta * (indoor.tC - outdoor.tC);
    const dewIndoor = dewPointC(indoor.dKgKg, P);
    const condensation = tExhaustOut < dewIndoor - 0.05;
    const frost = tExhaustOut < 0 && condensation;
    checks.push({
      code: "RECUPERATOR_FREEZE",
      title: "Рекуператор: конденсация и обледенение",
      ok: !frost,
      message: frost
        ? `Температура удаляемого воздуха на выходе из рекуператора ${formatRu(tExhaustOut, 1)} °C ниже точки росы ${formatRu(dewIndoor, 1)} °C и ниже 0 °C — риск обледенения; предусмотреть защиту (подогрев/байпас)`
        : condensation
          ? `Температура удаляемого воздуха ${formatRu(tExhaustOut, 1)} °C ниже точки росы ${formatRu(dewIndoor, 1)} °C — образуется конденсат; при отрицательных температурах — обледенение`
          : `Температура удаляемого воздуха на выходе ${formatRu(tExhaustOut, 1)} °C выше точки росы ${formatRu(dewIndoor, 1)} °C — конденсации нет`,
    });
    if (input.period === "warm" && recoveryW > 1) {
      checks.push({
        code: "RECOVERY_HEAT",
        title: "Рекуперация в тёплый период",
        ok: false,
        message: `Наружный воздух холоднее внутреннего: рекуператор подогревает приток на ${formatRu(recoveryW / 1000, 2)} кВт — предусмотреть байпас`,
      });
    } else if (input.period !== "warm" && recoveryW < -1) {
      checks.push({
        code: "RECOVERY_COOL",
        title: "Рекуперация в холодный период",
        ok: false,
        message: `Рекуператор охлаждает приток на ${formatRu(-recoveryW / 1000, 2)} кВт — проверить параметры`,
      });
    }
  }

  for (const s of stages) {
    if ((s.kind === "heater" || s.kind === "reheat") && s.to.tC > heatWaterSupply - 5) {
      checks.push({
        code: "HEATER_T",
        title: "Нагреватель: температурный напор",
        ok: false,
        message: `Воздух на выходе ${formatRu(s.to.tC, 1)} °C при теплоносителе ${formatRu(heatWaterSupply, 0)} °C — нужен напор не менее 5 К`,
      });
    }
    if (s.kind === "cooler" && s.to.tC < coolWaterSupply + 3) {
      checks.push({
        code: "COOLER_T",
        title: "Охладитель: температурный напор",
        ok: false,
        message: `Воздух на выходе ${formatRu(s.to.tC, 1)} °C при холодной воде ${formatRu(coolWaterSupply, 0)} °C — нужен напор не менее 3 К`,
      });
    }
  }

  // --- Итоги --------------------------------------------------------------------
  let heatingW = 0;
  let coolingW = 0;
  let humidifierW = 0;
  let humidificationKgH = 0;
  let condensateKgH = 0;
  for (const s of stages) {
    if (s.kind === "heater" || s.kind === "reheat") heatingW += s.loadW;
    if (s.kind === "cooler") coolingW += -s.loadW;
    if (s.kind === "humidifier") {
      humidifierW += s.loadW;
      humidificationKgH += s.moistureKgH ?? 0;
    }
    if (s.moistureKgH !== undefined && s.moistureKgH < 0) condensateKgH += -s.moistureKgH;
  }

  const result: AirTreatmentResult = {
    period: input.period,
    scheme: input.scheme,
    flowM3h: input.flowM3h,
    outdoor,
    indoor,
    supply,
    targetTC: targetT,
    targetDKgKg: targetD,
    stages,
    heatingW,
    humidifierW,
    coolingW,
    humidificationKgH,
    condensateKgH,
    recoveryW,
    checks,
    steps,
    warnings,
  };

  return success(result, "Вт", steps, {
    warnings,
    applicability: [
      "Стационарный расчёт по параметрам воздуха; плотность воздуха принята 1,2 кг/м³.",
      "Температура и влагосодержание притока задаются по проектным требованиям; расчёт — проектная оценка, не заменяет подбор установки по каталогу.",
    ],
  });
}
