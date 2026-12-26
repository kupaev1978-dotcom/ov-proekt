/**
 * Выгрузка ведомости объёмов работ (ВОР) в XML по действующей схеме Минстроя
 * QuantityTakeoff-3_01.xsd (версия 3.01; действует с 11.01.2025 до 23.03.2027).
 *
 * Сопоставление с XSD:
 * - Construction/Meta/File/Type = «Ведомость объемов работ», Version = 3.01;
 * - ConstructionSite, ObjectName, Num, Reason, Date, ExportDateTime;
 * - Signatures/Composer и Verifier (ФИО и должность);
 * - Files/File (ID=1, имя файла обоснований) и Links/Link (FileID=1,
 *   PageNumber + PageDescription) для каждой строки ВОР;
 * - Sections/Section/Works/Work: Num, Type=работа, Name, Unit, Quantity,
 *   QuantityFormula, Links, Comment.
 */

import { ENGINE_VERSION } from "../core/result";
import { formatRu } from "../core/units";
import { validateXmlAgainstXsd, formatXsdIssues, type XsdValidationResult } from "../io/xsd";
import { VOR_SCHEMA_FILE_NAME, VOR_SCHEMA_VERSION } from "../io/vorXsd";
import { resolveDocForm, VOR_ACCESS_LEVELS, type VorAccessLevel } from "./docForm";
import type { ProjectData } from "./projectService";
import { buildSpecification } from "./specification";

const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";

export const VOR_XML_SCHEMA_INFO = {
  fileName: VOR_SCHEMA_FILE_NAME,
  version: VOR_SCHEMA_VERSION,
  typeName: "Ведомость объемов работ",
  activeSince: "11.01.2025",
  activeUntil: "23.03.2027",
  nextVersionNote: "Версия QuantityTakeoff-5_01 опубликована 23.12.2026 и вступает в силу 23.03.2027; сейчас действует 3.01.",
  sourceUrl: "https://www.minstroyrf.gov.ru/tim/xml-skhemy/vedomost-obemov-rabot/p11_1/",
} as const;

export interface VorSignatoryInput {
  name: string;
  position: string;
}

export interface VorXmlInput {
  organization: string;
  constructionSite: string;
  objectName: string;
  /** Номер ВОР (необязательный элемент Num, должен совпадать с номером комплекта чертежей). */
  number: string;
  reason: string;
  /** Имя файла обоснований с расширением (Files/File/FileName). */
  baseFile: string;
  /** Номера страниц обосновывающего документа через пробел. */
  pages: string;
  accessLevel: VorAccessLevel | "";
  composer: VorSignatoryInput;
  verifier: VorSignatoryInput;
}

export interface VorXmlBuildResult {
  xml: string;
  fileName: string;
  workCount: number;
  sectionCount: number;
  fileCount: number;
}

export interface VorXmlExportResult {
  ok: boolean;
  errors: string[];
  validation?: XsdValidationResult;
  result?: VorXmlBuildResult;
}

function slugify(name: string): string {
  const base = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "project";
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function cleanXmlText(value: string, multiline = false): string {
  const normalized = multiline ? value.replace(/\r\n?/g, "\n") : value.replace(/\s+/g, " ");
  return normalized.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
}

function defaultBaseFile(data: ProjectData): string {
  return `ov-proekt-${slugify(data.project.name)}-report.pdf`;
}

function signatoryFor(
  signatories: { role: string; name: string; position?: string }[],
  pattern: RegExp,
  fallback: "first" | "second",
): VorSignatoryInput {
  const found =
    signatories.find((s) => pattern.test(s.role)) ??
    (fallback === "first" ? signatories[0] : signatories.find((s) => !pattern.test(s.role)) ?? signatories[1]);
  return { name: found?.name ?? "", position: found?.position ?? "" };
}

export function defaultVorXmlInput(data: ProjectData): VorXmlInput {
  const form = resolveDocForm(data.project);
  const objectName = form.objectName || data.project.name;
  const composer = signatoryFor(form.signatories, /разраб|состав/i, "first");
  const verifier = signatoryFor(form.signatories, /провер/i, "second");
  return {
    organization: form.organization ?? "",
    constructionSite: form.vorConstructionSite.trim() || objectName,
    objectName,
    number: form.docCode ?? "",
    reason:
      form.vorReason.trim() || "Проектная документация. Раздел «Отопление, вентиляция и кондиционирование воздуха»",
    baseFile: form.vorBaseFile.trim() || defaultBaseFile(data),
    pages: form.vorBasePages.trim() || "1",
    accessLevel: form.vorAccessLevel,
    composer,
    verifier,
  };
}

export function parseVorPageNumbers(pages: string): number[] | null {
  const trimmed = pages.trim();
  if (trimmed === "") return null;
  const tokens = trimmed.split(/\s+/);
  const numbers: number[] = [];
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) return null;
    const n = Number(token);
    if (!Number.isFinite(n) || n <= 0) return null;
    numbers.push(n);
  }
  return numbers.length > 0 ? numbers : null;
}

