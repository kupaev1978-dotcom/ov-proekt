/**
 * Встроенный проверенный каталог шумоглушителей ООО «ВЕЗА».
 *
 * Источник: официальный каталог ВЕЗА «Вентиляторы радиальные ВРАН, ВРАВ»
 * (ред. от 05.11.2025), раздел «Дополнительная комплектация. Шумоглушитель с
 * акустической кассетой ШУМ-АК», стр. 88–90 (габариты, массы, площади живого
 * сечения, коэффициенты местного сопротивления и снижение шума по октавам
 * 63…8000 Гц).
 */

import type { CatalogItem, CatalogRecord, SilencerItem } from "./schema";

export const VEZA_MANUFACTURER = "ООО «ВЕЗА»";
export const VEZA_VERIFIED_AT = "2026-12-26";

const SOURCE_URL = "https://www.veza.ru/api/v1/storage/get-file/Каталоги/ВЕЗА_ВРАН_2025_ноябрь.pdf";
const SOURCE_TEXT =
  "Официальный каталог ВЕЗА «Вентиляторы радиальные ВРАН, ВРАВ» (ред. от 05.11.2025), раздел «Дополнительная комплектация. Шумоглушитель с акустической кассетой ШУМ-АК», стр. 88–90";
const DATE = "2025-11-05";
const CREATED = "2026-12-26T00:00:00.000Z";

const OCTAVE_BANDS = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
const A_WEIGHTING_DB = [-26.2, -16.1, -8.6, -3.2, 0, 1.2, 1.0, -1.1];
/** Справочная форма октавного спектра вентилятора (принятое допущение). */
const REFERENCE_FAN_SPECTRUM_DB = [-9, -6, -4, -3, -3, -5, -8, -12];

interface SilencerSizeDef {
  size: string;
  dMm: number;
  d1Mm: number;
  d2Mm: number;
  dakMm: number;
  freeAreaM2: number;
  /** Масса и ξ по длинам корпуса L, мм. */
  lengths: {
    lengthMm: number;
    massKg: number;
    xi: number;
    insertionLossDb: number[];
  }[];
}

