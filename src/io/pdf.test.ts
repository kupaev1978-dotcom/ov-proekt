import { describe, it, expect } from "vitest";
import { loadTestFontBytes } from "./testFont";
import { parseTrueTypeFont } from "./ttf";
import { A4_WIDTH_PT, PdfDocument } from "./pdf";
import { drawSvg } from "../report/svgToPdf";

function pdfText(bytes: Uint8Array): string {
  return new TextDecoder("latin1").decode(bytes);
}

describe("TrueType-шрифт и собственный PDF-генератор", () => {
  it("DejaVu Sans (OFL) читается: кириллица, греческие символы, метрики", () => {
    const bytes = loadTestFontBytes();
    const font = parseTrueTypeFont(bytes);
    expect(font.unitsPerEm).toBeGreaterThan(0);
    expect(font.numGlyphs).toBeGreaterThan(1000);
    expect(font.ascent).toBeGreaterThan(0);
    expect(font.descent).toBeLessThan(0);
    expect(font.capHeight).toBeGreaterThan(0);
    expect(font.bbox[2]).toBeGreaterThan(font.bbox[0]);
    for (const ch of ["А", "я", "ё", "№", "—", "«", "»", "°", "²", "≤", "≥", "ρ", "Δ", "Σ", "·"]) {
      const gid = font.glyphId(ch.codePointAt(0) ?? 0);
      expect(gid, `глиф для «${ch}»`).toBeGreaterThan(0);
      expect(font.advanceWidth(gid)).toBeGreaterThan(0);
    }
    expect(font.advanceWidth(font.glyphId(0x41))).toBeGreaterThan(0);
  });

  it("PDF-документ: A4, внедрённый шрифт, текст, векторная графика, изображение", async () => {
    const fontBytes = loadTestFontBytes();
    const doc = new PdfDocument(fontBytes, { title: "Проверка PDF", author: "ОВ-Проект" });
    const page = doc.addPage();
    expect(page.width).toBeCloseTo(A4_WIDTH_PT, 1);
    page.text("Проверка кириллицы: расход 1000 м³/ч, Δp ≤ 150 Па, ρ = 1,2 кг/м³, № 1", 42, 80, { size: 11 });
    page.text("Заголовок отчёта", 42, 110, { size: 16, bold: true });
    page.rect(42, 130, 200, 40, { fill: "#f1f5f9", stroke: "#cbd5e1", lineWidth: 0.5, radius: 4 });
    page.line(42, 180, 300, 180, { color: "#0f766e", width: 1, dash: [4, 3] });
    page.circle(100, 220, 8, { fill: "#0f766e" });
    page.path(
      [
        { type: "M", x: 50, y: 250 },
        { type: "L", x: 150, y: 250 },
        { type: "L", x: 100, y: 280 },
        { type: "Z" },
      ],
      { fill: "#d97706" },
    );
    drawSvg(
      page,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect x="1" y="1" width="98" height="48" fill="#ffffff" stroke="#94a3b8"/><text x="10" y="25" font-size="10" fill="#0f172a">Схема</text><path d="M10 40 L90 40" fill="none" stroke="#0f766e" stroke-width="2" stroke-dasharray="4 3"/></svg>`,
      42,
      300,
      300,
      150,
    );
    const page2 = doc.addPage();
    page2.image(
      { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), widthPx: 10, heightPx: 10, format: "jpeg" },
      42,
      80,
      100,
      100,
    );
    const bytes = await doc.build();
    const text = pdfText(bytes);
    expect(text.startsWith("%PDF-1.7")).toBe(true);
    expect(text).toContain("/Type /Font /Subtype /Type0");
    expect(text).toContain("/Encoding /Identity-H");
    expect(text).toContain("/FontFile2");
    expect(text).toContain("/ToUnicode");
    expect(text).toContain("/Type /Pages");
    expect(text).toContain("/Count 2");
    expect(text).toContain("/Subtype /Image");
    expect(text).toContain("/Filter /DCTDecode");
    expect(text).toContain("startxref");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(bytes.byteLength).toBeGreaterThan(100000);
  });

  it("SVG-разбор понимает основные элементы отчёта", async () => {
    const doc = new PdfDocument(loadTestFontBytes());
    const page = doc.addPage();
    drawSvg(
      page,
      `<svg viewBox="0 0 200 100"><rect x="0" y="0" width="200" height="100" fill="#ffffff"/><line x1="10" y1="80" x2="190" y2="80" stroke="#cbd5e1"/><circle cx="50" cy="50" r="5" fill="#0f766e"/><polyline points="20,70 60,40 100,60" fill="none" stroke="#2563eb" stroke-width="2"/><polygon points="120,20 160,20 140,50" fill="#f59e0b"/><text x="100" y="20" font-size="9" text-anchor="middle" fill="#0f172a">Подпись</text></svg>`,
      40,
      40,
      300,
      150,
    );
    const bytes = await doc.build();
    expect(pdfText(bytes)).toContain("/Count 1");
  });
});
