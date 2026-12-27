/**
 * Упрощённый обмен с BIM (IFC4 STEP): помещения (IfcSpace), участки сетей
 * воздуховодов (IfcDuctSegment), фасонные части (IfcDuctFitting), клапаны
 * (IfcValve), решётки/диффузоры (IfcAirTerminal) и оборудование с привязкой
 * к системам, помещениям, расходам и осевой геометрии.
 *
 * Экспортируется валидная структура IFC4 (проект → площадка → здание → этажи →
 * помещения и элементы, системы, наборы свойств Pset_OVProekt). Полная 3D-геометрия
 * и проверка коллизий не выполняются: для участков передаётся осевая линия,
 * для точечных элементов — осевая точка установки.
 */

import type { DuctAxisGeometry, DuctAxisPoint, DuctFittingRef, DuctSectionData } from "../core/ductNetwork";
import type { DuctNetworkRow, FloorRow, PlanEquipmentKind, RoomRow } from "../db/db";
import { DUCT_FITTINGS } from "../norms/ducts";
import { placementCentroid } from "../domain/floorPlan";
import { isPlanEquipmentKind, isValidPlanEquipment, planEquipmentKindLabel } from "../domain/planEquipment";
import type { RoomImportRoom } from "./roomImport";

type IfcPropValue = string | number | boolean;

function stepString(s: string): string {
  return `'${s.replace(/\r?\n/g, " ").replace(/'/g, "''")}'`;
}

/** Детерминированный 22-символьный идентификатор IFC (GlobalId). */
function stepGuid(seed: string): string {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let out = "";
  for (let i = 0; i < 22; i++) {
    h1 = Math.imul(h1 ^ seed.charCodeAt(i % Math.max(1, seed.length)), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + h1, 0x85ebca6b) >>> 0;
    if (i === 0) out += "0123"[h1 & 3] ?? "0";
    else out += alphabet[(h1 >>> ((i % 4) * 6)) & 0x3f] ?? "0";
  }
  return out;
}

/** GUID проекта IFC (совпадает с IFCPROJECT в собственном экспорте). */
export function ifcProjectGuid(projectName: string): string {
  return stepGuid(`project:${projectName}`);
}

/** GUID этажа IFC (IFCBUILDINGSTOREY). */
export function ifcFloorGuid(floor: Pick<FloorRow, "id" | "number" | "name">): string {
  const floorName = floor.name?.trim() || `Этаж ${floor.number}`;
  return stepGuid(`storey:${floor.id}:${floorName}`);
}

/** GUID помещения IFC (IFCSPACE). */
export function ifcRoomGuid(room: Pick<RoomRow, "id" | "number">): string {
  return stepGuid(`space:${room.id}:${room.number}`);
}

/** GUID системы IFC (IFCDISTRIBUTIONSYSTEM). */
export function ifcSystemGuid(code: string): string {
  return stepGuid(`system:${code.trim() || "П1"}`);
}

/** GUID участка сети IFC (IFCDUCTSEGMENT). */
export function ifcDuctSegmentGuid(networkId: string, sectionId: string): string {
  return stepGuid(`duct:${networkId}:${sectionId}`);
}

/** GUID фасонной части/клапана/решётки сети IFC (IFCDUCTFITTING / IFCAIRTERMINAL / IFCVALVE). */
export function ifcFittingGuid(networkId: string, sectionId: string, fittingId: string, index: number): string {
  return stepGuid(`fit:${networkId}:${sectionId}:${fittingId}:${index}`);
}

/** GUID элемента на плане этажа IFC (IFCAIRTERMINAL / IFCVALVE / IFCBUILDINGELEMENTPROXY). */
export function ifcPlanEquipmentGuid(floorId: string, itemId: string): string {
  return stepGuid(`planEquip:${floorId}:${itemId}`);
}

function stepReal(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-9) return "0.";
  const fixed = value.toFixed(6);
  const trimmed = fixed.replace(/0+$/, "");
  if (trimmed.endsWith(".")) return trimmed;
  return fixed.includes(".") ? fixed.replace(/0+$/, "") : `${fixed}.`;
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

interface StepEntity {
  id: number;
  type: string;
  args: string[];
}

function parseStepEntities(text: string): Map<number, StepEntity> {
  const map = new Map<number, StepEntity>();
  let i = 0;
  const dataMatch = /\bDATA\s*;/i.exec(text);
  if (dataMatch) i = dataMatch.index + dataMatch[0].length;
  const tail = text.slice(i);
  const endMatch = /\bENDSEC\s*;/i.exec(tail);
  const end = endMatch ? i + endMatch.index : text.length;
  while (i < end) {
    if (text[i] !== "#") {
      i++;
      continue;
    }
    let j = i + 1;
    let digits = "";
    while (j < end && text[j]! >= "0" && text[j]! <= "9") {
      digits += text[j]!;
      j++;
    }
    if (digits === "") {
      i++;
      continue;
    }
    const id = Number(digits);
    while (j < end && /\s/.test(text[j]!)) j++;
    if (text[j] !== "=") {
      i = j;
      continue;
    }
    j++;
    while (j < end && /\s/.test(text[j]!)) j++;
    let type = "";
    while (j < end && /[A-Za-z0-9_]/.test(text[j]!)) {
      type += text[j]!;
      j++;
    }
    while (j < end && /\s/.test(text[j]!)) j++;
    if (!type || text[j] !== "(") {
      i = j;
      continue;
    }
    j++;
    const argsStart = j;
    let depth = 1;
    let inStr = false;
    while (j < end && depth > 0) {
      const ch = text[j]!;
      if (inStr) {
        if (ch === "'") {
          if (text[j + 1] === "'") j += 2;
          else {
            inStr = false;
            j++;
          }
        } else {
          j++;
        }
      } else if (ch === "'") {
        inStr = true;
        j++;
      } else if (ch === "(") {
        depth++;
        j++;
      } else if (ch === ")") {
        depth--;
        j++;
      } else {
        j++;
      }
    }
    const rawArgs = text.slice(argsStart, j - 1);
    map.set(id, { id, type: type.toUpperCase(), args: splitStepArgs(rawArgs) });
    i = j;
  }
  return map;
}

function parseRef(arg: string | undefined): number | null {
  if (!arg) return null;
  const m = /#(\d+)/.exec(arg.trim());
  return m ? Number(m[1]) : null;
}

function parseRefList(arg: string | undefined): number[] {
  if (!arg) return [];
  const out: number[] = [];
  const re = /#(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(arg))) out.push(Number(m[1]));
  return out;
}

