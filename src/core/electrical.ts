/**
 * Упрощённый расчёт электрических нагрузок (фаза 11): установленная и расчётная мощность,
 * ток, выбор кабеля и автомата, проверка падения напряжения. Справочные таблицы требуют сверки.
 */

import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export interface ElectricalConsumer {
  name: string;
  ratedPowerKw: number;
  quantity: number;
  /** Коэффициент спроса 0…1 (по умолчанию 0,8). */
  demandFactor?: number;
  /** Коэффициент мощности (по умолчанию 0,85). */
  cosPhi?: number;
  /** КПД (по умолчанию 1). */
  efficiency?: number;
  voltageV?: number;
  phases?: 1 | 3;
  /** Индивидуальная длина кабельной линии потребителя, м (переопределяет общую). */
  cableLengthM?: number;
}

export interface ElectricalInput {
  consumers: ElectricalConsumer[];
  /** Длина кабельной линии для проверки падения напряжения, м. */
  cableLengthM?: number;
  maxVoltageDropPercent?: number;
  /** Коэффициент одновременности группы 0…1 (по умолчанию 1). */
  simultaneityFactor?: number;
}

export interface ElectricalConsumerResult {
  name: string;
  installedKw: number;
  demandKw: number;
  quantity: number;
  demandFactor: number;
  efficiency: number;
  voltageV: number;
  phases: 1 | 3;
  cosPhi: number;
  designCurrentA: number;
  breakerA: number | null;
  cableSectionMm2: number | null;
  cableLengthM: number;
  voltageDropPercent: number | null;
  ok: boolean;
  issues: string[];
}

export interface ElectricalResult {
  installedKw: number;
  demandKw: number;
  totalCurrentA: number;
  simultaneityFactor: number;
  feederBreakerA: number | null;
  feederCableSectionMm2: number | null;
  consumers: ElectricalConsumerResult[];
  checks: { code: string; title: string; ok: boolean; message: string }[];
  steps: CalcStep[];
  warnings: string[];
}

/** Допустимый ток медных кабелей (открытая прокладка/в трубе), А — справочно. */
export const CABLE_AMPACITY: { sectionMm2: number; ampacityA: number }[] = [
  { sectionMm2: 1.5, ampacityA: 16 },
  { sectionMm2: 2.5, ampacityA: 25 },
  { sectionMm2: 4, ampacityA: 32 },
  { sectionMm2: 6, ampacityA: 40 },
  { sectionMm2: 10, ampacityA: 55 },
  { sectionMm2: 16, ampacityA: 75 },
  { sectionMm2: 25, ampacityA: 100 },
  { sectionMm2: 35, ampacityA: 125 },
  { sectionMm2: 50, ampacityA: 150 },
  { sectionMm2: 70, ampacityA: 185 },
  { sectionMm2: 95, ampacityA: 220 },
  { sectionMm2: 120, ampacityA: 250 },
];

export const BREAKER_SERIES_A = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 400, 630];

export const ELECTRICAL_SOURCE =
  "СП 256.1325800.2016, ПУЭ, СП 52.13330.2016 (с изм. № 1, 2) — справочные таблицы, сверить с проектом и кабельными журналами";

const COPPER_RESISTIVITY = 0.0175; // Ом·мм²/м при 20 °C

