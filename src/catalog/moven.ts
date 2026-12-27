/**
 * Встроенный проверенный каталог вентиляторов ОАО «МОВЕН» (Московский
 * вентиляторный завод).
 *
 * Источник: официальный каталог «Вентиляторы общего и специального назначения»
 * (moven.ru/images/doc/vent_ob_spec.pdf): раздел 4.1 «ВР-300-45», технические
 * характеристики (стр. 9), акустические характеристики (стр. 9),
 * аэродинамические характеристики (стр. 11), общие сведения (стр. 5, 7).
 *
 * В каталоге опубликованы типоразмеры, двигатели, частота вращения, рабочий
 * участок по расходу и полному давлению, масса, октавные уровни звуковой
 * мощности и LpA. Кривая Q–H в каталоге приведена только графически: на рабочем
 * участке она задана по границам таблицы (линейная интерполяция), пиковый КПД —
 * по карте КПД официального графика. Неопубликованные данные (габариты, ток)
 * не заполняются.
 */

import type { CatalogItem, CatalogRecord, FanCurvePoint, FanItem } from "./schema";

export const MOVEN_MANUFACTURER = "ОАО «МОВЕН» (Московский вентиляторный завод)";
export const MOVEN_VERIFIED_AT = "2026-12-26";

const SOURCE_URL = "https://www.moven.ru/images/doc/vent_ob_spec.pdf";
const SOURCE_TEXT =
  "Официальный каталог ОАО «МОВЕН» «Вентиляторы общего и специального назначения»: раздел 4.1 «ВР-300-45» — технические и акустические характеристики (стр. 9), аэродинамические характеристики (стр. 11), общие сведения (стр. 5, 7)";
const DOCUMENT_REVISION =
  "Каталог «Вентиляторы общего и специального назначения», файл vent_ob_spec.pdf на moven.ru (дата файла на сайте 2026-07-05; печатная дата в каталоге не указана)";
const DATE = "2026-07-05";
const CREATED = "2026-12-26T00:00:00.000Z";

interface FanVariantDef {
  motor: string;
  powerKw: number;
  flowMinThousand: number;
  flowMaxThousand: number;
  pressureMinPa: number;
  pressureMaxPa: number;
  massKg: number;
}

interface FanGroupDef {
  size: string;
  modelPrefix: string;
  rpm: number;
  efficiencyPeak: number;
  noiseDba: number;
  spectrumDb?: number[];
  variants: FanVariantDef[];
}

