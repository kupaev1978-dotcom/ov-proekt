/**
 * Встроенный проверенный каталог вентиляционных решёток завода «Арктос».
 *
 * Источник: официальный каталог «Воздухораспределители. Издание 10», раздел 01
 * «Вентиляционные решётки», п. 01.1.1 (конструкция, материал) и таблица
 * подбора 01.1.5 «Данные для подбора решеток АМН, АМР (α1=0°), АДН, АДР
 * (α1=α2=0°) при подаче или удалении воздуха в помещениях».
 *
 * Для каждой позиции взята номинальная точка LwA = 35 дБ(А): расход L0 и
 * потери давления ΔPп по таблице; площадь живого сечения Fжс = Kжс·F0
 * (Kжс = 0,80 для АМН, 0,63 для АДН, стр. 01.1.4); допустимая скорость принята
 * равной скорости в живом сечении в этой номинальной точке. Дальнобойность в
 * таблице приведена для нескольких значений Vx и в схему каталога не переносилась.
 */

import type { CatalogItem, CatalogRecord, GrilleItem, GrilleType } from "./schema";

export const ARKTOS_MANUFACTURER = "Завод «Арктос» (Санкт-Петербург)";
export const ARKTOS_VERIFIED_AT = "2026-12-26";

const SOURCE_URL = "https://arktoscomfort.ru/wp-content/catalog-VR/3-ventilyacionnye-reshetki.pdf";
const SOURCE_TEXT =
  "Официальный каталог завода «Арктос» «Воздухораспределители. Издание 10», раздел 01 «Вентиляционные решётки», пп. 01.1.1 и 01.1.5";
const DOCUMENT_REVISION = "Воздухораспределители. Издание 10 (файл на arktoscomfort.ru от 2023-03-31)";
const DATE = "2023-03-31";
const CREATED = "2026-12-26T00:00:00.000Z";

/** Kжс = Fжс/F0 при α1 = α2 = 0° (каталог, стр. 01.1.4). */
const FREE_AREA_RATIO_AMN = 0.8;
const FREE_AREA_RATIO_ADN = 0.63;
const NOISE_DBA = 35;

interface GrilleSizeDef {
  widthMm: number;
  heightMm: number;
  /** F0, м² по таблице 01.1.5. */
  f0M2: number;
  /** Номинальный расход L0 при LwA = 35 дБ(А), м³/ч. */
  ratedFlowM3h: number;
  /** Потери давления ΔPп при LwA = 35 дБ(А), Па. */
  pressureDropPa: number;
}

const GRILLE_SIZES: GrilleSizeDef[] = [
  { widthMm: 200, heightMm: 100, f0M2: 0.018, ratedFlowM3h: 280, pressureDropPa: 16 },
  { widthMm: 300, heightMm: 100, f0M2: 0.027, ratedFlowM3h: 390, pressureDropPa: 14 },
  { widthMm: 400, heightMm: 100, f0M2: 0.036, ratedFlowM3h: 500, pressureDropPa: 13 },
  { widthMm: 500, heightMm: 100, f0M2: 0.045, ratedFlowM3h: 600, pressureDropPa: 12 },
  { widthMm: 600, heightMm: 100, f0M2: 0.054, ratedFlowM3h: 690, pressureDropPa: 11 },
  { widthMm: 150, heightMm: 150, f0M2: 0.02, ratedFlowM3h: 310, pressureDropPa: 16 },
  { widthMm: 300, heightMm: 150, f0M2: 0.041, ratedFlowM3h: 560, pressureDropPa: 12 },
  { widthMm: 400, heightMm: 150, f0M2: 0.055, ratedFlowM3h: 700, pressureDropPa: 10 },
  { widthMm: 500, heightMm: 150, f0M2: 0.07, ratedFlowM3h: 840, pressureDropPa: 9 },
  { widthMm: 600, heightMm: 150, f0M2: 0.084, ratedFlowM3h: 980, pressureDropPa: 9 },
  { widthMm: 700, heightMm: 150, f0M2: 0.098, ratedFlowM3h: 1110, pressureDropPa: 8 },
  { widthMm: 800, heightMm: 150, f0M2: 0.112, ratedFlowM3h: 1240, pressureDropPa: 8 },
  { widthMm: 500, heightMm: 200, f0M2: 0.093, ratedFlowM3h: 1080, pressureDropPa: 9 },
  { widthMm: 600, heightMm: 200, f0M2: 0.112, ratedFlowM3h: 1250, pressureDropPa: 8 },
  { widthMm: 700, heightMm: 200, f0M2: 0.131, ratedFlowM3h: 1410, pressureDropPa: 8 },
  { widthMm: 800, heightMm: 200, f0M2: 0.15, ratedFlowM3h: 1570, pressureDropPa: 7 },
  { widthMm: 1000, heightMm: 200, f0M2: 0.188, ratedFlowM3h: 1880, pressureDropPa: 6 },
  { widthMm: 300, heightMm: 300, f0M2: 0.084, ratedFlowM3h: 990, pressureDropPa: 9 },
  { widthMm: 400, heightMm: 300, f0M2: 0.113, ratedFlowM3h: 1250, pressureDropPa: 8 },
  { widthMm: 500, heightMm: 300, f0M2: 0.142, ratedFlowM3h: 1500, pressureDropPa: 7 },
  { widthMm: 600, heightMm: 300, f0M2: 0.171, ratedFlowM3h: 1740, pressureDropPa: 7 },
  { widthMm: 700, heightMm: 300, f0M2: 0.2, ratedFlowM3h: 1970, pressureDropPa: 6 },
  { widthMm: 800, heightMm: 300, f0M2: 0.229, ratedFlowM3h: 2190, pressureDropPa: 6 },
  { widthMm: 1000, heightMm: 300, f0M2: 0.287, ratedFlowM3h: 2620, pressureDropPa: 5 },
];

