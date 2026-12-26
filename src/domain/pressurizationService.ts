/**
 * Сохранение расчётов подпора воздуха (фаза 7).
 * Используется таблица calculations с kind = "pressurization".
 */

import { ENGINE_VERSION } from "../core/result";
import { db, type CalculationRow } from "../db/db";
import type { SavedPressurizationData } from "./pressurizationData";

export { defaultPressInput, parsePressCalc } from "./pressurizationData";
export type { SavedPressurizationData } from "./pressurizationData";

export async function listPressCalcs(projectId: string): Promise<CalculationRow[]> {
  const rows = await db.calculations.where("projectId").equals(projectId).toArray();
  return rows.filter((r) => r.kind === "pressurization");
}

export async function savePressCalc(projectId: string, payload: SavedPressurizationData, existingId?: string): Promise<string> {
  const id = existingId ?? crypto.randomUUID();
  const existing = existingId ? await db.calculations.get(existingId) : undefined;
  const row: CalculationRow = {
    id,
    projectId,
    kind: "pressurization",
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

export async function deletePressCalc(id: string): Promise<void> {
  await db.calculations.delete(id);
}
