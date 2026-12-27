/**
 * Собственный генератор DXF (ASCII, AutoCAD R12 / AC1009) без внешних библиотек:
 * план этажа (контуры и марки помещений, оборудование с подписями) и схемы сетей
 * воздуховодов (трассы и участки). Координаты — в миллиметрах; при заданном
 * масштабе подложки пиксели плана переводятся в мм, иначе используется условный
 * масштаб. Текст кодируется в CP1251 (ANSI_1251) для совместимости CAD.
 */

import { formatRu } from "../core/units";
import type { DuctNetworkRow, FloorRow, PlanEquipmentItem, RoomRow } from "../db/db";
import type { DuctSectionData, SectionResult } from "../core/ductNetwork";
import { calcNetwork } from "../domain/ductNetwork";
import { placementCentroid, placementVertices } from "../domain/floorPlan";
import { isPlanEquipmentKind, isValidPlanEquipment, planEquipmentKindLabel } from "../domain/planEquipment";
import type { ProjectData } from "../domain/projectService";

const MM_PER_M = 1000;
const FLOOR_TARGET_MM = 30000;
const BLOCK_GAP = 6000;

const NET_NODE_W = 8000;
const NET_NODE_H = 3000;
const NET_GAP_X = 4000;
const NET_GAP_Y = 1600;
const NET_PAD = 1000;

const LAYERS: { name: string; color: number }[] = [
  { name: "ROOMS", color: 7 },
  { name: "ROOM_LABELS", color: 7 },
  { name: "EQUIPMENT", color: 1 },
  { name: "EQUIP_LABELS", color: 1 },
  { name: "NETWORK_ROUTES", color: 4 },
  { name: "NETWORK_NODES", color: 2 },
  { name: "NETWORK_LABELS", color: 2 },
  { name: "TITLE", color: 7 },
];

interface DxfPoint {
  x: number;
  y: number;
}

type DxfEntity =
  | { kind: "line"; layer: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: "polyline"; layer: string; points: DxfPoint[]; closed: boolean }
  | { kind: "circle"; layer: string; cx: number; cy: number; r: number }
  | { kind: "text"; layer: string; x: number; y: number; height: number; text: string };

function sanitizeDxfText(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/⌀/g, "D")
    .replace(/×/g, "x")
    .replace(/²/g, "2")
    .replace(/³/g, "3")
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/•/g, "-")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateText(value: string, maxChars: number): string {
  const chars = Array.from(sanitizeDxfText(value));
  return chars.length > maxChars ? `${chars.slice(0, maxChars - 1).join("")}…` : chars.join("");
}

class DxfBuilder {
  readonly entities: DxfEntity[] = [];

  line(layer: string, x1: number, y1: number, x2: number, y2: number): void {
    if (![x1, y1, x2, y2].every(Number.isFinite)) return;
    this.entities.push({ kind: "line", layer, x1, y1, x2, y2 });
  }

  polyline(layer: string, points: DxfPoint[], closed: boolean): void {
    const clean = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (clean.length < 2) return;
    this.entities.push({ kind: "polyline", layer, points: clean, closed });
  }

  circle(layer: string, cx: number, cy: number, r: number): void {
    if (![cx, cy, r].every(Number.isFinite) || !(r > 0)) return;
    this.entities.push({ kind: "circle", layer, cx, cy, r });
  }

  text(layer: string, x: number, y: number, height: number, text: string): void {
    if (![x, y, height].every(Number.isFinite) || !(height > 0)) return;
    const clean = sanitizeDxfText(text);
    if (!clean) return;
    this.entities.push({ kind: "text", layer, x, y, height, text: clean });
  }
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function entityBounds(entities: DxfEntity[]): Bounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const e of entities) {
    if (e.kind === "line") {
      expand(e.x1, e.y1);
      expand(e.x2, e.y2);
    } else if (e.kind === "polyline") {
      for (const p of e.points) expand(p.x, p.y);
    } else if (e.kind === "circle") {
      expand(e.cx - e.r, e.cy - e.r);
      expand(e.cx + e.r, e.cy + e.r);
    } else {
      const width = Math.max(e.height, Array.from(e.text).length * e.height * 0.62);
      expand(e.x, e.y - e.height * 0.25);
      expand(e.x + width, e.y + e.height);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  }
  return { minX, minY, maxX, maxY };
}

