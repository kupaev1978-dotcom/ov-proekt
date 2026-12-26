/**
 * Выгрузка ведомости объёмов работ (ВОР) в XML по официальным схемам Минстроя:
 * - QuantityTakeoff-3_01.xsd (версия 3.01) — действует до 23.03.2027;
 * - QuantityTakeoff-5_01.xsd (версия 5.01) — автоматически применяется с 23.03.2027.
 *
 * Сопоставление строк ВОР и реквизитов формы с элементами схем выполняется
 * отдельно для каждой версии; перед скачиванием XML проверяется по XSD.
 */

import { ENGINE_VERSION } from "../core/result";
import { formatRu } from "../core/units";
import { formatXsdIssues, validateXmlAgainstXsdBundle, type XsdValidationResult } from "../io/xsd";
import {
  VOR_SCHEMA_501_EFFECTIVE_DATE,
  VOR_SCHEMA_ACTIVE_UNTIL,
  VOR_SCHEMA_FILE_NAME,
  VOR_SCHEMA_VERSION,
  resolveVorSchemaVersion,
  type VorSchemaBundle,
  type VorSchemaVersion,
} from "../io/vorXsd";
import { resolveDocForm, VOR_ACCESS_LEVELS, type VorAccessLevel } from "./docForm";
import type { ProjectData } from "./projectService";
import { buildSpecification, type VorItem } from "./specification";

const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";
const NS_QT = "http://qt/QuantityTakeoff.xsd";
const NS_BD = "http://types/BaseDocument.xsd";
const NS_DT = "http://types/DomainTypes.xsd";
const NS_CT = "http://types/CommonTypes.xsd";
const NS_BT = "http://types/BaseTypes.xsd";
const SCHEMA_LOCATION_501 =
  "http://qt/QuantityTakeoff.xsd QuantityTakeoff-5_01.xsd " +
  "http://types/BaseDocument.xsd types/BaseDocument.xsd " +
  "http://types/DomainTypes.xsd types/DomainTypes.xsd " +
  "http://types/CommonTypes.xsd types/CommonTypes.xsd " +
  "http://types/BaseTypes.xsd types/BaseTypes.xsd";

export const VOR_XML_SCHEMA_INFO = {
  fileName: VOR_SCHEMA_FILE_NAME,
  version: VOR_SCHEMA_VERSION,
  fileName501: "QuantityTakeoff-5_01.xsd",
  version501: "5.01",
  activeSince: "11.01.2025",
  activeUntil: VOR_SCHEMA_ACTIVE_UNTIL,
  switchDateIso: VOR_SCHEMA_501_EFFECTIVE_DATE,
  switchDateRu: VOR_SCHEMA_ACTIVE_UNTIL,
  typeName: "Ведомость объемов работ",
  nextVersionNote:
    "С 23.03.2027 автоматически применяется версия 5.01 (QuantityTakeoff-5_01.xsd); до этой даты действует 3.01 (QuantityTakeoff-3_01.xsd).",
  sourceUrl: "https://www.minstroyrf.gov.ru/tim/xml-skhemy/vedomost-obemov-rabot/",
} as const;

export interface VorSignatoryInput {
  name: string;
  position: string;
}

export interface VorXmlInput {
  organization: string;
  constructionSite: string;
  objectName: string;
  /** Номер ВОР (необязательный элемент, должен совпадать с номером комплекта чертежей). */
  number: string;
  reason: string;
  /** Имя файла обоснований с расширением. */
  baseFile: string;
  /** Контрольная сумма MD5 файла обоснований (обязательна для схемы 5.01). */
  baseFileMd5: string;
  /** Номера страниц обосновывающего документа через пробел. */
  pages: string;
  accessLevel: VorAccessLevel | "";
  composer: VorSignatoryInput;
  verifier: VorSignatoryInput;
}

