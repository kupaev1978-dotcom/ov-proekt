/**
 * Анализ чувствительности (фаза 9): как меняются ключевые показатели при
 * отклонении исходных данных на заданный процент. Оценка «что если», не заменяет расчёт.
 */

import { calcPressurization } from "../core/pressurization";
import { calcSmoke, type SmokeInput } from "../core/smoke";
import { calcNetwork } from "./ductNetwork";
import { parsePressCalc } from "./pressurizationData";
import type { ProjectData } from "./projectService";
import { summarizeBuilding } from "./roomCalc";
import { parseSmokeCalc } from "./smokeData";

export interface SensitivityRow {
  group: string;
  factor: string;
  metric: string;
  unit: string;
  before: number;
  after: number;
  deltaPct: number | null;
}

function addRow(
  rows: SensitivityRow[],
  group: string,
  factor: string,
  metric: string,
  unit: string,
  before: number,
  after: number,
): void {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return;
  const deltaPct = before !== 0 ? ((after - before) / Math.abs(before)) * 100 : null;
  rows.push({ group, factor, metric, unit, before, after, deltaPct });
}

const PEOPLE_FACTOR = 1.1;
const AREA_FACTOR = 1.1;
const FLOW_FACTOR = 1.1;
const SMOKE_FACTOR = 1.2;
const GAP_FACTOR = 1.5;

function perturbSmoke(input: SmokeInput): { factor: string; input: SmokeInput } {
  if (input.scenario === "corridor") {
    return {
      factor: "Площадь двери выхода из коридора +20 %",
      input: { ...input, doorAreaM2: (input.doorAreaM2 ?? 0) * SMOKE_FACTOR },
    };
  }
  if (input.scenario === "parking") {
    if (input.parkingMethod === "vniiipo") {
      return {
        factor: "Расчётная мощность очага пожара Q_f +20 %",
        input: { ...input, parkingFirePowerKw: (input.parkingFirePowerKw ?? 5000) * SMOKE_FACTOR },
      };
    }
    return {
      factor: "Кратность воздухообмена +20 %",
      input: { ...input, airChangeRate: (input.airChangeRate ?? 0) * SMOKE_FACTOR },
    };
  }
  if (input.scenario === "multi") {
    return {
      factor: "Площадь каждого очага пожара +20 %",
      input: {
        ...input,
        fireSources:
          input.fireSources && input.fireSources.length > 0
            ? input.fireSources.map((s) => ({ ...s, fireAreaM2: s.fireAreaM2 * SMOKE_FACTOR }))
            : undefined,
        fireAreaM2: input.fireAreaM2 * SMOKE_FACTOR,
      },
    };
  }
  return {
    factor: "Площадь очага пожара +20 %",
    input: { ...input, fireAreaM2: input.fireAreaM2 * SMOKE_FACTOR },
  };
}

