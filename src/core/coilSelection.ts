/**
 * Подбор калориферов (водяных и электрических нагревателей) и охладителей по каталогам:
 * проверяются мощность, расход воздуха, скорость в живом сечении, гидравлическое
 * сопротивление по воздуху, расход теплоносителя и сопротивление по воде.
 * Чистые функции без React/DOM/БД.
 */

import type { CatalogItemMeta, CatalogRef } from "./catalogRef";
import type { CalcStep } from "./result";
import { formatRu } from "./units";

export type CoilKind = "heater" | "cooler";
export type CoilMedium = "water" | "electric";

export interface CoilCandidate extends CatalogItemMeta {
  id: string;
  brand: string;
  model: string;
  name: string;
  coilKind: CoilKind;
  medium: CoilMedium;
  ratedAirflowM3h: number;
  airflowMinM3h: number;
  airflowMaxM3h: number;
  powerKw: number;
  faceAreaM2: number;
  maxFaceVelocityMs: number;
  airPressureDropPa: number;
  waterFlowM3h?: number;
  waterPressureDropKPa?: number;
  nominalTempHeadK?: number;
  maxAirTempC?: number;
  dimensions?: string;
  massKg?: number;
  priceRub?: number;
  notes?: string;
  source: string;
  date: string;
  demo?: boolean;
  catalogName?: string;
  catalogRef?: CatalogRef;
}

export interface CoilSelectionInput {
  coilKind: CoilKind;
  /** Требуемая тепловая/холодная мощность, кВт. */
  requiredPowerKw: number;
  /** Расчётный расход воздуха через теплообменник, м³/ч. */
  requiredAirflowM3h: number;
  /** Требуемый расход теплоносителя/холодоносителя, м³/ч (для водяных аппаратов). */
  requiredWaterFlowM3h?: number;
  /** Ограничение по типу нагревателя/охладителя; пусто — любой. */
  medium?: CoilMedium | "";
  /** Параметры воздуха из i-d расчёта для определяющего периода/этапа. */
  airInletTC?: number;
  airOutletTC?: number;
  airInletHKJkg?: number;
  airOutletHKJkg?: number;
  /** Наименование определяющего периода/этапа для отчёта. */
  governingPeriod?: string;
  /** Запас по мощности, % (по умолчанию 0). */
  powerReservePercent?: number;
}

export interface CoilCheck {
  code: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface CoilCandidateResult {
  item: CoilCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  checks: CoilCheck[];
  requiredPowerKw: number;
  requiredPowerWithReserveKw: number;
  powerMarginPercent: number | null;
  requiredAirflowM3h: number;
  faceVelocityMs: number | null;
  airPressureDropPa: number | null;
  requiredWaterFlowM3h: number | null;
  waterPressureDropKPa: number | null;
  powerOk: boolean;
  airflowOk: boolean;
  faceVelocityOk: boolean;
  airPressureDropOk: boolean;
  waterFlowOk: boolean | null;
  waterPressureDropOk: boolean | null;
  airParamsOk: boolean | null;
  steps: CalcStep[];
}

function positiveOrZero(x: number): number {
  return Number.isFinite(x) && x > 0 ? x : 0;
}

export function evaluateCoil(item: CoilCandidate, input: CoilSelectionInput): CoilCandidateResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const checks: CoilCheck[] = [];
  const steps: CalcStep[] = [];

  const requiredPower = positiveOrZero(input.requiredPowerKw);
  const reservePercent = Number.isFinite(input.powerReservePercent) ? Math.max(0, input.powerReservePercent ?? 0) : 0;
  const requiredPowerWithReserve = requiredPower * (1 + reservePercent / 100);
  const flow = positiveOrZero(input.requiredAirflowM3h);

