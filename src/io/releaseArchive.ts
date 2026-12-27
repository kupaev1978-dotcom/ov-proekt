/**
 * Единый архив выпуска проекта: один ZIP с текущими результатами выпуска —
 * отчётом PDF и PDF/A-2b, отчётом Word и Excel, спецификацией и ВОР (XLSX и XML),
 * сохранёнными актами (Word и Excel), IFC, DXF, резервной копией проекта JSON
 * и manifest.json со списком файлов, размерами и контрольными суммами SHA-256.
 *
 * Перед сборкой выполняется проверка комплектности по журналу проекта и
 * реквизитов ВОР XML (план состава архива). Все генераторы — собственные,
 * офлайн, без внешних библиотек.
 */

import { ENGINE_VERSION } from "../core/result";
import {
  actDocxBytes,
  actFileName,
  actXlsxBytes,
  getActForm,
  savedActLabel,
  type ActFormDef,
  type SavedAct,
} from "../domain/acts";
import { parseAcousticsCalc } from "../domain/acousticsData";
import { buildMaterialStatement } from "../domain/materials";
import type { ProjectData } from "../domain/projectService";
import { buildSpecSheets, buildWorkbookSheets } from "../domain/projectExport";
import { buildProjectDocBlocks } from "../domain/reportDoc";
import {
  buildProjectJournal,
  type ProjectJournal,
} from "../domain/projectJournal";
import { exportProjectJson, sha256Bytes } from "../domain/projectSnapshot";
import { buildSpecification } from "../domain/specification";
import {
  buildVorXmlDocument,
  defaultVorXmlInput,
  splitFio,
  validateVorXmlAgainstXsd,
  validateVorXmlInput,
  vorXmlFileName,
  type VorXmlBuildResult,
} from "../domain/vorXml";
import { acousticSpectrumSvg, floorPlanSvg, floorPlanUnderlaySvg } from "../report/charts";
import {
  buildReportPdf,
  buildReportPdfA,
  type ReportPdfOptions,
} from "../report/reportPdf";
import { svgToPng, type PngImage } from "../report/svgToPng";
import { buildDocx } from "./docx";
import { buildProjectDxf, encodeDxfCp1251 } from "./dxf";
import { exportProjectIfc } from "./ifc";
import {
  loadVorSchemaBundle,
  resolveVorSchemaVersion,
  VOR_SCHEMA_FILE_NAME,
  type VorSchemaBundle,
  type VorSchemaVersion,
} from "./vorXsd";
import { writeXlsx } from "./xlsxWrite";
import { formatXsdIssues } from "./xsd";
import { writeZipStore, type ZipFileInput } from "./zip";

export const RELEASE_ARCHIVE_FORMAT = "ov-proekt-release" as const;
export const RELEASE_ARCHIVE_VERSION = 1;

/** Внутренние пути файлов архива выпуска (фиксированная структура папок). */
export const RELEASE_ARCHIVE_PATHS = {
  reportPdf: "report/report.pdf",
  reportPdfa: "report/report-pdfa2b.pdf",
  reportDocx: "report/report.docx",
  reportXlsx: "report/report.xlsx",
  specXlsx: "specification/specification-vor.xlsx",
  vorXml: "specification/vor.gge",
  ifc: "model/model.ifc",
  dxf: "drawings/plan-networks.dxf",
  projectJson: "project/project.json",
  manifest: "manifest.json",
} as const;

export type ReleaseArchiveGroupId = "report" | "specification" | "acts" | "model" | "project" | "manifest";

const GROUP_TITLES: Record<ReleaseArchiveGroupId, string> = {
  report: "Отчёт",
  specification: "Спецификация и ВОР",
  acts: "Акты",
  model: "Модель и чертежи",
  project: "Резервная копия",
  manifest: "Манифест",
};

export type ReleaseArchivePlanStatus = "ready" | "warning" | "blocked";

export interface ReleaseArchivePlanItem {
  id: string;
  group: ReleaseArchiveGroupId;
  groupTitle: string;
  title: string;
  path: string;
  status: ReleaseArchivePlanStatus;
  note?: string;
}

