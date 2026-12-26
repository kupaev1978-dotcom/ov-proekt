/**
 * Собственный офлайн-генератор PDF (без внешних библиотек):
 * страницы A4, внедрённый TrueType-шрифт с кириллицей (Type0 / Identity-H; полный файл
 * или подмножество для PDF/A-2b), текст, векторная графика, JPEG-изображения, сжатие Flate,
 * XMP-метаданные, OutputIntent sRGB, закладки и идентификатор файла.
 */

import { parseTrueTypeFont, type TrueTypeFont } from "./ttf";
import { subsetTrueTypeFont } from "./ttfSubset";

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;

export type PdfColor = string;

export interface PdfImageAsset {
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  /** Встраивание без перекодирования: JPEG (DCTDecode). */
  format: "jpeg";
}

export interface PdfTextOptions {
  size: number;
  bold?: boolean;
  color?: PdfColor;
  align?: "left" | "center" | "right";
}

export interface PdfStrokeOptions {
  color?: PdfColor;
  width?: number;
  dash?: number[];
}

export interface PdfFillStrokeOptions {
  fill?: PdfColor;
  stroke?: PdfColor;
  lineWidth?: number;
  dash?: number[];
}

export interface PdfPathSegment {
  type: "M" | "L" | "C" | "Z";
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

export interface PdfDocumentMeta {
  title?: string;
  author?: string;
  subject?: string;
  creator?: string;
}

export interface PdfBookmark {
  title: string;
  pageIndex: number;
}

export interface PdfAOptions {
  iccProfileBytes: Uint8Array;
  outputConditionIdentifier?: string;
}

export interface PdfDocumentOptions {
  /** Подмножество встроенного шрифта (включается автоматически для PDF/A). */
  subsetFonts?: boolean;
  /** Параметры PDF/A-2b: XMP, OutputIntent sRGB, ID, подмножество шрифта. */
  pdfa?: PdfAOptions;
}

const FALLBACK_CHARS: Record<string, string> = {
  "≤": "<=",
  "≥": ">=",
  "≈": "~",
  "≠": "!=",
  "→": "->",
  "←": "<-",
  "↔": "<->",
  "×": "x",
  "·": ".",
  "…": "...",
  "—": "-",
  "–": "-",
  "‑": "-",
  "−": "-",
  "²": "2",
  "³": "3",
  "№": "N",
  "α": "a",
  "β": "b",
  "γ": "g",
  "δ": "d",
  "ε": "e",
  "ζ": "z",
  "η": "n",
  "θ": "t",
  "λ": "l",
  "μ": "m",
  "ν": "v",
  "ξ": "x",
  "π": "p",
  "ρ": "r",
  "σ": "s",
  "τ": "t",
  "φ": "f",
  "χ": "h",
  "ψ": "ps",
  "ω": "o",
  "Α": "A",
  "Β": "B",
  "Γ": "G",
  "Δ": "D",
  "Θ": "T",
  "Λ": "L",
  "Ξ": "X",
  "Π": "P",
  "Σ": "S",
  "Φ": "F",
  "Ψ": "PS",
  "Ω": "O",
};

function fmt(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const s = n.toFixed(2);
  return s.replace(/\.?0+$/, "") || "0";
}

function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function parseHexColor(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex) return fallback;
  const s = hex.trim();
  if (s.startsWith("#")) {
    const h = s.slice(1);
    if (h.length === 3) {
      const r = parseInt(h[0]! + h[0]!, 16);
      const g = parseInt(h[1]! + h[1]!, 16);
      const b = parseInt(h[2]! + h[2]!, 16);
      if ([r, g, b].every((v) => Number.isFinite(v))) return [r / 255, g / 255, b / 255];
    } else if (h.length === 6) {
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      if ([r, g, b].every((v) => Number.isFinite(v))) return [r / 255, g / 255, b / 255];
    }
  }
  const rgbMatch = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]) / 255;
    const g = Number(rgbMatch[2]) / 255;
    const b = Number(rgbMatch[3]) / 255;
    if ([r, g, b].every((v) => Number.isFinite(v))) return [r, g, b];
  }
  return fallback;
}

