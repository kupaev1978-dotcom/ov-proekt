/**
 * Экспорт отчёта в PDF A4 собственным генератором: титул, содержание с номерами страниц,
 * разделы, таблицы, колонтитулы и номера страниц, векторные графики и изображения.
 * Содержимое строится из той же модели, что и печатная версия отчёта.
 */

import { A4_HEIGHT_PT, A4_WIDTH_PT, PdfDocument, PdfPage, type PdfImageAsset } from "../io/pdf";
import { loadPdfFontBytes } from "../io/pdfFont";
import { loadPdfIccProfileBytes } from "../io/pdfIcc";
import { validatePdfA2b, type PdfA2bValidationResult } from "../io/pdfA";
import { imageDataUrlToJpeg } from "../io/pdfImage";
import { resolveDocForm } from "../domain/docForm";
import type { ProjectData } from "../domain/projectService";
import { buildReportDocument, type ReportBlock, type ReportDocumentModel } from "../domain/reportModel";
import type { ReportRow } from "../domain/report";
import { parseSvg, drawSvg, svgImageDataUrls } from "./svgToPdf";

const PAGE_W = A4_WIDTH_PT;
const PAGE_H = A4_HEIGHT_PT;
const MARGIN_X = 42.52; // 15 мм
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const TOP_Y = 56;
const BOTTOM_Y = PAGE_H - 54;

const COLOR_TEXT = "#0f172a";
const COLOR_MUTED = "#64748b";
const COLOR_BORDER = "#cbd5e1";

function measure(page: PdfPage, text: string, size: number, bold = false): number {
  const w = page.textWidth(text, size);
  return bold ? w * 1.03 : w;
}

function wrapText(page: PdfPage, text: string, maxWidth: number, size: number, bold = false): string[] {
  const result: string[] = [];
  const paragraphs = text.replace(/\r/g, "").split("\n");
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push("");
      continue;
    }
    let line = "";
    const pushLine = () => {
      if (line) {
        result.push(line);
        line = "";
      }
    };
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(page, candidate, size, bold) <= maxWidth) {
        line = candidate;
        continue;
      }
      pushLine();
      if (measure(page, word, size, bold) <= maxWidth) {
        line = word;
        continue;
      }
      let chunk = "";
      for (const ch of Array.from(word)) {
        if (measure(page, chunk + ch, size, bold) > maxWidth && chunk) {
          result.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      line = chunk;
    }
    pushLine();
  }
  return result.length > 0 ? result : [""];
}

function fitText(page: PdfPage, text: string, maxWidth: number, size: number): string {
  if (measure(page, text, size) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && measure(page, `${chars.join("")}…`, size) > maxWidth) chars.pop();
  return `${chars.join("")}…`;
}

export interface ReportPdfStamp {
  organization: string;
  objectName: string;
  docCode: string;
  stage: string;
  sheet: string;
  totalSheets: string;
}

class ReportPdfLayout {
  private readonly doc: PdfDocument;
  private readonly model: ReportDocumentModel;
  private readonly images: Map<string, PdfImageAsset>;
  private readonly stamp: ReportPdfStamp;
  private readonly headerLeft: string;
  private readonly pages: PdfPage[] = [];
  private page!: PdfPage;
  private y = TOP_Y;
  private readonly headingPages = new Map<string, number>();
  private readonly tocPage: PdfPage;

  constructor(
    doc: PdfDocument,
    model: ReportDocumentModel,
    images: Map<string, PdfImageAsset>,
    stamp: ReportPdfStamp,
    headerLeft = "ОВ-Проект · Отчёт по проекту",
  ) {
    this.doc = doc;
    this.model = model;
    this.images = images;
    this.stamp = stamp;
    this.headerLeft = headerLeft;
    const titlePage = doc.addPage();
    this.pages.push(titlePage);
    this.drawTitlePage(titlePage);
    this.tocPage = doc.addPage();
    this.pages.push(this.tocPage);
    this.newPage();
  }

  private newPage(): void {
    this.page = this.doc.addPage();
    this.pages.push(this.page);
    this.y = TOP_Y;
  }

  private ensureSpace(height: number): void {
    if (this.y + height > BOTTOM_Y) this.newPage();
  }

