/**
 * Минимальный офлайн-генератор DOCX (Word) без внешних библиотек:
 * заголовки, абзацы, таблицы, разрыв страницы; A4, книжная ориентация.
 */

import { writeZipStore, type ZipFileInput } from "./zip";

export type DocBlock =
  | { type: "title"; text: string; subtitle?: string }
  | { type: "heading"; text: string; level?: 1 | 2 }
  | { type: "paragraph"; text: string; bold?: boolean; small?: boolean }
  | { type: "table"; rows: string[][]; header?: boolean }
  | { type: "image"; png: Uint8Array; widthPx: number; heightPx: number; caption?: string }
  | { type: "pageBreak" };

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, " ");
}

function runXml(text: string, opts: { bold?: boolean; size?: number } = {}): string {
  const props: string[] = [];
  if (opts.bold) props.push("<w:b/>");
  if (opts.size) props.push(`<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`);
  const rPr = props.length > 0 ? `<w:rPr>${props.join("")}</w:rPr>` : "";
  return `<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function paragraphXml(text: string, opts: { bold?: boolean; size?: number; align?: "center"; after?: number } = {}): string {
  const pPrParts: string[] = [];
  if (opts.align === "center") pPrParts.push('<w:jc w:val="center"/>');
  pPrParts.push(`<w:spacing w:after="${opts.after ?? 80}" w:line="240" w:lineRule="auto"/>`);
  const pPr = `<w:pPr>${pPrParts.join("")}</w:pPr>`;
  return `<w:p>${pPr}${text === "" ? "" : runXml(text, { bold: opts.bold, size: opts.size })}</w:p>`;
}

const TABLE_WIDTH = 10206; // A4 11906 минус поля 2×850 twips

function tableXml(rows: string[][], header: boolean): string {
  const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (cols === 0) return "";
  const colW = Math.floor(TABLE_WIDTH / cols);
  const grid = Array.from({ length: cols }, () => `<w:gridCol w:w="${colW}"/>`).join("");
  const borders =
    '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="auto"/><w:left w:val="single" w:sz="4" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:color="auto"/><w:right w:val="single" w:sz="4" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:color="auto"/></w:tblBorders>';
  const rowsXml = rows
    .map((row, ri) => {
      const isHeader = header && ri === 0;
      const cells: string[] = [];
      for (let ci = 0; ci < cols; ci++) {
        const text = row[ci] ?? "";
        const shade = isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="E7E6E6"/>' : "";
        cells.push(
          `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/>${shade}</w:tcPr><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>${text === "" ? "" : runXml(text, { bold: isHeader, size: 16 })}</w:p></w:tc>`,
        );
      }
      return `<w:tr>${cells.join("")}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${TABLE_WIDTH}" w:type="dxa"/><w:tblLayout w:type="fixed"/>${borders}</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rowsXml}</w:tbl>${paragraphXml("", { after: 40 })}`;
}

const EMU_PER_PX = 9525;
const MAX_IMAGE_EMU = 6200000;

function imageXml(relId: string, docPrId: number, name: string, cx: number, cy: number): string {
  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="60"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${docPrId}" name="${name}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

function imageBlockXml(b: Extract<DocBlock, { type: "image" }>, index: number): string {
  let cx = Math.max(1, Math.round(b.widthPx)) * EMU_PER_PX;
  let cy = Math.max(1, Math.round(b.heightPx)) * EMU_PER_PX;
  if (cx > MAX_IMAGE_EMU) {
    const k = MAX_IMAGE_EMU / cx;
    cx = Math.round(cx * k);
    cy = Math.round(cy * k);
  }
  const relId = `rIdImg${index}`;
  return (
    imageXml(relId, 100 + index, `image${index}.png`, cx, cy) +
    (b.caption ? paragraphXml(b.caption, { size: 16, align: "center", after: 120 }) : "")
  );
}

function documentXml(blocks: DocBlock[]): string {
  let imageIndex = 0;
  const body = blocks
    .map((b) => {
      if (b.type === "image") return imageBlockXml(b, ++imageIndex);
      if (b.type === "title") {
        return (
          paragraphXml(b.text, { bold: true, size: 40, align: "center", after: 120 }) +
          (b.subtitle ? paragraphXml(b.subtitle, { size: 24, align: "center", after: 240 }) : "")
        );
      }
      if (b.type === "heading") {
        if (b.level === 2) {
          return `<w:p><w:pPr><w:spacing w:before="160" w:after="80"/></w:pPr>${runXml(b.text, { bold: true, size: 26 })}</w:p>`;
        }
        return `<w:p><w:pPr><w:spacing w:before="240" w:after="100"/></w:pPr>${runXml(b.text, { bold: true, size: 32 })}</w:p>`;
      }
      if (b.type === "paragraph") {
        return paragraphXml(b.text, { bold: b.bold, size: b.small ? 18 : 22 });
      }
      if (b.type === "table") {
        return tableXml(b.rows, b.header !== false);
      }
      return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

export function buildDocx(blocks: DocBlock[]): Uint8Array {
  const enc = new TextEncoder();
  const images = blocks.filter((b): b is Extract<DocBlock, { type: "image" }> => b.type === "image");
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${images.length > 0 ? '<Default Extension="png" ContentType="image/png"/>' : ""}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${images
    .map(
      (_b, i) =>
        `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.png"/>`,
    )
    .join("")}</Relationships>`;
  const files: ZipFileInput[] = [
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rootRels) },
    { name: "word/document.xml", data: enc.encode(documentXml(blocks)) },
    ...images.map((img, i) => ({ name: `word/media/image${i + 1}.png`, data: img.png })),
  ];
  if (images.length > 0) {
    files.push({ name: "word/_rels/document.xml.rels", data: enc.encode(documentRels) });
  }
  return writeZipStore(files);
}
