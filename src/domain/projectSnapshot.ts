/**
 * Снимки проекта, ревизии с SHA-256, сравнение ревизий и экспорт/импорт проекта (фаза 9).
 * Формат файла обмена — JSON (project.json) и ZIP (manifest.json + project.json).
 */

import {
  db,
  type BuildingRow,
  type CalculationRow,
  type DuctNetworkRow,
  type FloorRow,
  type ProjectRow,
  type RevisionRow,
  type RoomRow,
  type SelectionRow,
} from "../db/db";
import { ENGINE_VERSION } from "../core/result";
import { formatRu } from "../core/units";
import { purposeLabel } from "../norms/purposes";
import { resolveClimate } from "../norms/climate";
import { summarizeBuilding } from "./roomCalc";
import type { ProjectData } from "./projectService";
import { readZipFiles, writeZipStore, type ZipFileInput } from "../io/zip";

export const PROJECT_FILE_FORMAT = "ov-proekt-project" as const;
export const PROJECT_FILE_VERSION = 1;

export interface SnapshotData {
  project: ProjectRow;
  building: BuildingRow;
  floors: FloorRow[];
  rooms: RoomRow[];
  networks: DuctNetworkRow[];
  selections: SelectionRow[];
  smokeCalcs: CalculationRow[];
  pressCalcs: CalculationRow[];
  acousticsCalcs: CalculationRow[];
  naturalCalcs: CalculationRow[];
  hydraulicsCalcs: CalculationRow[];
}

export interface SnapshotMetrics {
  rooms: number;
  supplyM3h: number;
  exhaustM3h: number;
  imbalanceM3h: number;
  heatLossKw: number;
  gainSensibleKw: number;
  gainTotalKw: number;
  networks: number;
  selections: number;
  smokeCalcs: number;
  pressCalcs: number;
  acousticsCalcs: number;
  naturalCalcs: number;
  hydraulicsCalcs: number;
}

export function buildSnapshot(data: ProjectData): SnapshotData {
  return {
    project: data.project,
    building: data.building,
    floors: data.floors,
    rooms: data.rooms,
    networks: data.networks,
    selections: data.selections,
    smokeCalcs: data.smokeCalcs,
    pressCalcs: data.pressCalcs,
    acousticsCalcs: data.acousticsCalcs,
    naturalCalcs: data.naturalCalcs,
    hydraulicsCalcs: data.hydraulicsCalcs,
  };
}

/** Дополнить снимок отсутствующими массивами (совместимость со старыми ревизиями и файлами). */
function normalizeSnapshot(raw: Partial<SnapshotData> & Pick<SnapshotData, "project" | "building" | "rooms">): SnapshotData {
  return {
    project: raw.project,
    building: raw.building,
    floors: Array.isArray(raw.floors) ? raw.floors : [],
    rooms: raw.rooms,
    networks: Array.isArray(raw.networks) ? raw.networks : [],
    selections: Array.isArray(raw.selections) ? raw.selections : [],
    smokeCalcs: Array.isArray(raw.smokeCalcs) ? raw.smokeCalcs : [],
    pressCalcs: Array.isArray(raw.pressCalcs) ? raw.pressCalcs : [],
    acousticsCalcs: Array.isArray(raw.acousticsCalcs) ? raw.acousticsCalcs : [],
    naturalCalcs: Array.isArray(raw.naturalCalcs) ? raw.naturalCalcs : [],
    hydraulicsCalcs: Array.isArray(raw.hydraulicsCalcs) ? raw.hydraulicsCalcs : [],
  };
}

export function getMetrics(data: ProjectData): SnapshotMetrics {
  return {
    rooms: data.rooms.length,
    supplyM3h: data.summary.totalSupplyM3h,
    exhaustM3h: data.summary.totalExhaustM3h,
    imbalanceM3h: data.summary.imbalanceM3h,
    heatLossKw: data.summary.totalHeatLossW / 1000,
    gainSensibleKw: data.summary.totalGainSensibleW / 1000,
    gainTotalKw: data.summary.totalGainTotalW / 1000,
    networks: data.networks.length,
    selections: data.selections.length,
    smokeCalcs: data.smokeCalcs.length,
    pressCalcs: data.pressCalcs.length,
    acousticsCalcs: data.acousticsCalcs.length,
    naturalCalcs: data.naturalCalcs.length,
    hydraulicsCalcs: data.hydraulicsCalcs.length,
  };
}