export function calcElectrical(input: ElectricalInput): CalcResult<ElectricalResult> {
  const unit = "кВт";
  if (!Array.isArray(input.consumers) || input.consumers.length === 0) {
    return failure("BAD_CONSUMERS", "Добавьте хотя бы одного потребителя электроэнергии.", unit);
  }
  for (const c of input.consumers) {
    if (!Number.isFinite(c.ratedPowerKw) || c.ratedPowerKw < 0) {
      return failure("BAD_POWER", `Потребитель «${c.name}»: мощность должна быть неотрицательной, кВт.`, unit);
    }
    if (!Number.isFinite(c.quantity) || c.quantity < 1) {
      return failure("BAD_QUANTITY", `Потребитель «${c.name}»: количество должно быть не меньше 1.`, unit);
    }
  }
  const cableLengthM = Math.max(0, input.cableLengthM ?? 0);
  const maxDrop = input.maxVoltageDropPercent !== undefined && input.maxVoltageDropPercent > 0 ? input.maxVoltageDropPercent : 5;
  const simultaneityFactor =
    input.simultaneityFactor !== undefined && Number.isFinite(input.simultaneityFactor)
      ? Math.min(1, Math.max(0, input.simultaneityFactor))
      : 1;

  const results: ElectricalConsumerResult[] = [];
  let installedKw = 0;
  let demandSumKw = 0;
  let totalCurrentA = 0;
  const steps: CalcStep[] = [];

  for (const c of input.consumers) {
    const issues: string[] = [];
    const phases: 1 | 3 = c.phases ?? (c.ratedPowerKw > 4 ? 3 : 1);
    const voltageV = c.voltageV !== undefined && c.voltageV > 0 ? c.voltageV : phases === 3 ? 380 : 220;
    const demandFactor = c.demandFactor !== undefined ? Math.min(1, Math.max(0, c.demandFactor)) : 0.8;
    const cosPhi = c.cosPhi !== undefined && c.cosPhi > 0 && c.cosPhi <= 1 ? c.cosPhi : 0.85;
    const efficiency = c.efficiency !== undefined && c.efficiency > 0 && c.efficiency <= 1 ? c.efficiency : 1;
    const lineLengthM =
      c.cableLengthM !== undefined && Number.isFinite(c.cableLengthM) ? Math.max(0, c.cableLengthM) : cableLengthM;
    const installed = c.ratedPowerKw * c.quantity;
    const demand = installed * demandFactor;
    const inputKw = demand / efficiency;
    const designCurrentA = phases === 3 ? (inputKw * 1000) / (Math.sqrt(3) * voltageV * cosPhi) : (inputKw * 1000) / (voltageV * cosPhi);
    const breakerA = BREAKER_SERIES_A.find((b) => b >= designCurrentA - 1e-9) ?? null;
    if (breakerA === null) issues.push("Автомат больше 630 А не выбран — разделить нагрузку на группы.");
    const cable = CABLE_AMPACITY.find((row) => row.ampacityA >= designCurrentA * 1.1 - 1e-9) ?? null;
    if (cable === null) issues.push("Сечение кабеля по допустимому току не подобрано в справочной таблице.");
    let voltageDropPercent: number | null = null;
    if (cable && lineLengthM > 0) {
      const dU = phases === 3 ? Math.sqrt(3) * designCurrentA * lineLengthM * (COPPER_RESISTIVITY / cable.sectionMm2) : 2 * designCurrentA * lineLengthM * (COPPER_RESISTIVITY / cable.sectionMm2);
      voltageDropPercent = (dU / voltageV) * 100;
      if (voltageDropPercent > maxDrop + 1e-6) {
        issues.push(`Падение напряжения ${formatRu(voltageDropPercent, 2)} % выше допустимого ${formatRu(maxDrop, 1)} %.`);
      }
    }
    if (voltageDropPercent === null && lineLengthM > 0) issues.push("Длина линии задана, но сечение не подобрано.");

    installedKw += installed;
    demandSumKw += demand;
    totalCurrentA += designCurrentA;
    results.push({
      name: c.name,
      installedKw: installed,
      demandKw: demand,
      quantity: c.quantity,
      demandFactor,
      efficiency,
      voltageV,
      phases,
      cosPhi,
      designCurrentA,
      breakerA,
      cableSectionMm2: cable?.sectionMm2 ?? null,
      cableLengthM: lineLengthM,
      voltageDropPercent,
      ok: issues.length === 0,
      issues,
    });
    steps.push({
      formula: `I = P_расч / (${phases === 3 ? "√3·" : ""}U·cosφ)`,
      substitution: `${c.name}: P_расч = ${formatRu(inputKw, 2)} кВт; U = ${formatRu(voltageV, 0)} В; cosφ = ${formatRu(cosPhi, 2)}`,
      result: formatRu(designCurrentA, 2),
      unit: "А",
    });
  }

  const demandKw = demandSumKw * simultaneityFactor;
  const avgCos = results.length > 0 ? results.reduce((s, r) => s + r.cosPhi, 0) / results.length : 0.85;
  const groupCurrentA = demandKw > 0 ? (demandKw * 1000) / (Math.sqrt(3) * 380 * avgCos) : 0;
  const feederBreakerA = groupCurrentA > 0 ? BREAKER_SERIES_A.find((b) => b >= groupCurrentA - 1e-9) ?? null : null;
  const feederCable =
    groupCurrentA > 0 ? CABLE_AMPACITY.find((row) => row.ampacityA >= groupCurrentA * 1.1 - 1e-9) ?? null : null;
  const checks = [
    {
      code: "CABLE_AND_BREAKER",
      title: "Кабели и автоматы",
      ok: results.every((r) => r.ok),
      message: results.every((r) => r.ok)
        ? "Все потребители обеспечены кабелем и автоматом."
        : results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.issues[0] ?? "проверить"}`).join("; "),
    },
    {
      code: "GROUP_PROTECTION",
      title: "Вводной аппарат и питающий кабель",
      ok: groupCurrentA <= 0 || (feederBreakerA !== null && feederCable !== null),
      message:
        groupCurrentA > 0
          ? feederBreakerA !== null && feederCable !== null
            ? `Вводной автомат ${feederBreakerA} А; питающий кабель ${feederCable.sectionMm2} мм² при k_одн = ${formatRu(simultaneityFactor, 2)}.`
            : "Вводной автомат или питающий кабель не подобраны по справочной таблице — разделить нагрузку."
          : "Расчётная нагрузка равна нулю — вводной аппарат не требуется.",
    },
    {
      code: "TOTAL_LOAD",
      title: "Суммарная нагрузка",
      ok: Number.isFinite(installedKw),
      message: `Установленная ${formatRu(installedKw, 2)} кВт; расчётная ${formatRu(demandKw, 2)} кВт (k_одн = ${formatRu(simultaneityFactor, 2)}); суммарный ток потребителей ${formatRu(totalCurrentA, 1)} А (приведённая оценка ${formatRu(groupCurrentA, 1)} А при 380 В).`,
    },
  ];
  const warnings = [
    "Расчёт упрощённый: коэффициенты спроса, cosφ, КПД и коэффициент одновременности задаются пользователем; кабели и автоматы подбираются по справочной таблице без поправочных коэффициентов на способ прокладки и температуру — уточнить по ПУЭ и СП 256.1325800.2016.",
    "Повышенные коэффициенты запаса и селективность защит проверяются при разработке раздела ЭОМ.",
  ];
  steps.push({
    formula: "P_расч = k_одн · Σ P_уст · k_с; I_прив = P_расч / (√3 · 380 · cosφ_ср)",
    substitution: `Σ P_уст = ${formatRu(installedKw, 2)} кВт; Σ P_расч = ${formatRu(demandSumKw, 2)} кВт; k_одн = ${formatRu(simultaneityFactor, 2)}; cosφ_ср = ${formatRu(avgCos, 2)}`,
    result: `${formatRu(demandKw, 2)} кВт; ${formatRu(groupCurrentA, 1)} А`,
    unit: "",
  });

  return success(
    {
      installedKw,
      demandKw,
      totalCurrentA: groupCurrentA,
      simultaneityFactor,
      feederBreakerA,
      feederCableSectionMm2: feederCable?.sectionMm2 ?? null,
      consumers: results,
      checks,
      steps,
      warnings,
    },
    unit,
    steps,
    {
      refs: [
        { document: "СП 256.1325800.2016", edition: "2016", clause: "электроустановки жилых и общественных зданий", status: "needs_check" },
        { document: "ПУЭ", edition: "7-е изд.", clause: "таблицы допустимых токов", status: "needs_check" },
      ],
      warnings: warnings.map((message, i) => ({ code: `ELECTRICAL_WARN_${i + 1}`, message })),
    },
  );
}
