/**
 * Встроенные проверенные каталоги воздушных карманных фильтров ФВК
 * ООО «Премиум Фильтр» (Балашиха, Московская область).
 *
 * Источники: официальные страницы каталога продукции prm-filter.ru:
 * - фильтр карманный грубой очистки ФВК-G (классы G3, G4);
 * - фильтр карманный тонкой очистки ФВК-F (классы M5, M6, F7, F8, F9).
 *
 * Опубликованы типоразмеры, номинальная производительность, начальное
 * сопротивление при номинальной удельной нагрузке 9700 м³/(ч·м²) (2,7 м/с),
 * конечное сопротивление, температура и влажность. Цены и пылеёмкость в
 * единицах массы в таблицах не приведены — не заполняются.
 */

import type { CatalogItem, CatalogRecord, FilterItem } from "./schema";

export const PREMIUM_FILTER_MANUFACTURER = "ООО «Премиум Фильтр»";
export const PREMIUM_FILTER_VERIFIED_AT = "2026-12-26";

const COARSE_URL = "https://prm-filter.ru/filtry-karmannye/filtr-vozdushnyy-karmannyy-gruboy-ochistki.html";
const FINE_URL = "https://prm-filter.ru/filtry-karmannye/filtr-vozdushnyy-karmannyy-tonkoy-ochistki.html";
const DATE = "2017-02-09";
const CREATED = "2026-12-26T00:00:00.000Z";
const NOMINAL_LOAD_M3H_M2 = 9700;
const MAX_VELOCITY_MS = 2.7;

interface FilterSizeDef {
  /** Код размера в обозначении (3, 5, 6, 9). */
  code: string;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  pockets: number;
  frameMm: number;
  ratedFlowM3h: number;
}

const FILTER_SIZES: FilterSizeDef[] = [
  { code: "33", widthMm: 287, heightMm: 287, depthMm: 600, pockets: 3, frameMm: 25, ratedFlowM3h: 850 },
  { code: "35", widthMm: 287, heightMm: 490, depthMm: 600, pockets: 3, frameMm: 25, ratedFlowM3h: 1400 },
  { code: "36", widthMm: 287, heightMm: 592, depthMm: 600, pockets: 3, frameMm: 25, ratedFlowM3h: 1700 },
  { code: "53", widthMm: 490, heightMm: 287, depthMm: 600, pockets: 5, frameMm: 25, ratedFlowM3h: 1400 },
  { code: "56", widthMm: 490, heightMm: 592, depthMm: 600, pockets: 5, frameMm: 25, ratedFlowM3h: 2800 },
  { code: "63", widthMm: 592, heightMm: 287, depthMm: 600, pockets: 6, frameMm: 25, ratedFlowM3h: 1700 },
  { code: "65", widthMm: 592, heightMm: 490, depthMm: 600, pockets: 6, frameMm: 25, ratedFlowM3h: 2800 },
  { code: "66", widthMm: 592, heightMm: 592, depthMm: 600, pockets: 6, frameMm: 25, ratedFlowM3h: 3400 },
  { code: "69", widthMm: 592, heightMm: 892, depthMm: 600, pockets: 6, frameMm: 25, ratedFlowM3h: 5100 },
  { code: "96", widthMm: 892, heightMm: 592, depthMm: 600, pockets: 9, frameMm: 25, ratedFlowM3h: 5100 },
  { code: "33", widthMm: 287, heightMm: 287, depthMm: 300, pockets: 3, frameMm: 20, ratedFlowM3h: 850 },
  { code: "35", widthMm: 287, heightMm: 490, depthMm: 300, pockets: 3, frameMm: 20, ratedFlowM3h: 1400 },
  { code: "36", widthMm: 287, heightMm: 592, depthMm: 300, pockets: 3, frameMm: 20, ratedFlowM3h: 1700 },
  { code: "53", widthMm: 490, heightMm: 287, depthMm: 300, pockets: 5, frameMm: 20, ratedFlowM3h: 1400 },
  { code: "56", widthMm: 490, heightMm: 592, depthMm: 300, pockets: 5, frameMm: 20, ratedFlowM3h: 2800 },
  { code: "63", widthMm: 592, heightMm: 287, depthMm: 300, pockets: 6, frameMm: 20, ratedFlowM3h: 1700 },
  { code: "65", widthMm: 592, heightMm: 490, depthMm: 300, pockets: 6, frameMm: 20, ratedFlowM3h: 2800 },
  { code: "66", widthMm: 592, heightMm: 592, depthMm: 300, pockets: 6, frameMm: 20, ratedFlowM3h: 3400 },
  { code: "69", widthMm: 592, heightMm: 892, depthMm: 300, pockets: 6, frameMm: 20, ratedFlowM3h: 5100 },
  { code: "96", widthMm: 892, heightMm: 592, depthMm: 300, pockets: 9, frameMm: 20, ratedFlowM3h: 5100 },
];

interface CoarseClassDef {
  filterClass: "G3" | "G4";
  initialPressureByDepth: Record<300 | 600, number>;
}

const COARSE_CLASSES: CoarseClassDef[] = [
  { filterClass: "G3", initialPressureByDepth: { 300: 36, 600: 29 } },
  { filterClass: "G4", initialPressureByDepth: { 300: 48, 600: 40 } },
];

interface FineClassDef {
  filterClass: "M5" | "M6" | "F7" | "F8" | "F9";
  initialPressureByDepth: Record<300 | 600, number>;
}

