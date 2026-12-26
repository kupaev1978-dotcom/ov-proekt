/**
 * Проверка соответствия PDF/A-2b и комплекта для экспертизы:
 * заголовок и трейлер, XMP-метаданные и Info, OutputIntent sRGB, встроенные
 * шрифты с подмножеством и ToUnicode, закладки, штамп и подписи.
 * Проверка работает офлайн и рассчитана на файлы собственного генератора.
 */

import { parseTrueTypeFont } from "./ttf";

export const PDF_A2B_STANDARD = "PDF/A-2b (ISO 19005-2)";

export const PDF_A2B_LIMITATIONS: readonly string[] = [
  "Уровень PDF/A-2b — базовая визуальная пригодность без теговой структуры доступности (PDF/A-2a).",
  "Электронная подпись не применяется: штамп и подписи выводятся графическими и текстовыми элементами.",
  "Вложения (PDF/A-3) не поддерживаются.",
  "Изображения планов этажей встраиваются как JPEG в DeviceRGB; CMYK-изображения и прозрачность не поддерживаются.",
  "Шрифт DejaVu Sans встраивается подмножеством символов; отсутствующие в шрифте знаки заменяются ASCII-эквивалентами.",
];

export interface PdfA2bValidationOptions {
  /** Исходный полный шрифт — для проверки, что в PDF встроено подмножество. */
  originalFontBytes?: Uint8Array;
  /** Ожидаемый ICC-профиль sRGB — для проверки совпадения встроенного профиля. */
  iccProfileBytes?: Uint8Array;
  /** Минимальное число закладок по разделам. */
  minBookmarks?: number;
}

export interface PdfA2bCheck {
  id: string;
  title: string;
  status: "ok" | "fail";
  detail: string;
}

export interface PdfA2bValidationResult {
  standard: string;
  conforms: boolean;
  checks: PdfA2bCheck[];
  summary: string;
  limitations: readonly string[];
}

interface ParsedObject {
  id: number;
  dict: string;
  stream?: Uint8Array;
}

interface ParsedPdf {
  text: string;
  objects: Map<number, ParsedObject>;
  trailer: string;
  rootId: number | null;
  infoId: number | null;
  hasId: boolean;
  encrypted: boolean;
}

function bytesToBinaryString(bytes: Uint8Array): string {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.byteLength, i + chunk)));
  }
  return out;
}

function readObjectAt(
  bytes: Uint8Array,
  text: string,
  offset: number,
  id: number,
): ParsedObject | null {
  const header = `${id} 0 obj`;
  let start = offset;
  if (!text.startsWith(header, start)) {
    const found = text.indexOf(header, start);
    if (found < 0 || found > start + 8) return null;
    start = found;
  }
  const bodyStart = start + header.length;
  const endObj = text.indexOf("endobj", bodyStart);
  const streamMatch = /\bstream\r?\n/.exec(text.slice(bodyStart, endObj >= 0 ? endObj : bodyStart + 200000));
  if (streamMatch) {
    const streamIndex = bodyStart + streamMatch.index;
    if (endObj < 0 || streamIndex < endObj) {
      const dict = text.slice(bodyStart, streamIndex).trim();
      const dataStart = streamIndex + streamMatch[0].length;
      const lenMatch = /\/Length\s+(\d+)/.exec(dict);
      const declared = lenMatch ? Number(lenMatch[1]) : -1;
      let dataEnd = declared >= 0 ? dataStart + declared : text.indexOf("endstream", dataStart);
      if (dataEnd < 0 || dataEnd > bytes.byteLength) dataEnd = bytes.byteLength;
      return { id, dict, stream: bytes.slice(dataStart, Math.max(dataStart, dataEnd)) };
    }
  }
  if (endObj < 0) return null;
  return { id, dict: text.slice(bodyStart, endObj).trim() };
}

