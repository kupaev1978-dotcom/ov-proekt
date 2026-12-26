import { describe, it, expect } from "vitest";
import { buildKipSchedule } from "./kip";
import { makeTestProjectData } from "./testFixture";
import type { DuctNetworkRow } from "../db/db";

describe("ведомость КИП и автоматики", () => {
  it("пустой проект не даёт точек", () => {
    const schedule = buildKipSchedule(makeTestProjectData());
    expect(schedule.rows).toHaveLength(0);
    expect(schedule.totals.total).toBe(0);
  });

  it("формирует точки по сетям и считает итоги по типам сигналов", () => {
    const data = makeTestProjectData();
    const network: DuctNetworkRow = {
      id: "n1",
      projectId: "p1",
      systemCode: "П1",
      systemKind: "supply",
      sections: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    data.networks = [network];
    const schedule = buildKipSchedule(data);
    expect(schedule.rows.length).toBeGreaterThan(5);
    expect(schedule.totals.DO).toBeGreaterThanOrEqual(2);
    expect(schedule.totals.DI).toBeGreaterThanOrEqual(4);
    expect(schedule.totals.AI).toBeGreaterThanOrEqual(2);
    expect(schedule.totals.total).toBe(schedule.totals.AI + schedule.totals.AO + schedule.totals.DI + schedule.totals.DO);
    expect(schedule.rows.every((r) => r.quantity > 0 && r.system.length > 0)).toBe(true);
    expect(schedule.rows.some((r) => r.parameter.includes("Засорение фильтра"))).toBe(true);
  });
});
