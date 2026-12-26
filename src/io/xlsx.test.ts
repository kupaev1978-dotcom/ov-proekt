import { describe, it, expect } from "vitest";
import { parseXlsxRows } from "./xlsx";

/** Собрать простой ZIP (метод store) для теста XLSX-парсера. */
function makeStoreZip(files: { name: string; text: string }[]): ArrayBuffer {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const name = enc.encode(f.name);
    const data = enc.encode(f.text);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    parts.push(local, data);

    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    central.push(cd);
    offset += local.length + data.length;
  }

  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of [...parts, ...central, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out.buffer;
}

const xmlEscape = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function makeXlsx(rows: string[][]): ArrayBuffer {
  const strings: string[] = [];
  const sharedIdx = (s: string): number => {
    const i = strings.indexOf(s);
    if (i >= 0) return i;
    strings.push(s);
    return strings.length - 1;
  };
  const cellRef = (r: number, c: number): string => {
    let n = c + 1;
    let letters = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return `${letters}${r + 1}`;
  };
  const rowXml = rows
    .map((row, r) => {
      const cells = row
        .map((val, c) => {
          if (val === "") return "";
          // чередуем sharedStrings и inlineStr, чтобы проверить оба пути
          if (c % 2 === 0) return `<c r="${cellRef(r, c)}" t="s"><v>${sharedIdx(val)}</v></c>`;
          return `<c r="${cellRef(r, c)}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");

  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${rowXml}</sheetData></worksheet>`;
  const shared = `<?xml version="1.0" encoding="UTF-8"?><sst count="${strings.length}" uniqueCount="${strings.length}">${strings
    .map((s) => `<si><t>${xmlEscape(s)}</t></si>`)
    .join("")}</sst>`;

  return makeStoreZip([
    { name: "xl/sharedStrings.xml", text: shared },
    { name: "xl/worksheets/sheet1.xml", text: sheet },
  ]);
}

describe("парсер XLSX", () => {
  it("читает строки, sharedStrings и inlineStr, русский текст", async () => {
    const buf = makeXlsx([
      ["Модель", "Расход", "Напор"],
      ["ДЕМО-Р-1500", "1500", "1200"],
      ["ДЕМО-Р-2500", "2500,5", "1400"],
    ]);
    const rows = await parseXlsxRows(buf);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual(["Модель", "Расход", "Напор"]);
    expect(rows[1]).toEqual(["ДЕМО-Р-1500", "1500", "1200"]);
    expect(rows[2]).toEqual(["ДЕМО-Р-2500", "2500,5", "1400"]);
  });

  it("сохраняет пустые ячейки по ссылке столбца", async () => {
    const buf = makeXlsx([
      ["A", "", "C"],
      ["", "B", ""],
    ]);
    const rows = await parseXlsxRows(buf);
    expect(rows[0]).toEqual(["A", "", "C"]);
    expect(rows[1]).toEqual(["", "B"]);
  });

  it("не-XLSX файл даёт понятную ошибку", async () => {
    await expect(parseXlsxRows(new TextEncoder().encode("not a zip").buffer)).rejects.toThrow("XLSX");
  });
});
