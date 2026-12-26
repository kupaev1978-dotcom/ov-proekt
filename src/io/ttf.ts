/**
 * Минимальный разбор TrueType-шрифта для встраивания в PDF (без внешних библиотек):
 * таблицы head, hhea, maxp, hmtx, cmap (форматы 4, 12, 6, 0), name.
 * Поддерживаются шрифты с квадратичными контурами (glyf), например DejaVu Sans.
 */

export interface TrueTypeFont {
  /** PostScript-имя шрифта для PDF. */
  postScriptName: string;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  numGlyphs: number;
  /** Идентификатор глифа для кодовой точки Unicode; 0 — глиф отсутствует. */
  glyphId(codePoint: number): number;
  /** Ширина продвижения глифа в единицах шрифта. */
  advanceWidth(gid: number): number;
}

function readTag(bytes: Uint8Array, off: number): string {
  return String.fromCharCode(bytes[off] ?? 0, bytes[off + 1] ?? 0, bytes[off + 2] ?? 0, bytes[off + 3] ?? 0);
}

interface TableRec {
  offset: number;
  length: number;
}

function parseName(bytes: Uint8Array, off: number, length: number): string | null {
  if (length < 6) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset + off, length);
  const count = dv.getUint16(2);
  const strOff = dv.getUint16(4);
  let fallback: string | null = null;
  for (let i = 0; i < count; i++) {
    const rec = 6 + i * 12;
    if (rec + 12 > length) break;
    const platform = dv.getUint16(rec);
    const nameId = dv.getUint16(rec + 6);
    if (nameId !== 6 && nameId !== 1) continue;
    const len = dv.getUint16(rec + 8);
    const start = strOff + dv.getUint16(rec + 10);
    if (start + len > length) continue;
    let text = "";
    if (platform === 3 || platform === 0) {
      for (let p = start; p + 1 < start + len; p += 2) text += String.fromCharCode(dv.getUint16(p));
    } else if (platform === 1) {
      for (let p = start; p < start + len; p++) text += String.fromCharCode(dv.getUint8(p));
    } else {
      continue;
    }
    text = text.trim();
    if (!text) continue;
    if (nameId === 6 && platform === 3) return text;
    if (!fallback) fallback = text;
  }
  return fallback;
}

interface CmapLookup {
  glyphId(cp: number): number;
}

function buildFormat4(bytes: Uint8Array, sub: number, length: number, dv: DataView): CmapLookup {
  if (length < 16) return { glyphId: () => 0 };
  const segCount = dv.getUint16(sub + 6) >> 1;
  const endBase = sub + 14;
  const startBase = endBase + segCount * 2 + 2;
  const deltaBase = startBase + segCount * 2;
  const rangeBase = deltaBase + segCount * 2;
  return {
    glyphId(cp: number): number {
      if (cp < 0 || cp > 0xffff) return 0;
      let lo = 0;
      let hi = segCount - 1;
      let seg = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const end = dv.getUint16(endBase + mid * 2);
        if (end >= cp) {
          seg = mid;
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }
      if (seg < 0) return 0;
      const start = dv.getUint16(startBase + seg * 2);
      if (start > cp) return 0;
      const delta = dv.getInt16(deltaBase + seg * 2);
      const rangeOff = dv.getUint16(rangeBase + seg * 2);
      if (rangeOff === 0) return (cp + delta) & 0xffff;
      const gidAddr = rangeBase + seg * 2 + rangeOff + (cp - start) * 2;
      if (gidAddr + 2 > bytes.byteLength) return 0;
      const gid = dv.getUint16(gidAddr);
      return gid === 0 ? 0 : (gid + delta) & 0xffff;
    },
  };
}

function buildFormat12(dv: DataView, sub: number, length: number): CmapLookup {
  if (length < 16) return { glyphId: () => 0 };
  const groups = dv.getUint32(sub + 12);
  const base = sub + 16;
  return {
    glyphId(cp: number): number {
      let lo = 0;
      let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = base + mid * 12;
        const start = dv.getUint32(g);
        const end = dv.getUint32(g + 4);
        if (cp >= start && cp <= end) return dv.getUint32(g + 8) + (cp - start);
        if (cp < start) hi = mid - 1;
        else lo = mid + 1;
      }
      return 0;
    },
  };
}

function buildFormat6(dv: DataView, sub: number, length: number): CmapLookup {
  if (length < 10) return { glyphId: () => 0 };
  const first = dv.getUint16(sub + 6);
  const count = dv.getUint16(sub + 8);
  return {
    glyphId(cp: number): number {
      if (cp < first || cp >= first + count) return 0;
      const addr = sub + 10 + (cp - first) * 2;
      return addr + 2 <= sub + length ? dv.getUint16(addr) : 0;
    },
  };
}

function buildFormat0(bytes: Uint8Array, sub: number, length: number): CmapLookup {
  return {
    glyphId(cp: number): number {
      if (cp < 0 || cp > 255) return 0;
      const addr = sub + 6 + cp;
      return addr < sub + length ? (bytes[addr] ?? 0) : 0;
    },
  };
}

