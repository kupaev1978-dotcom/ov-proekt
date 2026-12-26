import { describe, it, expect } from "vitest";
import type { CalculationRow, DuctNetworkRow } from "../db/db";
import { calcSystemAcoustics } from "../core/acoustics";
import { calcNaturalVentilation } from "../core/naturalVentilation";
import { calcPressurization } from "../core/pressurization";
import { calcSmoke } from "../core/smoke";
import { defaultAcousticInput } from "../domain/acousticsData";
import { generateNetworkFromSystem } from "../domain/ductNetwork";
import { defaultNaturalInput } from "../domain/naturalData";
import { defaultPressInput } from "../domain/pressurizationData";
import { summarizeBuilding } from "../domain/roomCalc";
import { defaultSmokeInput } from "../domain/smokeData";
import { makeTestProjectData } from "../domain/testFixture";
import { buildReportDocument } from "../domain/reportModel";
import type { ProjectData } from "../domain/projectService";
import { loadTestFontBytes } from "../io/testFont";
import { buildReportPdf, reportPdfFileName } from "./reportPdf";

function calcRow(
  id: string,
  kind: string,
  input: unknown,
  payload: Record<string, unknown>,
): CalculationRow {
  return {
    id,
    projectId: "p1",
    kind,
    inputJson: JSON.stringify(input),
    resultJson: JSON.stringify(payload),
    engineVersion: "0.1.0",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeDemoLikeData(): ProjectData {
  const base = makeTestProjectData();
  const floors = base.floors.map((f) => ({ ...f, planImage: "data:image/png;base64,AAAA" }));
  const summary = summarizeBuilding(base.rooms, floors, base.climate);
  const sys = summary.systems[0];
  let networks: DuctNetworkRow[] = [];
  if (sys && (sys.kind === "supply" || sys.kind === "exhaust")) {
    const sections = generateNetworkFromSystem(summary, sys.code, sys.kind);
    if (sections.length > 0) {
      networks = [
        {
          id: "net1",
          projectId: "p1",
          systemCode: sys.code,
          systemKind: sys.kind,
          sections,
          equipmentLossPa: 150,
          reservePercent: 10,
          maxMismatchPercent: 10,
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ];
    }
  }
  const smokeInput = defaultSmokeInput("room", "ДУ1");
  const smokeRes = calcSmoke(smokeInput);
  const pressInput = defaultPressInput("stairwell", "ПД1");
  const pressRes = calcPressurization(pressInput);
  const acousticsInput = defaultAcousticInput(sys?.code ?? "П1", "Акустический расчёт");
  const acousticsRes = calcSystemAcoustics(acousticsInput);
  const naturalInput = { ...defaultNaturalInput("ЕВ1", "Естественная вентиляция"), requiredFlowM3h: 300 };
  const naturalRes = calcNaturalVentilation(naturalInput);

  return {
    ...base,
    floors,
    summary,
    networks,
    smokeCalcs:
      smokeRes.ok && smokeRes.value
        ? [calcRow("smoke1", "smoke", smokeInput, { result: smokeRes.value, selectedFan: null, fanAlternatives: [] })]
        : [],
    pressCalcs:
      pressRes.ok && pressRes.value
        ? [calcRow("press1", "pressurization", pressInput, { result: pressRes.value, selectedFan: null, fanAlternatives: [] })]
        : [],
    acousticsCalcs:
      acousticsRes.ok && acousticsRes.value
        ? [
            calcRow("ac1", "acoustics", acousticsInput, {
              result: acousticsRes.value,
              selectedSilencer: null,
              silencerAlternatives: [],
            }),
          ]
        : [],
    naturalCalcs:
      naturalRes.ok && naturalRes.value
        ? [calcRow("nat1", "natural", naturalInput, { result: naturalRes.value })]
        : [],
  };
}

function pdfText(bytes: Uint8Array): string {
  return new TextDecoder("latin1").decode(bytes);
}

describe("PDF отчёта A4", () => {
  it("модель отчёта содержит 16 разделов и векторные графики", () => {
    const data = makeDemoLikeData();
    const model = buildReportDocument(data);
    expect(model.toc).toHaveLength(16);
    expect(model.toc[13]).toBe("14. Журнал проверок проекта");
    expect(model.title.heading).toBe("Отчёт по проекту");
    const headings = model.blocks.filter((b) => b.kind === "heading" && b.level === 1).map((b) => (b.kind === "heading" ? b.text : ""));
    expect(headings[0]).toBe("1. Общие сведения");
    expect(headings[15]).toBe("16. Нормативная база");
    const figures = model.blocks.filter((b) => b.kind === "figure");
    expect(figures.some((f) => f.kind === "figure" && f.svg)).toBe(true);
    expect(figures.some((f) => f.kind === "figure" && f.imageDataUrl)).toBe(true);
    expect(model.blocks.some((b) => b.kind === "table")).toBe(true);
  });

  it("PDF строится для демонстрационного отчёта: много страниц, шрифт, графика, изображение", async () => {
    const data = makeDemoLikeData();
    const bytes = await buildReportPdf(data, {
      fontBytes: loadTestFontBytes(),
      loadImage: async () => ({
        bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
        widthPx: 200,
        heightPx: 120,
        format: "jpeg",
      }),
    });
    const text = pdfText(bytes);
    expect(text.startsWith("%PDF-1.7")).toBe(true);
    expect(text).toContain("/Type /Font /Subtype /Type0");
    expect(text).toContain("/FontFile2");
    expect(text).toContain("/Subtype /Image");
    expect(text).toContain("/Filter /DCTDecode");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const match = text.match(/\/Type \/Pages \/Kids \[[^\]]+\] \/Count (\d+)/);
    expect(match).not.toBeNull();
    const pages = Number(match?.[1] ?? "0");
    expect(pages).toBeGreaterThanOrEqual(5);
    expect(bytes.byteLength).toBeGreaterThan(150000);
  });

  it("имя PDF-файла безопасно и оканчивается на report.pdf", () => {
    const name = reportPdfFileName("ЖК «Северный», корпус 2");
    expect(name.startsWith("ov-proekt-")).toBe(true);
    expect(name.endsWith("-report.pdf")).toBe(true);
    expect(name.includes(" ")).toBe(false);
  });
});