function buildGrilleItem(def: GrilleSizeDef, kind: "amn" | "adn"): GrilleItem {
  const isSupply = kind === "amn";
  const grilleType: GrilleType = isSupply ? "supplyGrille" : "exhaustGrille";
  const modelCode = isSupply ? "АМН" : "АДН";
  const ratio = isSupply ? FREE_AREA_RATIO_AMN : FREE_AREA_RATIO_ADN;
  const freeAreaM2 = Math.round(def.f0M2 * ratio * 10000) / 10000;
  const maxVelocityMs = def.ratedFlowM3h / 3600 / freeAreaM2;
  const notes =
    `Решётка ${modelCode} ${def.widthMm}×${def.heightMm} мм, алюминий, порошковая окраска RAL 9016 (стр. 01.1.1). ` +
    `По таблице 01.1.5 (α1 = α2 = 0°, LwA = 35 дБ(А)): F0 = ${def.f0M2} м², L0 = ${def.ratedFlowM3h} м³/ч, ΔPп = ${def.pressureDropPa} Па; живое сечение Fжс = Kжс·F0 = ${ratio}·${def.f0M2} = ${freeAreaM2} м². ` +
    `Допустимая скорость принята равной скорости в живом сечении в номинальной точке (${maxVelocityMs.toFixed(2)} м/с); дальнобойность в таблице приведена для Vx = 0,2/0,5/0,75 м/с и в схему каталога не переносилась — нет данных.`;
  return {
    id: `arktos-${kind}-${def.widthMm}x${def.heightMm}`,
    kind: "grille",
    brand: "Арктос",
    manufacturer: ARKTOS_MANUFACTURER,
    model: `${modelCode} ${def.widthMm}×${def.heightMm}`,
    name: `Решётка вентиляционная ${isSupply ? "приточная" : "вытяжная"} ${modelCode} ${def.widthMm}×${def.heightMm}`,
    source: SOURCE_TEXT,
    sourceUrl: SOURCE_URL,
    documentRevision: DOCUMENT_REVISION,
    date: DATE,
    verifiedAt: ARKTOS_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    grilleType,
    widthMm: def.widthMm,
    heightMm: def.heightMm,
    freeAreaM2,
    ratedFlowM3h: def.ratedFlowM3h,
    pressureDropPa: def.pressureDropPa,
    maxVelocityMs,
    noiseDba: NOISE_DBA,
    material: "Алюминий, порошковая окраска RAL 9016",
    notes,
  };
}

function buildArktosGrillesCatalog(): CatalogRecord {
  const items: CatalogItem[] = [];
  for (const def of GRILLE_SIZES) {
    items.push(buildGrilleItem(def, "amn"), buildGrilleItem(def, "adn"));
  }
  return {
    id: "arktos-grilles-amn-adn",
    name: "Решётки вентиляционные АМН и АДН (Арктос)",
    kind: "grilles",
    manufacturer: ARKTOS_MANUFACTURER,
    source: SOURCE_TEXT,
    sourceUrl: SOURCE_URL,
    date: DATE,
    version: "Воздухораспределители. Издание 10 (файл на arktoscomfort.ru от 2023-03-31)",
    verifiedAt: ARKTOS_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

/** Проверенные встроенные каталоги Арктос. */
export const ARKTOS_CATALOGS: CatalogRecord[] = [buildArktosGrillesCatalog()];
