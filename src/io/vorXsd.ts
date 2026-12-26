/** Загрузка официальной XSD-схемы Минстроя QuantityTakeoff-3_01.xsd для проверки ВОР. */

export const VOR_SCHEMA_FILE_NAME = "QuantityTakeoff-3_01.xsd";
export const VOR_SCHEMA_VERSION = "3.01";
export const VOR_SCHEMA_ACTIVE_UNTIL = "23.03.2027";

let cachedSchema: string | null = null;

export async function loadVorSchemaText(): Promise<string> {
  if (cachedSchema) return cachedSchema;
  if (typeof document === "undefined") throw new Error("XSD-схема ВОР доступна только в браузере.");
  const url = new URL(`schemas/${VOR_SCHEMA_FILE_NAME}`, document.baseURI).toString();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Не удалось загрузить XSD-схему ВОР (код ${res.status}).`);
  const text = await res.text();
  if (!text.includes("QuantityTakeoff") && !text.includes('version="3.01"')) {
    throw new Error("Загруженный файл не похож на XSD-схему QuantityTakeoff-3_01.");
  }
  cachedSchema = text;
  return text;
}

export function resetVorSchemaCache(): void {
  cachedSchema = null;
}