function colorOps(hex: string | undefined, stroke: boolean, fallback: [number, number, number] = [0, 0, 0]): string {
  const [r, g, b] = parseHexColor(hex, fallback);
  return `${fmt(r)} ${fmt(g)} ${fmt(b)} ${stroke ? "RG" : "rg"}`;
}

function pdfTextString(text: string): string {
  let isAscii = true;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) {
      isAscii = false;
      break;
    }
  }
  if (isAscii) {
    return `(${text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")})`;
  }
  let hex = "FEFF";
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return `<${hex}>`;
}

function utf16Hex(cp: number): string {
  if (cp <= 0xffff) return cp.toString(16).padStart(4, "0").toUpperCase();
  const v = cp - 0x10000;
  const hi = 0xd800 + (v >> 10);
  const lo = 0xdc00 + (v & 0x3ff);
  return hi.toString(16).padStart(4, "0").toUpperCase() + lo.toString(16).padStart(4, "0").toUpperCase();
}

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const cs = new CompressionStream("deflate");
    const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(cs);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatPdfDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

function formatXmpDate(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function hash32(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function makePdfId(seed: string, salt: number): string {
  let out = "";
  for (let k = 0; k < 4; k++) {
    const h = hash32(seed, (Math.imul(salt + 1, 0x9e3779b9) + Math.imul(k + 1, 0x85ebca6b)) >>> 0);
    out += h.toString(16).padStart(8, "0").toUpperCase();
  }
  return out;
}

function buildXmp(info: {
  title: string;
  author: string;
  subject: string;
  creator: string;
  producer: string;
  dateXmp: string;
}): string {
  const esc = xmlEscape;
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>2</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${esc(info.title)}</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>${esc(info.author)}</rdf:li></rdf:Seq></dc:creator>
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(info.subject)}</rdf:li></rdf:Alt></dc:description>
   <dc:language><rdf:Bag><rdf:li>ru-RU</rdf:li></rdf:Bag></dc:language>
   <xmp:CreatorTool>${esc(info.creator)}</xmp:CreatorTool>
   <xmp:CreateDate>${info.dateXmp}</xmp:CreateDate>
   <xmp:ModifyDate>${info.dateXmp}</xmp:ModifyDate>
   <pdf:Producer>${esc(info.producer)}</pdf:Producer>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
`;
}

function buildCidSet(glyphCount: number): Uint8Array {
  const bytes = new Uint8Array(Math.ceil(glyphCount / 8));
  for (let i = 0; i < glyphCount; i++) {
    const idx = i >> 3;
    bytes[idx] = (bytes[idx] ?? 0) | (0x80 >> (i & 7));
  }
  return bytes;
}

/** Встроенный шрифт: кодирует текст в глифы (или компактные CID для подмножества), ведёт ширины и ToUnicode. */
class EmbeddedPdfFont {
  readonly font: TrueTypeFont;
  readonly subset: boolean;
  private readonly spaceGid: number;
  private readonly questionGid: number;
  private readonly emittedToOrig = new Map<number, number>();
  private readonly emittedToUnicode = new Map<number, number>();
  private readonly origToEmitted = new Map<number, number>();
  private nextCid = 1;

  constructor(font: TrueTypeFont, subset: boolean) {
    this.font = font;
    this.subset = subset;
    this.spaceGid = font.glyphId(0x20);
    this.questionGid = font.glyphId(0x3f);
  }

  private addGlyph(origGid: number, cp: number): number {
    if (!this.subset) {
      if (!this.emittedToOrig.has(origGid)) {
        this.emittedToOrig.set(origGid, origGid);
        this.emittedToUnicode.set(origGid, cp);
      }
      return origGid;
    }
    if (origGid === 0) {
      if (!this.emittedToOrig.has(0)) {
        this.emittedToOrig.set(0, 0);
        this.emittedToUnicode.set(0, cp);
      }
      return 0;
    }
    let cid = this.origToEmitted.get(origGid);
    if (cid === undefined) {
      cid = this.nextCid++;
      this.origToEmitted.set(origGid, cid);
      this.emittedToOrig.set(cid, origGid);
      this.emittedToUnicode.set(cid, cp);
    }
    return cid;
  }

  private mapCodePoint(cp: number, out: number[]): void {
    let gid = this.font.glyphId(cp);
    if (gid === 0) {
      const ch = String.fromCodePoint(cp);
      const repl = FALLBACK_CHARS[ch];
      if (repl !== undefined) {
        for (const c of Array.from(repl)) {
          const rcp = c.codePointAt(0) ?? 0x3f;
          let rgid = this.font.glyphId(rcp);
          if (rgid === 0) rgid = this.questionGid || this.spaceGid;
          out.push(this.addGlyph(rgid, rcp));
        }
        return;
      }
      if (cp === 0x00a0 || cp === 0x2009 || cp === 0x202f) gid = this.spaceGid;
      else if (cp === 0x200b || cp === 0xfeff) return;
      else gid = this.questionGid;
      if (gid === 0) gid = this.spaceGid;
    }
    out.push(this.addGlyph(gid, cp));
  }

  encode(text: string): { glyphs: number[]; width1000: number } {
    const glyphs: number[] = [];
    for (const ch of Array.from(text)) {
      const cp = ch.codePointAt(0) ?? 0x3f;
      if (cp === 0x0a || cp === 0x0d) continue;
      if (cp === 0x09) {
        for (let i = 0; i < 4; i++) this.mapCodePoint(0x20, glyphs);
        continue;
      }
      if (cp < 0x20) continue;
      this.mapCodePoint(cp, glyphs);
    }
    let advance = 0;
    for (const id of glyphs) {
      const orig = this.emittedToOrig.get(id) ?? id;
      advance += this.font.advanceWidth(orig);
    }
    return { glyphs, width1000: (advance * 1000) / this.font.unitsPerEm };
  }

  width(text: string, size: number): number {
    return (this.encode(text).width1000 * size) / 1000;
  }

  usedIds(): number[] {
    return [...this.emittedToOrig.keys()].sort((a, b) => a - b);
  }

  origGidFor(emittedId: number): number {
    return this.emittedToOrig.get(emittedId) ?? emittedId;
  }

  unicodeFor(emittedId: number): number {
    return this.emittedToUnicode.get(emittedId) ?? 0x3f;
  }

  unicodeByOrigGid(): Map<number, number> {
    const map = new Map<number, number>();
    for (const [emittedId, origGid] of this.emittedToOrig) {
      const cp = this.emittedToUnicode.get(emittedId);
      if (cp !== undefined && !map.has(origGid)) map.set(origGid, cp);
    }
    return map;
  }
}

type PdfObject = string | { kind: "stream"; dict: string; data: Uint8Array; compress: boolean };

class PdfObjectStore {
  private objects: (PdfObject | null)[] = [];

  alloc(): number {
    this.objects.push(null);
    return this.objects.length;
  }

  set(id: number, obj: PdfObject): void {
    this.objects[id - 1] = obj;
  }

  get count(): number {
    return this.objects.length;
  }

  all(): (PdfObject | null)[] {
    return this.objects;
  }
}

export class PdfPage {
  readonly ops: string[] = [];
  readonly xobjects = new Map<string, number>();
  private readonly doc: PdfDocument;

  constructor(doc: PdfDocument) {
    this.doc = doc;
  }

  get width(): number {
    return A4_WIDTH_PT;
  }

  get height(): number {
    return A4_HEIGHT_PT;
  }

  textWidth(text: string, size: number): number {
    return this.doc.fontWidth(text, size);
  }

  text(text: string, x: number, yBaselineTop: number, opts: PdfTextOptions): void {
    if (!text) return;
    const size = opts.size;
    const encoded = this.doc.encode(text);
    if (encoded.glyphs.length === 0) return;
    const widthPt = (encoded.width1000 * size) / 1000;
    let xStart = x;
    if (opts.align === "center") xStart = x - widthPt / 2;
    else if (opts.align === "right") xStart = x - widthPt;
    const hex = encoded.glyphs.map((g) => g.toString(16).padStart(4, "0")).join("");
    const yPdf = this.height - yBaselineTop;
    const color = opts.color ?? "#0f172a";
    if (opts.bold) this.ops.push("q");
    this.ops.push(colorOps(color, false));
    if (opts.bold) {
      this.ops.push(colorOps(color, true));
      this.ops.push(`${fmt(size * 0.035)} w`);
    }
    this.ops.push("BT");
    this.ops.push(`/F1 ${fmt(size)} Tf`);
    if (opts.bold) this.ops.push("2 Tr");
    this.ops.push(`1 0 0 1 ${fmt(xStart)} ${fmt(yPdf)} Tm`);
    this.ops.push(`<${hex}> Tj`);
    if (opts.bold) this.ops.push("0 Tr");
    this.ops.push("ET");
    if (opts.bold) this.ops.push("Q");
  }

  line(x1: number, y1: number, x2: number, y2: number, opts: PdfStrokeOptions = {}): void {
    const color = opts.color ?? "#0f172a";
    const width = opts.width ?? 1;
    this.ops.push("q");
    this.ops.push(colorOps(color, true));
    this.ops.push(`${fmt(width)} w`);
    if (opts.dash && opts.dash.length > 0) this.ops.push(`[${opts.dash.map(fmt).join(" ")}] 0 d`);
    this.ops.push(`${fmt(x1)} ${fmt(this.height - y1)} m`);
    this.ops.push(`${fmt(x2)} ${fmt(this.height - y2)} l`);
    this.ops.push("S");
    this.ops.push("Q");
  }

  rect(x: number, y: number, w: number, h: number, opts: PdfFillStrokeOptions & { radius?: number } = {}): void {
    const yPdf = this.height - (y + h);
    this.ops.push("q");
    if (opts.fill) this.ops.push(colorOps(opts.fill, false));
    if (opts.stroke) {
      this.ops.push(colorOps(opts.stroke, true));
      this.ops.push(`${fmt(opts.lineWidth ?? 1)} w`);
      if (opts.dash && opts.dash.length > 0) this.ops.push(`[${opts.dash.map(fmt).join(" ")}] 0 d`);
    }
    const r = Math.max(0, Math.min(opts.radius ?? 0, Math.min(w, h) / 2));
    if (r > 0) {
      const k = r * 0.5523;
      const p = (px: number, py: number) => `${fmt(px)} ${fmt(py)}`;
      this.ops.push(`${p(x + r, yPdf)} m`);
      this.ops.push(`${p(x + w - r, yPdf)} l`);
      this.ops.push(`${p(x + w - r + k, yPdf)} ${p(x + w, yPdf + r - k)} ${p(x + w, yPdf + r)} c`);
      this.ops.push(`${p(x + w, yPdf + h - r)} l`);
      this.ops.push(`${p(x + w, yPdf + h - r + k)} ${p(x + w - r + k, yPdf + h)} ${p(x + w - r, yPdf + h)} c`);
      this.ops.push(`${p(x + r, yPdf + h)} l`);
      this.ops.push(`${p(x + r - k, yPdf + h)} ${p(x, yPdf + h - r + k)} ${p(x, yPdf + h - r)} c`);
      this.ops.push(`${p(x, yPdf + r)} l`);
      this.ops.push(`${p(x, yPdf + r - k)} ${p(x + r - k, yPdf)} ${p(x + r, yPdf)} c`);
      this.ops.push("h");
    } else {
      this.ops.push(`${fmt(x)} ${fmt(yPdf)} ${fmt(w)} ${fmt(h)} re`);
    }
    if (opts.fill && opts.stroke) this.ops.push("B");
    else if (opts.fill) this.ops.push("f");
    else if (opts.stroke) this.ops.push("S");
    else this.ops.push("n");
    this.ops.push("Q");
  }

  circle(cx: number, cy: number, r: number, opts: PdfFillStrokeOptions = {}): void {
    const k = r * 0.5523;
    this.path(
      [
        { type: "M", x: cx + r, y: cy },
        { type: "C", x1: cx + r, y1: cy + k, x2: cx + k, y2: cy + r, x: cx, y: cy + r },
        { type: "C", x1: cx - k, y1: cy + r, x2: cx - r, y2: cy + k, x: cx - r, y: cy },
        { type: "C", x1: cx - r, y1: cy - k, x2: cx - k, y2: cy - r, x: cx, y: cy - r },
        { type: "C", x1: cx + k, y1: cy - r, x2: cx + r, y2: cy - k, x: cx + r, y: cy },
        { type: "Z" },
      ],
      opts,
    );
  }

  path(segments: PdfPathSegment[], opts: PdfFillStrokeOptions = {}): void {
    if (segments.length === 0) return;
    this.ops.push("q");
    if (opts.fill) this.ops.push(colorOps(opts.fill, false));
    if (opts.stroke) {
      this.ops.push(colorOps(opts.stroke, true));
      this.ops.push(`${fmt(opts.lineWidth ?? 1)} w`);
      if (opts.dash && opts.dash.length > 0) this.ops.push(`[${opts.dash.map(fmt).join(" ")}] 0 d`);
    }
    for (const seg of segments) {
      if (seg.type === "M") this.ops.push(`${fmt(seg.x ?? 0)} ${fmt(this.height - (seg.y ?? 0))} m`);
      else if (seg.type === "L") this.ops.push(`${fmt(seg.x ?? 0)} ${fmt(this.height - (seg.y ?? 0))} l`);
      else if (seg.type === "C") {
        this.ops.push(
          `${fmt(seg.x1 ?? 0)} ${fmt(this.height - (seg.y1 ?? 0))} ${fmt(seg.x2 ?? 0)} ${fmt(this.height - (seg.y2 ?? 0))} ${fmt(seg.x ?? 0)} ${fmt(this.height - (seg.y ?? 0))} c`,
        );
      } else {
        this.ops.push("h");
      }
    }
    if (opts.fill && opts.stroke) this.ops.push("B");
    else if (opts.fill) this.ops.push("f");
    else if (opts.stroke) this.ops.push("S");
    else this.ops.push("n");
    this.ops.push("Q");
  }

  image(asset: PdfImageAsset, x: number, y: number, w: number, h: number): void {
    const name = this.doc.registerImage(this, asset);
    const yPdf = this.height - (y + h);
    this.ops.push("q");
    this.ops.push(`${fmt(w)} 0 0 ${fmt(h)} ${fmt(x)} ${fmt(yPdf)} cm`);
    this.ops.push(`/${name} Do`);
    this.ops.push("Q");
  }

  save(): void {
    this.ops.push("q");
  }

  restore(): void {
    this.ops.push("Q");
  }

  clipRect(x: number, y: number, w: number, h: number): void {
    this.ops.push(`${fmt(x)} ${fmt(this.height - (y + h))} ${fmt(w)} ${fmt(h)} re W n`);
  }

  raw(op: string): void {
    this.ops.push(op);
  }
}

export class PdfDocument {
  readonly font: TrueTypeFont;
  readonly pages: PdfPage[] = [];
  private readonly embeddedFont: EmbeddedPdfFont;
  private readonly store = new PdfObjectStore();
  private readonly meta: PdfDocumentMeta;
  private readonly options: PdfDocumentOptions;
  private readonly subset: boolean;
  private readonly bookmarks: PdfBookmark[] = [];
  private readonly catalogId: number;
  private readonly pagesId: number;
  private readonly infoId: number;
  private readonly fontId: number;
  private readonly cidFontId: number;
  private readonly descriptorId: number;
  private readonly fontFileId: number;
  private readonly toUnicodeId: number;
  private imageCounter = 0;
  private readonly fontBytes: Uint8Array;

  constructor(fontBytes: Uint8Array, meta: PdfDocumentMeta = {}, options: PdfDocumentOptions = {}) {
    this.fontBytes = fontBytes;
    this.meta = meta;
    this.options = options;
    this.subset = options.subsetFonts ?? Boolean(options.pdfa);
    this.font = parseTrueTypeFont(fontBytes);
    this.embeddedFont = new EmbeddedPdfFont(this.font, this.subset);
    this.catalogId = this.store.alloc();
    this.pagesId = this.store.alloc();
    this.infoId = this.store.alloc();
    this.fontId = this.store.alloc();
    this.cidFontId = this.store.alloc();
    this.descriptorId = this.store.alloc();
    this.fontFileId = this.store.alloc();
    this.toUnicodeId = this.store.alloc();
  }

  addPage(): PdfPage {
    const page = new PdfPage(this);
    this.pages.push(page);
    return page;
  }

  addBookmark(title: string, pageIndex: number): void {
    const text = title.trim();
    if (!text || this.pages.length === 0) return;
    const idx = Math.max(0, Math.min(this.pages.length - 1, Math.round(pageIndex)));
    this.bookmarks.push({ title: text, pageIndex: idx });
  }

  encode(text: string): { glyphs: number[]; width1000: number } {
    return this.embeddedFont.encode(text);
  }

  fontWidth(text: string, size: number): number {
    return this.embeddedFont.width(text, size);
  }

  registerImage(page: PdfPage, asset: PdfImageAsset): string {
    const name = `Im${++this.imageCounter}`;
    const id = this.store.alloc();
    const dict = [
      "/Type /XObject",
      "/Subtype /Image",
      `/Width ${Math.max(1, Math.round(asset.widthPx))}`,
      `/Height ${Math.max(1, Math.round(asset.heightPx))}`,
      "/ColorSpace /DeviceRGB",
      "/BitsPerComponent 8",
      "/Filter /DCTDecode",
    ].join(" ");
    this.store.set(id, { kind: "stream", dict, data: asset.bytes, compress: false });
    page.xobjects.set(name, id);
    return name;
  }

  private finalizeFontObjects(): void {
    const f = this.font;
    const scale = (v: number) => (v * 1000) / f.unitsPerEm;
    const usedIds = this.embeddedFont.usedIds();
    const widths: string[] = [];
    for (const id of usedIds) {
      const w = Math.round(scale(f.advanceWidth(this.embeddedFont.origGidFor(id))));
      widths.push(`${id} [${w}]`);
    }
    const wArray = widths.length > 0 ? `[${widths.join(" ")}]` : "[]";
    const bbox = f.bbox.map((v) => Math.round(scale(v))).join(" ");

    let fontName = `/${f.postScriptName}`;
    let fontProgram: Uint8Array = this.fontBytes;
    let subsetGlyphCount = 0;
    if (this.subset) {
      const prefix = "OVPROJ";
      const subsetName = `${prefix}+${f.postScriptName}`;
      fontName = `/${subsetName}`;
      const maxCid = usedIds.reduce((m, id) => Math.max(m, id), 0);
      const order: number[] = [0];
      for (let cid = 1; cid <= maxCid; cid++) order.push(this.embeddedFont.origGidFor(cid));
      const subset = subsetTrueTypeFont(this.fontBytes, order, subsetName, this.embeddedFont.unicodeByOrigGid());
      fontProgram = subset.bytes;
      subsetGlyphCount = subset.glyphOrder.length;
    }
    let cidSetRef = "";
    if (this.subset && subsetGlyphCount > 0) {
      const cidSetId = this.store.alloc();
      this.store.set(cidSetId, { kind: "stream", dict: "", data: buildCidSet(subsetGlyphCount), compress: true });
      cidSetRef = ` /CIDSet ${cidSetId} 0 R`;
    }

    this.store.set(
      this.fontId,
      `<< /Type /Font /Subtype /Type0 /BaseFont ${fontName} /Encoding /Identity-H /DescendantFonts [${this.cidFontId} 0 R] /ToUnicode ${this.toUnicodeId} 0 R >>`,
    );
    this.store.set(
      this.cidFontId,
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${fontName} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${this.descriptorId} 0 R /CIDToGIDMap /Identity /DW 1000 /W ${wArray}${cidSetRef} >>`,
    );
    this.store.set(
      this.descriptorId,
      `<< /Type /FontDescriptor /FontName ${fontName} /Flags 32 /FontBBox [${bbox}] /ItalicAngle 0 /Ascent ${Math.round(scale(f.ascent))} /Descent ${Math.round(scale(f.descent))} /CapHeight ${Math.round(scale(f.capHeight))} /StemV 80 /FontFile2 ${this.fontFileId} 0 R >>`,
    );
    this.store.set(this.fontFileId, {
      kind: "stream",
      dict: `/Length1 ${fontProgram.byteLength}`,
      data: fontProgram,
      compress: true,
    });
    const cmapLines: string[] = [];
    for (let i = 0; i < usedIds.length; i += 100) {
      const chunk = usedIds.slice(i, i + 100);
      cmapLines.push(`${chunk.length} beginbfchar`);
      for (const id of chunk) {
        const cp = this.embeddedFont.unicodeFor(id);
        cmapLines.push(`<${id.toString(16).padStart(4, "0").toUpperCase()}> <${utf16Hex(cp)}>`);
      }
      cmapLines.push("endbfchar");
    }
    const toUnicode = [
      "/CIDInit /ProcSet findresource begin",
      "12 dict begin",
      "begincmap",
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
      "/CMapName /Adobe-Identity-UCS def",
      "/CMapType 2 def",
      "1 begincodespacerange",
      "<0000> <FFFF>",
      "endcodespacerange",
      ...cmapLines,
      "endcmap",
      "CMapName currentdict /CMap defineresource pop",
      "end",
      "end",
      "",
    ].join("\n");
    this.store.set(this.toUnicodeId, {
      kind: "stream",
      dict: "",
      data: ascii(toUnicode),
      compress: true,
    });
  }

  async build(): Promise<Uint8Array> {
    this.finalizeFontObjects();
    const pageIds: number[] = [];
    for (const page of this.pages) {
      const contentBytes = ascii(`${page.ops.join("\n")}\n`);
      const contentId = this.store.alloc();
      this.store.set(contentId, { kind: "stream", dict: "", data: contentBytes, compress: true });
      const xobjEntries = [...page.xobjects.entries()].map(([name, id]) => `/${name} ${id} 0 R`).join(" ");
      const resources = `<< /Font << /F1 ${this.fontId} 0 R >>${xobjEntries ? ` /XObject << ${xobjEntries} >>` : ""} >>`;
      const pageId = this.store.alloc();
      this.store.set(
        pageId,
        `<< /Type /Page /Parent ${this.pagesId} 0 R /MediaBox [0 0 ${fmt(A4_WIDTH_PT)} ${fmt(A4_HEIGHT_PT)}] /Resources ${resources} /Contents ${contentId} 0 R >>`,
      );
      pageIds.push(pageId);
    }
    this.store.set(
      this.pagesId,
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`,
    );

    let outlinesRef = "";
    if (this.bookmarks.length > 0 && pageIds.length > 0) {
      const rootId = this.store.alloc();
      const itemIds = this.bookmarks.map(() => this.store.alloc());
      this.bookmarks.forEach((bm, i) => {
        const id = itemIds[i]!;
        const pageIndex = Math.max(0, Math.min(pageIds.length - 1, bm.pageIndex));
        const prev = i > 0 ? ` /Prev ${itemIds[i - 1]!} 0 R` : "";
        const next = i < itemIds.length - 1 ? ` /Next ${itemIds[i + 1]!} 0 R` : "";
        this.store.set(
          id,
          `<< /Title ${pdfTextString(bm.title)} /Parent ${rootId} 0 R${prev}${next} /Dest [${pageIds[pageIndex]!} 0 R /Fit] >>`,
        );
      });
      this.store.set(
        rootId,
        `<< /Type /Outlines /First ${itemIds[0]!} 0 R /Last ${itemIds[itemIds.length - 1]!} 0 R /Count ${itemIds.length} >>`,
      );
      outlinesRef = ` /Outlines ${rootId} 0 R /PageMode /UseOutlines`;
    }

    const now = new Date();
    const pdfDate = formatPdfDate(now);
    const xmpDate = formatXmpDate(now);
    const pdfa = this.options.pdfa;
    let pdfaRefs = "";
    let title = this.meta.title;
    let author = this.meta.author;
    let subject = this.meta.subject;
    const creator = this.meta.creator ?? "ОВ-Проект";
    const producer = "ОВ-Проект — собственный генератор PDF";
    const infoEntries: string[] = [];

    if (pdfa) {
      title = title?.trim() || "Документ";
      author = author?.trim() || "ОВ-Проект";
      subject = subject?.trim() || "Отчёт по проекту";
      if (!pdfa.iccProfileBytes || pdfa.iccProfileBytes.byteLength < 128) {
        throw new Error("Для PDF/A-2b требуется ICC-профиль sRGB.");
      }
      const condition = pdfa.outputConditionIdentifier ?? "sRGB IEC61966-2.1";
      const metadataId = this.store.alloc();
      const xmp = buildXmp({ title, author, subject, creator, producer, dateXmp: xmpDate });
      this.store.set(metadataId, {
        kind: "stream",
        dict: "/Type /Metadata /Subtype /XML",
        data: ascii(xmp),
        compress: false,
      });
      const iccId = this.store.alloc();
      this.store.set(iccId, {
        kind: "stream",
        dict: "/N 3 /Alternate /DeviceRGB",
        data: pdfa.iccProfileBytes,
        compress: false,
      });
      const outputIntentId = this.store.alloc();
      this.store.set(
        outputIntentId,
        `<< /Type /OutputIntent /S /GTS_PDFA1 /OutputConditionIdentifier ${pdfTextString(condition)} /Info ${pdfTextString(condition)} /RegistryName (http://www.color.org) /DestOutputProfile ${iccId} 0 R >>`,
      );
      pdfaRefs = ` /Metadata ${metadataId} 0 R /OutputIntents [${outputIntentId} 0 R]`;
      infoEntries.push(
        `/Title ${pdfTextString(title)}`,
        `/Author ${pdfTextString(author)}`,
        `/Subject ${pdfTextString(subject)}`,
        `/Creator ${pdfTextString(creator)}`,
        `/Producer ${pdfTextString(producer)}`,
        `/CreationDate (${pdfDate})`,
        `/ModDate (${pdfDate})`,
      );
    } else {
      if (title) infoEntries.push(`/Title ${pdfTextString(title)}`);
      if (author) infoEntries.push(`/Author ${pdfTextString(author)}`);
      if (subject) infoEntries.push(`/Subject ${pdfTextString(subject)}`);
      infoEntries.push(`/Creator ${pdfTextString(creator)}`);
      infoEntries.push(`/Producer ${pdfTextString(producer)}`);
      infoEntries.push(`/CreationDate (${pdfDate})`);
    }
    this.store.set(this.infoId, `<< ${infoEntries.join(" ")} >>`);

    const catalogEntries = ["/Type /Catalog", `/Pages ${this.pagesId} 0 R`];
    if (outlinesRef) catalogEntries.push(outlinesRef.trim());
    if (pdfaRefs) catalogEntries.push(pdfaRefs.trim());
    if (pdfa) catalogEntries.push("/Lang (ru-RU)");
    this.store.set(this.catalogId, `<< ${catalogEntries.join(" ")} >>`);

    const chunks: Uint8Array[] = [];
    let offset = 0;
    const push = (data: Uint8Array) => {
      chunks.push(data);
      offset += data.byteLength;
    };
    const pushText = (text: string) => push(ascii(text));
    pushText("%PDF-1.7\n");
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const objects = this.store.all();
    const offsets: number[] = new Array(objects.length + 1).fill(0);
    for (let i = 0; i < objects.length; i++) {
      const obj = objects[i];
      if (!obj) continue;
      const id = i + 1;
      offsets[id] = offset;
      pushText(`${id} 0 obj\n`);
      if (typeof obj === "string") {
        pushText(obj);
        pushText("\nendobj\n");
      } else {
        let data = obj.data;
        let filter = "";
        if (obj.compress) {
          const compressed = await deflate(data);
          if (compressed && compressed.byteLength < data.byteLength) {
            data = compressed;
            filter = " /Filter /FlateDecode";
          }
        }
        const dict = `<< ${obj.dict}${obj.dict ? " " : ""}/Length ${data.byteLength}${filter} >>`;
        pushText(`${dict}\nstream\n`);
        push(data);
        pushText("\nendstream\nendobj\n");
      }
    }
    const xrefOffset = offset;
    pushText(`xref\n0 ${objects.length + 1}\n`);
    pushText("0000000000 65535 f \n");
    for (let id = 1; id <= objects.length; id++) {
      pushText(`${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`);
    }
    const trailerId = pdfa
      ? ` /ID [<${makePdfId(`${title ?? ""}|${author ?? ""}|${pdfDate}`, 0)}> <${makePdfId(`${title ?? ""}|${author ?? ""}|${pdfDate}`, 1)}>]`
      : "";
    pushText(
      `trailer\n<< /Size ${objects.length + 1} /Root ${this.catalogId} 0 R /Info ${this.infoId} 0 R${trailerId} >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
    );
    const total = chunks.reduce((s, c) => s + c.byteLength, 0);
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.byteLength;
    }
    return out;
  }
}
