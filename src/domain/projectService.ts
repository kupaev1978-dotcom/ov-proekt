import { db, type AirHandlingSettings, type CalculationRow, type DuctNetworkRow, type ProjectRow, type BuildingRow, type FloorRow, type PlanEquipmentItem, type RoomPlanPlacement, type RoomRow, type SelectionRow } from "../db/db";
import type { SavedAct } from "./acts";
import { summarizeBuilding, type BuildingSummary } from "./roomCalc";
import type { RoomImportRoom } from "../io/roomImport";
import { resolveClimate, type ClimateParams } from "../norms/climate";

function nowIso(): string {
  return new Date().toISOString();
}

export interface ProjectData {
  project: ProjectRow;
  building: BuildingRow;
  floors: FloorRow[];
  rooms: RoomRow[];
  summary: BuildingSummary;
  climate: ClimateParams;
  networks: DuctNetworkRow[];
  selections: SelectionRow[];
  smokeCalcs: CalculationRow[];
  pressCalcs: CalculationRow[];
  acousticsCalcs: CalculationRow[];
  naturalCalcs: CalculationRow[];
  hydraulicsCalcs: CalculationRow[];
}

export async function listProjects(): Promise<ProjectRow[]> {
  return db.projects.orderBy("updatedAt").reverse().toArray();
}

export async function createProject(name: string, city?: string): Promise<string> {
  const id = crypto.randomUUID();
  const buildingId = crypto.randomUUID();
  const now = nowIso();
  const project: ProjectRow = {
    id,
    name: name.trim() || "Новый проект",
    city: city?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    formatVersion: 1,
  };
  const building: BuildingRow = { id: buildingId, projectId: id, name: "Корпус 1", floorsCount: 1, floorHeightM: 3 };
  const floor: FloorRow = { id: crypto.randomUUID(), buildingId, number: 1, name: "1 этаж" };
  await db.transaction("rw", db.projects, db.buildings, db.floors, async () => {
    await db.projects.add(project);
    await db.buildings.add(building);
    await db.floors.add(floor);
  });
  return id;
}

export async function updateProject(id: string, patch: Partial<ProjectRow>): Promise<void> {
  await db.projects.update(id, { ...patch, updatedAt: nowIso() });
}

/** Сохранить акт в проекте (создаёт или заменяет по id). */
export async function saveProjectAct(projectId: string, act: SavedAct): Promise<SavedAct> {
  const project = await db.projects.get(projectId);
  if (!project) throw new Error("Проект не найден.");
  const now = nowIso();
  const saved: SavedAct = { ...act, updatedAt: now };
  const acts = project.acts ? [...project.acts] : [];
  const index = acts.findIndex((a) => a.id === act.id);
  if (index >= 0) acts[index] = saved;
  else acts.push(saved);
  await db.projects.update(projectId, { acts, updatedAt: now });
  return saved;
}

/** Удалить сохранённый акт из проекта. */
export async function deleteProjectAct(projectId: string, actId: string): Promise<void> {
  const project = await db.projects.get(projectId);
  if (!project?.acts) return;
  const acts = project.acts.filter((a) => a.id !== actId);
  if (acts.length === project.acts.length) return;
  await db.projects.update(projectId, { acts, updatedAt: nowIso() });
}

/** Сохранить подложку плана этажа и её размеры; масштаб сбрасывается до повторной калибровки. */
export async function saveFloorPlanImage(
  floorId: string,
  planImage: string,
  widthPx: number,
  heightPx: number,
): Promise<void> {
  const floor = await db.floors.get(floorId);
  if (!floor) throw new Error("Этаж не найден.");
  const next: FloorRow = { ...floor, planImage, planWidthPx: widthPx, planHeightPx: heightPx };
  delete next.planPxPerM;
  await db.floors.put(next);
}

