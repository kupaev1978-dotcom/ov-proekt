import { describe, it, expect } from "vitest";
import { makeArrayBuffer, makeTestProjectData } from "../domain/testFixture";
import {
  BCF_DEFAULT_AUTHOR,
  journalTopicKey,
  normalizeBcfSettings,
  readBcfSettings,
  type ProjectBcfComment,
} from "../domain/bcfSettings";
import { buildProjectJournal } from "../domain/projectJournal";
import { summarizeBuilding } from "../domain/roomCalc";
import { exportProjectIfc, ifcFloorGuid, ifcPlanEquipmentGuid, ifcProjectGuid, ifcRoomGuid, ifcSystemGuid } from "./ifc";
import { BCF_LIMITATIONS, exportProjectBcf } from "./bcf";
import { readZipFiles } from "./zip";
import type { FloorRow, RoomRow } from "../db/db";

const decoder = new TextDecoder();

function textOf(files: Map<string, Uint8Array>, name: string): string {
  const bytes = files.get(name);
  if (!bytes) throw new Error(`Нет файла ${name}`);
  return decoder.decode(bytes);
}

function makeBcfTestData() {
  const base = makeTestProjectData();
  const floor: FloorRow = {
    ...base.floors[0]!,
    planImage: "data:image/png;base64,AAAA",
    planWidthPx: 400,
    planHeightPx: 300,
    planPxPerM: 20,
    planEquipment: [
      { id: "eq1", kind: "grille", systemCode: "П1", roomId: "r1", label: "АМН 500×300", x: 100, y: 50 },
    ],
  };
  const rooms: RoomRow[] = base.rooms.map((room) =>
    room.id === "r1"
      ? {
          ...room,
          number: "101",
          planPlacement: { kind: "rect", points: [{ x: 0, y: 0 }, { x: 200, y: 200 }] },
        }
      : room,
  );
  const summary = summarizeBuilding(rooms, [floor], base.climate);
  return { ...base, floors: [floor], rooms, summary };
}

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

