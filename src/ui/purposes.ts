import type { RoomPurpose } from "../db/db";
import { PURPOSE_NORMS } from "../norms/purposes";

export const PURPOSES: { code: RoomPurpose; label: string }[] = PURPOSE_NORMS.map((p) => ({
  code: p.code,
  label: p.label,
}));
