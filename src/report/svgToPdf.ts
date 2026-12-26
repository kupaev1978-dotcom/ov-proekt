/**
 * Перенос векторных SVG-графиков отчёта в PDF: разбор простого SVG (rect, line, circle,
 * polyline/polygon, path, text) и отрисовка командами страницы PDF без растеризации.
 */

import type { PdfImageAsset, PdfPage, PdfPathSegment } from "../io/pdf";

interface SvgElement {
  tag: string;
  attrs: Record<string, string>;
  text?: string;
}

export interface ParsedSvg {
  viewBox: [number, number, number, number];
  width: number;
  height: number;
  elements: SvgElement[];
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    attrs[m[1]!] = decodeEntities(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

export function parseSvg(svg: string): ParsedSvg {
  const rootMatch = svg.match(/<svg\b([^>]*)>/i);
  const rootAttrs = rootMatch ? parseAttrs(rootMatch[1] ?? "") : {};
  let vb: [number, number, number, number] = [0, 0, 360, 240];
  if (rootAttrs.viewBox) {
    const parts = rootAttrs.viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) vb = [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
  } else {
    const w = Number(rootAttrs.width);
    const h = Number(rootAttrs.height);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) vb = [0, 0, w, h];
  }
  const elements: SvgElement[] = [];
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let currentText: { attrs: Record<string, string>; content: string } | null = null;
  let lastEnd = 0;
  let skipDepth = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(svg))) {
    const between = svg.slice(lastEnd, m.index);
    if (currentText) currentText.content += between;
    lastEnd = tagRe.lastIndex;
    const closing = m[1] === "/";
    const tag = (m[2] ?? "").toLowerCase();
    const attrText = m[3] ?? "";
    const selfClosing = /\/\s*$/.test(attrText);
    const attrs = parseAttrs(attrText);
    if (tag === "defs" || tag === "marker" || tag === "title" || tag === "desc") {
      if (!closing && !selfClosing) skipDepth++;
      else if (closing && skipDepth > 0) skipDepth--;
      continue;
    }
    if (skipDepth > 0) continue;
    if (closing) {
      if (tag === "text" && currentText) {
        elements.push({ tag: "text", attrs: currentText.attrs, text: decodeEntities(currentText.content) });
        currentText = null;
      }
      continue;
    }
    if (tag === "text" && !selfClosing) {
      currentText = { attrs, content: "" };
      continue;
    }
    if (tag === "svg" || tag === "g") continue;
    elements.push({ tag, attrs });
  }
  if (currentText) {
    elements.push({ tag: "text", attrs: currentText.attrs, text: decodeEntities(currentText.content) });
  }
  return { viewBox: vb, width: vb[2], height: vb[3], elements };
}

/** Data URL изображений, встроенных в SVG через элементы <image href="...">. */
export function svgImageDataUrls(svg: string): string[] {
  const out = new Set<string>();
  for (const el of parseSvg(svg).elements) {
    if (el.tag !== "image") continue;
    const href = el.attrs.href ?? el.attrs["xlink:href"] ?? "";
    if (href) out.add(href);
  }
  return [...out];
}

function num(value: string | undefined, fallback = 0): number {
  if (value === undefined) return fallback;
  const n = Number(String(value).replace(/,/g, "."));
  return Number.isFinite(n) ? n : fallback;
}

function paintValue(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (!v || v === "none" || v === "transparent") return undefined;
  if (v === "currentColor") return "#0f172a";
  return v;
}

function dashValues(value: string | undefined, scale: number): number[] | undefined {
  if (!value || value === "none") return undefined;
  const arr = value
    .trim()
    .split(/[\s,]+/)
    .map((v) => num(v))
    .filter((n) => n > 0)
    .map((n) => n * scale);
  return arr.length > 0 ? arr : undefined;
}

function parsePathData(d: string): PdfPathSegment[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const segs: PdfPathSegment[] = [];
  let i = 0;
  let cmd = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const next = (): number => {
    const v = Number(tokens[i++]);
    return Number.isFinite(v) ? v : 0;
  };
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (/^[a-zA-Z]$/.test(token)) {
      cmd = token;
      i++;
      if (cmd === "Z" || cmd === "z") {
        segs.push({ type: "Z" });
        cx = sx;
        cy = sy;
        continue;
      }
    }
    if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();
    if (upper === "M") {
      let x = next();
      let y = next();
      if (rel) {
        x += cx;
        y += cy;
      }
      segs.push({ type: "M", x, y });
      cx = x;
      cy = y;
      sx = x;
      sy = y;
      cmd = rel ? "l" : "L";
    } else if (upper === "L") {
      let x = next();
      let y = next();
      if (rel) {
        x += cx;
        y += cy;
      }
      segs.push({ type: "L", x, y });
      cx = x;
      cy = y;
    } else if (upper === "H") {
      let x = next();
      if (rel) x += cx;
      segs.push({ type: "L", x, y: cy });
      cx = x;
    } else if (upper === "V") {
      let y = next();
      if (rel) y += cy;
      segs.push({ type: "L", x: cx, y });
      cy = y;
    } else if (upper === "C") {
      let x1 = next();
      let y1 = next();
      let x2 = next();
      let y2 = next();
      let x = next();
      let y = next();
      if (rel) {
        x1 += cx;
        y1 += cy;
        x2 += cx;
        y2 += cy;
        x += cx;
        y += cy;
      }
      segs.push({ type: "C", x1, y1, x2, y2, x, y });
      cx = x;
      cy = y;
    } else if (upper === "Q") {
      let qx = next();
      let qy = next();
      let x = next();
      let y = next();
      if (rel) {
        qx += cx;
        qy += cy;
        x += cx;
        y += cy;
      }
      const x1 = cx + (2 / 3) * (qx - cx);
      const y1 = cy + (2 / 3) * (qy - cy);
      const x2 = x + (2 / 3) * (qx - x);
      const y2 = y + (2 / 3) * (qy - y);
      segs.push({ type: "C", x1, y1, x2, y2, x, y });
      cx = x;
      cy = y;
    } else {
      break;
    }
  }
  return segs;
}