const FAN_GROUPS: FanGroupDef[] = [
  {
    size: "2",
    modelPrefix: "ВР-300-45-2",
    rpm: 1330,
    efficiencyPeak: 0.5,
    noiseDba: 86,
    spectrumDb: [71, 71, 75, 77, 84, 70, 67, 60],
    variants: [
      { motor: "АИР56В4", powerKw: 0.18, flowMinThousand: 0.6, flowMaxThousand: 0.9, pressureMinPa: 260, pressureMaxPa: 270, massKg: 14.5 },
      { motor: "АИР63А4", powerKw: 0.25, flowMinThousand: 0.6, flowMaxThousand: 1.15, pressureMinPa: 260, pressureMaxPa: 265, massKg: 15.8 },
      { motor: "АИР63В4", powerKw: 0.37, flowMinThousand: 0.6, flowMaxThousand: 1.15, pressureMinPa: 260, pressureMaxPa: 265, massKg: 16.7 },
    ],
  },
  {
    size: "2",
    modelPrefix: "ВР-300-45-2",
    rpm: 2850,
    efficiencyPeak: 0.5,
    noiseDba: 99,
    spectrumDb: [83, 83, 88, 91, 94, 95, 87, 84],
    variants: [
      { motor: "АИР80А2", powerKw: 1.5, flowMinThousand: 1.3, flowMaxThousand: 2.0, pressureMinPa: 1200, pressureMaxPa: 1250, massKg: 25 },
      { motor: "АИР80В2", powerKw: 2.2, flowMinThousand: 1.3, flowMaxThousand: 2.5, pressureMinPa: 1200, pressureMaxPa: 1200, massKg: 26.9 },
    ],
  },
  {
    size: "2,5",
    modelPrefix: "ВР-300-45-2,5",
    rpm: 1350,
    efficiencyPeak: 0.5,
    noiseDba: 83,
    spectrumDb: [76, 76, 77, 78, 79, 74, 72, 70],
    variants: [
      { motor: "АИР71А4", powerKw: 0.55, flowMinThousand: 1.1, flowMaxThousand: 1.8, pressureMinPa: 430, pressureMaxPa: 500, massKg: 27.1 },
      { motor: "АИР71В4", powerKw: 0.75, flowMinThousand: 1.1, flowMaxThousand: 2.2, pressureMinPa: 430, pressureMaxPa: 510, massKg: 27.4 },
    ],
  },
  {
    size: "2,5",
    modelPrefix: "ВР-300-45-2,5",
    rpm: 2850,
    efficiencyPeak: 0.5,
    noiseDba: 100,
    spectrumDb: [91, 92, 92, 93, 94, 95, 90, 88],
    variants: [
      { motor: "АИР90L2", powerKw: 3, flowMinThousand: 2.4, flowMaxThousand: 2.7, pressureMinPa: 1950, pressureMaxPa: 2000, massKg: 36.6 },
      { motor: "АИР100S2", powerKw: 4, flowMinThousand: 2.4, flowMaxThousand: 3.4, pressureMinPa: 1950, pressureMaxPa: 2200, massKg: 42.1 },
      { motor: "АИР100L2", powerKw: 5.5, flowMinThousand: 2.4, flowMaxThousand: 4.4, pressureMinPa: 1950, pressureMaxPa: 2300, massKg: 48 },
    ],
  },
  {
    size: "3,15",
    modelPrefix: "ВР-300-45-3,15",
    rpm: 920,
    efficiencyPeak: 0.53,
    noiseDba: 83,
    spectrumDb: [74, 74, 76, 82, 69, 66, 59, 56],
    variants: [
      { motor: "АИР71В6", powerKw: 0.55, flowMinThousand: 1.5, flowMaxThousand: 2.7, pressureMinPa: 330, pressureMaxPa: 370, massKg: 34 },
      { motor: "АИР80А6", powerKw: 0.75, flowMinThousand: 1.5, flowMaxThousand: 3.5, pressureMinPa: 330, pressureMaxPa: 360, massKg: 36.2 },
    ],
  },
  {
    size: "3,15",
    modelPrefix: "ВР-300-45-3,15",
    rpm: 1400,
    efficiencyPeak: 0.53,
    noiseDba: 92,
    spectrumDb: [79, 79, 83, 85, 91, 78, 75, 68],
    variants: [
      { motor: "АИР80В4", powerKw: 1.5, flowMinThousand: 2.3, flowMaxThousand: 3.5, pressureMinPa: 800, pressureMaxPa: 880, massKg: 38.4 },
      { motor: "АИР90L4", powerKw: 2.2, flowMinThousand: 2.3, flowMaxThousand: 5.1, pressureMinPa: 800, pressureMaxPa: 850, massKg: 43.2 },
    ],
  },
  {
    size: "4",
    modelPrefix: "ВР-300-45-4",
    rpm: 930,
    efficiencyPeak: 0.75,
    noiseDba: 87,
    spectrumDb: [82, 83, 83, 85, 81, 78, 75, 68],
    variants: [
      { motor: "АИР90L6", powerKw: 1.5, flowMinThousand: 3.5, flowMaxThousand: 5.2, pressureMinPa: 540, pressureMaxPa: 620, massKg: 58.7 },
      { motor: "АИР100L6", powerKw: 2.2, flowMinThousand: 3.5, flowMaxThousand: 7.3, pressureMinPa: 540, pressureMaxPa: 630, massKg: 68.7 },
    ],
  },
  {
    size: "4",
    modelPrefix: "ВР-300-45-4",
    rpm: 1430,
    efficiencyPeak: 0.75,
    noiseDba: 96,
    variants: [
      { motor: "АИР100L4", powerKw: 4, flowMinThousand: 5.2, flowMaxThousand: 6.0, pressureMinPa: 1320, pressureMaxPa: 1400, massKg: 66.7 },
      { motor: "АИР112М4", powerKw: 5.5, flowMinThousand: 5.2, flowMaxThousand: 8.3, pressureMinPa: 1320, pressureMaxPa: 1520, massKg: 88.9 },
      { motor: "АИР132S4", powerKw: 7.5, flowMinThousand: 5.2, flowMaxThousand: 10.8, pressureMinPa: 1320, pressureMaxPa: 1550, massKg: 109.5 },
    ],
  },
];