export function computeSnapshotMetrics(snapshot: SnapshotData): SnapshotMetrics {
  const summary = summarizeBuilding(snapshot.rooms, snapshot.floors, resolveClimate(snapshot.project));
  return {
    rooms: snapshot.rooms.length,
    supplyM3h: summary.totalSupplyM3h,
    exhaustM3h: summary.totalExhaustM3h,
    imbalanceM3h: summary.imbalanceM3h,
    heatLossKw: summary.totalHeatLossW / 1000,
    gainSensibleKw: summary.totalGainSensibleW / 1000,
    gainTotalKw: summary.totalGainTotalW / 1000,
    networks: snapshot.networks.length,
    selections: snapshot.selections.length,
    smokeCalcs: snapshot.smokeCalcs.length,
    pressCalcs: snapshot.pressCalcs.length,
    acousticsCalcs: snapshot.acousticsCalcs.length,
    naturalCalcs: snapshot.naturalCalcs.length,
    hydraulicsCalcs: snapshot.hydraulicsCalcs.length,
  };
}

// --- Канонический JSON и SHA-256 ------------------------------------------------

function normalizeForCanonical(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : normalizeForCanonical(v)));
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const v = obj[key];
    if (v === undefined) continue;
    out[key] = normalizeForCanonical(v);
  }
  return out;
}

