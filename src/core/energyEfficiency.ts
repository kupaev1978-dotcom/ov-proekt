/**
 * Расчёт энергоэффективности и годового энергопотребления систем вентиляции
 * и кондиционирования: удельная мощность вентиляторов (SFP), годовое потребление
 * электроэнергии по месяцам с учётом климата и режима работы, экономия от
 * рекуперации теплоты и проверка целевых удельных показателей.
 *
 * Целевые показатели — справочные ориентиры, требуют сверки с проектом и
 * действующими редакциями нормативных документов.
 */

import { formatRu } from "./units";

export const MONTH_LABELS_RU = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Плотность воздуха, кг/м³ — принято для оценочного расчёта. */
export const AIR_DENSITY_KG_M3 = 1.2;
/** Удельная теплоёмкость воздуха, кДж/(кг·К). */
export const AIR_CP_KJ_KG_K = 1.005;
/** Объёмная теплоёмкость воздуха, кДж/(м³·К). */
export const AIR_HEAT_CAPACITY_KJ_M3_K = AIR_DENSITY_KG_M3 * AIR_CP_KJ_KG_K;

export const DEFAULT_FAN_EFFICIENCY = 0.65;
export const DEFAULT_MOTOR_EFFICIENCY = 0.9;
export const DEFAULT_PRESSURE_FALLBACK_PA = 300;

export interface EnergyTargets {
  /** Целевая удельная мощность вентиляторов (SFP), кВт/(м³/с). */
  sfpMaxKwPerM3s: number;
  /** Целевое удельное годовое потребление электроэнергии, кВт·ч/(м²·год). */
  annualSpecificKwhPerM2: number;
  /** Целевой минимальный КПД рекуперации теплоты (доля 0…1). */
  recoveryMinEfficiency: number;
}

export const DEFAULT_ENERGY_TARGETS: EnergyTargets = {
  sfpMaxKwPerM3s: 2.5,
  annualSpecificKwhPerM2: 50,
  recoveryMinEfficiency: 0.5,
};

export const ENERGY_TARGET_SOURCE =
  "Справочный целевой ориентир; требует сверки с СП 60.13330.2020 (с изм. 1–3), СП 50.13330.2024 и заданием на энергоэффективность";

export type EnergyPressureSource = "network" | "selection" | "default";

export interface EnergySystemInput {
  code: string;
  kind: "supply" | "exhaust";
  flowM3h: number;
  pressurePa: number;
  pressureSource?: EnergyPressureSource;
  fanEfficiency?: number;
  motorEfficiency?: number;
  /** Известная электрическая мощность вентилятора, кВт (например, из каталога установки). */
  fanPowerKw?: number;
  hasRecovery?: boolean;
  recoveryEfficiency?: number;
}

export interface EnergyEfficiencyInput {
  systems: EnergySystemInput[];
  /** Расчётная температура наиболее холодной пятидневки/периода Б, °C. */
  tColdC: number;
  /** Расчётная температура тёплого периода А, °C. */
  tWarmC: number;
  hoursPerDay: number;
  daysPerWeek: number;
  fanLoadFactor: number;
  motorEfficiency?: number;
  heatingCop: number;
  coolingCop: number;
  indoorTempC: number;
  supplyTempC: number;
  totalAreaM2: number;
  targets?: Partial<EnergyTargets>;
}

export interface EnergyMonthlyRow {
  month: number;
  label: string;
  avgOutdoorC: number;
  hours: number;
  fanKwh: number;
  heatingKwh: number;
  coolingKwh: number;
  recoverySavingKwh: number;
  totalKwh: number;
}

export interface EnergyCheck {
  code: string;
  title: string;
  valueText: string;
  targetText: string;
  ok: boolean | null;
  message: string;
  source: string;
  status: "needs_check";
}

export interface EnergySystemResult {
  code: string;
  kind: "supply" | "exhaust";
  flowM3h: number;
  pressurePa: number;
  pressureSource: EnergyPressureSource;
  fanEfficiency: number;
  recoveryEfficiency: number;
  designFanPowerKw: number;
  specificFanPowerKwPerM3s: number;
  annualFanKwh: number;
  annualHeatingKwh: number;
  annualCoolingKwh: number;
  annualRecoverySavingKwh: number;
  annualTotalKwh: number;
  checkOk: boolean | null;
  checkMessage: string;
}