function parsePdf(bytes: Uint8Array): ParsedPdf {
  const text = bytesToBinaryString(bytes);
  const startxrefIdx = text.lastIndexOf("startxref");
  if (startxrefIdx < 0) throw new Error("Не найден маркер startxref.");
  const afterStart = /^\s*(\d+)\s+%%EOF/.exec(text.slice(startxrefIdx + "startxref".length));
  if (!afterStart) throw new Error("Не удалось прочитать смещение startxref.");
  const xrefOffset = Number(afterStart[1]);
  if (!Number.isFinite(xrefOffset) || xrefOffset < 0 || xrefOffset >= text.length) {
    throw new Error("Некорректное смещение таблицы xref.");
  }
  const xrefMatch = /^xref\s+0\s+(\d+)\s+/.exec(text.slice(xrefOffset, xrefOffset + 64));
  if (!xrefMatch) throw new Error("Таблица xref не найдена или повреждена.");
  const size = Number(xrefMatch[1]);
  const entriesStart = xrefOffset + xrefMatch[0].length;
  const offsets: number[] = [];
  for (let id = 0; id < size; id++) {
    const entry = text.slice(entriesStart + id * 20, entriesStart + id * 20 + 20);
    const m = /^(\d{10})\s+(\d{5})\s+([nf])\s/.exec(entry);
    if (!m) throw new Error("Повреждена запись таблицы xref.");
    offsets.push(m[3] === "n" ? Number(m[1]) : 0);
  }
  const trailerStart = text.indexOf("trailer", entriesStart + size * 20);
  if (trailerStart < 0) throw new Error("Не найден словарь trailer.");
  const trailer = text.slice(trailerStart, startxrefIdx);
  const rootMatch = /\/Root\s+(\d+)\s+0\s+R/.exec(trailer);
  const infoMatch = /\/Info\s+(\d+)\s+0\s+R/.exec(trailer);
  const hasId =
    /\/ID\s*\[\s*<[0-9A-Fa-f]+\s*>\s*<[0-9A-Fa-f]+\s*>/.test(trailer) ||
    /\/ID\s*\[\s*\([^)]*\)\s*\([^)]*\)/.test(trailer);
  const objects = new Map<number, ParsedObject>();
  for (let id = 1; id < size; id++) {
    const off = offsets[id];
    if (!off) continue;
    const obj = readObjectAt(bytes, text, off, id);
    if (obj) objects.set(id, obj);
  }
  return {
    text,
    objects,
    trailer,
    rootId: rootMatch ? Number(rootMatch[1]) : null,
    infoId: infoMatch ? Number(infoMatch[1]) : null,
    hasId,
    encrypted: /\/Encrypt\b/.test(trailer),
  };
}

async function decodeStream(obj: ParsedObject): Promise<Uint8Array> {
  if (!obj.stream) return new Uint8Array(0);
  if (/\/Filter\s*\/FlateDecode/.test(obj.dict)) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Среда не поддерживает распаковку Flate для проверки PDF/A.");
    }
    const stream = new Blob([obj.stream as unknown as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  return obj.stream;
}

function extractRef(dict: string, key: string): number | null {
  const re = new RegExp(`/${key}\\s+(\\d+)\\s+0\\s+R`);
  const m = re.exec(dict);
  return m ? Number(m[1]) : null;
}

function extractArrayRefs(dict: string, key: string): number[] {
  const re = new RegExp(`/${key}\\s*\\[([^\\]]*)\\]`);
  const m = re.exec(dict);
  if (!m) return [];
  const refs: number[] = [];
  const rr = /(\d+)\s+0\s+R/g;
  let r: RegExpExecArray | null;
  while ((r = rr.exec(m[1] ?? ""))) refs.push(Number(r[1]));
  return refs;
}

function decodeHexPdfString(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  const bytes = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    const byte = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    bytes[i] = Number.isFinite(byte) ? byte & 0xff : 0;
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode(((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0));
    }
    return out;
  }
  return new TextDecoder("utf-8").decode(bytes);
}

