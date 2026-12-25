import type { RoomPurpose, RoomRow } from "../db/db";
import { parseCsv } from "./csv";
import { findPurpose } from "../norms/purposes";

/**
 * Импорт помещений из CSV.
 * Ожидаемые колонки (порядок произвольный, заголовок обязателен):
 * номер; наименование; назначение; площадь; высота; люди; приток; вытяжка; примечание
 * Разделитель ; , или табуляция; русская запятая в числах поддерживается.
 */

export interface RoomImportIssue {
  row: number;
  message: string;
}

export type RoomImportRoom = Omit<RoomRow, "id" | "floorId">;

export interface RoomImportResult {
  rooms: RoomImportRoom[];
  issues: RoomImportIssue[];
}

const HEADER_ALIASES: Record<string, keyof RoomRow> = {
  номер: "number",
  "№": "number",
  num: "number",
  наименование: "name",
  название: "name",
  помещение: "name",
  name: "name",
  назначение: "purpose",
  тип: "purpose",
  purpose: "purpose",
  площадь: "areaM2",
  "площадь, м2": "areaM2",
  "площадь, м²": "areaM2",
  area: "areaM2",
  высота: "heightM",
  "высота, м": "heightM",
  height: "heightM",
  люди: "people",
  "число людей": "people",
  people: "people",
  приток: "supplySystem",
  "система притока": "supplySystem",
  supply: "supplySystem",
  вытяжка: "exhaustSystem",
  "система вытяжки": "exhaustSystem",
  exhaust: "exhaustSystem",
  примечание: "notes",
  notes: "notes",
};

function parseNum(s: string | undefined): number | null {
  if (s === undefined) return null;
  const cleaned = s.replace(/\s|\u00a0/g, "").replace(",", ".").trim();
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function importRoomsCsv(text: string): RoomImportResult {
  const rows = parseCsv(text);
  if (rows.length === 0) {
    return { rooms: [], issues: [{ row: 0, message: "Файл пуст." }] };
  }
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const columnMap = new Map<number, keyof RoomRow>();
  header.forEach((h, i) => {
    const key = HEADER_ALIASES[h];
    if (key) columnMap.set(i, key);
  });

  const hasNumber = [...columnMap.values()].includes("number");
  const hasArea = [...columnMap.values()].includes("areaM2");
  if (!hasNumber || !hasArea) {
    return {
      rooms: [],
      issues: [
        {
          row: 1,
          message: "В заголовке нужны колонки «Номер» и «Площадь». Остальные — по желанию.",
        },
      ],
    };
  }

  const rooms: RoomImportRoom[] = [];
  const issues: RoomImportIssue[] = [];

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r]!;
    const rowNum = r + 1;
    const rec: Partial<Record<keyof RoomRow, string>> = {};
    columnMap.forEach((key, idx) => {
      rec[key] = (cells[idx] ?? "").trim();
    });

    const number = rec.number ?? "";
    if (number === "") {
      issues.push({ row: rowNum, message: "Не указан номер помещения — строка пропущена." });
      continue;
    }
    const area = parseNum(rec.areaM2);
    if (area === null || area <= 0) {
      issues.push({ row: rowNum, message: `Помещение ${number}: площадь не задана или не положительна — строка пропущена.` });
      continue;
    }
    const height = parseNum(rec.heightM) ?? 3;
    const people = parseNum(rec.people);
    const purpose: RoomPurpose = findPurpose(rec.purpose ?? "") ?? "other";

    rooms.push({
      number,
      name: rec.name?.trim() || `Помещение ${number}`,
      purpose,
      areaM2: area,
      heightM: height > 0 ? height : 3,
      people: people !== null && people >= 0 ? Math.round(people) : undefined,
      supplySystem: rec.supplySystem?.trim() || undefined,
      exhaustSystem: rec.exhaustSystem?.trim() || undefined,
      notes: rec.notes?.trim() || undefined,
    });
  }

  return { rooms, issues };
}
