import { describe, it, expect } from "vitest";
import type { CalculationRow, DuctNetworkRow, SelectionRow } from "../db/db";
import { buildActValues, type SavedAct } from "../domain/acts";
import { generateNetworkFromSystem } from "../domain/ductNetwork";
import { buildProjectJournal } from "../domain/projectJournal";
import { journalTopicKey } from "../domain/bcfSettings";
import type { ProjectData } from "../domain/projectService";
import { sha256Bytes } from "../domain/projectSnapshot";
import type { ReportSectionId } from "../domain/reportSections";
import { makeArrayBuffer, makeTestProjectData } from "../domain/testFixture";
import { loadTestFontBytes } from "./testFont";
import { loadTestIccProfileBytes } from "./testIcc";
import { loadTestVorSchemaBundle } from "./testVorXsd";
import {
  buildReleaseArchive,
  buildReleaseArchivePlan,
  RELEASE_ARCHIVE_PATHS,
  releaseArchiveFileName,
} from "./releaseArchive";
import { readZipFiles } from "./zip";

const NOW = new Date("2026-12-27T10:00:00Z");
const decoder = new TextDecoder();
const latin1 = new TextDecoder("latin1");

function makeReleaseData(): ProjectData {
  const base = makeTestProjectData();
  const sys = base.summary.systems.find((s) => s.kind === "supply") ?? base.summary.systems[0];
  let networks: DuctNetworkRow[] = [];
  if (sys && (sys.kind === "supply" || sys.kind === "exhaust")) {
    const sections = generateNetworkFromSystem(base.summary, sys.code, sys.kind);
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
  const fanSelection: SelectionRow = {
    id: "sel1",
    projectId: "p1",
    kind: "fan",
    systemCode: sys?.code ?? "П1",
    createdAt: "2026-01-01T00:00:00.000Z",
    payloadJson: JSON.stringify({
      kind: "fan",
      systemCode: sys?.code ?? "П1",
      selected: { ok: true, issues: [], warnings: [], fan: { model: "TEST-FAN", brand: "TestBrand" } },
    }),
  };
  const withDoc: ProjectData = {
    ...base,
    project: {
      ...base.project,
      name: "Архивный проект",
      city: "Москва",
      customer: "ООО «Заказчик»",
      executor: "ООО «Проектировщик»",
      docForm: {
        organization: "ООО «Проектировщик»",
        docCode: "ОВ-01-2026",
        objectName: "ЖК «Тестовый»",
        vorConstructionSite: "ЖК «Тестовый», корпус 1",
        vorReason: "Проектная документация. Раздел «Отопление, вентиляция и кондиционирование воздуха»",
        vorBaseFile: "OV-01-2026-report.pdf",
        vorBasePages: "1 2",
        signatories: [
          { role: "Разработал", name: "Иванов И.И.", position: "Инженер-проектировщик" },
          { role: "Проверил", name: "Петров П.П.", position: "Главный инженер проекта" },
        ],
      },
    },
    networks,
    selections: [fanSelection],
  };
  const act: SavedAct = {
    id: "act1",
    formId: "ventAcceptance",
    title: "Акт приёмки вентиляционной системы",
    createdAt: "2026-12-27T10:00:00.000Z",
    updatedAt: "2026-12-27T10:00:00.000Z",
    values: buildActValues(withDoc, "ventAcceptance", { now: NOW }),
  };
  return { ...withDoc, project: { ...withDoc.project, acts: [act] } };
}

const pdfOptions = () => ({
  fontBytes: loadTestFontBytes(),
  iccProfileBytes: loadTestIccProfileBytes(),
  loadImage: async () => ({
    bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    widthPx: 200,
    heightPx: 120,
    format: "jpeg" as const,
  }),
});

const svgOptions = () => ({
  svgToPng: async () => ({
    png: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    widthPx: 200,
    heightPx: 100,
  }),
});

describe("единый архив выпуска проекта", () => {
  it("план архива проверяет комплектность по журналу и показывает состав", () => {
    const data = makeReleaseData();
    const journal = buildProjectJournal(data);
    const plan = buildReleaseArchivePlan(data, { journal, now: NOW, version: "3.01" });

    expect(plan.format).toBe("ov-proekt-release");
    expect(plan.fileName).toBe(releaseArchiveFileName(data.project.name));
    expect(plan.fileName.endsWith("-release.zip")).toBe(true);
    expect(plan.completeness.errorCount).toBe(journal.errorCount);
    expect(plan.completeness.warnCount).toBe(journal.warnCount);
    expect(plan.completeness.okCount).toBe(journal.okCount);
    expect(plan.completeness.ready).toBe(journal.ready);
    expect(plan.vorXml.formErrors).toEqual([]);
    expect(plan.vorXml.ready).toBe(true);
    expect(plan.canBuild).toBe(true);

    const paths = plan.items.map((item) => item.path);
    for (const expected of [
      RELEASE_ARCHIVE_PATHS.reportPdf,
      RELEASE_ARCHIVE_PATHS.reportPdfa,
      RELEASE_ARCHIVE_PATHS.reportDocx,
      RELEASE_ARCHIVE_PATHS.reportXlsx,
      RELEASE_ARCHIVE_PATHS.specXlsx,
      RELEASE_ARCHIVE_PATHS.vorXml,
      RELEASE_ARCHIVE_PATHS.ifc,
      RELEASE_ARCHIVE_PATHS.dxf,
      RELEASE_ARCHIVE_PATHS.projectJson,
      RELEASE_ARCHIVE_PATHS.manifest,
    ]) {
      expect(paths).toContain(expected);
    }
    expect(paths.some((path) => path.startsWith("acts/") && path.endsWith(".docx"))).toBe(true);
    expect(paths.some((path) => path.startsWith("acts/") && path.endsWith(".xlsx"))).toBe(true);
  });

  it("отражает ошибки журнала в предварительной проверке", () => {
    const data = makeReleaseData();
    const broken: CalculationRow = {
      id: "bad-smoke",
      projectId: "p1",
      kind: "smoke",
      inputJson: JSON.stringify({ systemCode: "ДУ1" }),
      resultJson: "not-json",
      engineVersion: "0.1.0",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const plan = buildReleaseArchivePlan({ ...data, smokeCalcs: [broken] }, { now: NOW, version: "3.01" });
    expect(plan.completeness.ready).toBe(false);
    expect(plan.completeness.errorCount).toBeGreaterThan(0);
    expect(plan.completeness.errors.some((e) => e.includes("Сохранённый расчёт"))).toBe(true);
  });

  it("без сохранённых актов показывает предупреждение и не блокирует сборку", () => {
    const data = makeReleaseData();
    const plan = buildReleaseArchivePlan(
      { ...data, project: { ...data.project, acts: [] } },
      { now: NOW, version: "3.01" },
    );
    const actsItem = plan.items.find((item) => item.id === "acts-none");
    expect(actsItem?.status).toBe("warning");
    expect(actsItem?.note).toContain("Сохранённых актов нет");
    expect(plan.canBuild).toBe(true);
  });

  it("закрытые замечания не мешают готовности архива и фиксируются в его комплектности", () => {
    const data = makeReleaseData();
    const journal = buildProjectJournal(data);
    const issues = journal.items.filter((item) => item.status === "error" || item.status === "warn");
    expect(issues.length).toBeGreaterThan(0);
    const remarks = issues.map((item) => ({
      journalKey: journalTopicKey(item),
      status: "accepted" as const,
      assignee: "Петров П.П.",
      dueDate: "2026-02-01",
      createdAt: "2026-01-10T00:00:00.000Z",
      updatedAt: "2026-01-11T00:00:00.000Z",
    }));
    const tracked: ProjectData = {
      ...data,
      project: { ...data.project, journal: { remarks } },
    };
    const trackedJournal = buildProjectJournal(tracked);
    expect(trackedJournal.ready).toBe(true);
    expect(trackedJournal.openErrorCount).toBe(0);
    const plan = buildReleaseArchivePlan(tracked, { now: NOW, version: "3.01" });
    expect(plan.completeness.ready).toBe(true);
    expect(plan.completeness.openErrorCount).toBe(0);
    expect(plan.completeness.openWarnCount).toBe(0);
    expect(plan.completeness.closedCount).toBeGreaterThanOrEqual(issues.length);
    expect(plan.completeness.errorCount).toBe(trackedJournal.errorCount);
    expect(plan.completeness.releaseMessage).toContain("закрытых замечаний");
  });

  it("пустая ВОР блокирует сборку с понятной причиной", async () => {
    const data = makeReleaseData();
    const noVor = { ...data, networks: [], selections: [] };
    const plan = buildReleaseArchivePlan(noVor, { now: NOW, version: "3.01" });
    expect(plan.canBuild).toBe(false);
    expect(plan.blockers.join(" ")).toContain("Ведомость объёмов работ пуста");
    await expect(
      buildReleaseArchive(noVor, {
        now: NOW,
        version: "3.01",
        vorSchema: loadTestVorSchemaBundle("3.01"),
        pdf: pdfOptions(),
        ...svgOptions(),
      }),
    ).rejects.toThrow(/ВОР/);
  });

  it("собирает ZIP со всеми результатами выпуска, manifest.json и проверенными SHA-256", async () => {
    const data = makeReleaseData();
    const result = await buildReleaseArchive(data, {
      now: NOW,
      version: "3.01",
      vorSchema: loadTestVorSchemaBundle("3.01"),
      pdf: pdfOptions(),
      ...svgOptions(),
    });

    expect(result.fileName.endsWith("-release.zip")).toBe(true);
    expect(result.fileCount).toBe(result.manifest.files.length + 1);
    expect(result.manifest.format).toBe("ov-proekt-release");
    expect(result.manifest.formatVersion).toBe(1);
    expect(result.manifest.exportedAt).toBe(NOW.toISOString());
    expect(result.manifest.project.name).toBe(data.project.name);
    expect(result.manifest.completeness.errorCount).toBe(result.plan.completeness.errorCount);
    expect(result.manifest.vorXml.xsdValid).toBe(true);
    expect(result.manifest.vorXml.workCount).toBeGreaterThan(0);

    const entries = await readZipFiles(makeArrayBuffer(result.bytes));
    expect(entries.size).toBe(result.fileCount);
    expect(entries.has(RELEASE_ARCHIVE_PATHS.manifest)).toBe(true);

    const manifestEntry = entries.get(RELEASE_ARCHIVE_PATHS.manifest);
    expect(manifestEntry).toBeDefined();
    const parsedManifest = JSON.parse(decoder.decode(manifestEntry)) as typeof result.manifest;
    expect(parsedManifest.files).toEqual(result.manifest.files);

    const manifestPaths = new Set<string>();
    for (const file of result.manifest.files) {
      manifestPaths.add(file.path);
      const bytes = entries.get(file.path);
      expect(bytes, `файл ${file.path}`).toBeDefined();
      expect(bytes!.byteLength).toBe(file.bytes);
      expect(await sha256Bytes(bytes!)).toBe(file.sha256);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(file.bytes).toBeGreaterThan(0);
    }
    for (const expected of [
      RELEASE_ARCHIVE_PATHS.reportPdf,
      RELEASE_ARCHIVE_PATHS.reportPdfa,
      RELEASE_ARCHIVE_PATHS.reportDocx,
      RELEASE_ARCHIVE_PATHS.reportXlsx,
      RELEASE_ARCHIVE_PATHS.specXlsx,
      RELEASE_ARCHIVE_PATHS.vorXml,
      RELEASE_ARCHIVE_PATHS.ifc,
      RELEASE_ARCHIVE_PATHS.dxf,
      RELEASE_ARCHIVE_PATHS.projectJson,
    ]) {
      expect(manifestPaths.has(expected)).toBe(true);
    }
    expect([...manifestPaths].some((path) => path.startsWith("acts/") && path.endsWith(".docx"))).toBe(true);
    expect([...manifestPaths].some((path) => path.startsWith("acts/") && path.endsWith(".xlsx"))).toBe(true);
    expect(manifestPaths.has(RELEASE_ARCHIVE_PATHS.manifest)).toBe(false);

    const pdf = entries.get(RELEASE_ARCHIVE_PATHS.reportPdf)!;
    expect(latin1.decode(pdf.slice(0, 8))).toBe("%PDF-1.7");
    const pdfa = entries.get(RELEASE_ARCHIVE_PATHS.reportPdfa)!;
    expect(latin1.decode(pdfa)).toContain("<pdfaid:part>2</pdfaid:part>");
    expect(latin1.decode(pdfa)).toContain("<pdfaid:conformance>B</pdfaid:conformance>");

    const docxBytes = entries.get(RELEASE_ARCHIVE_PATHS.reportDocx)!;
    expect(docxBytes[0]).toBe(0x50);
    expect(docxBytes[1]).toBe(0x4b);
    const docxEntries = await readZipFiles(makeArrayBuffer(docxBytes));
    expect(docxEntries.has("word/document.xml")).toBe(true);
    expect(decoder.decode(docxEntries.get("word/document.xml"))).toContain("Сводная ведомость материалов");
    expect([...docxEntries.keys()].some((name) => name.startsWith("word/media/"))).toBe(true);

    const xlsxBytes = entries.get(RELEASE_ARCHIVE_PATHS.reportXlsx)!;
    expect(xlsxBytes[0]).toBe(0x50);
    expect(xlsxBytes[1]).toBe(0x4b);
    const reportXlsxEntries = await readZipFiles(makeArrayBuffer(xlsxBytes));
    expect(decoder.decode(reportXlsxEntries.get("xl/workbook.xml"))).toContain("Ведомость материалов");
    const specXlsx = entries.get(RELEASE_ARCHIVE_PATHS.specXlsx)!;
    expect(specXlsx[0]).toBe(0x50);
    expect(specXlsx[1]).toBe(0x4b);
    const specXlsxEntries = await readZipFiles(makeArrayBuffer(specXlsx));
    expect(decoder.decode(specXlsxEntries.get("xl/workbook.xml"))).toContain("Ведомость материалов");

    const vorXml = decoder.decode(entries.get(RELEASE_ARCHIVE_PATHS.vorXml));
    expect(vorXml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(vorXml).toContain("<Construction");
    expect(vorXml).toContain("<ObjectName>ЖК «Тестовый»</ObjectName>");

    const ifc = decoder.decode(entries.get(RELEASE_ARCHIVE_PATHS.ifc));
    expect(ifc).toContain("ISO-10303-21;");
    const dxf = latin1.decode(entries.get(RELEASE_ARCHIVE_PATHS.dxf));
    expect(dxf).toContain("AC1009");
    expect(dxf).toContain("ROOMS");

    const projectJson = JSON.parse(decoder.decode(entries.get(RELEASE_ARCHIVE_PATHS.projectJson))) as {
      format: string;
      snapshot: { project: { name: string; acts?: SavedAct[] } };
    };
    expect(projectJson.format).toBe("ov-proekt-project");
    expect(projectJson.snapshot.project.name).toBe(data.project.name);
    expect(projectJson.snapshot.project.acts).toHaveLength(1);
  });

  it("учитывает выбранный состав разделов отчёта в Word и Excel архива", async () => {
    const base = makeReleaseData();
    const sections: ReportSectionId[] = ["smoke"];
    const data: ProjectData = {
      ...base,
      project: { ...base.project, reportSections: sections },
    };
    const result = await buildReleaseArchive(data, {
      now: NOW,
      version: "3.01",
      vorSchema: loadTestVorSchemaBundle("3.01"),
      pdf: pdfOptions(),
      ...svgOptions(),
    });
    const entries = await readZipFiles(makeArrayBuffer(result.bytes));

    const docxEntries = await readZipFiles(
      makeArrayBuffer(entries.get(RELEASE_ARCHIVE_PATHS.reportDocx)!),
    );
    const documentXml = decoder.decode(docxEntries.get("word/document.xml"));
    expect(documentXml).toContain("4. Дымоудаление");
    expect(documentXml).not.toContain("Тепловлажностные нагрузки");
    expect(documentXml).not.toContain("16. Нормативная база");

    const xlsxEntries = await readZipFiles(
      makeArrayBuffer(entries.get(RELEASE_ARCHIVE_PATHS.reportXlsx)!),
    );
    const workbookXml = decoder.decode(xlsxEntries.get("xl/workbook.xml"));
    expect(workbookXml).toContain("Сводка");
    expect(workbookXml).toContain("Спецификация");
    expect(workbookXml).not.toContain("Нагрузки");
    expect(workbookXml).not.toContain("Энергоэффективность");
  });
});
