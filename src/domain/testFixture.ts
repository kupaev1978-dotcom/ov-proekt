/** Общая тестовая фикстура проекта (не используется в приложении). */

import type { FloorRow, RoomRow } from "../db/db";
import { defaultClimate } from "../norms/climate";
import { summarizeBuilding } from "./roomCalc";
import type { ProjectData } from "./projectService";

export function makeTestProjectData(): ProjectData {
  const climate = defaultClimate();
  const floors: FloorRow[] = [{ id: "f1", buildingId: "b1", number: 1, name: "1 этаж" }];
  const rooms: RoomRow[] = [
    { id: "r1", floorId: "f1", number: "101", name: "Офис", purpose: "office", areaM2: 24, heightM: 3, people: 4 },
    { id: "r2", floorId: "f1", number: "102", name: "Санузел", purpose: "bathroom", areaM2: 4, heightM: 3 },
  ];
  return {
    project: {
      id: "p1",
      name: "Тестовый проект",
      city: climate.city,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      formatVersion: 1,
      climate,
    },
    building: { id: "b1", projectId: "p1", name: "Корпус 1", floorsCount: 1, floorHeightM: 3 },
    floors,
    rooms,
    summary: summarizeBuilding(rooms, floors, climate),
    climate,
    networks: [],
    selections: [],
    smokeCalcs: [],
    pressCalcs: [],
    acousticsCalcs: [],
    naturalCalcs: [],
    hydraulicsCalcs: [],
  };
}

export function makeArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}
