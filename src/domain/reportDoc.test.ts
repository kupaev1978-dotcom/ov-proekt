import { describe, it, expect } from "vitest";
import { parseXlsxRows } from "../io/xlsx";
import { writeXlsx } from "../io/xlsxWrite";
import { buildSpecDocBlocks, buildSpecSheets, buildWorkbookSheets } from "./projectExport";
import { buildProjectDocBlocks } from "./reportDoc";
import { buildReportDocument } from "./reportModel";
import { buildSpecification } from "./specification";
import { buildProjectJournal } from "./projectJournal";
import { journalTopicKey } from "./bcfSettings";
import { makeArrayBuffer, makeTestProjectData } from "./testFixture";

describe("документы отчётности", () => {
  it("Word-отчёт содержит титул, разделы, таблицы и допущения", () => {
    const data = makeTestProjectData();
    const blocks = buildProjectDocBlocks(data);
    expect(blocks[0]).toMatchObject({ type: "title", text: "Отчёт по проекту" });
    const headings = blocks.filter((b) => b.type === "heading").map((b) => (b.type === "heading" ? b.text : ""));
    expect(headings).toContain("1. Общие сведения");
    expect(headings).toContain("11. Акустический расчёт систем вентиляции");
    expect(headings).toContain("12. Естественная вентиляция");
    expect(headings).toContain("13. Гидравлика систем тепло- и холодоснабжения");
    expect(headings).toContain("14. Журнал проверок проекта");
    expect(headings).toContain("15. Принятые допущения и предупреждения");
    expect(headings).toContain("16. Нормативная база");
    expect(blocks.some((b) => b.type === "table")).toBe(true);
    expect(blocks.some((b) => b.type === "paragraph" && b.text.includes("требует сверки"))).toBe(true);
  });

  it("Word-спецификация содержит таблицу спецификации и ВОР", () => {
    const data = makeTestProjectData();
    const blocks = buildSpecDocBlocks(data);
    expect(blocks[0]).toMatchObject({ type: "title" });
    const headings = blocks.filter((b) => b.type === "heading").map((b) => (b.type === "heading" ? b.text : ""));
    expect(headings).toContain("1. Спецификация оборудования");
    expect(headings).toContain("2. Ведомость объёмов работ");  });

  it("книга Excel содержит листы разделов и открывается парсером", async () => {
    const data = makeTestProjectData();
    const sheets = buildWorkbookSheets(data);
    const names = sheets.map((s) => s.name);
    expect(names).toContain("Сводка");
    expect(names).toContain("Помещения");
    expect(names).toContain("Нагрузки");
    expect(names).toContain("Спецификация");
    expect(names).toContain("ВОР");
    const roomsSheet = sheets.find((s) => s.name === "Помещения");
    expect(roomsSheet?.rows).toHaveLength(3); // шапка + 2 помещения

    const bytes = writeXlsx(sheets);
    const parsed = await parseXlsxRows(makeArrayBuffer(bytes));
    expect(parsed[0]?.[0]).toContain("сводка");
  });

  it("листы спецификации формируются для пустого и заполненного проекта", () => {
    const empty = buildSpecSheets(
      buildSpecification({ networks: [], selections: [], smokeCalcs: [], pressCalcs: [], acousticsCalcs: [], hydraulicsCalcs: [] }),
    );
    expect(empty.map((s) => s.name)).toEqual(["Спецификация", "ВОР"]);
    expect(empty[0]?.rows.length).toBeGreaterThan(1);
  });

  it("отчёт и Excel включают электроснабжение, автоматику, сигналы и блокировки", () => {
    const data = makeTestProjectData();
    data.networks = [
      {
        id: "n1",
        projectId: "p1",
        systemCode: "П1",
        systemKind: "supply",
        sections: [],
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    const blocks = buildProjectDocBlocks(data);
    const headings = blocks.filter((b) => b.type === "heading").map((b) => (b.type === "heading" ? b.text : ""));
    expect(headings).toContain("Электроснабжение и электрические нагрузки");
    expect(headings).toContain("Автоматизация, сигналы и блокировки");
    const paragraphText = blocks
      .filter((b) => b.type === "paragraph")
      .map((b) => (b.type === "paragraph" ? b.text : ""))
      .join("\n");
    expect(paragraphText).toContain("СП 484.1311500.2020");
    expect(paragraphText).toContain("СП 486.1311500.2020");

    const model = buildReportDocument(data);
    const tables = model.blocks.filter((b) => b.kind === "table");
    expect(tables.some((b) => b.kind === "table" && b.rows.some((r) => r.cells.includes("ΔU, %")))).toBe(true);
    expect(
      tables.some(
        (b) =>
          b.kind === "table" &&
          b.rows.some((r) => r.cells.some((c) => c.includes("СП 484.1311500.2020"))),
      ),
    ).toBe(true);

    const sheetNames = buildWorkbookSheets(data).map((s) => s.name);
    expect(sheetNames).toContain("Электрика");
    expect(sheetNames).toContain("Автоматика");
  });

  it("Word-отчёт и модель отчёта показывают отметки, ответственного и срок замечания", () => {
    const data = makeTestProjectData();
    const journal = buildProjectJournal(data);
    const issue = journal.items.find((item) => item.status === "error" || item.status === "warn")!;
    expect(issue).toBeDefined();
    const tracked = {
      ...data,
      project: {
        ...data.project,
        journal: {
          remarks: [
            {
              journalKey: journalTopicKey(issue),
              status: "in_progress" as const,
              assignee: "Иванов И.И.",
              dueDate: "2026-02-10",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-02T00:00:00.000Z",
            },
          ],
        },
      },
    };
    const blocks = buildProjectDocBlocks(tracked);
    const journalTable = blocks.find((b) => b.type === "table" && b.rows[0]?.includes("Отметка"));
    expect(journalTable).toBeDefined();
    if (journalTable?.type === "table") {
      const text = journalTable.rows.flat().join("\n");
      expect(text).toContain("в работе");
      expect(text).toContain("Иванов И.И.");
      expect(text).toContain("2026-02-10");
    }
    const model = buildReportDocument(tracked);
    const modelTable = model.blocks.find((b) => b.kind === "table" && b.rows[0]?.cells.includes("Отметка"));
    expect(modelTable).toBeDefined();
    if (modelTable?.kind === "table") {
      const cells = modelTable.rows.flatMap((r) => r.cells);
      expect(cells).toContain("в работе");
      expect(cells).toContain("Иванов И.И.");
      expect(cells).toContain("2026-02-10");
    }
  });
});
