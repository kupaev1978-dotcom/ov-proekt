import { describe, it, expect } from "vitest";
import type { ProjectData } from "./projectService";
import {
  DEFAULT_REPORT_SECTIONS,
  REPORT_SECTION_DEFS,
  REPORT_SECTION_IDS,
  buildReportSectionLayout,
  excludedReportSections,
  normalizeReportSections,
  resolveReportSections,
  toggleReportSection,
  type ReportSectionId,
} from "./reportSections";
import { buildReportDocument } from "./reportModel";
import { buildProjectDocBlocks } from "./reportDoc";
import { buildWorkbookSheets } from "./projectExport";
import { buildSnapshot } from "./projectSnapshot";
import { makeTestProjectData } from "./testFixture";
import { buildReportPdfA } from "../report/reportPdf";
import { loadTestFontBytes } from "../io/testFont";
import { loadTestIccProfileBytes } from "../io/testIcc";

function withSections(data: ProjectData, sections: ReportSectionId[] | undefined): ProjectData {
  return {
    ...data,
    project: { ...data.project, reportSections: sections },
  };
}

function level1Headings(model: ReturnType<typeof buildReportDocument>): string[] {
  return model.blocks
    .filter((b) => b.kind === "heading" && b.level === 1)
    .map((b) => (b.kind === "heading" ? b.text : ""));
}

