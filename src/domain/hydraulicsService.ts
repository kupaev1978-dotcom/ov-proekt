/**
 * Сохранение и загрузка гидравлических расчётов (kind = "hydraulics").
 */

import { ENGINE_VERSION } from "../core/result";
import { db, type CalculationRow } from "../db/db";
import type { SavedHydraulicsData } from "./hydraulicsData";

export { defaultHydraulicsInput, parseHydraulicsCalc } from "./hydraulicsData";
export type { SavedHydraulicsData } from "./hydraulicsData";

export async function listHydraulicsCalcs(projectId: string): Promise<CalculationRow[]> {
  const rows = await db.calculations.where("projectId").equals(projectId).toArray();
  return rows.filter((r) => r.kind === "hydraulics");
}

export async function saveHydraulicsCalc(
  projectId: string,
  payload: SavedHydraulicsData,
  existingId?: string,
): Promise<string> {
  const id = existingId ?? crypto.randomUUID();
  const existing = existingId ? await db.calculations.get(existingId) : undefined;
  const row: CalculationRow = {
    id,
    projectId,
    kind: "hydraulics",
    inputJson: JSON.stringify(payload.input),
    resultJson: JSON.stringify({
      result: payload.result,
      selectedPump: payload.selectedPump,
      pumpAlternatives: payload.pumpAlternatives,
    }),
    engineVersion: ENGINE_VERSION,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  await db.calculations.put(row);
  return id;
}

export async function deleteHydraulicsCalc(id: string): Promise<void> {
  await db.calculations.delete(id);
}
