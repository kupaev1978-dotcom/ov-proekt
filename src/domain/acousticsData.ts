/**
 * Сохранённые расчёты акустики (фаза 10): значения по умолчанию и разбор.
 * Не зависит от Dexie — используется в отчётах и тестах.
 */

import type {
  AcousticExtraSource,
  AcousticInput,
  AcousticNetworkSection,
  AcousticResult,
  AcousticTerminalKind,
  SilencerCandidateResult,
} from "../core/acoustics";
import type { RoomFinishRow } from "../core/roomAcoustics";
import type { CalculationRow, DuctNetworkRow, RoomRow } from "../db/db";
import { ACOUSTICS_DEFAULTS } from "../norms/acoustics";
import { DEFAULT_ROOM_FINISH_ID, estimatedRoomSurfaceM2, getRoomFinishPreset } from "../norms/roomFinishes";
import { calcNetwork } from "./ductNetwork";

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

/** Строка отделки помещения по умолчанию для выбранного объёма. */
export function defaultRoomFinishRow(areaM2 = 0, presetId: string = DEFAULT_ROOM_FINISH_ID): RoomFinishRow {
  const preset = getRoomFinishPreset(presetId);
  return {
    name: preset.label,
    presetId: preset.id,
    areaM2: areaM2 > 0 ? areaM2 : 0,
    absorption: preset.absorption.slice(),
  };
}

/** Ориентировочная площадь внутренних поверхностей помещения по объёму, м². */
export function defaultRoomFinishArea(volumeM3: number): number {
  return estimatedRoomSurfaceM2(volumeM3);
}

/** Новый дополнительный источник шума (без паспортного спектра — по справочной форме). */
export function defaultExtraSource(): AcousticExtraSource {
  return {
    id: crypto.randomUUID(),
    label: "Дополнительный источник",
    sourceDba: 75,
  };
}

/**
 * Преобразовать сохранённую сеть воздуховодов в участки для распространения шума:
 * эквивалентный диаметр берётся из расчёта сети, выпуски определяются по концам ветвей
 * и fittings (решётка, диффузор, прочее оборудование).
 */
export function buildAcousticNetworkSections(network: DuctNetworkRow, rooms: RoomRow[]): AcousticNetworkSection[] {
  let resultById = new Map<string, ReturnType<typeof calcNetwork>["sections"][number]>();
  try {
    const calc = calcNetwork(network);
    resultById = new Map(calc.sections.map((r) => [r.section.id, r]));
  } catch {
    resultById = new Map();
  }
  const childCount = new Map<string, number>();
  for (const s of network.sections) {
    if (s.parentId) childCount.set(s.parentId, (childCount.get(s.parentId) ?? 0) + 1);
  }
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  return network.sections.map((s) => {
    let eqD = 315;
    const r = resultById.get(s.id);
    if (r) {
      if (r.size.diameterMm !== undefined && r.size.diameterMm > 0) {
        eqD = r.size.diameterMm;
      } else if (r.size.widthMm && r.size.heightMm) {
        eqD = (2 * r.size.widthMm * r.size.heightMm) / (r.size.widthMm + r.size.heightMm);
      }
    } else if (s.diameterMm && s.diameterMm > 0) {
      eqD = s.diameterMm;
    } else if (s.widthMm && s.heightMm) {
      eqD = (2 * s.widthMm * s.heightMm) / (s.widthMm + s.heightMm);
    }
    const leaf = (childCount.get(s.id) ?? 0) === 0;
    const hasGrille = s.fittings.some((f) => f.id === "supplyGrille" || f.id === "exhaustGrille");
    const hasDiffuser = s.fittings.some((f) => f.id === "diffuser");
    let terminalKind: AcousticTerminalKind | undefined;
    let terminalLabel: string | undefined;
    if (leaf || s.roomId) {
      if (hasDiffuser) {
        terminalKind = "diffuser";
        terminalLabel = `Диффузор ${network.systemCode}`;
      } else if (hasGrille) {
        terminalKind = "grille";
        terminalLabel = `Решётка ${network.systemCode}`;
      } else if (leaf) {
        terminalKind = "equipment";
        terminalLabel = `Оборудование/выпуск ${network.systemCode}`;
      }
    }
    const room = s.roomId ? roomById.get(s.roomId) : undefined;
    return {
      id: s.id,
      name: s.name,
      parentId: s.parentId,
      lengthM: s.lengthM,
      equivalentDiameterMm: Math.max(1, Math.round(eqD)),
      roomId: s.roomId,
      roomLabel: room ? `${room.number} · ${room.name}` : undefined,
      terminalKind,
      terminalLabel,
    };
  });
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