/** Детерминированная сериализация: ключи объектов отсортированы. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalizeForCanonical(value));
}

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("SHA-256 недоступен: требуется crypto.subtle (защищённый контекст браузера).");
  }
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  const view = new Uint8Array(digest);
  let hex = "";
  for (const b of view) hex += b.toString(16).padStart(2, "0");
  return hex;
}

export async function sha256Hex(text: string): Promise<string> {
  return sha256Bytes(new TextEncoder().encode(text));
}

// --- Ревизии --------------------------------------------------------------------

export interface RevisionContent {
  snapshot: SnapshotData;
  metrics: SnapshotMetrics;
}

export async function saveRevision(projectId: string, data: ProjectData, comment?: string): Promise<RevisionRow> {
  const snapshot = buildSnapshot(data);
  const hash = await sha256Hex(canonicalJson(snapshot));
  const metrics = getMetrics(data);
  const existing = await db.revisions.where("projectId").equals(projectId).toArray();
  const number = existing.reduce((max, r) => Math.max(max, r.number), 0) + 1;
  const content: RevisionContent = { snapshot, metrics };
  const row: RevisionRow = {
    id: crypto.randomUUID(),
    projectId,
    number,
    inputHash: hash,
    snapshotJson: JSON.stringify(content),
    createdAt: new Date().toISOString(),
    comment: comment?.trim() || undefined,
  };
  await db.revisions.add(row);
  return row;
}

export async function listRevisions(projectId: string): Promise<RevisionRow[]> {
  const rows = await db.revisions.where("projectId").equals(projectId).toArray();
  rows.sort((a, b) => b.number - a.number);
  return rows;
}

export function parseRevisionContent(row: RevisionRow): RevisionContent | null {
  try {
    const parsed = JSON.parse(row.snapshotJson) as Partial<RevisionContent> & Partial<SnapshotData>;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.snapshot && typeof parsed.snapshot === "object") {
      const snapRaw = parsed.snapshot as Partial<SnapshotData> & Pick<SnapshotData, "project" | "building" | "rooms">;
      const snapshot = normalizeSnapshot(snapRaw);
      return { snapshot, metrics: parsed.metrics ?? computeSnapshotMetrics(snapshot) };
    }
    if (Array.isArray(parsed.rooms) && parsed.project && parsed.building) {
      const snapshot = normalizeSnapshot(parsed as Partial<SnapshotData> & Pick<SnapshotData, "project" | "building" | "rooms">);
      return { snapshot, metrics: computeSnapshotMetrics(snapshot) };
    }
    return null;
  } catch {
    return null;
  }
}

// --- Сравнение ------------------------------------------------------------------

export interface MetricChange {
  key: keyof SnapshotMetrics;
  label: string;
  unit: string;
  before: number;
  after: number;
  delta: number;
  deltaPct: number | null;
}

export interface EntityChanges {
  added: string[];
  removed: string[];
  changed: string[];
}

export interface RoomChangeDetail {
  roomId: string;
  label: string;
  changes: string[];
}

export interface SnapshotDiff {
  metrics: MetricChange[];
  rooms: EntityChanges & { details: RoomChangeDetail[] };
  networks: EntityChanges;
  selections: EntityChanges;
  smokeCalcs: EntityChanges;
  pressCalcs: EntityChanges;
  acousticsCalcs: EntityChanges;
  naturalCalcs: EntityChanges;
  hydraulicsCalcs: EntityChanges;
  hasChanges: boolean;
}

const METRIC_DEFS: { key: keyof SnapshotMetrics; label: string; unit: string }[] = [
  { key: "rooms", label: "Помещений", unit: "шт." },
  { key: "supplyM3h", label: "Приток по зданию", unit: "м³/ч" },
  { key: "exhaustM3h", label: "Вытяжка по зданию", unit: "м³/ч" },
  { key: "imbalanceM3h", label: "Дисбаланс", unit: "м³/ч" },
  { key: "heatLossKw", label: "Теплопотери", unit: "кВт" },
  { key: "gainSensibleKw", label: "Теплоизбытки явные", unit: "кВт" },
  { key: "gainTotalKw", label: "Теплоизбытки полные", unit: "кВт" },
  { key: "networks", label: "Сетей воздуховодов", unit: "шт." },
  { key: "selections", label: "Сохранённых подборов", unit: "шт." },
  { key: "smokeCalcs", label: "Расчётов дымоудаления", unit: "шт." },
  { key: "pressCalcs", label: "Расчётов подпора", unit: "шт." },
  { key: "acousticsCalcs", label: "Акустических расчётов", unit: "шт." },
  { key: "naturalCalcs", label: "Проверок естественной вентиляции", unit: "шт." },
  { key: "hydraulicsCalcs", label: "Гидравлических расчётов", unit: "шт." },
];

function ruCompare(a: string, b: string): number {
  return a.localeCompare(b, "ru");
}

function roomLabel(room: RoomRow): string {
  return `${room.number} · ${room.name}`;
}

/** Сравнение строк без служебной метки времени обновления. */
function comparableRow(row: unknown): string {
  if (row && typeof row === "object" && !Array.isArray(row)) {
    const copy: Record<string, unknown> = { ...(row as Record<string, unknown>) };
    delete copy.updatedAt;
    return canonicalJson(copy);
  }
  return canonicalJson(row);
}

function diffEntities<T extends { id: string }>(a: T[], b: T[], label: (row: T) => string): EntityChanges {
  const mapA = new Map(a.map((r) => [r.id, r]));
  const mapB = new Map(b.map((r) => [r.id, r]));
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const row of b) {
    const prev = mapA.get(row.id);
    if (!prev) added.push(label(row));
    else if (comparableRow(prev) !== comparableRow(row)) changed.push(label(row));
  }
  for (const row of a) {
    if (!mapB.has(row.id)) removed.push(label(row));
  }
  return { added: added.sort(ruCompare), removed: removed.sort(ruCompare), changed: changed.sort(ruCompare) };
}

