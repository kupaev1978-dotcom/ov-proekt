/**
 * Экспорт проекта в Word и Excel (фаза 9): книга Excel по разделам проекта
 * и документ Word со спецификацией и ВОР. Без внешних библиотек.
 */

import { ENGINE_VERSION } from "../core/result";
import { formatRu } from "../core/units";
import { COIL_KIND_LABELS, COIL_MEDIUM_LABELS } from "../catalog/schema";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import type { DocBlock } from "../io/docx";
import type { XlsxSheet } from "../io/xlsxWrite";
import { SMOKE_SCENARIO_LABELS } from "../norms/smoke";
import { PRESSURE_OBJECT_LABELS } from "../norms/pressurization";
import { purposeLabel } from "../norms/purposes";
import { calcNetwork } from "./ductNetwork";
import { parseSavedCoilSelection } from "./coilData";
import { parseAcousticsCalc } from "./acousticsData";
import { resolveDocForm } from "./docForm";
import { isReportSectionSelected, resolveReportSections, type ReportSectionId } from "./reportSections";
import { buildElectricalSchedule } from "./electricalSchedule";
import { buildEnergyEfficiency } from "./energyEfficiency";
import type { ProjectEnergySettings } from "./energySettings";
import { buildKipSchedule, kipDeviceKindLabel, kipSignalLabel } from "./kip";
import { parseHydraulicsCalc } from "./hydraulicsData";
import { parseNaturalCalc } from "./naturalData";
import { parsePressCalc } from "./pressurizationData";
import type { ProjectData } from "./projectService";
import { roomVolumeM3 } from "./roomCalc";
import { buildAirExchangeReport } from "./report";
import { parseSmokeCalc } from "./smokeData";
import { buildSpecification, specToSheetRows, specToTable, vorToSheetRows, vorToTable, type ProjectSpecification } from "./specification";
import {
  buildMaterialStatement,
  hasMaterialStatementData,
  materialStatementDocTables,
  materialStatementSheetRows,
  type MaterialStatement,
} from "./materials";

type Cell = string | number | null | undefined;

function num(value: number, digits: number): number {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : 0;
}

function reportRowsToSheet(rows: { cells: string[] }[]): Cell[][] {
  return rows.map((r) => [...r.cells]);
}

/** Листы книги Excel со спецификацией, ВОР и (при наличии данных) сводной ведомостью материалов. */
export function buildSpecSheets(spec: ProjectSpecification, materials?: MaterialStatement): XlsxSheet[] {
  const specRows = specToSheetRows(spec.items);
  if (spec.items.length === 0) {
    specRows.push(["", "Позиции не сформированы — выполните подборы оборудования и создайте сети воздуховодов.", "", "", "", "", ""]);
  }
  const vorRows = vorToSheetRows(spec.vor);
  if (spec.vor.length === 0) {
    vorRows.push(["Работы не определены — нет позиций спецификации.", "", "", ""]);
  }
  const sheets: XlsxSheet[] = [
    { name: "Спецификация", rows: specRows },
    { name: "ВОР", rows: vorRows },
  ];
  if (materials && hasMaterialStatementData(materials)) {
    sheets.push({ name: "Ведомость материалов", rows: materialStatementSheetRows(materials) });
  }
  return sheets;
}

