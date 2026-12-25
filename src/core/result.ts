/**
 * Единый контракт результата расчёта.
 * Любая расчётная функция ядра возвращает CalcResult<T>:
 * значение в СИ + шаги (формула, подстановка, результат, единица) +
 * нормативные ссылки + предупреждения/ошибки + область применимости + версия ядра.
 */

export const ENGINE_VERSION = "0.1.0";

export interface CalcStep {
  /** Формула в текстовом виде, например "L = n · V". */
  formula: string;
  /** Подстановка значений, например "2 · 120". */
  substitution: string;
  /** Результат в русском формате. */
  result: string;
  /** Единица измерения результата. */
  unit: string;
  /** Необязательное пояснение. */
  note?: string;
}

export interface NormativeRef {
  /** Документ, например "СП 60.13330.2020". */
  document: string;
  /** Редакция/статус. */
  edition: string;
  /** Пункт, таблица или приложение. */
  clause: string;
  /** Проверено ли значение по первоисточнику. */
  status: "verified" | "needs_check";
}

export interface CalcWarning {
  code: string;
  message: string;
}

export interface CalcError {
  code: string;
  message: string;
}

export interface CalcResult<T> {
  ok: boolean;
  value: T | null;
  unit: string;
  steps: CalcStep[];
  refs: NormativeRef[];
  warnings: CalcWarning[];
  errors: CalcError[];
  /** Область применимости методики (текстом). */
  applicability: string[];
  engineVersion: string;
}

export function success<T>(
  value: T,
  unit: string,
  steps: CalcStep[],
  opts: Partial<Pick<CalcResult<T>, "refs" | "warnings" | "applicability">> = {},
): CalcResult<T> {
  return {
    ok: true,
    value,
    unit,
    steps,
    refs: opts.refs ?? [],
    warnings: opts.warnings ?? [],
    errors: [],
    applicability: opts.applicability ?? [],
    engineVersion: ENGINE_VERSION,
  };
}

export function failure<T>(
  code: string,
  message: string,
  unit = "",
  steps: CalcStep[] = [],
): CalcResult<T> {
  return {
    ok: false,
    value: null,
    unit,
    steps,
    refs: [],
    warnings: [],
    errors: [{ code, message }],
    applicability: [],
    engineVersion: ENGINE_VERSION,
  };
}

/** Проверка конечности числа: NaN/Infinity не должны попадать в результат. */
export function isFiniteNumber(x: number): boolean {
  return typeof x === "number" && Number.isFinite(x);
}