  if (item.coilKind !== input.coilKind) {
    issues.push(
      `Позиция каталога относится к другому виду: ${item.coilKind === "heater" ? "нагреватель" : "охладитель"}.`,
    );
  }
  if (input.medium && item.medium !== input.medium) {
    issues.push(
      `Тип аппарата не соответствует выбранному фильтру: требуется ${input.medium === "water" ? "водяной" : "электрический"}.`,
    );
  }
  if (requiredPower <= 0) {
    issues.push("Расчётная нагрузка не задана или равна нулю — подбор не требуется.");
  }
  if (flow <= 0) {
    issues.push("Не задан расчётный расход воздуха.");
  }

  // --- Мощность -------------------------------------------------------------------
  const powerMarginPercent =
    requiredPower > 0 ? ((item.powerKw - requiredPowerWithReserve) / requiredPowerWithReserve) * 100 : null;
  const powerOk = requiredPower > 0 && item.powerKw + 1e-9 >= requiredPowerWithReserve;
  if (!powerOk && requiredPower > 0) {
    issues.push(
      `Недостаточная мощность: каталог ${formatRu(item.powerKw, 2)} кВт < требуемой ${formatRu(requiredPowerWithReserve, 2)} кВт` +
        (reservePercent > 0
          ? ` (нагрузка ${formatRu(requiredPower, 2)} кВт + запас ${formatRu(reservePercent, 0)} %).`
          : "."),
    );
  }
  checks.push({
    code: "power",
    title: "Мощность",
    ok: powerOk,
    message: powerOk
      ? `Мощность каталога ${formatRu(item.powerKw, 2)} кВт покрывает требуемую ${formatRu(requiredPowerWithReserve, 2)} кВт (запас ${formatRu(powerMarginPercent ?? 0, 1)} %).`
      : `Требуется ${formatRu(requiredPowerWithReserve, 2)} кВт, в каталоге ${formatRu(item.powerKw, 2)} кВт.`,
  });
  if (requiredPower > 0) {
    steps.push({
      formula: "Q_тр = Q_расч · (1 + k_зап)",
      substitution: `${formatRu(requiredPower, 2)} кВт · (1 + ${formatRu(reservePercent, 0)} / 100)`,
      result: formatRu(requiredPowerWithReserve, 2),
      unit: "кВт",
    });
    steps.push({
      formula: "Запас по мощности = (Q_кат − Q_тр) / Q_тр · 100 %",
      substitution: `(${formatRu(item.powerKw, 2)} − ${formatRu(requiredPowerWithReserve, 2)}) / ${formatRu(requiredPowerWithReserve, 2)} · 100 %`,
      result: formatRu(powerMarginPercent ?? 0, 1),
      unit: "%",
    });
  }

  // --- Расход воздуха ---------------------------------------------------------------
  const minFlow = item.airflowMinM3h;
  const maxFlow = item.airflowMaxM3h;
  const airflowRangeOk =
    Number.isFinite(minFlow) && Number.isFinite(maxFlow) && minFlow > 0 && maxFlow >= minFlow;
  const airflowOk = airflowRangeOk && flow > 0 && flow >= minFlow - 1e-6 && flow <= maxFlow + 1e-6;
  if (!airflowRangeOk) {
    issues.push("В каталоге не задан корректный диапазон расхода воздуха.");
  } else if (flow > 0 && !airflowOk) {
    issues.push(
      `Расход воздуха ${formatRu(flow, 0)} м³/ч вне рабочего диапазона каталога ${formatRu(minFlow, 0)}…${formatRu(maxFlow, 0)} м³/ч.`,
    );
  }
  checks.push({
    code: "airflow",
    title: "Расход воздуха",
    ok: airflowOk,
    message: airflowRangeOk
      ? `Расчётный расход ${formatRu(flow, 0)} м³/ч; диапазон каталога ${formatRu(minFlow, 0)}…${formatRu(maxFlow, 0)} м³/ч.`
      : "Диапазон расхода воздуха в каталоге не задан.",
  });
  steps.push({
    formula: "L_расч в пределах L_кат,min…L_кат,max",
    substitution: `${formatRu(flow, 0)} м³/ч; ${formatRu(minFlow, 0)}…${formatRu(maxFlow, 0)} м³/ч`,
    result: airflowOk ? "в диапазоне" : "вне диапазона",
    unit: "",
  });