describe("выбор разделов отчёта", () => {
  it("по умолчанию включены все разделы, порядок и названия флажков заданы", () => {
    expect(REPORT_SECTION_DEFS).toHaveLength(15);
    expect(REPORT_SECTION_IDS).toEqual([
      "loads",
      "airTreatment",
      "networks",
      "smoke",
      "press",
      "hvac",
      "equipment",
      "acoustics",
      "natural",
      "hydraulics",
      "engineering",
      "energy",
      "journal",
      "assumptions",
      "norms",
    ]);
    expect(DEFAULT_REPORT_SECTIONS).toEqual([...REPORT_SECTION_IDS]);
    expect(resolveReportSections({})).toEqual(DEFAULT_REPORT_SECTIONS);
    expect(resolveReportSections({ reportSections: undefined })).toEqual(DEFAULT_REPORT_SECTIONS);
    expect(resolveReportSections({ reportSections: [] })).toEqual([]);
    expect(normalizeReportSections(["norms", "unknown", "loads", "norms"])).toEqual(["loads", "norms"]);
    expect(toggleReportSection(["loads", "smoke"], "smoke", false)).toEqual(["loads"]);
    expect(toggleReportSection(["loads"], "pressure" as ReportSectionId, true)).toEqual(["loads"]);
    expect(toggleReportSection([], "smoke", true)).toEqual(["smoke"]);
    expect(excludedReportSections(DEFAULT_REPORT_SECTIONS)).toEqual([]);
    expect(excludedReportSections(["smoke"]).map((d) => d.id)).toContain("loads");
    expect(excludedReportSections([])).toHaveLength(15);
  });

  it("макет по умолчанию сохраняет 16 разделов, а выбранные разделы нумеруются подряд", () => {
    const all = buildReportSectionLayout(DEFAULT_REPORT_SECTIONS);
    expect(all.entries.map((e) => e.heading)).toEqual([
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
    ]);
    expect(all.toc).toHaveLength(16);

    const compact = buildReportSectionLayout(["smoke", "journal"]);
    expect(compact.toc).toEqual([
      "1. Общие сведения",
      "2. Расчётные расходы по помещениям",
      "3. Сводка по системам",
      "4. Дымоудаление",
      "5. Журнал проверок проекта",
    ]);
    expect(compact.excluded).toContain("loads");
    expect(compact.entries.some((e) => e.key === "loads")).toBe(false);

    const empty = buildReportSectionLayout([]);
    expect(empty.toc).toEqual([
      "1. Общие сведения",
      "2. Расчётные расходы по помещениям",
      "3. Сводка по системам",
    ]);
    expect(empty.entries.some((e) => e.key === "equipmentGroup")).toBe(false);
  });

  it("печатный отчёт и PDF-модель оставляют только выбранные разделы и перенумеровывают их", () => {
    const base = makeTestProjectData();
    const data = withSections(base, ["smoke", "journal"]);
    const model = buildReportDocument(data);
    expect(model.toc).toEqual([
      "1. Общие сведения",
      "2. Расчётные расходы по помещениям",
      "3. Сводка по системам",
      "4. Дымоудаление",
      "5. Журнал проверок проекта",
    ]);
    expect(level1Headings(model)).toEqual(model.toc);
    expect(level1Headings(model).join("\n")).not.toContain("Тепловлажностные нагрузки");
    expect(level1Headings(model).join("\n")).not.toContain("Нормативная база");
    expect(model.blocks.some((b) => b.kind === "figure" && b.caption?.includes("i-d"))).toBe(false);
    expect(model.blocks.some((b) => b.kind === "figure" && b.caption?.includes("Условная схема"))).toBe(true);
  });

  it("Word получает тот же состав, нумерацию и содержание", () => {
    const base = makeTestProjectData();
    const data = withSections(base, ["loads", "norms"]);
    const blocks = buildProjectDocBlocks(data);
    const headings = blocks
      .filter((b) => b.type === "heading")
      .map((b) => (b.type === "heading" ? b.text : ""));
    expect(headings).toContain("1. Общие сведения");
    expect(headings).toContain("4. Тепловлажностные нагрузки");
    expect(headings).toContain("5. Нормативная база");
    expect(headings).not.toContain("6. Дымоудаление");
    expect(headings.join("\n")).not.toContain("Журнал проверок проекта");
    const texts = blocks
      .filter((b) => b.type === "paragraph")
      .map((b) => (b.type === "paragraph" ? b.text : ""));
    expect(texts).toContain("1. Общие сведения");
    expect(texts).toContain("5. Нормативная база");
    expect(texts).not.toContain("16. Нормативная база");
  });

  it("инженерия и энергоэффективность включаются отдельно от подбора оборудования", () => {
    const base = makeTestProjectData();
    const eng = withSections(base, ["engineering"]);
    const engModel = buildReportDocument(eng);
    expect(engModel.toc).toEqual([
      "1. Общие сведения",
      "2. Расчётные расходы по помещениям",
      "3. Сводка по системам",
      "4. Инженерные системы: электроснабжение и автоматика",
    ]);
    const engHeadings = engModel.blocks
      .filter((b) => b.kind === "heading")
      .map((b) => (b.kind === "heading" ? b.text : ""));
    expect(engHeadings).toContain("Электроснабжение и электрические нагрузки");
    expect(engHeadings).toContain("Автоматизация, сигналы и блокировки");
    expect(engHeadings).not.toContain("Подбор оборудования");
    expect(engHeadings.join("\n")).not.toContain("Энергоэффективность");

    const energy = withSections(base, ["energy"]);
    const energyModel = buildReportDocument(energy);
    expect(energyModel.toc[3]).toBe("4. Энергоэффективность и годовое энергопотребление");
    const energyHeadings = energyModel.blocks
      .filter((b) => b.kind === "heading")
      .map((b) => (b.kind === "heading" ? b.text : ""));
    expect(energyHeadings).toContain("4. Энергоэффективность и годовое энергопотребление");
    expect(energyHeadings).toContain("Проверка целевых показателей энергоэффективности");
    expect(energyHeadings.join("\n")).not.toContain("Подбор оборудования");
  });

  it("Excel исключает листы выключенных разделов и сохраняет базовые и спецификацию", () => {
    const base = makeTestProjectData();
    const data: ProjectData = {
      ...base,
      networks: [
        {
          id: "n1",
          projectId: "p1",
          systemCode: "П1",
          systemKind: "supply",
          sections: [],
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };
    const allNames = buildWorkbookSheets(data).map((s) => s.name);
    for (const name of ["Сводка", "Помещения", "Воздухообмен", "Системы", "Нагрузки", "Сети — участки", "Энергоэффективность", "Электрика", "Автоматика", "Спецификация", "ВОР"]) {
      expect(allNames).toContain(name);
    }

    const loadsOnly = buildWorkbookSheets(withSections(data, ["loads"])).map((s) => s.name);
    expect(loadsOnly).toContain("Нагрузки");
    expect(loadsOnly).toContain("Сводка");
    expect(loadsOnly).toContain("Помещения");
    expect(loadsOnly).toContain("Спецификация");
    expect(loadsOnly).not.toContain("Сети — участки");
    expect(loadsOnly).not.toContain("Энергоэффективность");
    expect(loadsOnly).not.toContain("Электрика");
    expect(loadsOnly).not.toContain("Автоматика");

    const engineeringOnly = buildWorkbookSheets(withSections(data, ["engineering"])).map((s) => s.name);
    expect(engineeringOnly).toContain("Электрика");
    expect(engineeringOnly).toContain("Автоматика");
    expect(engineeringOnly).not.toContain("Энергоэффективность");
    expect(engineeringOnly).not.toContain("Нагрузки");
    expect(engineeringOnly).not.toContain("Сети — участки");

    const none = buildWorkbookSheets(withSections(data, [])).map((s) => s.name);
    expect(none).toEqual(["Сводка", "Помещения", "Воздухообмен", "Системы", "Спецификация", "ВОР"]);
  });

  it("выбранный состав хранится в проекте и попадает в снимок проекта", () => {
    const base = makeTestProjectData();
    const data = withSections(base, ["smoke", "norms"]);
    expect(resolveReportSections(data.project)).toEqual(["smoke", "norms"]);
    expect(buildSnapshot(data).project.reportSections).toEqual(["smoke", "norms"]);
    const clean = withSections(base, undefined);
    expect(resolveReportSections(clean.project)).toEqual(DEFAULT_REPORT_SECTIONS);
  });

  it("PDF/A строится по выбранному составу: закладок столько же, сколько разделов", async () => {
    const base = makeTestProjectData();
    const smokeData = withSections(base, ["smoke"]);
    const data: ProjectData = {
      ...smokeData,
      project: {
        ...smokeData.project,
        executor: "ООО «Проектировщик»",
        docForm: {
          organization: "ООО «Проектировщик»",
          docCode: "ОВ-01-2026",
          stage: "П",
          signatories: [{ role: "Разработал", name: "Иванов И.И." }],
        },
      },
    };
    const result = await buildReportPdfA(data, {
      fontBytes: loadTestFontBytes(),
      iccProfileBytes: loadTestIccProfileBytes(),
    });
    const bookmarks = result.validation.checks.find((c) => c.id === "bookmarks");
    expect(bookmarks?.status).toBe("ok");
    expect(bookmarks?.detail).toContain("Закладок: 4");
    expect(bookmarks?.detail).toContain("последняя: «4. Дымоудаление»");
  });
});
