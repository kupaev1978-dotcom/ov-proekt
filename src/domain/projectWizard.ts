/**
 * Мастер первого проекта: черновик этажей и помещений, шаги мастера,
 * предварительный расчёт воздухообмена и сохранение проекта в IndexedDB.
 */

import type { FloorRow, ProjectRow, RoomLoads, RoomRow } from "../db/db";
import type { RoomImportRoom } from "../io/roomImport";
import { defaultClimate, findClimate, type ClimateParams } from "../norms/climate";
import type { ProjectData } from "./projectService";
import {
  addImportedRooms,
  createFloor,
  createProject,
  createRoom,
  deleteFloor,
  deleteRoom,
  getProjectData,
  updateBuilding,
  updateFloor,
  updateProject,
  updateProjectClimate,
  updateRoom,
} from "./projectService";
import { summarizeBuilding, type BuildingSummary } from "./roomCalc";
import type { ProjectTemplate, ProjectTemplateId } from "./projectTemplates";

export const WIZARD_STEPS = [
  { id: "object", title: "Объект", hint: "Название объекта, здание и шаблон." },
  { id: "city", title: "Город", hint: "Расчётный климат для теплопотерь и теплоизбытков." },
  { id: "structure", title: "Этажи и помещения", hint: "Проверьте и отредактируйте этажи, помещения и нагрузки." },
  { id: "systems", title: "Системы", hint: "Типовые системы притока и вытяжки по помещениям." },
  { id: "calc", title: "Первый расчёт", hint: "Воздухообмен, дисбаланс и проверки перед сохранением." },
] as const;

export type WizardStepId = (typeof WIZARD_STEPS)[number]["id"];

export interface WizardDraftRoom extends RoomImportRoom {
  key: string;
  id?: string;
}

export interface WizardDraftFloor {
  key: string;
  id?: string;
  number: number;
  name: string;
  rooms: WizardDraftRoom[];
}

export interface WizardDraft {
  floors: WizardDraftFloor[];
}

export interface WizardMeta {
  projectName: string;
  buildingName: string;
  city: string;
  templateId?: ProjectTemplateId;
  templateNotice?: string;
}

export interface WizardPreview {
  floors: FloorRow[];
  rooms: RoomRow[];
  summary: BuildingSummary;
  climate: ClimateParams;
  climateMatched: boolean;
  loadsRoomCount: number;
}

let keyCounter = 0;

export function nextWizardKey(prefix: string): string {
  keyCounter += 1;
  return `${prefix}:${keyCounter}`;
}

function copyRoomFields(room: RoomImportRoom): RoomImportRoom {
  const out: RoomImportRoom = {
    number: room.number,
    name: room.name,
    purpose: room.purpose,
    areaM2: room.areaM2,
    heightM: room.heightM,
  };
  if (room.people !== undefined) out.people = room.people;
  if (room.supplySystem !== undefined) out.supplySystem = room.supplySystem;
  if (room.exhaustSystem !== undefined) out.exhaustSystem = room.exhaustSystem;
  if (room.loads !== undefined) out.loads = JSON.parse(JSON.stringify(room.loads)) as RoomLoads;
  if (room.notes !== undefined) out.notes = room.notes;
  return out;
}

function blankFloor(): WizardDraftFloor {
  return { key: nextWizardKey("floor"), number: 1, name: "1 этаж", rooms: [] };
}

/** Черновик мастера по шаблону; null — пустой проект с одним этажом. */
export function draftFromTemplate(template: ProjectTemplate | null | undefined): WizardDraft {
  if (!template) return { floors: [blankFloor()] };
  const floors: WizardDraftFloor[] = template.floors.map((floor, fi) => ({
    key: `tpl:${template.id}:floor:${fi}`,
    number: floor.number,
    name: floor.name,
    rooms: floor.rooms.map((room, ri) => ({
      ...copyRoomFields(room),
      key: `tpl:${template.id}:floor:${fi}:room:${ri}`,
    })),
  }));
  return { floors: floors.length > 0 ? floors : [blankFloor()] };
}

