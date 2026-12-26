/** Контрольная сумма позиций каталога (FNV-1a) для привязки подборов к версии каталога. */

export function catalogItemsChecksum(items: unknown): string {
  const text = JSON.stringify(items);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