  private drawTitlePage(page: PdfPage): void {
    const t = this.model.title;
    page.text(t.organization, PAGE_W / 2, 92, { size: 11, color: COLOR_MUTED, align: "center" });
    let y = 286;
    page.text(t.heading, PAGE_W / 2, y, { size: 24, bold: true, color: COLOR_TEXT, align: "center" });
    y += 34;
    const maxW = CONTENT_W * 0.84;
    for (const line of wrapText(page, t.objectLine, maxW, 13, true)) {
      page.text(line, PAGE_W / 2, y, { size: 13, bold: true, color: COLOR_TEXT, align: "center" });
      y += 20;
    }
    y += 14;
    for (const line of wrapText(page, t.meta, maxW, 10)) {
      page.text(line, PAGE_W / 2, y, { size: 10, color: COLOR_MUTED, align: "center" });
      y += 14;
    }
    if (t.customer) {
      for (const line of wrapText(page, `Заказчик: ${t.customer}`, maxW, 10)) {
        page.text(line, PAGE_W / 2, y, { size: 10, color: COLOR_MUTED, align: "center" });
        y += 14;
      }
    }
    y += 6;
    page.text(`Дата: ${t.date}`, PAGE_W / 2, y, { size: 10, color: COLOR_MUTED, align: "center" });
    this.drawStamp(page);
    page.text(`ОВ-Проект · ядро ${t.engineVersion}`, PAGE_W / 2, PAGE_H - 96, {
      size: 9,
      color: COLOR_MUTED,
      align: "center",
    });
  }

  private drawBoxText(
    page: PdfPage,
    text: string,
    x: number,
    yTop: number,
    maxW: number,
    maxH: number,
    size: number,
    bold: boolean,
    align: "left" | "center",
  ): void {
    const lineH = size * 1.25;
    const lines = wrapText(page, text, maxW, size, bold);
    const maxLines = Math.max(1, Math.floor(maxH / lineH));
    const shown = lines.slice(0, maxLines);
    if (lines.length > maxLines && shown.length > 0) {
      const last = shown[shown.length - 1] ?? "";
      shown[shown.length - 1] = fitText(page, `${last.replace(/…$/, "")}…`, maxW, size);
    }
    for (let i = 0; i < shown.length; i++) {
      const line = shown[i] ?? "";
      if (!line) continue;
      const yy = yTop + size + i * lineH;
      page.text(line, align === "center" ? x + maxW / 2 : x, yy, {
        size,
        bold,
        color: COLOR_TEXT,
        align: align === "center" ? "center" : "left",
      });
    }
  }

  private drawStamp(page: PdfPage): void {
    page.raw("% ov-stamp");
    const x = MARGIN_X;
    const y = 560;
    const w = CONTENT_W;
    const row1 = 26;
    const row2 = 28;
    const row3 = 16;
    const row4 = 26;
    const total = row1 + row2 + row3 + row4;
    page.rect(x, y, w, total, { stroke: COLOR_TEXT, lineWidth: 0.8 });
    page.line(x, y + row1, x + w, y + row1, { color: COLOR_TEXT, width: 0.6 });
    page.line(x, y + row1 + row2, x + w, y + row1 + row2, { color: COLOR_TEXT, width: 0.6 });
    page.line(x, y + row1 + row2 + row3, x + w, y + row1 + row2 + row3, { color: COLOR_TEXT, width: 0.6 });
    this.drawBoxText(page, `Организация: ${this.stamp.organization}`, x + 6, y + 5, w - 12, row1 - 8, 9, true, "left");
    this.drawBoxText(page, `Объект: ${this.stamp.objectName}`, x + 6, y + row1 + 5, w - 12, row2 - 8, 8.5, false, "left");
    const widths = [w * 0.52, w * 0.16, w * 0.16, w * 0.16];
    const labels = ["Шифр", "Стадия", "Лист", "Листов"];
    const values = [this.stamp.docCode, this.stamp.stage, this.stamp.sheet, this.stamp.totalSheets];
    let cx = x;
    for (let i = 0; i < 4; i++) {
      if (i > 0) page.line(cx, y + row1 + row2, cx, y + total, { color: COLOR_TEXT, width: 0.6 });
      const cw = widths[i] ?? w / 4;
      page.text(labels[i] ?? "", cx + cw / 2, y + row1 + row2 + 11, {
        size: 7.5,
        color: COLOR_MUTED,
        align: "center",
      });
      this.drawBoxText(page, values[i] ?? "—", cx + 4, y + row1 + row2 + row3 + 3, cw - 8, row4 - 5, 9, true, "center");
      cx += cw;
    }
  }