describe("BCF 2.1: экспорт замечаний проекта", () => {
  it("формирует ZIP-пакет BCF 2.1 с markup.bcf и viewpoint.bcfv для каждой темы", async () => {
    const data = makeBcfTestData();
    const now = "2026-06-01T10:00:00.000Z";
    const result = exportProjectBcf(data, { now });
    expect(result.fileName.endsWith(".bcf")).toBe(true);
    expect(result.topicCount).toBeGreaterThan(0);
    expect(result.viewpointCount).toBe(result.topicCount);
    const files = await readZipFiles(makeArrayBuffer(result.bytes));
    expect(files.has("bcf.version")).toBe(true);
    const version = textOf(files, "bcf.version");
    expect(version).toContain('VersionId="2.1"');
    expect(version).toContain("<DetailedVersion>2.1</DetailedVersion>");
    expect(files.size).toBe(1 + result.topicCount * 2);
    for (const topic of result.topics) {
      expect(topic.guid).toMatch(UUID_RE);
      expect(topic.viewpointGuid).toMatch(UUID_RE);
      expect(topic.creationDate).toBe(now);
      expect(topic.topicStatus).toBe("Open");
      expect(topic.priority === "High" || topic.priority === "Medium").toBe(true);
      const markup = textOf(files, `${topic.guid}/markup.bcf`);
      expect(markup).toContain(`<Topic Guid="${topic.guid}"`);
      expect(markup).toContain(`<Title>`);
      expect(markup).toContain(`<Priority>${topic.priority}</Priority>`);
      expect(markup).toContain(`<CreationDate>${now}</CreationDate>`);
      expect(markup).toContain("<CreationAuthor>");
      expect(markup).toContain(`<Viewpoints Guid="${topic.viewpointGuid}">`);
      expect(markup).toContain("<Viewpoint>viewpoint.bcfv</Viewpoint>");
      expect(markup).toContain("<Header>");
      expect(markup).not.toContain("undefined");
      expect(markup).not.toContain("NaN");
      const vp = textOf(files, `${topic.guid}/viewpoint.bcfv`);
      expect(vp).toContain('<VisualizationInfo');
      expect(vp).toContain("<Components>");
      expect(vp).toContain("<Visibility DefaultVisibility=\"true\"/>");
      expect(vp).toContain("<OrthogonalCamera>");
      expect(vp).toContain("<ViewToWorldScale>10</ViewToWorldScale>");
      expect(vp).not.toContain("NaN");
      expect(vp).not.toContain("undefined");
    }
    expect(BCF_LIMITATIONS.some((l) => l.includes("Revit") && l.includes("ARCHICAD"))).toBe(true);
  });

  it("включает сохранённые комментарии и привязывает точку обзора к GUID IFC и координатам оборудования", async () => {
    const data = makeBcfTestData();
    const journal = buildProjectJournal(data);
    const issue = journal.items.find((item) => item.status === "error" || item.status === "warn")!;
    expect(issue).toBeDefined();
    const key = journalTopicKey(issue);
    const now = "2026-06-01T10:00:00.000Z";
    const journalComment: ProjectBcfComment = {
      id: "c-journal",
      journalKey: key,
      text: "Комментарий к замечанию: проверить помещение 101 и систему П1.",
      author: "Инженер ОВ",
      createdAt: "2026-05-30T09:00:00.000Z",
    };
    const standalone: ProjectBcfComment = {
      id: "c-standalone",
      title: "Замечание по решётке",
      text: "Проверить решётку АМН 500×300 в помещении 101 (система П1).",
      author: "Инженер ОВ",
      createdAt: "2026-05-31T12:00:00.000Z",
    };
    const settings = normalizeBcfSettings({ author: "Инженер ОВ", comments: [journalComment, standalone] });
    const journalIssues = journal.items.filter((i) => i.status === "error" || i.status === "warn");
    const result = exportProjectBcf(data, { now, settings });
    expect(result.topicCount).toBe(journalIssues.length + 1);
    expect(result.commentCount).toBe(2);
    const files = await readZipFiles(makeArrayBuffer(result.bytes));

    const journalTopic = result.topics.find((t) => t.source === "journal" && t.commentCount === 1);
    expect(journalTopic).toBeDefined();
    const journalMarkup = textOf(files, `${journalTopic!.guid}/markup.bcf`);
    expect(journalMarkup).toContain("<Comment Guid=");
    expect(journalMarkup).toContain(journalComment.text);
    expect(journalMarkup).toContain("<Author>Инженер ОВ</Author>");
    expect(journalMarkup).toContain("<Date>2026-05-30T09:00:00.000Z</Date>");
    expect(journalMarkup).toContain("<CreationAuthor>Инженер ОВ</CreationAuthor>");
    expect(journalMarkup).toContain("Проверка журнала:");

    const roomGuid = ifcRoomGuid(data.rooms.find((r) => r.id === "r1")!);
    const systemGuid = ifcSystemGuid("П1");
    const equipmentGuid = ifcPlanEquipmentGuid("f1", "eq1");
    const standaloneTopic = result.topics.find((t) => t.source === "comment")!;
    expect(standaloneTopic).toBeDefined();
    expect(standaloneTopic.title).toBe("Замечание по решётке");
    expect(standaloneTopic.topicType).toBe("Remark");
    expect(standaloneTopic.priority).toBe("Medium");
    expect(standaloneTopic.components).toEqual(expect.arrayContaining([roomGuid, systemGuid, equipmentGuid]));
    expect(standaloneTopic.components.every((g) => g.length === 22)).toBe(true);
    const ifc = exportProjectIfc({
      projectName: data.project.name,
      buildingName: data.building.name,
      floors: data.floors,
      rooms: data.rooms,
      networks: data.networks,
    });
    for (const guid of [roomGuid, systemGuid, equipmentGuid]) expect(ifc).toContain(guid);
    expect(journalTopic?.components.every((g) => g.length === 22)).toBe(true);

    const standaloneMarkup = textOf(files, `${standaloneTopic.guid}/markup.bcf`);
    expect(standaloneMarkup).toContain("<Title>Замечание по решётке</Title>");
    expect(standaloneMarkup).toContain(standalone.text);
    expect(standaloneMarkup).toContain("<Comment Guid=");
    expect(standaloneMarkup).toContain('<File IfcProject="');
    expect(standaloneMarkup).toContain(ifcProjectGuid(data.project.name));
    expect(standaloneMarkup).toContain(ifcFloorGuid(data.floors[0]!));
    const standaloneVp = textOf(files, `${standaloneTopic.guid}/viewpoint.bcfv`);
    expect(standaloneVp).toContain(`<Component IfcGuid="${roomGuid}"/>`);
    expect(standaloneVp).toContain(`<Component IfcGuid="${systemGuid}"/>`);
    expect(standaloneVp).toContain(`<Component IfcGuid="${equipmentGuid}"/>`);
    expect(standaloneVp).toContain("<X>5</X>");
    expect(standaloneVp).toContain("<Y>2.5</Y>");
    expect(standaloneVp).toContain("<Z>10</Z>");
    expect(standaloneVp).toContain(`Guid="${standaloneTopic.viewpointGuid}"`);
  });

  it("настройки BCF читаются с автором по умолчанию и очисткой пустых комментариев", () => {
    const base = makeTestProjectData();
    const empty = readBcfSettings(base.project);
    expect(empty.author).toBe(BCF_DEFAULT_AUTHOR);
    expect(empty.comments).toEqual([]);
    const withExecutor = readBcfSettings({ executor: "ООО Проектировщик", bcf: { comments: [{ id: "x", text: "  ", createdAt: "2026-01-01" }] } });
    expect(withExecutor.author).toBe("ООО Проектировщик");
    expect(withExecutor.comments).toEqual([]);
    const key = journalTopicKey({ group: "exchange", screen: "rooms", title: "Проверка" });
    const normalized = normalizeBcfSettings({
      author: " Автор ",
      comments: [{ id: "1", journalKey: key, text: " Текст ", createdAt: "2026-01-01T00:00:00Z" }],
    });
    expect(normalized.author).toBe("Автор");
    expect(normalized.comments).toHaveLength(1);
    expect(normalized.comments?.[0]?.journalKey).toBe(key);
    expect(normalized.comments?.[0]?.text).toBe("Текст");
  });

  it("учитывает статус, ответственного, срок и дату отметки замечания журнала", async () => {
    const data = makeBcfTestData();
    const journal = buildProjectJournal(data);
    const counts = new Map<string, number>();
    for (const item of journal.items) {
      const key = journalTopicKey(item);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const issue = journal.items.find(
      (item) =>
        (item.status === "error" || item.status === "warn") && counts.get(journalTopicKey(item)) === 1,
    )!;
    expect(issue).toBeDefined();
    const key = journalTopicKey(issue);
    const now = "2026-06-01T10:00:00.000Z";
    const cases: { status: "in_progress" | "fixed" | "accepted"; expected: string; label: string }[] = [
      { status: "in_progress", expected: "Active", label: "в работе" },
      { status: "fixed", expected: "Closed", label: "исправлено" },
      { status: "accepted", expected: "Closed", label: "принято" },
    ];
    for (const c of cases) {
      const tracked = {
        ...data,
        project: {
          ...data.project,
          journal: {
            remarks: [
              {
                journalKey: key,
                status: c.status,
                assignee: "Петров П.П.",
                dueDate: "2026-06-15",
                createdAt: "2026-05-20T08:00:00.000Z",
                updatedAt: "2026-05-21T09:30:00.000Z",
              },
            ],
          },
        },
      };
      const result = exportProjectBcf(tracked, { now });
      const topic = result.topics.find(
        (t) => t.source === "journal" && t.title === `${issue.groupTitle}: ${issue.title}`,
      )!;
      expect(topic).toBeDefined();
      expect(topic.topicStatus).toBe(c.expected);
      const files = await readZipFiles(makeArrayBuffer(result.bytes));
      const markup = textOf(files, `${topic.guid}/markup.bcf`);
      expect(markup).toContain(`TopicStatus="${c.expected}"`);
      expect(markup).toContain("<AssignedTo>Петров П.П.</AssignedTo>");
      expect(markup).toContain("<DueDate>2026-06-15T00:00:00.000Z</DueDate>");
      expect(markup).toContain("<ModifiedDate>2026-05-21T09:30:00.000Z</ModifiedDate>");
      expect(markup).toContain(`Отметка журнала: статус: ${c.label}; ответственный: Петров П.П.; срок: 2026-06-15.`);
      expect(markup).toContain("<Date>2026-05-21T09:30:00.000Z</Date>");
      expect(markup).toContain(`<Author>Петров П.П.</Author>`);
      expect(markup).toContain(`<Labels>Отметка: ${c.label}</Labels>`);
    }
  });
});
