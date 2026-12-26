import { describe, it, expect } from "vitest";
import type { CalculationRow } from "../db/db";
import { calcSmoke } from "../core/smoke";
import { buildProjectJournal, JOURNAL_GROUPS, type JournalGroupId } from "./projectJournal";
import { defaultSmokeInput } from "./smokeData";
import { summarizeBuilding } from "./roomCalc";
import { stageOfScreen } from "./dashboard";
import { makeTestProjectData } from "./testFixture";

function smokeRow(systemCode: string): CalculationRow {
  const input = defaultSmokeInput("room", systemCode);
  const res = calcSmoke(input);
  if (!res.ok || !res.value) throw new Error("Тестовый расчёт дымоудаления не выполнен");
  return {
    id: `smoke-${systemCode}`,
    projectId: "p1",
    kind: "smoke",
    inputJson: JSON.stringify(input),
    resultJson: JSON.stringify({ result: res.value, selectedFan: null, fanAlternatives: [] }),
    engineVersion: "0.1.0",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("единый журнал проверок проекта", () => {
  it("собирает пункты всех модулей с источником и экраном", () => {
    const data = makeTestProjectData();
    const journal = buildProjectJournal(data);
    const expected: JournalGroupId[] = [
      "loads",
      "exchange",
      "air",
      "networks",
      "equipment",
      "hvac",
      "smoke",
      "press",
      "acoustics",
      "natural",
      "hydraulics",
      "engineering",
      "completeness",
    ];
    expect(JOURNAL_GROUPS.map((g) => g.id)).toEqual(expected);
    expect(journal.items.length).toBeGreaterThan(0);
    for (const item of journal.items) {
      expect(["ok", "warn", "error"]).toContain(item.status);
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.message.length).toBeGreaterThan(0);
      expect(item.source.length).toBeGreaterThan(0);
      expect(stageOfScreen(item.screen)).toBeDefined();
      expect(item.groupTitle.length).toBeGreaterThan(0);
    }
    expect(journal.okCount + journal.warnCount + journal.errorCount).toBe(journal.items.length);
    const groupSum = journal.groups.reduce((s, g) => s + g.ok + g.warn + g.error, 0);
    expect(groupSum).toBe(journal.items.length);
    expect(journal.ready).toBe(journal.errorCount === 0);
    expect(journal.releaseMessage.length).toBeGreaterThan(0);
  });

  it("пустой проект: выпуск не готов, ошибка — помещения не заданы", () => {
    const base = makeTestProjectData();
    const data = { ...base, rooms: [], summary: summarizeBuilding([], base.floors, base.climate) };
    const journal = buildProjectJournal(data);
    expect(journal.ready).toBe(false);
    expect(journal.errorCount).toBeGreaterThanOrEqual(1);
    expect(journal.releaseMessage).toContain("Выпуск не готов");
    const roomError = journal.items.find((i) => i.group === "exchange" && i.status === "error");
    expect(roomError).toBeDefined();
    expect(roomError?.title).toContain("Помещения");
    expect(roomError?.screen).toBe("rooms");
  });

  it("повреждённый сохранённый расчёт — ошибка с переходом к исходному экрану", () => {
    const data = makeTestProjectData();
    const broken: CalculationRow = {
      id: "bad-smoke",
      projectId: "p1",
      kind: "smoke",
      inputJson: JSON.stringify({ systemCode: "ДУ1" }),
      resultJson: "not-json",
      engineVersion: "0.1.0",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const journal = buildProjectJournal({ ...data, smokeCalcs: [broken] });
    const item = journal.items.find(
      (i) => i.group === "smoke" && i.status === "error" && i.title.includes("Сохранённый расчёт"),
    );
    expect(item).toBeDefined();
    expect(item?.screen).toBe("smoke");
    expect(item?.source).toContain("СП 7.13130.2013");
    expect(journal.ready).toBe(false);
    expect(journal.releaseMessage).toContain("Выпуск не готов");
  });

  it("проверки сохранённого расчёта попадают в журнал со статусом и источником", () => {
    const data = makeTestProjectData();
    const row = smokeRow("ДУ1");
    const journal = buildProjectJournal({ ...data, smokeCalcs: [row] });
    const parsed = JSON.parse(row.resultJson!) as { result: { checks: { title: string; ok: boolean }[] } };
    const smokeItems = journal.items.filter((i) => i.group === "smoke");
    expect(smokeItems.length).toBeGreaterThanOrEqual(parsed.result.checks.length);
    for (const c of parsed.result.checks) {
      const item = smokeItems.find((i) => i.title === `Дымоудаление · ДУ1: ${c.title}`);
      expect(item).toBeDefined();
      expect(item?.status).toBe(c.ok ? "ok" : "error");
      expect(item?.screen).toBe("smoke");
      expect(item?.source).toContain("СП 7.13130.2013");
    }
  });

  it("модули нагрузок, сети, инженерии и комплектности дают замечания с источниками", () => {
    const data = makeTestProjectData();
    const journal = buildProjectJournal(data);
    const networkWarn = journal.items.find((i) => i.group === "networks" && i.status === "warn");
    expect(networkWarn).toBeDefined();
    expect(networkWarn?.screen).toBe("network");
    expect(networkWarn?.source).toContain("СП 60.13330.2020");

    const kip = journal.items.find((i) => i.group === "engineering" && i.title.includes("КИП"));
    expect(kip).toBeDefined();
    expect(kip?.screen).toBe("engineering");
    expect(kip?.source).toContain("СП 484.1311500.2020");

    const loads = journal.items.filter((i) => i.group === "loads");
    expect(loads.length).toBeGreaterThan(0);
    expect(loads.every((i) => i.screen === "loads" || i.screen === "rooms")).toBe(true);

    const completeness = journal.items.filter((i) => i.group === "completeness");
    expect(completeness.length).toBeGreaterThanOrEqual(1);
    expect(completeness.every((i) => i.source.length > 0)).toBe(true);
    expect(completeness.some((i) => i.title.toLowerCase().includes("норматив"))).toBe(true);
    expect(completeness.some((i) => i.title.includes("Спецификация"))).toBe(true);
  });
});