/** Отрисовать SVG-строку вектором в прямоугольник (x, y, width, height) страницы PDF. */
export function drawSvg(
  page: PdfPage,
  svg: string,
  x: number,
  y: number,
  width: number,
  height: number,
  images?: Map<string, PdfImageAsset>,
): void {
  const parsed = parseSvg(svg);
  const [vx, vy, vw, vh] = parsed.viewBox;
  if (!(vw > 0) || !(vh > 0)) return;
  const sx = width / vw;
  const sy = height / vh;
  const scale = (sx + sy) / 2;
  const tx = (px: number) => x + (px - vx) * sx;
  const ty = (py: number) => y + (py - vy) * sy;
  page.save();
  page.clipRect(x, y, width, height);
  for (const el of parsed.elements) {
    const a = el.attrs;
    if (el.tag === "image") {
      const href = a.href ?? a["xlink:href"] ?? "";
      const asset = href ? images?.get(href) : undefined;
      if (!asset) continue;
      const ix = tx(num(a.x));
      const iy = ty(num(a.y));
      const iw = num(a.width) * sx;
      const ih = num(a.height) * sy;
      if (iw > 0 && ih > 0) page.image(asset, ix, iy, iw, ih);
    } else if (el.tag === "rect") {
      const rx = num(a.x);
      const ry = num(a.y);
      const rw = num(a.width);
      const rh = num(a.height);
      if (!(rw > 0) || !(rh > 0)) continue;
      page.rect(tx(rx), ty(ry), rw * sx, rh * sy, {
        fill: paintValue(a.fill) ?? (a.stroke ? undefined : "#000000"),
        stroke: paintValue(a.stroke),
        lineWidth: num(a["stroke-width"], 1) * scale,
        radius: num(a.rx, num(a.ry)) * scale,
        dash: dashValues(a["stroke-dasharray"], scale),
      });
    } else if (el.tag === "line") {
      page.line(tx(num(a.x1)), ty(num(a.y1)), tx(num(a.x2)), ty(num(a.y2)), {
        color: paintValue(a.stroke) ?? "#000000",
        width: num(a["stroke-width"], 1) * scale,
        dash: dashValues(a["stroke-dasharray"], scale),
      });
    } else if (el.tag === "circle") {
      const r = num(a.r);
      if (!(r > 0)) continue;
      page.circle(tx(num(a.cx)), ty(num(a.cy)), r * scale, {
        fill: paintValue(a.fill) ?? (a.stroke ? undefined : "#000000"),
        stroke: paintValue(a.stroke),
        lineWidth: num(a["stroke-width"], 1) * scale,
      });
    } else if (el.tag === "polyline" || el.tag === "polygon") {
      const pts = (a.points ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter((n) => Number.isFinite(n));
      if (pts.length < 4) continue;
      const segs: PdfPathSegment[] = [];
      for (let i = 0; i + 1 < pts.length; i += 2) {
        segs.push({ type: i === 0 ? "M" : "L", x: tx(pts[i]!), y: ty(pts[i + 1]!) });
      }
      if (el.tag === "polygon") segs.push({ type: "Z" });
      page.path(segs, {
        fill: el.tag === "polygon" ? paintValue(a.fill) ?? (a.stroke ? undefined : "#000000") : paintValue(a.fill),
        stroke: paintValue(a.stroke),
        lineWidth: num(a["stroke-width"], 1) * scale,
        dash: dashValues(a["stroke-dasharray"], scale),
      });
    } else if (el.tag === "path") {
      const segs = parsePathData(a.d ?? "").map((seg) => {
        if (seg.type === "Z") return seg;
        if (seg.type === "C") {
          return {
            type: "C" as const,
            x1: tx(seg.x1 ?? 0),
            y1: ty(seg.y1 ?? 0),
            x2: tx(seg.x2 ?? 0),
            y2: ty(seg.y2 ?? 0),
            x: tx(seg.x ?? 0),
            y: ty(seg.y ?? 0),
          };
        }
        return { type: seg.type, x: tx(seg.x ?? 0), y: ty(seg.y ?? 0) };
      });
      page.path(segs, {
        fill: paintValue(a.fill) ?? (a.stroke ? undefined : "#000000"),
        stroke: paintValue(a.stroke),
        lineWidth: num(a["stroke-width"], 1) * scale,
        dash: dashValues(a["stroke-dasharray"], scale),
      });
    } else if (el.tag === "text") {
      const content = el.text ?? "";
      if (!content.trim()) continue;
      const fontSize = num(a["font-size"], 10) * scale;
      const weight = a["font-weight"] ?? "";
      const bold = weight === "bold" || Number(weight) >= 600;
      const anchor = a["text-anchor"] ?? "start";
      const align = anchor === "middle" ? "center" : anchor === "end" ? "right" : "left";
      page.text(content, tx(num(a.x)), ty(num(a.y)), {
        size: fontSize,
        bold,
        color: paintValue(a.fill) ?? "#0f172a",
        align,
      });
    }
  }
  page.restore();
}
