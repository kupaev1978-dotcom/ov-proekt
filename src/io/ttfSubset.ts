/**
 * Подмножество TrueType-шрифта для встраивания в PDF/A (без внешних библиотек):
 * оставляет только используемые глифы и их компоненты, пересобирает loca/glyf/hmtx,
 * создаёт минимальные cmap, name, post и корректные контрольные суммы sfnt.
 */

interface RawTable {
  offset: number;
  length: number;
}

export interface TrueTypeSubsetResult {
  bytes: Uint8Array;
  /** Итоговый порядок: индекс = новый GID, значение = исходный GID. */
  glyphOrder: number[];
}

function readTables(
  bytes: Uint8Array,
  dv: DataView,
): { tables: Map<string, RawTable>; numTables: number } {
  if (bytes.byteLength < 12) throw new Error("Шрифт слишком мал для подмножества.");
  const sfnt = dv.getUint32(0);
  if (sfnt !== 0x00010000 && sfnt !== 0x74727565) {
    throw new Error("Поддерживаются только TrueType-шрифты (glyf).");
  }
  const numTables = dv.getUint16(4);
  const tables = new Map<string, RawTable>();
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > bytes.byteLength) throw new Error("Таблица шрифта выходит за границы файла.");
    const tag = String.fromCharCode(bytes[rec] ?? 0, bytes[rec + 1] ?? 0, bytes[rec + 2] ?? 0, bytes[rec + 3] ?? 0);
    const offset = dv.getUint32(rec + 8);
    const length = dv.getUint32(rec + 12);
    if (offset + length > bytes.byteLength) throw new Error(`Таблица ${tag} выходит за границы шрифта.`);
    tables.set(tag, { offset, length });
  }
  return { tables, numTables };
}

function readUint16(bytes: Uint8Array, off: number): number {
  return ((bytes[off] ?? 0) << 8) | (bytes[off + 1] ?? 0);
}

function readInt16(bytes: Uint8Array, off: number): number {
  const v = readUint16(bytes, off);
  return v & 0x8000 ? v - 0x10000 : v;
}

function writeUint16(bytes: Uint8Array, off: number, value: number): void {
  bytes[off] = (value >>> 8) & 0xff;
  bytes[off + 1] = value & 0xff;
}

function writeUint32(bytes: Uint8Array, off: number, value: number): void {
  bytes[off] = (value >>> 24) & 0xff;
  bytes[off + 1] = (value >>> 16) & 0xff;
  bytes[off + 2] = (value >>> 8) & 0xff;
  bytes[off + 3] = value & 0xff;
}

interface GlyphComponent {
  /** Позиция поля glyphIndex внутри данных глифа. */
  pos: number;
  gid: number;
}

function parseComponents(data: Uint8Array): GlyphComponent[] {
  if (data.byteLength < 10) return [];
  const numContours = readInt16(data, 0);
  if (numContours >= 0) return [];
  const parts: GlyphComponent[] = [];
  let pos = 10;
  while (pos + 4 <= data.byteLength) {
    const flags = readUint16(data, pos);
    const gid = readUint16(data, pos + 2);
    parts.push({ pos: pos + 2, gid });
    pos += 4;
    pos += flags & 0x0001 ? 4 : 2; // ARG_1_AND_2_ARE_WORDS
    if (flags & 0x0008) pos += 2; // WE_HAVE_A_SCALE
    else if (flags & 0x0040) pos += 4; // WE_HAVE_AN_X_AND_Y_SCALE
    else if (flags & 0x0080) pos += 8; // WE_HAVE_A_TWO_BY_TWO
    if (!(flags & 0x0020)) break; // MORE_COMPONENTS
  }
  return parts;
}

function tableChecksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.byteLength; i += 4) {
    const b0 = data[i] ?? 0;
    const b1 = data[i + 1] ?? 0;
    const b2 = data[i + 2] ?? 0;
    const b3 = data[i + 3] ?? 0;
    const word = ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
    sum = (sum + word) >>> 0;
  }
  return sum;
}

