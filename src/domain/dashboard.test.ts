import { describe, it, expect } from "vitest";
import type { CalculationRow } from "../db/db";
import { buildDashboard, STAGES, stageOfScreen, screenTitle, type ProjectScreenId } from "./dashboard";
import { summarizeBuilding } from "./roomCalc";
import { makeTestProjectData } from "./testFixture";

describe("дашборд проекта и этапы", () => {
  it("этапы покрывают все рабочие экраны и идут в заданном порядке", () => {
    const required: ProjectScreenId[] = [
      "rooms",
      "import",
      "systems",
      "loads",
      "air",
      "network",
      "equipment",
      "smoke",
      "press",
      "hvac",
      "acoustics",
      "natural",
      "hydraulics",
      "engineering",
      "catalogs",
      "report",
      "exchange",
      "norms",
    ];
    const ids = STAGES.flatMap((s) => s.screens.map((sc) => sc.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of required) expect(ids).toContain(id);
    expect(STAGES.map((s) => s.title)).toEqual([
      "Исходные данные",
      "Нагрузки",
      "Воздухообмен",
      "Обработка воздуха",
      "Сети",
      "Оборудование",
      "Противопожарные расчёты",
      "Инженерия",
      "Выпуск",
    ]);
    expect(STAGES.every((s) => s.screens.length > 0)).toBe(true);
    expect(stageOfScreen("smoke")?.id).toBe("fire");
    expect(stageOfScreen("rooms")?.id).toBe("initial");
    expect(stageOfScreen("dashboard")).toBeUndefined();
    expect(screenTitle("dashboard")).toBe("Дашборд");
    expect(screenTitle("exchange")).toContain("обмен");
  });

  it("пустой проект: показатели нулевые, следующий шаг — помещения", () => {
    const base = makeTestProjectData();
    const data = {
      ...base,
      rooms: [],
      summary: summarizeBuilding([], base.floors, base.climate),
    };
    const model = buildDashboard(data);
    expect(model.stats.rooms).toBe(0);
    expect(model.stats.selections).toBe(0);
    expect(model.stats.calculations).toBe(0);
    expect(model.stages.find((s) => s.id === "initial")?.status).toBe("empty");
    expect(model.nextStep.stageId).toBe("initial");
    expect(model.nextStep.screen).toBe("rooms");
    expect(model.checks.passed).toBe(0);
    expect(model.checks.failed).toBe(0);
    expect(model.release.ready).toBe(false);
  });

  it("проект с помещениями: считает помещения, системы и проверки воздухообмена", () => {
    const data = makeTestProjectData();
    const model = buildDashboard(data);
    expect(model.stats.rooms).toBe(2);
    expect(model.stats.systems).toBe(data.summary.systems.length);
    expect(model.stats.systems).toBeGreaterThan(0);
    expect(model.stats.selections).toBe(0);
    expect(model.stats.calculations).toBe(0);
    expect(model.stages.find((s) => s.id === "initial")?.status).toBe("done");
    expect(model.stages.find((s) => s.id === "exchange")?.status).toBe("done");
    expect(model.stages.find((s) => s.id === "loads")?.status).toBe("empty");
    expect(model.stages.find((s) => s.id === "equipment")?.status).toBe("empty");
    expect(model.checks.passed).toBeGreaterThanOrEqual(2);
    expect(model.checks.failed).toBe(model.checks.items.length);
    expect(model.nextStep.stageId).toBe("loads");
    expect(model.nextStep.screen).toBe("loads");
    expect(model.stages.every((s) => s.screens.every((sc) => sc.title.length > 0))).toBe(true);
  });

  it("повреждённый сохранённый расчёт попадает в непройденные проверки", () => {
    const data = makeTestProjectData();
    const broken: CalculationRow = {
      id: "c1",
      projectId: "p1",
      kind: "smoke",
      inputJson: JSON.stringify({ systemCode: "ДУ1" }),
      resultJson: "not-json",
      engineVersion: "0.1.0",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const model = buildDashboard({ ...data, smokeCalcs: [broken] });
    expect(model.checks.failed).toBeGreaterThanOrEqual(1);
    expect(model.checks.failed).toBe(model.checks.items.length);
    expect(model.checks.items.some((i) => i.scope.includes("Дымоудаление"))).toBe(true);
    expect(model.stages.find((s) => s.id === "fire")?.status).toBe("progress");
    expect(model.stats.calculations).toBe(1);
  });
});
