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
import type { ProjectData } from "../domain/projectService";
import { loadTestFontBytes } from "./testFont";
import { loadTestIccProfileBytes } from "./testIcc";
import { validatePdfA2b } from "./pdfA";
import { buildReportPdfA, reportPdfAFileName, reportPdfFileName } from "../report/reportPdf";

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
    project: {
      ...base.project,
      customer: "ООО «Заказчик»",
      executor: "ООО «Проектировщик»",
      docForm: {
        organization: "ООО «Проектировщик»",
        docCode: "ОВ-01-2026",
        stage: "П",
        sheet: "1",
        totalSheets: "4",
        objectName: "ЖК «Тестовый»",
        signatories: [
          { role: "Разработал", name: "Иванов И.И." },
          { role: "Проверил", name: "Петров П.П." },
        ],
      },
    },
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

describe("PDF/A-2b для экспертизы", () => {
  it("демо-отчёт формируется в PDF/A-2b и проходит проверку соответствия", async () => {
    const data = makeDemoLikeData();
    const fontBytes = loadTestFontBytes();
    const iccProfileBytes = loadTestIccProfileBytes();
    const result = await buildReportPdfA(data, {
      fontBytes,
      iccProfileBytes,
      loadImage: async () => ({
        bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
        widthPx: 200,
        heightPx: 120,
        format: "jpeg",
      }),
    });

    expect(result.fileName).toBe(reportPdfAFileName(data.project.name));
    expect(result.fileName.endsWith("-report-pdfa2b.pdf")).toBe(true);
    expect(result.fileName).not.toBe(reportPdfFileName(data.project.name));
    expect(result.validation.conforms).toBe(true);
    expect(result.validation.checks.filter((c) => c.status !== "ok")).toEqual([]);
    expect(result.validation.limitations.length).toBeGreaterThan(0);
    expect(result.validation.limitations.join(" ")).toContain("PDF/A-2a");

    const byId = new Map(result.validation.checks.map((c) => [c.id, c]));
    for (const id of [
      "header",
      "trailer-id",
      "catalog",
      "xmp",
      "info",
      "output-intent",
      "no-forbidden",
      "fonts",
      "bookmarks",
      "pages",
      "stamp",
      "signatures",
    ]) {
      expect(byId.get(id)?.status, `проверка ${id}`).toBe("ok");
    }
    expect(byId.get("xmp")?.detail).toContain("pdfaid:part=2");
    expect(byId.get("output-intent")?.detail).toContain("sRGB2014.icc");
    expect(byId.get("fonts")?.detail).toContain("глифов");
    expect(byId.get("bookmarks")?.detail).toContain("Закладок: 16");
    expect(byId.get("stamp")?.detail).toContain("Штамп");

    const text = pdfText(result.bytes);
    expect(text.startsWith("%PDF-1.7")).toBe(true);
    expect(text).toContain("<pdfaid:part>2</pdfaid:part>");
    expect(text).toContain("<pdfaid:conformance>B</pdfaid:conformance>");
    expect(text).toContain("/OutputIntents");
    expect(text).toContain("/GTS_PDFA1");
    expect(text).toContain("/Type /Metadata");
    expect(text).toContain("/Type /Outlines");
    expect(text).toContain("/ID [<");
    expect(text).toContain("OVPROJ+DejaVuSans");
    expect(text).toContain("/CIDToGIDMap /Identity");
    expect(text).toContain("/CIDSet");
    expect(text).toContain("/FontFile2");
    expect(text).toContain("/ToUnicode");
    expect(text).not.toContain("/Encrypt");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);

    // Внешняя проверка с исходным шрифтом подтверждает подмножество и соответствие ICC-профиля.
    const direct = await validatePdfA2b(result.bytes, {
      originalFontBytes: fontBytes,
      iccProfileBytes,
      minBookmarks: 16,
    });
    expect(direct.conforms).toBe(true);
    expect(direct.checks.find((c) => c.id === "fonts")?.detail).toContain("из");
    expect(direct.summary).toContain("Соответствует");
  });

  it("проверка выявляет повреждённый файл", async () => {
    const result = await validatePdfA2b(new TextEncoder().encode("not a pdf"));
    expect(result.conforms).toBe(false);
    expect(result.checks.some((c) => c.id === "structure" && c.status === "fail")).toBe(true);
    expect(result.summary).toContain("Не соответствует");
  });
});