function diffRooms(a: RoomRow[], b: RoomRow[]): EntityChanges & { details: RoomChangeDetail[] } {
  const mapA = new Map(a.map((r) => [r.id, r]));
  const mapB = new Map(b.map((r) => [r.id, r]));
  const added: string[] = [];
  const removed: string[] = [];
  const details: RoomChangeDetail[] = [];

  for (const room of b) {
    const prev = mapA.get(room.id);
    if (!prev) {
      added.push(roomLabel(room));
      continue;
    }
    const changes: string[] = [];
    if (prev.number !== room.number) changes.push(`Номер: «${prev.number}» → «${room.number}»`);
    if (prev.name !== room.name) changes.push(`Наименование: «${prev.name}» → «${room.name}»`);
    if (prev.purpose !== room.purpose) changes.push(`Назначение: ${purposeLabel(prev.purpose)} → ${purposeLabel(room.purpose)}`);
    if (prev.areaM2 !== room.areaM2) changes.push(`Площадь: ${formatRu(prev.areaM2, 1)} → ${formatRu(room.areaM2, 1)} м²`);
    if (prev.heightM !== room.heightM) changes.push(`Высота: ${formatRu(prev.heightM, 2)} → ${formatRu(room.heightM, 2)} м`);
    if ((prev.people ?? 0) !== (room.people ?? 0)) changes.push(`Люди: ${prev.people ?? 0} → ${room.people ?? 0}`);
    if ((prev.supplySystem ?? "") !== (room.supplySystem ?? "")) {
      changes.push(`Система притока: ${prev.supplySystem || "—"} → ${room.supplySystem || "—"}`);
    }
    if ((prev.exhaustSystem ?? "") !== (room.exhaustSystem ?? "")) {
      changes.push(`Система вытяжки: ${prev.exhaustSystem || "—"} → ${room.exhaustSystem || "—"}`);
    }
    if (canonicalJson(prev.loads ?? null) !== canonicalJson(room.loads ?? null)) {
      changes.push("Изменены нагрузки (ограждения, источники, вредности)");
    }
    if ((prev.notes ?? "") !== (room.notes ?? "")) changes.push("Изменено примечание");
    if (prev.floorId !== room.floorId) changes.push("Изменён этаж");
    if (changes.length > 0) details.push({ roomId: room.id, label: roomLabel(room), changes });
  }
  for (const room of a) {
    if (!mapB.has(room.id)) removed.push(roomLabel(room));
  }
  details.sort((x, y) => ruCompare(x.label, y.label));
  return {
    added: added.sort(ruCompare),
    removed: removed.sort(ruCompare),
    changed: details.map((d) => d.label),
    details,
  };
}

function entityLabelOf(key: string, value: unknown): string {
  const obj = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (key === "networks") return `Система ${String(obj?.systemCode ?? "—")}`;
  if (key === "selections") {
    const roomId = obj?.roomId ? ` · ${String(obj.roomId).slice(0, 8)}` : "";
    return `${String(obj?.kind ?? "подбор")}${obj?.systemCode ? ` · ${String(obj.systemCode)}` : ""}${roomId}`;
  }
  if (key === "smokeCalcs" || key === "pressCalcs" || key === "acousticsCalcs" || key === "naturalCalcs" || key === "hydraulicsCalcs") {
    try {
      const input = JSON.parse(String(obj?.inputJson ?? "{}")) as { systemCode?: string; name?: string };
      const code = input.systemCode || "расчёт";
      return input.name ? `${code} — ${input.name}` : code;
    } catch {
      return `Расчёт ${String(obj?.id ?? "").slice(0, 8)}`;
    }
  }
  return `Расчёт ${String(obj?.id ?? "").slice(0, 8)}`;
}

function entityLabel(key: string): (row: { id: string }) => string {
  return (row) => entityLabelOf(key, row);
}