function buildNameTable(subsetName: string): Uint8Array {
  const entries: { id: number; text: string }[] = [
    { id: 1, text: subsetName },
    { id: 2, text: "Regular" },
    { id: 4, text: subsetName },
    { id: 6, text: subsetName },
  ];
  const encoded = entries.map((e) => {
    const bytes = new Uint8Array(e.text.length * 2);
    for (let i = 0; i < e.text.length; i++) writeUint16(bytes, i * 2, e.text.charCodeAt(i));
    return { id: e.id, bytes };
  });
  const headerLen = 6 + encoded.length * 12;
  let stringOffset = headerLen;
  const records: Uint8Array[] = [];
  const strings: Uint8Array[] = [];
  for (const e of encoded) {
    const rec = new Uint8Array(12);
    const dv = new DataView(rec.buffer);
    dv.setUint16(0, 3, false); // Windows
    dv.setUint16(2, 1, false); // Unicode BMP
    dv.setUint16(4, 0x0409, false); // en-US
    dv.setUint16(6, e.id, false);
    dv.setUint16(8, e.bytes.byteLength, false);
    dv.setUint16(10, stringOffset - headerLen, false);
    records.push(rec);
    strings.push(e.bytes);
    stringOffset += e.bytes.byteLength;
  }
  const out = new Uint8Array(stringOffset);
  writeUint16(out, 0, 0); // format 0
  writeUint16(out, 2, encoded.length);
  writeUint16(out, 4, headerLen);
  let pos = 6;
  for (const rec of records) {
    out.set(rec, pos);
    pos += 12;
  }
  pos = headerLen;
  for (const s of strings) {
    out.set(s, pos);
    pos += s.byteLength;
  }
  return out;
}

function buildPostTable(source: Uint8Array | null): Uint8Array {
  const out = new Uint8Array(32);
  writeUint32(out, 0, 0x00030000);
  if (source && source.byteLength >= 16) {
    out.set(source.subarray(4, 16), 4);
  }
  return out;
}

function buildFormat4(pairs: { cp: number; gid: number }[]): Uint8Array {
  const segments: { start: number; end: number; delta: number }[] = [];
  for (const p of pairs) {
    if (p.cp < 0 || p.cp > 0xfffe) continue;
    const delta = (p.gid - p.cp) & 0xffff;
    const last = segments[segments.length - 1];
    if (last && p.cp === last.end + 1 && delta === last.delta && last.end < 0xfffe) {
      last.end = p.cp;
    } else {
      segments.push({ start: p.cp, end: p.cp, delta });
    }
  }
  segments.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const segCount = segments.length;
  const length = 16 + 8 * segCount;
  const out = new Uint8Array(length);
  const power = 2 ** Math.floor(Math.log2(segCount));
  writeUint16(out, 0, 4);
  writeUint16(out, 2, length);
  writeUint16(out, 4, 0);
  writeUint16(out, 6, segCount * 2);
  writeUint16(out, 8, power * 2);
  writeUint16(out, 10, Math.log2(power));
  writeUint16(out, 12, segCount * 2 - power * 2);
  const endBase = 14;
  const startBase = endBase + segCount * 2 + 2;
  const deltaBase = startBase + segCount * 2;
  const rangeBase = deltaBase + segCount * 2;
  for (let i = 0; i < segCount; i++) {
    const s = segments[i]!;
    writeUint16(out, endBase + i * 2, s.end);
    writeUint16(out, startBase + i * 2, s.start);
    writeUint16(out, deltaBase + i * 2, s.delta & 0xffff);
    writeUint16(out, rangeBase + i * 2, 0);
  }
  return out;
}

