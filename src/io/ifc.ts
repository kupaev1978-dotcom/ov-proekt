/**
 * Упрощённый обмен с BIM (IFC4 STEP): экспорт и импорт помещений (IfcSpace).
 * Геометрия, площади и назначения помещений в IFC не переносятся полноценно —
 * это обмен составом помещений и этажей; для детального импорта использовать CSV.
 */

import type { FloorRow, RoomRow } from "../db/db";
import type { RoomImportRoom } from "./roomImport";

function stepString(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

function stepGuid(seed: string): string {
  // Детерминированный 32-символьный идентификатор IFC (hex) из строки.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let out = "";
  for (let i = 0; i < 32; i++) {
    h1 = Math.imul(h1 ^ seed.charCodeAt(i % Math.max(1, seed.length)), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + h1, 0x85ebca6b) >>> 0;
    out += "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$"[(h1 >>> (i % 4) * 6) & 0x3f] ?? "0";
  }
  return out;
}

/** Экспорт помещений проекта в упрощённый IFC4 STEP (IfcSpace с именем, номером и этажом). */
export function exportSpacesIfc(projectName: string, floors: FloorRow[], rooms: RoomRow[]): string {
  const lines: string[] = [];
  const floorById = new Map(floors.map((f) => [f.id, f]));
  lines.push("ISO-10303-21;");
  lines.push("HEADER;");
  lines.push("FILE_DESCRIPTION(('ОВ-Проект: упрощённый экспорт помещений'),'2;1');");
  lines.push(`FILE_NAME(${stepString(`${projectName}.ifc`)},'2026-12-27T00:00:00',('OV-Proekt'),('OV-Proekt'),'OV-Proekt','OV-Proekt','');`);
  lines.push("FILE_SCHEMA(('IFC4'));");
  lines.push("ENDSEC;");
  lines.push("DATA;");
  lines.push(`#1=IFCPROJECT(${stepString(stepGuid(projectName))},$,$,$,$,$,$,$,$);`);
  lines.push("#2=IFCBUILDING($,$,$,$,$,$,$,$,$,$,$,$);");
  let next = 10;
  for (const floor of floors) {
    const floorLine = next++;
    lines.push(`#${floorLine}=IFCBUILDINGSTOREY($,$,${stepString(floor.name ?? `Этаж ${floor.number}`)},$,$,$,$,$,$,$);`);
    const floorRooms = rooms.filter((r) => r.floorId === floor.id);
    for (const room of floorRooms) {
      const id = next++;
      // IfcSpace: GlobalId, OwnerHistory, Name, Description(этаж), ObjectType(площадь/назначение), ObjectPlacement, Representation, LongName(номер), CompositionType, PredefinedType
      lines.push(
        `#${id}=IFCSPACE(${stepString(stepGuid(`${room.id}:${room.number}`))},$,${stepString(room.name)},${stepString(floor.name ?? `Этаж ${floor.number}`)},${stepString(`AREA=${room.areaM2};H=${room.heightM};PURPOSE=${room.purpose}`)},$,$,${stepString(room.number)},.ELEMENT.,$);`,
      );
    }
  }
  void floorById;
  lines.push("ENDSEC;");
  lines.push("END-ISO-10303-21;");
  return lines.join("\n");
}

function splitStepArgs(text: string): string[] {
  const args: string[] = [];
  let cur = "";
  let inStr = false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inStr) {
      if (ch === "'" && text[i + 1] === "'") {
        cur += "'";
        i++;
      } else if (ch === "'") {
        inStr = false;
        cur += ch;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === "'") {
      inStr = true;
      cur += ch;
    } else if (ch === "(") {
      depth++;
      cur += ch;
    } else if (ch === ")") {
      depth--;
      cur += ch;
    } else if (ch === "," && depth === 0) {
      args.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  args.push(cur.trim());
  return args;
}

function unstepString(arg: string | undefined): string | undefined {
  if (!arg) return undefined;
  const t = arg.trim();
  if (!t.startsWith("'") || !t.endsWith("'")) return undefined;
  return t.slice(1, -1).replace(/''/g, "'");
}

export interface IfcImportedFloor {
  name: string;
  rooms: RoomImportRoom[];
}

export interface IfcImportResult {
  floors: IfcImportedFloor[];
  issues: string[];
}

/** Импорт помещений из IFC (IfcSpace): имя, номер, этаж; площадь/назначение по умолчанию — уточнить. */
export function importSpacesIfc(text: string): IfcImportResult {
  const floors = new Map<string, RoomImportRoom[]>();
  const issues: string[] = [];
  if (!/IFCSPACE\s*\(/i.test(text)) {
    issues.push("В файле не найдено ни одного помещения (IFCSPACE).");
    return { floors: [], issues };
  }
  const re = /IFCSPACE\s*\(([\s\S]*?)\)\s*;/gi;
  let m: RegExpExecArray | null;
  let count = 0;
  while ((m = re.exec(text))) {
    const args = splitStepArgs(m[1] ?? "");
    const name = unstepString(args[2]) ?? "";
    const floorName = unstepString(args[3]) ?? "Импортированный этаж";
    const objectType = unstepString(args[4]) ?? "";
    const number = unstepString(args[7]) ?? (name || `Имп-${count + 1}`);
    let area = 10;
    let height = 3;
    let purpose = "other";
    const areaMatch = /AREA=([\d.,]+)/i.exec(objectType);
    if (areaMatch) {
      const a = Number(areaMatch[1]!.replace(",", "."));
      if (Number.isFinite(a) && a > 0) area = a;
    }
    const hMatch = /H=([\d.,]+)/i.exec(objectType);
    if (hMatch) {
      const h = Number(hMatch[1]!.replace(",", "."));
      if (Number.isFinite(h) && h > 0) height = h;
    }
    const pMatch = /PURPOSE=([A-Za-z]+)/i.exec(objectType);
    if (pMatch && pMatch[1]) purpose = pMatch[1].toLowerCase();
    const list = floors.get(floorName) ?? [];
    list.push({
      number,
      name: name || number,
      purpose: "other",
      areaM2: area,
      heightM: height,
      notes: `Импортировано из IFC; назначение (${purpose}) уточнить.`,
    });
    floors.set(floorName, list);
    count++;
  }
  if (count === 0) issues.push("Не удалось разобрать помещения IFCSPACE — проверьте формат файла (IFC4 STEP).");
  return {
    floors: [...floors.entries()].map(([name, rooms]) => ({ name, rooms })),
    issues,
  };
}
