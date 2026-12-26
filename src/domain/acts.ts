/**
 * Акты сдачи инженерных сетей: заполнение форм по данным проекта, ручное
 * редактирование, сохранение в проекте, экспорт в Word/Excel и печать A4.
 */

import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import { formatRu } from "../core/units";
import { buildDocx, type DocBlock } from "../io/docx";
import { writeXlsx, type XlsxSheet } from "../io/xlsxWrite";
import { parseAcousticsCalc } from "./acousticsData";
import { resolveDocForm } from "./docForm";
import { parseSavedSelection } from "./equipment";
import { parseHvacSelection } from "./hvacData";
import { parseHydraulicsCalc } from "./hydraulicsData";
import { parsePressCalc } from "./pressurizationData";
import { parseSmokeCalc } from "./smokeData";
import { PRESSURE_OBJECT_LABELS } from "../norms/pressurization";
import { SMOKE_SCENARIO_LABELS } from "../norms/smoke";
import type { ProjectData } from "./projectService";
import {
  ACT_COMMISSION_COLUMN_LABELS,
  ACT_VERIFICATION_LABELS,
  SMOKE_CHECK_INDICATORS,
  getActForm,
  type ActFieldDef,
  type ActFormDef,
  type ActFormId,
  type ActTableDef,
} from "./actForms";

export type { ActFormId, ActFormDef } from "./actForms";
export type { ActCommissionColumn, ActElement, ActFieldDef, ActTableDef } from "./actForms";
export {
  ACT_FORMS,
  ACT_VERIFICATION_LABELS,
  ACT_COMMISSION_COLUMN_LABELS,
  SMOKE_CHECK_INDICATORS,
  getActForm,
} from "./actForms";

export interface ActCommissionEntry {
  organization: string;
  position: string;
  name: string;
  signature: string;
}

export interface ActValues {
  fields: Record<string, string>;
  tables: Record<string, string[][]>;
  commission: Record<string, ActCommissionEntry>;
}

export interface SavedAct {
  id: string;
  formId: ActFormId;
  title: string;
  createdAt: string;
  updatedAt: string;
  values: ActValues;
}

export interface MountedEquipmentRow {
  system: string;
  location: string;
  name: string;
  model: string;
  manufacturer: string;
  unit: string;
  qty: number;
  note: string;
}

const BLANK_LINE = "________________";

function emptyCommissionEntry(): ActCommissionEntry {
  return { organization: "", position: "", name: "", signature: "" };
}