  // --- Скорость в живом сечении -----------------------------------------------------
  let faceVelocityMs: number | null = null;
  let faceVelocityOk = false;
  if (!(item.faceAreaM2 > 0)) {
    issues.push("В каталоге не задана площадь живого сечения.");
    checks.push({
      code: "faceVelocity",
      title: "Скорость в живом сечении",
      ok: false,
      message: "Площадь живого сечения в каталоге не задана.",
    });
  } else if (flow > 0) {
    faceVelocityMs = flow / 3600 / item.faceAreaM2;
    const limit = item.maxFaceVelocityMs > 0 ? item.maxFaceVelocityMs : 0;
    faceVelocityOk = limit > 0 && faceVelocityMs <= limit + 1e-9;
    if (!(limit > 0)) {
      issues.push("В каталоге не задана допустимая скорость в живом сечении.");
    } else if (!faceVelocityOk) {
      issues.push(
        `Скорость в живом сечении ${formatRu(faceVelocityMs, 2)} м/с выше допустимой ${formatRu(limit, 1)} м/с.`,
      );
    }
    checks.push({
      code: "faceVelocity",
      title: "Скорость в живом сечении",
      ok: faceVelocityOk,
      message:
        limit > 0
          ? `v = ${formatRu(faceVelocityMs, 2)} м/с при допустимой ${formatRu(limit, 1)} м/с; площадь сечения ${formatRu(item.faceAreaM2, 3)} м².`
          : "Допустимая скорость в каталоге не задана.",
    });
    steps.push({
      formula: "v = L / (3600 · F_жив)",
      substitution: `${formatRu(flow, 0)} м³/ч / (3600 · ${formatRu(item.faceAreaM2, 3)} м²)`,
      result: formatRu(faceVelocityMs, 2),
      unit: "м/с",
    });
  } else {
    checks.push({
      code: "faceVelocity",
      title: "Скорость в живом сечении",
      ok: false,
      message: "Расход воздуха не задан — скорость не определена.",
    });
  }

  // --- Гидравлическое сопротивление по воздуху ---------------------------------------
  let airPressureDropPa: number | null = null;
  let airPressureDropOk = false;
  if (!(item.ratedAirflowM3h > 0) || !Number.isFinite(item.airPressureDropPa) || item.airPressureDropPa < 0) {
    issues.push("В каталоге не заданы номинальный расход и сопротивление по воздуху.");
  } else if (flow > 0) {
    airPressureDropPa = item.airPressureDropPa * Math.pow(flow / item.ratedAirflowM3h, 2);
    airPressureDropOk = Number.isFinite(airPressureDropPa) && airPressureDropPa >= 0;
  } else {
    airPressureDropOk = false;
  }
  checks.push({
    code: "airPressureDrop",
    title: "Гидравлическое сопротивление по воздуху",
    ok: airPressureDropOk,
    message:
      airPressureDropPa !== null
        ? `Δp_возд = ${formatRu(airPressureDropPa, 1)} Па при ${formatRu(flow, 0)} м³/ч (номинал ${formatRu(item.airPressureDropPa, 0)} Па при ${formatRu(item.ratedAirflowM3h, 0)} м³/ч).`
        : "Сопротивление по воздуху не определено.",
  });
  if (airPressureDropPa !== null) {
    steps.push({
      formula: "Δp_возд = Δp_ном · (L / L_ном)²",
      substitution: `${formatRu(item.airPressureDropPa, 0)} Па · (${formatRu(flow, 0)} / ${formatRu(item.ratedAirflowM3h, 0)})²`,
      result: formatRu(airPressureDropPa, 1),
      unit: "Па",
    });
  }

