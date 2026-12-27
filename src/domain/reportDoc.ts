/**
 * Сборка структуры документа Word (.docx) «Отчёт по проекту» из готовых разделов отчёта (фаза 9).
 */

import { ENGINE_VERSION } from "../core/result";
import type { DocBlock } from "../io/docx";
import { verificationReportLines } from "../norms/verification";
import { resolveDocForm } from "./docForm";
import { resolveAirHandling } from "./airTreatment";
import { buildProjectJournal } from "./projectJournal";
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

  const air = buildAirExchangeReport(data.project.name, data.summary, data.floors);
  const loads = buildLoadsReport(data.project.name, data.summary, data.climate);
  const airTreatment = buildAirTreatmentReport(data.project.name, data.rooms, data.climate, resolveAirHandling(data.project));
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
  const toc = [
    "1. Общие сведения",
    "2. Расчётные расходы по помещениям",
    "3. Сводка по системам",
    "4. Тепловлажностные нагрузки",
    "5. Обработка приточного воздуха",
    "6. Аэродинамический расчёт сети воздуховодов",
    "7. Дымоудаление",
    "8. Подпор воздуха и зоны МГН",
    "9. Кондиционирование и холодоснабжение",
    "10. Подбор оборудования",
    "11. Акустический расчёт систем вентиляции",
    "12. Естественная вентиляция",
    "13. Гидравлика систем тепло- и холодоснабжения",
    "14. Журнал проверок проекта",
    "15. Принятые допущения и предупреждения",
    "16. Нормативная база",
  ];
  for (const line of toc) blocks.push({ type: "paragraph", text: line, small: true });
  blocks.push({ type: "pageBreak" });

  blocks.push({ type: "heading", text: "1. Общие сведения" });
  pushLines(blocks, air.intro);

  blocks.push({ type: "heading", text: "2. Расчётные расходы по помещениям" });
  blocks.push(rowTable(air.table));
  if (planEquipmentRows.length > 1) {
    blocks.push({ type: "heading", text: "Оборудование на планах этажей", level: 2 });
    blocks.push(rowTable(planEquipmentRows));
  }

  blocks.push({ type: "heading", text: "3. Сводка по системам" });
  blocks.push(rowTable(air.systemTable));

  blocks.push({ type: "heading", text: "4. Тепловлажностные нагрузки" });
  pushLines(blocks, loads.intro);
  blocks.push(rowTable(loads.table));

  blocks.push({ type: "heading", text: "5. Обработка приточного воздуха" });
  pushLines(blocks, airTreatment.intro);
  for (const t of airTreatment.tables) {
    blocks.push({ type: "heading", text: t.title, level: 2 });
    blocks.push(rowTable(t.rows));
  }

  blocks.push({ type: "heading", text: "6. Аэродинамический расчёт сети воздуховодов" });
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

  blocks.push({ type: "heading", text: "7. Дымоудаление" });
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

  blocks.push({ type: "heading", text: "8. Подпор воздуха и зоны МГН" });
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

  blocks.push({ type: "heading", text: "9. Кондиционирование и холодоснабжение" });
  pushLines(blocks, hvacReport.intro);
  for (const t of hvacReport.tables) {
    blocks.push({ type: "heading", text: t.title, level: 2 });
    blocks.push(rowTable(t.rows));
  }

  blocks.push({ type: "heading", text: "10. Подбор оборудования" });
  if (equipmentReport.tables.length === 0) {
    blocks.push({ type: "paragraph", text: "Подбор оборудования не выполнялся." });
  } else {
    pushLines(blocks, equipmentReport.intro);
    for (const t of equipmentReport.tables) {
      blocks.push({ type: "heading", text: t.title, level: 2 });
      blocks.push(rowTable(t.rows));
    }
  }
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
  blocks.push({ type: "heading", text: energyReport.title, level: 2 });
  pushLines(blocks, energyReport.intro);
  blocks.push(rowTable(energyReport.summaryRows));
  if (energyReport.systemRows.length > 1) blocks.push(rowTable(energyReport.systemRows));
  if (energyReport.monthlyRows.length > 1) {
    blocks.push({ type: "heading", text: "Потребление электроэнергии по месяцам", level: 2 });
    blocks.push(rowTable(energyReport.monthlyRows));
  }
  blocks.push({ type: "heading", text: "Проверка целевых показателей энергоэффективности", level: 2 });
  blocks.push(rowTable(energyReport.checksRows));

  blocks.push({ type: "heading", text: "11. Акустический расчёт систем вентиляции" });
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

  blocks.push({ type: "heading", text: "12. Естественная вентиляция" });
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

  blocks.push({ type: "heading", text: "13. Гидравлика систем тепло- и холодоснабжения" });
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

  blocks.push({ type: "heading", text: "14. Журнал проверок проекта" });
  blocks.push({ type: "paragraph", text: journal.releaseMessage });
  blocks.push({
    type: "paragraph",
    text: `Пройдено проверок: ${journal.okCount}, предупреждений: ${journal.warnCount}, ошибок: ${journal.errorCount}.`,
  });
  if (journal.errorCount > 0) {
    blocks.push({ type: "heading", text: "Что осталось исправить", level: 2 });
    for (const item of journal.items.filter((it) => it.status === "error")) {
      blocks.push({
        type: "paragraph",
        text: `— ${item.groupTitle} — ${item.title}: ${item.message} (${item.source})`,
        small: true,
      });
    }
  }
  const journalRows: ReportRow[] = [
    { cells: ["Статус", "Модуль", "Проверка", "Пояснение", "Нормативный источник"], kind: "header" },
    ...journal.items.map((item) => ({
      cells: [
        item.status === "ok" ? "пройдено" : item.status === "warn" ? "предупреждение" : "ошибка",
        item.groupTitle,
        item.title,
        item.message,
        item.source,
      ],
      kind: "data" as const,
    })),
  ];
  blocks.push(rowTable(journalRows));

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
  blocks.push({ type: "heading", text: "15. Принятые допущения и предупреждения" });
  for (const a of assumptions) blocks.push({ type: "paragraph", text: `— ${a}`, small: true });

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
  blocks.push({ type: "heading", text: "16. Нормативная база" });
  for (const n of normatives) blocks.push({ type: "paragraph", text: `— ${n}`, small: true });
  blocks.push({ type: "heading", text: "Верификация нормативных значений", level: 2 });
  for (const line of verificationReportLines()) blocks.push({ type: "paragraph", text: line, small: true });

  if (opts?.images && opts.images.length > 0) {
    blocks.push({ type: "heading", text: "Приложение. Графические материалы" });
    for (const img of opts.images) {
      blocks.push({ type: "image", png: img.png, widthPx: img.widthPx, heightPx: img.heightPx, caption: img.caption });
    }
  }

  for (const s of form.signatories) {
    blocks.push({ type: "paragraph", text: `${s.role}: ${s.name ? `${s.name}  ` : ""}______________________` });
  }
  if (form.organization) blocks.push({ type: "paragraph", text: form.organization, small: true });

  return blocks;
}