function formatNum(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  return (Math.round(n * 100) / 100).toFixed(2);
}

function renderDxf(builder: DxfBuilder): string {
  const bounds = entityBounds(builder.entities);
  const shiftX = -bounds.minX;
  const shiftY = -bounds.minY;
  const extMaxX = bounds.maxX - bounds.minX;
  const extMaxY = bounds.maxY - bounds.minY;
  const out: string[] = [];
  const add = (code: number, value: string | number) => {
    out.push(String(code));
    out.push(String(value));
  };
  const shifted = (x: number, y: number) => ({
    x: formatNum(x + shiftX),
    y: formatNum(y + shiftY),
  });

  add(0, "SECTION");
  add(2, "HEADER");
  add(9, "$ACADVER");
  add(1, "AC1009");
  add(9, "$INSBASE");
  add(10, "0.00");
  add(20, "0.00");
  add(30, "0.00");
  add(9, "$DWGCODEPAGE");
  add(3, "ANSI_1251");
  add(9, "$EXTMIN");
  add(10, "0.00");
  add(20, "0.00");
  add(30, "0.00");
  add(9, "$EXTMAX");
  add(10, formatNum(extMaxX));
  add(20, formatNum(extMaxY));
  add(30, "0.00");
  add(0, "ENDSEC");

  add(0, "SECTION");
  add(2, "TABLES");
  add(0, "TABLE");
  add(2, "LTYPE");
  add(70, 1);
  add(0, "LTYPE");
  add(2, "CONTINUOUS");
  add(70, 0);
  add(3, "Solid line");
  add(72, 65);
  add(73, 0);
  add(40, "0.00");
  add(0, "ENDTAB");

  add(0, "TABLE");
  add(2, "LAYER");
  add(70, LAYERS.length + 1);
  for (const layer of [{ name: "0", color: 7 }, ...LAYERS]) {
    add(0, "LAYER");
    add(2, layer.name);
    add(70, 0);
    add(62, layer.color);
    add(6, "CONTINUOUS");
  }
  add(0, "ENDTAB");

  add(0, "TABLE");
  add(2, "STYLE");
  add(70, 1);
  add(0, "STYLE");
  add(2, "STANDARD");
  add(70, 0);
  add(40, "0.00");
  add(41, "1.00");
  add(50, "0.00");
  add(71, 0);
  add(42, "2.50");
  add(3, "txt");
  add(4, "");
  add(0, "ENDTAB");
  add(0, "ENDSEC");

  add(0, "SECTION");
  add(2, "BLOCKS");
  add(0, "ENDSEC");

  add(0, "SECTION");
  add(2, "ENTITIES");
  for (const e of builder.entities) {
    if (e.kind === "line") {
      const a = shifted(e.x1, e.y1);
      const b = shifted(e.x2, e.y2);
      add(0, "LINE");
      add(8, e.layer);
      add(10, a.x);
      add(20, a.y);
      add(30, "0.00");
      add(11, b.x);
      add(21, b.y);
      add(31, "0.00");
    } else if (e.kind === "polyline") {
      add(0, "POLYLINE");
      add(8, e.layer);
      add(66, 1);
      add(70, e.closed ? 1 : 0);
      add(10, "0.00");
      add(20, "0.00");
      add(30, "0.00");
      for (const p of e.points) {
        const q = shifted(p.x, p.y);
        add(0, "VERTEX");
        add(8, e.layer);
        add(10, q.x);
        add(20, q.y);
        add(30, "0.00");
      }
      add(0, "SEQEND");
      add(8, e.layer);
    } else if (e.kind === "circle") {
      const c = shifted(e.cx, e.cy);
      add(0, "CIRCLE");
      add(8, e.layer);
      add(10, c.x);
      add(20, c.y);
      add(30, "0.00");
      add(40, formatNum(e.r));
    } else {
      const p = shifted(e.x, e.y);
      add(0, "TEXT");
      add(8, e.layer);
      add(10, p.x);
      add(20, p.y);
      add(30, "0.00");
      add(40, formatNum(e.height));
      add(1, e.text);
      add(50, "0.00");
      add(7, "STANDARD");
    }
  }
  add(0, "ENDSEC");
  add(0, "EOF");
  return `${out.join("\n")}\n`;
}

function clampTextHeight(width: number, height: number): number {
  const minDim = Math.min(width, height);
  return Math.max(250, Math.min(500, minDim * 0.014));
}

