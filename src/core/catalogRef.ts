/** Ссылка на каталог и его версию, сохраняемая вместе с подбором оборудования. */

export type CatalogVerificationStatus = "verified" | "needs_check";

export const CATALOG_VERIFICATION_LABELS: Record<CatalogVerificationStatus, string> = {
  verified: "проверено",
  needs_check: "требует сверки",
};

export function catalogVerificationLabel(status: CatalogVerificationStatus | undefined): string {
  return status ? CATALOG_VERIFICATION_LABELS[status] : "не проверено";
}

export interface CatalogRef {
  id: string;
  name: string;
  /** Производитель каталога. */
  manufacturer?: string;
  version?: string;
  date: string;
  source: string;
  /** Ссылка на официальный источник (каталог, сайт или документ производителя). */
  sourceUrl?: string;
  /** Дата проверки каталога. */
  verifiedAt?: string;
  /** Статус проверки каталога. */
  verificationStatus?: CatalogVerificationStatus;
  checksum?: string;
  demo?: boolean;
}

/** Поля паспорта источника позиции каталога (кандидата подбора). */
export interface CatalogItemMeta {
  /** Производитель позиции. */
  manufacturer?: string;
  /** Ссылка на официальный источник. */
  sourceUrl?: string;
  /** Ревизия документа-источника. */
  documentRevision?: string;
  /** Дата проверки позиции. */
  verifiedAt?: string;
  /** Статус проверки позиции. */
  verificationStatus?: CatalogVerificationStatus;
}

/** Поля паспорта источника, которые есть у позиции каталога, кандидата или каталога. */
export interface CatalogSourceInfo extends CatalogItemMeta {
  catalogName?: string;
  name?: string;
  brand?: string;
  source?: string;
  version?: string;
  date?: string;
  demo?: boolean;
  checksum?: string;
  catalogRef?: CatalogRef;
}

/** Производитель позиции: из паспорта каталога, позиции или бренда. */
export function catalogManufacturer(info: CatalogSourceInfo): string {
  return info.catalogRef?.manufacturer ?? info.manufacturer ?? info.brand ?? "—";
}

/**
 * Строка паспорта источника для подбора, спецификации и отчёта:
 * производитель, каталог, источник и ссылка, ревизия/дата документа, статус и дата проверки, демо, к/с.
 */
export function catalogSourceText(info: CatalogSourceInfo): string {
  const ref = info.catalogRef;
  const manufacturer = catalogManufacturer(info);
  const name = ref?.name ?? info.catalogName ?? info.name ?? "каталог";
  const source = ref?.source ?? info.source ?? "источник не указан";
  const url = ref?.sourceUrl ?? info.sourceUrl;
  const revision = ref?.version ?? info.documentRevision ?? info.version;
  const date = ref?.date ?? info.date;
  const status = ref?.verificationStatus ?? info.verificationStatus;
  const verifiedAt = ref?.verifiedAt ?? info.verifiedAt;
  const demo = ref?.demo ?? info.demo;
  const checksum = ref?.checksum ?? info.checksum;
  const parts: string[] = [];
  if (manufacturer && manufacturer !== "—") parts.push(manufacturer);
  parts.push(name);
  parts.push(`источник: ${source}${url ? ` (${url})` : ""}`);
  if (revision || date) parts.push(`ревизия/дата: ${[revision, date].filter(Boolean).join(", ")}`);
  if (status) parts.push(`${catalogVerificationLabel(status)}${verifiedAt ? ` (${verifiedAt})` : ""}`);
  if (demo) parts.push("демо");
  if (checksum) parts.push(`к/с ${checksum}`);
  return parts.join("; ");
}

export function catalogRefText(ref: CatalogRef | undefined, fallback?: Omit<CatalogSourceInfo, "catalogRef">): string {
  return catalogSourceText({ ...(fallback ?? {}), catalogRef: ref });
}
