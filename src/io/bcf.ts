/**
 * Экспорт замечаний проекта в BCF 2.1 (BIM Collaboration Format, ZIP):
 * темы формируются из ошибок и предупреждений журнала проверок и сохранённых
 * пользователем комментариев; точки обзора привязываются к GUID собственного
 * IFC-экспорта (помещения, системы, оборудование и участки сетей) и, при
 * наличии плана этажа, используют координаты оборудования в метрах.
 */

import type { DuctSectionData } from "../core/ductNetwork";
import type { DuctNetworkRow, FloorRow, PlanEquipmentItem, RoomRow } from "../db/db";
import {
  BCF_DEFAULT_AUTHOR,
  journalTopicKey,
  normalizeBcfSettings,
  readBcfSettings,
  type ProjectBcfComment,
  type ProjectBcfSettings,
} from "../domain/bcfSettings";
import { placementCentroid } from "../domain/floorPlan";
import {
  journalRemarkStatusLabel,
  journalRemarkSummary,
  journalRemarkToBcfStatus,
} from "../domain/journalTracking";
import { isValidPlanEquipment } from "../domain/planEquipment";
import { buildProjectJournal, type JournalItem } from "../domain/projectJournal";
import type { ProjectData } from "../domain/projectService";
import {
  ifcDuctSegmentGuid,
  ifcFloorGuid,
  ifcPlanEquipmentGuid,
  ifcProjectGuid,
  ifcRoomGuid,
  ifcSystemGuid,
} from "./ifc";
import { md5Text } from "./md5";
import { writeZipStore, type ZipFileInput } from "./zip";

export const BCF_VERSION = "2.1";
export const BCF_LIMITATIONS = [
  "BCF 2.1 без вложенных снимков (snapshot): передаются только viewpoint.bcfv с ортографической камерой сверху и компонентами.",
  "GUID компонентов соответствуют только собственному IFC-экспорту «ОВ-Проект»; после переэкспорта модели в Revit/ARCHICAD или при сопоставлении с другой моделью GUID могут не совпасть.",
  "Точки обзора используют координаты оборудования или центра помещения на плане этажа при заданном масштабе; без плана или масштаба камера устанавливается в условную точку (0; 0).",
  "В BCF переносятся темы, описания, комментарии, статус (Open / Active / Closed с учётом отметок журнала: «в работе», «исправлено», «принято»), ответственный, срок, приоритет (High для ошибок, Medium для предупреждений) и даты; обратный импорт ответов и смена статусов из Revit/ARCHICAD не поддерживаются.",
  "Файлы project.bcfp/extensions и вложения документов не формируются; нестандартные поля и расширения Revit/ARCHICAD могут игнорироваться.",
];

export interface BcfExportOptions {
  /** Дата формирования пакета и тем журнала (ISO); по умолчанию — текущее время. */
  now?: string;
  /** Настройки BCF (автор и комментарии); по умолчанию читаются из проекта. */
  settings?: ProjectBcfSettings;
}

export interface BcfTopicSummary {
  guid: string;
  title: string;
  topicType: string;
  topicStatus: string;
  priority: string;
  author: string;
  creationDate: string;
  commentCount: number;
  components: string[];
  viewpointGuid: string;
  source: "journal" | "comment";
}

export interface BcfExportResult {
  bytes: Uint8Array;
  fileName: string;
  topics: BcfTopicSummary[];
  topicCount: number;
  commentCount: number;
  viewpointCount: number;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

interface EquipmentRef {
  floor: FloorRow;
  item: PlanEquipmentItem;
}

interface SectionRef {
  network: DuctNetworkRow;
  section: DuctSectionData;
}

interface RefContext {
  rooms: RoomRow[];
  floors: FloorRow[];
  floorById: Map<string, FloorRow>;
  equipment: EquipmentRef[];
  systems: string[];
  sections: SectionRef[];
}

interface BcfCommentModel {
  guid: string;
  date: string;
  author: string;
  text: string;
}

interface BcfTopicModel {
  guid: string;
  title: string;
  topicType: string;
  topicStatus: string;
  priority: string;
  labels: string[];
  creationDate: string;
  creationAuthor: string;
  modifiedDate?: string;
  modifiedAuthor?: string;
  assignedTo?: string;
  dueDate?: string;
  description: string;
  comments: BcfCommentModel[];
  viewpointGuid: string;
  components: string[];
  target: Point3 | null;
  floorGuid?: string;
  source: "journal" | "comment";
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function xsDateTime(value: string | undefined, fallback: string): string {
  if (!value || value.trim() === "") return fallback;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d.toISOString();
}

function stableUuid(seed: string): string {
  const h = md5Text(seed);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`.toLowerCase();
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 1e4) / 1e4;
  return String(rounded);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionsToken(text: string, token: string): boolean {
  const t = token.trim();
  if (t === "") return false;
  try {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(t)}(?![\\p{L}\\p{N}])`, "iu");
    return re.test(text);
  } catch {
    return text.toLowerCase().includes(t.toLowerCase());
  }
}

