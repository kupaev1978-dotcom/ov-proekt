/** Ссылка на каталог и его версию, сохраняемая вместе с подбором оборудования. */

export interface CatalogRef {
  id: string;
  name: string;
  version?: string;
  date: string;
  source: string;
  checksum?: string;
  demo?: boolean;
}

export function catalogRefText(ref: CatalogRef | undefined, fallback?: { name?: string; source?: string; date?: string; demo?: boolean }): string {
  if (ref) {
    return `${ref.name}${ref.version ? ` v${ref.version}` : ""}${ref.checksum ? ` (${ref.checksum})` : ""} / ${ref.source} / ${ref.date}${ref.demo ? " (демо)" : ""}`;
  }
  return `${fallback?.name ?? "каталог"} / ${fallback?.source ?? "источник"} / ${fallback?.date ?? "дата"}${fallback?.demo ? " (демо)" : ""}`;
}
