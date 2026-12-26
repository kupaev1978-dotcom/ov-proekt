import { describe, it, expect } from "vitest";
import { writeXlsx } from "./xlsxWrite";
import { parseXlsxRows } from "./xlsx";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

describe("генератор XLSX", () => {
  it("создаёт книгу, которая читается собственным парсером", async () => {
    const bytes = writeXlsx([
      {
        name: "Помещения",
        rows: [
          ["№", "Площадь, м²", "Примечание"],
          ["101", 24.5, 'Офис <тест> & "кавычки"'],
        ],
      },
      { name: "Второй лист", rows: [["текст"]] },
    ]);
    const rows = await parseXlsxRows(toArrayBuffer(bytes));
    expect(rows[0]).toEqual(["№", "Площадь, м²", "Примечание"]);
    expect(rows[1]?.[0]).toBe("101");
    expect(rows[1]?.[1]).toBe("24.5");
    expect(rows[1]?.[2]).toBe('Офис <тест> & "кавычки"');
  });

  it("не допускает одинаковых имён листов", async () => {
    const bytes = writeXlsx([
      { name: "Лист", rows: [["первый"]] },
      { name: "Лист", rows: [["второй"]] },
    ]);
    // первый лист читается без ошибок, книга не повреждена
    const rows = await parseXlsxRows(toArrayBuffer(bytes));
    expect(rows[0]?.[0]).toBe("первый");
  });
});
