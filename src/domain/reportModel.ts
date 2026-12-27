/**
 * Структура отчёта по проекту для печатной версии и PDF: заголовок, содержание,
 * разделы (заголовки, тексты, списки, таблицы, векторные рисунки и изображения), подписи.
 * Обе формы вывода используют одну модель, поэтому содержимое совпадает.
 */

import type { AcousticResult } from "../core/acoustics";
import { outsideAirPoint } from "../core/climate";
import { pointFromTRH } from "../core/id";
import { ENGINE_VERSION } from "../core/result";
import { parseAcousticsCalc } from "./acousticsData";
import { resolveAirHandling } from "./airTreatment";
import { resolveDocForm } from "./docForm";
import { buildProjectJournal, isJournalItemClosed } from "./projectJournal";
import { journalRemarkStatusLabel } from "./journalTracking";
import type { ProjectData } from "./projectService";
import {
  buildAcousticsReport,
  buildAirExchangeReport,
  buildAirTreatmentReport,
  buildAutomationReport,
  buildElectricalReport,
  buildEnergyReport,
  buildEquipmentReport,
  buildHvacReport,
  buildHydraulicsReport,
  buildLoadsReport,
  buildNaturalVentReport,
  buildNetworkReport,
  buildPlanEquipmentReport,
  buildPressurizationReport,
  buildSmokeReport,
  type ReportRow,
} from "./report";
import { acousticSpectrumSvg, energyMonthlyChartSvg, floorPlanSvg, floorPlanUnderlaySvg, idChartSvg, type IDChartPoint } from "../report/charts";
import { verificationReportLines } from "../norms/verification";
import { isValidPlanEquipment } from "./planEquipment";
import {
  buildReportSectionLayout,
  reportSectionEntry,
  resolveReportSections,
  type ReportLayoutKey,
} from "./reportSections";

export type ReportBlock =
  | { kind: "heading"; text: string; level: 1 | 2 }
  | { kind: "paragraph"; text: string; small?: boolean }
  | { kind: "list"; items: string[]; small?: boolean }
  | { kind: "table"; rows: ReportRow[] }
  | { kind: "figure"; svg?: string; imageDataUrl?: string; caption?: string };

export interface ReportTitleModel {
  organization: string;
  heading: string;
  objectLine: string;
  meta: string;
  customer?: string;
  date: string;
  engineVersion: string;
}

export interface ReportSignatory {
  role: string;
  name?: string;
}

