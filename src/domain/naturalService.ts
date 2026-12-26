/**
 * Сохранение и загрузка расчётов естественной вентиляции (фаза 10).
 * Используется таблица calculations с kind = "natural".
 */

import { ENGINE_VERSION } from "../core/result";
import { db, type CalculationRow } from "../db/db";
import type { SavedNaturalData } from "./naturalData";

export { defaultNaturalInput, parseNaturalCalc } from "./naturalData";
export type { SavedNaturalData } from "./naturalData";

export async function listNaturalCalcs(projectId: string): Promise<CalculationRow[]> {
  const rows = await db.calculations.where("projectId").equals(projectId).toArray();
  return rows.filter((r) => r.kind === "natural");
}

export async function saveNaturalCalc(
  projectId: string,
  payload: SavedNaturalData,
  existingId?: string,
): Promise<string> {
  const id = existingId ?? crypto.randomUUID();
  const existing = existingId ? await db.calculations.get(existingId) : undefined;
  const row: CalculationRow = {
    id,
    projectId,
    kind: "natural",
    inputJson: JSON.stringify(payload.input),
    resultJson: JSON.stringify({ result: payload.result }),
    engineVersion: ENGINE_VERSION,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  await db.calculations.put(row);
  return id;
}

export async function deleteNaturalCalc(id: string): Promise<void> {
  await db.calculations.delete(id);
}