const FINE_CLASSES: FineClassDef[] = [
  { filterClass: "M5", initialPressureByDepth: { 300: 62, 600: 53 } },
  { filterClass: "M6", initialPressureByDepth: { 300: 80, 600: 66 } },
  { filterClass: "F7", initialPressureByDepth: { 300: 116, 600: 96 } },
  { filterClass: "F8", initialPressureByDepth: { 300: 142, 600: 111 } },
  { filterClass: "F9", initialPressureByDepth: { 300: 161, 600: 124 } },
];

function faceAreaM2(def: FilterSizeDef): number {
  return Math.round(((def.widthMm * def.heightMm) / 1_000_000) * 10000) / 10000;
}

function makeFilterItem(
  def: FilterSizeDef,
  filterClass: string,
  initialPressurePa: number,
  finalPressurePa: number,
  source: string,
  sourceUrl: string,
  kindNote: string,
): FilterItem {
  const model = `ФВК-${def.code}-${def.depthMm}-${def.pockets}-${filterClass}`;
  const designation =
    filterClass === "G3" || filterClass === "G4"
      ? `ФВК-${def.code}-${def.depthMm}-${def.pockets}-G3(G4)`
      : `ФВК-${def.code}-${def.depthMm}-${def.pockets}-M5(M6-F9)/${def.frameMm}`;
  const notes =
    `${kindNote}; ${def.widthMm}×${def.heightMm}×${def.depthMm} мм, карманов ${def.pockets}, толщина рамки ${def.frameMm} мм; номинальная производительность ${def.ratedFlowM3h} м³/ч; ` +
    `начальное сопротивление ${initialPressurePa} Па при номинальной удельной нагрузке ${NOMINAL_LOAD_M3H_M2} м³/(ч·м²) (${MAX_VELOCITY_MS} м/с, входное сечение ${faceAreaM2(def)} м²), рекомендуемое конечное сопротивление ${finalPressurePa} Па; ` +
    `рабочая температура −40…+70 °C, относительная влажность 20…100 %, соответствие ГОСТ Р ЕН 779-2014; обозначение по каталогу — ${designation}. Пылеёмкость в таблицах типоразмеров не опубликована — нет данных.`;
  return {
    id: `premium-filter-${def.code}-${def.depthMm}-${def.pockets}-${filterClass.toLowerCase()}`,
    kind: "filter",
    brand: "Премиум Фильтр",
    manufacturer: PREMIUM_FILTER_MANUFACTURER,
    model,
    name: `Фильтр воздушный карманный ${model}`,
    source,
    sourceUrl,
    documentRevision: "страница сайта prm-filter.ru (дата файла на сайте 2017-02-09)",
    date: DATE,
    verifiedAt: PREMIUM_FILTER_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    filterClass,
    widthMm: def.widthMm,
    heightMm: def.heightMm,
    depthMm: def.depthMm,
    faceAreaM2: faceAreaM2(def),
    ratedFlowM3h: def.ratedFlowM3h,
    initialPressurePa,
    finalPressurePa,
    maxVelocityMs: MAX_VELOCITY_MS,
    notes,
  };
}

function buildCoarseCatalog(): CatalogRecord {
  const source =
    "Официальная страница prm-filter.ru «Фильтр воздушный карманный грубой очистки» (ФВК-G): технические характеристики, типоразмеры и аэродинамическое сопротивление";
  const items: CatalogItem[] = [];
  for (const def of FILTER_SIZES) {
    for (const cls of COARSE_CLASSES) {
      items.push(
        makeFilterItem(
          def,
          cls.filterClass,
          cls.initialPressureByDepth[def.depthMm as 300 | 600],
          250,
          source,
          COARSE_URL,
          `Фильтр карманный грубой очистки ФВК-G, класс ${cls.filterClass}, полиэстер 6 мм`,
        ),
      );
    }
  }
  return {
    id: "premium-filter-coarse",
    name: "Фильтры карманные ФВК-G (Премиум Фильтр)",
    kind: "filters",
    manufacturer: PREMIUM_FILTER_MANUFACTURER,
    source,
    sourceUrl: COARSE_URL,
    date: DATE,
    version: "страницы каталога prm-filter.ru (дата файла на сайте 2017-02-09)",
    verifiedAt: PREMIUM_FILTER_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

function buildFineCatalog(): CatalogRecord {
  const source =
    "Официальная страница prm-filter.ru «Фильтр воздушный карманный тонкой очистки» (ФВК-F): технические характеристики, типоразмеры и аэродинамическое сопротивление";
  const items: CatalogItem[] = [];
  for (const def of FILTER_SIZES) {
    for (const cls of FINE_CLASSES) {
      items.push(
        makeFilterItem(
          def,
          cls.filterClass,
          cls.initialPressureByDepth[def.depthMm as 300 | 600],
          450,
          source,
          FINE_URL,
          `Фильтр карманный тонкой очистки ФВК-F, класс ${cls.filterClass}, материал ${cls.filterClass === "M5" ? "полиэстер" : "Meltblown"}`,
        ),
      );
    }
  }
  return {
    id: "premium-filter-fine",
    name: "Фильтры карманные ФВК-F (Премиум Фильтр)",
    kind: "filters",
    manufacturer: PREMIUM_FILTER_MANUFACTURER,
    source,
    sourceUrl: FINE_URL,
    date: DATE,
    version: "страницы каталога prm-filter.ru (дата файла на сайте 2017-02-09)",
    verifiedAt: PREMIUM_FILTER_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

/** Проверенные встроенные каталоги Премиум Фильтр. */
export const PREMIUM_FILTER_CATALOGS: CatalogRecord[] = [buildCoarseCatalog(), buildFineCatalog()];