export function diffSnapshots(
  a: SnapshotData,
  b: SnapshotData,
  metricsA?: SnapshotMetrics,
  metricsB?: SnapshotMetrics,
): SnapshotDiff {
  const before = metricsA ?? computeSnapshotMetrics(a);
  const after = metricsB ?? computeSnapshotMetrics(b);

  const metrics: MetricChange[] = [];
  for (const def of METRIC_DEFS) {
    const v0 = before[def.key];
    const v1 = after[def.key];
    const delta = v1 - v0;
    if (delta === 0) continue;
    metrics.push({
      key: def.key,
      label: def.label,
      unit: def.unit,
      before: v0,
      after: v1,
      delta,
      deltaPct: v0 !== 0 ? (delta / Math.abs(v0)) * 100 : null,
    });
  }

  const rooms = diffRooms(a.rooms, b.rooms);
  const networks = diffEntities(a.networks, b.networks, entityLabel("networks"));
  const selections = diffEntities(a.selections, b.selections, entityLabel("selections"));
  const smokeCalcs = diffEntities(a.smokeCalcs, b.smokeCalcs, entityLabel("smokeCalcs"));
  const pressCalcs = diffEntities(a.pressCalcs, b.pressCalcs, entityLabel("pressCalcs"));
  const acousticsCalcs = diffEntities(a.acousticsCalcs, b.acousticsCalcs, entityLabel("acousticsCalcs"));
  const naturalCalcs = diffEntities(a.naturalCalcs, b.naturalCalcs, entityLabel("naturalCalcs"));
  const hydraulicsCalcs = diffEntities(a.hydraulicsCalcs, b.hydraulicsCalcs, entityLabel("hydraulicsCalcs"));

  const hasChanges =
    metrics.length > 0 ||
    rooms.added.length > 0 ||
    rooms.removed.length > 0 ||
    rooms.changed.length > 0 ||
    [networks, selections, smokeCalcs, pressCalcs, acousticsCalcs, naturalCalcs, hydraulicsCalcs].some(
      (e) => e.added.length > 0 || e.removed.length > 0 || e.changed.length > 0,
    );

  return { metrics, rooms, networks, selections, smokeCalcs, pressCalcs, acousticsCalcs, naturalCalcs, hydraulicsCalcs, hasChanges };
}

// --- Экспорт / импорт проекта ---------------------------------------------------

export interface ProjectExportFile {
  format: typeof PROJECT_FILE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  engineVersion: string;
  checksum: string;
  metrics: SnapshotMetrics;
  snapshot: SnapshotData;
}

export interface ExportManifestFile {
  path: string;
  sha256: string;
  bytes: number;
}

export interface ExportManifest {
  format: typeof PROJECT_FILE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  engineVersion: string;
  files: ExportManifestFile[];
}

export interface ParsedProject {
  snapshot: SnapshotData;
  metrics: SnapshotMetrics;
  exportedAt: string;
}

function fileSafeName(name: string): string {
  const base = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "project";
}

export async function exportProjectJson(
  data: ProjectData,
): Promise<{ fileName: string; content: string; checksum: string; bytes: Uint8Array }> {
  const snapshot = buildSnapshot(data);
  const checksum = await sha256Hex(canonicalJson(snapshot));
  const file: ProjectExportFile = {
    format: PROJECT_FILE_FORMAT,
    formatVersion: PROJECT_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    checksum,
    metrics: getMetrics(data),
    snapshot,
  };
  const content = JSON.stringify(file, null, 2);
  return {
    fileName: `ov-proekt-${fileSafeName(data.project.name)}.json`,
    content,
    checksum,
    bytes: new TextEncoder().encode(content),
  };
}

export async function exportProjectZip(
  data: ProjectData,
): Promise<{ fileName: string; bytes: Uint8Array; manifest: ExportManifest; checksum: string }> {
  const json = await exportProjectJson(data);
  const projectBytes = new TextEncoder().encode(json.content);
  const projectSha = await sha256Bytes(projectBytes);
  const manifest: ExportManifest = {
    format: PROJECT_FILE_FORMAT,
    formatVersion: PROJECT_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    files: [{ path: "project.json", sha256: projectSha, bytes: projectBytes.length }],
  };
  const enc = new TextEncoder();
  const files: ZipFileInput[] = [
    { name: "manifest.json", data: enc.encode(JSON.stringify(manifest, null, 2)) },
    { name: "project.json", data: projectBytes },
  ];
  return {
    fileName: `ov-proekt-${fileSafeName(data.project.name)}.zip`,
    bytes: writeZipStore(files),
    manifest,
    checksum: json.checksum,
  };
}