  private renderToc(): void {
    const page = this.tocPage;
    page.ops.length = 0;
    let y = TOP_Y;
    page.text("Содержание", MARGIN_X, y + 16, { size: 16, bold: true, color: COLOR_TEXT });
    y += 38;
    const size = 10.5;
    const lineH = 19;
    for (const title of this.model.toc) {
      if (y + lineH > BOTTOM_Y) break;
      const pageNum = this.headingPages.get(title);
      const numText = pageNum ? String(pageNum) : "—";
      const textW = measure(page, title, size);
      page.text(title, MARGIN_X, y + size, { size, color: COLOR_TEXT });
      const rightW = measure(page, numText, size);
      const dotsStart = MARGIN_X + textW + 6;
      const dotsEnd = PAGE_W - MARGIN_X - rightW - 8;
      if (dotsEnd > dotsStart) {
        const dotW = Math.max(0.5, measure(page, ".", size));
        const count = Math.min(240, Math.max(0, Math.floor((dotsEnd - dotsStart) / dotW)));
        if (count > 0) page.text(".".repeat(count), dotsStart, y + size, { size, color: "#94a3b8" });
      }
      page.text(numText, PAGE_W - MARGIN_X, y + size, { size, color: COLOR_TEXT, align: "right" });
      y += lineH;
    }
  }

  private drawRunningHeaders(): void {
    const total = this.pages.length;
    const headerLeft = this.headerLeft;
    const headerRightRaw = this.model.title.objectLine;
    const footerLeftRaw = this.model.title.organization;
    for (let i = 1; i < total; i++) {
      const page = this.pages[i]!;
      page.text(headerLeft, MARGIN_X, 24, { size: 8, color: COLOR_MUTED });
      page.text(fitText(page, headerRightRaw, CONTENT_W * 0.55, 8), PAGE_W - MARGIN_X, 24, {
        size: 8,
        color: COLOR_MUTED,
        align: "right",
      });
      page.line(MARGIN_X, 31, PAGE_W - MARGIN_X, 31, { color: COLOR_BORDER, width: 0.5 });
      page.line(MARGIN_X, PAGE_H - 38, PAGE_W - MARGIN_X, PAGE_H - 38, { color: COLOR_BORDER, width: 0.5 });
      page.text(fitText(page, footerLeftRaw, CONTENT_W * 0.6, 8), MARGIN_X, PAGE_H - 24, {
        size: 8,
        color: COLOR_MUTED,
      });
      page.text(`Страница ${i + 1} из ${total}`, PAGE_W - MARGIN_X, PAGE_H - 24, {
        size: 8,
        color: COLOR_MUTED,
        align: "right",
      });
    }
  }

  private heading(text: string, level: 1 | 2): void {
    const size = level === 1 ? 14 : 10.8;
    const lineH = size * 1.3;
    const lines = wrapText(this.page, text, CONTENT_W, size, true);
    const before = level === 1 ? 6 : 4;
    const after = level === 1 ? 5 : 3;
    this.ensureSpace(before + lines.length * lineH + (level === 1 ? 44 : 22));
    if (level === 1 && this.y > TOP_Y + 2) this.y += 4;
    if (level === 1) {
      this.headingPages.set(text, this.pages.length);
      this.doc.addBookmark(text, this.pages.length - 1);
    }
    this.y += before;
    for (const line of lines) {
      this.page.text(line, MARGIN_X, this.y + size, { size, bold: true, color: COLOR_TEXT });
      this.y += lineH;
    }
    this.y += after;
  }

  private paragraph(text: string, small = false): void {
    const size = small ? 8.3 : 9.5;
    const lineH = size * 1.38;
    const lines = wrapText(this.page, text, CONTENT_W, size);
    for (const line of lines) {
      this.ensureSpace(lineH);
      if (line) this.page.text(line, MARGIN_X, this.y + size, { size, color: COLOR_TEXT });
      this.y += lineH;
    }
    this.y += 3;
  }

