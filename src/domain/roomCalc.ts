import { calcAirExchange, type AirExchangeResult } from "../core/airExchange";
import type { CalcResult } from "../core/result";
import type { FloorRow, RoomRow } from "../db/db";
import { getPurposeNorm } from "../norms/purposes";

/** Объём помещения по площади и высоте, м³. */
export function roomVolumeM3(room: Pick<RoomRow, "areaM2" | "heightM">): number {
  const area = Number.isFinite(room.areaM2) ? Math.max(0, room.areaM2) : 0;
  const height = Number.isFinite(room.heightM) ? Math.max(0, room.heightM) : 0;
  return area * height;
}

/** Расчёт воздухообмена помещения по справочнику назначений. */
export function calcRoomAir(room: RoomRow): CalcResult<AirExchangeResult> {
  const norm = getPurposeNorm(room.purpose);
  return calcAirExchange({
    volumeM3: roomVolumeM3(room),
    people: room.people ?? 0,
    areaM2: Number.isFinite(room.areaM2) ? Math.max(0, room.areaM2) : 0,
    airChangesSupply: norm.airChangesSupply?.value,
    airChangesExhaust: norm.airChangesExhaust?.value,
    normPerPersonM3h: norm.normPerPersonM3h?.value,
    normPerAreaM3h: norm.normPerAreaM3h?.value,
  });
}

export interface RoomAirResult {
  room: RoomRow;
  floor: FloorRow | undefined;
  result: CalcResult<AirExchangeResult>;
}

export interface SystemTotal {
  code: string;
  kind: "supply" | "exhaust";
  flowM3h: number;
  roomIds: string[];
}

export interface BuildingSummary {
  rooms: RoomAirResult[];
  totalSupplyM3h: number;
  totalExhaustM3h: number;
  imbalanceM3h: number;
  systems: SystemTotal[];
  errorCount: number;
  warningCount: number;
}

/** Сводка по зданию: расходы по помещениям, системы, баланс. */
export function summarizeBuilding(rooms: RoomRow[], floors: FloorRow[]): BuildingSummary {
  const floorById = new Map(floors.map((f) => [f.id, f]));
  const results: RoomAirResult[] = rooms.map((room) => ({
    room,
    floor: floorById.get(room.floorId),
    result: calcRoomAir(room),
  }));

  let totalSupply = 0;
  let totalExhaust = 0;
  let errorCount = 0;
  let warningCount = 0;
  const systemMap = new Map<string, SystemTotal>();

  const addSystem = (code: string, kind: "supply" | "exhaust", flowM3h: number, roomId: string) => {
    const key = `${kind}:${code}`;
    const existing = systemMap.get(key);
    if (existing) {
      existing.flowM3h += flowM3h;
      existing.roomIds.push(roomId);
    } else {
      systemMap.set(key, { code, kind, flowM3h, roomIds: [roomId] });
    }
  };

  for (const { room, result } of results) {
    if (!result.ok || !result.value) {
      errorCount++;
      continue;
    }
    const v = result.value;
    totalSupply += v.supplyM3h;
    totalExhaust += v.exhaustM3h;
    warningCount += result.warnings.length;
    if (v.supplyM3h > 0) {
      addSystem(room.supplySystem?.trim() || "П1", "supply", v.supplyM3h, room.id);
    }
    if (v.exhaustM3h > 0) {
      addSystem(room.exhaustSystem?.trim() || "В1", "exhaust", v.exhaustM3h, room.id);
    }
  }

  const systems = [...systemMap.values()].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "supply" ? -1 : 1;
    return a.code.localeCompare(b.code, "ru");
  });

  return {
    rooms: results,
    totalSupplyM3h: totalSupply,
    totalExhaustM3h: totalExhaust,
    imbalanceM3h: totalSupply - totalExhaust,
    systems,
    errorCount,
    warningCount,
  };
}