function parseStepValue(arg: string | undefined): IfcPropValue | undefined {
  if (arg === undefined) return undefined;
  const t = arg.trim();
  if (t === "" || t === "$" || t === "*") return undefined;
  const direct = unstepString(t);
  if (direct !== undefined) return direct;
  const typed = /^[A-Za-z0-9_]+\s*\(([\s\S]*)\)$/.exec(t);
  const inner = (typed ? typed[1]! : t).trim();
  const str = unstepString(inner);
  if (str !== undefined) return str;
  if (inner === ".T." || inner === ".TRUE.") return true;
  if (inner === ".F." || inner === ".FALSE.") return false;
  const cleaned = inner.replace(/\.$/, "");
  if (cleaned !== "") {
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return inner;
}

function parseNumberList(text: string): number[] {
  const t = text.trim().replace(/^\(/, "").replace(/\)$/, "");
  if (t === "") return [];
  const out: number[] = [];
  for (const part of t.split(",")) {
    const n = Number(part.trim().replace(/\.$/, ""));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function parsePointEntity(entities: Map<number, StepEntity>, id: number): DuctAxisPoint | null {
  const e = entities.get(id);
  if (!e || e.type !== "IFCCARTESIANPOINT") return null;
  const coords = parseNumberList(e.args[0] ?? "");
  if (coords.length < 2) return null;
  return { x: coords[0]!, y: coords[1]!, z: coords[2] ?? 0 };
}

function readPlacementPoint(entities: Map<number, StepEntity>, placementId: number, depth = 0): DuctAxisPoint | null {
  if (depth > 16) return null;
  const e = entities.get(placementId);
  if (!e || e.type !== "IFCLOCALPLACEMENT") return null;
  const relTo = parseRef(e.args[0]);
  const local = parseRef(e.args[1]);
  let base: DuctAxisPoint = { x: 0, y: 0, z: 0 };
  if (relTo !== null) {
    const parent = readPlacementPoint(entities, relTo, depth + 1);
    if (parent) base = parent;
  }
  if (local === null) return base;
  const axis = entities.get(local);
  if (!axis) return base;
  if (axis.type === "IFCAXIS2PLACEMENT3D" || axis.type === "IFCAXIS2PLACEMENT2D") {
    const locId = parseRef(axis.args[0]);
    if (locId === null) return base;
    const p = parsePointEntity(entities, locId);
    if (!p) return base;
    return { x: base.x + p.x, y: base.y + p.y, z: base.z + p.z };
  }
  return base;
}

function readAxisLine(
  entities: Map<number, StepEntity>,
  repId: number | null,
  origin: DuctAxisPoint,
): DuctAxisGeometry | null {
  if (repId === null) return null;
  const shape = entities.get(repId);
  if (!shape || shape.type !== "IFCPRODUCTDEFINITIONSHAPE") return null;
  for (const srId of parseRefList(shape.args[2])) {
    const sr = entities.get(srId);
    if (!sr || sr.type !== "IFCSHAPEREPRESENTATION") continue;
    for (const itemId of parseRefList(sr.args[3])) {
      const item = entities.get(itemId);
      if (!item || item.type !== "IFCPOLYLINE") continue;
      const pts = parseRefList(item.args[0])
        .map((id) => parsePointEntity(entities, id))
        .filter((p): p is DuctAxisPoint => p !== null);
      if (pts.length >= 2) {
        const a = pts[0]!;
        const b = pts[pts.length - 1]!;
        return {
          start: { x: origin.x + a.x, y: origin.y + a.y, z: origin.z + a.z },
          end: { x: origin.x + b.x, y: origin.y + b.y, z: origin.z + b.z },
        };
      }
    }
  }
  return null;
}

export interface IfcExportInput {
  projectName: string;
  buildingName?: string;
  floors: FloorRow[];
  rooms: RoomRow[];
  networks?: DuctNetworkRow[];
}

function findEquipmentFlow(networks: DuctNetworkRow[] | undefined, systemCode: string, roomId: string | undefined): number | undefined {
  if (!networks || !roomId) return undefined;
  for (const net of networks) {
    if (net.systemCode !== systemCode) continue;
    const exact = net.sections.find((s) => s.roomId === roomId && s.kind === "branch") ?? net.sections.find((s) => s.roomId === roomId);
    if (exact && Number.isFinite(exact.flowM3h)) return exact.flowM3h;
  }
  return undefined;
}

function deriveNetworkAxes(
  network: DuctNetworkRow,
  roomsById: Map<string, RoomRow>,
  floorsById: Map<string, FloorRow>,
): Map<string, DuctAxisGeometry> {
  const sections = network.sections;
  const byId = new Map(sections.map((s) => [s.id, s]));
  const children = new Map<string, DuctSectionData[]>();
  const roots: DuctSectionData[] = [];
  for (const s of sections) {
    if (s.parentId && byId.has(s.parentId)) {
      const arr = children.get(s.parentId) ?? [];
      arr.push(s);
      children.set(s.parentId, arr);
    } else {
      roots.push(s);
    }
  }
  const result = new Map<string, DuctAxisGeometry>();
  const roomPoint = (roomId?: string): DuctAxisPoint | null => {
    if (!roomId) return null;
    const room = roomsById.get(roomId);
    if (!room) return null;
    const floor = floorsById.get(room.floorId);
    const scale = floor?.planPxPerM;
    if (!room.planPlacement || !scale || !Number.isFinite(scale) || scale <= 0) return null;
    const centroid = placementCentroid(room.planPlacement);
    if (!centroid) return null;
    return { x: centroid.x / scale, y: centroid.y / scale, z: 0 };
  };
  const place = (section: DuctSectionData, start: DuctAxisPoint, siblingIndex: number, siblingCount: number, depth: number): DuctAxisGeometry => {
    let axis = result.get(section.id);
    if (!axis) {
      if (section.axis) {
        axis = section.axis;
      } else {
        const target = roomPoint(section.roomId);
        let end: DuctAxisPoint;
        if (target) {
          end = target;
        } else {
          const len = Number.isFinite(section.lengthM) && section.lengthM > 0 ? section.lengthM : 1;
          const angle = siblingCount > 1 ? ((siblingIndex - (siblingCount - 1) / 2) * Math.PI) / 4 : 0;
          end = { x: start.x + Math.cos(angle) * len, y: start.y + Math.sin(angle) * len, z: start.z };
        }
        axis = { start: { ...start }, end: { ...end } };
      }
      result.set(section.id, axis);
    }
    if (depth < 128) {
      const kids = children.get(section.id) ?? [];
      kids.forEach((child, idx) => place(child, axis!.end, idx, kids.length, depth + 1));
    }
    return axis;
  };
  roots.forEach((root, idx) => {
    const start = roots.length > 1 ? { x: 0, y: idx * 2, z: 0 } : { x: 0, y: 0, z: 0 };
    place(root, start, idx, roots.length, 0);
  });
  for (const s of sections) {
    if (!result.has(s.id)) place(s, { x: 0, y: 0, z: 0 }, 0, 1, 0);
  }
  return result;
}

function fittingDuctPredefinedType(id: string): string {
  if (id.startsWith("elbow")) return ".BEND.";
  if (id.startsWith("tee")) return ".JUNCTION.";
  if (id === "transition") return ".TRANSITION.";
  return "$";
}

function fittingEntityType(id: string): { type: string; predefined: string } {
  if (id === "supplyGrille" || id === "exhaustGrille") return { type: "IFCAIRTERMINAL", predefined: ".GRILLE." };
  if (id === "diffuser") return { type: "IFCAIRTERMINAL", predefined: ".DIFFUSER." };
  if (id === "airValve" || id === "checkValve" || id === "fireDamper") {
    return { type: "IFCVALVE", predefined: id === "checkValve" ? ".CHECK." : id === "airValve" ? ".REGULATING." : "$" };
  }
  return { type: "IFCDUCTFITTING", predefined: fittingDuctPredefinedType(id) };
}

/** Экспорт проекта (помещения, сети, фасонные части, клапаны, решётки, оборудование) в упрощённый IFC4 STEP. */
export function exportProjectIfc(input: IfcExportInput): string {
  const projectName = input.projectName.trim() || "Проект";
  const floors = input.floors;
  const rooms = input.rooms;
  const networks = input.networks ?? [];
  const buildingName = input.buildingName?.trim() || "Здание";
  const entities: string[] = [];
  let nextId = 10;
  let ctxId = 0;
  const add = (text: string): number => {
    const id = nextId++;
    entities.push(`#${id}=${text};`);
    return id;
  };
  const refList = (ids: number[]): string => (ids.length ? `(${ids.map((id) => `#${id}`).join(",")})` : "()");
  const addPoint = (p: DuctAxisPoint): number => add(`IFCCARTESIANPOINT((${stepReal(p.x)},${stepReal(p.y)},${stepReal(p.z)}))`);
  const addPlacement = (p: DuctAxisPoint): number => {
    const pt = addPoint(p);
    const axis = add(`IFCAXIS2PLACEMENT3D(#${pt},$,$)`);
    return add(`IFCLOCALPLACEMENT($,#${axis})`);
  };
  const addAxisLineRepresentation = (start: DuctAxisPoint, end: DuctAxisPoint): number => {
    const p0 = addPoint({ x: 0, y: 0, z: 0 });
    const p1 = addPoint({ x: end.x - start.x, y: end.y - start.y, z: end.z - start.z });
    const polyline = add(`IFCPOLYLINE((#${p0},#${p1}))`);
    const sr = add(`IFCSHAPEREPRESENTATION(#${ctxId},'Axis','Curve3D',(#${polyline}))`);
    return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${sr}))`);
  };
  const addAxisPointRepresentation = (): number => {
    const p0 = addPoint({ x: 0, y: 0, z: 0 });
    const set = add(`IFCGEOMETRICCURVESET((#${p0}))`);
    const sr = add(`IFCSHAPEREPRESENTATION(#${ctxId},'Axis','GeometricCurveSet',(#${set}))`);
    return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${sr}))`);
  };
  const addPset = (objectRef: number, psetName: string, props: [string, IfcPropValue | undefined][]): void => {
    const propRefs: number[] = [];
    for (const [name, value] of props) {
      if (value === undefined) continue;
      const nominal =
        typeof value === "number"
          ? `IFCREAL(${stepReal(value)})`
          : typeof value === "boolean"
            ? `IFCBOOLEAN(${value ? ".T." : ".F."})`
            : `IFCTEXT(${stepString(value)})`;
      propRefs.push(add(`IFCPROPERTYSINGLEVALUE(${stepString(name)},$,${nominal},$)`));
    }
    if (propRefs.length === 0) return;
    const psetId = add(`IFCPROPERTYSET(${stepString(stepGuid(`pset:${objectRef}:${psetName}`))},$,${stepString(psetName)},$,${refList(propRefs)})`);
    add(`IFCRELDEFINESBYPROPERTIES(${stepString(stepGuid(`relprop:${objectRef}:${psetId}`))},$,$,$,(#${objectRef}),#${psetId})`);
  };
  const addAggregates = (parentRef: number, children: number[], seed: string): void => {
    if (children.length === 0) return;
    add(`IFCRELAGGREGATES(${stepString(stepGuid(seed))},$,$,$,#${parentRef},${refList(children)})`);
  };
  const addFlowElement = (
    type: string,
    seed: string,
    name: string,
    description: string | undefined,
    objectType: string,
    placementId: number,
    representationId: number,
    tag: string | undefined,
    predefinedType: string,
  ): number =>
    add(
      `${type}(${stepString(stepGuid(seed))},$,${stepString(name)},${description ? stepString(description) : "$"},${stepString(objectType)},#${placementId},#${representationId},${tag ? stepString(tag) : "$"},${predefinedType})`,
    );

  // Единицы и контекст геометрического представления.
  const unitLength = add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)");
  const unitArea = add("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)");
  const unitVolume = add("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)");
  const unitAngle = add("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)");
  const unitAssignment = add(`IFCUNITASSIGNMENT(${refList([unitLength, unitArea, unitVolume, unitAngle])})`);
  const originPoint = add("IFCCARTESIANPOINT((0.,0.,0.))");
  const worldPlacement = add(`IFCAXIS2PLACEMENT3D(#${originPoint},$,$)`);
  ctxId = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#${worldPlacement},$)`);

  const projectId = add(
    `IFCPROJECT(${stepString(ifcProjectGuid(projectName))},$,${stepString(projectName)},$,$,$,$,(#${ctxId}),#${unitAssignment})`,
  );
  const siteId = add(
    `IFCSITE(${stepString(stepGuid(`site:${projectName}`))},$,${stepString("Площадка")},$,$,$,$,$,.ELEMENT.,$,$,$,$,$)`,
  );
  const buildingId = add(
    `IFCBUILDING(${stepString(stepGuid(`building:${projectName}:${buildingName}`))},$,${stepString(buildingName)},$,$,$,$,$,.ELEMENT.,$,$,$)`,
  );
  addAggregates(projectId, [siteId], `agg:project-site:${projectName}`);
  addAggregates(siteId, [buildingId], `agg:site-building:${projectName}`);

  const floorList: FloorRow[] =
    floors.length > 0 ? floors : [{ id: "__ifc_floor_1", buildingId: "", number: 1, name: "Этаж 1" }];
  const floorById = new Map(floorList.map((f) => [f.id, f]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const floorNameOf = (floor: FloorRow): string => floor.name?.trim() || `Этаж ${floor.number}`;
  const floorOfRoom = (roomId?: string): FloorRow | undefined => {
    if (!roomId) return undefined;
    const room = roomById.get(roomId);
    return room ? floorById.get(room.floorId) : undefined;
  };

  const storeyRefs = new Map<string, number>();
  for (const floor of floorList) {
    const placement = addPlacement({ x: 0, y: 0, z: 0 });
    const storeyId = add(
      `IFCBUILDINGSTOREY(${stepString(ifcFloorGuid(floor))},$,${stepString(floorNameOf(floor))},$,$,#${placement},$,${stepString(String(floor.number))},.ELEMENT.,$)`,
    );
    storeyRefs.set(floor.id, storeyId);
  }
  addAggregates(buildingId, [...storeyRefs.values()], `agg:building-storeys:${projectName}`);

  const spacesByFloor = new Map<string, number[]>();
  for (const room of rooms) {
    const floor = floorById.get(room.floorId) ?? floorList[0]!;
    const floorName = floorNameOf(floor);
    const objectType = `AREA=${room.areaM2};H=${room.heightM};PURPOSE=${room.purpose};ROOM_ID=${room.id};FLOOR_ID=${floor.id}`;
    const spaceId = add(
      `IFCSPACE(${stepString(ifcRoomGuid(room))},$,${stepString(room.name || `Помещение ${room.number}`)},${stepString(floorName)},${stepString(objectType)},$,$,${stepString(room.number)},.ELEMENT.,$,$)`,
    );
    addPset(spaceId, "Pset_OVProekt", [
      ["OV_TYPE", "space"],
      ["ROOM_ID", room.id],
      ["ROOM_NUMBER", room.number],
      ["ROOM_NAME", room.name],
      ["FLOOR_ID", floor.id],
      ["FLOOR_NAME", floorName],
      ["FLOOR_NUMBER", floor.number],
      ["AREA_M2", room.areaM2],
      ["HEIGHT_M", room.heightM],
      ["PURPOSE", room.purpose],
    ]);
    const list = spacesByFloor.get(floor.id) ?? [];
    list.push(spaceId);
    spacesByFloor.set(floor.id, list);
  }
  for (const floor of floorList) {
    addAggregates(storeyRefs.get(floor.id)!, spacesByFloor.get(floor.id) ?? [], `agg:storey-spaces:${floor.id}`);
  }

  interface SystemInfo {
    code: string;
    kind: "supply" | "exhaust";
    network?: DuctNetworkRow;
  }
  const systemMap = new Map<string, SystemInfo>();
  for (const network of networks) {
    const code = network.systemCode.trim() || "П1";
    const info = systemMap.get(code);
    if (info) {
      if (!info.network) info.network = network;
    } else {
      systemMap.set(code, { code, kind: network.systemKind, network });
    }
  }
  for (const floor of floorList) {
    for (const item of floor.planEquipment ?? []) {
      if (!isValidPlanEquipment(item)) continue;
      const code = item.systemCode.trim();
      if (code && !systemMap.has(code)) systemMap.set(code, { code, kind: "supply" });
    }
  }
  const systemRefs = new Map<string, number>();
  for (const info of systemMap.values()) {
    const predefined = info.kind === "exhaust" ? ".EXHAUST." : ".VENTILATION.";
    const systemId = add(
      `IFCDISTRIBUTIONSYSTEM(${stepString(ifcSystemGuid(info.code))},$,${stepString(info.code)},$,$,$,${predefined})`,
    );
    systemRefs.set(info.code, systemId);
    if (info.network) {
      addPset(systemId, "Pset_OVProekt", [
        ["OV_TYPE", "network"],
        ["NETWORK_ID", info.network.id],
        ["SYSTEM_CODE", info.code],
        ["SYSTEM_KIND", info.kind],
        ["EQUIPMENT_LOSS_PA", info.network.equipmentLossPa],
        ["RESERVE_PERCENT", info.network.reservePercent],
        ["MAX_MISMATCH_PERCENT", info.network.maxMismatchPercent],
      ]);
    }
  }

  const elementsByFloor = new Map<string, number[]>();
  const elementsBySystem = new Map<string, number[]>();
  const registerElement = (floorId: string, systemCode: string, elementRef: number): void => {
    const byFloor = elementsByFloor.get(floorId) ?? [];
    byFloor.push(elementRef);
    elementsByFloor.set(floorId, byFloor);
    const code = systemCode.trim();
    if (code) {
      const bySystem = elementsBySystem.get(code) ?? [];
      bySystem.push(elementRef);
      elementsBySystem.set(code, bySystem);
    }
  };
  const sectionFloorId = (section: DuctSectionData, byId: Map<string, DuctSectionData>): string => {
    const direct = floorOfRoom(section.roomId)?.id;
    if (direct) return direct;
    let parentId = section.parentId;
    let guard = 0;
    while (parentId && guard++ < 128) {
      const parent = byId.get(parentId);
      if (!parent) break;
      const floorId = floorOfRoom(parent.roomId)?.id;
      if (floorId) return floorId;
      parentId = parent.parentId;
    }
    return floorList[0]!.id;
  };

  for (const network of networks) {
    const code = network.systemCode.trim() || "П1";
    const axes = deriveNetworkAxes(network, roomById, floorById);
    const byId = new Map(network.sections.map((s) => [s.id, s]));
    for (const section of network.sections) {
      const axis: DuctAxisGeometry = axes.get(section.id) ?? {
        start: { x: 0, y: 0, z: 0 },
        end: { x: Math.max(0, section.lengthM), y: 0, z: 0 },
      };
      const floor = floorById.get(sectionFloorId(section, byId)) ?? floorList[0]!;
      const floorName = floorNameOf(floor);
      const placement = addPlacement(axis.start);
      const representation = addAxisLineRepresentation(axis.start, axis.end);
      const sectionRef = add(
        `IFCDUCTSEGMENT(${stepString(ifcDuctSegmentGuid(network.id, section.id))},$,${stepString(section.name || "Участок")},${section.notes ? stepString(section.notes) : "$"},${stepString("DuctSection")},#${placement},#${representation},${stepString(section.id)},.RIGIDSEGMENT.)`,
      );
      const room = section.roomId ? roomById.get(section.roomId) : undefined;
      addPset(sectionRef, "Pset_OVProekt", [
        ["OV_TYPE", "ductSection"],
        ["NETWORK_ID", network.id],
        ["SECTION_ID", section.id],
        ["SECTION_NAME", section.name],
        ["PARENT_ID", section.parentId ?? ""],
        ["FLOW_M3H", section.flowM3h],
        ["LENGTH_M", section.lengthM],
        ["SECTION_KIND", section.kind],
        ["SHAPE", section.shape],
        ["SIZING", section.sizing],
        ["DIAMETER_MM", section.diameterMm],
        ["WIDTH_MM", section.widthMm],
        ["HEIGHT_MM", section.heightMm],
        ["ROUGHNESS_M", section.roughnessM],
        ["EXTRA_ZETA", section.extraZeta],
        ["VELOCITY_LIMIT_MS", section.velocityLimitMs],
        ["NOTES", section.notes],
        ["SYSTEM_CODE", code],
        ["SYSTEM_KIND", network.systemKind],
        ["ROOM_ID", section.roomId],
        ["ROOM_NUMBER", room?.number],
        ["FLOOR_ID", floor.id],
        ["FLOOR_NAME", floorName],
        ["FLOOR_NUMBER", floor.number],
        ["AXIS_START_X", axis.start.x],
        ["AXIS_START_Y", axis.start.y],
        ["AXIS_START_Z", axis.start.z],
        ["AXIS_END_X", axis.end.x],
        ["AXIS_END_Y", axis.end.y],
        ["AXIS_END_Z", axis.end.z],
      ]);
      registerElement(floor.id, code, sectionRef);

      section.fittings.forEach((fitting, index) => {
        const info = DUCT_FITTINGS.find((f) => f.id === fitting.id);
        const label = info?.label ?? fitting.id;
        const zeta = fitting.zetaOverride ?? info?.zeta ?? 0;
        const t = section.fittings.length > 1 ? (index + 1) / (section.fittings.length + 1) : 0.5;
        const point: DuctAxisPoint = fitting.axis ?? {
          x: axis.start.x + (axis.end.x - axis.start.x) * t,
          y: axis.start.y + (axis.end.y - axis.start.y) * t,
          z: axis.start.z + (axis.end.z - axis.start.z) * t,
        };
        const entity = fittingEntityType(fitting.id);
        const fitPlacement = addPlacement(point);
        const fitRepresentation = addAxisPointRepresentation();
        const fitRef = addFlowElement(
          entity.type,
          ifcFittingGuid(network.id, section.id, fitting.id, index),
          label,
          undefined,
          `DuctFitting:${fitting.id}`,
          fitPlacement,
          fitRepresentation,
          `${section.id}:${fitting.id}:${index}`,
          entity.predefined,
        );
        addPset(fitRef, "Pset_OVProekt", [
          ["OV_TYPE", "networkFitting"],
          ["NETWORK_ID", network.id],
          ["SECTION_ID", section.id],
          ["FITTING_ID", fitting.id],
          ["FITTING_LABEL", label],
          ["COUNT", fitting.count],
          ["ZETA", zeta],
          ["ZETA_OVERRIDE", fitting.zetaOverride],
          ["FLOW_M3H", section.flowM3h],
          ["SYSTEM_CODE", code],
          ["SYSTEM_KIND", network.systemKind],
          ["ROOM_ID", section.roomId],
          ["ROOM_NUMBER", room?.number],
          ["FLOOR_ID", floor.id],
          ["FLOOR_NAME", floorName],
          ["FLOOR_NUMBER", floor.number],
          ["AXIS_X", point.x],
          ["AXIS_Y", point.y],
          ["AXIS_Z", point.z],
        ]);
        registerElement(floor.id, code, fitRef);
      });
    }
  }

  for (const floor of floorList) {
    const floorName = floorNameOf(floor);
    for (const item of floor.planEquipment ?? []) {
      if (!isValidPlanEquipment(item)) continue;
      const kind: PlanEquipmentKind = isPlanEquipmentKind(item.kind) ? item.kind : "equipment";
      const scale = floor.planPxPerM && floor.planPxPerM > 0 ? floor.planPxPerM : undefined;
      const axis: DuctAxisPoint = { x: scale ? item.x / scale : item.x, y: scale ? item.y / scale : item.y, z: 0 };
      const label = item.label?.trim() || undefined;
      const name = label || `${planEquipmentKindLabel(kind)} ${item.systemCode}`;
      const placement = addPlacement(axis);
      const representation = addAxisPointRepresentation();
      let entityType = "IFCBUILDINGELEMENTPROXY";
      let predefined = ".ELEMENT.";
      if (kind === "grille") {
        entityType = "IFCAIRTERMINAL";
        predefined = ".GRILLE.";
      } else if (kind === "diffuser") {
        entityType = "IFCAIRTERMINAL";
        predefined = ".DIFFUSER.";
      } else if (kind === "valve") {
        entityType = "IFCVALVE";
        predefined = "$";
      }
      const elementRef = addFlowElement(
        entityType,
        ifcPlanEquipmentGuid(floor.id, item.id),
        name,
        undefined,
        `PlanEquipment:${kind}`,
        placement,
        representation,
        item.id,
        predefined,
      );
      const room = item.roomId ? roomById.get(item.roomId) : undefined;
      const flow = findEquipmentFlow(networks, item.systemCode, item.roomId);
      addPset(elementRef, "Pset_OVProekt", [
        ["OV_TYPE", "planEquipment"],
        ["EQUIPMENT_ID", item.id],
        ["KIND", kind],
        ["LABEL", label],
        ["SYSTEM_CODE", item.systemCode],
        ["ROOM_ID", item.roomId],
        ["ROOM_NUMBER", room?.number],
        ["ROOM_NAME", room?.name],
        ["FLOOR_ID", floor.id],
        ["FLOOR_NAME", floorName],
        ["FLOOR_NUMBER", floor.number],
        ["FLOW_M3H", flow],
        ["PLAN_X", item.x],
        ["PLAN_Y", item.y],
        ["PLAN_PX_PER_M", scale],
        ["AXIS_UNITS", scale ? "m" : "px"],
        ["AXIS_X", axis.x],
        ["AXIS_Y", axis.y],
        ["AXIS_Z", axis.z],
      ]);
      registerElement(floor.id, item.systemCode, elementRef);
    }
  }

  for (const [floorId, refs] of elementsByFloor) {
    if (refs.length === 0) continue;
    const storeyRef = storeyRefs.get(floorId);
    if (!storeyRef) continue;
    add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${stepString(stepGuid(`contain:${floorId}`))},$,$,$,${refList(refs)},#${storeyRef})`);
  }
  for (const [code, refs] of elementsBySystem) {
    if (refs.length === 0) continue;
    const systemRef = systemRefs.get(code);
    if (!systemRef) continue;
    add(`IFCRELASSIGNSTOGROUP(${stepString(stepGuid(`assignsys:${code}`))},$,$,$,${refList(refs)},$,#${systemRef})`);
  }

  const header = [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ОВ-Проект: помещения, сети и оборудование'),'2;1');",
    `FILE_NAME(${stepString(`${projectName}.ifc`)},'2026-12-27T00:00:00',('OV-Proekt'),('OV-Proekt'),'OV-Proekt','OV-Proekt','');`,
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
  ];
  return [...header, ...entities, "ENDSEC;", "END-ISO-10303-21;"].join("\n");
}

/** Экспорт только помещений (совместимость с предыдущей версией обмена). */
export function exportSpacesIfc(projectName: string, floors: FloorRow[], rooms: RoomRow[]): string {
  return exportProjectIfc({ projectName, floors, rooms });
}

export interface IfcImportedFloor {
  name: string;
  number?: number;
  rooms: RoomImportRoom[];
}

export interface IfcImportedSection extends DuctSectionData {
  systemCode?: string;
  systemKind?: "supply" | "exhaust";
  roomNumber?: string;
  floorName?: string;
  floorNumber?: number;
}

export interface IfcImportedNetwork {
  id?: string;
  systemCode: string;
  systemKind: "supply" | "exhaust";
  sections: IfcImportedSection[];
  equipmentLossPa?: number;
  reservePercent?: number;
  maxMismatchPercent?: number;
}

export interface IfcImportedEquipment {
  id: string;
  ifcType: string;
  kind: PlanEquipmentKind;
  name: string;
  label?: string;
  systemCode: string;
  roomId?: string;
  roomNumber?: string;
  floorName?: string;
  floorNumber?: number;
  flowM3h?: number;
  x?: number;
  y?: number;
  pxPerM?: number;
  axis?: DuctAxisPoint;
  axisUnits?: "m" | "px";
}

export interface IfcImportResult {
  floors: IfcImportedFloor[];
  networks: IfcImportedNetwork[];
  equipment: IfcImportedEquipment[];
  issues: string[];
}

function propString(props: Record<string, IfcPropValue>, key: string): string | undefined {
  const v = props[key];
  return typeof v === "string" && v !== "" ? v : undefined;
}

function propNumber(props: Record<string, IfcPropValue>, key: string): number | undefined {
  const v = props[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(",", "."));
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function mapFittingId(entityType: string, name: string | undefined, props: Record<string, IfcPropValue>): string {
  const fromProps = propString(props, "FITTING_ID");
  if (fromProps) return fromProps;
  const text = `${name ?? ""} ${propString(props, "FITTING_LABEL") ?? ""}`.toLowerCase();
  if (text.includes("отвод 90") || text.includes("elbow 90")) return entityType === "IFCDUCTFITTING" ? "elbow90round" : "transition";
  if (text.includes("отвод 45")) return "elbow45round";
  if (text.includes("тройник на проход")) return "teeStraight";
  if (text.includes("тройник") || text.includes("tee")) return "teeBranch";
  if (text.includes("переход") || text.includes("transition")) return "transition";
  if (text.includes("приточн") && text.includes("реш")) return "supplyGrille";
  if (text.includes("вытяжн") && text.includes("реш")) return "exhaustGrille";
  if (text.includes("диффузор") || text.includes("diffuser")) return "diffuser";
  if (text.includes("дымоудал") || text.includes("дымовой")) return "fireDamper";
  if (text.includes("обратн") && text.includes("клапан")) return "checkValve";
  if (text.includes("клапан") || text.includes("valve")) return "airValve";
  if (text.includes("шумоглуш") || text.includes("silencer")) return "silencer";
  if (text.includes("гибк") || text.includes("flex")) return "flexConnector";
  if (entityType === "IFCAIRTERMINAL") return "supplyGrille";
  if (entityType === "IFCVALVE") return "airValve";
  return "transition";
}

function parsePsets(entities: Map<number, StepEntity>): Map<number, Record<string, IfcPropValue>> {
  const psetProps = new Map<number, Record<string, IfcPropValue>>();
  for (const ent of entities.values()) {
    if (ent.type !== "IFCPROPERTYSET") continue;
    const props: Record<string, IfcPropValue> = {};
    for (const propId of parseRefList(ent.args[4])) {
      const prop = entities.get(propId);
      if (!prop || prop.type !== "IFCPROPERTYSINGLEVALUE") continue;
      const name = unstepString(prop.args[0]);
      const value = parseStepValue(prop.args[2]);
      if (name && value !== undefined) props[name] = value;
    }
    psetProps.set(ent.id, props);
  }
  const byObject = new Map<number, Record<string, IfcPropValue>>();
  for (const ent of entities.values()) {
    if (ent.type !== "IFCRELDEFINESBYPROPERTIES") continue;
    const psetRef = parseRef(ent.args[5]);
    if (psetRef === null) continue;
    const props = psetProps.get(psetRef);
    if (!props) continue;
    for (const objId of parseRefList(ent.args[4])) {
      const existing = byObject.get(objId) ?? {};
      Object.assign(existing, props);
      byObject.set(objId, existing);
    }
  }
  return byObject;
}

/** Импорт помещений, сетей и оборудования из упрощённого IFC4 STEP. */
export function importProjectIfc(text: string): IfcImportResult {
  const entities = parseStepEntities(text);
  const propsByObject = parsePsets(entities);
  const issues: string[] = [];

  const storeyById = new Map<number, { name: string; number?: number }>();
  for (const e of entities.values()) {
    if (e.type !== "IFCBUILDINGSTOREY") continue;
    const name = unstepString(e.args[2]) ?? "Импортированный этаж";
    const longName = unstepString(e.args[7]);
    const number = longName && /^-?\d+$/.test(longName) ? Number(longName) : undefined;
    storeyById.set(e.id, { name, number });
  }

  const floorsMap = new Map<string, IfcImportedFloor>();
  for (const storey of storeyById.values()) {
    if (!floorsMap.has(storey.name)) floorsMap.set(storey.name, { name: storey.name, number: storey.number, rooms: [] });
  }

  let spaceCount = 0;
  for (const e of entities.values()) {
    if (e.type !== "IFCSPACE") continue;
    const name = unstepString(e.args[2]) ?? "";
    const description = unstepString(e.args[3]) ?? "";
    const objectType = unstepString(e.args[4]) ?? "";
    const number = unstepString(e.args[7]) ?? (name || `Имп-${spaceCount + 1}`);
    const props = propsByObject.get(e.id) ?? {};
    const floorName = description || propString(props, "FLOOR_NAME") || "Импортированный этаж";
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
    const list = floorsMap.get(floorName) ?? { name: floorName, rooms: [] };
    list.rooms.push({
      number,
      name: name || number,
      purpose: "other",
      areaM2: area,
      heightM: height,
      notes: `Импортировано из IFC; назначение (${purpose}) уточнить.`,
    });
    floorsMap.set(floorName, list);
    spaceCount++;
  }
  if (spaceCount === 0) issues.push("В файле не найдено ни одного помещения (IFCSPACE).");

  const elementStorey = new Map<number, number>();
  for (const e of entities.values()) {
    if (e.type !== "IFCRELCONTAINEDINSPATIALSTRUCTURE") continue;
    const storeyId = parseRef(e.args[5]);
    if (storeyId === null) continue;
    for (const elId of parseRefList(e.args[4])) elementStorey.set(elId, storeyId);
  }
  const elementSystem = new Map<number, number>();
  for (const e of entities.values()) {
    if (e.type !== "IFCRELASSIGNSTOGROUP") continue;
    const groupId = parseRef(e.args[6]);
    if (groupId === null) continue;
    for (const elId of parseRefList(e.args[4])) elementSystem.set(elId, groupId);
  }
  const systemsById = new Map<number, { code: string; kind: "supply" | "exhaust"; props: Record<string, IfcPropValue> }>();
  for (const e of entities.values()) {
    if (e.type !== "IFCDISTRIBUTIONSYSTEM" && e.type !== "IFCSYSTEM") continue;
    const props = propsByObject.get(e.id) ?? {};
    const code = propString(props, "SYSTEM_CODE") ?? unstepString(e.args[2]) ?? "IFC";
    const predefined = (e.args[6] ?? "").toUpperCase();
    const kind: "supply" | "exhaust" =
      propString(props, "SYSTEM_KIND") === "exhaust" || predefined.includes("EXHAUST") ? "exhaust" : "supply";
    systemsById.set(e.id, { code, kind, props });
  }

  const sections: IfcImportedSection[] = [];
  const pendingFittings: { sectionId: string; fitting: DuctFittingRef }[] = [];
  const equipment: IfcImportedEquipment[] = [];
  const storeyInfoFor = (entityId: number): { name?: string; number?: number } => {
    const storeyId = elementStorey.get(entityId);
    return storeyId !== undefined ? storeyById.get(storeyId) ?? {} : {};
  };
  const systemInfoFor = (entityId: number): { code?: string; kind?: "supply" | "exhaust" } => {
    const systemId = elementSystem.get(entityId);
    const sys = systemId !== undefined ? systemsById.get(systemId) : undefined;
    return { code: sys?.code, kind: sys?.kind };
  };
  const placementPointOf = (entity: StepEntity): DuctAxisPoint | null => {
    const placementId = parseRef(entity.args[5]);
    return placementId !== null ? readPlacementPoint(entities, placementId) : null;
  };
  const propsAxisPoint = (props: Record<string, IfcPropValue>): DuctAxisPoint | undefined => {
    const x = propNumber(props, "AXIS_X");
    const y = propNumber(props, "AXIS_Y");
    if (x === undefined || y === undefined) return undefined;
    return { x, y, z: propNumber(props, "AXIS_Z") ?? 0 };
  };

  const fittingTypes = new Set(["IFCDUCTFITTING", "IFCVALVE", "IFCAIRTERMINAL"]);
  const equipmentTypes = new Set([
    "IFCDUCTFITTING",
    "IFCVALVE",
    "IFCAIRTERMINAL",
    "IFCBUILDINGELEMENTPROXY",
    "IFCFAN",
    "IFCUNITARYEQUIPMENT",
    "IFCCHILLER",
    "IFCCOIL",
    "IFCSPACEHEATER",
    "IFCDAMPER",
  ]);

  for (const e of entities.values()) {
    const props = propsByObject.get(e.id) ?? {};
    const ovType = propString(props, "OV_TYPE");
    if (e.type === "IFCDUCTSEGMENT") {
      const placementPoint = placementPointOf(e);
      let axis: DuctAxisGeometry | undefined;
      const sx = propNumber(props, "AXIS_START_X");
      const sy = propNumber(props, "AXIS_START_Y");
      const sz = propNumber(props, "AXIS_START_Z") ?? 0;
      const ex = propNumber(props, "AXIS_END_X");
      const ey = propNumber(props, "AXIS_END_Y");
      const ez = propNumber(props, "AXIS_END_Z") ?? 0;
      if (sx !== undefined && sy !== undefined && ex !== undefined && ey !== undefined) {
        axis = { start: { x: sx, y: sy, z: sz }, end: { x: ex, y: ey, z: ez } };
      } else if (placementPoint) {
        const repId = parseRef(e.args[6]);
        axis = readAxisLine(entities, repId, placementPoint) ?? undefined;
      }
      const sys = systemInfoFor(e.id);
      const storey = storeyInfoFor(e.id);
      const roomNumber = propString(props, "ROOM_NUMBER");
      const roomId = propString(props, "ROOM_ID");
      const systemKindProp = propString(props, "SYSTEM_KIND");
      const systemKind: "supply" | "exhaust" | undefined =
        systemKindProp === "exhaust" || systemKindProp === "supply" ? systemKindProp : sys.kind;
      const section: IfcImportedSection = {
        id: propString(props, "SECTION_ID") ?? unstepString(e.args[7]) ?? `S${e.id}`,
        name: unstepString(e.args[2]) ?? propString(props, "SECTION_NAME") ?? "Участок",
        parentId: propString(props, "PARENT_ID") || null,
        flowM3h: propNumber(props, "FLOW_M3H") ?? 0,
        lengthM: propNumber(props, "LENGTH_M") ?? 0,
        kind: propString(props, "SECTION_KIND") === "main" ? "main" : "branch",
        shape: propString(props, "SHAPE") === "rect" ? "rect" : "round",
        sizing: propString(props, "SIZING") === "auto" ? "auto" : "manual",
        diameterMm: propNumber(props, "DIAMETER_MM"),
        widthMm: propNumber(props, "WIDTH_MM"),
        heightMm: propNumber(props, "HEIGHT_MM"),
        roughnessM: propNumber(props, "ROUGHNESS_M"),
        fittings: [],
        extraZeta: propNumber(props, "EXTRA_ZETA"),
        velocityLimitMs: propNumber(props, "VELOCITY_LIMIT_MS"),
        roomId,
        notes: propString(props, "NOTES") ?? unstepString(e.args[3]),
        axis,
        systemCode: propString(props, "SYSTEM_CODE") ?? sys.code,
        systemKind,
        roomNumber,
        floorName: propString(props, "FLOOR_NAME") ?? storey.name,
        floorNumber: propNumber(props, "FLOOR_NUMBER") ?? storey.number,
      };
      sections.push(section);
      continue;
    }
    if (!equipmentTypes.has(e.type)) continue;
    const placementPoint = placementPointOf(e);
    if (fittingTypes.has(e.type) || ovType === "networkFitting" || propString(props, "SECTION_ID")) {
      const sectionId = propString(props, "SECTION_ID");
      if (sectionId) {
        const fittingId = mapFittingId(e.type, unstepString(e.args[2]), props);
        const point = propsAxisPoint(props) ?? placementPoint ?? undefined;
        const fitting: DuctFittingRef = {
          id: fittingId,
          count: Math.max(1, Math.round(propNumber(props, "COUNT") ?? 1)),
        };
        const zetaOverride = propNumber(props, "ZETA_OVERRIDE");
        if (zetaOverride !== undefined) fitting.zetaOverride = zetaOverride;
        if (point) fitting.axis = point;
        pendingFittings.push({ sectionId, fitting });
        continue;
      }
    }
    const kindProp = propString(props, "KIND");
    let kind: PlanEquipmentKind = kindProp && isPlanEquipmentKind(kindProp) ? kindProp : "equipment";
    if (e.type === "IFCVALVE" || e.type === "IFCDAMPER") kind = "valve";
    else if (e.type === "IFCAIRTERMINAL") {
      const predefined = (e.args[8] ?? "").toUpperCase();
      const nameLower = (unstepString(e.args[2]) ?? "").toLowerCase();
      kind = predefined.includes("DIFFUSER") || nameLower.includes("диффузор") ? "diffuser" : "grille";
    }
    const sys = systemInfoFor(e.id);
    const storey = storeyInfoFor(e.id);
    const px = propNumber(props, "PLAN_X");
    const py = propNumber(props, "PLAN_Y");
    const pxPerM = propNumber(props, "PLAN_PX_PER_M");
    let x = px;
    let y = py;
    if ((x === undefined || y === undefined) && placementPoint) {
      if (pxPerM && pxPerM > 0) {
        x = placementPoint.x * pxPerM;
        y = placementPoint.y * pxPerM;
      } else {
        x = placementPoint.x;
        y = placementPoint.y;
      }
    }
    const axis = propsAxisPoint(props) ?? placementPoint ?? undefined;
    const axisUnits = propString(props, "AXIS_UNITS");
    const importedItem: IfcImportedEquipment = {
      id: propString(props, "EQUIPMENT_ID") ?? unstepString(e.args[7]) ?? unstepString(e.args[0]) ?? `IFC-${e.id}`,
      ifcType: e.type,
      kind,
      name: unstepString(e.args[2]) ?? planEquipmentKindLabel(kind),
      label: propString(props, "LABEL"),
      systemCode: propString(props, "SYSTEM_CODE") ?? sys.code ?? "",
      roomId: propString(props, "ROOM_ID"),
      roomNumber: propString(props, "ROOM_NUMBER"),
      floorName: propString(props, "FLOOR_NAME") ?? storey.name,
      floorNumber: propNumber(props, "FLOOR_NUMBER") ?? storey.number,
      flowM3h: propNumber(props, "FLOW_M3H"),
      x,
      y,
      pxPerM,
      axis,
      axisUnits: axisUnits === "px" ? "px" : axisUnits === "m" ? "m" : undefined,
    };
    equipment.push(importedItem);
  }

  const sectionById = new Map<string, IfcImportedSection>();
  for (const section of sections) sectionById.set(section.id, section);
  for (const pending of pendingFittings) {
    const section = sectionById.get(pending.sectionId);
    if (section) section.fittings.push(pending.fitting);
  }

  const networkGroups = new Map<string, IfcImportedNetwork>();
  const systemPropsByCode = new Map<string, Record<string, IfcPropValue>>();
  for (const sys of systemsById.values()) {
    if (!systemPropsByCode.has(sys.code)) systemPropsByCode.set(sys.code, sys.props);
  }
  for (const section of sections) {
    const code = section.systemCode?.trim() || "IFC1";
    const kind: "supply" | "exhaust" = section.systemKind === "exhaust" ? "exhaust" : "supply";
    const key = `${kind}:${code}`;
    let network = networkGroups.get(key);
    if (!network) {
      const sysProps = systemPropsByCode.get(code) ?? {};
      network = {
        id: propString(sysProps, "NETWORK_ID"),
        systemCode: code,
        systemKind: kind,
        sections: [],
        equipmentLossPa: propNumber(sysProps, "EQUIPMENT_LOSS_PA"),
        reservePercent: propNumber(sysProps, "RESERVE_PERCENT"),
        maxMismatchPercent: propNumber(sysProps, "MAX_MISMATCH_PERCENT"),
      };
      networkGroups.set(key, network);
    }
    network.sections.push(section);
  }

  return {
    floors: [...floorsMap.values()],
    networks: [...networkGroups.values()],
    equipment,
    issues,
  };
}

/** Импорт из IFC (совместимое имя предыдущей версии; читает также сети и оборудование). */
export function importSpacesIfc(text: string): IfcImportResult {
  return importProjectIfc(text);
}