/** Сохранить или удалить разметку помещения на плане этажа. */
export async function updateRoomPlacement(roomId: string, placement?: RoomPlanPlacement): Promise<void> {
  const room = await db.rooms.get(roomId);
  if (!room) throw new Error("Помещение не найдено.");
  const next: RoomRow = { ...room };
  if (placement) next.planPlacement = placement;
  else delete next.planPlacement;
  await db.rooms.put(next);
}

/** Добавить оборудование на план этажа с привязкой к системе и помещению. */
export async function addFloorEquipment(
  floorId: string,
  item: Omit<PlanEquipmentItem, "id">,
): Promise<PlanEquipmentItem> {
  const floor = await db.floors.get(floorId);
  if (!floor) throw new Error("Этаж не найден.");
  const saved: PlanEquipmentItem = { ...item, id: crypto.randomUUID() };
  const list = floor.planEquipment ? [...floor.planEquipment] : [];
  list.push(saved);
  await db.floors.put({ ...floor, planEquipment: list });
  return saved;
}

/** Удалить оборудование с плана этажа. */
export async function deleteFloorEquipment(floorId: string, equipmentId: string): Promise<void> {
  const floor = await db.floors.get(floorId);
  if (!floor?.planEquipment) return;
  const list = floor.planEquipment.filter((item) => item.id !== equipmentId);
  if (list.length === floor.planEquipment.length) return;
  const next: FloorRow = { ...floor };
  if (list.length > 0) next.planEquipment = list;
  else delete next.planEquipment;
  await db.floors.put(next);
}

/** Переместить оборудование на плане этажа. */
export async function moveFloorEquipment(
  floorId: string,
  equipmentId: string,
  x: number,
  y: number,
): Promise<PlanEquipmentItem | null> {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const floor = await db.floors.get(floorId);
  if (!floor?.planEquipment) return null;
  let updated: PlanEquipmentItem | null = null;
  const list = floor.planEquipment.map((item) => {
    if (item.id !== equipmentId) return item;
    updated = { ...item, x, y };
    return updated;
  });
  if (!updated) return null;
  await db.floors.put({ ...floor, planEquipment: list });
  return updated;
}

/** Заменить решётки и диффузоры в указанных помещениях результатами автоматической расстановки. */
export async function replaceFloorAirDevices(
  floorId: string,
  replaceRoomIds: string[],
  items: Omit<PlanEquipmentItem, "id">[],
): Promise<PlanEquipmentItem[]> {
  const floor = await db.floors.get(floorId);
  if (!floor) throw new Error("Этаж не найден.");
  const replaceSet = new Set(replaceRoomIds);
  const kept = (floor.planEquipment ?? []).filter((item) => {
    if (!item.roomId || !replaceSet.has(item.roomId)) return true;
    return item.kind !== "grille" && item.kind !== "diffuser";
  });
  const added: PlanEquipmentItem[] = items.map((item) => ({ ...item, id: crypto.randomUUID() }));
  const list = [...kept, ...added];
  const next: FloorRow = { ...floor };
  if (list.length > 0) next.planEquipment = list;
  else delete next.planEquipment;
  await db.floors.put(next);
  return added;
}

export async function updateBuilding(id: string, patch: Partial<BuildingRow>): Promise<void> {
  await db.buildings.update(id, patch);
}

export async function updateFloor(id: string, patch: Partial<FloorRow>): Promise<void> {
  await db.floors.update(id, patch);
}

/** Сохранить климатические параметры проекта (город и отредактированные значения А/Б). */
export async function updateProjectClimate(projectId: string, climate: ClimateParams): Promise<void> {
  await db.projects.update(projectId, {
    city: climate.city,
    climate,
    updatedAt: nowIso(),
  });
}

/** Сохранить настройки обработки приточного воздуха. */
export async function updateProjectAirHandling(projectId: string, airHandling: AirHandlingSettings): Promise<void> {
  await db.projects.update(projectId, { airHandling, updatedAt: nowIso() });
}

