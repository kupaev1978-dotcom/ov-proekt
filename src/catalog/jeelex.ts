/**
 * Встроенный проверенный каталог циркуляционных насосов «ЦИРКУЛЬ»
 * ООО «ДЖИЛЕКС» (завод насосного оборудования, г. Подольск).
 *
 * Источник: официальная инструкция по эксплуатации циркуляционных насосов
 * для систем отопления «ЦИРКУЛЬ» (jeelex.ru, PDF, ред. A6_1.7_26-D): таблица
 * характеристик и графики Q–H (стр. 6), общие данные и температурный диапазон
 * (стр. 3).
 *
 * Производитель не публикует КПД и NPSHr. КПД в каталоге рассчитан по
 * официальной кривой Q–H и максимальной потребляемой мощности как пиковый
 * гидравлический КПД; NPSHr не задан (в подборе выводится предупреждение).
 */

import type { CatalogItem, CatalogRecord, PumpCurvePoint, PumpItem } from "./schema";

export const JEELEX_MANUFACTURER = "ООО «ДЖИЛЕКС» (завод насосного оборудования, г. Подольск)";
export const JEELEX_VERIFIED_AT = "2026-12-26";

const SOURCE_URL =
  "https://jeelex.ru/upload/iblock/e37/yjfjdcb78jfrxwihj75l5h2hzm44w9fl/Instruktsiya-TSirkul-A6_1.7_26-D-v-pechat.pdf";
const SOURCE_TEXT =
  "Официальный сайт jeelex.ru — инструкция по эксплуатации циркуляционных насосов «ЦИРКУЛЬ» (PDF, ред. A6_1.7_26-D): таблица характеристик и графики Q–H (стр. 6), температурный диапазон (стр. 3)";
const DOCUMENT_REVISION = "Инструкция «ЦИРКУЛЬ», ред. A6_1.7_26-D (файл на jeelex.ru от 2026-12-17)";
const DATE = "2026-12-17";
const CREATED = "2026-12-26T00:00:00.000Z";

interface SpeedDef {
  speed: number;
  maxFlowLmin: number;
  powerW: number;
  currentA: number;
  maxHeadM: number;
  /** Точки кривой Q–H, оцифрованные с официального графика стр. 6: [расход л/мин, напор м]. */
  curveLmin: [number, number][];
}

interface HydraulicGroupDef {
  key: string;
  speeds: SpeedDef[];
}

const GROUPS: Record<"25_40" | "25_60" | "25_80", HydraulicGroupDef> = {
  "25_40": {
    key: "25-40",
    speeds: [
      {
        speed: 1,
        maxFlowLmin: 15,
        powerW: 33,
        currentA: 0.15,
        maxHeadM: 1.6,
        curveLmin: [[0, 1.6], [2.5, 1.55], [5, 1.42], [7.5, 1.24], [10, 0.96], [12.5, 0.58], [14, 0.22], [15, 0]],
      },
      {
        speed: 2,
        maxFlowLmin: 25,
        powerW: 50,
        currentA: 0.23,
        maxHeadM: 2.6,
        curveLmin: [[0, 2.6], [4, 2.52], [8, 2.32], [12, 2.0], [16, 1.55], [20, 1.0], [23, 0.35], [25, 0]],
      },
      {
        speed: 3,
        maxFlowLmin: 33,
        powerW: 65,
        currentA: 0.3,
        maxHeadM: 4,
        curveLmin: [[0, 4.0], [6, 3.9], [12, 3.6], [18, 3.15], [23, 2.5], [28, 1.65], [31, 0.7], [33, 0]],
      },
    ],
  },
  "25_60": {
    key: "25-60",
    speeds: [
      {
        speed: 1,
        maxFlowLmin: 20,
        powerW: 40,
        currentA: 0.18,
        maxHeadM: 2.5,
        curveLmin: [[0, 2.5], [3.5, 2.42], [7, 2.22], [10, 1.9], [13, 1.4], [17, 0.7], [20, 0]],
      },
      {
        speed: 2,
        maxFlowLmin: 30,
        powerW: 62,
        currentA: 0.28,
        maxHeadM: 4,
        curveLmin: [[0, 4.0], [5, 3.88], [10, 3.55], [15, 3.05], [20, 2.3], [25, 1.3], [29, 0.4], [30, 0]],
      },
      {
        speed: 3,
        maxFlowLmin: 42,
        powerW: 90,
        currentA: 0.41,
        maxHeadM: 6,
        curveLmin: [[0, 6.0], [7.5, 5.82], [15, 5.3], [22, 4.55], [28, 3.5], [34, 2.25], [39, 1.0], [42, 0]],
      },
    ],
  },
  "25_80": {
    key: "25-80",
    speeds: [
      {
        speed: 1,
        maxFlowLmin: 30,
        powerW: 150,
        currentA: 0.68,
        maxHeadM: 4,
        curveLmin: [[0, 4.0], [5, 3.88], [10, 3.55], [15, 3.0], [20, 2.25], [25, 1.25], [29, 0.4], [30, 0]],
      },
      {
        speed: 2,
        maxFlowLmin: 50,
        powerW: 230,
        currentA: 1.05,
        maxHeadM: 7,
        curveLmin: [[0, 7.0], [8, 6.8], [16, 6.2], [24, 5.3], [32, 4.15], [40, 2.7], [47, 1.1], [50, 0]],
      },
      {
        speed: 3,
        maxFlowLmin: 100,
        powerW: 260,
        currentA: 1.18,
        maxHeadM: 8,
        curveLmin: [[0, 8.0], [16, 7.75], [33, 7.15], [50, 6.25], [63, 5.15], [77, 3.8], [88, 2.1], [96, 0.75], [100, 0]],
      },
    ],
  },
};