function chooseCmap(bytes: Uint8Array, table: TableRec, dv: DataView): CmapLookup {
  const start = table.offset;
  if (table.length < 4) return { glyphId: () => 0 };
  const count = dv.getUint16(start + 2);
  let bestScore = -1;
  let bestLookup: CmapLookup = { glyphId: () => 0 };
  for (let i = 0; i < count; i++) {
    const rec = start + 4 + i * 8;
    if (rec + 8 > start + table.length) break;
    const platform = dv.getUint16(rec);
    const encoding = dv.getUint16(rec + 2);
    const sub = start + dv.getUint32(rec + 4);
    if (sub + 4 > start + table.length) continue;
    const format = dv.getUint16(sub);
    let length = 0;
    if (format === 12 || format === 8) length = dv.getUint32(sub + 4);
    else length = dv.getUint16(sub + 2);
    if (length === 0 || sub + length > bytes.byteLength) continue;
    let lookup: CmapLookup | null = null;
    if (format === 12) lookup = buildFormat12(dv, sub, length);
    else if (format === 4) lookup = buildFormat4(bytes, sub, length, dv);
    else if (format === 6) lookup = buildFormat6(dv, sub, length);
    else if (format === 0) lookup = buildFormat0(bytes, sub, length);
    if (!lookup) continue;
    let score = 0;
    if (platform === 3 && encoding === 10) score = 100;
    else if (platform === 0 && (encoding === 4 || encoding === 6)) score = 90;
    else if (platform === 3 && encoding === 1) score = 80;
    else if (platform === 0) score = 70;
    else if (platform === 3 && encoding === 0) score = 40;
    else score = 10;
    if (format === 4) score -= 5;
    if (score > bestScore) {
      bestScore = score;
      bestLookup = lookup;
    }
  }
  return bestLookup;
}

export function parseTrueTypeFont(bytes: Uint8Array): TrueTypeFont {
  if (bytes.byteLength < 12) throw new Error("Файл шрифта слишком мал или повреждён.");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sfnt = dv.getUint32(0);
  if (sfnt !== 0x00010000 && sfnt !== 0x74727565) {
    throw new Error("Поддерживаются только TrueType-шрифты (glyf).");
  }
  const numTables = dv.getUint16(4);
  const tables = new Map<string, TableRec>();
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > bytes.byteLength) throw new Error("Таблица шрифта выходит за границы файла.");
    const tag = readTag(bytes, rec);
    tables.set(tag, { offset: dv.getUint32(rec + 8), length: dv.getUint32(rec + 12) });
  }
  const head = tables.get("head");
  const hhea = tables.get("hhea");
  const maxp = tables.get("maxp");
  const hmtx = tables.get("hmtx");
  const cmap = tables.get("cmap");
  if (!head || !hhea || !maxp || !hmtx || !cmap) {
    throw new Error("В шрифте отсутствуют обязательные таблицы TrueType.");
  }
  const unitsPerEm = dv.getUint16(head.offset + 18);
  if (!(unitsPerEm > 0)) throw new Error("Некорректная таблица head шрифта.");
  const bbox: [number, number, number, number] = [
    dv.getInt16(head.offset + 36),
    dv.getInt16(head.offset + 38),
    dv.getInt16(head.offset + 40),
    dv.getInt16(head.offset + 42),
  ];
  const ascent = dv.getInt16(hhea.offset + 4);
  const descent = dv.getInt16(hhea.offset + 6);
  const numberOfHMetrics = dv.getUint16(hhea.offset + 34);
  const numGlyphs = dv.getUint16(maxp.offset + 4);
  let capHeight = Math.round(ascent * 0.8);
  const os2 = tables.get("OS/2");
  if (os2 && os2.length >= 90) {
    const version = dv.getUint16(os2.offset);
    if (version >= 2) {
      const cap = dv.getInt16(os2.offset + 88);
      if (cap > 0) capHeight = cap;
    }
  }
  const hmtxOff = hmtx.offset;
  const lastAdvance = numberOfHMetrics > 0 ? dv.getUint16(hmtxOff + (numberOfHMetrics - 1) * 4) : Math.round(unitsPerEm / 2);
  const nameTable = tables.get("name");
  let postScriptName = "OVReportFont";
  if (nameTable) {
    const parsed = parseName(bytes, nameTable.offset, nameTable.length);
    if (parsed) postScriptName = parsed.replace(/[^A-Za-z0-9-]/g, "");
  }
  if (!postScriptName) postScriptName = "OVReportFont";
  const lookup = chooseCmap(bytes, cmap, dv);
  return {
    postScriptName,
    unitsPerEm,
    ascent,
    descent,
    capHeight,
    bbox,
    numGlyphs,
    glyphId: (cp: number) => lookup.glyphId(cp),
    advanceWidth(gid: number): number {
      if (numberOfHMetrics <= 0) return lastAdvance;
      if (gid < numberOfHMetrics) return dv.getUint16(hmtxOff + gid * 4);
      return lastAdvance;
    },
  };
}