export async function getProjectData(projectId: string): Promise<ProjectData | null> {
  const project = await db.projects.get(projectId);
  if (!project) return null;
  const building = await db.buildings.where("projectId").equals(projectId).first();
  if (!building) return null;
  const floors = await db.floors.where("buildingId").equals(building.id).sortBy("number");
  const floorIds = floors.map((f) => f.id);
  const rooms = floorIds.length ? await db.rooms.where("floorId").anyOf(floorIds).toArray() : [];
  const order = new Map(floorIds.map((id, i) => [id, i]));
  rooms.sort((a, b) => {
    const fa = order.get(a.floorId) ?? 0;
    const fb = order.get(b.floorId) ?? 0;
    return fa !== fb ? fa - fb : a.number.localeCompare(b.number, "ru", { numeric: true });
  });
  const climate = resolveClimate(project);
  const summary = summarizeBuilding(rooms, floors, climate);
  const networks = await db.networks.where("projectId").equals(projectId).toArray();
  const selections = await db.selections.where("projectId").equals(projectId).toArray();
  const calculations = await db.calculations.where("projectId").equals(projectId).toArray();
  const smokeCalcs = calculations.filter((c) => c.kind === "smoke");
  const pressCalcs = calculations.filter((c) => c.kind === "pressurization");
  const acousticsCalcs = calculations.filter((c) => c.kind === "acoustics");
  const naturalCalcs = calculations.filter((c) => c.kind === "natural");
  const hydraulicsCalcs = calculations.filter((c) => c.kind === "hydraulics");
  return {
    project,
    building,
    floors,
    rooms,
    summary,
    climate,
    networks,
    selections,
    smokeCalcs,
    pressCalcs,
    acousticsCalcs,
    naturalCalcs,
    hydraulicsCalcs,
  };
}

/** Сохранить сеть воздуховодов (создаёт или обновляет). */
export async function saveNetwork(network: DuctNetworkRow): Promise<void> {
  await db.networks.put({ ...network, updatedAt: nowIso() });
}

export async function deleteNetwork(id: string): Promise<void> {
  await db.networks.delete(id);
}

export async function createFloor(buildingId: string): Promise<string> {
  const existing = await db.floors.where("buildingId").equals(buildingId).toArray();
  const next = existing.reduce((max, f) => Math.max(max, f.number), 0) + 1;
  const id = crypto.randomUUID();
  await db.floors.add({ id, buildingId, number: next, name: `${next} этаж` });
  await db.buildings.update(buildingId, { floorsCount: existing.length + 1 });
  return id;
}

export async function deleteFloor(floorId: string): Promise<void> {
  const floor = await db.floors.get(floorId);
  if (!floor) return;
  await db.transaction("rw", db.floors, db.rooms, db.buildings, async () => {
    await db.rooms.where("floorId").equals(floorId).delete();
    await db.floors.delete(floorId);
    const remaining = await db.floors.where("buildingId").equals(floor.buildingId).count();
    await db.buildings.update(floor.buildingId, { floorsCount: remaining });
  });
}

export async function createRoom(
  floorId: string,
  room: Omit<RoomRow, "id" | "floorId">,
): Promise<string> {
  const id = crypto.randomUUID();
  await db.rooms.add({ ...room, id, floorId });
  return id;
}

export async function updateRoom(id: string, patch: Partial<RoomRow>): Promise<void> {
  await db.rooms.update(id, patch);
}

export async function deleteRoom(id: string): Promise<void> {
  await db.rooms.delete(id);
}

export async function duplicateRoom(id: string): Promise<string | null> {
  const room = await db.rooms.get(id);
  if (!room) return null;
  const { id: _old, ...rest } = room;
  void _old;
  const newId = crypto.randomUUID();
  await db.rooms.add({ ...rest, id: newId, number: `${room.number}-копия`, name: room.name });
  return newId;
}

export async function addImportedRooms(floorId: string, rooms: RoomImportRoom[]): Promise<number> {
  const rows: RoomRow[] = rooms.map((r) => ({ ...r, id: crypto.randomUUID(), floorId }));
  await db.rooms.bulkAdd(rows);
  return rows.length;
}
