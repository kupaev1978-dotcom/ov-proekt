/**
 * Встроенный проверенный каталог балансировочных клапанов «Гранбаланс» КБЛ
 * серии 10 (новый дизайн) производства ООО «Торговый Дом АДЛ».
 *
 * Источник: официальный каталог АДЛ «Балансировочные клапаны» (ноябрь 2026):
 * статический (ручной) балансировочный клапан «Гранбаланс» КБЛ, серия 10,
 * DN15–50, PN 2,5 МПа, новый дизайн — технические характеристики, таблица
 * пропускной способности Kv по настройке (стр. 17–19 вкладки нового дизайна).
 */

import type { CatalogItem, CatalogRecord, ValveItem, ValveSettingPoint } from "./schema";

export const ADL_MANUFACTURER = "ООО «Торговый Дом АДЛ»";
export const ADL_VERIFIED_AT = "2026-12-26";

const SOURCE_URL = "https://adl.ru/files/156e1b5b-deb0-11e5-9f63-001f296a5bc2/KTA17_Balansirovochnie_clapani.pdf";
const SOURCE_TEXT =
  "Официальный каталог АДЛ «Балансировочные клапаны» (ноябрь 2026), раздел «Статический (ручной) балансировочный клапан «Гранбаланс» КБЛ, серия 10, DN15–50, PN 2,5 МПа, новый дизайн»";
const DOCUMENT_REVISION = "Каталог «Балансировочные клапаны», ноябрь 2026 (вкладка нового дизайна — октябрь 2026)";
const DATE = "2026-11-01";
const CREATED = "2026-12-26T00:00:00.000Z";

interface AdlValveDef {
  dn: number;
  kvs: number;
  massKg: number;
  settingCurve: ValveSettingPoint[];
}

const ADL_VALVES: AdlValveDef[] = [
  {
    dn: 15,
    kvs: 3.095,
    massKg: 0.34,
    settingCurve: [
      [2, 0.054], [3, 0.07], [4, 0.108], [5, 0.127], [6, 0.155], [7, 0.186], [8, 0.21], [9, 0.239],
      [10, 0.249], [15, 0.412], [20, 0.499], [25, 0.68], [30, 0.817], [35, 0.979], [40, 1.115], [45, 1.298],
      [50, 1.488], [55, 1.672], [60, 1.888], [65, 2.053], [70, 2.238], [75, 2.402], [80, 2.537], [85, 2.698],
      [90, 2.854], [95, 3.068], [100, 3.095],
    ].map(([setting, kvM3h]) => ({ setting: setting!, kvM3h: kvM3h! })),
  },
  {
    dn: 20,
    kvs: 5.527,
    massKg: 0.4,
    settingCurve: [
      [2, 0.04], [3, 0.043], [4, 0.051], [5, 0.085], [10, 0.381], [15, 0.688], [20, 0.97], [25, 1.244],
      [30, 1.587], [35, 1.935], [40, 2.185], [45, 2.419], [50, 2.859], [55, 3.122], [60, 3.372], [65, 3.683],
      [70, 3.927], [75, 4.251], [80, 4.679], [85, 5.01], [90, 5.231], [95, 5.432], [100, 5.527],
    ].map(([setting, kvM3h]) => ({ setting: setting!, kvM3h: kvM3h! })),
  },
  {
    dn: 25,
    kvs: 7.3,
    massKg: 0.52,
    settingCurve: [
      [1, 0.076], [2, 0.078], [3, 0.132], [4, 0.22], [5, 0.278], [6, 0.33], [10, 0.567], [15, 0.8],
      [20, 1.278], [25, 1.693], [30, 1.98], [35, 2.495], [40, 2.803], [45, 3.258], [50, 3.507], [55, 3.854],
      [60, 4.18], [65, 4.633], [70, 5.076], [75, 5.156], [80, 5.782], [85, 6.3], [90, 6.66], [95, 7.2],
      [100, 7.3],
    ].map(([setting, kvM3h]) => ({ setting: setting!, kvM3h: kvM3h! })),
  },
  {
    dn: 32,
    kvs: 9.36,
    massKg: 0.66,
    settingCurve: [
      [2, 0.1], [3, 0.12], [5, 0.18], [10, 0.53], [15, 0.88], [20, 1.22], [25, 1.76], [30, 2.01],
      [35, 2.63], [40, 3.24], [45, 3.6], [50, 4.32], [55, 4.68], [60, 5.04], [65, 5.76], [70, 6.12],
      [75, 6.48], [80, 7.2], [85, 7.56], [90, 8.28], [95, 8.64], [100, 9.36],
    ].map(([setting, kvM3h]) => ({ setting: setting!, kvM3h: kvM3h! })),
  },
  {
    dn: 40,
    kvs: 18.9,
    massKg: 1.042,
    settingCurve: [
      [1, 0.17], [2, 0.34], [3, 0.36], [4, 0.72], [5, 1.08], [6, 1.26], [10, 2.24], [15, 3.42],
      [20, 4.14], [25, 5.2], [30, 6.3], [35, 7.38], [40, 8.46], [45, 9.54], [50, 11], [55, 11.7],
      [60, 12.6], [65, 13.86], [70, 14.22], [75, 15.3], [80, 16.38], [85, 17.1], [90, 17.82], [95, 18.88],
      [100, 18.9],
    ].map(([setting, kvM3h]) => ({ setting: setting!, kvM3h: kvM3h! })),
  },
  {
    dn: 50,
    kvs: 28.1,
    massKg: 1.684,
    settingCurve: [
      [1, 0.36], [2, 0.603], [3, 0.72], [4, 0.9], [5, 1.26], [6, 1.62], [10, 2.16], [15, 3.6],
      [20, 5.04], [25, 6.38], [30, 7.38], [35, 8.82], [40, 10.26], [45, 10.98], [50, 12.6], [55, 14.22],
      [60, 16.02], [65, 17.82], [70, 18.9], [75, 20.16], [80, 21.78], [85, 23.58], [90, 25.38], [95, 27.18],
      [100, 28.1],
    ].map(([setting, kvM3h]) => ({ setting: setting!, kvM3h: kvM3h! })),
  },
];

