/**
 * Модель офлайн-документа «Сравнение ревизий» для PDF: заголовок, сведения о
 * сравниваемых состояниях A и B, изменение сводных показателей, списки
 * добавленных, удалённых и изменённых сущностей проекта с деталями по помещениям.
 */

import { ENGINE_VERSION } from "../core/result";
import { formatRu } from "../core/units";
import type { ReportBlock, ReportDocumentModel } from "./reportModel";
import type { ReportRow } from "./report";
import type { EntityChanges, MetricChange, RoomChangeDetail, SnapshotDiff } from "./projectSnapshot";

export interface RevisionCompareSide {
  /** Короткое название состояния: «Ревизия №2» или «Текущее состояние». */
  label: string;
  /** Дата ревизии или формирования текущего состояния. */
  date: string;
  comment?: string;
  hash?: string;
}

export interface RevisionCompareInput {
  projectName: string;
  objectName?: string;
  organization?: string;
  docCode?: string;
  stage?: string;
  sheet?: string;
  totalSheets?: string;
  sideA: RevisionCompareSide;
  sideB: RevisionCompareSide;
  diff: SnapshotDiff;
  /** Дата документа в формате ДД.ММ.ГГГГ; по умолчанию — текущая дата. */
  documentDate?: string;
}

function digitsForUnit(unit: string): number {
  if (unit === "кг/с") return 3;
  if (unit === "Па") return 1;
  if (unit === "кВт") return 2;
  if (unit === "шт.") return 0;
  return 0;
}

function formattedMetric(m: MetricChange): string[] {
  const digits = digitsForUnit(m.unit);
  return [
    m.label,
    `${formatRu(m.before, digits)} ${m.unit}`,
    `${formatRu(m.after, digits)} ${m.unit}`,
    `${m.delta > 0 ? "+" : ""}${formatRu(m.delta, digits)} ${m.unit}`,
    m.deltaPct === null ? "—" : `${m.deltaPct > 0 ? "+" : ""}${formatRu(m.deltaPct, 1)} %`,
  ];
}

function sideRows(sideA: RevisionCompareSide, sideB: RevisionCompareSide): ReportRow[] {
  return [
    { kind: "header", cells: ["Состояние", "Ревизия / состояние", "Дата", "Комментарий"] },
    { kind: "data", cells: ["A", sideA.label, sideA.date, sideA.comment || "—"] },
    { kind: "data", cells: ["B", sideB.label, sideB.date, sideB.comment || "—"] },
  ];
}

function entityChangeBlocks(changes: EntityChanges): ReportBlock[] {
  const blocks: ReportBlock[] = [];
  const total = changes.added.length + changes.removed.length + changes.changed.length;
  if (total === 0) {
    blocks.push({ kind: "paragraph", text: "Изменений нет." });
    return blocks;
  }
  if (changes.added.length > 0) {
    blocks.push({ kind: "heading", text: `Добавлено (${changes.added.length})`, level: 2 });
    blocks.push({ kind: "list", items: changes.added });
  }
  if (changes.removed.length > 0) {
    blocks.push({ kind: "heading", text: `Удалено (${changes.removed.length})`, level: 2 });
    blocks.push({ kind: "list", items: changes.removed });
  }
  if (changes.changed.length > 0) {
    blocks.push({ kind: "heading", text: `Изменено (${changes.changed.length})`, level: 2 });
    blocks.push({ kind: "list", items: changes.changed });
  }
  return blocks;
}

function roomDetailsTable(details: RoomChangeDetail[]): ReportBlock[] {
  if (details.length === 0) return [];
  const rows: ReportRow[] = [
    { kind: "header", cells: ["Помещение", "Изменения"] },
    ...details.map((d) => ({ kind: "data" as const, cells: [d.label, d.changes.join("\n")] })),
  ];
  return [
    { kind: "heading", text: "Изменения по помещениям", level: 2 },
    { kind: "table", rows },
  ];
}