export interface ReleaseArchiveCompleteness {
  ready: boolean;
  okCount: number;
  warnCount: number;
  errorCount: number;
  openWarnCount: number;
  openErrorCount: number;
  closedCount: number;
  releaseMessage: string;
  errors: string[];
  warnings: string[];
}

export interface ReleaseArchiveVorPlan {
  version: VorSchemaVersion;
  path: string;
  fileName: string;
  formErrors: string[];
  blockers: string[];
  ready: boolean;
}

export interface ReleaseArchivePlan {
  fileName: string;
  format: typeof RELEASE_ARCHIVE_FORMAT;
  formatVersion: number;
  items: ReleaseArchivePlanItem[];
  completeness: ReleaseArchiveCompleteness;
  vorXml: ReleaseArchiveVorPlan;
  canBuild: boolean;
  blockers: string[];
}

export interface ReleaseArchivePlanOptions {
  journal?: ProjectJournal;
  now?: Date;
  version?: VorSchemaVersion;
}

export interface ReleaseArchiveManifestFile {
  path: string;
  category: string;
  title: string;
  bytes: number;
  sha256: string;
}

export interface ReleaseArchiveManifest {
  format: typeof RELEASE_ARCHIVE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  engineVersion: string;
  project: { id: string; name: string };
  completeness: {
    ready: boolean;
    okCount: number;
    warnCount: number;
    errorCount: number;
    openWarnCount: number;
    openErrorCount: number;
    closedCount: number;
    releaseMessage: string;
  };
  vorXml: {
    path: string;
    fileName: string;
    version: VorSchemaVersion;
    workCount: number;
    sectionCount: number;
    fileCount: number;
    xsdValid: boolean;
  };
  pdfa: { conforms: boolean; summary: string };
  files: ReleaseArchiveManifestFile[];
  warnings: string[];
}

export interface ReleaseArchiveOptions {
  now?: Date;
  version?: VorSchemaVersion;
  /** Параметры генераторов PDF (шрифт, ICC-профиль, загрузчик изображений) — для тестов. */
  pdf?: ReportPdfOptions;
  /** Готовая XSD-схема ВОР (для тестов и повторного использования). */
  vorSchema?: VorSchemaBundle | string;
  /** Растеризация SVG в PNG (для тестов; по умолчанию — браузерный canvas). */
  svgToPng?: (svg: string, maxWidth?: number) => Promise<PngImage>;
  /** Детерминированный GUID документа ВОР для схемы 5.01. */
  documentGuid?: string;
}

export interface ReleaseArchiveResult {
  fileName: string;
  bytes: Uint8Array;
  manifest: ReleaseArchiveManifest;
  fileCount: number;
  totalBytes: number;
  warnings: string[];
  plan: ReleaseArchivePlan;
}

interface PlannedActFile {
  path: string;
  title: string;
  act: SavedAct;
  form: ActFormDef;
  kind: "docx" | "xlsx";
}

interface PlannedActFiles {
  files: PlannedActFile[];
  unknown: SavedAct[];
}

function slugify(name: string): string {
  const base = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "project";
}

export function releaseArchiveFileName(projectName: string): string {
  return `ov-proekt-${slugify(projectName)}-release.zip`;
}

