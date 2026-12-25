/**
 * Нормативное значение — это не просто число, а число с происхождением.
 * Нет источника — нет значения в расчёте.
 */

export interface NormativeValue<T = number> {
  value: T;
  unit: string;
  document: string;
  edition: string;
  clause: string;
  /** verified — сверено с первоисточником; needs_check — требует сверки. */
  status: "verified" | "needs_check";
  source: string;
  date: string;
  comment?: string;
}

export function needsCheck<T>(v: NormativeValue<T>): boolean {
  return v.status === "needs_check";
}

/** Текстовая ссылка для отчёта: "СП 60.13330.2020, п. 7.4.1 (требует сверки)". */
export function refText(v: NormativeValue<unknown>): string {
  const base = `${v.document}, ${v.clause}`;
  return v.status === "needs_check" ? `${base} (требует сверки)` : base;
}
