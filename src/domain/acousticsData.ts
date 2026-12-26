/**
 * Сохранённые расчёты акустики (фаза 10): значения по умолчанию и разбор.
 * Не зависит от Dexie — используется в отчётах и тестах.
 */

import type { AcousticInput, AcousticResult, SilencerCandidateResult } from "../core/acoustics";
import type { CalculationRow } from "../db/db";
import { ACOUSTICS_DEFAULTS } from "../norms/acoustics";

export interface SavedAcousticsData {
  input: AcousticInput;
  result: AcousticResult;
  selectedSilencer: SilencerCandidateResult | null;
  silencerAlternatives: SilencerCandidateResult[];
  /** Расход системы, м³/ч — для повторной проверки скорости глушителя. */
  flowM3h?: number;
}

export function defaultAcousticInput(systemCode = "П1", name = "Приточная система"): AcousticInput {
  return {
    systemCode,
    name,
    sourceDba: ACOUSTICS_DEFAULTS.sourceDba,
    ductLengthM: ACOUSTICS_DEFAULTS.ductLengthM,
    ductEquivalentDiameterMm: ACOUSTICS_DEFAULTS.ductEquivalentDiameterMm,
    receiverDistanceM: ACOUSTICS_DEFAULTS.receiverDistanceM,
    terminalCount: ACOUSTICS_DEFAULTS.terminalCount,
    silencerCount: 0,
    silencerReductionDba: 0,
    presetId: "office",
    applyHvacCorrection: true,
    tonalCorrection: false,
  };
}

export function parseAcousticsCalc(row: CalculationRow): SavedAcousticsData | null {
  try {
    const input = JSON.parse(row.inputJson) as AcousticInput;
    const parsed = JSON.parse(row.resultJson ?? "{}") as {
      result?: AcousticResult;
      selectedSilencer?: SilencerCandidateResult | null;
      silencerAlternatives?: SilencerCandidateResult[];
      flowM3h?: number;
    };
    if (!input || !parsed.result) return null;
    return {
      input,
      result: parsed.result,
      selectedSilencer: parsed.selectedSilencer ?? null,
      silencerAlternatives: parsed.silencerAlternatives ?? [],
      flowM3h: parsed.flowM3h,
    };
  } catch {
    return null;
  }
}