/** Черновик мастера по текущим данным проекта. */
export function draftFromProjectData(data: ProjectData): WizardDraft {
  const floors: WizardDraftFloor[] = data.floors.map((floor) => ({
    key: `project:floor:${floor.id}`,
    id: floor.id,
    number: floor.number,
    name: floor.name ?? `${floor.number} этаж`,
    rooms: data.rooms
      .filter((room) => room.floorId === floor.id)
      .map((room) => ({
        ...copyRoomFields(room),
        key: `project:room:${room.id}`,
        id: room.id,
      })),
  }));
  return { floors: floors.length > 0 ? floors : [blankFloor()] };
}

export function wizardMetaFromProject(data: ProjectData): WizardMeta {
  return {
    projectName: data.project.name,
    buildingName: data.building.name,
    city: data.project.city ?? data.climate.city,
    templateId: data.project.templateId as ProjectTemplateId | undefined,
    templateNotice: data.project.templateNotice,
  };
}

/** Климат мастера: известный город из справочника, иначе сохранённый климат или Москва. */
export function resolveWizardClimate(city: string, existing?: ClimateParams): ClimateParams {
  const trimmed = city.trim();
  const found = findClimate(trimmed);
  if (found) return found;
  if (existing && existing.city.toLowerCase() === trimmed.toLowerCase()) return existing;
  if (trimmed === "") return existing ?? defaultClimate();
  return { ...defaultClimate(), city: trimmed };
}

/** Предварительный расчёт мастера без записи в базу. */
export function buildWizardPreview(
  draft: WizardDraft,
  meta: Pick<WizardMeta, "city">,
  fallbackClimate?: ClimateParams,
): WizardPreview {
  const climate = resolveWizardClimate(meta.city, fallbackClimate);
  const buildingId = "wizard-building";
  const floors: FloorRow[] = draft.floors.map((floor) => ({
    id: floor.id ?? `wizard-floor:${floor.key}`,
    buildingId,
    number: floor.number,
    name: floor.name,
  }));
  const floorIdByKey = new Map(floors.map((floor, index) => [draft.floors[index]!.key, floor.id]));
  const rooms: RoomRow[] = [];
  for (const floor of draft.floors) {
    const floorId = floorIdByKey.get(floor.key);
    if (!floorId) continue;
    for (const room of floor.rooms) {
      rooms.push({
        ...copyRoomFields(room),
        id: room.id ?? `wizard-room:${room.key}`,
        floorId,
      });
    }
  }
  const summary = summarizeBuilding(rooms, floors, climate);
  const loadsRoomCount = rooms.filter((room) => room.loads && Object.keys(room.loads).length > 0).length;
  return {
    floors,
    rooms,
    summary,
    climate,
    climateMatched: findClimate(meta.city) !== null,
    loadsRoomCount,
  };
}

export interface WizardStepStatus {
  id: WizardStepId;
  title: string;
  hint: string;
  done: boolean;
}

/** Состояние шагов мастера для текущего проекта (для дашборда). */
export function buildProjectWizardSteps(data: ProjectData): WizardStepStatus[] {
  const objectDone = data.project.name.trim().length > 0 && data.building.name.trim().length > 0;
  const cityDone = Boolean(data.project.city && data.project.city.trim().length > 0);
  const structureDone = data.floors.length > 0 && data.rooms.length > 0;
  const systemsDone = data.summary.systems.length > 0;
  const calcDone =
    data.rooms.length > 0 &&
    data.summary.errorCount === 0 &&
    (data.summary.totalSupplyM3h > 0 || data.summary.totalExhaustM3h > 0);
  const done: Record<WizardStepId, boolean> = {
    object: objectDone,
    city: cityDone,
    structure: structureDone,
    systems: systemsDone,
    calc: calcDone,
  };
  return WIZARD_STEPS.map((step) => ({ ...step, done: done[step.id] }));
}