/** Лист Excel «Энергоэффективность»: сводка, системы, помесячное потребление и проверки. */
export function buildEnergyEfficiencySheet(
  data: ProjectData,
  settingsOverride?: ProjectEnergySettings,
): XlsxSheet {
  const assessment = buildEnergyEfficiency(data, settingsOverride);
  const checkText = (ok: boolean | null): string =>
    ok === null ? "нет данных" : ok ? "в пределах цели (требует сверки)" : "не выполняется (требует сверки)";
  const rows: Cell[][] = [
    ["Энергоэффективность и годовое энергопотребление", ""],
    ["Проект", data.project.name],
    ["Город", assessment.climateCity],
    ["Дата выгрузки", new Date().toLocaleDateString("ru-RU")],
    ["Режим работы", `${num(assessment.settings.hoursPerDay, 1)} ч/сут, ${num(assessment.settings.daysPerWeek, 1)} дн/нед`],
    [
      "Коэффициенты",
      `загрузка вентиляторов ${num(assessment.settings.fanLoadFactor, 2)}; COP нагрева ${num(assessment.settings.heatingCop, 2)}; COP охлаждения ${num(assessment.settings.coolingCop, 2)}; t внутреннего ${num(assessment.settings.indoorTempC, 1)} °C; t приточного ${num(assessment.settings.supplyTempC, 1)} °C`,
    ],
    [],
    ["Показатель", "Значение", "Ед. изм.", "Цель / проверка"],
  ];
  for (const c of assessment.checks) {
    rows.push([c.title, c.valueText, c.targetText.replace(/^[≤≥]\s*/, ""), `${checkText(c.ok)}; ${c.message}`]);
  }
  rows.push(
    ["Годовое потребление электроэнергии", num(assessment.annualTotalKwh, 0), "кВт·ч/год", "сумма вентиляторов, нагрева и охлаждения"],
    ["В том числе вентиляторы", num(assessment.annualFanKwh, 0), "кВт·ч/год", ""],
    ["В том числе нагрев", num(assessment.annualHeatingKwh, 0), "кВт·ч/год", ""],
    ["В том числе охлаждение", num(assessment.annualCoolingKwh, 0), "кВт·ч/год", ""],
    ["Экономия от рекуперации теплоты", num(assessment.annualRecoverySavingKwh, 0), "кВт·ч/год", `КПД рекуперации ${formatRu(assessment.maxRecoveryEfficiency * 100, 0)} %`],
    ["Потребление без рекуперации", num(assessment.annualTotalWithoutRecoveryKwh, 0), "кВт·ч/год", "для сравнения"],
    [],
    [
      "Система",
      "Тип",
      "Расход, м³/ч",
      "Напор, Па",
      "Источник напора",
      "КПД вентилятора, %",
      "SFP, кВт/(м³/с)",
      "Вентиляторы, кВт·ч/год",
      "Нагрев, кВт·ч/год",
      "Охлаждение, кВт·ч/год",
      "Рекуперация, кВт·ч/год",
      "Итого, кВт·ч/год",
      "Проверка",
    ],
  );
  for (const s of assessment.systems) {
    rows.push([
      s.code,
      s.kind === "supply" ? "приточная" : "вытяжная",
      num(s.flowM3h, 0),
      num(s.pressurePa, 0),
      s.pressureSource === "network" ? "сеть" : s.pressureSource === "selection" ? "подбор" : "условно",
      num(s.fanEfficiency * 100, 0),
      num(s.specificFanPowerKwPerM3s, 2),
      num(s.annualFanKwh, 0),
      num(s.annualHeatingKwh, 0),
      num(s.annualCoolingKwh, 0),
      num(s.annualRecoverySavingKwh, 0),
      num(s.annualTotalKwh, 0),
      s.checkMessage,
    ]);
  }
  rows.push(
    [],
    [
      "Месяц",
      "Средняя t наружного воздуха, °C",
      "Часов работы, ч",
      "Вентиляторы, кВт·ч",
      "Нагрев, кВт·ч",
      "Охлаждение, кВт·ч",
      "Экономия от рекуперации, кВт·ч",
      "Итого, кВт·ч",
    ],
  );
  for (const m of assessment.monthly) {
    rows.push([
      m.label,
      num(m.avgOutdoorC, 1),
      num(m.hours, 0),
      num(m.fanKwh, 0),
      num(m.heatingKwh, 0),
      num(m.coolingKwh, 0),
      num(m.recoverySavingKwh, 0),
      num(m.totalKwh, 0),
    ]);
  }
  rows.push(
    [],
    ["Проверка", "Значение", "Цель", "Результат", "Пояснение", "Источник"],
  );
  for (const c of assessment.checks) {
    rows.push([
      c.title,
      c.valueText,
      c.targetText,
      checkText(c.ok),
      c.message,
      c.source,
    ]);
  }
  rows.push([], ["Допущения и примечания", ""]);
  for (const a of assessment.assumptions) rows.push([a, ""]);
  return { name: "Энергоэффективность", rows };
}

