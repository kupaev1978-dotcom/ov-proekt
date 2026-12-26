import { describe, it, expect } from "vitest";
import {
  buildSnapshot,
  canonicalJson,
  diffSnapshots,
  exportProjectJson,
  exportProjectZip,
  getMetrics,
  parseProjectJson,
  parseProjectZip,
  sha256Hex,
} from "./projectSnapshot";
import { summarizeBuilding } from "./roomCalc";
import { makeArrayBuffer, makeTestProjectData } from "./testFixture";

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

describe("снимки и ревизии", () => {
  it("SHA-256 известного значения", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("канонический JSON сортирует ключи объектов", () => {
    expect(canonicalJson({ b: 1, a: { z: 1, y: [3, { d: 1, c: 2 }] } })).toBe(
      '{"a":{"y":[3,{"c":2,"d":1}],"z":1},"b":1}',
    );
  });

  it("сравнение ревизий показывает изменение помещения и сводных показателей", () => {
    const base = makeTestProjectData();
    const modified = makeTestProjectData();
    modified.rooms = modified.rooms.map((r) => (r.id === "r1" ? { ...r, areaM2: 30, people: 8 } : r));
    modified.rooms.push({
      id: "r3",
      floorId: "f1",
      number: "103",
      name: "Склад",
      purpose: "warehouse",
      areaM2: 20,
      heightM: 3,
    });
    modified.summary = summarizeBuilding(modified.rooms, modified.floors, modified.climate);

    const diff = diffSnapshots(
      buildSnapshot(base),
      buildSnapshot(modified),
      getMetrics(base),
      getMetrics(modified),
    );
    expect(diff.hasChanges).toBe(true);
    expect(diff.rooms.changed).toContain("101 · Офис");
    const detail = diff.rooms.details.find((d) => d.roomId === "r1");
    expect(detail?.changes.some((c) => c.includes("Площадь"))).toBe(true);
    expect(detail?.changes.some((c) => c.includes("Люди"))).toBe(true);
    expect(diff.rooms.added).toContain("103 · Склад");
    expect(diff.metrics.some((m) => m.key === "supplyM3h" && m.delta !== 0)).toBe(true);
  });

  it("одинаковые снимки не дают различий", () => {
    const data = makeTestProjectData();
    const diff = diffSnapshots(buildSnapshot(data), buildSnapshot(data), getMetrics(data), getMetrics(data));
    expect(diff.hasChanges).toBe(false);
    expect(diff.metrics).toHaveLength(0);
    expect(diff.rooms.changed).toHaveLength(0);
  });
});

describe("экспорт и импорт проекта", () => {
  it("JSON проходит проверку целостности и обнаруживает подмену", async () => {
    const data = makeTestProjectData();
    const exported = await exportProjectJson(data);
    expect(exported.checksum).toMatch(/^[0-9a-f]{64}$/);
    const parsed = await parseProjectJson(exported.content);
    expect(parsed.snapshot.rooms).toHaveLength(2);
    expect(parsed.snapshot.project.name).toBe("Тестовый проект");
    expect(parsed.metrics.rooms).toBe(2);

    const tampered = exported.content.replace("Тестовый проект", "Подменённый проект");
    await expect(parseProjectJson(tampered)).rejects.toThrow(/SHA-256/);
  });

  it("ZIP хранит manifest.json и project.json и проверяет целостность", async () => {
    const data = makeTestProjectData();
    const exported = await exportProjectZip(data);
    expect(exported.manifest.files).toHaveLength(1);
    expect(exported.manifest.files[0]?.path).toBe("project.json");

    const parsed = await parseProjectZip(makeArrayBuffer(exported.bytes));
    expect(parsed.snapshot.rooms).toHaveLength(2);
    expect(parsed.snapshot.floors).toHaveLength(1);
    expect(parsed.metrics.supplyM3h).toBeCloseTo(data.summary.totalSupplyM3h, 6);

    // портим байт имени проекта внутри project.json (архив без сжатия)
    const needle = new TextEncoder().encode("Тестовый проект");
    const offset = indexOfBytes(exported.bytes, needle);
    expect(offset).toBeGreaterThan(0);
    const broken = exported.bytes.slice();
    broken[offset] = (broken[offset] ?? 0) ^ 0x01;
    await expect(parseProjectZip(makeArrayBuffer(broken))).rejects.toThrow(/целостности/);
  });

  it("чужой файл даёт понятную ошибку", async () => {
    await expect(parseProjectJson("{}")).rejects.toThrow(/формат/);
    await expect(parseProjectJson("не json")).rejects.toThrow(/JSON/);
  });
});