const SILENCER_SIZES: SilencerSizeDef[] = [
  {
    size: "031",
    dMm: 315,
    d1Mm: 345,
    d2Mm: 515,
    dakMm: 158,
    freeAreaM2: 0.06,
    lengths: [
      { lengthMm: 685, massKg: 22.1, xi: 0.81, insertionLossDb: [2, 5, 10, 21, 30, 34, 25, 17] },
      { lengthMm: 935, massKg: 28.3, xi: 1.06, insertionLossDb: [3, 7, 14, 28, 39, 43, 33, 22] },
      { lengthMm: 1185, massKg: 34.5, xi: 1.31, insertionLossDb: [3, 8, 18, 35, 46, 49, 37, 25] },
    ],
  },
  {
    size: "035",
    dMm: 355,
    d1Mm: 385,
    d2Mm: 555,
    dakMm: 158,
    freeAreaM2: 0.08,
    lengths: [
      { lengthMm: 685, massKg: 24.1, xi: 0.92, insertionLossDb: [2, 4, 10, 20, 28, 32, 23, 15] },
      { lengthMm: 935, massKg: 30.8, xi: 1.18, insertionLossDb: [3, 6, 14, 28, 37, 41, 31, 20] },
      { lengthMm: 1185, massKg: 38.1, xi: 1.46, insertionLossDb: [3, 7, 18, 34, 40, 43, 34, 23] },
    ],
  },
  {
    size: "040",
    dMm: 400,
    d1Mm: 450,
    d2Mm: 600,
    dakMm: 198,
    freeAreaM2: 0.09,
    lengths: [
      { lengthMm: 685, massKg: 26.8, xi: 0.65, insertionLossDb: [2, 4, 10, 20, 27, 30, 22, 14] },
      { lengthMm: 935, massKg: 34.4, xi: 0.81, insertionLossDb: [3, 6, 15, 29, 36, 39, 29, 18] },
      { lengthMm: 1185, massKg: 41.7, xi: 0.97, insertionLossDb: [3, 7, 18, 34, 37, 40, 32, 21] },
    ],
  },
  {
    size: "045",
    dMm: 450,
    d1Mm: 500,
    d2Mm: 650,
    dakMm: 198,
    freeAreaM2: 0.13,
    lengths: [
      { lengthMm: 685, massKg: 27.3, xi: 0.84, insertionLossDb: [2, 4, 9, 19, 26, 28, 21, 12] },
      { lengthMm: 935, massKg: 37.1, xi: 1.02, insertionLossDb: [3, 6, 14, 28, 34, 37, 26, 16] },
      { lengthMm: 1185, massKg: 45.1, xi: 1.2, insertionLossDb: [3, 7, 17, 32, 37, 40, 30, 19] },
    ],
  },
  {
    size: "050",
    dMm: 500,
    d1Mm: 560,
    d2Mm: 700,
    dakMm: 250,
    freeAreaM2: 0.15,
    lengths: [
      { lengthMm: 685, massKg: 32.1, xi: 0.71, insertionLossDb: [1, 3, 7, 17, 24, 25, 19, 9] },
      { lengthMm: 935, massKg: 41.1, xi: 0.86, insertionLossDb: [2, 5, 13, 26, 32, 34, 23, 13] },
      { lengthMm: 1185, massKg: 49.9, xi: 1.01, insertionLossDb: [3, 6, 16, 30, 36, 40, 27, 16] },
    ],
  },
  {
    size: "056",
    dMm: 560,
    d1Mm: 620,
    d2Mm: 760,
    dakMm: 280,
    freeAreaM2: 0.18,
    lengths: [
      { lengthMm: 685, massKg: 35.6, xi: 0.63, insertionLossDb: [1, 3, 7, 16, 21, 20, 16, 8] },
      { lengthMm: 935, massKg: 45.2, xi: 0.76, insertionLossDb: [2, 4, 12, 22, 30, 28, 20, 10] },
      { lengthMm: 1185, massKg: 54.9, xi: 0.89, insertionLossDb: [2, 6, 14, 26, 36, 34, 23, 13] },
    ],
  },
  {
    size: "063",
    dMm: 630,
    d1Mm: 690,
    d2Mm: 830,
    dakMm: 315,
    freeAreaM2: 0.23,
    lengths: [
      { lengthMm: 685, massKg: 39.6, xi: 0.64, insertionLossDb: [1, 3, 7, 16, 19, 16, 14, 7] },
      { lengthMm: 935, massKg: 50.2, xi: 0.75, insertionLossDb: [2, 4, 11, 19, 29, 23, 18, 8] },
      { lengthMm: 1185, massKg: 61.0, xi: 0.86, insertionLossDb: [2, 5, 13, 22, 36, 29, 20, 11] },
    ],
  },
  {
    size: "071",
    dMm: 710,
    d1Mm: 770,
    d2Mm: 910,
    dakMm: 350,
    freeAreaM2: 0.3,
    lengths: [
      { lengthMm: 935, massKg: 56.0, xi: 0.76, insertionLossDb: [2, 4, 12, 15, 20, 14, 10, 10] },
      { lengthMm: 1185, massKg: 67.9, xi: 0.87, insertionLossDb: [2, 5, 13, 18, 24, 16, 11, 11] },
    ],
  },
  {
    size: "080",
    dMm: 800,
    d1Mm: 860,
    d2Mm: 1000,
    dakMm: 400,
    freeAreaM2: 0.38,
    lengths: [
      { lengthMm: 935, massKg: 62.7, xi: 0.72, insertionLossDb: [3, 6, 12, 19, 25, 19, 14, 11] },
      { lengthMm: 1185, massKg: 75.8, xi: 0.81, insertionLossDb: [3, 7, 14, 24, 30, 21, 16, 12] },
    ],
  },
  {
    size: "090",
    dMm: 900,
    d1Mm: 970,
    d2Mm: 1100,
    dakMm: 450,
    freeAreaM2: 0.48,
    lengths: [
      { lengthMm: 935, massKg: 70.4, xi: 0.72, insertionLossDb: [2, 4, 9, 19, 20, 16, 12, 12] },
      { lengthMm: 1185, massKg: 84.7, xi: 0.8, insertionLossDb: [3, 5, 12, 24, 24, 18, 13, 12] },
    ],
  },
  {
    size: "100",
    dMm: 1000,
    d1Mm: 1070,
    d2Mm: 1200,
    dakMm: 500,
    freeAreaM2: 0.59,
    lengths: [
      { lengthMm: 935, massKg: 78.0, xi: 0.69, insertionLossDb: [2, 4, 10, 22, 19, 13, 11, 11] },
      { lengthMm: 1185, massKg: 93.8, xi: 0.77, insertionLossDb: [2, 5, 12, 25, 22, 15, 12, 12] },
    ],
  },
  {
    size: "112",
    dMm: 1120,
    d1Mm: 1190,
    d2Mm: 1320,
    dakMm: 560,
    freeAreaM2: 0.74,
    lengths: [
      { lengthMm: 935, massKg: 87.6, xi: 0.78, insertionLossDb: [2, 4, 9, 20, 16, 13, 11, 10] },
      { lengthMm: 1185, massKg: 105.1, xi: 0.86, insertionLossDb: [2, 4, 11, 22, 18, 15, 11, 10] },
    ],
  },
];

