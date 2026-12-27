import { describe, it, expect } from "vitest";
import { STAGES } from "./dashboard";
import { buildEnergyEfficiency } from "./energyEfficiency";
import { readEnergySettings, normalizeEnergySettings } from "./energySettings";
import { buildWorkbookSheets } from "./projectExport";
import { buildReportDocument } from "./reportModel";
import { energyMonthlyChartSvg } from "../report/charts";
import { makeTestProjectData } from "./testFixture";

describe("энергоэффективность проекта", () => {
  it("настройки читаются с проверкой значений", () => {
    const def = readEnergySettings({});
    expect(def.hoursPerDay).toBe(12);
    expect(def.daysPerWeek).toBe(5);
    const norm = normalizeEnergySettings({ ...def, hoursPerDay: 30, daysPerWeek: -1, fanLoadFactor: 2 });
    expect(norm.hoursPerDay).toBe(24);
    expect(norm.daysPerWeek).toBe(0);
    expect(norm.fanLoadFactor).toBe(1);
  });

  it("строит оценку по системам проекта и помечает условный напор", () => {
    const data = makeTestProjectData();
    const assessment = buildEnergyEfficiency(data);
    expect(assessment.systems.length).toBe(data.summary.systems.length);
    expect(assessment.systems.length).toBeGreaterThan(0);
    expect(assessment.systems.every((s) => s.pressureSource === "default")).toBe(true);
    expect(assessment.missingData.length).toBeGreaterThan(0);
    expect(assessment.annualTotalKwh).toBeGreaterThan(0);
    expect(assessment.checks.every((c) => c.status === "needs_check")).toBe(true);
    expect(assessment.normatives.some((n) => n.includes("требует сверки"))).toBe(true);
    expect(assessment.assumptions.some((a) => a.includes("Нет данных"))).toBe(true);
  });

  it("экран включён в этап «Инженерия», отчёт и Excel содержат результаты", () => {
    const engineering = STAGES.find((s) => s.id === "engineering");
    expect(engineering?.screens.some((s) => s.id === "energy" && s.title === "Энергоэффективность")).toBe(true);

    const data = makeTestProjectData();
    const model = buildReportDocument(data);
    const headings = model.blocks
      .filter((b) => b.kind === "heading")
      .map((b) => (b.kind === "heading" ? b.text : ""));
    expect(headings).toContain("Энергоэффективность и годовое энергопотребление");
    expect(headings).toContain("Проверка целевых показателей энергоэффективности");
    const tables = model.blocks.filter((b) => b.kind === "table");
    expect(tables.some((b) => b.kind === "table" && b.rows.some((r) => r.cells.includes("SFP, кВт/(м³/с)")))).toBe(true);
    expect(
      model.blocks.some(
        (b) =>
          b.kind === "figure" &&
          b.svg !== undefined &&
          b.caption !== undefined &&
          b.caption.includes("по месяцам"),
      ),
    ).toBe(true);
    expect(model.blocks.some((b) => b.kind === "list" && b.items.some((i) => i.includes("требует сверки")))).toBe(true);

    const sheets = buildWorkbookSheets(data);
    const energySheet = sheets.find((s) => s.name === "Энергоэффективность");
    expect(energySheet).toBeDefined();
    const rowsText = (energySheet?.rows ?? []).map((r) => r.map(String).join(" ")).join("\n");
    expect(rowsText).toContain("SFP");
    expect(rowsText).toContain("Годовое потребление электроэнергии");
    expect(rowsText).toContain("Январь");
  });

  it("линейный график по месяцам строится в виде SVG", () => {
    const svg = energyMonthlyChartSvg([
      { label: "Янв", totalKwh: 1000 },
      { label: "Фев", totalKwh: 800 },
      { label: "Мар", totalKwh: 400 },
    ]);
    expect(svg).toContain("<svg");
    expect(svg).toContain("<polyline");
    expect(svg).toContain("Янв");
  });
});
