import { describe, it, expect } from "vitest";
import type { ProjectData } from "./projectService";
import { buildSnapshot, diffSnapshots } from "./projectSnapshot";
import { buildRevisionCompareModel, type RevisionCompareInput } from "./revisionCompare";
import { makeTestProjectData } from "./testFixture";

function changedData(): ProjectData {
  const modified = makeTestProjectData();
  modified.rooms = modified.rooms
    .filter((r) => r.id !== "r2")
    .map((r) => (r.id === "r1" ? { ...r, areaM2: 30, people: 8 } : r));
  modified.rooms.push({
    id: "r3",
    floorId: "f1",
    number: "103",
    name: "Склад",
    purpose: "warehouse",
    areaM2: 20,
    heightM: 3,
  });
  modified.networks = [
    {
      id: "net1",
      projectId: "p1",
      systemCode: "П1",
      systemKind: "supply",
      sections: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ];
  modified.selections = [
    {
      id: "sel1",
      projectId: "p1",
      kind: "fan",
      systemCode: "П1",
      createdAt: "2026-01-01T00:00:00.000Z",
      payloadJson: JSON.stringify({
        kind: "fan",
        systemCode: "П1",
        selected: { fan: { model: "TEST-FAN", brand: "Test" } },
      }),
    },
  ];
  modified.smokeCalcs = [
    {
      id: "smoke1",
      projectId: "p1",
      kind: "smoke",
      inputJson: JSON.stringify({ systemCode: "ДУ1", name: "Расчёт дыма" }),
      resultJson: "{}",
      engineVersion: "0.1.0",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  ];
  return modified;
}

function inputFor(diff: RevisionCompareInput["diff"]): RevisionCompareInput {
  return {
    projectName: "Тестовый проект",
    objectName: "Объект тест",
    organization: "ООО Тест",
    docCode: "ОВ-01",
    stage: "П",
    sheet: "1",
    totalSheets: "2",
    sideA: {
      label: "Ревизия №1",
      date: "01.01.2026",
      comment: "Исходная ревизия",
      hash: "a".repeat(64),
    },
    sideB: {
      label: "Текущее состояние",
      date: "02.01.2026",
      comment: "Правки после проверки",
      hash: "b".repeat(64),
    },
    diff,
    documentDate: "02.01.2026",
  };
}

describe("модель сравнения ревизий для PDF", () => {
  it("формирует разделы, показатели, списки изменений и детали по помещениям", () => {
    const base = makeTestProjectData();
    const modified = changedData();
    const diff = diffSnapshots(buildSnapshot(base), buildSnapshot(modified));
    expect(diff.hasChanges).toBe(true);

    const model = buildRevisionCompareModel(inputFor(diff));
    expect(model.title.heading).toBe("Сравнение ревизий проекта");
    expect(model.title.objectLine).toBe("Объект тест");
    expect(model.title.organization).toBe("ООО Тест");
    expect(model.title.date).toBe("02.01.2026");
    expect(model.toc).toEqual([
      "1. Сравниваемые состояния",
      "2. Сводные показатели и их изменение",
      "3. Помещения",
      "4. Сети воздуховодов",
      "5. Сохранённые подборы",
      "6. Расчёты дымоудаления",
      "7. Расчёты подпора",
      "8. Акустические расчёты",
      "9. Проверки естественной вентиляции",
      "10. Гидравлические расчёты",
    ]);
    const level1 = model.blocks
      .filter((b) => b.kind === "heading" && b.level === 1)
      .map((b) => (b.kind === "heading" ? b.text : ""));
    expect(level1).toEqual(model.toc);

    const tables = model.blocks.filter((b) => b.kind === "table");
    const sideTable = tables.find((b) => b.kind === "table" && b.rows[0]?.cells.includes("Комментарий"));
    expect(sideTable).toBeDefined();
    if (sideTable?.kind === "table") {
      const text = sideTable.rows.flatMap((r) => r.cells).join("\n");
      expect(text).toContain("Ревизия №1");
      expect(text).toContain("Текущее состояние");
      expect(text).toContain("01.01.2026");
      expect(text).toContain("02.01.2026");
      expect(text).toContain("Исходная ревизия");
      expect(text).toContain("Правки после проверки");
    }

    const metricsTable = tables.find((b) => b.kind === "table" && b.rows[0]?.cells.includes("Δ, %"));
    expect(metricsTable).toBeDefined();
    if (metricsTable?.kind === "table") {
      expect(metricsTable.rows.length).toBeGreaterThan(1);
    }

    const roomDetails = tables.find((b) => b.kind === "table" && b.rows[0]?.cells[0] === "Помещение");
    expect(roomDetails).toBeDefined();
    if (roomDetails?.kind === "table") {
      const r1 = roomDetails.rows.find((r) => r.cells[0] === "101 · Офис");
      expect(r1).toBeDefined();
      expect(r1?.cells[1]).toContain("Площадь");
      expect(r1?.cells[1]).toContain("Люди");
    }

    const allLists = model.blocks
      .filter((b) => b.kind === "list")
      .flatMap((b) => (b.kind === "list" ? b.items : []));
    expect(allLists).toContain("103 · Склад");
    expect(allLists).toContain("102 · Санузел");
    expect(allLists).toContain("101 · Офис");
    expect(allLists).toContain("Система П1");
    expect(allLists.some((x) => x.includes("fan") && x.includes("П1"))).toBe(true);
    expect(allLists).toContain("ДУ1 — Расчёт дыма");
    expect(allLists.some((x) => x.includes("a".repeat(64)))).toBe(true);
    expect(allLists.some((x) => x.includes("b".repeat(64)))).toBe(true);

    expect(model.signatures).toHaveLength(2);
    expect(model.signatures[0]?.role).toBe("A — Ревизия №1");
    expect(model.signatures[1]?.role).toBe("B — Текущее состояние");
  });

  it("при отсутствии различий явно указывает, что изменений нет", () => {
    const base = makeTestProjectData();
    const snapshot = buildSnapshot(base);
    const diff = diffSnapshots(snapshot, snapshot);
    expect(diff.hasChanges).toBe(false);

    const model = buildRevisionCompareModel(inputFor(diff));
    expect(model.toc).toEqual(["1. Сравниваемые состояния", "2. Результат сравнения"]);
    const paragraphs = model.blocks
      .filter((b) => b.kind === "paragraph")
      .map((b) => (b.kind === "paragraph" ? b.text : ""));
    expect(paragraphs).toContain("Изменений между выбранными состояниями не найдено.");
    expect(paragraphs.some((p) => p.includes("совпадают"))).toBe(true);
    expect(model.blocks.some((b) => b.kind === "table" && b.rows[0]?.cells.includes("Комментарий"))).toBe(true);
    expect(model.signatures).toHaveLength(2);
  });
});