function clampSymbolSize(width: number, height: number): number {
  const minDim = Math.min(width, height);
  return Math.max(300, Math.min(700, minDim * 0.012));
}

function addEquipmentSymbol(builder: DxfBuilder, kind: string, x: number, y: number, sym: number): void {
  if (kind === "grille") {
    const w = sym * 1.4;
    const h = sym * 0.85;
    builder.polyline(
      "EQUIPMENT",
      [
        { x: x - w, y: y - h },
        { x: x + w, y: y - h },
        { x: x + w, y: y + h },
        { x: x - w, y: y + h },
      ],
      true,
    );
    builder.line("EQUIPMENT", x - w / 2, y - h, x - w / 2, y + h);
    builder.line("EQUIPMENT", x, y - h, x, y + h);
    builder.line("EQUIPMENT", x + w / 2, y - h, x + w / 2, y + h);
  } else if (kind === "diffuser") {
    builder.circle("EQUIPMENT", x, y, sym);
    builder.line("EQUIPMENT", x - sym, y, x + sym, y);
    builder.line("EQUIPMENT", x, y - sym, x, y + sym);
  } else if (kind === "valve") {
    const w = sym * 1.35;
    builder.polyline(
      "EQUIPMENT",
      [
        { x: x - w, y: y + sym },
        { x: x - w, y: y - sym },
        { x, y },
      ],
      true,
    );
    builder.polyline(
      "EQUIPMENT",
      [
        { x: x + w, y: y + sym },
        { x: x + w, y: y - sym },
        { x, y },
      ],
      true,
    );
  } else {
    const w = sym * 1.5;
    const h = sym * 1.05;
    builder.polyline(
      "EQUIPMENT",
      [
        { x: x - w, y: y - h },
        { x: x + w, y: y - h },
        { x: x + w, y: y + h },
        { x: x - w, y: y + h },
      ],
      true,
    );
    builder.line("EQUIPMENT", x - w, y - h, x + w, y + h);
    builder.line("EQUIPMENT", x - w, y + h, x + w, y - h);
  }
}

interface RawRoomShape {
  room: RoomRow;
  vertices: DxfPoint[];
  label: DxfPoint;
}

interface RawEquipment {
  item: PlanEquipmentItem;
  x: number;
  y: number;
  room?: RoomRow;
}