function buildFormat12(pairs: { cp: number; gid: number }[]): Uint8Array {
  const groups: { start: number; end: number; startGid: number }[] = [];
  for (const p of pairs) {
    const last = groups[groups.length - 1];
    if (last && p.cp === last.end + 1 && p.gid === last.startGid + (p.cp - last.start)) {
      last.end = p.cp;
    } else {
      groups.push({ start: p.cp, end: p.cp, startGid: p.gid });
    }
  }
  const out = new Uint8Array(16 + groups.length * 12);
  writeUint16(out, 0, 12);
  writeUint16(out, 2, 0);
  writeUint32(out, 4, out.byteLength);
  writeUint32(out, 8, 0);
  writeUint32(out, 12, groups.length);
  let pos = 16;
  for (const g of groups) {
    writeUint32(out, pos, g.start);
    writeUint32(out, pos + 4, g.end);
    writeUint32(out, pos + 8, g.startGid);
    pos += 12;
  }
  return out;
}

function buildCmap(
  origToNew: ReadonlyMap<number, number>,
  unicodeByOrigGid: ReadonlyMap<number, number> | undefined,
): Uint8Array {
  const byCp = new Map<number, number>();
  if (unicodeByOrigGid) {
    for (const [origGid, cp] of unicodeByOrigGid) {
      if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) continue;
      const newGid = origToNew.get(origGid);
      if (newGid === undefined || newGid === 0) continue;
      if (!byCp.has(cp)) byCp.set(cp, newGid);
    }
  }
  const pairs = [...byCp.entries()]
    .map(([cp, gid]) => ({ cp, gid }))
    .sort((a, b) => a.cp - b.cp);
  const hasNonBmp = pairs.some((p) => p.cp > 0xffff);
  const subtables: { platform: number; encoding: number; data: Uint8Array }[] = [
    { platform: 3, encoding: 1, data: buildFormat4(pairs) },
  ];
  if (hasNonBmp) {
    subtables.push({ platform: 3, encoding: 10, data: buildFormat12(pairs) });
  }
  const headerLen = 4 + subtables.length * 8;
  let total = headerLen;
  const offsets: number[] = [];
  for (const s of subtables) {
    offsets.push(total);
    total += s.data.byteLength;
  }
  const out = new Uint8Array(total);
  writeUint16(out, 0, 0);
  writeUint16(out, 2, subtables.length);
  let pos = 4;
  for (let i = 0; i < subtables.length; i++) {
    const s = subtables[i]!;
    writeUint16(out, pos, s.platform);
    writeUint16(out, pos + 2, s.encoding);
    writeUint32(out, pos + 4, offsets[i]!);
    out.set(s.data, offsets[i]!);
    pos += 8;
  }
  return out;
}

/**
 * Собрать подмножество TrueType-шрифта.
 * baseGlyphOrder[0] должен быть 0 (.notdef); baseGlyphOrder[i] — исходный GID для нового GID i.
 * Компоненты составных глифов добавляются автоматически в конец порядка.
 */
