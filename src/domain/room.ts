import type { RoomRow } from "../db/db";

/** Объём помещения по площади и высоте, м³. */
export function roomVolumeM3(room: Pick<RoomRow, "areaM2" | "heightM">): number {
  const area = Number.isFinite(room.areaM2) ? Math.max(0, room.areaM2) : 0;
  const height = Number.isFinite(room.heightM) ? Math.max(0, room.heightM) : 0;
  return area * height;
}
