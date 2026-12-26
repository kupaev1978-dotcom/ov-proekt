/** Загрузка XSD-схемы ВОР из public/schemas для тестов (только Node). */

import { readFileSync } from "node:fs";

let cached: string | null = null;

export function loadTestVorSchemaText(): string {
  if (cached) return cached;
  const url = new URL("../../public/schemas/QuantityTakeoff-3_01.xsd", import.meta.url);
  cached = new TextDecoder("utf-8").decode(readFileSync(decodeURIComponent(url.pathname)));
  return cached;
}