/**
 * Однозначная оценка ΔL_A по паспортному октавному снижению: разность
 * A-взвешенных уровней звуковой мощности для справочной формы спектра
 * вентилятора до и после глушителя. В расчёте акустики используются сами
 * октавные значения, эта величина — для карточки и сортировки.
 */
function aWeightedReductionDba(insertionLossDb: number[]): number {
  let before = 0;
  let after = 0;
  for (let i = 0; i < OCTAVE_BANDS.length; i++) {
    const power = REFERENCE_FAN_SPECTRUM_DB[i]! + A_WEIGHTING_DB[i]!;
    before += Math.pow(10, power / 10);
    after += Math.pow(10, (power - insertionLossDb[i]!) / 10);
  }
  return Math.round(10 * Math.log10(before / after) * 10) / 10;
}

function buildSilencerItems(): SilencerItem[] {
  const items: SilencerItem[] = [];
  for (const def of SILENCER_SIZES) {
    for (const l of def.lengths) {
      const notes =
        `Шумоглушитель с акустической кассетой ШУМ-АК, типоразмер ${def.size}, длина корпуса L = ${l.lengthMm} мм, исполнение Н (общепромышленное): D = ${def.dMm} мм, D1 = ${def.d1Mm} мм, D2 = ${def.d2Mm} мм, диаметр кассеты Dак = ${def.dakMm} мм, масса ${l.massKg} кг, площадь живого сечения ${def.freeAreaM2.toFixed(2)} м², коэффициент местного сопротивления ξ = ${l.xi.toFixed(2)}. ` +
        `Снижение шума по октавам 63…8000 Гц — по таблице каталога стр. 90 (${l.insertionLossDb.join(", ")} дБ); ΔL_A = ${aWeightedReductionDba(l.insertionLossDb).toFixed(1)} дБА рассчитано по паспортному октавному снижению и справочной форме спектра вентилятора (принятое допущение). ` +
        `Сопротивление определяется по формуле каталога Δp = ξ·ρ·V²/2 (ρ = 1,2 кг/м³, V — скорость в сечении); номинальный расход и допустимая скорость в каталоге не заданы — нет данных.`;
      items.push({
        id: `veza-shum-ak-${def.size}-${l.lengthMm}`,
        kind: "silencer",
        brand: "ВЕЗА",
        manufacturer: VEZA_MANUFACTURER,
        model: `ШУМ-АК ${def.size} ${l.lengthMm} Н`,
        name: `Шумоглушитель с акустической кассетой ШУМ-АК ${def.size}-${l.lengthMm}`,
        source: SOURCE_TEXT,
        sourceUrl: SOURCE_URL,
        documentRevision: "Каталог ВЕЗА «Вентиляторы радиальные ВРАН, ВРАВ», ред. от 05.11.2025",
        date: DATE,
        verifiedAt: VEZA_VERIFIED_AT,
        verificationStatus: "verified",
        demo: false,
        shape: "round",
        diameterMm: def.dMm,
        lengthMm: l.lengthMm,
        noiseReductionDba: aWeightedReductionDba(l.insertionLossDb),
        insertionLossDb: [...l.insertionLossDb],
        notes,
      });
    }
  }
  return items;
}

function buildVezaSilencersCatalog(): CatalogRecord {
  const items: CatalogItem[] = buildSilencerItems();
  return {
    id: "veza-silencers-shum-ak",
    name: "Шумоглушители ШУМ-АК (ВЕЗА)",
    kind: "silencers",
    manufacturer: VEZA_MANUFACTURER,
    source: SOURCE_TEXT,
    sourceUrl: SOURCE_URL,
    date: DATE,
    version: "Каталог ВЕЗА «Вентиляторы радиальные ВРАН, ВРАВ», ред. от 05.11.2025",
    verifiedAt: VEZA_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

/** Проверенные встроенные каталоги ВЕЗА. */
export const VEZA_CATALOGS: CatalogRecord[] = [buildVezaSilencersCatalog()];