interface ModelDef {
  model: string;
  slug: string;
  mountingMm: number;
  thread: string;
  group: "25_40" | "25_60" | "25_80";
}

const MODELS: ModelDef[] = [
  { model: "ЦИРКУЛЬ 25/40", slug: "25-40", mountingMm: 180, thread: "1″", group: "25_40" },
  { model: "ЦИРКУЛЬ 25/40-130", slug: "25-40-130", mountingMm: 130, thread: "1″", group: "25_40" },
  { model: "ЦИРКУЛЬ 25/60", slug: "25-60", mountingMm: 180, thread: "1″", group: "25_60" },
  { model: "ЦИРКУЛЬ 25/60-130", slug: "25-60-130", mountingMm: 130, thread: "1″", group: "25_60" },
  { model: "ЦИРКУЛЬ 25/80", slug: "25-80", mountingMm: 180, thread: "1″", group: "25_80" },
  { model: "ЦИРКУЛЬ 32/40", slug: "32-40", mountingMm: 180, thread: "1¼″", group: "25_40" },
  { model: "ЦИРКУЛЬ 32/60", slug: "32-60", mountingMm: 180, thread: "1¼″", group: "25_60" },
  { model: "ЦИРКУЛЬ 32/80", slug: "32-80", mountingMm: 180, thread: "1¼″", group: "25_80" },
];

function toCurve(points: [number, number][]): PumpCurvePoint[] {
  return points.map(([lmin, hM]) => ({ qM3h: Math.round(lmin * 0.06 * 1000) / 1000, hM }));
}

/** Пиковый гидравлический КПД по кривой Q–H и максимальной мощности P1 каталога. */
function peakHydraulicEfficiency(curve: PumpCurvePoint[], powerKw: number): number {
  const maxQH = Math.max(...curve.map((p) => p.qM3h * p.hM));
  const eta = (maxQH * 1000 * 9.81) / (3600 * powerKw * 1000);
  return Math.round(eta * 1000) / 1000;
}

function buildPumpItems(): PumpItem[] {
  const items: PumpItem[] = [];
  for (const model of MODELS) {
    const group = GROUPS[model.group];
    for (const sp of group.speeds) {
      const curve = toCurve(sp.curveLmin);
      const powerKw = sp.powerW / 1000;
      const efficiency = peakHydraulicEfficiency(curve, powerKw);
      const flowM3h = Math.round(sp.maxFlowLmin * 0.06 * 1000) / 1000;
      const notes =
        `Модель «${model.model}», скорость ${sp.speed}: макс. расход ${sp.maxFlowLmin} л/мин (${flowM3h} м³/ч), макс. напор ${sp.maxHeadM} м, макс. мощность ${sp.powerW} Вт, ток ${sp.currentA} А — по таблице стр. 6 инструкции. ` +
        `Кривая Q–H (${curve.length} точек) оцифрована с официального графика стр. 6 (крайние точки — паспортные макс. напор и расход). ` +
        `КПД производителем не опубликован: в каталоге рассчитан как пиковый гидравлический КПД по кривой Q–H и макс. мощности (${Math.round(efficiency * 100)} %); NPSHr не опубликован — в подборе не задан. ` +
        `Установочный размер ${model.mountingMm} мм, присоединение ${model.thread}, IP44, 220 В 50 Гц, уровень шума < 45 дБ, температура теплоносителя воды +2…+110 °C (низкозамерзающие жидкости −10…+110 °C).`;
      items.push({
        id: `jeelex-cirkul-${model.slug}-${sp.speed}`,
        kind: "pump",
        brand: "ДЖИЛЕКС",
        manufacturer: JEELEX_MANUFACTURER,
        model: `${model.model} (скорость ${sp.speed})`,
        name: `Насос циркуляционный «${model.model}», скорость ${sp.speed}`,
        source: SOURCE_TEXT,
        sourceUrl: SOURCE_URL,
        documentRevision: DOCUMENT_REVISION,
        date: DATE,
        verifiedAt: JEELEX_VERIFIED_AT,
        verificationStatus: "verified",
        demo: false,
        pumpType: "circulation",
        flowM3h,
        headM: sp.maxHeadM,
        powerKw,
        efficiency,
        maxTempC: 110,
        curve,
        notes,
      });
    }
  }
  return items;
}

function buildJeelexPumpsCatalog(): CatalogRecord {
  const items: CatalogItem[] = buildPumpItems();
  return {
    id: "jeelex-pumps-cirkul",
    name: "Насосы циркуляционные «ЦИРКУЛЬ» (ДЖИЛЕКС)",
    kind: "pumps",
    manufacturer: JEELEX_MANUFACTURER,
    source: SOURCE_TEXT,
    sourceUrl: SOURCE_URL,
    date: DATE,
    version: "Инструкция «ЦИРКУЛЬ», ред. A6_1.7_26-D (файл на jeelex.ru от 2026-12-17)",
    verifiedAt: JEELEX_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

/** Проверенные встроенные каталоги ДЖИЛЕКС. */
export const JEELEX_CATALOGS: CatalogRecord[] = [buildJeelexPumpsCatalog()];