  private list(items: string[], small = false): void {
    const size = small ? 8.3 : 8.8;
    const lineH = size * 1.4;
    for (const item of items) {
      const lines = wrapText(this.page, item, CONTENT_W - 12, size);
      this.ensureSpace(Math.min(lines.length, 2) * lineH + 2);
      for (let i = 0; i < lines.length; i++) {
        this.ensureSpace(lineH);
        if (i === 0) this.page.text("—", MARGIN_X, this.y + size, { size, color: COLOR_MUTED });
        if (lines[i]) this.page.text(lines[i]!, MARGIN_X + 12, this.y + size, { size, color: COLOR_TEXT });
        this.y += lineH;
      }
      this.y += 2.2;
    }
  }

  private caption(text: string): void {
    const size = 8;
    const lineH = 11;
    for (const line of wrapText(this.page, text, CONTENT_W, size)) {
      this.page.text(line, PAGE_W / 2, this.y + size, { size, color: COLOR_MUTED, align: "center" });
      this.y += lineH;
    }
  }

  private figure(block: Extract<ReportBlock, { kind: "figure" }>): void {
    if (block.svg) {
      const parsed = parseSvg(block.svg);
      const vbW = parsed.viewBox[2] || 1;
      const vbH = parsed.viewBox[3] || 1;
      let w = CONTENT_W;
      let h = (w * vbH) / vbW;
      const maxH = Math.min(440, (BOTTOM_Y - TOP_Y) * 0.68);
      if (h > maxH) {
        h = maxH;
        w = (h * vbW) / vbH;
      }
      const captionH = block.caption ? 14 : 0;
      this.ensureSpace(h + captionH + 10);
      const x = MARGIN_X + (CONTENT_W - w) / 2;
      drawSvg(this.page, block.svg, x, this.y, w, h, this.images);
      this.y += h + 3;
      if (block.caption) this.caption(block.caption);
      this.y += 6;
      return;
    }
    if (block.imageDataUrl) {
      const asset = this.images.get(block.imageDataUrl);
      if (!asset) {
        this.paragraph("Изображение плана не удалось встроить в PDF.", true);
        if (block.caption) {
          this.caption(block.caption);
          this.y += 6;
        }
        return;
      }
      let w = CONTENT_W;
      let h = (w * asset.heightPx) / Math.max(1, asset.widthPx);
      const maxH = Math.min(430, (BOTTOM_Y - TOP_Y) * 0.66);
      if (h > maxH) {
        h = maxH;
        w = (h * asset.widthPx) / Math.max(1, asset.heightPx);
      }
      const captionH = block.caption ? 14 : 0;
      this.ensureSpace(h + captionH + 10);
      const x = MARGIN_X + (CONTENT_W - w) / 2;
      this.page.rect(x - 0.5, this.y - 0.5, w + 1, h + 1, { stroke: COLOR_BORDER, lineWidth: 0.5 });
      this.page.image(asset, x, this.y, w, h);
      this.y += h + 3;
      if (block.caption) this.caption(block.caption);
      this.y += 6;
    }
  }