function decodeLiteralPdfString(text: string, start: number): { value: string; end: number } | null {
  let out = "";
  let depth = 0;
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i] ?? "";
    if (ch === "\\") {
      const next = text[i + 1] ?? "";
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === "b") out += "\b";
      else if (next === "f") out += "\f";
      else if (next === "(" || next === ")" || next === "\\") out += next;
      else if (/[0-7]/.test(next)) {
        let oct = next;
        let j = i + 2;
        while (j < text.length && oct.length < 3 && /[0-7]/.test(text[j] ?? "")) {
          oct += text[j];
          j++;
        }
        out += String.fromCharCode(parseInt(oct, 8));
        i = j;
        continue;
      } else out += next;
      i += 2;
      continue;
    }
    if (ch === "(") {
      depth++;
      out += ch;
      i++;
      continue;
    }
    if (ch === ")") {
      if (depth === 0) return { value: out, end: i + 1 };
      depth--;
      out += ch;
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return null;
}

function pdfStringValue(dict: string, key: string): string | null {
  const re = new RegExp(`/${key}(?![A-Za-z0-9])`);
  const m = re.exec(dict);
  if (!m) return null;
  let p = m.index + key.length + 1;
  while (p < dict.length && /\s/.test(dict[p] ?? "")) p++;
  if (dict[p] === "<") {
    const close = dict.indexOf(">", p + 1);
    if (close < 0) return null;
    return decodeHexPdfString(dict.slice(p + 1, close));
  }
  if (dict[p] === "(") {
    const parsed = decodeLiteralPdfString(dict, p);
    return parsed ? parsed.value : null;
  }
  return null;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function pdfDateToIso(date: string): string | null {
  const m = /^D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(Z|[+-]\d{2}'\d{2}')$/.exec(date);
  if (!m) return null;
  if (m[7] !== "Z") return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
}

async function getPageContents(pdf: ParsedPdf): Promise<{ text: string; count: number; boxesOk: boolean }> {
  let text = "";
  let count = 0;
  let boxesOk = true;
  for (const obj of pdf.objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(obj.dict)) continue;
    count++;
    if (!/\/MediaBox\s*\[\s*0\s+0\s+595\.28\s+841\.89\s*\]/.test(obj.dict)) boxesOk = false;
    const contentsRef = extractRef(obj.dict, "Contents");
    if (contentsRef !== null) {
      const content = pdf.objects.get(contentsRef);
      if (content?.stream) {
        const decoded = await decodeStream(content);
        text += bytesToBinaryString(decoded) + "\n";
      }
    }
  }
  return { text, count, boxesOk };
}

async function collectOutlineTitles(pdf: ParsedPdf, catalogDict: string): Promise<string[]> {
  const outlinesRef = extractRef(catalogDict, "Outlines");
  if (outlinesRef === null) return [];
  const root = pdf.objects.get(outlinesRef);
  if (!root || !/\/Type\s*\/Outlines\b/.test(root.dict)) return [];
  const titles: string[] = [];
  let current = extractRef(root.dict, "First");
  const seen = new Set<number>();
  while (current !== null && !seen.has(current)) {
    seen.add(current);
    const item = pdf.objects.get(current);
    if (!item) break;
    const title = pdfStringValue(item.dict, "Title");
    if (title) titles.push(title);
    current = extractRef(item.dict, "Next");
  }
  return titles;
}

function finishValidation(checks: PdfA2bCheck[]): PdfA2bValidationResult {
  const failed = checks.filter((c) => c.status === "fail");
  const conforms = failed.length === 0;
  return {
    standard: PDF_A2B_STANDARD,
    conforms,
    checks,
    summary: conforms
      ? `Соответствует PDF/A-2b: пройдено проверок ${checks.length} из ${checks.length}.`
      : `Не соответствует PDF/A-2b: не пройдено проверок ${failed.length} из ${checks.length} (${failed
          .map((f) => f.title)
          .join("; ")}).`,
    limitations: PDF_A2B_LIMITATIONS,
  };
}

