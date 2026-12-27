/**
 * Сборка структуры документа Word (.docx) «Отчёт по проекту» из готовых разделов отчёта (фаза 9).
 * Состав разделов и их нумерация берутся из сохранённых настроек отчёта проекта.
 */

import { ENGINE_VERSION } from "../core/result";
import type { DocBlock } from "../io/docx";
import { verificationReportLines } from "../norms/verification";
import { resolveDocForm } from "./docForm";
import { resolveAirHandling } from "./airTreatment";
import {
  buildMaterialStatement,
  hasMaterialStatementData,
  materialStatementDocTables,
} from "./materials";
import { buildProjectJournal, isJournalItemClosed } from "./projectJournal";
import { journalRemarkStatusLabel } from "./journalTracking";
import type { ProjectData } from "./projectService";
import {
  buildReportSectionLayout,
  reportSectionEntry,
  resolveReportSections,
  type ReportLayoutKey,
} from "./reportSections";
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

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

function rowTable(rows: ReportRow[]): DocBlock {
  return { type: "table", rows: rows.map((r) => r.cells), header: rows[0]?.kind !== "data" };
}

function pushLines(blocks: DocBlock[], lines: string[]): void {
  for (const line of lines) blocks.push({ type: "paragraph", text: line });
}

export function buildProjectDocBlocks(
  data: ProjectData,
  opts?: {
    images?: { png: Uint8Array; widthPx: number; heightPx: number; caption?: string }[];
  },
): DocBlock[] {
  const blocks: DocBlock[] = [];
  const form = resolveDocForm(data.project);
  const selected = resolveReportSections(data.project);
  const selectedSet = new Set(selected);
  const layout = buildReportSectionLayout(selected);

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

  blocks.push({
    type: "title",
    text: "Отчёт по проекту",
    subtitle: `${form.objectName}${data.project.city ? `, ${data.project.city}` : ""} · ОВ-Проект, ядро ${ENGINE_VERSION} · ${new Date().toLocaleDateString("ru-RU")}`,
  });
  if (form.organization) blocks.push({ type: "paragraph", text: form.organization, bold: true });
  blocks.push({
    type: "paragraph",
    text: `Шифр: ${form.docCode || "—"} · Стадия: ${form.stage || "—"} · Лист: ${form.sheet || "—"}${form.totalSheets ? ` / ${form.totalSheets}` : ""}`,
  });
  if (data.project.customer) blocks.push({ type: "paragraph", text: `Заказчик: ${data.project.customer}` });
  blocks.push({ type: "pageBreak" });

  blocks.push({ type: "heading", text: "Содержание" });
  for (const line of layout.toc) blocks.push({ type: "paragraph", text: line, small: true });
  blocks.push({ type: "pageBreak" });

  const withSection = (key: ReportLayoutKey, render: (heading: string) => void): void => {
    const entry = reportSectionEntry(layout, key);
    if (!entry) return;
    blocks.push({ type: "heading", text: entry.heading });
    render(entry.heading);
  };

  withSection("general", () => {
    pushLines(blocks, air.intro);
  });

  withSection("rooms", () => {
    blocks.push(rowTable(air.table));
    if (planEquipmentRows.length > 1) {
      blocks.push({ type: "heading", text: "Оборудование на планах этажей", level: 2 });
      blocks.push(rowTable(planEquipmentRows));
    }
  });

  withSection("systems", () => {
    blocks.push(rowTable(air.systemTable));
    const materials = buildMaterialStatement(data);
    blocks.push({ type: "heading", text: "Сводная ведомость материалов", level: 2 });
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
  });

  withSection("loads", () => {
    pushLines(blocks, loads.intro);
    blocks.push(rowTable(loads.table));
  });

  withSection("airTreatment", () => {
    pushLines(blocks, airTreatment.intro);
    for (const t of airTreatment.tables) {
      blocks.push({ type: "heading", text: t.title, level: 2 });
      blocks.push(rowTable(t.rows));
    }
  });

  withSection("networks", () => {
    if (networkReport.entries.length === 0) {
      blocks.push({ type: "paragraph", text: "Сети воздуховодов для систем не созданы." });
    } else {
      for (const entry of networkReport.entries) {
        blocks.push({ type: "heading", text: entry.title, level: 2 });
        pushLines(blocks, entry.intro.slice(1));
        blocks.push(rowTable(entry.sectionRows));
        blocks.push({ type: "heading", text: `Увязка ветвей — ${entry.title}`, level: 2 });
        blocks.push(rowTable(entry.mismatchRows));
      }
    }
  });

  withSection("smoke", () => {
    if (smokeReport.entries.length === 0) {
      blocks.push({ type: "paragraph", text: "Расчёты дымоудаления не выполнялись." });
    } else {
      for (const entry of smokeReport.entries) {
        blocks.push({ type: "heading", text: entry.title, level: 2 });
        pushLines(blocks, entry.intro);
        blocks.push(rowTable(entry.paramsRows));
        blocks.push({ type: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push(rowTable(entry.checksRows));
        if (entry.fireSourcesRows.length > 1) {
          blocks.push({ type: "heading", text: `Очаги пожара — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.fireSourcesRows));
        }
      }
    }
  });

  withSection("press", () => {
    if (pressReport.entries.length === 0) {
      blocks.push({ type: "paragraph", text: "Расчёты подпора воздуха не выполнялись." });
    } else {
      for (const entry of pressReport.entries) {
        blocks.push({ type: "heading", text: entry.title, level: 2 });
        pushLines(blocks, entry.intro);
        blocks.push(rowTable(entry.paramsRows));
        blocks.push({ type: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push(rowTable(entry.checksRows));
        if (entry.mgnRows.length > 1) {
          blocks.push({ type: "heading", text: `Чек-лист зоны безопасности МГН — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.mgnRows));
        }
      }
    }
  });

  withSection("hvac", () => {
    pushLines(blocks, hvacReport.intro);
    for (const t of hvacReport.tables) {
      blocks.push({ type: "heading", text: t.title, level: 2 });
      blocks.push(rowTable(t.rows));
    }
  });

  withSection("equipmentGroup", (groupHeading) => {
    if (selectedSet.has("equipment")) {
      if (equipmentReport.tables.length === 0) {
        blocks.push({ type: "paragraph", text: "Подбор оборудования не выполнялся." });
      } else {
        pushLines(blocks, equipmentReport.intro);
        for (const t of equipmentReport.tables) {
          blocks.push({ type: "heading", text: t.title, level: 2 });
          blocks.push(rowTable(t.rows));
        }
      }
    }
    if (selectedSet.has("engineering")) {
      blocks.push({ type: "heading", text: electricalReport.title, level: 2 });
      pushLines(blocks, electricalReport.intro);
      blocks.push(rowTable(electricalReport.summaryRows));
      if (electricalReport.loadRows.length > 1) blocks.push(rowTable(electricalReport.loadRows));
      if (electricalReport.checksRows.length > 1) blocks.push(rowTable(electricalReport.checksRows));
      blocks.push({ type: "heading", text: automationReport.title, level: 2 });
      pushLines(blocks, automationReport.intro);
      if (automationReport.deviceRows.length > 1) blocks.push(rowTable(automationReport.deviceRows));
      if (automationReport.signalRows.length > 1) blocks.push(rowTable(automationReport.signalRows));
      if (automationReport.interlockRows.length > 1) blocks.push(rowTable(automationReport.interlockRows));
    }
    if (selectedSet.has("energy")) {
      if (groupHeading !== energyReport.title) {
        blocks.push({ type: "heading", text: energyReport.title, level: 2 });
      }
      pushLines(blocks, energyReport.intro);
      blocks.push(rowTable(energyReport.summaryRows));
      if (energyReport.systemRows.length > 1) blocks.push(rowTable(energyReport.systemRows));
      if (energyReport.monthlyRows.length > 1) {
        blocks.push({ type: "heading", text: "Потребление электроэнергии по месяцам", level: 2 });
        blocks.push(rowTable(energyReport.monthlyRows));
      }
      blocks.push({ type: "heading", text: "Проверка целевых показателей энергоэффективности", level: 2 });
      blocks.push(rowTable(energyReport.checksRows));
    }
  });

  withSection("acoustics", () => {
    if (acousticsReport.entries.length === 0) {
      blocks.push({ type: "paragraph", text: "Акустические расчёты не выполнялись." });
    } else {
      for (const entry of acousticsReport.entries) {
        blocks.push({ type: "heading", text: entry.title, level: 2 });
        pushLines(blocks, entry.intro);
        blocks.push(rowTable(entry.octaveRows));
        if (entry.roomRows.length > 1) {
          blocks.push({ type: "heading", text: `Акустика помещения — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.roomRows));
        }
        if (entry.networkRows.length > 1) {
          blocks.push({ type: "heading", text: `Распространение шума по сети — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.networkRows));
        }
        if (entry.networkOctaveRows.length > 1) {
          blocks.push({ type: "heading", text: `Октавные уровни на выпусках сети — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.networkOctaveRows));
        }
        blocks.push({ type: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push(rowTable(entry.checksRows));
        if (entry.silencerRows.length > 1) {
          blocks.push({ type: "heading", text: `Подбор шумоглушителей — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.silencerRows));
        }
      }
    }
  });

  withSection("natural", () => {
    if (naturalReport.entries.length === 0) {
      blocks.push({ type: "paragraph", text: "Проверки естественной вентиляции не выполнялись." });
    } else {
      for (const entry of naturalReport.entries) {
        blocks.push({ type: "heading", text: entry.title, level: 2 });
        pushLines(blocks, entry.intro);
        blocks.push(rowTable(entry.paramsRows));
        blocks.push({ type: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push(rowTable(entry.checksRows));
      }
    }
  });

  withSection("hydraulics", () => {
    if (hydraulicsReport.entries.length === 0) {
      blocks.push({ type: "paragraph", text: "Гидравлические расчёты не выполнялись." });
    } else {
      for (const entry of hydraulicsReport.entries) {
        blocks.push({ type: "heading", text: entry.title, level: 2 });
        pushLines(blocks, entry.intro);
        blocks.push(rowTable(entry.paramsRows));
        blocks.push({ type: "heading", text: `Проверки — ${entry.title}`, level: 2 });
        blocks.push(rowTable(entry.checksRows));
        blocks.push({ type: "heading", text: `Ветви — ${entry.title}`, level: 2 });
        blocks.push(rowTable(entry.branchesRows));
        if (entry.valvesRows.length > 1) {
          blocks.push({ type: "heading", text: `Арматура и настройка — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.valvesRows));
        }
        if (entry.equipmentRows.length > 1) {
          blocks.push({ type: "heading", text: `Потери в оборудовании — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.equipmentRows));
        }
        if (entry.ringsRows.length > 1) {
          blocks.push({ type: "heading", text: `Увязка колец — ${entry.title}`, level: 2 });
          blocks.push(rowTable(entry.ringsRows));
        }
        blocks.push({ type: "heading", text: `Подбор насоса — ${entry.title}`, level: 2 });
        blocks.push(rowTable(entry.pumpRows));
      }
    }
  });

  withSection("journal", () => {
    blocks.push({ type: "paragraph", text: journal.releaseMessage });
    blocks.push({
      type: "paragraph",
      text: `Пройдено проверок: ${journal.okCount}, предупреждений: ${journal.warnCount}, ошибок: ${journal.errorCount}${
        journal.closedCount > 0 ? `, закрыто замечаний: ${journal.closedCount}` : ""
      }.`,
    });
    if (journal.openErrorCount > 0) {
      blocks.push({ type: "heading", text: "Что осталось исправить", level: 2 });
      for (const item of journal.items.filter((it) => it.status === "error" && !isJournalItemClosed(it))) {
        blocks.push({
          type: "paragraph",
          text: `— ${item.groupTitle} — ${item.title}: ${item.message} (${item.source})`,
          small: true,
        });
      }
    }
    if (journal.closedCount > 0) {
      blocks.push({ type: "heading", text: "Закрытые замечания", level: 2 });
      for (const item of journal.items.filter((it) => isJournalItemClosed(it) && it.status !== "ok")) {
        const r = item.remark!;
        blocks.push({
          type: "paragraph",
          text: `— ${item.groupTitle} — ${item.title}: ${journalRemarkStatusLabel(r.status)}${r.assignee ? `, ответственный: ${r.assignee}` : ""}${r.dueDate ? `, срок: ${r.dueDate}` : ""}`,
          small: true,
        });
      }
    }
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
          item.status === "ok" ? "пройдено" : item.status === "warn" ? "предупреждение" : "ошибка",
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
    blocks.push(rowTable(journalRows));
  });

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
  withSection("assumptions", () => {
    for (const a of assumptions) blocks.push({ type: "paragraph", text: `— ${a}`, small: true });
  });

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
  withSection("norms", () => {
    for (const n of normatives) blocks.push({ type: "paragraph", text: `— ${n}`, small: true });
    blocks.push({ type: "heading", text: "Верификация нормативных значений", level: 2 });
    for (const line of verificationReportLines()) blocks.push({ type: "paragraph", text: line, small: true });
  });

  const images = (opts?.images ?? []).filter(
    (img) => selectedSet.has("acoustics") || !(img.caption ?? "").startsWith("Октавный спектр"),
  );
  if (images.length > 0) {
    blocks.push({ type: "heading", text: "Приложение. Графические материалы" });
    for (const img of images) {
      blocks.push({ type: "image", png: img.png, widthPx: img.widthPx, heightPx: img.heightPx, caption: img.caption });
    }
  }

  for (const s of form.signatories) {
    blocks.push({ type: "paragraph", text: `${s.role}: ${s.name ? `${s.name}  ` : ""}______________________` });
  }
  if (form.organization) blocks.push({ type: "paragraph", text: form.organization, small: true });

  return blocks;
}
