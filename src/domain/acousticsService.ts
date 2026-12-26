/**
 * Сохранение и загрузка расчётов акустики (фаза 10).
 * Используется таблица calculations с kind = "acoustics".
 */

import { ENGINE_VERSION } from "../core/result";
import { db, type CalculationRow } from "../db/db";
import type { SavedAcousticsData } from "./acousticsData";

export { defaultAcousticInput, parseAcousticsCalc } from "./acousticsData";
export type { SavedAcousticsData } from "./acousticsData";

export async function listAcousticsCalcs(projectId: string): Promise<CalculationRow[]> {
  const rows = await db.calculations.where("projectId").equals(projectId).toArray();
  return rows.filter((r) => r.kind === "acoustics");
}

export async function saveAcousticsCalc(
  projectId: string,
  payload: SavedAcousticsData,
  existingId?: string,
): Promise<string> {
  const id = existingId ?? crypto.randomUUID();
  const existing = existingId ? await db.calculations.get(existingId) : undefined;
  const row: CalculationRow = {
    id,
    projectId,
    kind: "acoustics",
    inputJson: JSON.stringify(payload.input),
    resultJson: JSON.stringify({
      result: payload.result,
      selectedSilencer: payload.selectedSilencer,
      silencerAlternatives: payload.silencerAlternatives,
      flowM3h: payload.flowM3h,
    }),
    engineVersion: ENGINE_VERSION,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  await db.calculations.put(row);
  return id;
}

export async function deleteAcousticsCalc(id: string): Promise<void> {
  await db.calculations.delete(id);
}