function buildRefContext(data: ProjectData): RefContext {
  const systems = new Set<string>();
  for (const network of data.networks) systems.add(network.systemCode.trim() || "П1");
  const equipment: EquipmentRef[] = [];
  for (const floor of data.floors) {
    for (const item of floor.planEquipment ?? []) {
      if (!isValidPlanEquipment(item)) continue;
      equipment.push({ floor, item });
      const code = item.systemCode.trim();
      if (code !== "") systems.add(code);
    }
  }
  const sections: SectionRef[] = [];
  for (const network of data.networks) {
    for (const section of network.sections) sections.push({ network, section });
  }
  return {
    rooms: data.rooms,
    floors: data.floors,
    floorById: new Map(data.floors.map((f) => [f.id, f])),
    equipment,
    systems: [...systems],
    sections,
  };
}

function planFloorOf(floor: FloorRow | undefined): FloorRow | undefined {
  if (!floor) return undefined;
  if (!floor.planImage) return undefined;
  if (!floor.planPxPerM || !Number.isFinite(floor.planPxPerM) || floor.planPxPerM <= 0) return undefined;
  return floor;
}

function collectReferences(
  text: string,
  ctx: RefContext,
): { components: string[]; target: Point3 | null; floor?: FloorRow; rooms: RoomRow[]; equipment: EquipmentRef[] } {
  const components: string[] = [];
  const add = (guid: string | undefined): void => {
    if (!guid) return;
    if (components.length >= 200) return;
    if (!components.includes(guid)) components.push(guid);
  };
  const matchedRooms: RoomRow[] = [];
  const matchedEquipment: EquipmentRef[] = [];
  for (const room of ctx.rooms) {
    if (mentionsToken(text, room.number)) {
      add(ifcRoomGuid(room));
      matchedRooms.push(room);
    }
  }
  for (const code of ctx.systems) {
    if (mentionsToken(text, code)) add(ifcSystemGuid(code));
  }
  const lower = text.toLowerCase();
  for (const eq of ctx.equipment) {
    const label = eq.item.label?.trim();
    if (label && label.length >= 3 && lower.includes(label.toLowerCase())) {
      add(ifcPlanEquipmentGuid(eq.floor.id, eq.item.id));
      matchedEquipment.push(eq);
    }
  }
  for (const s of ctx.sections) {
    const name = s.section.name?.trim();
    if (name && name.length >= 4 && lower.includes(name.toLowerCase())) {
      add(ifcDuctSegmentGuid(s.network.id, s.section.id));
    }
  }

  let target: Point3 | null = null;
  let targetFloor: FloorRow | undefined;
  for (const eq of matchedEquipment) {
    const floor = planFloorOf(eq.floor);
    if (!floor?.planPxPerM) continue;
    if (!Number.isFinite(eq.item.x) || !Number.isFinite(eq.item.y)) continue;
    target = { x: eq.item.x / floor.planPxPerM, y: eq.item.y / floor.planPxPerM, z: 0 };
    targetFloor = floor;
    break;
  }
  if (!target) {
    for (const room of matchedRooms) {
      const floor = planFloorOf(ctx.floorById.get(room.floorId));
      if (!floor?.planPxPerM) continue;
      const roomEquipment = ctx.equipment.find(
        (eq) =>
          eq.floor.id === floor.id &&
          eq.item.roomId === room.id &&
          Number.isFinite(eq.item.x) &&
          Number.isFinite(eq.item.y),
      );
      if (roomEquipment) {
        target = { x: roomEquipment.item.x / floor.planPxPerM, y: roomEquipment.item.y / floor.planPxPerM, z: 0 };
        targetFloor = floor;
        break;
      }
      if (room.planPlacement) {
        const centroid = placementCentroid(room.planPlacement);
        if (centroid) {
          target = { x: centroid.x / floor.planPxPerM, y: centroid.y / floor.planPxPerM, z: 0 };
          targetFloor = floor;
          break;
        }
      }
    }
  }
  if (!target) {
    for (const eq of ctx.equipment) {
      const floor = planFloorOf(eq.floor);
      if (!floor?.planPxPerM || !Number.isFinite(eq.item.x) || !Number.isFinite(eq.item.y)) continue;
      target = { x: eq.item.x / floor.planPxPerM, y: eq.item.y / floor.planPxPerM, z: 0 };
      targetFloor = floor;
      break;
    }
  }
  if (!target) {
    for (const room of ctx.rooms) {
      const floor = planFloorOf(ctx.floorById.get(room.floorId));
      if (!floor?.planPxPerM || !room.planPlacement) continue;
      const centroid = placementCentroid(room.planPlacement);
      if (centroid) {
        target = { x: centroid.x / floor.planPxPerM, y: centroid.y / floor.planPxPerM, z: 0 };
        targetFloor = floor;
        break;
      }
    }
  }
  const floor =
    targetFloor ??
    matchedRooms.map((r) => ctx.floorById.get(r.floorId)).find((f): f is FloorRow => Boolean(f)) ??
    matchedEquipment[0]?.floor;
  return { components, target, floor, rooms: matchedRooms, equipment: matchedEquipment };
}

