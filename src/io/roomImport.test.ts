import { describe, it, expect } from "vitest";
import { parseCsv, csvEscape, detectDelimiter } from "./csv";
import { importRoomsCsv } from "./roomImport";

describe("CSV", () => {
  it("определяет разделитель по первой строке", () => {
    expect(detectDelimiter("a;b;c")).toBe(";");
    expect(detectDelimiter("a,b,c")).toBe(",");
    expect(detectDelimiter("a\tb\tc")).toBe("\t");
  });

  it("разбирает простые строки", () => {
    expect(parseCsv("a;b\nc;d")).toEqual([["a", "b"], ["c", "d"]]);
  });

  it("разбирает кавычки и вложенный разделитель", () => {
    expect(parseCsv('"a;1";b')).toEqual([["a;1", "b"]]);
    expect(parseCsv('"say ""hi""";x')).toEqual([['say "hi"', "x"]]);
  });

  it("убирает BOM и пустые строки", () => {
    expect(parseCsv("\uFEFFa;b\n\nc;d\n")).toEqual([["a", "b"], ["c", "d"]]);
  });

  it("экранирует значение с разделителем", () => {
    expect(csvEscape("a;b")).toBe('"a;b"');
    expect(csvEscape("ab")).toBe("ab");
  });
});

describe("импорт помещений", () => {
  it("читает корректный файл с русским заголовком", () => {
    const csv = [
      "Номер;Наименование;Назначение;Площадь;Высота;Люди;Приток;Вытяжка",
      "101;Офис;офис;24;3;4;П1;В1",
      "102;Санузел;санузел;4;3;;П1;В1",
    ].join("\n");
    const r = importRoomsCsv(csv);
    expect(r.issues).toHaveLength(0);
    expect(r.rooms).toHaveLength(2);
    expect(r.rooms[0]).toMatchObject({
      number: "101",
      name: "Офис",
      purpose: "office",
      areaM2: 24,
      heightM: 3,
      people: 4,
      supplySystem: "П1",
    });
    expect(r.rooms[1]!.purpose).toBe("bathroom");
    expect(r.rooms[1]!.people).toBeUndefined();
  });

  it("русские запятые в числах", () => {
    const r = importRoomsCsv("Номер;Площадь;Высота\n101;12,5;2,7");
    expect(r.rooms[0]!.areaM2).toBeCloseTo(12.5, 3);
    expect(r.rooms[0]!.heightM).toBeCloseTo(2.7, 3);
  });

  it("неизвестное назначение → other, а не ошибка", () => {
    const r = importRoomsCsv("Номер;Площадь;Назначение\n101;20;космопорт");
    expect(r.rooms[0]!.purpose).toBe("other");
  });

  it("высота по умолчанию 3 м, если не задана", () => {
    const r = importRoomsCsv("Номер;Площадь\n101;20");
    expect(r.rooms[0]!.heightM).toBe(3);
  });

  it("строки с ошибками дают issue, а не падение", () => {
    const csv = [
      "Номер;Площадь",
      "101;20",
      ";5",
      "102;-3",
      "103;abc",
    ].join("\n");
    const r = importRoomsCsv(csv);
    expect(r.rooms).toHaveLength(1);
    expect(r.issues).toHaveLength(3);
    expect(r.issues[0]!.row).toBe(3);
  });

  it("пустой файл → ошибка", () => {
    expect(importRoomsCsv("").issues).toHaveLength(1);
    expect(importRoomsCsv("").rooms).toHaveLength(0);
  });

  it("нет нужных колонок → понятное сообщение", () => {
    const r = importRoomsCsv("Имя;Тип\nИванов;офис");
    expect(r.issues[0]!.message).toContain("Номер");
  });
});
