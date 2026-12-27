import { describe, it, expect } from "vitest";
import { DEMO_CATALOGS } from "../catalog/demo";
import { coilCandidatesFromCatalogs } from "../domain/equipment";
import { evaluateCoil, selectCoils } from "./coilSelection";

describe("подбор калориферов и охладителей по каталогам", () => {
  const candidates = coilCandidatesFromCatalogs(DEMO_CATALOGS);
  const waterHeaters = candidates.filter((c) => c.coilKind === "heater" && c.medium === "water");
  const electricHeaters = candidates.filter((c) => c.coilKind === "heater" && c.medium === "electric");
  const coolers = candidates.filter((c) => c.coilKind === "cooler");

  it("демонстрационный каталог содержит водяные и электрические нагреватели и охладители", () => {
    expect(waterHeaters.length).toBeGreaterThan(0);
    expect(electricHeaters.length).toBeGreaterThan(0);
    expect(coolers.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(c.catalogName).toContain("Демонстрационный");
      expect(c.catalogRef).toBeDefined();
      expect(c.ratedAirflowM3h).toBeGreaterThan(0);
      expect(c.airflowMinM3h).toBeLessThan(c.airflowMaxM3h);
      expect(c.powerKw).toBeGreaterThan(0);
      expect(c.faceAreaM2).toBeGreaterThan(0);
      expect(c.maxFaceVelocityMs).toBeGreaterThan(0);
      expect(c.airPressureDropPa).toBeGreaterThanOrEqual(0);
      if (c.medium === "water") {
        expect(c.waterFlowM3h).toBeGreaterThan(0);
        expect(c.waterPressureDropKPa).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("подбирает водяной нагреватель с проверкой мощности, воздуха, скорости и теплоносителя", () => {
    const results = selectCoils(candidates, {
      coilKind: "heater",
      requiredPowerKw: 35,
      requiredAirflowM3h: 2000,
      requiredWaterFlowM3h: 1.2,
      medium: "water",
      airInletTC: -20,
      airOutletTC: 16,
      airInletHKJkg: -18,
      airOutletHKJkg: 18,
      governingPeriod: "Холодный период — Подогрев",
    });
    expect(results.length).toBeGreaterThan(0);
    const ok = results.find((r) => r.ok);
    expect(ok).toBeDefined();
    expect(ok!.item.medium).toBe("water");
    expect(ok!.item.coilKind).toBe("heater");
    expect(ok!.powerOk).toBe(true);
    expect(ok!.airflowOk).toBe(true);
    expect(ok!.faceVelocityOk).toBe(true);
    expect(ok!.faceVelocityMs).not.toBeNull();
    expect(ok!.faceVelocityMs!).toBeLessThanOrEqual(ok!.item.maxFaceVelocityMs + 1e-9);
    expect(ok!.airPressureDropPa).not.toBeNull();
    expect(ok!.airPressureDropOk).toBe(true);
    expect(ok!.waterFlowOk).toBe(true);
    expect(ok!.requiredWaterFlowM3h).toBeCloseTo(1.2, 6);
    expect(ok!.waterPressureDropKPa).not.toBeNull();
    expect(ok!.waterPressureDropOk).toBe(true);
    expect(ok!.airParamsOk).toBe(true);
    expect(ok!.checks.map((c) => c.code)).toEqual(
      expect.arrayContaining(["power", "airflow", "faceVelocity", "airPressureDrop", "waterFlow", "waterPressureDrop", "airParams"]),
    );
    // Неподходящие позиции идут после подходящих.
    const firstNotOk = results.findIndex((r) => !r.ok);
    if (firstNotOk >= 0) {
      expect(results.slice(firstNotOk).every((r) => !r.ok)).toBe(true);
    }
  });

  it("подбирает электрический нагреватель без проверки теплоносителя", () => {
    const results = selectCoils(candidates, {
      coilKind: "heater",
      requiredPowerKw: 35,
      requiredAirflowM3h: 2000,
      requiredWaterFlowM3h: 1.0,
      medium: "electric",
      airInletTC: -20,
      airOutletTC: 16,
    });
    const ok = results.find((r) => r.ok);
    expect(ok).toBeDefined();
    expect(ok!.item.medium).toBe("electric");
    expect(ok!.waterFlowOk).toBe(true);
    expect(ok!.waterPressureDropOk).toBe(true);
    expect(ok!.waterPressureDropKPa).toBeNull();
    expect(ok!.checks.find((c) => c.code === "waterFlow")?.message).toContain("не требуется");
  });

  it("подбирает водяной охладитель по нагрузке и параметрам тёплого периода", () => {
    const results = selectCoils(candidates, {
      coilKind: "cooler",
      requiredPowerKw: 30,
      requiredAirflowM3h: 2000,
      requiredWaterFlowM3h: 2.5,
      medium: "water",
      airInletTC: 30,
      airOutletTC: 15,
      airInletHKJkg: 60,
      airOutletHKJkg: 40,
    });
    const ok = results.find((r) => r.ok);
    expect(ok).toBeDefined();
    expect(ok!.item.coilKind).toBe("cooler");
    expect(ok!.item.medium).toBe("water");
    expect(ok!.airParamsOk).toBe(true);
    expect(ok!.waterFlowOk).toBe(true);
    expect(ok!.waterPressureDropKPa).not.toBeNull();
  });

  it("при отсутствии подходящей позиции возвращает причины и требуемые параметры", () => {
    const results = selectCoils(candidates, {
      coilKind: "heater",
      requiredPowerKw: 5000,
      requiredAirflowM3h: 2000,
      requiredWaterFlowM3h: 1.2,
      airInletTC: -20,
      airOutletTC: 16,
    });
    expect(results.length).toBe(candidates.filter((c) => c.coilKind === "heater").length);
    expect(results.some((r) => r.ok)).toBe(false);
    const first = results[0]!;
    expect(first.requiredPowerKw).toBe(5000);
    expect(first.requiredAirflowM3h).toBe(2000);
    expect(first.issues.join(" ")).toContain("Недостаточная мощность");
  });

  it("проверяет расход воздуха, скорость, теплоноситель и параметры воздуха из i-d", () => {
    const base = waterHeaters[0]!;
    const overFlow = evaluateCoil(base, {
      coilKind: "heater",
      requiredPowerKw: 1,
      requiredAirflowM3h: 50000,
      requiredWaterFlowM3h: 0.1,
      airInletTC: 0,
      airOutletTC: 10,
    });
    expect(overFlow.ok).toBe(false);
    expect(overFlow.airflowOk).toBe(false);
    expect(overFlow.faceVelocityOk).toBe(false);
    expect(overFlow.issues.join(" ")).toContain("вне рабочего диапазона");
    expect(overFlow.issues.join(" ")).toContain("выше допустимой");

    const tooMuchWater = evaluateCoil(base, {
      coilKind: "heater",
      requiredPowerKw: 10,
      requiredAirflowM3h: 1000,
      requiredWaterFlowM3h: 99,
      airInletTC: 0,
      airOutletTC: 10,
    });
    expect(tooMuchWater.ok).toBe(false);
    expect(tooMuchWater.waterFlowOk).toBe(false);
    expect(tooMuchWater.issues.join(" ")).toContain("больше номинального");

    const noWaterData = evaluateCoil({ ...base, waterFlowM3h: undefined }, {
      coilKind: "heater",
      requiredPowerKw: 10,
      requiredAirflowM3h: 1000,
      requiredWaterFlowM3h: 0.3,
    });
    expect(noWaterData.ok).toBe(false);
    expect(noWaterData.issues.join(" ")).toContain("номинальный расход теплоносителя");

    const wrongDirection = evaluateCoil(base, {
      coilKind: "heater",
      requiredPowerKw: 10,
      requiredAirflowM3h: 1000,
      requiredWaterFlowM3h: 0.3,
      airInletTC: 20,
      airOutletTC: 10,
    });
    expect(wrongDirection.airParamsOk).toBe(false);
    expect(wrongDirection.issues.join(" ")).toContain("не нагревается");

    const wrongMedium = evaluateCoil(base, {
      coilKind: "heater",
      requiredPowerKw: 10,
      requiredAirflowM3h: 1000,
      requiredWaterFlowM3h: 0.3,
      medium: "electric",
    });
    expect(wrongMedium.ok).toBe(false);
    expect(wrongMedium.issues.join(" ")).toContain("не соответствует выбранному фильтру");
  });
});