/** Проверка обязательных реквизитов формы и данных проекта перед выгрузкой. */
export function validateVorXmlInput(data: ProjectData, input: VorXmlInput): string[] {
  const errors: string[] = [];
  if (input.organization.trim() === "") {
    errors.push("Не заполнена организация (реквизит «Организация» в оформлении документации).");
  }
  if (input.constructionSite.trim() === "") {
    errors.push("Не заполнено наименование стройки (ConstructionSite).");
  }
  if (input.objectName.trim() === "") {
    errors.push("Не заполнено наименование объекта строительства (ObjectName).");
  }
  if (input.reason.trim() === "") {
    errors.push("Не заполнено основание — наименование раздела (подраздела) проектной документации (Reason).");
  }
  const baseFile = input.baseFile.trim();
  if (baseFile === "") {
    errors.push("Не указан файл обоснований (Files/File/FileName): укажите имя файла с расширением.");
  } else if (/[\\/]/.test(baseFile)) {
    errors.push("Файл обоснований: укажите только имя файла с расширением, без пути и каталогов.");
  } else if (!/\.[A-Za-zА-Яа-я0-9]{2,6}$/.test(baseFile)) {
    errors.push("Файл обоснований: имя файла должно содержать расширение (например, report.pdf).");
  }
  if (parseVorPageNumbers(input.pages) === null) {
    errors.push(
      "Страницы обоснований (PageNumber): укажите положительные целые числа через пробел (например, 1 или 1 2).",
    );
  }
  if (input.accessLevel !== "" && !VOR_ACCESS_LEVELS.includes(input.accessLevel)) {
    errors.push("Уровень доступа (AccessLevel): выберите одно из допустимых значений схемы.");
  }
  if (input.composer.name.trim() === "") {
    errors.push("Не заполнено ФИО составителя (Signatures/Composer/Name).");
  }
  if (input.composer.position.trim() === "") {
    errors.push("Не заполнена должность составителя (Signatures/Composer/Position).");
  }
  if (input.verifier.name.trim() === "") {
    errors.push("Не заполнено ФИО проверяющего (Signatures/Verifier/Name).");
  }
  if (input.verifier.position.trim() === "") {
    errors.push("Не заполнена должность проверяющего (Signatures/Verifier/Position).");
  }
  if (input.number.trim() !== "" && input.number.trim().length > 200) {
    errors.push("Номер ВОР (Num) слишком длинный.");
  }
  const spec = buildSpecification(data);
  if (spec.vor.length === 0) {
    errors.push("Ведомость объёмов работ пуста: нет позиций для выгрузки (выполните подборы оборудования или создайте сети).");
  } else {
    spec.vor.forEach((item, idx) => {
      const n = idx + 1;
      if (item.name.trim() === "") errors.push(`Строка ВОР ${n}: не заполнено наименование работы.`);
      if (item.unit.trim() === "") errors.push(`Строка ВОР ${n}: не заполнена единица измерения.`);
      if (!Number.isFinite(item.qty) || item.qty <= 0) {
        errors.push(`Строка ВОР ${n}: объём работ должен быть положительным числом.`);
      }
    });
  }
  return errors;
}

function normalizeVorUnit(unit: string): string {
  const u = unit.trim();
  if (u === "шт." || u === "шт") return "шт";
  if (u === "м²" || u === "м2") return "м2";
  if (u === "м³" || u === "м3") return "м3";
  return u;
}