function workingCurve(v: FanVariantDef): FanCurvePoint[] {
  const qMin = Math.round(v.flowMinThousand * 1000);
  const qMax = Math.round(v.flowMaxThousand * 1000);
  const points: FanCurvePoint[] = [];
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    points.push({
      qM3h: Math.round(qMin + (qMax - qMin) * t),
      pPa: Math.round((v.pressureMaxPa + (v.pressureMinPa - v.pressureMaxPa) * t) * 10) / 10,
    });
  }
  return points;
}

function buildFanItems(): FanItem[] {
  const items: FanItem[] = [];
  for (const group of FAN_GROUPS) {
    for (const v of group.variants) {
      const model = `${group.modelPrefix} (${v.motor}, ${v.powerKw} кВт, ${group.rpm} об/мин)`;
      const spectrumNote = group.spectrumDb
        ? "Октавные уровни звуковой мощности 63…8000 Гц и LpA — по таблице акустических характеристик стр. 9 (измерены со стороны нагнетания при номинальном режиме)."
        : "В таблице акустических характеристик каталога для 1430 об/мин приведены не все октавные значения — октавный спектр не заполнен; LpA = 96 дБА по таблице стр. 9.";
      const notes =
        `Данные по таблице технических характеристик стр. 9: двигатель ${v.motor} мощностью ${v.powerKw} кВт, n = ${group.rpm} об/мин, рабочая зона ${v.flowMinThousand}…${v.flowMaxThousand} тыс. м³/ч, полное давление ${v.pressureMinPa}…${v.pressureMaxPa} Па, масса не более ${v.massKg} кг; напряжение 380 В, 50 Гц (стр. 5); перемещаемая среда до +80 °C (стр. 7). ` +
        `Кривая Q–H на рабочем участке построена по границам таблицы (линейная интерполяция), пиковый КПД ${Math.round(group.efficiencyPeak * 100)} % — по карте КПД официального графика стр. 11. ` +
        `${spectrumNote} Габариты и ток в таблице каталога не опубликованы — нет данных.`;
      const item: FanItem = {
        id: `moven-vr300-45-${group.size.replace(",", "-")}-${group.rpm}-${String(v.powerKw).replace(".", "-")}`,
        kind: "fan",
        brand: "МОВЕН",
        manufacturer: MOVEN_MANUFACTURER,
        model,
        name: `Вентилятор радиальный ${group.modelPrefix} (${v.motor})`,
        source: SOURCE_TEXT,
        sourceUrl: SOURCE_URL,
        documentRevision: DOCUMENT_REVISION,
        date: DATE,
        verifiedAt: MOVEN_VERIFIED_AT,
        verificationStatus: "verified",
        demo: false,
        fanType: "radial",
        execution: "normal",
        flowMinM3h: Math.round(v.flowMinThousand * 1000),
        flowMaxM3h: Math.round(v.flowMaxThousand * 1000),
        pressureMaxPa: v.pressureMaxPa,
        efficiencyPeak: group.efficiencyPeak,
        rpm: group.rpm,
        motorPowerKw: v.powerKw,
        voltageV: 380,
        noiseDba: group.noiseDba,
        soundPowerByOctaveDb: group.spectrumDb ? [...group.spectrumDb] : undefined,
        maxTempC: 80,
        curve: workingCurve(v),
        massKg: v.massKg,
        notes,
      };
      items.push(item);
    }
  }
  return items;
}

function buildMovenFansCatalog(): CatalogRecord {
  const items: CatalogItem[] = buildFanItems();
  return {
    id: "moven-fans-vr300-45",
    name: "Вентиляторы радиальные ВР-300-45 (МОВЕН)",
    kind: "fans",
    manufacturer: MOVEN_MANUFACTURER,
    source: SOURCE_TEXT,
    sourceUrl: SOURCE_URL,
    date: DATE,
    version: "Каталог «Вентиляторы общего и специального назначения», файл на moven.ru от 2026-07-05 (печатная дата не указана)",
    verifiedAt: MOVEN_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

/** Проверенные встроенные каталоги МОВЕН. */
export const MOVEN_CATALOGS: CatalogRecord[] = [buildMovenFansCatalog()];
