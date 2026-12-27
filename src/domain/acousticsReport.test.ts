import { describe, it, expect } from "vitest";
import { calcSystemAcoustics, type AcousticInput } from "../core/acoustics";
import type { CalculationRow } from "../db/db";
import { defaultAcousticInput } from "./acousticsService";
import { buildAcousticsReport } from "./report";
import { buildProjectDocBlocks } from "./reportDoc";
import { buildReportDocument } from "./reportModel";
import { makeTestProjectData } from "./testFixture";

function demoAcousticRow(): CalculationRow {
  const input: AcousticInput = {
    ...defaultAcousticInput("П1", "Приточная система П1 — помещение 101"),
    roomId: "r1",
    roomLabel: "101 · Офис",
    roomVolumeM3: 72,
    presetId: "office",
    roomFinishes: [
      { name: "Стены", areaM2: 60, absorption: [0.1, 0.12, 0.15, 0.18, 0.2, 0.22, 0.24, 0.24] },
      { name: "Потолок", areaM2: 18, absorption: [0.2, 0.45, 0.65, 0.75, 0.8, 0.8, 0.8, 0.75] },
    ],
    networkLabel: "П1 (приточная)",
    networkSections: [
      { id: "m", name: "Магистраль П1", parentId: null, lengthM: 8, equivalentDiameterMm: 400 },
      {
        id: "b1",
        name: "Ветвь 101 · Офис",
        parentId: "m",
        lengthM: 4,
        equivalentDiameterMm: 250,
        roomId: "r1",
        roomLabel: "101 · Офис",
        terminalKind: "grille",
        terminalLabel: "Решётка П1",
      },
      {
        id: "b2",
        name: "Ветвь 102 · Санузел",
        parentId: "m",
        lengthM: 6,
        equivalentDiameterMm: 160,
        roomId: "r2",
        roomLabel: "102 · Санузел",
        terminalKind: "grille",
        terminalLabel: "Решётка П1",
      },
    ],
  };
  const calc = calcSystemAcoustics(input);
  expect(calc.ok).toBe(true);
  return {
    id: "calc-ac1",
    projectId: "p1",
    kind: "acoustics",
    inputJson: JSON.stringify(input),
    resultJson: JSON.stringify({
      result: calc.value,
      selectedSilencer: null,
      silencerAlternatives: [],
      flowM3h: 1000,
    }),
    engineVersion: "0.1.0",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("отчёт по акустике помещения и сети", () => {
  it("включает таблицы отделки, реверберации и распространения по сети", () => {
    const row = demoAcousticRow();
    const report = buildAcousticsReport([row]);
    expect(report.entries).toHaveLength(1);
    const entry = report.entries[0]!;
    expect(entry.roomRows.length).toBe(9);
    expect(entry.roomRows[1]?.cells[0]).toBe("63");
    expect(entry.networkRows.length).toBeGreaterThan(1);
    expect(entry.networkRows[0]?.cells[0]).toBe("Выпуск");
    expect(entry.networkOctaveRows.length).toBeGreaterThan(1);
    expect(entry.networkOctaveRows.some((r) => r.cells[0]?.includes("Суммарно L_p"))).toBe(true);
    expect(entry.intro.join("\n")).toContain("Акустика помещения");
    expect(entry.intro.join("\n")).toContain("Распространение шума по сети");
    expect(report.assumptions.join(" ")).toContain("формула Сэбина");
    expect(report.normatives.join(" ")).toContain("Акустика помещения");
  });

  it("выводит результаты в печатный отчёт и Word", () => {
    const data = makeTestProjectData();
    data.acousticsCalcs = [demoAcousticRow()];
    const model = buildReportDocument(data);
    const tables = model.blocks.filter((b) => b.kind === "table");
    expect(
      tables.some((b) => b.kind === "table" && b.rows.some((r) => r.cells.includes("Эквивалентная площадь A, м²"))),
    ).toBe(true);
    expect(tables.some((b) => b.kind === "table" && b.rows.some((r) => r.cells[0] === "Выпуск"))).toBe(true);
    const blocks = buildProjectDocBlocks(data);
    const headings = blocks.filter((b) => b.type === "heading").map((b) => (b.type === "heading" ? b.text : ""));
    expect(headings.some((h) => h.includes("Акустика помещения"))).toBe(true);
    expect(headings.some((h) => h.includes("Распространение шума по сети"))).toBe(true);
  });
});
