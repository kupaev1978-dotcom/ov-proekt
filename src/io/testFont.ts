/** Загрузка встроенного шрифта DejaVu Sans из public/fonts для тестов PDF (только Node). */

import { readFileSync } from "node:fs";

let cached: Uint8Array | null = null;

export function loadTestFontBytes(): Uint8Array {
  if (cached) return cached;
  const url = new URL("../../public/fonts/DejaVuSans.ttf", import.meta.url);
  cached = new Uint8Array(readFileSync(decodeURIComponent(url.pathname)));
  return cached;
}