  // --- Теплоноситель / холодоноситель ------------------------------------------------
  let requiredWaterFlowM3h: number | null = null;
  let waterPressureDropKPa: number | null = null;
  let waterFlowOk: boolean | null = null;
  let waterPressureDropOk: boolean | null = null;
  if (item.medium === "electric") {
    waterFlowOk = true;
    waterPressureDropOk = true;
    checks.push({
      code: "waterFlow",
      title: "Расход теплоносителя",
      ok: true,
      message: "Электрический нагреватель: теплоноситель не требуется.",
    });
    checks.push({
      code: "waterPressureDrop",
      title: "Гидравлическое сопротивление по теплоносителю",
      ok: true,
      message: "Электрический нагреватель: гидравлическое сопротивление по теплоносителю не учитывается.",
    });
  } else {
    requiredWaterFlowM3h =
      input.requiredWaterFlowM3h !== undefined && Number.isFinite(input.requiredWaterFlowM3h) && input.requiredWaterFlowM3h > 0
        ? input.requiredWaterFlowM3h
        : null;
    const ratedWaterFlow = item.waterFlowM3h !== undefined && item.waterFlowM3h > 0 ? item.waterFlowM3h : null;
    if (ratedWaterFlow === null) {
      issues.push("В каталоге не задан номинальный расход теплоносителя.");
      waterFlowOk = false;
    } else if (requiredWaterFlowM3h === null) {
      issues.push("Не задан требуемый расход теплоносителя.");
      waterFlowOk = false;
    } else {
      waterFlowOk = requiredWaterFlowM3h <= ratedWaterFlow + 1e-9;
      if (!waterFlowOk) {
        issues.push(
          `Расход теплоносителя ${formatRu(requiredWaterFlowM3h, 2)} м³/ч больше номинального ${formatRu(ratedWaterFlow, 2)} м³/ч.`,
        );
      }
    }
    checks.push({
      code: "waterFlow",
      title: "Расход теплоносителя",
      ok: waterFlowOk === true,
      message:
        ratedWaterFlow !== null && requiredWaterFlowM3h !== null
          ? `Требуемый расход ${formatRu(requiredWaterFlowM3h, 3)} м³/ч; номинальный по каталогу ${formatRu(ratedWaterFlow, 3)} м³/ч.`
          : "Расход теплоносителя не проверен: не хватает данных каталога или расчёта.",
    });
    if (ratedWaterFlow !== null && requiredWaterFlowM3h !== null) {
      steps.push({
        formula: "G_т.расч ≤ G_т.ном",
        substitution: `${formatRu(requiredWaterFlowM3h, 3)} м³/ч ≤ ${formatRu(ratedWaterFlow, 3)} м³/ч`,
        result: waterFlowOk ? "выполняется" : "не выполняется",
        unit: "",
      });
    }
    if (ratedWaterFlow !== null && requiredWaterFlowM3h !== null && item.waterPressureDropKPa !== undefined && item.waterPressureDropKPa >= 0) {
      waterPressureDropKPa = item.waterPressureDropKPa * Math.pow(requiredWaterFlowM3h / ratedWaterFlow, 2);
      waterPressureDropOk = Number.isFinite(waterPressureDropKPa) && waterPressureDropKPa >= 0;
      steps.push({
        formula: "Δp_т = Δp_ном · (G_расч / G_ном)²",
        substitution: `${formatRu(item.waterPressureDropKPa, 1)} кПа · (${formatRu(requiredWaterFlowM3h, 3)} / ${formatRu(ratedWaterFlow, 3)})²`,
        result: formatRu(waterPressureDropKPa, 1),
        unit: "кПа",
      });
    } else {
      waterPressureDropOk = false;
      if (item.waterPressureDropKPa === undefined || !(item.waterPressureDropKPa >= 0)) {
        issues.push("В каталоге не задано гидравлическое сопротивление по теплоносителю.");
      } else if (requiredWaterFlowM3h === null) {
        issues.push("Гидравлическое сопротивление по теплоносителю не проверено: не задан расход.");
      }
    }
    checks.push({
      code: "waterPressureDrop",
      title: "Гидравлическое сопротивление по теплоносителю",
      ok: waterPressureDropOk === true,
      message:
        waterPressureDropKPa !== null
          ? `Δp_т = ${formatRu(waterPressureDropKPa, 1)} кПа при ${formatRu(requiredWaterFlowM3h ?? 0, 3)} м³/ч.`
          : "Гидравлическое сопротивление по теплоносителю не определено.",
    });
  }