function addFloorDrawing(
  builder: DxfBuilder,
  projectName: string,
  floor: FloorRow,
  rooms: RoomRow[],
  offsetX: number,
  offsetY: number,
): number {
  const floorRooms = rooms.filter((r) => r.floorId === floor.id);
  const equipment = (floor.planEquipment ?? []).filter(isValidPlanEquipment);
  const placedRooms = floorRooms.filter((r) => {
    if (!r.planPlacement) return false;
    return placementVertices(r.planPlacement).length >= 3;
  });

  const title = truncateText(
    `План этажа ${floor.number}${floor.name ? ` — ${floor.name}` : ""} · ${projectName}`,
    100,
  );
  const rawRooms: RawRoomShape[] = [];
  const rawEquip: RawEquipment[] = [];
  let note = "";

  const hasPlanCoordinates = placedRooms.length > 0 || equipment.length > 0;
  if (hasPlanCoordinates) {
    const pxPoints: { x: number; y: number }[] = [];
    for (const room of placedRooms) {
      if (room.planPlacement) pxPoints.push(...placementVertices(room.planPlacement));
    }
    for (const item of equipment) pxPoints.push({ x: item.x, y: item.y });
    let k = 1;
    if (floor.planPxPerM && Number.isFinite(floor.planPxPerM) && floor.planPxPerM > 0) {
      k = MM_PER_M / floor.planPxPerM;
      note = `Масштаб: 1 м = ${formatRu(floor.planPxPerM, 2)} px; единицы — мм`;
    } else {
      const xs = pxPoints.map((p) => p.x);
      const ys = pxPoints.map((p) => p.y);
      const spanX = xs.length > 0 ? Math.max(...xs) - Math.min(...xs) : 0;
      const spanY = ys.length > 0 ? Math.max(...ys) - Math.min(...ys) : 0;
      const span = Math.max(spanX, spanY, 1);
      k = FLOOR_TARGET_MM / span;
      note = "Масштаб плана не задан — размеры условные, единицы — мм";
    }
    const mapPoint = (p: { x: number; y: number }): DxfPoint => ({ x: p.x * k, y: -p.y * k });
    for (const room of placedRooms) {
      const placement = room.planPlacement;
      if (!placement) continue;
      const vertices = placementVertices(placement).map(mapPoint);
      if (vertices.length < 3) continue;
      const centroid = placementCentroid(placement);
      const label = centroid
        ? mapPoint(centroid)
        : {
            x: vertices.reduce((sum, p) => sum + p.x, 0) / vertices.length,
            y: vertices.reduce((sum, p) => sum + p.y, 0) / vertices.length,
          };
      rawRooms.push({ room, vertices, label });
    }
    for (const item of equipment) {
      const room = item.roomId ? floorRooms.find((r) => r.id === item.roomId) : undefined;
      const p = mapPoint({ x: item.x, y: item.y });
      rawEquip.push({ item, x: p.x, y: p.y, room });
    }
    if (placedRooms.length === 0 && floorRooms.length > 0) {
      note += ". Разметка помещений на подложке не задана — контуры показаны условной схемой";
    }
  }

  if (placedRooms.length === 0 && floorRooms.length > 0) {
    let baseTopY = 0;
    if (rawEquip.length > 0) {
      baseTopY = Math.min(...rawEquip.map((e) => e.y)) - 2500;
    }
    const cols = Math.max(1, Math.ceil(Math.sqrt(floorRooms.length)));
    const cellW = 6000;
    const cellH = 4500;
    const gap = 1500;
    floorRooms.forEach((room, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x0 = col * (cellW + gap);
      const yTop = baseTopY - row * (cellH + gap);
      const vertices: DxfPoint[] = [
        { x: x0, y: yTop },
        { x: x0 + cellW, y: yTop },
        { x: x0 + cellW, y: yTop - cellH },
        { x: x0, y: yTop - cellH },
      ];
      rawRooms.push({
        room,
        vertices,
        label: { x: x0 + cellW / 2, y: yTop - cellH / 2 },
      });
    });
    if (!note) note = "Разметка помещений на подложке не задана — контуры показаны условной схемой";
  }

  if (rawRooms.length === 0 && rawEquip.length === 0) {
    builder.text("TITLE", offsetX, offsetY + 4200, 650, title);
    builder.text("TITLE", offsetX, offsetY + 3100, 300, "Помещения и оборудование на плане не заданы.");
    return 5500;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const shape of rawRooms) {
    for (const p of shape.vertices) expand(p.x, p.y);
  }
  for (const eq of rawEquip) expand(eq.x, eq.y);
  const margin = 1500;
  const shiftX = -minX + margin;
  const shiftY = -minY + margin;
  const width = maxX - minX + margin * 2;
  const height = maxY - minY + margin * 2;
  const local = (p: DxfPoint): DxfPoint => ({ x: p.x + shiftX, y: p.y + shiftY });

  const roomTextH = clampTextHeight(width, height);
  const equipTextH = Math.max(200, roomTextH * 0.75);
  const sym = clampSymbolSize(width, height);
  const titleArea = 2400;

  builder.text("TITLE", offsetX, offsetY + height + 1650, 700, title);
  if (note) builder.text("TITLE", offsetX, offsetY + height + 700, 300, truncateText(note, 150));

  for (const shape of rawRooms) {
    const vertices = shape.vertices.map(local);
    builder.polyline(
      "ROOMS",
      vertices.map((p) => ({ x: offsetX + p.x, y: offsetY + p.y })),
      true,
    );
    const label = local(shape.label);
    const lx = offsetX + label.x;
    const ly = offsetY + label.y;
    builder.text(
      "ROOM_LABELS",
      lx,
      ly + roomTextH * 0.25,
      roomTextH,
      truncateText(`${shape.room.number} · ${shape.room.name}`, 60),
    );
    builder.text(
      "ROOM_LABELS",
      lx,
      ly - roomTextH * 0.85,
      roomTextH * 0.8,
      `S = ${formatRu(shape.room.areaM2, 1)} м2`,
    );
  }

  for (const eq of rawEquip) {
    const point = local({ x: eq.x, y: eq.y });
    const x = offsetX + point.x;
    const y = offsetY + point.y;
    addEquipmentSymbol(builder, eq.item.kind, x, y, sym);
    const kindLabel = planEquipmentKindLabel(isPlanEquipmentKind(eq.item.kind) ? eq.item.kind : "equipment");
    const line1 = `${kindLabel}${eq.item.label ? ` ${eq.item.label}` : ""}`;
    const line2 = `Система ${eq.item.systemCode}${eq.room ? ` · пом. ${eq.room.number}` : ""}`;
    builder.text("EQUIP_LABELS", x + sym * 1.4, y + sym * 0.6, equipTextH, truncateText(line1, 60));
    builder.text("EQUIP_LABELS", x + sym * 1.4, y - sym * 0.8, equipTextH * 0.85, truncateText(line2, 60));
  }

  return height + titleArea;
}

