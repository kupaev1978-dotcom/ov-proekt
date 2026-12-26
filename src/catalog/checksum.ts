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

/** Проставить встроенному набору контрольную сумму позиций (если её ещё нет). */
export function withCatalogChecksum<T extends { items: unknown; checksum?: string }>(catalog: T): T & { checksum: string } {
  return { ...catalog, checksum: catalog.checksum ?? catalogItemsChecksum(catalog.items) };
}