function buildAdlValveItems(): ValveItem[] {
  return ADL_VALVES.map((v) => ({
    id: `adl-granbalance-kbl-${v.dn}`,
    kind: "valve",
    brand: "Гранбаланс",
    manufacturer: ADL_MANUFACTURER,
    model: `Гранбаланс КБЛ DN${v.dn}`,
    name: `Клапан балансировочный статический (ручной) «Гранбаланс» КБЛ серии 10, DN${v.dn}`,
    source: SOURCE_TEXT,
    sourceUrl: SOURCE_URL,
    documentRevision: DOCUMENT_REVISION,
    date: DATE,
    verifiedAt: ADL_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    valveType: "balancingValve",
    diameterMm: v.dn,
    kvM3h: v.kvs,
    settingCurve: v.settingCurve.map((p) => ({ ...p })),
    settingUnit: "%",
    actuator: "Ручной привод (рукоятка)",
    notes:
      `Статический ручной балансировочный клапан «Гранбаланс» КБЛ серии 10 (новый дизайн), DN${v.dn}, PN 25 бар, рабочая температура −20…+120 °C, присоединение муфтовое (резьба по ГОСТ 6357-81), масса ${v.massKg} кг. ` +
      `Kvs = ${v.kvs} м³/ч; в каталоге приведена таблица Kv по настройке 2…100 % (${v.settingCurve.length} точек). Производитель — ООО «Торговый Дом АДЛ» (Россия).`,
  }));
}

function buildAdlValvesCatalog(): CatalogRecord {
  const items: CatalogItem[] = buildAdlValveItems();
  return {
    id: "adl-valves-granbalance-kbl",
    name: "Клапаны балансировочные «Гранбаланс» КБЛ (АДЛ)",
    kind: "valves",
    manufacturer: ADL_MANUFACTURER,
    source: SOURCE_TEXT,
    sourceUrl: SOURCE_URL,
    date: DATE,
    version: "Каталог «Балансировочные клапаны», ноябрь 2026 (вкладка нового дизайна — октябрь 2026)",
    verifiedAt: ADL_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

/** Проверенные встроенные каталоги АДЛ. */
export const ADL_CATALOGS: CatalogRecord[] = [buildAdlValvesCatalog()];