  private table(rows: ReportRow[]): void {
    if (rows.length === 0) return;
    const cols = Math.max(1, ...rows.map((r) => r.cells.length));
    const size = cols >= 9 ? 6.1 : cols >= 7 ? 6.6 : cols >= 5 ? 7.1 : 7.6;
    const lineH = size * 1.24;
    const padX = 2.6;
    const padY = 2.2;
    const natural = new Array<number>(cols).fill(16);
    for (const row of rows) {
      const bold = row.kind === "header";
      for (let c = 0; c < cols; c++) {
        const text = row.cells[c] ?? "";
        let widest = 0;
        for (const part of text.split("\n")) widest = Math.max(widest, measure(this.page, part, size, bold));
        natural[c] = Math.max(natural[c]!, Math.min(widest + padX * 2, CONTENT_W * 0.55));
      }
    }
    const totalNat = natural.reduce((a, b) => a + b, 0);
    let widths: number[];
    if (totalNat <= CONTENT_W) {
      widths = natural.map((w) => (w * CONTENT_W) / totalNat);
    } else {
      widths = natural.map((w) => Math.max(18, (w * CONTENT_W) / totalNat));
      for (let it = 0; it < 8; it++) {
        const sum = widths.reduce((a, b) => a + b, 0);
        if (sum <= CONTENT_W + 0.05) break;
        const excess = sum - CONTENT_W;
        const reducible = widths.map((w) => Math.max(0, w - 18));
        const totalRed = reducible.reduce((a, b) => a + b, 0);
        if (totalRed <= 0.01) {
          widths = widths.map((w) => (w * CONTENT_W) / sum);
          break;
        }
        widths = widths.map((w, i) => w - excess * (reducible[i]! / totalRed));
      }
      const sum2 = widths.reduce((a, b) => a + b, 0);
      if (sum2 < CONTENT_W) widths = widths.map((w) => (w * CONTENT_W) / sum2);
    }
    const sumW = widths.reduce((a, b) => a + b, 0);
    widths = widths.map((w) => (w * CONTENT_W) / sumW);
    const colX: number[] = [];
    let acc = MARGIN_X;
    for (const w of widths) {
      colX.push(acc);
      acc += w;
    }
    const wrapRow = (row: ReportRow, bold: boolean): string[][] => {
      const out: string[][] = [];
      for (let c = 0; c < cols; c++) {
        const text = row.cells[c] ?? "";
        out.push(wrapText(this.page, text, Math.max(4, widths[c]! - padX * 2), size, bold));
      }
      return out;
    };
    const headerRow = rows[0]?.kind === "header" ? rows[0] : null;
    const dataRows = headerRow ? rows.slice(1) : rows;

    const drawLinesChunk = (lines: string[][], startLine: number, endLine: number, isHeader: boolean): void => {
      const h = (endLine - startLine) * lineH + padY * 2;
      if (isHeader) this.page.rect(MARGIN_X, this.y, CONTENT_W, h, { fill: "#f1f5f9" });
      this.page.rect(MARGIN_X, this.y, CONTENT_W, h, { stroke: COLOR_BORDER, lineWidth: 0.5 });
      for (let c = 1; c < cols; c++) {
        this.page.line(colX[c]!, this.y, colX[c]!, this.y + h, { color: COLOR_BORDER, width: 0.5 });
      }
      for (let c = 0; c < cols; c++) {
        const cellLines = lines[c] ?? [];
        for (let li = startLine; li < endLine; li++) {
          const text = cellLines[li] ?? "";
          if (!text) continue;
          const baseY = this.y + padY + (li - startLine + 1) * lineH - lineH * 0.25;
          this.page.text(text, colX[c]! + padX, baseY, { size, bold: isHeader, color: COLOR_TEXT });
        }
      }
      this.y += h;
    };

    let headerLines: string[][] | null = null;
    if (headerRow) {
      headerLines = wrapRow(headerRow, true);
      const maxHeaderLines = Math.max(...headerLines.map((l) => l.length));
      const headerHeight = maxHeaderLines * lineH + padY * 2;
      if (this.y + headerHeight > BOTTOM_Y) this.newPage();
      drawLinesChunk(headerLines, 0, maxHeaderLines, true);
    }
    const redrawHeader = (): void => {
      if (!headerLines) return;
      const maxLines = Math.max(...headerLines.map((l) => l.length));
      drawLinesChunk(headerLines, 0, maxLines, true);
    };
    for (const row of dataRows) {
      const wrapped = wrapRow(row, false);
      const maxLines = Math.max(1, ...wrapped.map((l) => l.length));
      let startLine = 0;
      while (startLine < maxLines) {
        const avail = BOTTOM_Y - this.y;
        const fitLines = Math.floor((avail - padY * 2) / lineH + 1e-6);
        if (fitLines < 1) {
          this.newPage();
          redrawHeader();
          continue;
        }
        const endLine = Math.min(maxLines, startLine + fitLines);
        drawLinesChunk(wrapped, startLine, endLine, false);
        startLine = endLine;
        if (startLine < maxLines) {
          this.newPage();
          redrawHeader();
        }
      }
    }
    this.y += 4;
  }