interface NetNode {
  id: string;
  x: number;
  y: number;
  depth: number;
}

function layoutNetwork(sections: DuctSectionData[]): { nodes: NetNode[]; width: number; height: number } {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const s of sections) {
    if (s.parentId && byId.has(s.parentId)) {
      const arr = children.get(s.parentId) ?? [];
      arr.push(s.id);
      children.set(s.parentId, arr);
    } else {
      roots.push(s.id);
    }
  }
  const nodes: NetNode[] = [];
  const placed = new Set<string>();
  let cursor = NET_PAD;

  const place = (id: string, depth: number): number => {
    if (placed.has(id)) return cursor;
    placed.add(id);
    const kids = (children.get(id) ?? []).filter((k) => !placed.has(k));
    let top: number;
    if (kids.length === 0) {
      top = cursor;
      cursor += NET_NODE_H + NET_GAP_Y;
    } else {
      const centers = kids.map((k) => place(k, depth + 1) + NET_NODE_H / 2);
      top = (Math.min(...centers) + Math.max(...centers)) / 2 - NET_NODE_H / 2;
    }
    nodes.push({ id, x: NET_PAD + depth * (NET_NODE_W + NET_GAP_X), y: top, depth });
    return top;
  };

  for (const r of roots) {
    place(r, 0);
    cursor += 1000;
  }
  for (const s of sections) {
    if (!placed.has(s.id)) {
      place(s.id, 0);
      cursor += 1000;
    }
  }
  if (nodes.length === 0) return { nodes, width: 0, height: 0 };
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + NET_NODE_W));
  const maxY = Math.max(...nodes.map((n) => n.y + NET_NODE_H));
  const dx = NET_PAD - minX;
  const dy = NET_PAD - minY;
  return {
    nodes: nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })),
    width: maxX - minX + NET_PAD * 2,
    height: maxY - minY + NET_PAD * 2,
  };
}

function addNetworkDrawing(
  builder: DxfBuilder,
  network: DuctNetworkRow,
  allRooms: RoomRow[],
  offsetX: number,
  offsetY: number,
): number {
  const sections = network.sections;
  if (!sections || sections.length === 0) return 0;
  const layout = layoutNetwork(sections);
  if (layout.nodes.length === 0) return 0;
  const results = new Map<string, SectionResult>();
  try {
    const calc = calcNetwork(network);
    for (const res of calc.sections) results.set(res.section.id, res);
  } catch {
    /* схема строится и без расчётных подписей */
  }
  const nodeById = new Map(layout.nodes.map((n) => [n.id, n]));
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const roomById = new Map(allRooms.map((r) => [r.id, r]));
  const titleArea = 2300;
  const contentH = layout.height;
  const kindLabel = network.systemKind === "supply" ? "приточная" : "вытяжная";
  builder.text(
    "TITLE",
    offsetX,
    offsetY + contentH + 1550,
    650,
    truncateText(`Схема сети ${network.systemCode} — ${kindLabel} (участков: ${sections.length})`, 100),
  );
  builder.text(
    "TITLE",
    offsetX,
    offsetY + contentH + 700,
    300,
    "Трассы и участки сети показаны в условной схеме; размеры — по расчёту сети",
  );

  for (const s of sections) {
    if (!s.parentId) continue;
    const parent = nodeById.get(s.parentId);
    const child = nodeById.get(s.id);
    if (!parent || !child) continue;
    const x1 = offsetX + parent.x + NET_NODE_W;
    const y1 = offsetY + parent.y + NET_NODE_H / 2;
    const x2 = offsetX + child.x;
    const y2 = offsetY + child.y + NET_NODE_H / 2;
    const mx = x1 + (x2 - x1) / 2;
    builder.polyline(
      "NETWORK_ROUTES",
      [
        { x: x1, y: y1 },
        { x: mx, y: y1 },
        { x: mx, y: y2 },
        { x: x2, y: y2 },
      ],
      false,
    );
  }

  for (const node of layout.nodes) {
    const s = sectionById.get(node.id);
    if (!s) continue;
    const x0 = offsetX + node.x;
    const y0 = offsetY + node.y;
    builder.polyline(
      "NETWORK_NODES",
      [
        { x: x0, y: y0 },
        { x: x0 + NET_NODE_W, y: y0 },
        { x: x0 + NET_NODE_W, y: y0 + NET_NODE_H },
        { x: x0, y: y0 + NET_NODE_H },
      ],
      true,
    );
    const r = results.get(s.id);
    builder.text("NETWORK_LABELS", x0 + 300, y0 + 2420, 380, truncateText(s.name, 34));
    builder.text(
      "NETWORK_LABELS",
      x0 + 300,
      y0 + 1750,
      320,
      `${formatRu(s.flowM3h, 0)} м3/ч · L = ${formatRu(s.lengthM, 1)} м · ${s.kind === "main" ? "магистраль" : "ветвь"}`,
    );
    builder.text(
      "NETWORK_LABELS",
      x0 + 300,
      y0 + 1150,
      320,
      r ? `${r.sizeLabel} · ${formatRu(r.velocityMs, 2)} м/с` : "Сечение не рассчитано",
    );
    if (s.roomId) {
      const room = roomById.get(s.roomId);
      if (room) {
        builder.text(
          "NETWORK_LABELS",
          x0 + 300,
          y0 + 520,
          300,
          truncateText(`Помещение ${room.number} · ${room.name}`, 42),
        );
      }
    }
  }
  return contentH + titleArea;
}

