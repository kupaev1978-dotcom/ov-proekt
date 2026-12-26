/**
 * Минимальный офлайн-парсер XLSX: читает первый лист книги.
 * Поддерживает сжатие ZIP store/deflate (через DecompressionStream) и строки sharedStrings / inlineStr.
 * Не требует внешних библиотек.
 */

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
}

function readZipEntries(data: ArrayBuffer): ZipEntry[] {
  const view = new DataView(data);
  const len = data.byteLength;
  let eocd = -1;
  const minPos = Math.max(0, len - 65557);
  for (let i = len - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Файл не является XLSX: не найден ZIP-заголовок.");
  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  let off = cdOffset;
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (off + 46 > len || view.getUint32(off, true) !== 0x02014b50) break;
    const method = view.getUint16(off + 10, true);
    const compressedSize = view.getUint32(off + 20, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOffset = view.getUint32(off + 42, true);
    const nameBytes = new Uint8Array(data, off + 46, nameLen);
    entries.push({ name: decoder.decode(nameBytes), method, compressedSize, localOffset });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function extractEntry(data: ArrayBuffer, entry: ZipEntry): Promise<Uint8Array> {
  const view = new DataView(data);
  const lo = entry.localOffset;
  if (lo + 30 > data.byteLength || view.getUint32(lo, true) !== 0x04034b50) {
    throw new Error("Повреждён ZIP-заголовок XLSX.");
  }
  const nameLen = view.getUint16(lo + 26, true);
  const extraLen = view.getUint16(lo + 28, true);
  const start = lo + 30 + nameLen + extraLen;
  const compressed = new Uint8Array(data, start, entry.compressedSize);
  if (entry.method === 0) return compressed;
  if (entry.method === 8) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Браузер не поддерживает распаковку XLSX (DecompressionStream).");
    }
    const generator = new DecompressionStream("deflate-raw");
    const stream = new Blob([compressed as unknown as BlobPart]).stream().pipeThrough(generator);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  throw new Error(`Неподдерживаемый метод сжатия XLSX: ${entry.method}.`);
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  const siRe = /<si[^>]*>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml))) {
    const inner = m[1] ?? "";
    let text = "";
    const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let t: RegExpExecArray | null;
    while ((t = tRe.exec(inner))) text += decodeXml(t[1] ?? "");
    out.push(text);
  }
  return out;
}

function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) continue;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

function parseSheetXml(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(xml))) {
    const inner = rm[1] ?? "";
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(inner))) {
      const attrs = cm[1] ?? "";
      const body = cm[2] ?? "";
      const refMatch = /r="([A-Z]+\d+)"/.exec(attrs);
      const typeMatch = /t="([^"]+)"/.exec(attrs);
      const type = typeMatch?.[1] ?? "n";
      let value = "";
      if (type === "inlineStr") {
        let t: RegExpExecArray | null;
        const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
        while ((t = tRe.exec(body))) value += decodeXml(t[1] ?? "");
      } else {
        const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/.exec(body);
        const raw = vMatch?.[1] ?? "";
        if (type === "s") {
          const idx = Number(raw);
          value = Number.isFinite(idx) ? shared[idx] ?? "" : "";
        } else {
          value = decodeXml(raw);
        }
      }
      const idx = refMatch ? Math.max(0, columnIndex(refMatch[1]!)) : cells.length;
      while (cells.length < idx) cells.push("");
      cells[idx] = value;
    }
    if (cells.some((c) => c !== "")) rows.push(cells);
  }
  return rows;
}

/** Разобрать XLSX в массив строк (первый лист). */
export async function parseXlsxRows(data: ArrayBuffer): Promise<string[][]> {
  const entries = readZipEntries(data);
  const wanted = new Map<string, ZipEntry>();
  for (const e of entries) wanted.set(e.name, e);

  const decoder = new TextDecoder();
  const readText = async (name: string): Promise<string | undefined> => {
    const entry = wanted.get(name);
    if (!entry) return undefined;
    const bytes = await extractEntry(data, entry);
    return decoder.decode(bytes);
  };

  const sharedXml = await readText("xl/sharedStrings.xml");
  const shared = parseSharedStrings(sharedXml);

  const sheetNames = entries
    .map((e) => e.name)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = Number(/sheet(\d+)/.exec(a)?.[1] ?? 0);
      const nb = Number(/sheet(\d+)/.exec(b)?.[1] ?? 0);
      return na - nb;
    });
  if (sheetNames.length === 0) throw new Error("В файле XLSX не найден лист.");
  const sheetXml = await readText(sheetNames[0]!);
  if (!sheetXml) throw new Error("Не удалось прочитать лист XLSX.");
  return parseSheetXml(sheetXml, shared);
}
