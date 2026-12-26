import { describe, it, expect } from "vitest";
import { computeVirtualWindow } from "./virtual";

describe("виртуализация таблиц", () => {
  it("короткие таблицы не виртуализируются", () => {
    const w = computeVirtualWindow({ count: 10, rowHeight: 48, scrollTop: 0, viewportHeight: 480 });
    expect(w.virtualized).toBe(false);
    expect(w.start).toBe(0);
    expect(w.end).toBe(10);
    expect(w.topSpacerHeight).toBe(0);
    expect(w.bottomSpacerHeight).toBe(0);
  });

  it("для длинной таблицы возвращает видимое окно с запасом", () => {
    const w = computeVirtualWindow({
      count: 1000,
      rowHeight: 48,
      scrollTop: 48 * 100,
      viewportHeight: 480,
      overscan: 5,
      maxRows: 120,
    });
    expect(w.virtualized).toBe(true);
    expect(w.start).toBe(95);
    expect(w.end).toBe(115);
    expect(w.topSpacerHeight).toBe(95 * 48);
    expect(w.bottomSpacerHeight).toBe((1000 - 115) * 48);
  });

  it("прокрутка за пределы списка ограничивается", () => {
    const w = computeVirtualWindow({
      count: 500,
      rowHeight: 48,
      scrollTop: 1_000_000,
      viewportHeight: 480,
      overscan: 4,
      maxRows: 100,
    });
    expect(w.end).toBe(500);
    expect(w.start).toBeLessThanOrEqual(w.end);
    expect(w.bottomSpacerHeight).toBe(0);
    expect(w.topSpacerHeight + (w.end - w.start) * 48).toBe(500 * 48);
  });

  it("отрицательная прокрутка и пустой список не ломают окно", () => {
    const neg = computeVirtualWindow({ count: 300, rowHeight: 48, scrollTop: -100, viewportHeight: 480, maxRows: 100 });
    expect(neg.start).toBe(0);
    expect(neg.topSpacerHeight).toBe(0);
    const empty = computeVirtualWindow({ count: 0, rowHeight: 48, scrollTop: 0, viewportHeight: 480 });
    expect(empty).toMatchObject({ start: 0, end: 0, virtualized: false });
  });
});