/** Книга Excel по проекту: сводка, помещения, воздухообмен, нагрузки, сети, спецификация, ВОР. */
export function buildWorkbookSheets(data: ProjectData): XlsxSheet[] {
  const { project, building, floors, rooms, summary, climate, networks } = data;
  const sheets: XlsxSheet[] = [];
  const today = new Date().toLocaleDateString("ru-RU");
  const reportSections = resolveReportSections(data.project);
  const hasSection = (id: ReportSectionId): boolean => isReportSectionSelected(reportSections, id);

  // 1. Сводка
  const overview: Cell[][] = [
    ["ОВ-Проект — сводка по проекту", ""],
    ["Проект", project.name],
    ["Город", climate.city],
    ["Корпус", building.name],
    ["Заказчик", project.customer ?? ""],
    ["Исполнитель", project.executor ?? ""],
    ["Дата выгрузки", today],
    ["Версия ядра", ENGINE_VERSION],
    [],
    ["Показатель", "Значение", "Ед. изм."],
    ["Этажей", floors.length, "шт."],
    ["Помещений", rooms.length, "шт."],
    ["Приток по зданию", num(summary.totalSupplyM3h, 0), "м³/ч"],
    ["Вытяжка по зданию", num(summary.totalExhaustM3h, 0), "м³/ч"],
    ["Дисбаланс", num(summary.imbalanceM3h, 0), "м³/ч"],
    ["Теплопотери", num(summary.totalHeatLossW / 1000, 2), "кВт"],
    ["Теплоизбытки явные", num(summary.totalGainSensibleW / 1000, 2), "кВт"],
    ["Теплоизбытки полные", num(summary.totalGainTotalW / 1000, 2), "кВт"],
    ["Влагопоступления", num(summary.totalMoistureKgS * 3600, 1), "кг/ч"],
    ["Ошибок расчёта", summary.errorCount, "шт."],
    ["Предупреждений", summary.warningCount, "шт."],
    ["Сетей воздуховодов", networks.length, "шт."],
    ["Сохранённых подборов", data.selections.length, "шт."],
    ["Расчётов дымоудаления", data.smokeCalcs.length, "шт."],
    ["Расчётов подпора", data.pressCalcs.length, "шт."],
    ["Акустических расчётов", data.acousticsCalcs.length, "шт."],
    ["Проверок естественной вентиляции", data.naturalCalcs.length, "шт."],
    ["Гидравлических расчётов", data.hydraulicsCalcs.length, "шт."],
    [],
    ["Наружный воздух", "Значение"],
    [
      "Холодный период (Б)",
      `t_н = ${formatRu(climate.cold.tC, 1)} °C; h_н = ${formatRu(climate.cold.hKJkg, 1)} кДж/кг`,
    ],
    [
      "Тёплый период (А)",
      `t_н = ${formatRu(climate.warm.tC, 1)} °C; h_н = ${formatRu(climate.warm.hKJkg, 1)} кДж/кг`,
    ],
    ["Параметры климата", "проверено по СП 131.13330.2025 (раздел 16, таблицы 5.1 и 6.1, 551 пункт; для 5 пунктов приняты значения при отсутствии данных — требуют сверки)"],
  ];
  sheets.push({ name: "Сводка", rows: overview });

  // 2. Помещения
  const roomsRows: Cell[][] = [
    [
      "Этаж",
      "№",
      "Наименование",
      "Назначение",
      "Площадь, м²",
      "Высота, м",
      "Объём, м³",
      "Люди",
      "Приток, м³/ч",
      "Вытяжка, м³/ч",
      "Система притока",
      "Система вытяжки",
      "Статус",
      "Примечание",
    ],
  ];
  for (const { room, floor, result } of summary.rooms) {
    roomsRows.push([
      floor?.number ?? "",
      room.number,
      room.name,
      purposeLabel(room.purpose),
      num(room.areaM2, 2),
      num(room.heightM, 2),
      num(roomVolumeM3(room), 2),
      room.people ?? "",
      result.ok && result.value ? num(result.value.supplyM3h, 0) : "ошибка",
      result.ok && result.value ? num(result.value.exhaustM3h, 0) : "ошибка",
      room.supplySystem ?? "",
      room.exhaustSystem ?? "",
      result.ok ? "рассчитано" : (result.errors[0]?.message ?? "ошибка"),
      room.notes ?? "",
    ]);
  }
  sheets.push({ name: "Помещения", rows: roomsRows });

  // 3. Воздухообмен (с обоснованием)
  sheets.push({
    name: "Воздухообмен",
    rows: reportRowsToSheet(buildAirExchangeReport(project.name, summary, floors).table),
  });

  // 4. Системы
  const systemsRows: Cell[][] = [["Код", "Тип", "Расход, м³/ч", "Помещений"]];
  for (const sys of summary.systems) {
    systemsRows.push([sys.code, sys.kind === "supply" ? "приточная" : "вытяжная", num(sys.flowM3h, 0), sys.roomIds.length]);
  }
  sheets.push({ name: "Системы", rows: systemsRows });

  // 5. Нагрузки
  const loadsRows: Cell[][] = [
    [
      "Этаж",
      "№",
      "Помещение",
      "t_в хол., °C",
      "t_в теп., °C",
      "Теплопотери, Вт",
      "Явные теплоизбытки, Вт",
      "Полные теплоизбытки, Вт",
      "Влага, г/ч",
      "Воздух по теплоизбыткам, м³/ч",
    ],
  ];
  for (const { room, floor, loads, result } of summary.rooms) {
    if (!loads?.ok || !loads.value) {
      loadsRows.push([floor?.number ?? "", room.number, room.name, "—", "—", "ошибка", "ошибка", "ошибка", "ошибка", "—"]);
      continue;
    }
    const l = loads.value;
    const byHeat =
      result.ok && result.value
        ? result.value.bases.find((b) => b.kind === "sensibleHeat")?.flowM3h
        : undefined;
    loadsRows.push([
      floor?.number ?? "",
      room.number,
      room.name,
      num(l.tInternalColdC, 1),
      num(l.tInternalWarmC, 1),
      num(l.heatLossW, 0),
      num(l.gainSensibleW, 0),
      num(l.gainTotalW, 0),
      num(l.moistureGPerH, 0),
      byHeat !== undefined ? num(byHeat, 0) : "—",
    ]);
  }
  loadsRows.push([
    "",
    "",
    "Итого",
    "",
    "",
    num(summary.totalHeatLossW, 0),
    num(summary.totalGainSensibleW, 0),
    num(summary.totalGainTotalW, 0),
    num(summary.totalMoistureKgS * 3600, 0),
    "",
  ]);
  if (hasSection("loads")) sheets.push({ name: "Нагрузки", rows: loadsRows });

  // 6. Сети воздуховодов
  const networkSummaryRows: Cell[][] = [
    [
      "Система",
      "Тип",
      "Участков",
      "Расход, м³/ч",
      "Потери сети, Па",
      "Потери в оборудовании, Па",
      "Запас, %",
      "Требуемый напор, Па",
      "Требуемый расход, м³/ч",
      "Предупреждений по скорости",
    ],
  ];
  const sectionRows: Cell[][] = [
    [
      "Система",
      "Участок",
      "L, м³/ч",
      "l, м",
      "Сечение",
      "v, м/с",
      "Σζ",
      "Δp тр, Па",
      "Δp м, Па",
      "Δp уч., Па",
      "Δp по пути, Па",
    ],
  ];
  const mismatchRows: Cell[][] = [
    ["Система", "Ветвь", "Потери по пути, Па", "Невязка, %", "Требуемая диафрагма, Па", "Статус"],
  ];
  for (const network of networks) {
    if (network.sections.length === 0) continue;
    const res = calcNetwork(network);
    networkSummaryRows.push([
      network.systemCode,
      network.systemKind === "supply" ? "приточная" : "вытяжная",
      res.sections.length,
      num(res.totalFlowM3h, 0),
      num(res.networkLossPa, 1),
      num(res.equipmentLossPa, 1),
      num(res.reservePercent, 0),
      num(res.requiredPressurePa, 1),
      num(res.requiredFlowM3h, 0),
      res.velocityWarnings,
    ]);
    const sectionById = new Map(network.sections.map((s) => [s.id, s]));
    for (const r of res.sections) {
      sectionRows.push([
        network.systemCode,
        r.section.name,
        num(r.section.flowM3h, 0),
        num(r.section.lengthM, 1),
        r.sizeLabel,
        num(r.velocityMs, 2),
        num(r.zetaTotal, 2),
        num(r.frictionPa, 1),
        num(r.localPa, 1),
        num(r.totalPa, 1),
        num(r.pathLossPa, 1),
      ]);
    }
    for (const m of res.mismatches) {
      const sec = sectionById.get(m.sectionId);
      mismatchRows.push([
        network.systemCode,
        sec?.name ?? m.name,
        num(m.pathLossPa, 1),
        num(m.mismatchPercent, 1),
        m.ok ? "—" : num(m.requiredDampingPa, 0),
        m.ok ? "в допуске" : m.recommendation,
      ]);
    }
  }
  const netRows = sectionRows.length > 1 ? sectionRows : [["Сети воздуховодов не созданы."]];
  if (hasSection("networks")) {
    sheets.push({ name: "Сети — участки", rows: netRows });
    if (networkSummaryRows.length > 1) sheets.push({ name: "Сети — сводка", rows: networkSummaryRows });
    if (mismatchRows.length > 1) sheets.push({ name: "Сети — увязка", rows: mismatchRows });
  }

  // 7. Дымоудаление
  const smokeRows: Cell[][] = [
    [
      "Система",
      "Сценарий",
      "Вариант / очаги",
      "Расход дыма, кг/с",
      "Температура дыма, °C",
      "Расход вентилятора, м³/ч",
      "Требуемый напор, Па",
      "Компенсация, м³/ч",
      "Незадымление путей эвакуации",
      "Подобранный вентилятор",
    ],
  ];
  let smokeCount = 0;
  for (const row of data.smokeCalcs) {
    const parsed = parseSmokeCalc(row);
    if (!parsed) continue;
    smokeCount++;
    const fan = parsed.selectedFan
      ? `${parsed.selectedFan.fan.model} (${parsed.selectedFan.fan.brand})`
      : "—";
    const variant =
      parsed.result.parkingMethod === "vniiipo"
        ? `ВНИИПО: ${parsed.result.parkingStorage ?? "maneuver"}; Q_f×${parsed.result.parkingTierFactor ?? 1}`
        : parsed.result.parkingMethod === "airChange"
          ? "по кратности"
          : parsed.result.fireSources && parsed.result.fireSources.length > 0
            ? `очагов ${parsed.result.fireSources.length}; ${parsed.result.firePlumeModeUsed === "merged" ? "объединённый факел" : "независимые колонки"}`
            : "—";
    const evac = parsed.result.checks.find((c) => c.code === "EVACUATION_SMOKE_FREE");
    smokeRows.push([
      parsed.input.systemCode || "ДУ",
      SMOKE_SCENARIO_LABELS[parsed.input.scenario] ?? parsed.input.scenario,
      variant,
      num(parsed.result.massFlowKgS, 3),
      num(parsed.result.smokeTempC, 1),
      num(parsed.result.fanVolumeFlowM3h, 0),
      num(parsed.result.requiredPressurePa, 0),
      num(parsed.result.compensationM3h, 0),
      evac ? (evac.ok ? "проходит" : "не проходит") : "—",
      fan,
    ]);
  }
  if (hasSection("smoke") && smokeCount > 0) sheets.push({ name: "Дымоудаление", rows: smokeRows });

  // 8. Подпор
  const pressRows: Cell[][] = [
    [
      "Система",
      "Объект подпора",
      "Перепад, Па",
      "Расход через двери, м³/ч",
      "Подсосы, м³/ч",
      "Расход вентилятора, м³/ч",
      "Требуемый напор, Па",
      "Усилие двери, Н",
      "Подобранный вентилятор",
    ],
  ];
  let pressCount = 0;
  for (const row of data.pressCalcs) {
    const parsed = parsePressCalc(row);
    if (!parsed) continue;
    pressCount++;
    const fan = parsed.selectedFan
      ? `${parsed.selectedFan.fan.model} (${parsed.selectedFan.fan.brand})`
      : "—";
    pressRows.push([
      parsed.input.systemCode || "ПД",
      PRESSURE_OBJECT_LABELS[parsed.input.objectType] ?? parsed.input.objectType,
      num(parsed.result.targetPressurePa, 0),
      num(parsed.result.openDoorFlowM3h, 0),
      num(parsed.result.leakageFlowM3h, 0),
      num(parsed.result.requiredFlowM3h, 0),
      num(parsed.result.requiredPressurePa, 0),
      num(parsed.result.doorForceN, 1),
      fan,
    ]);
  }
  if (hasSection("press") && pressCount > 0) sheets.push({ name: "Подпор", rows: pressRows });

  // 8а. Акустика
  const acousticsRows: Cell[][] = [
    [
      "Система",
      "Помещение",
      "Источник, дБА",
      "Предел, дБА",
      "Расчётный уровень, дБА",
      "Требуемое снижение, дБ",
      "T60 (500 Гц), с",
      "Выпусков по сети",
      "Шумоглушитель",
      "Статус",
    ],
  ];
  let acousticsCount = 0;
  for (const row of data.acousticsCalcs) {
    const parsed = parseAcousticsCalc(row);
    if (!parsed) continue;
    acousticsCount++;
    const ok = parsed.result.checks.every((c) => c.ok);
    const t500 = parsed.result.roomAcoustics?.reverberationTimeSec[3];
    acousticsRows.push([
      parsed.input.systemCode || "СП",
      parsed.input.roomLabel ?? "—",
      num(parsed.result.sourceDba, 1),
      num(parsed.result.limitDba, 0),
      num(parsed.result.estimatedDba, 1),
      num(Math.max(parsed.result.requiredReductionDb, parsed.result.requiredReductionDba), 1),
      t500 !== null && t500 !== undefined ? num(t500, 2) : "—",
      parsed.result.network ? parsed.result.network.includedTerminalIds.length : "—",
      parsed.selectedSilencer
        ? `${parsed.selectedSilencer.item.model} (${parsed.selectedSilencer.item.brand})`
        : "—",
      ok ? "в пределах" : "превышение",
    ]);
  }
  if (hasSection("acoustics") && acousticsCount > 0) sheets.push({ name: "Акустика", rows: acousticsRows });

  // 8б. Естественная вентиляция
  const naturalRows: Cell[][] = [
    [
      "Система",
      "Тепловой напор, Па",
      "Ветровой напор, Па",
      "Располагаемый напор, Па",
      "Расчётный расход, м³/ч",
      "Требуемый расход, м³/ч",
      "Эквивалентная площадь, м²",
      "Статус",
    ],
  ];
  let naturalCount = 0;
  for (const row of data.naturalCalcs) {
    const parsed = parseNaturalCalc(row);
    if (!parsed) continue;
    naturalCount++;
    naturalRows.push([
      parsed.input.systemCode || "ЕВ",
      num(parsed.result.thermalPressurePa, 2),
      num(parsed.result.windPressurePa, 2),
      num(parsed.result.totalPressurePa, 2),
      num(parsed.result.flowM3h, 0),
      num(parsed.result.requiredFlowM3h, 0),
      num(parsed.result.equivalentAreaM2, 3),
      parsed.result.meetsRequirements ? "требования выполняются" : "не выполняется",
    ]);
  }
  if (hasSection("natural") && naturalCount > 0) sheets.push({ name: "Естественная вентиляция", rows: naturalRows });

  // 8в. Гидравлика
  const hydRows: Cell[][] = [
    [
      "Система",
      "Режим",
      "Расход, м³/ч",
      "Требуемый напор, м",
      "Худшая ветвь",
      "Потери, Па",
      "Арматура",
      "Увязка колец",
      "Насос",
      "Рабочая точка",
      "NPSH",
      "Кавитация",
      "Статус",
    ],
  ];
  let hydCount = 0;
  for (const row of data.hydraulicsCalcs) {
    const parsed = parseHydraulicsCalc(row);
    if (!parsed) continue;
    hydCount++;
    const r = parsed.result;
    const pump = parsed.selectedPump;
    const allOk = r.checks.every((c) => c.ok) && (!pump || pump.ok);
    const valveSummary = r.branches
      .map((b) => {
        const parts: string[] = [];
        if (b.controlValve) parts.push(`рег. ${b.controlValve.valve.model} (a=${b.controlValve.authority !== null ? b.controlValve.authority.toFixed(2) : "—"})`);
        if (b.balancingValve) {
          parts.push(
            `бал. ${b.balancingValve.valve.model} (${b.balancingValve.setting !== null ? `${b.balancingValve.setting.toFixed(2)} ${b.balancingValve.settingUnit}` : "—"})`,
          );
        }
        return parts.length > 0 ? `${b.name}: ${parts.join(", ")}` : "";
      })
      .filter(Boolean)
      .join("; ");
    const ringSummary = (r.rings ?? [])
      .map((ring) => `${ring.ringId}: ${ring.maxNaturalMismatchPercent.toFixed(1)} % / ${ring.maxFinalMismatchPercent.toFixed(1)} %`)
      .join("; ");
    const npshText =
      pump && pump.npshRequiredM !== null && pump.npshRequiredM !== undefined
        ? `${pump.npshAvailableM !== null && pump.npshAvailableM !== undefined ? pump.npshAvailableM.toFixed(2) : "—"} / ${pump.npshRequiredM.toFixed(2)} м`
        : pump
          ? `${pump.npshAvailableM !== null && pump.npshAvailableM !== undefined ? pump.npshAvailableM.toFixed(2) : "—"} / нет данных`
          : "—";
    const cavitationText = pump
      ? pump.cavitationChecked === false || pump.npshRequiredM === null || pump.npshRequiredM === undefined
        ? "не проверялась"
        : pump.cavitationOk
          ? `запас ${(pump.npshMarginM ?? 0).toFixed(2)} м`
          : "недостаточен"
      : "—";
    hydRows.push([
      parsed.input.systemCode || "ХС",
      parsed.input.mode === "cooling" ? "холодоснабжение" : "теплоснабжение",
      num(r.totalFlowM3h, 2),
      num(r.requiredPumpHeadM, 2),
      r.worstBranchName,
      num(r.worstPathPa, 0),
      valveSummary || "—",
      ringSummary || "—",
      pump ? `${pump.item.model} (${pump.item.brand})` : "—",
      pump && pump.workingQ_M3h !== null && pump.workingH_M !== null ? `${pump.workingQ_M3h.toFixed(2)} м³/ч; ${pump.workingH_M.toFixed(2)} м` : "—",
      npshText,
      cavitationText,
      allOk ? "в пределах" : "есть замечания",
    ]);
  }
  if (hasSection("hydraulics") && hydCount > 0) sheets.push({ name: "Гидравлика", rows: hydRows });

  // 8г. Электроснабжение и автоматика
  const electricalSchedule = buildElectricalSchedule(data);
  if (electricalSchedule.rows.length > 0) {
    const electricalRows: Cell[][] = [
      [
        "Поз.",
        "Потребитель",
        "Категория",
        "Система",
        "P уст., кВт",
        "Кол-во",
        "k_с",
        "cosφ",
        "Фазы",
        "U, В",
        "P расч., кВт",
        "I, А",
        "Автомат, А",
        "Кабель, мм²",
        "L, м",
        "ΔU, %",
        "Статус",
      ],
    ];
    for (const r of electricalSchedule.rows) {
      electricalRows.push([
        r.position,
        r.name,
        r.category,
        r.system,
        num(r.installedKw, 2),
        r.quantity,
        num(r.demandFactor, 2),
        num(r.cosPhi, 2),
        r.phases,
        num(r.voltageV, 0),
        num(r.demandKw, 2),
        num(r.designCurrentA, 2),
        r.breakerA ?? "—",
        r.cableSectionMm2 ?? "—",
        num(r.cableLengthM, 1),
        r.voltageDropPercent !== null ? num(r.voltageDropPercent, 2) : "—",
        r.ok ? "ок" : r.issues[0] ?? "проверить",
      ]);
    }
    if (electricalSchedule.result.ok && electricalSchedule.result.value) {
      const ev = electricalSchedule.result.value;
      electricalRows.push(
        [],
        ["Показатель", "Значение"],
        ["Установленная мощность, кВт", num(ev.installedKw, 2)],
        ["Коэффициент одновременности", num(ev.simultaneityFactor, 2)],
        ["Расчётная мощность, кВт", num(ev.demandKw, 2)],
        ["Расчётный ток группы, А", num(ev.totalCurrentA, 1)],
        ["Вводной автомат, А", ev.feederBreakerA ?? "не подобран"],
        ["Питающий кабель, мм²", ev.feederCableSectionMm2 ?? "не подобран"],
      );
    }
    if (hasSection("engineering")) sheets.push({ name: "Электрика", rows: electricalRows });
  }
  const kip = buildKipSchedule(data);
  if (kip.devices.length > 0 || kip.rows.length > 0 || kip.interlocks.length > 0) {
    const automationRows: Cell[][] = [
      ["Раздел", "Поз.", "Система", "Наименование / оборудование", "Параметр / тип", "Прибор / условие", "Кол-во / действие", "Норматив / примечание"],
    ];
    for (const d of kip.devices) {
      automationRows.push([
        "Устройство",
        d.position,
        d.system,
        d.name,
        kipDeviceKindLabel(d.kind),
        d.device,
        d.quantity,
        d.note,
      ]);
    }
    for (const s of kip.rows) {
      automationRows.push([
        "Сигнал",
        s.position,
        s.system,
        s.equipment,
        `${s.signal} — ${kipSignalLabel(s.signal)}`,
        `${s.parameter}: ${s.device}`,
        s.quantity,
        s.note,
      ]);
    }
    for (const it of kip.interlocks) {
      automationRows.push([
        "Блокировка",
        it.position,
        it.system,
        it.name,
        it.condition,
        it.action,
        "—",
        `${it.normative}${it.note ? `; ${it.note}` : ""}`,
      ]);
    }
    if (hasSection("engineering")) sheets.push({ name: "Автоматика", rows: automationRows });
  }

  // 8д. Энергоэффективность
  if (hasSection("energy")) sheets.push(buildEnergyEfficiencySheet(data));

  // 8е. Подобранные калориферы и охладители
  if (hasSection("airTreatment")) {
    const coilRows: Cell[][] = [
      [
        "Помещение",
        "Вид",
        "Среда",
        "Требуемая мощность, кВт",
        "Мощность каталога, кВт",
        "Расход воздуха, м³/ч",
        "Скорость в сечении, м/с",
        "Δp по воздуху, Па",
        "Расход теплоносителя, м³/ч",
        "Δp по теплоносителю, кПа",
        "Модель",
        "Производитель, каталог, источник",
        "Определяющий период и параметры воздуха",
        "Статус",
      ],
    ];
    let coilCount = 0;
    for (const row of data.selections) {
      const coil = parseSavedCoilSelection(row);
      if (!coil) continue;
      coilCount++;
      const item = coil.selected.item;
      const airText =
        coil.input.airInletTC !== undefined && coil.input.airOutletTC !== undefined
          ? `${coil.input.governingPeriod ?? "—"}: ${formatRu(coil.input.airInletTC, 1)} → ${formatRu(coil.input.airOutletTC, 1)} °C`
          : coil.input.governingPeriod ?? "—";
      coilRows.push([
        coil.roomLabel,
        COIL_KIND_LABELS[coil.kind],
        COIL_MEDIUM_LABELS[item.medium],
        num(coil.input.requiredPowerKw, 2),
        num(item.powerKw, 2),
        num(coil.selected.requiredAirflowM3h, 0),
        coil.selected.faceVelocityMs !== null ? num(coil.selected.faceVelocityMs, 2) : "—",
        coil.selected.airPressureDropPa !== null ? num(coil.selected.airPressureDropPa, 1) : "—",
        item.medium === "water" && coil.selected.requiredWaterFlowM3h !== null
          ? num(coil.selected.requiredWaterFlowM3h, 3)
          : "—",
        coil.selected.waterPressureDropKPa !== null ? num(coil.selected.waterPressureDropKPa, 1) : "—",
        `${item.model} (${catalogManufacturer(item)})`,
        catalogSourceText(item),
        airText,
        coil.selected.ok ? "подобран" : `не проходит проверки${coil.selected.issues.length > 0 ? `: ${coil.selected.issues.join(" ")}` : ""}`,
      ]);
    }
    if (coilCount > 0) sheets.push({ name: "Калориферы и охладители", rows: coilRows });
  }

  // 9. Спецификация и ВОР, сводная ведомость материалов
  const spec = buildSpecification(data);
  const materials = buildMaterialStatement(data, spec);
  sheets.push(...buildSpecSheets(spec, materials));

  return sheets;
}