function todayIsoDate(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatActDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}` : value;
}

function normalizeRow(row: unknown, columns: number): string[] {
  const arr = Array.isArray(row) ? row : [];
  const out: string[] = [];
  for (let i = 0; i < columns; i++) {
    const v = arr[i];
    out.push(typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));
  }
  return out;
}

function padTableRows(table: ActTableDef, rows: string[][]): string[][] {
  const out = rows.map((r) => normalizeRow(r, table.columns.length));
  const minRows = table.minRows ?? 0;
  while (out.length < minRows) out.push(table.columns.map(() => ""));
  return out;
}

export function effectiveTableRows(table: ActTableDef, rows: string[][]): string[][] {
  if (rows.length > 0) return rows.map((r) => normalizeRow(r, table.columns.length));
  const count = Math.max(1, table.minRows ?? 1);
  return Array.from({ length: count }, () => table.columns.map(() => ""));
}

export function emptyActValues(form: ActFormDef): ActValues {
  const fields: Record<string, string> = {};
  for (const f of form.fields) fields[f.key] = "";
  const tables: Record<string, string[][]> = {};
  for (const t of form.tables) tables[t.key] = [];
  const commission: Record<string, ActCommissionEntry> = {};
  for (const role of form.commission.roles) commission[role.key] = emptyCommissionEntry();
  return { fields, tables, commission };
}

export function normalizeActValues(form: ActFormDef, raw: Partial<ActValues> | null | undefined): ActValues {
  const values = emptyActValues(form);
  const rawFields = raw?.fields ?? {};
  for (const f of form.fields) {
    const v = rawFields[f.key];
    values.fields[f.key] = typeof v === "string" ? v : v === undefined || v === null ? "" : String(v);
  }
  const rawTables = raw?.tables ?? {};
  for (const t of form.tables) {
    const rawRows = rawTables[t.key];
    if (!Array.isArray(rawRows)) continue;
    values.tables[t.key] = rawRows.map((row) => normalizeRow(row, t.columns.length));
  }
  const rawCommission = raw?.commission ?? {};
  for (const role of form.commission.roles) {
    const entry = rawCommission[role.key];
    values.commission[role.key] = {
      organization: typeof entry?.organization === "string" ? entry.organization : "",
      position: typeof entry?.position === "string" ? entry.position : "",
      name: typeof entry?.name === "string" ? entry.name : "",
      signature: typeof entry?.signature === "string" ? entry.signature : "",
    };
  }
  return values;
}

function summarySystemCodes(data: ProjectData): string[] {
  const codes: string[] = [];
  for (const s of data.summary.systems) {
    const code = s.code.trim();
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

function allSystemCodes(data: ProjectData): string[] {
  const codes = summarySystemCodes(data);
  const add = (code: string | undefined) => {
    const c = (code ?? "").trim();
    if (c && !codes.includes(c)) codes.push(c);
  };
  for (const row of data.smokeCalcs) add(parseSmokeCalc(row)?.input.systemCode);
  for (const row of data.pressCalcs) add(parsePressCalc(row)?.input.systemCode);
  for (const row of data.acousticsCalcs) add(parseAcousticsCalc(row)?.input.systemCode);
  for (const row of data.hydraulicsCalcs) add(parseHydraulicsCalc(row)?.input.systemCode);
  return codes;
}

/** Оборудование проекта, пригодное для ведомости смонтированного оборудования и актов. */
export function collectMountedEquipment(data: ProjectData): MountedEquipmentRow[] {
  const rows: MountedEquipmentRow[] = [];
  const add = (row: Partial<MountedEquipmentRow> & Pick<MountedEquipmentRow, "name" | "model">) => {
    rows.push({
      system: row.system ?? "",
      location: row.location ?? "",
      name: row.name,
      model: row.model,
      manufacturer: row.manufacturer ?? "—",
      unit: row.unit ?? "шт.",
      qty: row.qty && row.qty > 0 ? row.qty : 1,
      note: row.note ?? "",
    });
  };

  for (const selection of data.selections) {
    if (selection.kind === "fan" || selection.kind === "ahu" || selection.kind === "grille") {
      const parsed = parseSavedSelection(selection);
      if (!parsed) continue;
      if (parsed.kind === "fan") {
        const f = parsed.selected.fan;
        add({
          system: parsed.systemCode ?? "",
          name: "Вентилятор",
          model: f.model,
          manufacturer: catalogManufacturer(f),
          note: catalogSourceText(f),
        });
      } else if (parsed.kind === "ahu") {
        const a = parsed.selected.ahu;
        add({
          system: parsed.systemCode ?? "",
          name: "Установка вентиляционная",
          model: a.model,
          manufacturer: catalogManufacturer(a),
          note: catalogSourceText(a),
        });
      } else {
        const g = parsed.selected.grille;
        add({
          system: parsed.side === "supply" ? "Приток" : "Вытяжка",
          location: parsed.roomLabel ?? "",
          name: "Решётка / диффузор",
          model: g.model,
          manufacturer: catalogManufacturer(g),
          unit: "шт.",
          qty: Math.max(1, parsed.selected.count ?? 1),
        });
      }
      continue;
    }
    const hvac = parseHvacSelection(selection);
    if (!hvac) continue;
    if (hvac.kind === "split" || hvac.kind === "precision" || hvac.kind === "multisplit") {
      const it = hvac.selected.item;
      add({
        location: hvac.targetLabel ?? "",
        name:
          it.indoorUnitType === "precision"
            ? "Кондиционер прецизионный"
            : it.multiSplit
              ? "Мультисплит-система"
              : "Кондиционер (сплит-система)",
        model: it.model,
        manufacturer: catalogManufacturer(it),
      });
    } else if (hvac.kind === "vrf") {
      for (const a of hvac.assignments) {
        if (!a.indoor) continue;
        add({
          location: a.label ?? "",
          name: "Внутренний блок VRF",
          model: a.indoor.model,
          manufacturer: catalogManufacturer(a.indoor),
        });
      }
      if (hvac.selectedOutdoor) {
        const o = hvac.selectedOutdoor.outdoor;
        add({
          name: "Наружный блок VRF",
          model: o.model,
          manufacturer: catalogManufacturer(o),
        });
      }
    } else if (hvac.kind === "chiller") {
      const it = hvac.selected.item;
      add({ name: "Чиллер", model: it.model, manufacturer: catalogManufacturer(it) });
    } else if (hvac.kind === "fanCoil") {
      const it = hvac.selected.item;
      add({
        location: hvac.roomLabel ?? "",
        name: "Фанкойл",
        model: it.model,
        manufacturer: catalogManufacturer(it),
      });
    } else if (hvac.kind === "curtain") {
      const it = hvac.selected.item;
      add({
        location: hvac.openingLabel ?? "",
        name: "Завеса воздушно-тепловая",
        model: it.model,
        manufacturer: catalogManufacturer(it),
      });
    }
  }

  for (const row of data.smokeCalcs) {
    const parsed = parseSmokeCalc(row);
    if (!parsed?.selectedFan) continue;
    const f = parsed.selectedFan.fan;
    add({
      system: parsed.input.systemCode?.trim() || "ДУ",
      name: "Вентилятор дымоудаления",
      model: f.model,
      manufacturer: catalogManufacturer(f),
      note: catalogSourceText(f),
    });
  }
  for (const row of data.pressCalcs) {
    const parsed = parsePressCalc(row);
    if (!parsed?.selectedFan) continue;
    const f = parsed.selectedFan.fan;
    add({
      system: parsed.input.systemCode?.trim() || "ПД",
      name: "Вентилятор подпора",
      model: f.model,
      manufacturer: catalogManufacturer(f),
      note: catalogSourceText(f),
    });
  }
  for (const row of data.acousticsCalcs) {
    const parsed = parseAcousticsCalc(row);
    const sel = parsed?.selectedSilencer;
    if (!parsed || !sel) continue;
    const s = sel.item;
    add({
      system: parsed.input.systemCode?.trim() || "СП",
      name: "Шумоглушитель",
      model: s.model,
      manufacturer: catalogManufacturer(s),
      qty: Math.max(1, Math.round(parsed.input.silencerCount || 1)),
      note: catalogSourceText(s),
    });
  }
  for (const row of data.hydraulicsCalcs) {
    const parsed = parseHydraulicsCalc(row);
    const pump = parsed?.selectedPump;
    if (!parsed || !pump) continue;
    const p = pump.item;
    add({
      system: parsed.input.systemCode?.trim() || "ХС",
      name: parsed.input.mode === "heating" ? "Насос циркуляционный (теплоснабжение)" : "Насос циркуляционный (холодоснабжение)",
      model: p.model,
      manufacturer: catalogManufacturer(p),
      note: catalogSourceText(p),
    });
  }
  return rows;
}

function smokeExhaustRows(data: ProjectData): string[][] {
  const rows: string[][] = [];
  for (const row of data.smokeCalcs) {
    const parsed = parseSmokeCalc(row);
    if (!parsed) continue;
    const code = parsed.input.systemCode?.trim() || "ДУ";
    const type = SMOKE_SCENARIO_LABELS[parsed.input.scenario] ?? "";
    rows.push([
      String(rows.length + 1),
      code,
      type,
      parsed.input.name ?? "",
      formatRu(parsed.result.volumeFlowM3h, 0),
      "",
      "",
    ]);
  }
  return rows;
}

function smokeSupplyRows(data: ProjectData): string[][] {
  const rows: string[][] = [];
  for (const row of data.pressCalcs) {
    const parsed = parsePressCalc(row);
    if (!parsed) continue;
    const code = parsed.input.systemCode?.trim() || "ПД";
    const type = PRESSURE_OBJECT_LABELS[parsed.input.objectType] ?? "";
    rows.push([
      String(rows.length + 1),
      code,
      type,
      parsed.input.name ?? "",
      formatRu(parsed.result.targetPressurePa, 0),
      "",
      formatRu(parsed.result.openDoorVelocityMs, 2),
      "",
      "",
    ]);
  }
  return rows;
}

function setCommonFields(data: ProjectData, form: ActFormDef, values: ActValues, now: Date): void {
  const known = new Set(form.fields.map((f) => f.key));
  const set = (key: string, value: string) => {
    if (known.has(key)) values.fields[key] = value;
  };
  const resolved = resolveDocForm(data.project);
  const city = (data.project.city ?? "").trim();
  const customer = (data.project.customer ?? "").trim();
  const designer = (resolved.organization ?? "").trim();
  const objectName = (resolved.objectName || data.project.name).trim();
  const doc = resolved.docCode?.trim() ? `Шифр ${resolved.docCode.trim()}` : "";

  set("actDate", todayIsoDate(now));
  set("city", city);
  set("objectName", objectName);
  set("customer", customer);
  set("designer", designer);
  set("worksDoc", doc);
  set("projectDoc", doc);
  set("systemCode", allSystemCodes(data).join(", "));
}

export function buildActValues(data: ProjectData, formId: ActFormId, opts?: { now?: Date }): ActValues {
  const form = getActForm(formId);
  if (!form) throw new Error(`Неизвестная форма акта: ${formId}`);
  const values = emptyActValues(form);
  setCommonFields(data, form, values, opts?.now ?? new Date());

  const equipment = collectMountedEquipment(data);

  if (formId === "ventAcceptance") {
    const table = form.tables.find((t) => t.key === "equipment");
    if (table) {
      values.tables[table.key] = padTableRows(
        table,
        equipment.map((it, i) => [
          String(i + 1),
          it.name,
          it.model,
          it.system,
          String(it.qty),
          it.manufacturer === "—" ? "" : it.manufacturer,
        ]),
      );
    }
  } else if (formId === "equipmentTest") {
    const eqTable = form.tables.find((t) => t.key === "equipment");
    if (eqTable) {
      values.tables[eqTable.key] = padTableRows(
        eqTable,
        equipment.map((it, i) => {
          const note = [it.model, it.manufacturer === "—" ? "" : it.manufacturer].filter(Boolean).join(" · ");
          return [String(i + 1), it.name, it.system, String(it.qty), note];
        }),
      );
    }
    const commTable = form.tables.find((t) => t.key === "commissioning");
    if (commTable) {
      values.tables[commTable.key] = padTableRows(
        commTable,
        data.summary.systems.map((s, i) => [
          String(i + 1),
          s.code,
          formatRu(s.flowM3h, 0),
          "",
          "",
          "±10 %",
          "",
        ]),
      );
    }
  } else if (formId === "smokeCheck") {
    values.fields.acceptanceGoal = values.fields.acceptanceGoal || "Приёмо-сдаточные аэродинамические испытания систем противодымной вентиляции";
    const indicators = form.tables.find((t) => t.key === "indicators");
    if (indicators) {
      values.tables[indicators.key] = padTableRows(
        indicators,
        SMOKE_CHECK_INDICATORS.map((ind, i) => [String(i + 1), ind.parameter, "", ind.allowable, ""]),
      );
    }
    const exhaust = form.tables.find((t) => t.key === "exhaust");
    if (exhaust) values.tables[exhaust.key] = padTableRows(exhaust, smokeExhaustRows(data));
    const supply = form.tables.find((t) => t.key === "supply");
    if (supply) values.tables[supply.key] = padTableRows(supply, smokeSupplyRows(data));
  } else if (formId === "mountedEquipment") {
    const table = form.tables.find((t) => t.key === "equipment");
    if (table) {
      values.tables[table.key] = padTableRows(
        table,
        equipment.map((it, i) => [
          String(i + 1),
          it.system,
          it.location,
          it.name,
          it.model,
          it.manufacturer,
          it.unit,
          String(it.qty),
          "",
          "",
          "",
        ]),
      );
    }
  }

  return values;
}

function fieldValue(values: ActValues, key: string): string {
  return values.fields[key] ?? "";
}

function displayFieldValue(field: ActFieldDef, raw: string): string {
  const value = raw.trim();
  if (!value) return BLANK_LINE;
  return field.inputType === "date" ? formatActDate(value) : value;
}

export function savedActLabel(act: SavedAct, form: ActFormDef | undefined): string {
  const num = act.values?.fields?.actNumber?.trim();
  const date = act.values?.fields?.actDate?.trim();
  const base = act.title.trim() || form?.title || "Акт";
  return `${base}${num ? ` № ${num}` : ""}${date ? ` от ${formatActDate(date)}` : ""}`;
}

function slugify(name: string): string {
  const base = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "akt";
}

export function actFileName(act: SavedAct, form: ActFormDef, ext: "docx" | "xlsx"): string {
  const num = act.values?.fields?.actNumber?.trim();
  const date = act.values?.fields?.actDate?.trim();
  const parts = ["акт", form.shortTitle, num, date].filter((p): p is string => Boolean(p && p.trim()));
  return `ov-proekt-${slugify(parts.join("-"))}.${ext}`;
}

export function actDocBlocks(act: SavedAct, form: ActFormDef): DocBlock[] {
  const values = normalizeActValues(form, act.values);
  const blocks: DocBlock[] = [];
  blocks.push({ type: "title", text: act.title.trim() || form.title });
  blocks.push({ type: "paragraph", text: `Форма: ${form.title}`, small: true });
  blocks.push({ type: "paragraph", text: `Основание (форма): ${form.basis}`, small: true });
  blocks.push({
    type: "paragraph",
    text: `Статус формы: ${ACT_VERIFICATION_LABELS[form.verification]}. ${form.verificationNote}`,
    small: true,
  });

  const addField = (f: ActFieldDef) => {
    const display = displayFieldValue(f, fieldValue(values, f.key));
    if (display.includes("\n")) {
      blocks.push({ type: "paragraph", text: `${f.label}:`, bold: true });
      for (const line of display.split(/\r?\n/)) {
        blocks.push({ type: "paragraph", text: line.trim() === "" ? " " : line });
      }
    } else {
      blocks.push({ type: "paragraph", text: `${f.label}: ${display}` });
    }
  };

  for (const el of form.elements) {
    if (el.kind === "heading") {
      blocks.push({ type: "heading", text: el.text, level: 2 });
    } else if (el.kind === "paragraph") {
      blocks.push({ type: "paragraph", text: el.text, bold: el.bold });
    } else if (el.kind === "fields") {
      for (const key of el.keys) {
        const f = form.fields.find((x) => x.key === key);
        if (f) addField(f);
      }
    } else if (el.kind === "fieldParagraph") {
      const f = form.fields.find((x) => x.key === el.key);
      const value = f ? displayFieldValue(f, fieldValue(values, el.key)) : BLANK_LINE;
      blocks.push({ type: "paragraph", text: `${el.before}${value}${el.after}` });
    } else if (el.kind === "table") {
      const table = form.tables.find((t) => t.key === el.key);
      if (!table) continue;
      blocks.push({ type: "heading", text: table.title, level: 2 });
      if (table.note) blocks.push({ type: "paragraph", text: `Примечание: ${table.note}`, small: true });
      const rows = effectiveTableRows(table, values.tables[table.key] ?? []);
      blocks.push({ type: "table", rows: [table.columns, ...rows], header: true });
    } else if (el.kind === "commission") {
      blocks.push({ type: "heading", text: form.commission.title, level: 2 });
      const head = ["Роль", ...form.commission.columns.map((c) => ACT_COMMISSION_COLUMN_LABELS[c])];
      const rows = form.commission.roles.map((role) => [
        role.label,
        ...form.commission.columns.map((c) => values.commission[role.key]?.[c] ?? ""),
      ]);
      blocks.push({ type: "table", rows: [head, ...rows], header: true });
    }
  }
  return blocks;
}

export function actDocxBytes(act: SavedAct, form: ActFormDef): Uint8Array {
  return buildDocx(actDocBlocks(act, form));
}

export function actWorkbookSheets(act: SavedAct, form: ActFormDef): XlsxSheet[] {
  const values = normalizeActValues(form, act.values);
  const infoRows: (string | number)[][] = [
    [act.title.trim() || form.title],
    ["Форма", form.title],
    ["Основание (форма)", form.basis],
    ["Источник", form.sourceTitle],
    ["Статус формы", ACT_VERIFICATION_LABELS[form.verification]],
    ["Примечание к статусу", form.verificationNote],
    [],
    ["Поле", "Значение"],
  ];
  for (const f of form.fields) {
    const raw = fieldValue(values, f.key);
    infoRows.push([f.label, f.inputType === "date" && raw.trim() ? formatActDate(raw) : raw]);
  }
  const sheets: XlsxSheet[] = [{ name: "Акт", rows: infoRows }];
  for (const table of form.tables) {
    const rows = effectiveTableRows(table, values.tables[table.key] ?? []);
    sheets.push({ name: table.title || "Таблица", rows: [table.columns, ...rows] });
  }
  const commissionHead = ["Роль", ...form.commission.columns.map((c) => ACT_COMMISSION_COLUMN_LABELS[c])];
  const commissionRows = form.commission.roles.map((role) => [
    role.label,
    ...form.commission.columns.map((c) => values.commission[role.key]?.[c] ?? ""),
  ]);
  sheets.push({ name: "Комиссия", rows: [commissionHead, ...commissionRows] });
  return sheets;
}

export function actXlsxBytes(act: SavedAct, form: ActFormDef): Uint8Array {
  return writeXlsx(actWorkbookSheets(act, form));
}

/** Значение поля для печатной формы и предпросмотра (пустое — с подчёркиванием). */
export function actFieldDisplay(field: ActFieldDef, values: ActValues): string {
  return displayFieldValue(field, fieldValue(values, field.key));
}