function planActFiles(projectActs: SavedAct[]): PlannedActFiles {
  const files: PlannedActFile[] = [];
  const unknown: SavedAct[] = [];
  projectActs.forEach((act, index) => {
    const form = getActForm(act.formId);
    if (!form) {
      unknown.push(act);
      return;
    }
    const prefix = String(index + 1).padStart(2, "0");
    const label = savedActLabel(act, form);
    files.push({
      path: `acts/${prefix}-${actFileName(act, form, "docx")}`,
      title: `${label} — Word`,
      act,
      form,
      kind: "docx",
    });
    files.push({
      path: `acts/${prefix}-${actFileName(act, form, "xlsx")}`,
      title: `${label} — Excel`,
      act,
      form,
      kind: "xlsx",
    });
  });
  return { files, unknown };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * План архива выпуска и предварительная проверка: комплектность по журналу
 * проекта, реквизиты ВОР XML и перечень будущих файлов. Ничего не собирает.
 */
export function buildReleaseArchivePlan(
  data: ProjectData,
  opts: ReleaseArchivePlanOptions = {},
): ReleaseArchivePlan {
  const now = opts.now ?? new Date();
  const version = opts.version ?? resolveVorSchemaVersion(now);
  const journal = opts.journal ?? buildProjectJournal(data);
  const errors = journal.items
    .filter((item) => item.status === "error")
    .map((item) => `${item.groupTitle} — ${item.title}: ${item.message}`);
  const warnings = journal.items
    .filter((item) => item.status === "warn")
    .map((item) => `${item.groupTitle} — ${item.title}: ${item.message}`);
  const completeness: ReleaseArchiveCompleteness = {
    ready: journal.ready,
    okCount: journal.okCount,
    warnCount: journal.warnCount,
    errorCount: journal.errorCount,
    openWarnCount: journal.openWarnCount,
    openErrorCount: journal.openErrorCount,
    closedCount: journal.closedCount,
    releaseMessage: journal.releaseMessage,
    errors,
    warnings,
  };

  const spec = buildSpecification(data);
  const vorInput = defaultVorXmlInput(data);
  const formErrors = validateVorXmlInput(data, vorInput, { version });
  const vorBlockers: string[] = [];
  if (spec.vor.length === 0) {
    vorBlockers.push(
      "Ведомость объёмов работ пуста: нет строк для выгрузки ВОР XML (выполните подборы оборудования или создайте сети).",
    );
  }
  if (version === "5.01") {
    if (splitFio(vorInput.composer.name) === null) {
      vorBlockers.push("Для схемы 5.01 ФИО составителя должно содержать фамилию и имя.");
    }
    if (splitFio(vorInput.verifier.name) === null) {
      vorBlockers.push("Для схемы 5.01 ФИО проверяющего должно содержать фамилию и имя.");
    }
    if (!/^[0-9A-Fa-f]{32}$/.test(vorInput.baseFileMd5.trim())) {
      vorBlockers.push("Для схемы 5.01 укажите контрольную сумму MD5 файла обоснований (32 шестнадцатеричных символа).");
    }
  }
  const uniqueVorBlockers = [...new Set(vorBlockers)];
  const blockers = [...uniqueVorBlockers];

  const items: ReleaseArchivePlanItem[] = [];
  const addItem = (
    id: string,
    group: ReleaseArchiveGroupId,
    title: string,
    path: string,
    status: ReleaseArchivePlanStatus = "ready",
    note?: string,
  ) => {
    items.push({ id, group, groupTitle: GROUP_TITLES[group], title, path, status, note });
  };

  addItem("report-pdf", "report", "Отчёт PDF (A4)", RELEASE_ARCHIVE_PATHS.reportPdf, "ready", "Собственный офлайн-генератор, шрифт DejaVu Sans.");
  addItem("report-pdfa", "report", "Отчёт PDF/A-2b для экспертизы", RELEASE_ARCHIVE_PATHS.reportPdfa, "ready", "XMP, ICC-профиль sRGB, закладки, штамп и подписи.");
  addItem("report-docx", "report", "Отчёт Word (.docx)", RELEASE_ARCHIVE_PATHS.reportDocx, "ready", "Полный отчёт по разделам с графическими материалами и сводной ведомостью материалов.");
  addItem("report-xlsx", "report", "Книга Excel (.xlsx)", RELEASE_ARCHIVE_PATHS.reportXlsx, "ready", "Листы по разделам проекта, спецификация, ВОР и сводная ведомость материалов.");
  addItem("spec-xlsx", "specification", "Спецификация и ВОР (.xlsx)", RELEASE_ARCHIVE_PATHS.specXlsx, "ready", "Спецификация, ВОР и сводная ведомость материалов.");

  const vorStatus: ReleaseArchivePlanStatus =
    uniqueVorBlockers.length > 0 ? "blocked" : formErrors.length > 0 ? "warning" : "ready";
  addItem(
    "vor-xml",
    "specification",
    `ВОР в XML (.gge), схема ${version}`,
    RELEASE_ARCHIVE_PATHS.vorXml,
    vorStatus,
    formErrors.length > 0
      ? `Замечания к реквизитам: ${formErrors.join(" ")}`
      : `Файл ${vorXmlFileName(data.project.name)}`,
  );

  const acts = planActFiles(data.project.acts ?? []);
  if (acts.files.length === 0 && acts.unknown.length === 0) {
    addItem(
      "acts-none",
      "acts",
      "Сохранённые акты (Word и Excel)",
      "acts/",
      "warning",
      "Сохранённых актов нет — файлы актов в архив не войдут.",
    );
  } else {
    for (const file of acts.files) {
      addItem(`act-${file.path}`, "acts", file.title, file.path, "ready");
    }
    for (const act of acts.unknown) {
      addItem(
        `act-unknown-${act.id}`,
        "acts",
        `Акт «${act.title || act.formId}»`,
        `acts/${slugify(act.title || act.formId)}`,
        "warning",
        `Неизвестная форма акта: ${act.formId} — файл пропущен.`,
      );
    }
  }

  addItem("ifc", "model", "Модель IFC4", RELEASE_ARCHIVE_PATHS.ifc, "ready", "Помещения, сети, фасонные части, оборудование и системы.");
  addItem("dxf", "model", "Чертёж DXF (планы и сети)", RELEASE_ARCHIVE_PATHS.dxf, "ready", "ASCII R12, единицы — мм, кодировка CP1251.");
  addItem("project-json", "project", "Резервная копия проекта (JSON)", RELEASE_ARCHIVE_PATHS.projectJson, "ready", "Полный снимок проекта с контрольной суммой SHA-256.");
  addItem("manifest", "manifest", "Манифест архива", RELEASE_ARCHIVE_PATHS.manifest, "ready", "Перечень всех остальных файлов архива, размеры и SHA-256.");

  return {
    fileName: releaseArchiveFileName(data.project.name),
    format: RELEASE_ARCHIVE_FORMAT,
    formatVersion: RELEASE_ARCHIVE_VERSION,
    items,
    completeness,
    vorXml: {
      version,
      path: RELEASE_ARCHIVE_PATHS.vorXml,
      fileName: vorXmlFileName(data.project.name),
      formErrors,
      blockers: uniqueVorBlockers,
      ready: formErrors.length === 0 && uniqueVorBlockers.length === 0,
    },
    canBuild: blockers.length === 0,
    blockers,
  };
}

function normalizeVorSchema(
  schema: VorSchemaBundle | string | undefined,
): VorSchemaBundle | undefined {
  if (!schema) return undefined;
  if (typeof schema !== "string") return schema;
  return {
    version: "3.01",
    fileName: VOR_SCHEMA_FILE_NAME,
    texts: [schema],
  };
}

async function buildReportDocxBytes(
  data: ProjectData,
  rasterize: (svg: string, maxWidth?: number) => Promise<PngImage>,
  warnings: string[],
): Promise<Uint8Array> {
  const images: { png: Uint8Array; widthPx: number; heightPx: number; caption?: string }[] = [];
  const addSvg = async (svg: string, caption: string) => {
    try {
      const png = await rasterize(svg, 900);
      images.push({ ...png, caption });
    } catch (e) {
      warnings.push(`Word: изображение «${caption}» не вставлено — ${errorText(e)}`);
    }
  };
  for (const row of data.acousticsCalcs) {
    const parsed = parseAcousticsCalc(row);
    if (parsed) {
      await addSvg(
        acousticSpectrumSvg(parsed.result),
        `Октавный спектр — ${parsed.input.systemCode || "СП"} ${parsed.input.name || ""}`.trim(),
      );
    }
  }
  for (const floor of data.floors) {
    const rooms = data.rooms.filter((room) => room.floorId === floor.id);
    if (floor.planImage) {
      await addSvg(
        floorPlanUnderlaySvg(floor, rooms),
        `План этажа ${floor.number} ${floor.name ?? ""} — помещения на подложке`.trim(),
      );
    } else if (rooms.length > 0) {
      await addSvg(floorPlanSvg(floor, rooms), `Условная схема помещений — этаж ${floor.number}`);
    }
  }
  return buildDocx(buildProjectDocBlocks(data, { images }));
}

/**
 * Собрать единый ZIP-архив выпуска проекта. Перед сборкой проверяет план:
 * при технической невозможности (например, пустая ВОР) выбрасывает ошибку
 * со списком причин. Комплектность по журналу фиксируется в manifest.json.
 */
export async function buildReleaseArchive(
  data: ProjectData,
  opts: ReleaseArchiveOptions = {},
): Promise<ReleaseArchiveResult> {
  const now = opts.now ?? new Date();
  const version = opts.version ?? resolveVorSchemaVersion(now);
  const plan = buildReleaseArchivePlan(data, { now, version });
  if (!plan.canBuild) {
    throw new Error(`Архив выпуска не сформирован: ${plan.blockers.join(" ")}`);
  }

  const warnings: string[] = [];
  const enc = new TextEncoder();
  const files: { path: string; category: string; title: string; data: Uint8Array }[] = [];
  const add = (path: string, category: string, title: string, bytes: Uint8Array) => {
    files.push({ path, category, title, data: bytes });
  };

  const pdfOpts = opts.pdf ?? {};
  const reportPdf = await buildReportPdf(data, pdfOpts);
  add(RELEASE_ARCHIVE_PATHS.reportPdf, "Отчёт", "Отчёт PDF (A4)", reportPdf);

  const reportPdfa = await buildReportPdfA(data, pdfOpts);
  if (!reportPdfa.validation.conforms) {
    warnings.push(`PDF/A-2b: проверка соответствия не пройдена — ${reportPdfa.validation.summary}`);
  }
  add(RELEASE_ARCHIVE_PATHS.reportPdfa, "Отчёт", "Отчёт PDF/A-2b", reportPdfa.bytes);

  const reportDocx = await buildReportDocxBytes(data, opts.svgToPng ?? svgToPng, warnings);
  add(RELEASE_ARCHIVE_PATHS.reportDocx, "Отчёт", "Отчёт Word (.docx)", reportDocx);

  const reportXlsx = writeXlsx(buildWorkbookSheets(data));
  add(RELEASE_ARCHIVE_PATHS.reportXlsx, "Отчёт", "Книга Excel (.xlsx)", reportXlsx);

  const spec = buildSpecification(data);
  const materials = buildMaterialStatement(data, spec);
  const specXlsx = writeXlsx(buildSpecSheets(spec, materials));
  add(RELEASE_ARCHIVE_PATHS.specXlsx, "Спецификация и ВОР", "Спецификация и ВОР (.xlsx)", specXlsx);

  const vorInput = defaultVorXmlInput(data);
  const vorFormErrors = validateVorXmlInput(data, vorInput, { version });
  for (const err of vorFormErrors) warnings.push(`ВОР XML: ${err}`);
  let builtVor: VorXmlBuildResult;
  try {
    builtVor = buildVorXmlDocument(data, vorInput, {
      now,
      version,
      documentGuid: opts.documentGuid,
    });
  } catch (e) {
    throw new Error(`Не удалось сформировать ВОР XML: ${errorText(e)}`);
  }
  const bundle = normalizeVorSchema(opts.vorSchema) ?? (await loadVorSchemaBundle(version));
  const vorValidation = validateVorXmlAgainstXsd(builtVor.xml, bundle);
  const vorXsdErrors: string[] = [];
  if (vorValidation.schemaVersion && vorValidation.schemaVersion !== version) {
    vorXsdErrors.push(
      `Загружена XSD-схема версии ${vorValidation.schemaVersion}, ожидалась версия ${version}.`,
    );
  }
  if (!vorValidation.valid) vorXsdErrors.push(...formatXsdIssues(vorValidation.issues));
  if (vorXsdErrors.length > 0) {
    throw new Error(`ВОР XML не прошёл проверку по XSD: ${vorXsdErrors.join(" ")}`);
  }
  add(
    RELEASE_ARCHIVE_PATHS.vorXml,
    "Спецификация и ВОР",
    `ВОР в XML (.gge), схема ${builtVor.version}`,
    enc.encode(builtVor.xml),
  );

  const acts = planActFiles(data.project.acts ?? []);
  for (const file of acts.files) {
    const bytes = file.kind === "docx" ? actDocxBytes(file.act, file.form) : actXlsxBytes(file.act, file.form);
    add(file.path, "Акты", file.title, bytes);
  }
  for (const act of acts.unknown) {
    warnings.push(`Акт «${act.title || act.formId}»: неизвестная форма ${act.formId} — пропущен.`);
  }

  const ifc = exportProjectIfc({
    projectName: data.project.name,
    buildingName: data.building.name,
    floors: data.floors,
    rooms: data.rooms,
    networks: data.networks,
  });
  add(RELEASE_ARCHIVE_PATHS.ifc, "Модель и чертежи", "Модель IFC4", enc.encode(ifc));

  const dxf = buildProjectDxf(data);
  add(RELEASE_ARCHIVE_PATHS.dxf, "Модель и чертежи", "Чертёж DXF (планы и сети)", encodeDxfCp1251(dxf));

  const projectBackup = await exportProjectJson(data);
  add(RELEASE_ARCHIVE_PATHS.projectJson, "Резервная копия", "Резервная копия проекта (JSON)", projectBackup.bytes);

  const seen = new Set<string>();
  for (const file of files) {
    if (seen.has(file.path)) throw new Error(`Повторяющийся путь в архиве выпуска: ${file.path}`);
    seen.add(file.path);
  }

  const manifestFiles: ReleaseArchiveManifestFile[] = [];
  for (const file of files) {
    manifestFiles.push({
      path: file.path,
      category: file.category,
      title: file.title,
      bytes: file.data.length,
      sha256: await sha256Bytes(file.data),
    });
  }

  const manifest: ReleaseArchiveManifest = {
    format: RELEASE_ARCHIVE_FORMAT,
    formatVersion: RELEASE_ARCHIVE_VERSION,
    exportedAt: now.toISOString(),
    engineVersion: ENGINE_VERSION,
    project: { id: data.project.id, name: data.project.name },
    completeness: {
      ready: plan.completeness.ready,
      okCount: plan.completeness.okCount,
      warnCount: plan.completeness.warnCount,
      errorCount: plan.completeness.errorCount,
      openWarnCount: plan.completeness.openWarnCount,
      openErrorCount: plan.completeness.openErrorCount,
      closedCount: plan.completeness.closedCount,
      releaseMessage: plan.completeness.releaseMessage,
    },
    vorXml: {
      path: RELEASE_ARCHIVE_PATHS.vorXml,
      fileName: builtVor.fileName,
      version: builtVor.version,
      workCount: builtVor.workCount,
      sectionCount: builtVor.sectionCount,
      fileCount: builtVor.fileCount,
      xsdValid: true,
    },
    pdfa: { conforms: reportPdfa.validation.conforms, summary: reportPdfa.validation.summary },
    files: manifestFiles,
    warnings: [...warnings],
  };

  const manifestBytes = enc.encode(JSON.stringify(manifest, null, 2));
  const zipFiles: ZipFileInput[] = [
    { name: RELEASE_ARCHIVE_PATHS.manifest, data: manifestBytes },
    ...files.map((file) => ({ name: file.path, data: file.data })),
  ];
  const bytes = writeZipStore(zipFiles);
  return {
    fileName: plan.fileName,
    bytes,
    manifest,
    fileCount: zipFiles.length,
    totalBytes: bytes.length,
    warnings,
    plan,
  };
}