async function saveProjectMeta(
  projectId: string,
  meta: WizardMeta,
  fallbackName: string,
  existingClimate?: ClimateParams,
): Promise<void> {
  const patch: Partial<ProjectRow> = {
    name: meta.projectName.trim() || fallbackName,
  };
  if (meta.templateId) patch.templateId = meta.templateId;
  if (meta.templateNotice) patch.templateNotice = meta.templateNotice;
  await updateProject(projectId, patch);
  await updateProjectClimate(projectId, resolveWizardClimate(meta.city, existingClimate));
}

function normalizedFloors(draft: WizardDraft): WizardDraftFloor[] {
  return draft.floors.length > 0 ? draft.floors : [blankFloor()];
}

/** Создать новый проект по черновику мастера. */
export async function createProjectFromWizard(meta: WizardMeta, draft: WizardDraft): Promise<string> {
  const name = meta.projectName.trim() || "Новый проект";
  const city = meta.city.trim() || undefined;
  const projectId = await createProject(name, city);
  const data = await getProjectData(projectId);
  if (!data) return projectId;

  await saveProjectMeta(projectId, meta, name);
  await updateBuilding(data.building.id, {
    name: meta.buildingName.trim() || data.building.name,
  });

  const floors = normalizedFloors(draft);
  const firstFloorId = data.floors[0]?.id;
  for (let i = 0; i < floors.length; i++) {
    const draftFloor = floors[i]!;
    let floorId: string;
    if (i === 0 && firstFloorId) {
      floorId = firstFloorId;
    } else {
      floorId = await createFloor(data.building.id);
    }
    await updateFloor(floorId, { number: draftFloor.number, name: draftFloor.name });
    const rooms = draftFloor.rooms.map((room) => copyRoomFields(room));
    if (rooms.length > 0) await addImportedRooms(floorId, rooms);
  }
  await updateBuilding(data.building.id, { floorsCount: floors.length });
  return projectId;
}

/** Применить изменения мастера к существующему проекту (этажи, помещения, системы, климат). */
export async function applyWizardToProject(projectId: string, meta: WizardMeta, draft: WizardDraft): Promise<void> {
  const data = await getProjectData(projectId);
  if (!data) throw new Error("Проект не найден.");

  await saveProjectMeta(projectId, meta, data.project.name, data.climate);
  await updateBuilding(data.building.id, {
    name: meta.buildingName.trim() || data.building.name,
  });

  const floors = normalizedFloors(draft);
  const existingFloorIds = new Set(data.floors.map((floor) => floor.id));
  const floorIdByKey = new Map<string, string>();
  const keptFloorIds = new Set<string>();
  for (const draftFloor of floors) {
    let floorId = draftFloor.id && existingFloorIds.has(draftFloor.id) ? draftFloor.id : undefined;
    if (!floorId) floorId = await createFloor(data.building.id);
    await updateFloor(floorId, { number: draftFloor.number, name: draftFloor.name });
    floorIdByKey.set(draftFloor.key, floorId);
    keptFloorIds.add(floorId);
  }
  for (const floor of data.floors) {
    if (!keptFloorIds.has(floor.id)) await deleteFloor(floor.id);
  }
  await updateBuilding(data.building.id, { floorsCount: floors.length });

  const existingRoomById = new Map(data.rooms.map((room) => [room.id, room]));
  const keptRoomIds = new Set<string>();
  for (const draftFloor of floors) {
    const floorId = floorIdByKey.get(draftFloor.key);
    if (!floorId) continue;
    for (const draftRoom of draftFloor.rooms) {
      const fields = copyRoomFields(draftRoom);
      const existing = draftRoom.id ? existingRoomById.get(draftRoom.id) : undefined;
      if (existing) {
        await updateRoom(existing.id, { ...fields, floorId });
        keptRoomIds.add(existing.id);
      } else {
        await createRoom(floorId, fields);
      }
    }
  }
  for (const room of data.rooms) {
    if (keptFloorIds.has(room.floorId) && !keptRoomIds.has(room.id)) await deleteRoom(room.id);
  }
}