export async function parseProjectJson(text: string): Promise<ParsedProject> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Файл проекта повреждён: не удалось разобрать JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Файл не является экспортом проекта ОВ-Проект.");
  }
  const file = parsed as Partial<ProjectExportFile>;
  if (file.format !== PROJECT_FILE_FORMAT) {
    throw new Error("Файл не является экспортом проекта ОВ-Проект (неверный формат).");
  }
  if (file.formatVersion !== PROJECT_FILE_VERSION) {
    throw new Error(`Неподдерживаемая версия формата файла: ${String(file.formatVersion)}.`);
  }
  const raw = file.snapshot as Partial<SnapshotData> | undefined;
  if (!raw || typeof raw !== "object") {
    throw new Error("В файле отсутствуют данные проекта (project, building, rooms).");
  }
  const projectRaw = raw.project;
  const buildingRaw = raw.building;
  const roomsRaw = raw.rooms;
  if (!projectRaw || !buildingRaw || !Array.isArray(roomsRaw)) {
    throw new Error("В файле отсутствуют данные проекта (project, building, rooms).");
  }
  const expected = await sha256Hex(canonicalJson(raw));
  if (typeof file.checksum !== "string" || expected !== file.checksum) {
    throw new Error("Проверка целостности не пройдена: контрольная сумма SHA-256 не совпадает.");
  }
  const snapshot = normalizeSnapshot({ ...raw, project: projectRaw, building: buildingRaw, rooms: roomsRaw });
  const metrics = file.metrics ?? computeSnapshotMetrics(snapshot);
  return { snapshot, metrics, exportedAt: file.exportedAt ?? "" };
}

export async function parseProjectZip(buffer: ArrayBuffer): Promise<ParsedProject> {
  let files: Map<string, Uint8Array>;
  try {
    files = await readZipFiles(buffer);
  } catch (e) {
    throw new Error(`Не удалось прочитать ZIP-архив: ${e instanceof Error ? e.message : String(e)}`);
  }
  const manifestBytes = files.get("manifest.json");
  if (!manifestBytes) throw new Error("В архиве нет manifest.json — это не экспорт проекта ОВ-Проект.");
  let manifest: Partial<ExportManifest>;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Partial<ExportManifest>;
  } catch {
    throw new Error("Файл manifest.json повреждён.");
  }
  if (manifest.format !== PROJECT_FILE_FORMAT) {
    throw new Error("Архив не является экспортом проекта ОВ-Проект.");
  }
  if (manifest.formatVersion !== PROJECT_FILE_VERSION) {
    throw new Error(`Неподдерживаемая версия формата архива: ${String(manifest.formatVersion)}.`);
  }
  const projectBytes = files.get("project.json");
  if (!projectBytes) throw new Error("В архиве отсутствует project.json.");
  const entry = Array.isArray(manifest.files)
    ? manifest.files.find((f) => f.path === "project.json")
    : undefined;
  if (!entry) throw new Error("В manifest.json нет записи о project.json.");
  const actualSha = await sha256Bytes(projectBytes);
  if (entry.bytes !== projectBytes.length || entry.sha256 !== actualSha) {
    throw new Error("Проверка целостности архива не пройдена: project.json не совпадает с manifest.json.");
  }
  return parseProjectJson(new TextDecoder().decode(projectBytes));
}

function remapStrings(value: unknown, map: Map<string, string>): unknown {
  if (typeof value === "string") return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => remapStrings(v, map));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = remapStrings(v, map);
    }
    return out;
  }
  return value;
}

