import { describe, it, expect } from "vitest";
import { ENGINE_VERSION } from "../core/result";
import { calcPressurization } from "../core/pressurization";
import { calcSmoke } from "../core/smoke";
import type { CalculationRow, DuctNetworkRow } from "../db/db";
import { defaultPressInput } from "./pressurizationData";
import { runSensitivity } from "./sensitivity";
import { defaultSmokeInput } from "./smokeData";
import { makeTestProjectData } from "./testFixture";

function smokeRow(): CalculationRow {
  const input = defaultSmokeInput("room", "ДУ1");
  const res = calcSmoke(input);
  if (!res.ok || !res.value) throw new Error("Не удалось выполнить тестовый расчёт дымоудаления");
  return {
    id: "calc-smoke",
    projectId: "p1",
    kind: "smoke",
    inputJson: JSON.stringify(input),
    resultJson: JSON.stringify({ result: res.value, selectedFan: null, fanAlternatives: [] }),
    engineVersion: ENGINE_VERSION,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function pressRow(): CalculationRow {
  const input = defaultPressInput("stairwell", "ПД1");
  const res = calcPressurization(input);
  if (!res.ok || !res.value) throw new Error("Не удалось выполнить тестовый расчёт подпора");
  return {
    id: "calc-press",
    projectId: "p1",
    kind: "pressurization",
    inputJson: JSON.stringify(input),
    resultJson: JSON.stringify({ result: res.value, selectedFan: null, fanAlternatives: [] }),
    engineVersion: ENGINE_VERSION,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function network(): DuctNetworkRow {
  return {
    id: "n1",
    projectId: "p1",
    systemCode: "П1",
    systemKind: "supply",
    sections: [
      {
        id: "s1",
        name: "Магистраль П1",
        parentId: null,
        flowM3h: 500,
        lengthM: 8,
        kind: "main",
        shape: "round",
        sizing: "auto",
        fittings: [{ id: "elbow90round", count: 2 }],
      },
    ],
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("анализ чувствительности", () => {
  it("пустой проект: только факторы воздухообмена", () => {
    const data = makeTestProjectData();
    const rows = runSensitivity(data);
    expect(rows.every((r) => r.group === "Воздухообмен")).toBe(true);
    expect(rows.some((r) => r.factor === "Число людей +10 %")).toBe(true);
    expect(rows.some((r) => r.factor === "Площадь помещений +10 %")).toBe(true);
  });

  it("учитывает помещения, сеть, дымоудаление и подпор", () => {
    const data = makeTestProjectData();
    data.networks = [network()];
    data.smokeCalcs = [smokeRow()];
    data.pressCalcs = [pressRow()];
    const rows = runSensitivity(data);

    const people = rows.find((r) => r.group === "Воздухообмен" && r.factor === "Число людей +10 %" && r.metric === "Приток по зданию");
    expect(people).toBeDefined();
    expect(people!.before).toBeGreaterThan(0);
    expect(people!.after).toBeGreaterThan(people!.before);

    const networkFlow = rows.find((r) => r.group === "Сеть П1" && r.metric === "Требуемый расход");
    expect(networkFlow).toBeDefined();
    expect(networkFlow!.after / networkFlow!.before).toBeCloseTo(1.1, 5);
    expect(networkFlow!.deltaPct).toBeCloseTo(10, 5);

    const smoke = rows.find((r) => r.group.startsWith("Дымоудаление") && r.metric === "Массовый расход дыма");
    expect(smoke).toBeDefined();
    expect(smoke!.factor).toContain("очага");
    expect(smoke!.after).not.toBe(smoke!.before);

    const press = rows.find((r) => r.group.startsWith("Подпор") && r.metric === "Подсосы через неплотности");
    expect(press).toBeDefined();
    expect(press!.factor).toBe("Неплотности дверей +50 %");
    expect(press!.after).toBeGreaterThan(press!.before);
  });
});
