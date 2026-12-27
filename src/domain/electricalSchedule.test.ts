import { describe, it, expect } from "vitest";
import { DEMO_CATALOGS } from "../catalog/demo";
import { selectFans } from "../core/equipmentSelection";
import type { DuctNetworkRow, SelectionRow } from "../db/db";
import { buildElectricalSchedule } from "./electricalSchedule";
import { fanCandidatesFromCatalogs } from "./equipment";
import { makeTestProjectData } from "./testFixture";

function fanSelectionRow(): SelectionRow {
  const candidate = fanCandidatesFromCatalogs(DEMO_CATALOGS)[0]!;
  const selected = selectFans([candidate], {
    requiredFlowM3h: 1000,
    requiredPressurePa: 200,
    systemPressurePa: 180,
  })[0]!;
  return {
    id: "sel-fan-1",
    projectId: "p1",
    kind: "fan",
    createdAt: "",
    payloadJson: JSON.stringify({
      kind: "fan",
      systemCode: "П1",
      requiredFlowM3h: 1000,
      requiredPressurePa: 200,
      systemPressurePa: 180,
      selected,
      alternatives: [],
    }),
  };
}

describe("сведение электрических нагрузок по оборудованию", () => {
  it("формирует ведомость по выбранному вентилятору с кабелем, автоматом и k_одн", () => {
    const data = makeTestProjectData();
    const row = fanSelectionRow();
    data.selections = [row];
    const schedule = buildElectricalSchedule(data);
    expect(schedule.result.ok).toBe(true);
    expect(schedule.rows).toHaveLength(1);
    const r = schedule.rows[0]!;
    const payload = JSON.parse(row.payloadJson) as { selected: { fan: { motorPowerKw: number } } };
    expect(r.category).toBe("Вентиляторы");
    expect(r.installedKw).toBeCloseTo(payload.selected.fan.motorPowerKw, 6);
    expect(r.designCurrentA).toBeGreaterThan(0);
    expect(r.breakerA).not.toBeNull();
    expect(r.cableSectionMm2).not.toBeNull();
    expect(schedule.result.value!.simultaneityFactor).toBeCloseTo(0.9, 6);
    expect(schedule.result.value!.demandKw).toBeCloseTo(r.demandKw * 0.9, 6);
    expect(schedule.assumptions.some((a) => a.includes("одновременности"))).toBe(true);
  });

  it("включает электроприводы по ведомости автоматики для сети", () => {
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
    const schedule = buildElectricalSchedule(data);
    const actuators = schedule.rows.find((r) => r.category === "Приводы");
    expect(actuators).toBeDefined();
    expect(actuators?.quantity).toBeGreaterThan(0);
    expect(actuators?.installedKw).toBeCloseTo(actuators!.quantity * 0.05, 6);
  });

  it("добавляет дополнительные потребители и применяет коэффициент одновременности", () => {
    const data = makeTestProjectData();
    const schedule = buildElectricalSchedule(data, {
      simultaneityFactor: 0.5,
      cableLengthM: 10,
      maxVoltageDropPercent: 5,
      extraConsumers: [
        {
          name: "Электронагреватель",
          ratedPowerKw: 6,
          quantity: 1,
          demandFactor: 1,
          cosPhi: 1,
          phases: 3,
          voltageV: 380,
        },
      ],
    });
    expect(schedule.rows).toHaveLength(1);
    const r = schedule.rows[0]!;
    expect(r.category).toBe("Дополнительные потребители");
    expect(r.installedKw).toBeCloseTo(6, 6);
    expect(schedule.result.value!.demandKw).toBeCloseTo(3, 6);
    expect(schedule.result.value!.totalCurrentA).toBeGreaterThan(0);
    expect(schedule.result.value!.feederBreakerA).not.toBeNull();
  });

  it("пустой проект без потребителей даёт ошибку и пустую ведомость", () => {
    const schedule = buildElectricalSchedule(makeTestProjectData());
    expect(schedule.result.ok).toBe(false);
    expect(schedule.rows).toHaveLength(0);
  });
});