/** Построить модель документа сравнения ревизий для PDF. */
export function buildRevisionCompareModel(input: RevisionCompareInput): ReportDocumentModel {
  const blocks: ReportBlock[] = [];
  const toc: string[] = [];
  const addSection = (title: string, render: () => void): void => {
    const heading = `${toc.length + 1}. ${title}`;
    toc.push(heading);
    blocks.push({ kind: "heading", text: heading, level: 1 });
    render();
  };

  const date = input.documentDate ?? new Date().toLocaleDateString("ru-RU");
  const objectLine = input.objectName || input.projectName;
  const meta = `Проект: ${input.projectName} · A — ${input.sideA.label} (${input.sideA.date}); B — ${input.sideB.label} (${input.sideB.date})`;

  addSection("Сравниваемые состояния", () => {
    blocks.push({
      kind: "paragraph",
      text: `Сравнение состояний проекта A — ${input.sideA.label} и B — ${input.sideB.label}. Дата формирования документа: ${date}.`,
      small: true,
    });
    blocks.push({ kind: "table", rows: sideRows(input.sideA, input.sideB) });
    if (input.sideA.hash || input.sideB.hash) {
      blocks.push({ kind: "heading", text: "Контрольные суммы SHA-256", level: 2 });
      blocks.push({
        kind: "list",
        small: true,
        items: [
          `A — ${input.sideA.label}: ${input.sideA.hash ?? "—"}`,
          `B — ${input.sideB.label}: ${input.sideB.hash ?? "—"}`,
        ],
      });
    }
  });

  if (!input.diff.hasChanges) {
    addSection("Результат сравнения", () => {
      blocks.push({
        kind: "paragraph",
        text: "Изменений между выбранными состояниями не найдено.",
      });
      blocks.push({
        kind: "paragraph",
        text: "Сводные показатели, состав помещений, сетей воздуховодов, сохранённых подборов и расчётов совпадают.",
        small: true,
      });
    });
  } else {
    addSection("Сводные показатели и их изменение", () => {
      if (input.diff.metrics.length === 0) {
        blocks.push({ kind: "paragraph", text: "Сводные показатели не изменились." });
        return;
      }
      const rows: ReportRow[] = [
        { kind: "header", cells: ["Показатель", "Было", "Стало", "Изменение", "Δ, %"] },
        ...input.diff.metrics.map((m) => ({ kind: "data" as const, cells: formattedMetric(m) })),
      ];
      blocks.push({ kind: "table", rows });
    });

    addSection("Помещения", () => {
      blocks.push(...entityChangeBlocks(input.diff.rooms));
      blocks.push(...roomDetailsTable(input.diff.rooms.details));
    });

    addSection("Сети воздуховодов", () => {
      blocks.push(...entityChangeBlocks(input.diff.networks));
    });
    addSection("Сохранённые подборы", () => {
      blocks.push(...entityChangeBlocks(input.diff.selections));
    });
    addSection("Расчёты дымоудаления", () => {
      blocks.push(...entityChangeBlocks(input.diff.smokeCalcs));
    });
    addSection("Расчёты подпора", () => {
      blocks.push(...entityChangeBlocks(input.diff.pressCalcs));
    });
    addSection("Акустические расчёты", () => {
      blocks.push(...entityChangeBlocks(input.diff.acousticsCalcs));
    });
    addSection("Проверки естественной вентиляции", () => {
      blocks.push(...entityChangeBlocks(input.diff.naturalCalcs));
    });
    addSection("Гидравлические расчёты", () => {
      blocks.push(...entityChangeBlocks(input.diff.hydraulicsCalcs));
    });
  }

  return {
    title: {
      organization: input.organization || "ОВ-Проект",
      heading: "Сравнение ревизий проекта",
      objectLine,
      meta,
      date,
      engineVersion: ENGINE_VERSION,
    },
    toc,
    blocks,
    signatures: [
      { role: `A — ${input.sideA.label}` },
      { role: `B — ${input.sideB.label}` },
    ],
    organization: input.organization,
    journalSummary: { okCount: 0, warnCount: 0, errorCount: 0, releaseMessage: "" },
  };
}