export interface ReportDocumentModel {
  title: ReportTitleModel;
  toc: string[];
  blocks: ReportBlock[];
  signatures: ReportSignatory[];
  organization?: string;
  journalSummary: {
    okCount: number;
    warnCount: number;
    errorCount: number;
    openWarnCount?: number;
    openErrorCount?: number;
    closedCount?: number;
    releaseMessage: string;
  };
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

function entrySpectrum(data: ProjectData, title: string): AcousticResult | null {
  let fallback: AcousticResult | null = null;
  for (const row of data.acousticsCalcs) {
    const p = parseAcousticsCalc(row);
    if (!p) continue;
    if (!fallback) fallback = p.result;
    const entryTitle = `${p.input.systemCode || "СП"} — ${p.input.name || "Акустический расчёт"}`;
    if (entryTitle === title) return p.result;
  }
  return fallback;
}

export function buildReportDocument(data: ProjectData): ReportDocumentModel {
  const form = resolveDocForm(data.project);
  const selected = resolveReportSections(data.project);
  const selectedSet = new Set(selected);
  const layout = buildReportSectionLayout(selected);
  const pB = data.climate.pressurePa ?? 101325;
  const idPoints: IDChartPoint[] = [
    { key: "out-warm", label: "Нар. тёплый", state: outsideAirPoint(data.climate.warm, pB), kind: "outdoor" },
    { key: "out-cold", label: "Нар. холодный", state: outsideAirPoint(data.climate.cold, pB), kind: "outdoor" },
    { key: "in", label: "Внутренний воздух", state: pointFromTRH(22, 0.5, pB), kind: "indoor" },
  ];
  const air = buildAirExchangeReport(data.project.name, data.summary, data.floors);
  const loads = buildLoadsReport(data.project.name, data.summary, data.climate);
  const airTreatment = buildAirTreatmentReport(
    data.project.name,
    data.rooms,
    data.climate,
    resolveAirHandling(data.project),
    data.selections,
  );
  const networkReport = buildNetworkReport(data.project.name, data.networks, data.rooms);
  const equipmentReport = buildEquipmentReport(data.selections);
  const smokeReport = buildSmokeReport(data.smokeCalcs);
  const pressReport = buildPressurizationReport(data.pressCalcs);
  const hvacReport = buildHvacReport(data.selections, data.summary);
  const acousticsReport = buildAcousticsReport(data.acousticsCalcs);
  const naturalReport = buildNaturalVentReport(data.naturalCalcs);
  const hydraulicsReport = buildHydraulicsReport(data.hydraulicsCalcs);
  const electricalReport = buildElectricalReport(data);
  const automationReport = buildAutomationReport(data);
  const energyReport = buildEnergyReport(data);
  const planEquipmentRows = buildPlanEquipmentReport(data);
  const journal = buildProjectJournal(data);

  const assumptions = unique([
    ...air.assumptions,
    ...loads.assumptions,
    ...airTreatment.assumptions,
    ...networkReport.assumptions,
    ...equipmentReport.assumptions,
    ...smokeReport.assumptions,
    ...pressReport.assumptions,
    ...hvacReport.assumptions,
    ...acousticsReport.assumptions,
    ...naturalReport.assumptions,
    ...hydraulicsReport.assumptions,
    ...electricalReport.assumptions,
    ...automationReport.assumptions,
    ...energyReport.assumptions,
  ]);
  const normatives = unique([
    ...air.normatives,
    ...loads.normatives,
    ...airTreatment.normatives,
    ...networkReport.normatives,
    ...equipmentReport.normatives,
    ...smokeReport.normatives,
    ...pressReport.normatives,
    ...hvacReport.normatives,
    ...acousticsReport.normatives,
    ...naturalReport.normatives,
    ...hydraulicsReport.normatives,
    ...electricalReport.normatives,
    ...automationReport.normatives,
    ...energyReport.normatives,
  ]);

  const journalStatusLabel = (status: "ok" | "warn" | "error"): string =>
    status === "ok" ? "пройдено" : status === "warn" ? "предупреждение" : "ошибка";
  const journalRows: ReportRow[] = [
    {
      cells: [
        "Статус",
        "Модуль",
        "Проверка",
        "Пояснение",
        "Нормативный источник",
        "Отметка",
        "Ответственный",
        "Срок",
      ],
      kind: "header",
    },
    ...journal.items.map((item) => ({
      cells: [
        journalStatusLabel(item.status),
        item.groupTitle,
        item.title,
        item.message,
        item.source,
        item.remark ? journalRemarkStatusLabel(item.remark.status) : "—",
        item.remark?.assignee ?? "—",
        item.remark?.dueDate ?? "—",
      ],
      kind: "data" as const,
    })),
  ];

  const blocks: ReportBlock[] = [];
  const withSection = (key: ReportLayoutKey, render: (heading: string) => void): void => {
    const entry = reportSectionEntry(layout, key);
    if (!entry) return;
    blocks.push({ kind: "heading", text: entry.heading, level: 1 });
    render(entry.heading);
  };

  // 1. Общие сведения
  withSection("general", () => {
    blocks.push({ kind: "list", items: air.intro });
  });

  // 2. Расчётные расходы по помещениям
  withSection("rooms", () => {
    blocks.push({ kind: "table", rows: air.table });
    for (const f of data.floors) {
      const floorRooms = data.rooms.filter((r) => r.floorId === f.id);
      if (floorRooms.length === 0) continue;
      blocks.push({
        kind: "figure",
        svg: floorPlanSvg(f, floorRooms),
        caption: `Условная схема помещений этажа ${f.number}`,
      });
    }
    if (data.floors.some((f) => f.planImage)) {
      blocks.push({ kind: "heading", text: "Планы этажей", level: 2 });
      for (const f of data.floors) {
        if (!f.planImage) continue;
        const floorRooms = data.rooms.filter((r) => r.floorId === f.id);
        const placedCount = floorRooms.filter((r) => r.planPlacement).length;
        const equipmentCount = (f.planEquipment ?? []).filter(isValidPlanEquipment).length;
        blocks.push({
          kind: "figure",
          svg: floorPlanUnderlaySvg(f, floorRooms),
          imageDataUrl: f.planImage,
          caption: `План этажа ${f.number} ${f.name ?? ""}${placedCount > 0 ? ` — помещения на подложке (${placedCount})` : ""}${equipmentCount > 0 ? ` · оборудование (${equipmentCount})` : ""}`.trim(),
        });
      }
    }
    if (planEquipmentRows.length > 1) {
      blocks.push({ kind: "heading", text: "Оборудование на планах этажей", level: 2 });
      blocks.push({ kind: "table", rows: planEquipmentRows });
    }
  });

  // 3. Сводка по системам
  withSection("systems", () => {
    blocks.push({ kind: "table", rows: air.systemTable });
  });

  // 4. Тепловлажностные нагрузки
  withSection("loads", () => {
    blocks.push({ kind: "list", items: loads.intro });
    blocks.push({ kind: "table", rows: loads.table });
  });

  // 5. Обработка приточного воздуха
  withSection("airTreatment", () => {
    blocks.push({
      kind: "figure",
      svg: idChartSvg(idPoints, pB),
      caption: "i-d диаграмма: расчётные параметры наружного и внутреннего воздуха",
    });
    blocks.push({ kind: "list", items: airTreatment.intro });
    for (const t of airTreatment.tables) {
      blocks.push({ kind: "heading", text: t.title, level: 2 });
      blocks.push({ kind: "table", rows: t.rows });
    }
  });

  // 6. Аэродинамический расчёт сети воздуховодов
  withSection("networks", () => {
    if (networkReport.entries.length === 0) {
      blocks.push({ kind: "paragraph", text: "Сети воздуховодов для систем не созданы." });
    } else {
      for (const entry of networkReport.entries) {
        blocks.push({ kind: "heading", text: entry.title, level: 2 });
        blocks.push({ kind: "list", items: entry.intro.slice(1) });
        blocks.push({ kind: "table", rows: entry.sectionRows });
        blocks.push({ kind: "heading", text: `Увязка ветвей — ${entry.title}`, level: 2 });
        blocks.push({ kind: "table", rows: entry.mismatchRows });
      }
    }
  });

  // 7. Дымоудаление
  withSection("smoke", () => {
    if (smokeReport.entries.length === 0) {
      blocks.push({ kind: "paragraph", text: "Расчёты дымоудаления не выполнялись." });
    } else {
      for (const entry of smokeReport.entries) {
        blocks.push({ kind: "heading", text: entry.title, level: 2 });
        blocks.push({ kind: "list", items: entry.intro });
        blocks.push({ kind: "table", rows: entry.paramsRows });
        blocks.push({ kind: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push({ kind: "table", rows: entry.checksRows });
        if (entry.fireSourcesRows.length > 1) {
          blocks.push({ kind: "heading", text: `Очаги пожара — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.fireSourcesRows });
        }
      }
    }
  });

  // 8. Подпор воздуха и зоны МГН
  withSection("press", () => {
    if (pressReport.entries.length === 0) {
      blocks.push({ kind: "paragraph", text: "Расчёты подпора воздуха не выполнялись." });
    } else {
      for (const entry of pressReport.entries) {
        blocks.push({ kind: "heading", text: entry.title, level: 2 });
        blocks.push({ kind: "list", items: entry.intro });
        blocks.push({ kind: "table", rows: entry.paramsRows });
        blocks.push({ kind: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push({ kind: "table", rows: entry.checksRows });
        if (entry.mgnRows.length > 1) {
          blocks.push({ kind: "heading", text: `Чек-лист зоны безопасности МГН — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.mgnRows });
        }
      }
    }
  });

  // 9. Кондиционирование и холодоснабжение
  withSection("hvac", () => {
    blocks.push({ kind: "list", items: hvacReport.intro });
    for (const t of hvacReport.tables) {
      blocks.push({ kind: "heading", text: t.title, level: 2 });
      blocks.push({ kind: "table", rows: t.rows });
    }
  });

  // 10. Подбор оборудования, инженерные системы и энергоэффективность
  withSection("equipmentGroup", (groupHeading) => {
    if (selectedSet.has("equipment")) {
      if (equipmentReport.tables.length === 0) {
        blocks.push({ kind: "paragraph", text: "Подбор оборудования не выполнялся." });
      } else {
        blocks.push({ kind: "list", items: equipmentReport.intro });
        for (const t of equipmentReport.tables) {
          blocks.push({ kind: "heading", text: t.title, level: 2 });
          blocks.push({ kind: "table", rows: t.rows });
        }
      }
    }
    if (selectedSet.has("engineering")) {
      blocks.push({ kind: "heading", text: electricalReport.title, level: 2 });
      blocks.push({ kind: "list", items: electricalReport.intro });
      blocks.push({ kind: "table", rows: electricalReport.summaryRows });
      if (electricalReport.loadRows.length > 1) blocks.push({ kind: "table", rows: electricalReport.loadRows });
      if (electricalReport.checksRows.length > 1) blocks.push({ kind: "table", rows: electricalReport.checksRows });
      blocks.push({ kind: "heading", text: automationReport.title, level: 2 });
      blocks.push({ kind: "list", items: automationReport.intro });
      if (automationReport.deviceRows.length > 1) blocks.push({ kind: "table", rows: automationReport.deviceRows });
      if (automationReport.signalRows.length > 1) blocks.push({ kind: "table", rows: automationReport.signalRows });
      if (automationReport.interlockRows.length > 1) blocks.push({ kind: "table", rows: automationReport.interlockRows });
    }
    if (selectedSet.has("energy")) {
      if (groupHeading !== energyReport.title) {
        blocks.push({ kind: "heading", text: energyReport.title, level: 2 });
      }
      blocks.push({ kind: "list", items: energyReport.intro });
      blocks.push({ kind: "table", rows: energyReport.summaryRows });
      if (energyReport.systemRows.length > 1) blocks.push({ kind: "table", rows: energyReport.systemRows });
      if (energyReport.monthlyRows.length > 1) {
        blocks.push({ kind: "heading", text: "Потребление электроэнергии по месяцам", level: 2 });
        blocks.push({ kind: "table", rows: energyReport.monthlyRows });
        blocks.push({
          kind: "figure",
          svg: energyMonthlyChartSvg(energyReport.monthly),
          caption: "Потребление электроэнергии системами вентиляции и кондиционирования по месяцам, кВт·ч",
        });
      }
      blocks.push({ kind: "heading", text: "Проверка целевых показателей энергоэффективности", level: 2 });
      blocks.push({ kind: "table", rows: energyReport.checksRows });
    }
  });

  // 11. Акустический расчёт систем вентиляции
  withSection("acoustics", () => {
    if (acousticsReport.entries.length === 0) {
      blocks.push({ kind: "paragraph", text: "Акустические расчёты не выполнялись." });
    } else {
      for (const entry of acousticsReport.entries) {
        blocks.push({ kind: "heading", text: entry.title, level: 2 });
        blocks.push({ kind: "list", items: entry.intro });
        blocks.push({ kind: "table", rows: entry.octaveRows });
        if (entry.roomRows.length > 1) {
          blocks.push({ kind: "heading", text: `Акустика помещения — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.roomRows });
        }
        if (entry.networkRows.length > 1) {
          blocks.push({ kind: "heading", text: `Распространение шума по сети — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.networkRows });
        }
        if (entry.networkOctaveRows.length > 1) {
          blocks.push({ kind: "heading", text: `Октавные уровни на выпусках сети — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.networkOctaveRows });
        }
        const spectrum = entrySpectrum(data, entry.title);
        if (spectrum) {
          blocks.push({
            kind: "figure",
            svg: acousticSpectrumSvg(spectrum),
            caption: `Октавный спектр шума — ${entry.title}`,
          });
        }
        blocks.push({ kind: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push({ kind: "table", rows: entry.checksRows });
        if (entry.silencerRows.length > 1) {
          blocks.push({ kind: "heading", text: `Подбор шумоглушителей — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.silencerRows });
        }
      }
    }
  });

  // 12. Естественная вентиляция
  withSection("natural", () => {
    if (naturalReport.entries.length === 0) {
      blocks.push({ kind: "paragraph", text: "Проверки естественной вентиляции не выполнялись." });
    } else {
      for (const entry of naturalReport.entries) {
        blocks.push({ kind: "heading", text: entry.title, level: 2 });
        blocks.push({ kind: "list", items: entry.intro });
        blocks.push({ kind: "table", rows: entry.paramsRows });
        blocks.push({ kind: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push({ kind: "table", rows: entry.checksRows });
      }
    }
  });

  // 13. Гидравлика систем тепло- и холодоснабжения
  withSection("hydraulics", () => {
    if (hydraulicsReport.entries.length === 0) {
      blocks.push({ kind: "paragraph", text: "Гидравлические расчёты не выполнялись." });
    } else {
      for (const entry of hydraulicsReport.entries) {
        blocks.push({ kind: "heading", text: entry.title, level: 2 });
        blocks.push({ kind: "list", items: entry.intro });
        blocks.push({ kind: "table", rows: entry.paramsRows });
        blocks.push({ kind: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push({ kind: "table", rows: entry.checksRows });
        blocks.push({ kind: "heading", text: `Ветви — ${entry.title}`, level: 2 });
        blocks.push({ kind: "table", rows: entry.branchesRows });
        if (entry.valvesRows.length > 1) {
          blocks.push({ kind: "heading", text: `Арматура и настройка — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.valvesRows });
        }
        if (entry.equipmentRows.length > 1) {
          blocks.push({ kind: "heading", text: `Потери в оборудовании — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.equipmentRows });
        }
        if (entry.ringsRows.length > 1) {
          blocks.push({ kind: "heading", text: `Увязка колец — ${entry.title}`, level: 2 });
          blocks.push({ kind: "table", rows: entry.ringsRows });
        }
        blocks.push({ kind: "heading", text: `Подбор насоса — ${entry.title}`, level: 2 });
        blocks.push({ kind: "table", rows: entry.pumpRows });
      }
    }
  });

  // 14. Журнал проверок проекта
  withSection("journal", () => {
    blocks.push({
      kind: "paragraph",
      text: `${journal.releaseMessage} Пройдено проверок: ${journal.okCount}, предупреждений: ${journal.warnCount}, ошибок: ${journal.errorCount}${
        journal.closedCount > 0 ? `, закрыто замечаний: ${journal.closedCount}` : ""
      }.`,
    });
    if (journal.openErrorCount > 0) {
      blocks.push({ kind: "heading", text: "Что осталось исправить", level: 2 });
      blocks.push({
        kind: "list",
        items: journal.items
          .filter((item) => item.status === "error" && !isJournalItemClosed(item))
          .map((item) => `${item.groupTitle} — ${item.title}: ${item.message} (${item.source})`),
      });
    }
    if (journal.closedCount > 0) {
      blocks.push({ kind: "heading", text: "Закрытые замечания", level: 2 });
      blocks.push({
        kind: "list",
        small: true,
        items: journal.items
          .filter((item) => isJournalItemClosed(item) && item.status !== "ok")
          .map((item) => {
            const r = item.remark!;
            return `${item.groupTitle} — ${item.title}: ${journalRemarkStatusLabel(r.status)}${r.assignee ? `, ответственный: ${r.assignee}` : ""}${r.dueDate ? `, срок: ${r.dueDate}` : ""}`;
          }),
      });
    }
    blocks.push({ kind: "heading", text: "Проверки по модулям", level: 2 });
    blocks.push({ kind: "table", rows: journalRows });
  });

  // 15. Принятые допущения и предупреждения
  withSection("assumptions", () => {
    blocks.push({ kind: "list", items: assumptions });
  });

  // 16. Нормативная база
  withSection("norms", () => {
    blocks.push({ kind: "list", items: normatives });
    blocks.push({ kind: "heading", text: "Верификация нормативных значений", level: 2 });
    blocks.push({ kind: "list", items: verificationReportLines() });
  });

  const toc = layout.toc;
  const meta = `Шифр: ${form.docCode || "—"} · Стадия: ${form.stage || "—"} · Лист: ${form.sheet || "—"}${
    form.totalSheets ? ` / ${form.totalSheets}` : ""
  }`;
  return {
    title: {
      organization: form.organization || "ОВ-Проект",
      heading: "Отчёт по проекту",
      objectLine: `${form.objectName}${data.project.city ? `, ${data.project.city}` : ""}`,
      meta,
      customer: data.project.customer,
      date: new Date().toLocaleDateString("ru-RU"),
      engineVersion: ENGINE_VERSION,
    },
    toc,
    blocks,
    signatures: form.signatories.map((s) => ({ role: s.role, name: s.name })),
    organization: form.organization,
    journalSummary: {
      okCount: journal.okCount,
      warnCount: journal.warnCount,
      errorCount: journal.errorCount,
      openWarnCount: journal.openWarnCount,
      openErrorCount: journal.openErrorCount,
      closedCount: journal.closedCount,
      releaseMessage: journal.releaseMessage,
    },
  };
}
