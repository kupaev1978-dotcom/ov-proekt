/** Загрузка XSD-схем ВОР из public/schemas для тестов (только Node). */

import { readFileSync } from "node:fs";
import type { VorSchemaBundle, VorSchemaVersion } from "./vorXsd";

const cache = new Map<VorSchemaVersion, VorSchemaBundle>();

function readPublic(rel: string): string {
  const url = new URL(`../../public/${rel}`, import.meta.url);
  return new TextDecoder("utf-8").decode(readFileSync(decodeURIComponent(url.pathname)));
}

const FILES_301 = ["schemas/QuantityTakeoff-3_01.xsd"];
const FILES_501 = [
  "schemas/vor-5.01/QuantityTakeoff-5_01.xsd",
  "schemas/vor-5.01/types/BaseDocument.xsd",
  "schemas/vor-5.01/types/CommonTypes.xsd",
  "schemas/vor-5.01/types/DomainTypes.xsd",
  "schemas/vor-5.01/types/BaseTypes.xsd",
];

export function loadTestVorSchemaBundle(version: VorSchemaVersion = "3.01"): VorSchemaBundle {
  const cached = cache.get(version);
  if (cached) return cached;
  const files = version === "5.01" ? FILES_501 : FILES_301;
  const bundle: VorSchemaBundle = {
    version,
    fileName: version === "5.01" ? "QuantityTakeoff-5_01.xsd" : "QuantityTakeoff-3_01.xsd",
    texts: files.map(readPublic),
  };
  cache.set(version, bundle);
  return bundle;
}

export function loadTestVorSchemaText(version: VorSchemaVersion = "3.01"): string {
  return loadTestVorSchemaBundle(version).texts[0]!;
}
