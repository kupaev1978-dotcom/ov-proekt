/**
 * Сохранение и загрузка расчётов дымоудаления (фаза 6).
 * Используется таблица calculations с kind = "smoke".
 */

import { ENGINE_VERSION } from "../core/result";
import { db, type CalculationRow } from "../db/db";
import { type SavedSmokeData, parseSmokeCalc } from "./smokeData";

export { defaultFireSources, defaultSmokeInput, parseSmokeCalc } from "./smokeData";
export type { SavedSmokeData } from "./smokeData";

export async function listSmokeCalcs(projectId: string): Promise<CalculationRow[]> {
  const rows = await db.calculations.where("projectId").equals(projectId).toArray();
  return rows.filter((r) => r.kind === "smoke");
}

export async function saveSmokeCalc(projectId: string, payload: SavedSmokeData, existingId?: string): Promise<string> {
  const id = existingId ?? crypto.randomUUID();
  const existing = existingId ? await db.calculations.get(existingId) : undefined;
  const row: CalculationRow = {
    id,
    projectId,
    kind: "smoke",
    inputJson: JSON.stringify(payload.input),
    resultJson: JSON.stringify({
      result: payload.result,
      selectedFan: payload.selectedFan,
      fanAlternatives: payload.fanAlternatives,
    }),
    engineVersion: ENGINE_VERSION,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  await db.calculations.put(row);
  return id;
}

export async function deleteSmokeCalc(id: string): Promise<void> {
  await db.calculations.delete(id);
}

/** Разбор сохранённого расчёта (для совместимости импортов). */
export function readSmokeCalc(row: CalculationRow): SavedSmokeData | null {
  return parseSmokeCalc(row);
}
