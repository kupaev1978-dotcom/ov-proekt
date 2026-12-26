/**
 * Справочные сопротивления теплопередаче ограждающих конструкций
 * и коэффициенты, используемые при расчёте теплопотерь.
 * Все значения справочные (status "needs_check").
 */

import type { EnvelopeKind } from "../core/heatLoss";

export interface EnvelopeKindData {
  kind: EnvelopeKind;
  label: string;
  /** Сопротивление теплопередаче по умолчанию, м²·К/Вт. */
  defaultR: number;
  status: "needs_check";
  source: string;
}

const SOURCE =
  "СП 50.13330.2024, п. 5.2 (формула 5.1, таблица 3 — R_о^тр по ГСОП); СП 60.13330.2020 (с изм. 1–3) — значения по умолчанию приняты как допущение и требуют сверки с проектом";

export const ENVELOPE_KINDS: EnvelopeKindData[] = [
  { kind: "wall", label: "Наружная стена", defaultR: 3.5, status: "needs_check", source: SOURCE },
  { kind: "window", label: "Светопрозрачная конструкция", defaultR: 0.6, status: "needs_check", source: SOURCE },
  { kind: "roof", label: "Покрытие / чердачное перекрытие", defaultR: 4.5, status: "needs_check", source: SOURCE },
  { kind: "floor", label: "Перекрытие над холодным подвалом / пол по грунту", defaultR: 2.5, status: "needs_check", source: SOURCE },
  { kind: "door", label: "Наружная дверь", defaultR: 0.4, status: "needs_check", source: SOURCE },
];

export function envelopeKindData(kind: EnvelopeKind): EnvelopeKindData {
  return ENVELOPE_KINDS.find((e) => e.kind === kind) ?? ENVELOPE_KINDS[0]!;
}

/**
 * Коэффициент n для элементов ограждений:
 * 1 — стены, окна, двери; для покрытий и полов может приниматься по методике.
 * Здесь допущение: n = 1 для всех элементов, пользователь может изменить в строке ограждения.
 */
export const DEFAULT_CORRECTION_N = 1;

/** Надбавка β на ориентацию и прочие потери, доля: по умолчанию 0. */
export const DEFAULT_ADDITION_BETA = 0;