function viewpointXml(topic: BcfTopicModel): string {
  const parts: string[] = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(
    `<VisualizationInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" Guid="${topic.viewpointGuid}">`,
  );
  parts.push("  <Components>");
  parts.push('    <ViewSetupHints SpacesVisible="true" SpaceBoundariesVisible="true" OpeningsVisible="false"/>');
  if (topic.components.length > 0) {
    parts.push("    <Selection>");
    for (const guid of topic.components) parts.push(`      <Component IfcGuid="${guid}"/>`);
    parts.push("    </Selection>");
  }
  parts.push('    <Visibility DefaultVisibility="true"/>');
  parts.push("  </Components>");
  const target = topic.target ?? { x: 0, y: 0, z: 0 };
  const viewScale = 10;
  parts.push("  <OrthogonalCamera>");
  parts.push("    <CameraViewPoint>");
  parts.push(`      <X>${formatNumber(target.x)}</X>`);
  parts.push(`      <Y>${formatNumber(target.y)}</Y>`);
  parts.push(`      <Z>${formatNumber(target.z + viewScale)}</Z>`);
  parts.push("    </CameraViewPoint>");
  parts.push("    <CameraDirection><X>0</X><Y>0</Y><Z>-1</Z></CameraDirection>");
  parts.push("    <CameraUpVector><X>0</X><Y>1</Y><Z>0</Z></CameraUpVector>");
  parts.push(`    <ViewToWorldScale>${formatNumber(viewScale)}</ViewToWorldScale>`);
  parts.push("  </OrthogonalCamera>");
  parts.push("</VisualizationInfo>");
  return parts.join("\n");
}

function markupXml(
  topic: BcfTopicModel,
  ifcProjectGuidValue: string,
  ifcFileName: string,
  ifcDate: string,
): string {
  const parts: string[] = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(
    `<Markup xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">`,
  );
  parts.push("  <Header>");
  const spatialAttr = topic.floorGuid ? ` IfcSpatialStructureElement="${topic.floorGuid}"` : "";
  parts.push(`    <File IfcProject="${ifcProjectGuidValue}"${spatialAttr} isExternal="true">`);
  parts.push(`      <Filename>${xmlEscape(ifcFileName)}</Filename>`);
  parts.push(`      <Date>${xmlEscape(ifcDate)}</Date>`);
  parts.push(`      <Reference>${xmlEscape(ifcFileName)}</Reference>`);
  parts.push("    </File>");
  parts.push("  </Header>");
  parts.push(
    `  <Topic Guid="${topic.guid}" TopicType="${xmlEscape(topic.topicType)}" TopicStatus="${xmlEscape(topic.topicStatus)}">`,
  );
  parts.push(`    <Title>${xmlEscape(topic.title)}</Title>`);
  parts.push(`    <Priority>${xmlEscape(topic.priority)}</Priority>`);
  for (const label of topic.labels) {
    if (label.trim() === "") continue;
    parts.push(`    <Labels>${xmlEscape(label.trim())}</Labels>`);
  }
  parts.push(`    <CreationDate>${xmlEscape(topic.creationDate)}</CreationDate>`);
  parts.push(`    <CreationAuthor>${xmlEscape(topic.creationAuthor)}</CreationAuthor>`);
  if (topic.modifiedDate) parts.push(`    <ModifiedDate>${xmlEscape(topic.modifiedDate)}</ModifiedDate>`);
  if (topic.modifiedAuthor) parts.push(`    <ModifiedAuthor>${xmlEscape(topic.modifiedAuthor)}</ModifiedAuthor>`);
  if (topic.dueDate) parts.push(`    <DueDate>${xmlEscape(topic.dueDate)}</DueDate>`);
  if (topic.assignedTo) parts.push(`    <AssignedTo>${xmlEscape(topic.assignedTo)}</AssignedTo>`);
  if (topic.description.trim() !== "") {
    parts.push(`    <Description>${xmlEscape(topic.description)}</Description>`);
  }
  parts.push("  </Topic>");
  for (const comment of topic.comments) {
    parts.push(`  <Comment Guid="${comment.guid}">`);
    parts.push(`    <Date>${xmlEscape(comment.date)}</Date>`);
    parts.push(`    <Author>${xmlEscape(comment.author)}</Author>`);
    parts.push(`    <Comment>${xmlEscape(comment.text)}</Comment>`);
    parts.push(`    <Viewpoint Guid="${topic.viewpointGuid}"/>`);
    parts.push("  </Comment>");
  }
  parts.push(`  <Viewpoints Guid="${topic.viewpointGuid}">`);
  parts.push("    <Viewpoint>viewpoint.bcfv</Viewpoint>");
  parts.push("    <Index>0</Index>");
  parts.push("  </Viewpoints>");
  parts.push("</Markup>");
  return parts.join("\n");
}