function formatDecimal(qty: number): string {
  const rounded = Math.round((Number.isFinite(qty) ? qty : 0) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

function quantityFormula(name: string, note: string, qtyText: string, unit: string): string {
  if (name.startsWith("Устройство воздуховодов")) {
    return `S = Σ (P × L); принято по сети воздуховодов проекта: ${qtyText} ${unit}${note ? ` (${note})` : ""}`;
  }
  return `Количество по спецификации оборудования: N = ${qtyText} ${unit}${note ? ` (${note})` : ""}`;
}

export function vorXmlFileName(projectName: string): string {
  return `ov-proekt-${slugify(projectName)}-vor.gge`;
}

export function buildVorXmlDocument(data: ProjectData, input: VorXmlInput, opts?: { now?: Date }): VorXmlBuildResult {
  const spec = buildSpecification(data);
  if (spec.vor.length === 0) throw new Error("Ведомость объёмов работ пуста: нет строк для выгрузки.");
  const now = opts?.now ?? new Date();
  const pages = parseVorPageNumbers(input.pages) ?? [1];
  const form = resolveDocForm(data.project);
  const sectionName = form.vorFormName || "Ведомость объёмов работ";
  const lines: string[] = [];
  const push = (level: number, text: string) => {
    lines.push(`${" ".repeat(level * 2)}${text}`);
  };
  const element = (level: number, name: string, value: string, multiline = false) => {
    const text = cleanXmlText(value, multiline);
    push(level, `<${name}>${xmlEscape(text)}</${name}>`);
  };

  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    `<Construction xmlns:xsi="${XSI_NS}" xsi:noNamespaceSchemaLocation="${VOR_SCHEMA_FILE_NAME}">`,
  );
  push(1, "<Meta>");
  push(2, "<Soft>");
  element(3, "Name", "ОВ-Проект");
  element(3, "Version", ENGINE_VERSION);
  push(2, "</Soft>");
  push(2, "<File>");
  element(3, "Type", "Ведомость объемов работ");
  element(3, "Version", VOR_SCHEMA_VERSION);
  push(2, "</File>");
  push(1, "</Meta>");
  if (input.accessLevel !== "") {
    element(1, "AccessLevel", input.accessLevel);
  }
  element(1, "ConstructionSite", input.constructionSite);
  element(1, "ObjectName", input.objectName);
  if (input.number.trim() !== "") element(1, "Num", input.number);
  element(1, "Reason", input.reason);
  push(1, "<Date>");
  element(2, "Year", String(now.getFullYear()));
  element(2, "Month", String(now.getMonth() + 1));
  element(2, "Day", String(now.getDate()));
  push(1, "</Date>");
  element(1, "ExportDateTime", now.toISOString());
  push(1, "<Signatures>");
  push(2, "<Composer>");
  element(3, "Name", input.composer.name);
  element(3, "Position", input.composer.position);
  push(2, "</Composer>");
  push(2, "<Verifier>");
  element(3, "Name", input.verifier.name);
  element(3, "Position", input.verifier.position);
  push(2, "</Verifier>");
  push(1, "</Signatures>");
  push(1, "<Files>");
  push(2, "<File>");
  element(3, "ID", "1");
  element(3, "FileName", input.baseFile);
  push(2, "</File>");
  push(1, "</Files>");
  push(1, "<Sections>");
  push(2, "<Section>");
  element(3, "Num", "1");
  element(3, "Name", sectionName);
  push(3, "<Works>");
  spec.vor.forEach((item, index) => {
    const num = index + 1;
    const unit = normalizeVorUnit(item.unit);
    const qtyText = formatDecimal(item.qty);
    const name = cleanXmlText(item.name);
    const note = cleanXmlText(item.note);
    const description = cleanXmlText(`Обоснование объёма: ${name}${note ? ` — ${note}` : ""}`, false);
    push(4, "<Work>");
    element(5, "Num", String(num));
    element(5, "Type", "работа");
    element(5, "Name", item.name);
    element(5, "Unit", unit);
    element(5, "Quantity", qtyText);
    element(5, "QuantityFormula", quantityFormula(name, note, qtyText, unit));
    push(5, "<Links>");
    push(6, "<Link>");
    element(7, "FileID", "1");
    element(7, "PageNumber", pages.join(" "));
    element(7, "PageDescription", description);
    push(6, "</Link>");
    push(5, "</Links>");
    if (note !== "") element(5, "Comment", item.note);
    push(4, "</Work>");
  });
  push(3, "</Works>");
  push(2, "</Section>");
  push(1, "</Sections>");
  lines.push("</Construction>");

  return {
    xml: `${lines.join("\n")}\n`,
    fileName: vorXmlFileName(data.project.name),
    workCount: spec.vor.length,
    sectionCount: 1,
    fileCount: 1,
  };
}

export function validateVorXmlAgainstXsd(xml: string, xsdText: string): XsdValidationResult {
  return validateXmlAgainstXsd(xml, xsdText, {
    rootAttributes: [
      { name: "xmlns:xsi", value: XSI_NS },
      { name: "xsi:noNamespaceSchemaLocation", value: VOR_SCHEMA_FILE_NAME },
    ],
  });
}

/** Собрать XML, проверить обязательные реквизиты и соответствие XSD. */
export function prepareVorXmlExport(
  data: ProjectData,
  input: VorXmlInput,
  xsdText: string,
  opts?: { now?: Date },
): VorXmlExportResult {
  const requiredErrors = validateVorXmlInput(data, input);
  if (requiredErrors.length > 0) {
    return { ok: false, errors: requiredErrors };
  }
  let built: VorXmlBuildResult;
  try {
    built = buildVorXmlDocument(data, input, opts);
  } catch (e) {
    return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
  }
  const validation = validateVorXmlAgainstXsd(built.xml, xsdText);
  const errors: string[] = [];
  if (validation.schemaVersion && validation.schemaVersion !== VOR_SCHEMA_VERSION) {
    errors.push(
      `Загружена XSD-схема версии ${validation.schemaVersion}, ожидалась действующая версия ${VOR_SCHEMA_VERSION}.`,
    );
  }
  if (!validation.valid) errors.push(...formatXsdIssues(validation.issues));
  if (errors.length > 0) {
    return { ok: false, errors, validation, result: built };
  }
  return { ok: true, errors: [], validation, result: built };
}

export function formatVorSummary(built: VorXmlBuildResult): string {
  return `Строк ВОР: ${built.workCount}; разделов: ${built.sectionCount}; файлов обоснований: ${built.fileCount}; объём: ${formatRu(
    built.xml.length / 1024,
    1,
  )} КБ.`;
}