export interface VorXmlBuildResult {
  xml: string;
  fileName: string;
  version: VorSchemaVersion;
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

export interface VorXmlBuildOptions {
  now?: Date;
  /** Явное указание версии схемы; по умолчанию выбирается по дате. */
  version?: VorSchemaVersion;
  /** Для детерминированных тестов и повторной выгрузки. */
  documentGuid?: string;
}

export interface VorXmlExportOptions extends VorXmlBuildOptions {
  version?: VorSchemaVersion;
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
  const normalized = multiline
    ? value.replace(/\r\n?/g, "\n").replace(/\t/g, " ")
    : value.replace(/\s+/g, " ");
  return normalized
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim();
}

function truncateChars(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, Math.max(0, max - 1)).join("")}…`;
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
    (fallback === "first"
      ? signatories[0]
      : signatories.find((s) => !pattern.test(s.role)) ?? signatories[1]);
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
    baseFileMd5: form.vorBaseFileMd5.trim(),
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

/** Разбить ФИО на фамилию, имя и отчество (для схемы 5.01). */
export function splitFio(fullName: string): { surname: string; name: string; patronymic?: string } | null {
  const tokens = cleanXmlText(fullName, false).split(" ").filter(Boolean);
  if (tokens.length < 2) return null;
  if (tokens.length === 2) return { surname: tokens[0]!, name: tokens[1]! };
  return { surname: tokens[0]!, name: tokens[1]!, patronymic: tokens.slice(2).join(" ") };
}

function uuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Проверка обязательных реквизитов формы и данных проекта перед выгрузкой. */
export function validateVorXmlInput(
  data: ProjectData,
  input: VorXmlInput,
  opts?: { version?: VorSchemaVersion },
): string[] {
  const version = opts?.version ?? resolveVorSchemaVersion();
  const errors: string[] = [];
  if (input.organization.trim() === "") {
    errors.push("Не заполнена организация (реквизит «Организация» в оформлении документации).");
  }
  if (input.constructionSite.trim() === "") {
    errors.push("Не заполнено наименование стройки (ConstructionSite / constructionName).");
  }
  if (input.objectName.trim() === "") {
    errors.push("Не заполнено наименование объекта строительства (ObjectName / objectName).");
  }
  if (input.reason.trim() === "") {
    errors.push("Не заполнено основание — наименование раздела (подраздела) проектной документации (Reason / reason).");
  }
  const baseFile = input.baseFile.trim();
  if (baseFile === "") {
    errors.push("Не указан файл обоснований (FileName): укажите имя файла с расширением.");
  } else if (/[\\/:*?"<>|]/.test(baseFile)) {
    errors.push("Файл обоснований: укажите только имя файла без пути; запрещены символы : * ? \" < > |.");
  } else if (baseFile.endsWith(".")) {
    errors.push("Файл обоснований: имя файла не должно заканчиваться точкой.");
  } else if (Array.from(baseFile).length > 255) {
    errors.push("Файл обоснований: имя файла длиннее 255 символов.");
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
    errors.push("Не заполнено ФИО составителя (Composer/Name).");
  } else if (version === "5.01" && splitFio(input.composer.name) === null) {
    errors.push("Для схемы 5.01 в поле ФИО составителя укажите фамилию и имя (не менее двух слов).");
  }
  if (input.composer.position.trim() === "") {
    errors.push("Не заполнена должность составителя (Composer/Position).");
  }
  if (input.verifier.name.trim() === "") {
    errors.push("Не заполнено ФИО проверяющего (Verifier/Name).");
  } else if (version === "5.01" && splitFio(input.verifier.name) === null) {
    errors.push("Для схемы 5.01 в поле ФИО проверяющего укажите фамилию и имя (не менее двух слов).");
  }
  if (input.verifier.position.trim() === "") {
    errors.push("Не заполнена должность проверяющего (Verifier/Position).");
  }
  if (input.number.trim() !== "" && input.number.trim().length > 200) {
    errors.push("Номер ВОР (Num / documentNumber) слишком длинный.");
  }
  if (version === "5.01" && !/^[0-9A-Fa-f]{32}$/.test(input.baseFileMd5.trim())) {
    errors.push(
      "Для схемы 5.01 укажите контрольную сумму MD5 файла обоснований (fileCheckSum): 32 шестнадцатеричных символа.",
    );
  }
  const spec = buildSpecification(data);
  if (spec.vor.length === 0) {
    errors.push(
      "Ведомость объёмов работ пуста: нет позиций для выгрузки (выполните подборы оборудования или создайте сети).",
    );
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

function localDateIso(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function pageDescriptionFor(item: VorItem): string {
  const name = cleanXmlText(item.name);
  const note = cleanXmlText(item.note);
  return truncateChars(cleanXmlText(`Обоснование объёма: ${name}${note ? ` — ${note}` : ""}`), 1000);
}

function buildVorXml301(
  data: ProjectData,
  input: VorXmlInput,
  spec: { vor: VorItem[] },
  now: Date,
): { xml: string; workCount: number } {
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
  lines.push(`<Construction xmlns:xsi="${XSI_NS}" xsi:noNamespaceSchemaLocation="QuantityTakeoff-3_01.xsd">`);
  push(1, "<Meta>");
  push(2, "<Soft>");
  element(3, "Name", "ОВ-Проект");
  element(3, "Version", ENGINE_VERSION);
  push(2, "</Soft>");
  push(2, "<File>");
  element(3, "Type", "Ведомость объемов работ");
  element(3, "Version", "3.01");
  push(2, "</File>");
  push(1, "</Meta>");
  if (input.accessLevel !== "") element(1, "AccessLevel", input.accessLevel);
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
    const description = pageDescriptionFor(item);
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
  return { xml: `${lines.join("\n")}\n`, workCount: spec.vor.length };
}

function buildVorXml501(
  data: ProjectData,
  input: VorXmlInput,
  spec: { vor: VorItem[] },
  now: Date,
  documentGuid: string,
): { xml: string; workCount: number } {
  const pages = parseVorPageNumbers(input.pages) ?? [1];
  const form = resolveDocForm(data.project);
  const sectionName = form.vorFormName || "Ведомость объёмов работ";
  const composer = splitFio(input.composer.name);
  const verifier = splitFio(input.verifier.name);
  if (!composer) throw new Error("Для схемы 5.01 ФИО составителя должно содержать фамилию и имя.");
  if (!verifier) throw new Error("Для схемы 5.01 ФИО проверяющего должно содержать фамилию и имя.");
  const lines: string[] = [];
  const push = (level: number, text: string) => {
    lines.push(`${" ".repeat(level * 2)}${text}`);
  };
  const element = (
    level: number,
    name: string,
    value: string,
    opts: { multiline?: boolean; singleLineMax?: number } = {},
  ) => {
    let text = cleanXmlText(value, opts.multiline ?? false);
    if (opts.singleLineMax !== undefined) text = truncateChars(text, opts.singleLineMax);
    push(level, `<${name}>${xmlEscape(text)}</${name}>`);
  };
  const signatory = (level: number, tag: string, sign: { surname: string; name: string; patronymic?: string }, position: string) => {
    push(level, `<${tag}>`);
    element(level + 1, "ct:surname", sign.surname, { singleLineMax: 1024 });
    element(level + 1, "ct:name", sign.name, { singleLineMax: 1024 });
    if (sign.patronymic) element(level + 1, "ct:patronymic", sign.patronymic, { singleLineMax: 1024 });
    element(level + 1, "ct:position", position, { singleLineMax: 1024 });
    push(level, `</${tag}>`);
  };

  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    `<qt:quantityTakeoff xmlns:qt="${NS_QT}" xmlns:bd="${NS_BD}" xmlns:dt="${NS_DT}" xmlns:ct="${NS_CT}" xmlns:bt="${NS_BT}" xmlns:xsi="${XSI_NS}" xsi:schemaLocation="${SCHEMA_LOCATION_501}">`,
  );
  element(1, "bd:documentGUID", documentGuid);
  push(1, "<bd:documentMeta>");
  push(2, "<ct:soft>");
  element(3, "ct:name", "ОВ-Проект", { singleLineMax: 1024 });
  element(3, "ct:version", ENGINE_VERSION, { singleLineMax: 1024 });
  push(2, "</ct:soft>");
  push(2, "<ct:file>");
  element(3, "ct:type", "Ведомость объемов работ");
  element(3, "ct:version", "5.01");
  push(2, "</ct:file>");
  push(1, "</bd:documentMeta>");
  if (input.accessLevel !== "") element(1, "bd:accessLevelCode", input.accessLevel);
  element(1, "bd:constructionName", input.constructionSite, { singleLineMax: 1024 });
  element(1, "bd:objectName", input.objectName, { singleLineMax: 1024 });
  if (input.number.trim() !== "") element(1, "bd:documentNumber", input.number, { singleLineMax: 1024 });
  element(1, "bd:reason", input.reason, { multiline: true });
  element(1, "bd:documentDate", localDateIso(now));
  element(1, "bd:exportDateTime", now.toISOString());
  push(1, "<bd:signatures>");
  signatory(2, "bd:composer", composer, input.composer.position);
  signatory(2, "bd:verifier", verifier, input.verifier.position);
  push(1, "</bd:signatures>");
  push(1, "<bd:fileList>");
  push(2, "<bd:file>");
  element(3, "bd:fileInternalID", "1");
  element(3, "bd:fileName", input.baseFile);
  element(3, "bd:fileCheckSum", input.baseFileMd5.trim().toLowerCase());
  push(2, "</bd:file>");
  push(1, "</bd:fileList>");
  push(1, "<bd:sectionList>");
  push(2, '<bd:section sectionNum="1">');
  element(3, "dt:sectionName", sectionName, { singleLineMax: 1024 });
  push(3, "<dt:workList>");
  spec.vor.forEach((item, index) => {
    const num = index + 1;
    const unit = normalizeVorUnit(item.unit);
    const qtyText = formatDecimal(item.qty);
    const name = cleanXmlText(item.name);
    const note = cleanXmlText(item.note);
    const description = pageDescriptionFor(item);
    push(4, `<dt:work num="${num}" type="работа">`);
    element(5, "dt:name", item.name, { singleLineMax: 1024 });
    element(5, "dt:unit", unit, { singleLineMax: 1024 });
    element(5, "dt:quantity", qtyText);
    element(5, "dt:quantityFormula", quantityFormula(name, note, qtyText, unit), { multiline: true });
    push(5, "<dt:documentationList>");
    push(6, "<dt:documentReference>");
    push(7, "<ct:linkPDF>");
    element(8, "ct:fileInternalID", "1");
    element(8, "ct:pageNumbers", pages.join(" "));
    element(8, "ct:pageDescription", description, { singleLineMax: 1024 });
    push(7, "</ct:linkPDF>");
    push(6, "</dt:documentReference>");
    push(5, "</dt:documentationList>");
    if (note !== "") element(5, "dt:comment", item.note, { multiline: true });
    push(4, "</dt:work>");
  });
  push(3, "</dt:workList>");
  push(2, "</bd:section>");
  push(1, "</bd:sectionList>");
  lines.push("</qt:quantityTakeoff>");
  return { xml: `${lines.join("\n")}\n`, workCount: spec.vor.length };
}

export function buildVorXmlDocument(
  data: ProjectData,
  input: VorXmlInput,
  opts?: VorXmlBuildOptions,
): VorXmlBuildResult {
  const spec = buildSpecification(data);
  if (spec.vor.length === 0) throw new Error("Ведомость объёмов работ пуста: нет строк для выгрузки.");
  const now = opts?.now ?? new Date();
  const version = opts?.version ?? resolveVorSchemaVersion(now);
  const built =
    version === "5.01"
      ? buildVorXml501(data, input, spec, now, opts?.documentGuid ?? uuidV4())
      : buildVorXml301(data, input, spec, now);
  return {
    xml: built.xml,
    fileName: vorXmlFileName(data.project.name),
    version,
    workCount: built.workCount,
    sectionCount: 1,
    fileCount: 1,
  };
}

function rootAttributesFor(version: VorSchemaVersion): { name: string; value: string }[] {
  if (version === "5.01") {
    return [
      { name: "xmlns:qt", value: NS_QT },
      { name: "xmlns:bd", value: NS_BD },
      { name: "xmlns:dt", value: NS_DT },
      { name: "xmlns:ct", value: NS_CT },
      { name: "xmlns:bt", value: NS_BT },
      { name: "xmlns:xsi", value: XSI_NS },
      { name: "xsi:schemaLocation", value: SCHEMA_LOCATION_501 },
    ];
  }
  return [
    { name: "xmlns:xsi", value: XSI_NS },
    { name: "xsi:noNamespaceSchemaLocation", value: VOR_SCHEMA_FILE_NAME },
  ];
}

export function validateVorXmlAgainstXsd(
  xml: string,
  schema: string | VorSchemaBundle,
): XsdValidationResult {
  const bundle: VorSchemaBundle =
    typeof schema === "string"
      ? { version: "3.01", fileName: VOR_SCHEMA_FILE_NAME, texts: [schema] }
      : schema;
  return validateXmlAgainstXsdBundle(xml, bundle.texts, {
    rootAttributes: rootAttributesFor(bundle.version),
  });
}

/** Собрать XML, проверить обязательные реквизиты и соответствие XSD выбранной версии. */
export function prepareVorXmlExport(
  data: ProjectData,
  input: VorXmlInput,
  schema: VorSchemaBundle | string,
  opts?: VorXmlExportOptions,
): VorXmlExportResult {
  const bundle: VorSchemaBundle =
    typeof schema === "string"
      ? { version: "3.01", fileName: VOR_SCHEMA_FILE_NAME, texts: [schema] }
      : schema;
  const version = opts?.version ?? bundle.version;
  const requiredErrors = validateVorXmlInput(data, input, { version });
  if (requiredErrors.length > 0) {
    return { ok: false, errors: requiredErrors };
  }
  let built: VorXmlBuildResult;
  try {
    built = buildVorXmlDocument(data, input, { ...opts, version });
  } catch (e) {
    return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
  }
  const validation = validateVorXmlAgainstXsd(built.xml, bundle);
  const errors: string[] = [];
  if (validation.schemaVersion && validation.schemaVersion !== version) {
    errors.push(
      `Загружена XSD-схема версии ${validation.schemaVersion}, ожидалась действующая версия ${version}.`,
    );
  }
  if (!validation.valid) errors.push(...formatXsdIssues(validation.issues));
  if (errors.length > 0) {
    return { ok: false, errors, validation, result: built };
  }
  return { ok: true, errors: [], validation, result: built };
}

export function formatVorSummary(built: VorXmlBuildResult): string {
  return `Схема ${built.version}; строк ВОР: ${built.workCount}; разделов: ${built.sectionCount}; файлов обоснований: ${built.fileCount}; объём: ${formatRu(
    built.xml.length / 1024,
    1,
  )} КБ.`;
}