/** Документ Word: спецификация оборудования, ведомость объёмов работ и сводная ведомость материалов. */
export function buildSpecDocBlocks(data: ProjectData): DocBlock[] {
  const spec = buildSpecification(data);
  const materials = buildMaterialStatement(data, spec);
  const form = resolveDocForm(data.project);
  const blocks: DocBlock[] = [];
  blocks.push({
    type: "title",
    text: `${form.specFormName} и ${form.vorFormName.toLowerCase()}`,
    subtitle: `${form.objectName}${data.project.city ? `, ${data.project.city}` : ""} · ОВ-Проект, ядро ${ENGINE_VERSION} · ${new Date().toLocaleDateString("ru-RU")}`,
  });
  blocks.push({
    type: "paragraph",
    text: `Организация: ${form.organization || "—"} · Шифр: ${form.docCode || "—"} · Стадия: ${form.stage || "—"} · Лист: ${form.sheet || "—"}`,
  });

  blocks.push({ type: "heading", text: `1. ${form.specFormName}` });
  if (spec.items.length === 0) {
    blocks.push({
      type: "paragraph",
      text: "Позиции не сформированы: выполните подборы оборудования и создайте сети воздуховодов.",
    });
  } else {
    blocks.push({ type: "table", rows: specToTable(spec.items, form.specHeaders), header: true });
    const totalMass = spec.items.reduce((s, it) => s + (it.massKg ?? 0), 0);
    blocks.push({
      type: "paragraph",
      text: `Позиций: ${spec.items.length}; суммарная масса по позициям с известной массой: ${formatRu(totalMass, 1)} кг.`,
      small: true,
    });
  }

  blocks.push({ type: "heading", text: `2. ${form.vorFormName}` });
  if (spec.vor.length === 0) {
    blocks.push({ type: "paragraph", text: "Работы не определены — нет позиций спецификации." });
  } else {
    blocks.push({ type: "table", rows: vorToTable(spec.vor, form.vorHeaders), header: true });
  }

  blocks.push({ type: "heading", text: "3. Сводная ведомость материалов" });
  if (!hasMaterialStatementData(materials)) {
    blocks.push({
      type: "paragraph",
      text: "Данные для сводной ведомости материалов отсутствуют: выполните подборы оборудования и создайте сети воздуховодов.",
    });
  } else {
    for (const table of materialStatementDocTables(materials)) {
      blocks.push({ type: "heading", text: table.title, level: 2 });
      blocks.push({ type: "table", rows: table.rows, header: true });
    }
    for (const note of materials.notes) {
      blocks.push({ type: "paragraph", text: `— ${note}`, small: true });
    }
  }

  blocks.push({ type: "heading", text: "4. Примечания" });
  for (const note of spec.notes) {
    blocks.push({ type: "paragraph", text: `— ${note}`, small: true });
  }
  for (const s of form.signatories) {
    blocks.push({ type: "paragraph", text: `${s.role}: ${s.name ? `${s.name}  ` : ""}______________________` });
  }
  return blocks;
}