export function dxfFileName(projectName: string): string {
  const slug =
    projectName
      .trim()
      .replace(/[\\/:*?"<>|\s]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "project";
  return `ov-proekt-${slug}-plan-networks.dxf`;
}

/** Сформировать текстовый DXF (R12 ASCII): планы этажей, оборудование и схемы сетей. */
export function buildProjectDxf(data: ProjectData): string {
  const builder = new DxfBuilder();
  const projectName = data.project.name?.trim() || "Проект";
  let cursorY = 0;
  builder.text("TITLE", 0, cursorY + 3600, 900, truncateText(`ОВ-Проект — ${projectName}`, 100));
  builder.text(
    "TITLE",
    0,
    cursorY + 2400,
    400,
    "План этажа и схемы сетей воздуховодов; DXF R12 (AC1009), единицы — мм",
  );
  cursorY += 5600;

  for (const floor of data.floors) {
    const height = addFloorDrawing(builder, projectName, floor, data.rooms, 0, cursorY);
    cursorY += height + BLOCK_GAP;
  }

  let networkBlocks = 0;
  for (const network of data.networks) {
    const height = addNetworkDrawing(builder, network, data.rooms, 0, cursorY);
    if (height > 0) {
      networkBlocks++;
      cursorY += height + BLOCK_GAP;
    }
  }
  if (networkBlocks === 0) {
    builder.text("TITLE", 0, cursorY + 2400, 500, "Схемы сетей воздуховодов не созданы.");
  }

  return renderDxf(builder);
}

/** Кодирование текста DXF в CP1251 (ANSI_1251) для корректной кириллицы в CAD. */
export function encodeDxfCp1251(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0x3f;
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp >= 0x0410 && cp <= 0x042f) {
      bytes.push(cp - 0x0410 + 0xc0);
    } else if (cp >= 0x0430 && cp <= 0x044f) {
      bytes.push(cp - 0x0430 + 0xe0);
    } else if (cp === 0x0401) {
      bytes.push(0xa8);
    } else if (cp === 0x0451) {
      bytes.push(0xb8);
    } else if (cp === 0x2116) {
      bytes.push(0xb9);
    } else if (cp === 0x00ab) {
      bytes.push(0xab);
    } else if (cp === 0x00bb) {
      bytes.push(0xbb);
    } else if (cp === 0x00b0) {
      bytes.push(0xb0);
    } else if (cp === 0x00b7) {
      bytes.push(0xb7);
    } else if (cp === 0x00a0) {
      bytes.push(0xa0);
    } else {
      bytes.push(0x3f);
    }
  }
  return new Uint8Array(bytes);
}