/** Выполнить односторонний анализ чувствительности по помещениям, сетям, дымоудалению и подпору. */
export function runSensitivity(data: ProjectData): SensitivityRow[] {
  const rows: SensitivityRow[] = [];
  const base = data.summary;

  // Воздухообмен и нагрузки: число людей +10 %
  {
    const changed = summarizeBuilding(
      data.rooms.map((r) => ({ ...r, people: r.people !== undefined ? r.people * PEOPLE_FACTOR : undefined })),
      data.floors,
      data.climate,
    );
    const group = "Воздухообмен";
    const factor = "Число людей +10 %";
    addRow(rows, group, factor, "Приток по зданию", "м³/ч", base.totalSupplyM3h, changed.totalSupplyM3h);
    addRow(rows, group, factor, "Вытяжка по зданию", "м³/ч", base.totalExhaustM3h, changed.totalExhaustM3h);
    addRow(rows, group, factor, "Дисбаланс", "м³/ч", base.imbalanceM3h, changed.imbalanceM3h);
  }

  // Площадь помещений +10 %
  {
    const changed = summarizeBuilding(
      data.rooms.map((r) => ({ ...r, areaM2: r.areaM2 * AREA_FACTOR })),
      data.floors,
      data.climate,
    );
    const group = "Воздухообмен";
    const factor = "Площадь помещений +10 %";
    addRow(rows, group, factor, "Приток по зданию", "м³/ч", base.totalSupplyM3h, changed.totalSupplyM3h);
    addRow(rows, group, factor, "Вытяжка по зданию", "м³/ч", base.totalExhaustM3h, changed.totalExhaustM3h);
    addRow(rows, group, factor, "Дисбаланс", "м³/ч", base.imbalanceM3h, changed.imbalanceM3h);
    addRow(rows, group, factor, "Теплопотери", "кВт", base.totalHeatLossW / 1000, changed.totalHeatLossW / 1000);
    addRow(rows, group, factor, "Теплоизбытки полные", "кВт", base.totalGainTotalW / 1000, changed.totalGainTotalW / 1000);
  }

  // Сети: расходы участков +10 %
  for (const network of data.networks) {
    if (network.sections.length === 0) continue;
    const before = calcNetwork(network);
    const after = calcNetwork({
      ...network,
      sections: network.sections.map((s) => ({ ...s, flowM3h: s.flowM3h * FLOW_FACTOR })),
    });
    const group = `Сеть ${network.systemCode}`;
    const factor = "Расходы участков +10 %";
    addRow(rows, group, factor, "Потери сети", "Па", before.networkLossPa, after.networkLossPa);
    addRow(rows, group, factor, "Требуемый напор", "Па", before.requiredPressurePa, after.requiredPressurePa);
    addRow(rows, group, factor, "Требуемый расход", "м³/ч", before.requiredFlowM3h, after.requiredFlowM3h);
    addRow(rows, group, factor, "Предупреждений по скорости", "шт.", before.velocityWarnings, after.velocityWarnings);
  }

  // Дымоудаление
  for (const row of data.smokeCalcs) {
    const parsed = parseSmokeCalc(row);
    if (!parsed) continue;
    const { factor, input } = perturbSmoke(parsed.input);
    const before = calcSmoke(parsed.input);
    const after = calcSmoke(input);
    if (!before.ok || !before.value || !after.ok || !after.value) continue;
    const group = `Дымоудаление ${parsed.input.systemCode || "ДУ"}`;
    addRow(rows, group, factor, "Массовый расход дыма", "кг/с", before.value.massFlowKgS, after.value.massFlowKgS);
    addRow(rows, group, factor, "Расход вентилятора", "м³/ч", before.value.fanVolumeFlowM3h, after.value.fanVolumeFlowM3h);
    addRow(rows, group, factor, "Требуемый напор", "Па", before.value.requiredPressurePa, after.value.requiredPressurePa);
  }

  // Подпор: неплотности дверей +50 %
  for (const row of data.pressCalcs) {
    const parsed = parsePressCalc(row);
    if (!parsed) continue;
    const before = calcPressurization(parsed.input);
    const after = calcPressurization({
      ...parsed.input,
      doorGapMm: parsed.input.doorGapMm * GAP_FACTOR,
      thresholdGapMm: parsed.input.thresholdGapMm * GAP_FACTOR,
    });
    if (!before.ok || !before.value || !after.ok || !after.value) continue;
    const group = `Подпор ${parsed.input.systemCode || "ПД"}`;
    const factor = "Неплотности дверей +50 %";
    addRow(rows, group, factor, "Подсосы через неплотности", "м³/ч", before.value.leakageFlowM3h, after.value.leakageFlowM3h);
    addRow(rows, group, factor, "Расход вентилятора", "м³/ч", before.value.requiredFlowM3h, after.value.requiredFlowM3h);
    addRow(rows, group, factor, "Требуемый напор", "Па", before.value.requiredPressurePa, after.value.requiredPressurePa);
  }

  return rows;
}