  private drawRowCells(cells: string[], widths: number[], height: number, isHeader: boolean): void {
    const x = MARGIN_X;
    const totalW = widths.reduce((a, b) => a + b, 0);
    if (isHeader) this.page.rect(x, this.y, totalW, height, { fill: "#f1f5f9", stroke: COLOR_BORDER, lineWidth: 0.5 });
    else this.page.rect(x, this.y, totalW, height, { stroke: COLOR_BORDER, lineWidth: 0.5 });
    let cx = x;
    const size = isHeader ? 7.5 : 8.5;
    for (let i = 0; i < cells.length; i++) {
      const cw = widths[i] ?? totalW / Math.max(1, cells.length);
      if (i > 0) this.page.line(cx, this.y, cx, this.y + height, { color: COLOR_BORDER, width: 0.5 });
      const text = cells[i] ?? "";
      if (text) {
        const lines = wrapText(this.page, text, cw - 8, size, isHeader);
        const lineH = size * 1.2;
        const maxLines = Math.max(1, Math.floor((height - 5) / lineH));
        for (let li = 0; li < Math.min(lines.length, maxLines); li++) {
          const line = lines[li] ?? "";
          if (!line) continue;
          this.page.text(line, cx + 4, this.y + 4 + size + li * lineH, {
            size,
            bold: isHeader,
            color: isHeader ? COLOR_MUTED : COLOR_TEXT,
          });
        }
      }
      cx += cw;
    }
    this.y += height;
  }

  private signatures(): void {
    if (this.model.signatures.length === 0 && !this.model.organization) return;
    if (this.model.signatures.length > 0) {
      this.ensureSpace(44);
      this.page.raw("% ov-signatures");
      this.page.text("Подписи", MARGIN_X, this.y + 11, { size: 11, bold: true, color: COLOR_TEXT });
      this.y += 16;
      const widths = [CONTENT_W * 0.28, CONTENT_W * 0.30, CONTENT_W * 0.27, CONTENT_W * 0.15];
      const headers = ["Должность / роль", "Ф.И.О.", "Подпись", "Дата"];
      const rowH = 22;
      const headerH = 18;
      const drawHeader = () => {
        if (this.y + headerH + rowH > BOTTOM_Y) this.newPage();
        this.drawRowCells(headers, widths, headerH, true);
      };
      drawHeader();
      for (const s of this.model.signatures) {
        if (this.y + rowH > BOTTOM_Y) {
          this.newPage();
          drawHeader();
        }
        this.drawRowCells([s.role, s.name ?? "", "", this.model.title.date], widths, rowH, false);
      }
    }
    if (this.model.organization) {
      this.ensureSpace(14);
      this.page.text(this.model.organization, MARGIN_X, this.y + 8, { size: 8, color: COLOR_MUTED });
      this.y += 12;
    }
  }

  render(): void {
    for (const block of this.model.blocks) {
      if (block.kind === "heading") this.heading(block.text, block.level);
      else if (block.kind === "paragraph") this.paragraph(block.text, block.small);
      else if (block.kind === "list") this.list(block.items, block.small);
      else if (block.kind === "table") this.table(block.rows);
      else if (block.kind === "figure") this.figure(block);
    }
    this.signatures();
    this.renderToc();
    this.drawRunningHeaders();
  }
}

export interface ReportPdfOptions {
  fontBytes?: Uint8Array;
  iccProfileBytes?: Uint8Array;
  loadImage?: (dataUrl: string) => Promise<PdfImageAsset | null>;
}

export interface PdfAReportResult {
  bytes: Uint8Array;
  fileName: string;
  validation: PdfA2bValidationResult;
}