function commentModel(
  comment: ProjectBcfComment,
  projectId: string,
  fallbackAuthor: string,
  fallbackDate: string,
): BcfCommentModel {
  return {
    guid: stableUuid(`bcf:comment:${projectId}:${comment.id}`),
    date: xsDateTime(comment.updatedAt ?? comment.createdAt, fallbackDate),
    author: comment.author?.trim() || fallbackAuthor,
    text: comment.text.trim(),
  };
}

function slugOf(name: string): string {
  const base = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "project";
}

export function bcfFileName(projectName: string): string {
  return `ov-proekt-${slugOf(projectName)}-issues.bcf`;
}

/** Сформировать BCF 2.1 пакет замечаний проекта. */
export function exportProjectBcf(data: ProjectData, options: BcfExportOptions = {}): BcfExportResult {
  const defaultNow = new Date().toISOString();
  const now = xsDateTime(options.now, defaultNow);
  const settings = options.settings
    ? normalizeBcfSettings(options.settings)
    : readBcfSettings(data.project);
  const author = settings.author?.trim() || data.project.executor?.trim() || BCF_DEFAULT_AUTHOR;
  const savedComments = settings.comments ?? [];
  const journal = buildProjectJournal(data);
  const journalIssues = journal.items.filter((item) => item.status === "error" || item.status === "warn");
  const ctx = buildRefContext(data);
  const projectName = data.project.name.trim() || "Проект";
  const projectGuid = ifcProjectGuid(projectName);
  const ifcFileName = `${projectName}.ifc`;
  const ifcDate = xsDateTime(data.project.updatedAt, now);
  const issueKeys = new Set(journalIssues.map((item) => journalTopicKey(item)));
  const commentsByJournalKey = new Map<string, ProjectBcfComment[]>();
  const standaloneComments: ProjectBcfComment[] = [];
  for (const comment of savedComments) {
    if (comment.journalKey && issueKeys.has(comment.journalKey)) {
      const list = commentsByJournalKey.get(comment.journalKey) ?? [];
      list.push(comment);
      commentsByJournalKey.set(comment.journalKey, list);
    } else {
      standaloneComments.push(comment);
    }
  }

  const topics: BcfTopicModel[] = [];
  const journalKeyOccurrences = new Map<string, number>();

  const addJournalTopic = (item: JournalItem): void => {
    const baseKey = journalTopicKey(item);
    const occurrence = (journalKeyOccurrences.get(baseKey) ?? 0) + 1;
    journalKeyOccurrences.set(baseKey, occurrence);
    const uniqueKey = occurrence === 1 ? baseKey : `${baseKey}#${occurrence}`;
    const saved = occurrence === 1 ? commentsByJournalKey.get(baseKey) ?? [] : [];
    const remark = occurrence === 1 ? item.remark : undefined;
    const componentsText = [
      item.groupTitle,
      item.title,
      item.message,
      item.source,
      ...(remark ? [journalRemarkSummary(remark)] : []),
      ...saved.map((c) => c.text),
    ].join("\n");
    const refs = collectReferences(componentsText, ctx);
    const statusText = item.status === "error" ? "ошибка" : "предупреждение";
    const description = [
      `Проверка журнала: ${item.groupTitle} — ${item.title}`,
      `Статус журнала: ${statusText}.`,
      `Сообщение: ${item.message}`,
      `Источник: ${item.source}`,
      `Раздел: ${item.screen}`,
      ...(remark ? [`Отметка журнала: ${journalRemarkSummary(remark)}.`, `Обновлено: ${remark.updatedAt}.`] : []),
    ].join("\n");
    const comments = saved.map((c) => commentModel(c, data.project.id, author, now));
    if (remark) {
      comments.push({
        guid: stableUuid(`bcf:comment:journal-tracking:${data.project.id}:${uniqueKey}`),
        date: xsDateTime(remark.updatedAt, now),
        author: remark.assignee?.trim() || author,
        text: `Отметка журнала: ${journalRemarkSummary(remark)}.`,
      });
    }
    const topic: BcfTopicModel = {
      guid: stableUuid(`bcf:topic:journal:${data.project.id}:${uniqueKey}`),
      title: `${item.groupTitle}: ${item.title}`,
      topicType: "Issue",
      topicStatus: journalRemarkToBcfStatus(remark?.status),
      priority: item.status === "error" ? "High" : "Medium",
      labels: [
        "ОВ-Проект",
        item.groupTitle,
        item.status === "error" ? "Ошибка" : "Предупреждение",
        ...(remark ? [`Отметка: ${journalRemarkStatusLabel(remark.status)}`] : []),
      ],
      creationDate: now,
      creationAuthor: author,
      ...(remark
        ? {
            modifiedDate: xsDateTime(remark.updatedAt, now),
            modifiedAuthor: author,
            ...(remark.dueDate ? { dueDate: xsDateTime(remark.dueDate, now) } : {}),
            ...(remark.assignee ? { assignedTo: remark.assignee } : {}),
          }
        : {}),
      description,
      comments,
      viewpointGuid: stableUuid(`bcf:viewpoint:journal:${data.project.id}:${uniqueKey}`),
      components: refs.components,
      target: refs.target,
      ...(refs.floor ? { floorGuid: ifcFloorGuid(refs.floor) } : {}),
      source: "journal",
    };
    topics.push(topic);
  };

  for (const item of journalIssues) addJournalTopic(item);

  for (const comment of standaloneComments) {
    const text = comment.text.trim();
    if (text === "") continue;
    const title = comment.title?.trim() || (text.length > 80 ? `${text.slice(0, 77)}…` : text);
    const refs = collectReferences(`${title}\n${text}`, ctx);
    const commentAuthor = comment.author?.trim() || author;
    const creationDate = xsDateTime(comment.createdAt, now);
    const topic: BcfTopicModel = {
      guid: stableUuid(`bcf:topic:comment:${data.project.id}:${comment.id}`),
      title,
      topicType: "Remark",
      topicStatus: "Open",
      priority: "Medium",
      labels: ["ОВ-Проект", "Комментарий"],
      creationDate,
      creationAuthor: commentAuthor,
      description: text,
      comments: [commentModel(comment, data.project.id, author, now)],
      viewpointGuid: stableUuid(`bcf:viewpoint:comment:${data.project.id}:${comment.id}`),
      components: refs.components,
      target: refs.target,
      ...(refs.floor ? { floorGuid: ifcFloorGuid(refs.floor) } : {}),
      source: "comment",
    };
    topics.push(topic);
  }

  const files: ZipFileInput[] = [];
  const enc = new TextEncoder();
  const versionXml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Version xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" VersionId="${BCF_VERSION}">`,
    `  <DetailedVersion>${BCF_VERSION}</DetailedVersion>`,
    `</Version>`,
  ].join("\n");
  files.push({ name: "bcf.version", data: enc.encode(versionXml) });
  let commentCount = 0;
  for (const topic of topics) {
    const folder = topic.guid;
    files.push({ name: `${folder}/markup.bcf`, data: enc.encode(markupXml(topic, projectGuid, ifcFileName, ifcDate)) });
    files.push({ name: `${folder}/viewpoint.bcfv`, data: enc.encode(viewpointXml(topic)) });
    commentCount += topic.comments.length;
  }
  const bytes = writeZipStore(files);
  return {
    bytes,
    fileName: bcfFileName(projectName),
    topics: topics.map((t) => ({
      guid: t.guid,
      title: t.title,
      topicType: t.topicType,
      topicStatus: t.topicStatus,
      priority: t.priority,
      author: t.creationAuthor,
      creationDate: t.creationDate,
      commentCount: t.comments.length,
      components: t.components,
      viewpointGuid: t.viewpointGuid,
      source: t.source,
    })),
    topicCount: topics.length,
    commentCount,
    viewpointCount: topics.length,
  };
}
