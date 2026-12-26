import { describe, it, expect } from "vitest";
import { buildDocx } from "./docx";
import { readZipFiles } from "./zip";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

describe("генератор DOCX", () => {
  it("создаёт архив с word/document.xml и экранирует разметку", async () => {
    const bytes = buildDocx([
      { type: "title", text: "Отчёт <тест> & проверка", subtitle: "Проект «Север»" },
      { type: "heading", text: "1. Раздел" },
      { type: "paragraph", text: "Текст с <угловыми> скобками" },
      { type: "table", rows: [["А", "Б"], ["1", "2"]], header: true },
      { type: "pageBreak" },
      { type: "heading", text: "2. Второй раздел", level: 2 },
    ]);
    const files = await readZipFiles(toArrayBuffer(bytes));
    expect(files.has("[Content_Types].xml")).toBe(true);
    expect(files.has("_rels/.rels")).toBe(true);
    expect(files.has("word/document.xml")).toBe(true);
    const xml = new TextDecoder().decode(files.get("word/document.xml"));
    expect(xml).toContain("Отчёт &lt;тест&gt; &amp; проверка");
    expect(xml).toContain("Текст с &lt;угловыми&gt; скобками");
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain('w:type="page"');
    expect(xml).toContain("1. Раздел");
    expect(xml).toContain("2. Второй раздел");
  });
});
