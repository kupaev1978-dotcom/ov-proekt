import { describe, it, expect } from "vitest";
import { findOperatingPointWithNetwork, solveParallelBranches } from "./ductRing";
import type { FanCurvePoint } from "./equipmentSelection";

describe("кольцевые и параллельные сети", () => {
  it("одинаковые параллельные ветви делят расход поровну", () => {
    const res = solveParallelBranches({
      totalFlowM3h: 1000,
      branches: [
        { name: "A", lengthM: 10, diameterMm: 315 },
        { name: "B", lengthM: 10, diameterMm: 315 },
      ],
    });
    expect(res.ok).toBe(true);
    const v = res.value!;
    expect(v.converged).toBe(true);
    expect(v.branches[0]!.flowM3h).toBeCloseTo(500, 1);
    expect(v.branches[1]!.flowM3h).toBeCloseTo(500, 1);
    expect(v.branches[0]!.pressureLossPa).toBeCloseTo(v.branches[1]!.pressureLossPa, 3);
  });

  it("ветвь с большим сопротивлением получает меньший расход при равных потерях", () => {
    const res = solveParallelBranches({
      totalFlowM3h: 1200,
      branches: [
        { name: "Короткая", lengthM: 5, diameterMm: 315 },
        { name: "Длинная", lengthM: 20, diameterMm: 315 },
      ],
    });
    expect(res.ok).toBe(true);
    const [a, b] = res.value!.branches;
    expect(a!.flowM3h).toBeGreaterThan(b!.flowM3h);
    expect(a!.flowM3h + b!.flowM3h).toBeCloseTo(1200, 1);
    // равенство потерь в параллельных ветвях
    expect(Math.abs(a!.pressureLossPa - b!.pressureLossPa) / Math.max(a!.pressureLossPa, b!.pressureLossPa)).toBeLessThan(0.03);
  });

  it("возвращает ошибку при одной ветви", () => {
    const res = solveParallelBranches({
      totalFlowM3h: 500,
      branches: [{ name: "A", lengthM: 10, diameterMm: 250 }],
    });
    expect(res.ok).toBe(false);
  });
});

describe("работа вентилятора в сети", () => {
  const curve: FanCurvePoint[] = [
    { qM3h: 0, pPa: 800 },
    { qM3h: 500, pPa: 720 },
    { qM3h: 1000, pPa: 500 },
    { qM3h: 1500, pPa: 200 },
    { qM3h: 1800, pPa: 0 },
  ];

  it("находит рабочую точку с квадратичной характеристикой сети", () => {
    const network = (q: number) => 500 * Math.pow(q / 1000, 2);
    const wp = findOperatingPointWithNetwork(curve, network);
    expect(wp).not.toBeNull();
    expect(wp!.qM3h).toBeCloseTo(1000, 1);
    expect(wp!.pPa).toBeCloseTo(500, 1);
  });

  it("возвращает null, если вентилятор не пересекает сеть", () => {
    const network = (q: number) => 2000 + 2 * q;
    expect(findOperatingPointWithNetwork(curve, network)).toBeNull();
  });
});
