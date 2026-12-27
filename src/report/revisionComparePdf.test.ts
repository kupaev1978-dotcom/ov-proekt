import { describe, it, expect } from "vitest";
import { buildSnapshot, diffSnapshots } from "../domain/projectSnapshot";
import type { RevisionCompareInput } from "../domain/revisionCompare";
import { makeTestProjectData } from "../domain/testFixture";
import { loadTestFontBytes } from "../io/testFont";
import { buildRevisionComparePdf, revisionComparePdfFileName } from "./revisionComparePdf";

function makeInput(changed: boolean): RevisionCompareInput {
  const base = makeTestProjectData();
  const modified = makeTestProjectData();
  if (changed) {
    modified.rooms = modified.rooms.map((r) => (r.id === "r1" ? { ...r, areaM2: 30, people: 8 } : r));
  }
  const diff = diffSnapshots(buildSnapshot(base), buildSnapshot(modified));
  return {
    projectName: "Тестовый проект",
    organization: "ООО Тест",
    docCode: "ОВ-01",
    stage: "П",
    sideA: { label: "Ревизия №1", date: "01.01.2026", comment: "Исходная", hash: "a".repeat(64) },
    sideB: { label: "Текущее состояние", date: "02.01.2026", comment: "После правок" },
    diff,
    documentDate: "02.01.2026",
  };
}

function pdfText(bytes: Uint8Array): string {
  return new TextDecoder("latin1").decode(bytes);
}

function pageCount(text: string): number {
  const match = text.match(/\/Type \/Pages \/Kids \[[^\]]+\] \/Count (\d+)/);
  return Number(match?.[1] ?? "0");
}

describe("PDF сравнения ревизий A4", () => {
  it("формирует PDF в стиле отчёта со шрифтом, страницами и колонтитулами", async () => {
    const bytes = await buildRevisionComparePdf(makeInput(true), { fontBytes: loadTestFontBytes() });
    const text = pdfText(bytes);
    expect(text.startsWith("%PDF-1.7")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/Type /Font /Subtype /Type0");
    expect(text).toContain("/FontFile2");
    expect(pageCount(text)).toBeGreaterThanOrEqual(3);
    expect(bytes.byteLength).toBeGreaterThan(50000);
  });

  it("формирует PDF и при отсутствии различий", async () => {
    const bytes = await buildRevisionComparePdf(makeInput(false), { fontBytes: loadTestFontBytes() });
    const text = pdfText(bytes);
    expect(text.startsWith("%PDF-1.7")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pageCount(text)).toBeGreaterThanOrEqual(3);
  });

  it("имя файла безопасно и оканчивается на revision-compare.pdf", () => {
    const name = revisionComparePdfFileName("ЖК «Северный», корпус 2");
    expect(name.startsWith("ov-proekt-")).toBe(true);
    expect(name.endsWith("-revision-compare.pdf")).toBe(true);
    expect(name.includes(" ")).toBe(false);
  });
});
