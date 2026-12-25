/**
 * Слой единиц: внутри ядра — СИ, на границе — русский формат и инженерные единицы.
 */

export const SECONDS_PER_HOUR = 3600;
export const PA_PER_KPA = 1000;
export const W_PER_KW = 1000;

/** Формат числа в русском стиле (запятая как разделитель). */
export function formatRu(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(digits));
  return new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: digits,
    useGrouping: true,
  }).format(rounded);
}

/** Парсер русского/инженерного числа: "1 234,56" → 1234.56. */
export function parseRu(input: string): number | null {
  const cleaned = input
    .replace(/\s|\u00a0/g, "")
    .replace(",", ".")
    .replace(/[^\d.+\-eE]/g, "");
  if (cleaned === "" || cleaned === "." || cleaned === "-") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** м³/ч → м³/с */
export function m3hToM3s(v: number): number {
  return v / SECONDS_PER_HOUR;
}

/** м³/с → м³/ч */
export function m3sToM3h(v: number): number {
  return v * SECONDS_PER_HOUR;
}

/** г/кг → кг/кг */
export function gKgToKgKg(v: number): number {
  return v / 1000;
}

/** кг/кг → г/кг */
export function kgKgToGKg(v: number): number {
  return v * 1000;
}

/** мг/ч → кг/с */
export function mgPerHourToKgPerS(v: number): number {
  return v / (1e6 * SECONDS_PER_HOUR);
}

/** Па → кПа */
export function paToKpa(v: number): number {
  return v / PA_PER_KPA;
}

/** Вт → кВт */
export function wToKw(v: number): number {
  return v / W_PER_KW;
}
