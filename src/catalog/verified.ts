/**
 * Встроенные проверенные каталоги реальных производителей.
 * Хранятся отдельно от демонстрационных (demo.ts): демонстрационные позиции
 * синтетические и не смешиваются с проверенными каталожными данными.
 *
 * Каждый каталог обязан иметь паспорт источника: производителя, ссылку на
 * официальный источник, ревизию или дату документа, дату и статус проверки,
 * а также контрольную сумму позиций (считается по items).
 *
 * Наполнение: каталоги Вентиляционного завода «Интех» (intech.ts),
 * МОВЕН (moven.ts), ВЕЗА (veza.ts), Арктос (arktos.ts),
 * Премиум Фильтр (premiumFilter.ts), АДЛ (adl.ts) и ДЖИЛЕКС (jeelex.ts).
 */

import type { CatalogRecord } from "./schema";
import { withCatalogChecksum } from "./checksum";
import { INTECH_CATALOGS } from "./intech";
import { MOVEN_CATALOGS } from "./moven";
import { VEZA_CATALOGS } from "./veza";
import { ARKTOS_CATALOGS } from "./arktos";
import { PREMIUM_FILTER_CATALOGS } from "./premiumFilter";
import { ADL_CATALOGS } from "./adl";
import { JEELEX_CATALOGS } from "./jeelex";

/** Исходные проверенные каталоги (наполняются по официальным каталогам производителей). */
const VERIFIED_CATALOGS_RAW: CatalogRecord[] = [
  ...INTECH_CATALOGS,
  ...MOVEN_CATALOGS,
  ...VEZA_CATALOGS,
  ...ARKTOS_CATALOGS,
  ...PREMIUM_FILTER_CATALOGS,
  ...ADL_CATALOGS,
  ...JEELEX_CATALOGS,
];

/** Проверенные встроенные каталоги с проставленной контрольной суммой позиций. */
export const VERIFIED_CATALOGS: CatalogRecord[] = VERIFIED_CATALOGS_RAW.map((c) => withCatalogChecksum(c));

/** Все встроенные каталоги: сначала проверенные, затем демонстрационные. */
export function builtinCatalogs(demoCatalogs: CatalogRecord[]): CatalogRecord[] {
  return [...VERIFIED_CATALOGS, ...demoCatalogs].map((c) => withCatalogChecksum(c));
}