  // --- Параметры воздуха из i-d расчёта ---------------------------------------------
  let airParamsOk: boolean | null = null;
  if (
    input.airInletTC !== undefined &&
    input.airOutletTC !== undefined &&
    Number.isFinite(input.airInletTC) &&
    Number.isFinite(input.airOutletTC)
  ) {
    const directionOk =
      item.coilKind === "heater"
        ? input.airOutletTC >= input.airInletTC - 0.05
        : input.airOutletTC <= input.airInletTC + 0.05;
    let tempOk = true;
    if (item.maxAirTempC !== undefined && input.airOutletTC > item.maxAirTempC + 1e-6) {
      tempOk = false;
      issues.push(
        `Температура воздуха на выходе ${formatRu(input.airOutletTC, 1)} °C выше допустимой по каталогу ${formatRu(item.maxAirTempC, 0)} °C.`,
      );
    }
    airParamsOk = directionOk && tempOk;
    if (!directionOk) {
      issues.push(
        item.coilKind === "heater"
          ? "По параметрам i-d расчёта воздух не нагревается — проверьте выбранный этап."
          : "По параметрам i-d расчёта воздух не охлаждается — проверьте выбранный этап.",
      );
    }
    checks.push({
      code: "airParams",
      title: "Параметры воздуха по i-d расчёту",
      ok: airParamsOk,
      message: `${item.coilKind === "heater" ? "Нагрев" : "Охлаждение"}: t_вх = ${formatRu(input.airInletTC, 1)} °C → t_вых = ${formatRu(input.airOutletTC, 1)} °C` +
        (item.maxAirTempC !== undefined ? `; допустимая температура по каталогу до ${formatRu(item.maxAirTempC, 0)} °C.` : "."),
    });
  } else {
    warnings.push("Параметры воздуха из i-d расчёта не переданы — проверка температуры не выполнялась.");
  }

  if (item.nominalTempHeadK !== undefined && input.airInletTC !== undefined && input.airOutletTC !== undefined) {
    const actualDelta = Math.abs(input.airOutletTC - input.airInletTC);
    if (actualDelta > 0 && item.nominalTempHeadK > 0) {
      steps.push({
        formula: "Δt_возд = |t_вых − t_вх|",
        substitution: `|${formatRu(input.airOutletTC, 1)} − ${formatRu(input.airInletTC, 1)}| °C`,
        result: formatRu(actualDelta, 1),
        unit: "К",
      });
    }
  }

  return {
    item,
    ok: issues.length === 0,
    issues,
    warnings,
    checks,
    requiredPowerKw: requiredPower,
    requiredPowerWithReserveKw: requiredPowerWithReserve,
    powerMarginPercent,
    requiredAirflowM3h: flow,
    faceVelocityMs,
    airPressureDropPa,
    requiredWaterFlowM3h,
    waterPressureDropKPa,
    powerOk,
    airflowOk,
    faceVelocityOk,
    airPressureDropOk,
    waterFlowOk,
    waterPressureDropOk,
    airParamsOk,
    steps,
  };
}

export function selectCoils(items: CoilCandidate[], opts: CoilSelectionInput): CoilCandidateResult[] {
  const filtered = items.filter(
    (item) => item.coilKind === opts.coilKind && (!opts.medium || item.medium === opts.medium),
  );
  const results = filtered.map((item) => evaluateCoil(item, opts));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (a.ok && b.ok) {
      const ma = a.powerMarginPercent ?? Number.POSITIVE_INFINITY;
      const mb = b.powerMarginPercent ?? Number.POSITIVE_INFINITY;
      if (Math.abs(ma - mb) > 1e-6) return ma - mb;
    }
    return a.item.powerKw - b.item.powerKw;
  });
  return results;
}
