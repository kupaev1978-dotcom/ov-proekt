/** Загрузка официальных XSD-схем ВОР Минстроя: 3.01 (до 23.03.2027) и 5.01 (с 23.03.2027). */

export type VorSchemaVersion = "3.01" | "5.01";

export const VOR_SCHEMA_FILE_NAME = "QuantityTakeoff-3_01.xsd";
export const VOR_SCHEMA_VERSION: VorSchemaVersion = "3.01";
export const VOR_SCHEMA_501_FILE_NAME = "QuantityTakeoff-5_01.xsd";
export const VOR_SCHEMA_501_VERSION: VorSchemaVersion = "5.01";
export const VOR_SCHEMA_ACTIVE_UNTIL = "23.03.2027";
/** Дата, с которой автоматически применяется схема 5.01 (локальная дата). */
export const VOR_SCHEMA_501_EFFECTIVE_DATE = "2027-03-23";

export interface VorSchemaBundle {
  version: VorSchemaVersion;
  fileName: string;
  /** Тексты XSD: первая — основная схема, остальные — импортируемые типы. */
  texts: string[];
}

const FILES_301 = ["schemas/QuantityTakeoff-3_01.xsd"];
const FILES_501 = [
  "schemas/vor-5.01/QuantityTakeoff-5_01.xsd",
  "schemas/vor-5.01/types/BaseDocument.xsd",
  "schemas/vor-5.01/types/CommonTypes.xsd",
  "schemas/vor-5.01/types/DomainTypes.xsd",
  "schemas/vor-5.01/types/BaseTypes.xsd",
];

const cache = new Map<VorSchemaVersion, VorSchemaBundle>();

/** Действующая версия схемы ВОР на дату: 3.01 до 23.03.2027, 5.01 с 23.03.2027. */
export function resolveVorSchemaVersion(now: Date = new Date()): VorSchemaVersion {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}` >= VOR_SCHEMA_501_EFFECTIVE_DATE ? "5.01" : "3.01";
}

export async function loadVorSchemaBundle(version?: VorSchemaVersion): Promise<VorSchemaBundle> {
  const v = version ?? resolveVorSchemaVersion();
  const cached = cache.get(v);
  if (cached) return cached;
  if (typeof document === "undefined") throw new Error("XSD-схема ВОР доступна только в браузере.");
  const files = v === "5.01" ? FILES_501 : FILES_301;
  const texts: string[] = [];
  for (const rel of files) {
    const url = new URL(rel, document.baseURI).toString();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Не удалось загрузить XSD-схему ВОР ${rel} (код ${res.status}).`);
    texts.push(await res.text());
  }
  if (!texts[0]?.includes(`version="${v}"`)) {
    throw new Error(`Загруженный файл не похож на XSD-схему QuantityTakeoff версии ${v}.`);
  }
  const bundle: VorSchemaBundle = {
    version: v,
    fileName: v === "5.01" ? VOR_SCHEMA_501_FILE_NAME : VOR_SCHEMA_FILE_NAME,
    texts,
  };
  cache.set(v, bundle);
  return bundle;
}

export async function loadVorSchemaText(): Promise<string> {
  return (await loadVorSchemaBundle("3.01")).texts[0]!;
}

export function resetVorSchemaCache(): void {
  cache.clear();
}