export interface EnergyEfficiencyResult {
  systems: EnergySystemResult[];
  monthly: EnergyMonthlyRow[];
  totalFlowM3h: number;
  totalFlowM3s: number;
  designFanPowerKw: number;
  specificFanPowerKwPerM3s: number;
  annualFanKwh: number;
  annualHeatingKwh: number;
  annualCoolingKwh: number;
  annualRecoverySavingKwh: number;
  annualTotalKwh: number;
  annualTotalWithoutRecoveryKwh: number;
  specificAnnualKwhPerM2: number | null;
  totalAreaM2: number;
  annualHours: number;
  maxRecoveryEfficiency: number;
  checks: EnergyCheck[];
  targets: EnergyTargets;
  assumptions: string[];
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Среднемесячные температуры наружного воздуха: синусоидальная модель между холодным (январь) и тёплым (июль) периодами. */
export function monthlyOutdoorTemperatures(tColdC: number, tWarmC: number): number[] {
  const cold = finiteOr(tColdC, -25);
  const warm = finiteOr(tWarmC, 25);
  const mid = (cold + warm) / 2;
  const amp = (warm - cold) / 2;
  return DAYS_IN_MONTH.map((_, i) => {
    const month = i + 1;
    return mid + amp * Math.cos((2 * Math.PI * (month - 7)) / 12);
  });
}

/** Расчёт энергоэффективности по системам, климату и режиму работы. */
export function calcEnergyEfficiency(input: EnergyEfficiencyInput): EnergyEfficiencyResult {
  const targets: EnergyTargets = {
    sfpMaxKwPerM3s: Math.max(0.1, finiteOr(input.targets?.sfpMaxKwPerM3s, DEFAULT_ENERGY_TARGETS.sfpMaxKwPerM3s)),
    annualSpecificKwhPerM2: Math.max(
      0,
      finiteOr(input.targets?.annualSpecificKwhPerM2, DEFAULT_ENERGY_TARGETS.annualSpecificKwhPerM2),
    ),
    recoveryMinEfficiency: clamp(
      finiteOr(input.targets?.recoveryMinEfficiency, DEFAULT_ENERGY_TARGETS.recoveryMinEfficiency),
      0,
      1,
    ),
  };
  const hoursPerDay = clamp(finiteOr(input.hoursPerDay, 12), 0, 24);
  const daysPerWeek = clamp(finiteOr(input.daysPerWeek, 5), 0, 7);
  const fanLoadFactor = clamp(finiteOr(input.fanLoadFactor, 0.8), 0, 1);
  const motorEfficiency = clamp(finiteOr(input.motorEfficiency, DEFAULT_MOTOR_EFFICIENCY), 0.1, 1);
  const heatingCop = Math.max(0.1, finiteOr(input.heatingCop, 1));
  const coolingCop = Math.max(0.1, finiteOr(input.coolingCop, 2.5));
  const indoorTempC = finiteOr(input.indoorTempC, 21);
  const supplyTempC = finiteOr(input.supplyTempC, 16);
  const totalAreaM2 = Math.max(0, finiteOr(input.totalAreaM2, 0));

  const outdoor = monthlyOutdoorTemperatures(input.tColdC, input.tWarmC);
  const monthly: EnergyMonthlyRow[] = MONTH_LABELS_RU.map((label, i) => ({
    month: i + 1,
    label,
    avgOutdoorC: outdoor[i] ?? 0,
    hours: (DAYS_IN_MONTH[i] ?? 30) * (daysPerWeek / 7) * hoursPerDay,
    fanKwh: 0,
    heatingKwh: 0,
    coolingKwh: 0,
    recoverySavingKwh: 0,
    totalKwh: 0,
  }));

  const systems: EnergySystemResult[] = [];
  for (const sys of input.systems) {
    const flowM3h = Math.max(0, finiteOr(sys.flowM3h, 0));
    const flowM3s = flowM3h / 3600;
    const pressurePa = Math.max(0, finiteOr(sys.pressurePa, 0));
    const pressureSource: EnergyPressureSource = sys.pressureSource ?? "default";
    const fanEfficiency = clamp(finiteOr(sys.fanEfficiency, DEFAULT_FAN_EFFICIENCY), 0.1, 0.95);
    const systemMotorEfficiency = clamp(finiteOr(sys.motorEfficiency, motorEfficiency), 0.1, 1);
    const knownPower = finiteOr(sys.fanPowerKw, 0);
    const designFanPowerKw =
      flowM3s <= 0
        ? 0
        : knownPower > 0
          ? knownPower
          : (flowM3s * pressurePa) / (1000 * fanEfficiency * systemMotorEfficiency);
    const sfp = flowM3s > 0 ? designFanPowerKw / flowM3s : 0;
    const recoveryEfficiency =
      sys.kind === "supply" && sys.hasRecovery ? clamp(finiteOr(sys.recoveryEfficiency, 0), 0, 0.95) : 0;

    let annualFan = 0;
    let annualHeat = 0;
    let annualCool = 0;
    let annualSave = 0;

    for (let i = 0; i < 12; i++) {
      const row = monthly[i]!;
      const fanKwh = designFanPowerKw * fanLoadFactor * row.hours;
      let heatingKwh = 0;
      let coolingKwh = 0;
      let recoverySavingKwh = 0;

      if (sys.kind === "supply" && flowM3s > 0 && row.hours > 0) {
        const t = row.avgOutdoorC;
        // Теплота/холод на нагрев и охлаждение приточного воздуха, кВт·ч за месяц.
        const capacityKwhPerK = AIR_HEAT_CAPACITY_KJ_M3_K * flowM3s * row.hours;
        const heatNo = Math.max(0, supplyTempC - t);
        const afterRecoveryHeat = t + recoveryEfficiency * Math.max(0, indoorTempC - t);
        const heatWith = Math.max(0, supplyTempC - afterRecoveryHeat);
        const coolNo = Math.max(0, t - supplyTempC);
        const afterRecoveryCool = t - recoveryEfficiency * Math.max(0, t - indoorTempC);
        const coolWith = Math.max(0, afterRecoveryCool - supplyTempC);

        const heatThermalKwh = capacityKwhPerK * heatWith;
        const coolThermalKwh = capacityKwhPerK * coolWith;
        const savedHeatKwh = capacityKwhPerK * Math.max(0, heatNo - heatWith);
        const savedCoolKwh = capacityKwhPerK * Math.max(0, coolNo - coolWith);

        heatingKwh = heatThermalKwh / heatingCop;
        coolingKwh = coolThermalKwh / coolingCop;
        recoverySavingKwh = savedHeatKwh / heatingCop + savedCoolKwh / coolingCop;
      }

      row.fanKwh += fanKwh;
      row.heatingKwh += heatingKwh;
      row.coolingKwh += coolingKwh;
      row.recoverySavingKwh += recoverySavingKwh;
      row.totalKwh += fanKwh + heatingKwh + coolingKwh;
      annualFan += fanKwh;
      annualHeat += heatingKwh;
      annualCool += coolingKwh;
      annualSave += recoverySavingKwh;
    }

    const checkOk = flowM3h <= 0 ? null : sfp <= targets.sfpMaxKwPerM3s + 1e-9;
    const checkMessage =
      flowM3h <= 0
        ? "Нет расчётного расхода — SFP не определён."
        : checkOk
          ? `SFP ${formatRu(sfp, 2)} кВт/(м³/с) в пределах цели ${formatRu(targets.sfpMaxKwPerM3s, 1)} (требует сверки).`
          : `SFP ${formatRu(sfp, 2)} кВт/(м³/с) выше цели ${formatRu(targets.sfpMaxKwPerM3s, 1)} — рассмотреть снижение потерь давления или более эффективный вентилятор (цель требует сверки).`;

    systems.push({
      code: sys.code,
      kind: sys.kind,
      flowM3h,
      pressurePa,
      pressureSource,
      fanEfficiency,
      recoveryEfficiency,
      designFanPowerKw,
      specificFanPowerKwPerM3s: sfp,
      annualFanKwh: annualFan,
      annualHeatingKwh: annualHeat,
      annualCoolingKwh: annualCool,
      annualRecoverySavingKwh: annualSave,
      annualTotalKwh: annualFan + annualHeat + annualCool,
      checkOk,
      checkMessage,
    });
  }

  const totalFlowM3h = systems.reduce((sum, s) => sum + s.flowM3h, 0);
  const totalFlowM3s = totalFlowM3h / 3600;
  const designFanPowerKw = systems.reduce((sum, s) => sum + s.designFanPowerKw, 0);
  const specificFanPowerKwPerM3s = totalFlowM3s > 0 ? designFanPowerKw / totalFlowM3s : 0;
  const annualFanKwh = monthly.reduce((sum, m) => sum + m.fanKwh, 0);
  const annualHeatingKwh = monthly.reduce((sum, m) => sum + m.heatingKwh, 0);
  const annualCoolingKwh = monthly.reduce((sum, m) => sum + m.coolingKwh, 0);
  const annualRecoverySavingKwh = monthly.reduce((sum, m) => sum + m.recoverySavingKwh, 0);
  const annualTotalKwh = annualFanKwh + annualHeatingKwh + annualCoolingKwh;
  const specificAnnualKwhPerM2 = totalAreaM2 > 0 ? annualTotalKwh / totalAreaM2 : null;
  const annualHours = monthly.reduce((sum, m) => sum + m.hours, 0);
  const maxRecoveryEfficiency = systems.reduce((max, s) => Math.max(max, s.recoveryEfficiency), 0);

  const sfpCheck: EnergyCheck = {
    code: "sfp",
    title: "Удельная мощность вентиляторов (SFP)",
    valueText: `${formatRu(specificFanPowerKwPerM3s, 2)} кВт/(м³/с)`,
    targetText: `≤ ${formatRu(targets.sfpMaxKwPerM3s, 1)} кВт/(м³/с)`,
    ok: totalFlowM3s > 0 ? specificFanPowerKwPerM3s <= targets.sfpMaxKwPerM3s + 1e-9 : null,
    message:
      totalFlowM3s > 0
        ? specificFanPowerKwPerM3s <= targets.sfpMaxKwPerM3s + 1e-9
          ? `Удельная мощность вентиляторов ${formatRu(specificFanPowerKwPerM3s, 2)} кВт/(м³/с) не выше целевого ориентира ${formatRu(targets.sfpMaxKwPerM3s, 1)} кВт/(м³/с).`
          : `Удельная мощность вентиляторов ${formatRu(specificFanPowerKwPerM3s, 2)} кВт/(м³/с) выше целевого ориентира ${formatRu(targets.sfpMaxKwPerM3s, 1)} кВт/(м³/с) — проверить потери давления и КПД вентиляторов.`
        : "Системы с расходом воздуха не заданы — SFP не определён.",
    source: ENERGY_TARGET_SOURCE,
    status: "needs_check",
  };

  const annualSpecificCheck: EnergyCheck = {
    code: "annualSpecific",
    title: "Удельное годовое потребление электроэнергии",
    valueText:
      specificAnnualKwhPerM2 !== null ? `${formatRu(specificAnnualKwhPerM2, 1)} кВт·ч/(м²·год)` : "нет данных",
    targetText: `≤ ${formatRu(targets.annualSpecificKwhPerM2, 1)} кВт·ч/(м²·год)`,
    ok:
      specificAnnualKwhPerM2 !== null
        ? specificAnnualKwhPerM2 <= targets.annualSpecificKwhPerM2 + 1e-9
        : null,
    message:
      specificAnnualKwhPerM2 !== null
        ? specificAnnualKwhPerM2 <= targets.annualSpecificKwhPerM2 + 1e-9
          ? `Удельное годовое потребление ${formatRu(specificAnnualKwhPerM2, 1)} кВт·ч/(м²·год) не выше целевого ориентира ${formatRu(targets.annualSpecificKwhPerM2, 1)} кВт·ч/(м²·год).`
          : `Удельное годовое потребление ${formatRu(specificAnnualKwhPerM2, 1)} кВт·ч/(м²·год) выше целевого ориентира ${formatRu(targets.annualSpecificKwhPerM2, 1)} кВт·ч/(м²·год) — проверить режим работы, рекуперацию и мощности.`
        : "Площадь помещений не задана — удельный показатель не определён.",
    source: ENERGY_TARGET_SOURCE,
    status: "needs_check",
  };

  const hasSupply = systems.some((s) => s.kind === "supply" && s.flowM3h > 0);
  const recoveryCheck: EnergyCheck = {
    code: "recovery",
    title: "КПД рекуперации теплоты",
    valueText:
      maxRecoveryEfficiency > 0 ? `${formatRu(maxRecoveryEfficiency * 100, 0)} %` : "рекуперация не задана",
    targetText: `≥ ${formatRu(targets.recoveryMinEfficiency * 100, 0)} %`,
    ok: hasSupply ? maxRecoveryEfficiency >= targets.recoveryMinEfficiency - 1e-9 : null,
    message: !hasSupply
      ? "Приточные системы не заданы — проверка рекуперации не выполнялась."
      : maxRecoveryEfficiency >= targets.recoveryMinEfficiency - 1e-9
        ? `КПД рекуперации ${formatRu(maxRecoveryEfficiency * 100, 0)} % не ниже целевого ориентира ${formatRu(targets.recoveryMinEfficiency * 100, 0)} %.`
        : maxRecoveryEfficiency > 0
          ? `КПД рекуперации ${formatRu(maxRecoveryEfficiency * 100, 0)} % ниже целевого ориентира ${formatRu(targets.recoveryMinEfficiency * 100, 0)} % — рассмотреть более эффективный рекуператор.`
          : "Рекуперация теплоты не задана (схема обработки воздуха без рекуперации) — целевой ориентир не выполняется.",
    source: ENERGY_TARGET_SOURCE,
    status: "needs_check",
  };

  const assumptions = [
    "Среднемесячная температура наружного воздуха принята по синусоидальной модели между расчётной температурой холодного периода (январь) и тёплого периода (июль); уточнить по СП 131.13330.2025 и фактическому графику температур.",
    `Режим работы: ${formatRu(hoursPerDay, 1)} ч/сут, ${formatRu(daysPerWeek, 1)} дн/нед, все месяцы года; коэффициент загрузки вентиляторов ${formatRu(fanLoadFactor, 2)}; уточнить по заданию и графику работы систем.`,
    `Мощность вентиляторов: N = L·Δp/(1000·η_в·η_дв); КПД вентилятора по умолчанию ${formatRu(DEFAULT_FAN_EFFICIENCY * 100, 0)} %, КПД двигателя ${formatRu(DEFAULT_MOTOR_EFFICIENCY * 100, 0)} %; при отсутствии сети и подобранного оборудования напор условно принят ${formatRu(DEFAULT_PRESSURE_FALLBACK_PA, 0)} Па.`,
    `Нагрев и охлаждение приточного воздуха оценены по объёмной теплоёмкости ${formatRu(AIR_HEAT_CAPACITY_KJ_M3_K, 3)} кДж/(м³·К) и температурам внутреннего ${formatRu(indoorTempC, 1)} °C и приточного воздуха ${formatRu(supplyTempC, 1)} °C; электроэнергия пересчитана через COP нагрева ${formatRu(heatingCop, 2)} и охлаждения ${formatRu(coolingCop, 2)}.`,
    "Рекуперация теплоты учитывается для приточных систем по схеме обработки воздуха и КПД рекуперации; экономия определена как разница годового потребления без рекуперации и с рекуперацией.",
    `Целевые удельные показатели (SFP ≤ ${formatRu(targets.sfpMaxKwPerM3s, 1)} кВт/(м³/с), годовое удельное потребление ≤ ${formatRu(targets.annualSpecificKwhPerM2, 1)} кВт·ч/(м²·год), КПД рекуперации ≥ ${formatRu(targets.recoveryMinEfficiency * 100, 0)} %) приняты как справочные ориентиры и требуют сверки.`,
    "В годовое электропотребление включены вентиляторы, электроподогрев приточного воздуха и электропотребление охлаждения; насосы, приводы, освещение и прочие потребители не учитываются.",
  ];

  return {
    systems,
    monthly,
    totalFlowM3h,
    totalFlowM3s,
    designFanPowerKw,
    specificFanPowerKwPerM3s,
    annualFanKwh,
    annualHeatingKwh,
    annualCoolingKwh,
    annualRecoverySavingKwh,
    annualTotalKwh,
    annualTotalWithoutRecoveryKwh: annualTotalKwh + annualRecoverySavingKwh,
    specificAnnualKwhPerM2,
    totalAreaM2,
    annualHours,
    maxRecoveryEfficiency,
    checks: [sfpCheck, annualSpecificCheck, recoveryCheck],
    targets,
    assumptions,
  };
}