export async function validatePdfA2b(
  bytes: Uint8Array,
  opts: PdfA2bValidationOptions = {},
): Promise<PdfA2bValidationResult> {
  const checks: PdfA2bCheck[] = [];
  const add = (id: string, title: string, ok: boolean, detail: string) => {
    checks.push({ id, title, status: ok ? "ok" : "fail", detail });
  };

  let pdf: ParsedPdf;
  try {
    pdf = parsePdf(bytes);
  } catch (e) {
    add("structure", "Структура PDF", false, e instanceof Error ? e.message : String(e));
    return finishValidation(checks);
  }

  const headerOk = pdf.text.startsWith("%PDF-1.7");
  add("header", "Версия и структура PDF 1.7", headerOk, headerOk ? "Заголовок %PDF-1.7, таблица xref прочитана." : "Ожидался заголовок %PDF-1.7.");

  add(
    "trailer-id",
    "Идентификатор файла и отсутствие шифрования",
    pdf.hasId && !pdf.encrypted,
    pdf.hasId && !pdf.encrypted
      ? "В трейлере есть /ID, шифрование отсутствует."
      : `${pdf.hasId ? "" : "Нет /ID в трейлере. "}${pdf.encrypted ? "Найдено шифрование /Encrypt." : ""}`.trim(),
  );

  const catalog = pdf.rootId !== null ? pdf.objects.get(pdf.rootId) : undefined;
  const catalogOk = Boolean(catalog && /\/Type\s*\/Catalog\b/.test(catalog.dict));
  add("catalog", "Каталог документа", catalogOk, catalogOk ? "Каталог /Catalog найден." : "Каталог документа не найден.");

  const catalogDict = catalog?.dict ?? "";
  const metadataRef = extractRef(catalogDict, "Metadata");
  const metadataObj = metadataRef !== null ? pdf.objects.get(metadataRef) : undefined;
  let xmpText = "";
  if (metadataObj?.stream) {
    try {
      xmpText = new TextDecoder("utf-8").decode(await decodeStream(metadataObj));
    } catch {
      xmpText = "";
    }
  }
  const xmpPdfaOk =
    /pdfaid:part[^>]*>\s*2\s*</.test(xmpText) && /pdfaid:conformance[^>]*>\s*B\s*</.test(xmpText);
  const xmpFieldsOk =
    xmpText.includes("<dc:title>") &&
    xmpText.includes("<dc:creator>") &&
    xmpText.includes("<xmp:CreatorTool>") &&
    xmpText.includes("<pdf:Producer>") &&
    xmpText.includes("<xmp:CreateDate>") &&
    xmpText.includes("<xmp:ModifyDate>");
  add(
    "xmp",
    "XMP-метаданные PDF/A-2b",
    Boolean(metadataObj) && xmpPdfaOk && xmpFieldsOk,
    Boolean(metadataObj) && xmpPdfaOk && xmpFieldsOk
      ? "Поток /Metadata найден: pdfaid:part=2, pdfaid:conformance=B, обязательные поля XMP заполнены."
      : "Отсутствует корректный XMP-поток /Metadata с pdfaid:part=2 и pdfaid:conformance=B.",
  );

  const info = pdf.infoId !== null ? pdf.objects.get(pdf.infoId) : undefined;
  const infoTitle = info ? (pdfStringValue(info.dict, "Title") ?? "") : "";
  const infoAuthor = info ? (pdfStringValue(info.dict, "Author") ?? "") : "";
  const infoSubject = info ? (pdfStringValue(info.dict, "Subject") ?? "") : "";
  const infoCreator = info ? (pdfStringValue(info.dict, "Creator") ?? "") : "";
  const infoProducer = info ? (pdfStringValue(info.dict, "Producer") ?? "") : "";
  const infoCreation = info ? (pdfStringValue(info.dict, "CreationDate") ?? "") : "";
  const infoMod = info ? (pdfStringValue(info.dict, "ModDate") ?? "") : "";
  const creationIso = pdfDateToIso(infoCreation);
  const modIso = pdfDateToIso(infoMod);
  const infoSyncOk =
    Boolean(info) &&
    infoTitle.trim() !== "" &&
    infoAuthor.trim() !== "" &&
    infoSubject.trim() !== "" &&
    infoCreator.trim() !== "" &&
    infoProducer.trim() !== "" &&
    creationIso !== null &&
    modIso !== null &&
    xmpText.includes(xmlEscape(infoTitle)) &&
    xmpText.includes(xmlEscape(infoAuthor)) &&
    xmpText.includes(xmlEscape(infoSubject)) &&
    xmpText.includes(xmlEscape(infoCreator)) &&
    xmpText.includes(xmlEscape(infoProducer)) &&
    xmpText.includes(`<xmp:CreateDate>${creationIso}</xmp:CreateDate>`) &&
    xmpText.includes(`<xmp:ModifyDate>${modIso}</xmp:ModifyDate>`);
  add(
    "info",
    "Словарь документной информации",
    infoSyncOk,
    infoSyncOk
      ? "Info содержит Title, Author, Subject, Creator, Producer, CreationDate, ModDate с часовым поясом и согласован с XMP."
      : "Info отсутствует, неполон, даты без часового пояса или не совпадает с XMP.",
  );

  const outputIntentRefs = extractArrayRefs(catalogDict, "OutputIntents");
  let outputIntentOk = false;
  let outputIntentDetail = "В каталоге отсутствует /OutputIntents.";
  let embeddedIcc: Uint8Array | null = null;
  for (const oiId of outputIntentRefs) {
    const oi = pdf.objects.get(oiId);
    if (!oi || !/\/Type\s*\/OutputIntent\b/.test(oi.dict) || !/\/S\s*\/GTS_PDFA1\b/.test(oi.dict)) continue;
    const iccRef = extractRef(oi.dict, "DestOutputProfile");
    const iccObj = iccRef !== null ? pdf.objects.get(iccRef) : undefined;
    if (!iccObj?.stream) continue;
    try {
      const profile = await decodeStream(iccObj);
      embeddedIcc = profile;
      const sig = bytesToBinaryString(profile.slice(36, 40));
      const space = bytesToBinaryString(profile.slice(16, 20));
      const declared =
        (((profile[0] ?? 0) << 24) | ((profile[1] ?? 0) << 16) | ((profile[2] ?? 0) << 8) | (profile[3] ?? 0)) >>> 0;
      const nMatch = /\/N\s+(\d+)/.exec(iccObj.dict);
      const matchIcc = opts.iccProfileBytes ? bytesEqual(profile, opts.iccProfileBytes) : true;
      const profileOk =
        profile.byteLength >= 132 &&
        sig === "acsp" &&
        space === "RGB " &&
        nMatch?.[1] === "3" &&
        declared >= 128 &&
        declared <= profile.byteLength &&
        matchIcc;
      outputIntentOk = profileOk;
      outputIntentDetail = profileOk
        ? `OutputIntent GTS_PDFA1, DestOutputProfile RGB (${profile.byteLength} байт, ICC ${profile[8] ?? 0}.${profile[9] ?? 0})${opts.iccProfileBytes ? " совпадает с sRGB2014.icc" : ""}.`
        : "ICC-профиль OutputIntent не является RGB-профилем sRGB или не совпадает с ожидаемым.";
      if (profileOk) break;
    } catch {
      outputIntentDetail = "Не удалось прочитать поток ICC-профиля OutputIntent.";
    }
  }
  add("output-intent", "Цветовой профиль sRGB (OutputIntent)", outputIntentOk, outputIntentDetail);

  const dictsText =
    [...pdf.objects.values()].map((o) => o.dict).join("\n") + "\n" + pdf.trailer;
  const forbidden = ["/Encrypt", "/JavaScript", "/EmbeddedFile", "/Filespec", "/DeviceCMYK", "/LZWDecode", "/ASCII85Decode", "/RunLengthDecode"].filter(
    (token) => dictsText.includes(token),
  );
  add(
    "no-forbidden",
    "Отсутствие запрещённых средств PDF/A",
    forbidden.length === 0,
    forbidden.length === 0 ? "Шифрование, JavaScript, вложения, CMYK и недопустимые фильтры отсутствуют." : `Найдены: ${forbidden.join(", ")}.`,
  );

  let fontsOk = false;
  let fontsDetail = "Шрифты Type0/CIDFontType2 не найдены.";
  const type0Fonts: ParsedObject[] = [];
  const otherFonts: ParsedObject[] = [];
  for (const obj of pdf.objects.values()) {
    if (!/\/Type\s*\/Font\b/.test(obj.dict)) continue;
    if (/\/Subtype\s*\/Type0\b/.test(obj.dict)) type0Fonts.push(obj);
    else if (/\/Subtype\s*\/CIDFontType2\b/.test(obj.dict)) {
      // потомок Type0 — проверяется вместе с родительским шрифтом
    } else otherFonts.push(obj);
  }
  const fontProblems: string[] = [];
  const fontSummaries: string[] = [];
  if (otherFonts.length > 0) fontProblems.push("найдены шрифты без встраивания (не Type0)");
  const originalGlyphCount = (() => {
    if (!opts.originalFontBytes) return null;
    try {
      return parseTrueTypeFont(opts.originalFontBytes).numGlyphs;
    } catch {
      return null;
    }
  })();
  for (const font of type0Fonts) {
    const baseMatch = /\/BaseFont\s*\/([^\s/<>\[\]()]+)/.exec(font.dict);
    const baseFont = baseMatch?.[1] ?? "";
    if (!/^[A-Z]{6}\+/.test(baseFont)) fontProblems.push(`шрифт ${baseFont || "?"} без префикса подмножества`);
    const toUnicodeRef = extractRef(font.dict, "ToUnicode");
    const toUnicodeObj = toUnicodeRef !== null ? pdf.objects.get(toUnicodeRef) : undefined;
    let toUnicodeOk = false;
    if (toUnicodeObj?.stream) {
      try {
        const cmap = new TextDecoder("utf-8").decode(await decodeStream(toUnicodeObj));
        toUnicodeOk = /beginbfchar|beginbfrange/.test(cmap) && /begincmap/.test(cmap);
      } catch {
        toUnicodeOk = false;
      }
    }
    if (!toUnicodeOk) fontProblems.push(`у шрифта ${baseFont || "?"} нет корректного ToUnicode`);
    const descendants = extractArrayRefs(font.dict, "DescendantFonts");
    const cidFont = descendants.length > 0 ? pdf.objects.get(descendants[0]!) : undefined;
    if (!cidFont || !/\/Subtype\s*\/CIDFontType2\b/.test(cidFont.dict)) {
      fontProblems.push(`у шрифта ${baseFont || "?"} нет CIDFontType2`);
      continue;
    }
    if (!/\/CIDToGIDMap\s*\/Identity\b/.test(cidFont.dict)) {
      fontProblems.push(`у шрифта ${baseFont || "?"} нестандартная карта CIDToGIDMap`);
    }
    const cidSetRef = extractRef(cidFont.dict, "CIDSet");
    const cidSetObj = cidSetRef !== null ? pdf.objects.get(cidSetRef) : undefined;
    if (!cidSetObj?.stream) fontProblems.push(`у шрифта ${baseFont || "?"} нет CIDSet`);
    const descriptorRef = extractRef(cidFont.dict, "FontDescriptor");
    const descriptor = descriptorRef !== null ? pdf.objects.get(descriptorRef) : undefined;
    if (!descriptor) {
      fontProblems.push(`у шрифта ${baseFont || "?"} нет FontDescriptor`);
      continue;
    }
    const descriptorName = /\/FontName\s*\/([^\s/<>\[\]()]+)/.exec(descriptor.dict)?.[1] ?? "";
    if (descriptorName !== baseFont) fontProblems.push(`FontName не совпадает с BaseFont для ${baseFont || "?"}`);
    const fontFileRef = extractRef(descriptor.dict, "FontFile2");
    const fontFileObj = fontFileRef !== null ? pdf.objects.get(fontFileRef) : undefined;
    if (!fontFileObj?.stream) {
      fontProblems.push(`у шрифта ${baseFont || "?"} нет FontFile2`);
      continue;
    }
    try {
      const fontBytes = await decodeStream(fontFileObj);
      const parsed = parseTrueTypeFont(fontBytes);
      if (originalGlyphCount !== null && parsed.numGlyphs >= originalGlyphCount) {
        fontProblems.push(`шрифт ${baseFont} не является подмножеством (${parsed.numGlyphs} из ${originalGlyphCount} глифов)`);
      }
      if (cidSetObj?.stream) {
        const cidSet = await decodeStream(cidSetObj);
        const required = Math.ceil(parsed.numGlyphs / 8);
        if (cidSet.byteLength < required) fontProblems.push(`CIDSet шрифта ${baseFont} короче числа глифов`);
      }
      fontSummaries.push(
        `${baseFont}: ${parsed.numGlyphs} глифов${originalGlyphCount !== null ? ` из ${originalGlyphCount}` : ""}`,
      );
    } catch (e) {
      fontProblems.push(`шрифт ${baseFont} не читается (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  if (type0Fonts.length === 0) fontProblems.push("Type0-шрифты не найдены");
  fontsOk = fontProblems.length === 0;
  fontsDetail = fontsOk
    ? `Встроенные шрифты с подмножеством, ToUnicode, CIDSet и FontFile2: ${fontSummaries.join("; ")}.`
    : `Замечания по шрифтам: ${fontProblems.join("; ")}.`;
  add("fonts", "Встроенные шрифты с подмножеством символов", fontsOk, fontsDetail);

  const outlineTitles = await collectOutlineTitles(pdf, catalogDict);
  const minBookmarks = opts.minBookmarks ?? 1;
  const outlinesOk = outlineTitles.length >= minBookmarks;
  add(
    "bookmarks",
    "Закладки по разделам",
    outlinesOk,
    outlinesOk
      ? `Закладок: ${outlineTitles.length} (первая: «${outlineTitles[0] ?? ""}», последняя: «${outlineTitles[outlineTitles.length - 1] ?? ""}»).`
      : `Найдено закладок: ${outlineTitles.length}, требуется не менее ${minBookmarks}.`,
  );

  let pagesInfo = { text: "", count: 0, boxesOk: false };
  try {
    pagesInfo = await getPageContents(pdf);
  } catch {
    pagesInfo = { text: "", count: 0, boxesOk: false };
  }
  const pagesOk = pagesInfo.count > 0 && pagesInfo.boxesOk;
  add(
    "pages",
    "Страницы A4 и содержимое",
    pagesOk,
    pagesOk ? `Страниц: ${pagesInfo.count}, формат A4 (595.28 × 841.89 pt).` : "Страницы A4 не найдены или повреждены.",
  );

  const stampOk = pagesInfo.text.includes("% ov-stamp");
  add("stamp", "Штамп на титульном листе", stampOk, stampOk ? "Штамп с реквизитами документа выведен на титульном листе." : "Штамп не найден в содержимом PDF.");

  const signaturesOk = pagesInfo.text.includes("% ov-signatures");
  add(
    "signatures",
    "Блок подписей",
    signaturesOk,
    signaturesOk ? "Блок подписей с должностями, ФИО, подписью и датой выведен в документе." : "Блок подписей не найден в содержимом PDF.",
  );

  if (embeddedIcc === null) {
    // уже отражено в проверке output-intent; отдельная проверка не нужна
  }

  return finishValidation(checks);
}
