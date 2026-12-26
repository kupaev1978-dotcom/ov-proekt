/** Загрузка ICC-профиля sRGB из public/icc для тестов PDF/A (только Node). */

import { readFileSync } from "node:fs";

let cached: Uint8Array | null = null;

export function loadTestIccProfileBytes(): Uint8Array {
  if (cached) return cached;
  const url = new URL("../../public/icc/sRGB2014.icc", import.meta.url);
  cached = new Uint8Array(readFileSync(decodeURIComponent(url.pathname)));
  return cached;
}
