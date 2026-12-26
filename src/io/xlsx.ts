/**
 * Минимальный офлайн-парсер XLSX: читает первый лист книги.
 * Использует общий ZIP-модуль (store/deflate) и строки sharedStrings / inlineStr.
 */

import { readZipFiles } from "./zip";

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
  let files: Map<string, Uint8Array>;
  try {
    files = await readZipFiles(data);
  } catch (e) {
    throw new Error(`Файл не является XLSX: ${e instanceof Error ? e.message : String(e)}`);
  }
  const decoder = new TextDecoder();
  const sharedXml = files.has("xl/sharedStrings.xml") ? decoder.decode(files.get("xl/sharedStrings.xml")!) : undefined;
  const shared = parseSharedStrings(sharedXml);

  const sheetNames = [...files.keys()]
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = Number(/sheet(\d+)/.exec(a)?.[1] ?? 0);
      const nb = Number(/sheet(\d+)/.exec(b)?.[1] ?? 0);
      return na - nb;
    });
  if (sheetNames.length === 0) throw new Error("В файле XLSX не найден лист.");
  const sheetXml = decoder.decode(files.get(sheetNames[0]!)!);
  return parseSheetXml(sheetXml, shared);
}
