import { describe, it, expect } from "vitest";
import { DEMO_CATALOGS } from "../catalog/demo";
import { selectCoils } from "../core/coilSelection";
import type { SelectionRow } from "../db/db";
import { calcRoomAirTreatmentAll, DEFAULT_AIR_HANDLING } from "./airTreatment";
import { computeCoilRequirements, findSavedCoilSelection, parseSavedCoilSelection, type SavedCoilSelection } from "./coilData";
import { coilCandidatesFromCatalogs } from "./equipment";
import { buildSpecification } from "./specification";
import { buildReportDocument } from "./reportModel";
import { buildProjectDocBlocks } from "./reportDoc";
import { buildWorkbookSheets } from "./projectExport";
import { makeTestProjectData } from "./testFixture";
import type { ProjectData } from "./projectService";

function roomWithLoads(data: ProjectData) {
  const room = data.rooms[0]!;
  return {
    ...room,
    loads: {
      envelope: [
        { kind: "wall" as const, name: "Наружная стена", areaM2: 30, resistanceM2KW: 3.5 },
        { kind: "window" as const, name: "Окно", areaM2: 4, resistanceM2KW: 0.6, orientation: "S" as const },
      ],
      glazingShading: 0.5,
      equipmentW: 500,
    },
  };
}

function savedHeaterRow(data: ProjectData, roomId: string, roomLabel: string): SelectionRow {
  const candidates = coilCandidatesFromCatalogs(DEMO_CATALOGS);
  const input = {
    coilKind: "heater" as const,
    requiredPowerKw: 35,
    requiredAirflowM3h: 2000,
    requiredWaterFlowM3h: 1.2,
    medium: "water" as const,
    airInletTC: -20,
    airOutletTC: 16,
    governingPeriod: "Холодный период — Подогрев",
  };
  const selected = selectCoils(candidates, input).find((r) => r.ok)!;
  expect(selected).toBeDefined();
  const payload: SavedCoilSelection = {
    kind: "heater",
    roomId,
    roomLabel,
    medium: selected.item.medium,
    input,
    selected,
    alternatives: [],
    savedAt: "2026-12-27T10:00:00.000Z",
  };
  return {
    id: `${data.project.id}:heater:${roomId}`,
    projectId: data.project.id,
    kind: "heater",
    roomId,
    systemCode: "П1",
    createdAt: "2026-12-27T10:00:00.000Z",
    payloadJson: JSON.stringify(payload),
  };
}

describe("подбор калориферов и охладителей по данным i-d расчёта", () => {
  it("считает нагрузки и параметры воздуха за все периоды года", () => {
    const base = makeTestProjectData();
    const room = roomWithLoads(base);
    const results = calcRoomAirTreatmentAll(room, base.climate, {
      ...DEFAULT_AIR_HANDLING,
      scheme: "direct",
      humidification: "none",
    });
    const req = computeCoilRequirements(room, results);
    expect(req.roomId).toBe(room.id);
    expect(req.roomLabel).toContain(room.number);
    expect(req.airflowM3h).toBeGreaterThan(0);
    expect(req.periodLoads).toHaveLength(3);
    expect(req.periodLoads.every((p) => p.available)).toBe(true);

    expect(req.heating).not.toBeNull();
    expect(req.heating!.requiredPowerKw).toBeGreaterThan(0);
    expect(req.heating!.requiredAirflowM3h).toBeGreaterThan(0);
    expect(req.heating!.requiredWaterFlowM3h).toBeGreaterThan(0);
    expect(req.heating!.airOutletTC).toBeGreaterThan(req.heating!.airInletTC);
    expect(req.heating!.governingPeriod).toBeTruthy();
    expect(req.heating!.stageTitle.length).toBeGreaterThan(0);

    expect(req.cooling).not.toBeNull();
    expect(req.cooling!.requiredPowerKw).toBeGreaterThan(0);
    expect(req.cooling!.requiredWaterFlowM3h).toBeGreaterThan(0);
    expect(req.cooling!.airOutletTC).toBeLessThan(req.cooling!.airInletTC);
  });

  it("сохранённый подбор разбирается и находится по помещению", () => {
    const data = makeTestProjectData();
    const room = data.rooms[0]!;
    const row = savedHeaterRow(data, room.id, `${room.number} · ${room.name}`);
    const parsed = parseSavedCoilSelection(row);
    expect(parsed).not.toBeNull();
    expect(parsed!.kind).toBe("heater");
    expect(parsed!.roomId).toBe(room.id);
    expect(parsed!.selected.ok).toBe(true);
    expect(findSavedCoilSelection([row], room.id, "heater")).not.toBeNull();
    expect(findSavedCoilSelection([row], room.id, "cooler")).toBeNull();
    expect(parseSavedCoilSelection({ ...row, kind: "fan" })).toBeNull();
    expect(parseSavedCoilSelection({ ...row, payloadJson: "not-json" })).toBeNull();
  });

  it("включает выбранные позиции в спецификацию, отчёт Word/PDF и Excel", () => {
    const base = makeTestProjectData();
    const room = base.rooms[0]!;
    const row = savedHeaterRow(base, room.id, `${room.number} · ${room.name}`);
    const data: ProjectData = { ...base, selections: [row] };

    const spec = buildSpecification(data);
    const specItem = spec.items.find((i) => i.category === "Калориферы и нагреватели");
    expect(specItem).toBeDefined();
    expect(specItem!.name).toBe("Калорифер водяной");
    expect(specItem!.note).toContain("мощность каталога");
    expect(specItem!.note).toContain("v =");
    expect(specItem!.note).toContain("Δp возд.");
    expect(specItem!.note).toContain("теплоноситель");
    expect(specItem!.note).toContain("демо");
    expect(spec.vor.some((v) => v.name.includes("Калорифер"))).toBe(true);

    const model = buildReportDocument(data);
    const table = model.blocks.find(
      (b) => b.kind === "table" && b.rows.some((r) => r.cells.includes("Определяющий период и параметры воздуха")),
    );
    expect(table).toBeDefined();
    if (table && table.kind === "table") {
      expect(table.rows[0]!.cells).toContain("Мощность каталога, кВт");
      expect(table.rows.some((r) => r.cells.some((c) => c.includes(rowIdModel(row))))).toBe(true);
    }
    const listsText = model.blocks
      .filter((b) => b.kind === "list")
      .map((b) => (b.kind === "list" ? b.items.join("\n") : ""))
      .join("\n");
    expect(listsText).toContain("Сохранённых подборов калориферов и охладителей: 1");

    const docBlocks = buildProjectDocBlocks(data);
    expect(docBlocks.some((b) => b.type === "table" && b.rows.some((r) => r.includes("Мощность каталога, кВт")))).toBe(true);

    const sheets = buildWorkbookSheets(data);
    const coilSheet = sheets.find((s) => s.name === "Калориферы и охладители");
    expect(coilSheet).toBeDefined();
    const rowsText = (coilSheet?.rows ?? []).map((r) => r.map(String).join(" | ")).join("\n");
    expect(rowsText).toContain("Нагреватель");
    expect(rowsText).toContain("Требуемая мощность");
    expect(rowsText).toContain("Скорость в сечении");

    // При отключённом разделе «Обработка воздуха» лист в книгу не попадает.
    const withoutSection = buildWorkbookSheets({
      ...data,
      project: { ...data.project, reportSections: ["loads"] },
    });
    expect(withoutSection.some((s) => s.name === "Калориферы и охладители")).toBe(false);
  });
});

function rowIdModel(row: SelectionRow): string {
  const parsed = parseSavedCoilSelection(row);
  return parsed?.selected.item.model ?? "";
}