function reportSlug(projectName: string): string {
  return (
    projectName
      .trim()
      .replace(/[\\/:*?"<>|\s]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "project"
  );
}

export function reportPdfFileName(projectName: string): string {
  return `ov-proekt-${reportSlug(projectName)}-report.pdf`;
}

export function reportPdfAFileName(projectName: string): string {
  return `ov-proekt-${reportSlug(projectName)}-report-pdfa2b.pdf`;
}

function buildReportStamp(data: ProjectData): ReportPdfStamp {
  const form = resolveDocForm(data.project);
  return {
    organization: form.organization || "ОВ-Проект",
    objectName: form.objectName || data.project.name,
    docCode: form.docCode || "—",
    stage: form.stage || "—",
    sheet: form.sheet || "—",
    totalSheets: form.totalSheets || "—",
  };
}

export interface ReportModelPdfOptions extends ReportPdfOptions {
  /** Текст левого колонтитула (по умолчанию — отчёт по проекту). */
  headerLeft?: string;
  /** Штамп титульного листа; если не задан — берётся из заголовка модели. */
  stamp?: ReportPdfStamp;
}

async function collectReportImages(
  model: ReportDocumentModel,
  loadImageOption?: ReportPdfOptions["loadImage"],
): Promise<Map<string, PdfImageAsset>> {
  const loadImage = loadImageOption ?? imageDataUrlToJpeg;
  const images = new Map<string, PdfImageAsset>();
  const addImage = async (dataUrl: string): Promise<void> => {
    if (!dataUrl || images.has(dataUrl)) return;
    const asset = await loadImage(dataUrl);
    if (asset) images.set(dataUrl, asset);
  };
  for (const block of model.blocks) {
    if (block.kind !== "figure") continue;
    if (block.imageDataUrl) await addImage(block.imageDataUrl);
    if (block.svg) {
      for (const url of svgImageDataUrls(block.svg)) await addImage(url);
    }
  }
  return images;
}

/** Построить PDF A4 по готовой модели отчёта (используется отчётом и сравнением ревизий). */
export async function buildReportModelPdf(
  model: ReportDocumentModel,
  opts: ReportModelPdfOptions = {},
): Promise<Uint8Array> {
  const fontBytes = opts.fontBytes ?? (await loadPdfFontBytes());
  const images = await collectReportImages(model, opts.loadImage);
  const doc = new PdfDocument(fontBytes, {
    title: `${model.title.heading} — ${model.title.objectLine}`,
    author: model.title.organization,
    subject: model.title.objectLine,
    creator: "ОВ-Проект",
  });
  const stamp = opts.stamp ?? {
    organization: model.title.organization || "ОВ-Проект",
    objectName: model.title.objectLine,
    docCode: "—",
    stage: "—",
    sheet: "—",
    totalSheets: "—",
  };
  const layout = new ReportPdfLayout(
    doc,
    model,
    images,
    stamp,
    opts.headerLeft ?? "ОВ-Проект · Отчёт по проекту",
  );
  layout.render();
  return doc.build();
}

async function buildReportPdfInternal(
  data: ProjectData,
  opts: ReportPdfOptions,
  pdfa: boolean,
): Promise<{ bytes: Uint8Array; fontBytes: Uint8Array; iccProfileBytes?: Uint8Array; model: ReportDocumentModel }> {
  const model = buildReportDocument(data);
  const fontBytes = opts.fontBytes ?? (await loadPdfFontBytes());
  const iccProfileBytes = pdfa ? (opts.iccProfileBytes ?? (await loadPdfIccProfileBytes())) : opts.iccProfileBytes;
  if (pdfa && !iccProfileBytes) throw new Error("Для PDF/A-2b не загружен ICC-профиль sRGB.");
  const images = await collectReportImages(model, opts.loadImage);
  const doc = new PdfDocument(
    fontBytes,
    {
      title: `${model.title.heading} — ${data.project.name}`,
      author: model.title.organization,
      subject: model.title.objectLine,
      creator: "ОВ-Проект",
    },
    pdfa && iccProfileBytes ? { subsetFonts: true, pdfa: { iccProfileBytes } } : {},
  );
  const layout = new ReportPdfLayout(doc, model, images, buildReportStamp(data));
  layout.render();
  const bytes = await doc.build();
  return { bytes, fontBytes, iccProfileBytes, model };
}

export async function buildReportPdf(data: ProjectData, opts: ReportPdfOptions = {}): Promise<Uint8Array> {
  return (await buildReportPdfInternal(data, opts, false)).bytes;
}

export async function buildReportPdfA(data: ProjectData, opts: ReportPdfOptions = {}): Promise<PdfAReportResult> {
  const built = await buildReportPdfInternal(data, opts, true);
  const validation = await validatePdfA2b(built.bytes, {
    originalFontBytes: built.fontBytes,
    iccProfileBytes: built.iccProfileBytes,
    minBookmarks: built.model.toc.length,
  });
  return { bytes: built.bytes, fileName: reportPdfAFileName(data.project.name), validation };
}