export function subsetTrueTypeFont(
  source: Uint8Array,
  baseGlyphOrder: number[],
  subsetName: string,
  unicodeByOrigGid?: ReadonlyMap<number, number>,
): TrueTypeSubsetResult {
  const dv = new DataView(source.buffer, source.byteOffset, source.byteLength);
  const { tables } = readTables(source, dv);
  const required = ["head", "hhea", "maxp", "hmtx", "loca", "glyf"] as const;
  for (const tag of required) {
    if (!tables.has(tag)) throw new Error(`В шрифте отсутствует таблица ${tag}.`);
  }
  const head = tables.get("head")!;
  const hhea = tables.get("hhea")!;
  const maxp = tables.get("maxp")!;
  const hmtx = tables.get("hmtx")!;
  const loca = tables.get("loca")!;
  const glyf = tables.get("glyf")!;

  if (head.length < 54 || hhea.length < 36 || maxp.length < 6) {
    throw new Error("Повреждены служебные таблицы шрифта.");
  }
  const numGlyphs = dv.getUint16(maxp.offset + 4);
  if (numGlyphs === 0) throw new Error("Шрифт не содержит глифов.");
  const indexToLocFormat = dv.getInt16(head.offset + 50);
  const offsets: number[] = [];
  for (let i = 0; i <= numGlyphs; i++) {
    let off: number;
    if (indexToLocFormat === 0) {
      if (loca.offset + (i + 1) * 2 > loca.offset + loca.length) off = glyf.length;
      else off = dv.getUint16(loca.offset + i * 2) * 2;
    } else {
      if (loca.offset + (i + 1) * 4 > loca.offset + loca.length) off = glyf.length;
      else off = dv.getUint32(loca.offset + i * 4);
    }
    offsets.push(Math.max(0, Math.min(off, glyf.length)));
  }
  const glyphData = (origGid: number): Uint8Array => {
    const gid = origGid >= 0 && origGid < numGlyphs ? origGid : 0;
    const start = offsets[gid] ?? 0;
    const end = Math.max(start, offsets[gid + 1] ?? start);
    return source.subarray(glyf.offset + start, glyf.offset + end);
  };

  const order: number[] = [];
  const origToNew = new Map<number, number>();
  const addOrig = (orig: number): number => {
    const gid = orig >= 0 && orig < numGlyphs ? orig : 0;
    const existing = origToNew.get(gid);
    if (existing !== undefined) return existing;
    const newGid = order.length;
    order.push(gid);
    origToNew.set(gid, newGid);
    return newGid;
  };
  addOrig(0);
  for (let i = 1; i < baseGlyphOrder.length; i++) addOrig(baseGlyphOrder[i] ?? 0);

  // Рекурсивно добавляем компоненты составных глифов (цикл по растущему массиву).
  for (let i = 0; i < order.length; i++) {
    const data = glyphData(order[i]!);
    for (const comp of parseComponents(data)) addOrig(comp.gid);
  }

  const glyphs: Uint8Array[] = [];
  for (const orig of order) {
    const raw = glyphData(orig);
    if (raw.byteLength === 0) {
      glyphs.push(new Uint8Array(0));
      continue;
    }
    const components = parseComponents(raw);
    if (components.length === 0) {
      glyphs.push(raw.slice());
      continue;
    }
    const copy = raw.slice();
    const cdv = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
    for (const comp of components) {
      const mapped = origToNew.get(comp.gid) ?? 0;
      cdv.setUint16(comp.pos, mapped, false);
    }
    glyphs.push(copy);
  }

  // glyf и loca (длинный формат, выравнивание глифов по 4 байта)
  const glyfChunks: Uint8Array[] = [];
  const newOffsets: number[] = [];
  let glyfLength = 0;
  for (const g of glyphs) {
    newOffsets.push(glyfLength);
    if (g.byteLength > 0) {
      glyfChunks.push(g);
      glyfLength += g.byteLength;
      const pad = (4 - (glyfLength % 4)) % 4;
      if (pad > 0) {
        glyfChunks.push(new Uint8Array(pad));
        glyfLength += pad;
      }
    }
  }
  newOffsets.push(glyfLength);
  const glyfData = new Uint8Array(glyfLength);
  let go = 0;
  for (const chunk of glyfChunks) {
    glyfData.set(chunk, go);
    go += chunk.byteLength;
  }
  const locaData = new Uint8Array((order.length + 1) * 4);
  for (let i = 0; i < newOffsets.length; i++) writeUint32(locaData, i * 4, newOffsets[i]!);

  // hmtx: для каждого нового глифа — advance и lsb исходного глифа
  const origNumHMetrics = dv.getUint16(hhea.offset + 34);
  const lastAdvance =
    origNumHMetrics > 0 && hmtx.offset + origNumHMetrics * 4 <= hmtx.offset + hmtx.length
      ? dv.getUint16(hmtx.offset + (origNumHMetrics - 1) * 4)
      : 0;
  const newHmtx = new Uint8Array(order.length * 4);
  for (let newGid = 0; newGid < order.length; newGid++) {
    const orig = order[newGid]!;
    let advance = lastAdvance;
    let lsb = 0;
    if (orig < origNumHMetrics) {
      if (hmtx.offset + orig * 4 + 4 <= hmtx.offset + hmtx.length) {
        advance = dv.getUint16(hmtx.offset + orig * 4);
        lsb = dv.getInt16(hmtx.offset + orig * 4 + 2);
      }
    } else {
      const lsbOff = hmtx.offset + origNumHMetrics * 4 + (orig - origNumHMetrics) * 2;
      if (lsbOff + 2 <= hmtx.offset + hmtx.length) lsb = dv.getInt16(lsbOff);
    }
    writeUint16(newHmtx, newGid * 4, Math.max(0, Math.min(0xffff, advance)));
    writeUint16(newHmtx, newGid * 4 + 2, lsb & 0xffff);
  }

  // head, hhea, maxp
  const headData = source.slice(head.offset, head.offset + 54);
  writeUint32(headData, 8, 0);
  writeUint16(headData, 50, 1);
  const hheaData = source.slice(hhea.offset, hhea.offset + 36);
  writeUint16(hheaData, 34, order.length);
  const maxpLen = Math.min(maxp.length, Math.max(6, maxp.length));
  const maxpData = source.slice(maxp.offset, maxp.offset + maxpLen);
  writeUint16(maxpData, 4, order.length);

  const tableMap = new Map<string, Uint8Array>();
  tableMap.set("head", headData);
  tableMap.set("hhea", hheaData);
  tableMap.set("maxp", maxpData);
  tableMap.set("hmtx", newHmtx);
  tableMap.set("loca", locaData);
  tableMap.set("glyf", glyfData);
  tableMap.set("cmap", buildCmap(origToNew, unicodeByOrigGid));
  tableMap.set("name", buildNameTable(subsetName));
  const os2 = tables.get("OS/2");
  if (os2) tableMap.set("OS/2", source.slice(os2.offset, os2.offset + os2.length));
  const post = tables.get("post");
  tableMap.set(
    "post",
    buildPostTable(post ? source.slice(post.offset, post.offset + post.length) : null),
  );
  for (const tag of ["cvt ", "fpgm", "prep", "gasp"]) {
    const t = tables.get(tag);
    if (t) tableMap.set(tag, source.slice(t.offset, t.offset + t.length));
  }

  const list = [...tableMap.entries()]
    .map(([tag, data]) => ({
      tag,
      data,
      checksum: tableChecksum(data),
    }))
    .sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));

  const numTables = list.length;
  const headerLen = 12 + 16 * numTables;
  let offset = headerLen;
  const records = list.map((t) => {
    const recOffset = offset;
    offset += (t.data.byteLength + 3) & ~3;
    return { ...t, offset: recOffset };
  });
  const out = new Uint8Array(offset);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, 0x00010000, false);
  odv.setUint16(4, numTables, false);
  const maxPower = 2 ** Math.floor(Math.log2(numTables));
  odv.setUint16(6, maxPower * 16, false);
  odv.setUint16(8, Math.log2(maxPower), false);
  odv.setUint16(10, numTables * 16 - maxPower * 16, false);
  let recPos = 12;
  for (const rec of records) {
    for (let i = 0; i < 4; i++) out[recPos + i] = rec.tag.charCodeAt(i) & 0xff;
    odv.setUint32(recPos + 4, rec.checksum, false);
    odv.setUint32(recPos + 8, rec.offset, false);
    odv.setUint32(recPos + 12, rec.data.byteLength, false);
    out.set(rec.data, rec.offset);
    recPos += 16;
  }
  const headRecord = records.find((r) => r.tag === "head");
  if (!headRecord) throw new Error("Не удалось собрать таблицу head подмножества.");
  const wholeChecksum = tableChecksum(out);
  const adjustment = (0xb1b0afba - wholeChecksum) >>> 0;
  writeUint32(out, headRecord.offset + 8, adjustment);
  return { bytes: out, glyphOrder: order };
}