/** Импортировать снимок как новый проект; возвращает id созданного проекта. */
export async function importSnapshot(snapshot: SnapshotData): Promise<string> {
  const now = new Date().toISOString();
  const newProjectId = crypto.randomUUID();
  const newBuildingId = crypto.randomUUID();
  const oldProjectId = snapshot.project.id;

  const newFloors: FloorRow[] = snapshot.floors.map((f) => ({
    ...f,
    id: crypto.randomUUID(),
    buildingId: newBuildingId,
  }));
  if (newFloors.length === 0) {
    newFloors.push({ id: crypto.randomUUID(), buildingId: newBuildingId, number: 1, name: "1 этаж" });
  }
  const floorIdMap = new Map<string, string>();
  snapshot.floors.forEach((f, i) => {
    const mapped = newFloors[i];
    if (mapped) floorIdMap.set(f.id, mapped.id);
  });
  const defaultFloorId = newFloors[0]!.id;

  const roomIdMap = new Map<string, string>();
  const newRooms: RoomRow[] = snapshot.rooms.map((r) => {
    const id = crypto.randomUUID();
    roomIdMap.set(r.id, id);
    return { ...r, id, floorId: floorIdMap.get(r.floorId) ?? defaultFloorId };
  });

  const newProject: ProjectRow = {
    ...snapshot.project,
    id: newProjectId,
    createdAt: now,
    updatedAt: now,
    formatVersion: snapshot.project.formatVersion ?? 1,
  };
  const newBuilding: BuildingRow = { ...snapshot.building, id: newBuildingId, projectId: newProjectId };

  const newNetworks: DuctNetworkRow[] = snapshot.networks.map((n) => ({
    ...n,
    id: crypto.randomUUID(),
    projectId: newProjectId,
    sections: (n.sections ?? []).map((s) => ({
      ...s,
      roomId: s.roomId ? roomIdMap.get(s.roomId) ?? s.roomId : undefined,
    })),
    updatedAt: now,
  }));

  const payloadRemap = new Map<string, string>([...roomIdMap, ...floorIdMap]);
  const newSelections: SelectionRow[] = snapshot.selections.map((s) => {
    let suffix = s.id.startsWith(`${oldProjectId}:`) ? s.id.slice(oldProjectId.length + 1) : s.id;
    for (const [oldId, newId] of roomIdMap) suffix = suffix.split(oldId).join(newId);
    let payloadJson = s.payloadJson;
    try {
      const payload = JSON.parse(s.payloadJson) as unknown;
      payloadJson = JSON.stringify(remapStrings(payload, payloadRemap));
    } catch {
      // payload не JSON — оставить как есть
    }
    return {
      ...s,
      id: `${newProjectId}:${suffix}`,
      projectId: newProjectId,
      roomId: s.roomId ? roomIdMap.get(s.roomId) ?? s.roomId : undefined,
      payloadJson,
    };
  });

  const newSmokeCalcs: CalculationRow[] = snapshot.smokeCalcs.map((c) => ({
    ...c,
    id: crypto.randomUUID(),
    projectId: newProjectId,
    createdAt: now,
  }));
  const newPressCalcs: CalculationRow[] = snapshot.pressCalcs.map((c) => ({
    ...c,
    id: crypto.randomUUID(),
    projectId: newProjectId,
    createdAt: now,
  }));
  const newAcousticsCalcs: CalculationRow[] = snapshot.acousticsCalcs.map((c) => ({
    ...c,
    id: crypto.randomUUID(),
    projectId: newProjectId,
    createdAt: now,
  }));
  const newNaturalCalcs: CalculationRow[] = snapshot.naturalCalcs.map((c) => ({
    ...c,
    id: crypto.randomUUID(),
    projectId: newProjectId,
    createdAt: now,
  }));
  const newHydraulicsCalcs: CalculationRow[] = snapshot.hydraulicsCalcs.map((c) => ({
    ...c,
    id: crypto.randomUUID(),
    projectId: newProjectId,
    createdAt: now,
  }));

  await db.transaction(
    "rw",
    [db.projects, db.buildings, db.floors, db.rooms, db.networks, db.selections, db.calculations],
    async () => {
      await db.projects.add(newProject);
      await db.buildings.add(newBuilding);
      await db.floors.bulkAdd(newFloors);
      if (newRooms.length > 0) await db.rooms.bulkAdd(newRooms);
      if (newNetworks.length > 0) await db.networks.bulkAdd(newNetworks);
      if (newSelections.length > 0) await db.selections.bulkAdd(newSelections);
      const calcs = [...newSmokeCalcs, ...newPressCalcs, ...newAcousticsCalcs, ...newNaturalCalcs, ...newHydraulicsCalcs];
      if (calcs.length > 0) await db.calculations.bulkAdd(calcs);
    },
  );
  return newProjectId;
}
