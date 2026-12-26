/**
 * Хранение каталогов оборудования и сохранённых подборов (фаза 5).
 * Демонстрационные каталоги встроены в код (только чтение), пользовательские — в IndexedDB.
 */

import type { CatalogItem, CatalogKind, CatalogRecord } from "../catalog/schema";
import { DEMO_CATALOGS } from "../catalog/demo";
import { builtinCatalogs, VERIFIED_CATALOGS } from "../catalog/verified";
import { catalogItemsChecksum } from "../catalog/checksum";
import { db, type CatalogRow, type SelectionRow } from "../db/db";

function rowToRecord(row: CatalogRow): CatalogRecord {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    manufacturer: row.manufacturer ?? "—",
    source: row.source,
    sourceUrl: row.sourceUrl,
    date: row.date,
    version: row.version,
    verifiedAt: row.verifiedAt,
    verificationStatus: row.verificationStatus ?? "needs_check",
    checksum: row.checksum ?? catalogItemsChecksum(row.items),
    demo: row.demo ?? false,
    items: row.items,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Все каталоги: встроенные проверенные и демонстрационные + пользовательские из БД. */
export async function loadCatalogs(): Promise<CatalogRecord[]> {
  const rows = await db.catalogs.orderBy("updatedAt").reverse().toArray();
  const builtin = builtinCatalogs(DEMO_CATALOGS);
  return [...builtin, ...rows.map(rowToRecord)];
}

/** Встроенный каталог (проверенный или демонстрационный) — только для чтения. */
export function isBuiltinCatalog(id: string): boolean {
  return VERIFIED_CATALOGS.some((c) => c.id === id) || DEMO_CATALOGS.some((c) => c.id === id);
}

export async function saveCatalog(record: CatalogRecord): Promise<void> {
  const now = new Date().toISOString();
  const existing = await db.catalogs.get(record.id);
  const checksum = catalogItemsChecksum(record.items);
  const row: CatalogRow = {
    id: record.id,
    name: record.name,
    kind: record.kind,
    manufacturer: record.manufacturer,
    source: record.source,
    sourceUrl: record.sourceUrl,
    date: record.date,
    version: record.version,
    verifiedAt: record.verifiedAt,
    verificationStatus: record.verificationStatus,
    checksum,
    demo: record.demo,
    items: record.items as CatalogItem[],
    createdAt: existing?.createdAt ?? record.createdAt ?? now,
    updatedAt: now,
  };
  await db.catalogs.put(row);
}

export async function deleteCatalog(id: string): Promise<void> {
  await db.catalogs.delete(id);
}

export async function listSelections(projectId: string): Promise<SelectionRow[]> {
  return db.selections.where("projectId").equals(projectId).toArray();
}

export async function saveSelection(row: Omit<SelectionRow, "createdAt">): Promise<void> {
  const existing = await db.selections.get(row.id);
  await db.selections.put({ ...row, createdAt: existing?.createdAt ?? new Date().toISOString() });
}

export async function deleteSelection(id: string): Promise<void> {
  await db.selections.delete(id);
}

export function catalogItemsOfKind(catalog: CatalogRecord, kind: CatalogKind): CatalogItem[] {
  return catalog.kind === kind ? catalog.items : [];
}
