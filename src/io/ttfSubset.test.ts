import { describe, it, expect } from "vitest";
import { loadTestFontBytes } from "./testFont";
import { parseTrueTypeFont } from "./ttf";
import { subsetTrueTypeFont } from "./ttfSubset";

describe("подмножество TrueType-шрифта для PDF/A", () => {
  it("оставляет только использованные глифы и сохраняет валидный sfnt", () => {
    const source = loadTestFontBytes();
    const full = parseTrueTypeFont(source);
    const chars = ["А", "Б", "В", "Ё", "Й", "я", "ё", "№", "—", "«", "»", "°", "≤", "ρ", "Δ", "Ω", "A", "1", " "];
    const baseOrder = [0];
    const unicodeByOrigGid = new Map<number, number>();
    for (const ch of chars) {
      const cp = ch.codePointAt(0) ?? 0;
      const gid = full.glyphId(cp);
      expect(gid, `глиф «${ch}»`).toBeGreaterThan(0);
      if (!baseOrder.includes(gid)) baseOrder.push(gid);
      if (!unicodeByOrigGid.has(gid)) unicodeByOrigGid.set(gid, cp);
    }

    const subset = subsetTrueTypeFont(source, baseOrder, "OVPROJ+DejaVuSans", unicodeByOrigGid);
    expect(subset.bytes.byteLength).toBeLessThan(source.byteLength / 2);
    expect(subset.glyphOrder.length).toBeGreaterThanOrEqual(baseOrder.length);

    const parsed = parseTrueTypeFont(subset.bytes);
    expect(parsed.numGlyphs).toBe(subset.glyphOrder.length);
    expect(parsed.numGlyphs).toBeLessThan(full.numGlyphs);
    for (const ch of chars) {
      const cp = ch.codePointAt(0) ?? 0;
      const origGid = full.glyphId(cp);
      const expectedNew = baseOrder.indexOf(origGid);
      expect(parsed.glyphId(cp)).toBe(expectedNew);
      if (expectedNew > 0) expect(parsed.advanceWidth(expectedNew)).toBe(full.advanceWidth(origGid));
    }

    // Проверка контрольной суммы всего sfnt: сумма 32-битных слов равна 0xB1B0AFBA.
    let sum = 0;
    const dv = new DataView(subset.bytes.buffer, subset.bytes.byteOffset, subset.bytes.byteLength);
    for (let i = 0; i + 4 <= subset.bytes.byteLength; i += 4) sum = (sum + dv.getUint32(i)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
  });
});
