/**
 * Встроенный проверенный каталог Вентиляционного завода «Интех» (Челябинск).
 *
 * Источник: официальный сайт intechvent.ru — раздел «Продукция», страницы серий
 * ИНТЕХ и ЭКОТЕХ, графики «Типоразмер и производительность вентиляционных
 * установок», страницы комплектующих и инструкции (PDF).
 *
 * Опубликованы: типы и типоразмеры установок с диапазонами расхода, состав и
 * общие характеристики секций и комплектующих. Аэродинамические характеристики
 * (напор, площадь сечения, допустимая скорость, потери секций), массы, габариты,
 * мощности и цены в открытых материалах не опубликованы — поля не заполняются
 * выдуманными значениями и показываются как «нет данных».
 */

import {
  AHU_SECTION_LABELS,
  type AhuItem,
  type AhuSectionKind,
  type AhuSectionSpec,
  type CatalogItem,
  type CatalogRecord,
  type FilterItem,
  type SilencerItem,
  type ValveItem,
} from "./schema";

export const INTECH_MANUFACTURER = "Вентиляционный завод «Интех»";
export const INTECH_VERIFIED_AT = "2026-12-26";

const PRODUCTS_BASE = "https://intechvent.ru/glavnaya-stranicza/products/";
const SERIES_INTEKH_URL = `${PRODUCTS_BASE}ventilyaczionnye-ustanovki-serii-inte/`;
const SERIES_EKOTEH_URL = `${PRODUCTS_BASE}ventilyaczionnye-ustanovki-serii-ekot/`;
const FILTERS_URL = `${PRODUCTS_BASE}komplektuyushhie-dlya-ventilyaczionnyh-us/filtry-2/`;
const FBO_URL = `${PRODUCTS_BASE}filtry-baktericzidnoj-ochistki-2/`;
const VALVE_URL = `${PRODUCTS_BASE}komplektuyushhie-dlya-ventilyaczionnyh-us/klapan-zhalyuzi-2/`;
const CREATED = "2026-12-26T00:00:00.000Z";

/** Краткая сводка опубликованных комплектующих завода для примечаний каталога. */
export const INTECH_PUBLISHED_COMPONENTS_NOTE =
  "Опубликованные комплектующие завода «Интех»: колёса центробежные и вентиляторные модули (расход до 100 000 м³/ч, статическое давление до 3000 Па), роторные рекуператоры РР-330…РР-2305 (КПД до 87 %), медно-алюминиевые теплообменники (пластины 0,12 мм, трубки 9,52 мм, до 1,6/4,0 МПа), фильтры EU3…H14 и бактерицидные ФБО 1–4 категории, сотовые адиабатические увлажнители СУПР/СУПРВТ, клапаны-жалюзи, приводы Lufberg, гибкие вставки, автоматика и смесительные узлы.";

type AhuLayout = "supply" | "exhaust" | "supplyExhaust";

function section(kind: AhuSectionKind, note: string): AhuSectionSpec {
  return { kind, label: AHU_SECTION_LABELS[kind], note };
}

function sectionsFor(series: "ИНТЕХ" | "ЭКОТЕХ", layout: AhuLayout): AhuSectionSpec[] {
  const valveNote =
    series === "ИНТЕХ"
      ? "Клапан-жалюзи ИНТЕХ (собственное производство) с электроприводом Lufberg (Швейцария) с возвратной пружиной; в северном исполнении корпус утеплён, на лопатках и по периметру установлен греющий кабель."
      : "Клапан-жалюзи ЭКОТЕХ (собственное производство) с электроприводом Lufberg (Швейцария) с возвратной пружиной; в северном исполнении корпус утеплён, на лопатках и по периметру установлен греющий кабель.";
  const filterNote = `Воздушный фильтр ${series} (собственное производство): карманный или кассетный, класс очистки от EU3 до H14, датчик контроля засоренности. Габариты, расход и сопротивление в открытых материалах не опубликованы — нет данных.`;
  const fanNote =
    series === "ИНТЕХ"
      ? "Энергоэффективный EC-вентилятор Ebm-Papst (Германия), прямое управление 0…100 %, встроенные защиты и плавный пуск."
      : "Вентилятор с прямым приводом (Россия): центробежное колесо ИНТЕХ на асинхронном двигателе АИР, виброизоляторы, преобразователь частоты; плавный пуск, регулирование 0…100 %.";
  const heaterNote =
    "Калорифер ИНТЕХ (собственное производство): медно-алюминиевый, пластины 0,12 мм, трубки 9,52 мм, до 150 °C, 1,6 МПа; датчик обратной воды, капиллярный термостат, узел обвязки, датчик сухого хода. Потери давления в открытых материалах не опубликованы — нет данных.";
  const coolerNote =
    "Охладитель/испаритель ИНТЕХ (собственное производство): медно-алюминиевый, 1,6 МПа (охладитель) / 4,0 МПа (испаритель), каплеуловитель и поддон из нержавеющей стали. Потери давления в открытых материалах не опубликованы — нет данных.";
  const humidifierNote =
    "Сотовый адиабатический увлажнитель ИНТЕХ/ЭКОТЕХ: эффективность увлажнения до 95 %, скорость в живом сечении до 5 м/с (рекомендуется не более 3 м/с); типоразмеры СУПР и СУПРВТ по инструкции производителя.";
  const recoveryNote =
    "Роторный рекуператор ИНТЕХ (собственное производство): алюминиевая фольга 0,1 мм, КПД утилизации тепла до 87 %; по данным производителя — диаметр ротора от 200 до 3000 мм (в инструкции приведены типоразмеры РР-330…РР-2305).";
  const silencerNote =
    "Шумоглушитель ИНТЕХ/ЭКОТЕХ (собственное производство): звукопоглощающий материал СТОПзвук с рассекателями воздушного потока, длина секции 500 или 1000 мм. Снижение шума и сопротивление в открытых материалах не опубликованы — нет данных.";

  const list: AhuSectionSpec[] = [section("valve", valveNote), section("filter", filterNote)];
  if (layout === "supplyExhaust") list.push(section("recovery", recoveryNote));
  if (layout === "supply" || layout === "supplyExhaust") {
    list.push(section("heater", heaterNote), section("cooler", coolerNote), section("humidifier", humidifierNote));
  }
  list.push(section("fan", fanNote), section("silencer", silencerNote));
  return list;
}

interface AhuTypeDef {
  key: string;
  series: "ИНТЕХ" | "ЭКОТЕХ";
  designationPrefix: string;
  designationSuffix?: string;
  modelQualifier?: string;
  title: string;
  layout: AhuLayout;
  page: string;
  sourceTitle: string;
  ranges: [number, number][];
  noteExtra?: string;
}

const INTEKH_MVU_RANGES: [number, number][] = [
  [1000, 2000],
  [3000, 5000],
  [6000, 8000],
  [9000, 11000],
  [12000, 15000],
  [16000, 20000],
  [21000, 30000],
  [31000, 50000],
  [51000, 70000],
  [71000, 100000],
];

const PRVT_RANGES: [number, number][] = [
  [3000, 5000],
  [6000, 8000],
  [9000, 11000],
  [12000, 14000],
  [15000, 17000],
  [18000, 20000],
  [21000, 30000],
  [31000, 40000],
  [41000, 50000],
];

const SMALL_VU_RANGES: [number, number][] = [
  [300, 500],
  [600, 800],
  [1000, 1500],
  [2000, 2500],
];

const CEILING_P_RANGES: [number, number][] = [
  [150, 300],
  [300, 500],
  [600, 800],
  [1000, 1500],
  [2000, 2500],
  [3000, 3500],
  [4000, 4500],
];

const ECOTEH_VU_RANGES: [number, number][] = [
  [600, 800],
  [1000, 1500],
  [2000, 2500],
];

const INTEKH_VU_VERTICAL_RANGES: [number, number][] = [
  [300, 500],
  [600, 800],
  [1000, 1500],
  [2000, 2500],
  [3000, 5000],
  [6000, 7000],
  [8000, 10000],
];

const AHU_TYPES: AhuTypeDef[] = [
  {
    key: "mvu-pr",
    series: "ИНТЕХ",
    designationPrefix: "МВУ ПР",
    title: "приточная горизонтальная (МВУ)",
    layout: "supply",
    page: "ventilyaczionnye-ustanovki-serii-inte/mvu-pritochnaya",
    sourceTitle: "Приточные горизонтальные",
    ranges: INTEKH_MVU_RANGES,
  },
  {
    key: "mvu-vt",
    series: "ИНТЕХ",
    designationPrefix: "МВУ ВТ",
    title: "вытяжная горизонтальная (МВУ)",
    layout: "exhaust",
    page: "ventilyaczionnye-ustanovki-serii-inte/mvu-vytyazhnaya",
    sourceTitle: "Вытяжные горизонтальные",
    ranges: INTEKH_MVU_RANGES,
  },
  {
    key: "mvu-prvt",
    series: "ИНТЕХ",
    designationPrefix: "МВУ ПРВТ",
    title: "приточно-вытяжная горизонтальная (МВУ)",
    layout: "supplyExhaust",
    page: "ventilyaczionnye-ustanovki-serii-inte/mvu-pritochno-vytyazhnaya",
    sourceTitle: "Приточно-вытяжные горизонтальные",
    ranges: PRVT_RANGES,
  },
  {
    key: "vu",
    series: "ИНТЕХ",
    designationPrefix: "ВУ",
    title: "моноблочная горизонтальная приточно-вытяжная",
    layout: "supplyExhaust",
    page: "ventilyaczionnye-ustanovki-serii-inte/vu-pritochno-vytyazhnaya",
    sourceTitle: "Моноблочные горизонтальные",
    ranges: SMALL_VU_RANGES,
  },
  {
    key: "vu-v",
    series: "ИНТЕХ",
    designationPrefix: "ВУ",
    designationSuffix: " В",
    title: "моноблочная вертикальная приточно-вытяжная",
    layout: "supplyExhaust",
    page: "ventilyaczionnye-ustanovki-serii-inte/vu-vertikalnaya-pritochno-vytyazhnaya",
    sourceTitle: "Моноблочные вертикальные",
    ranges: INTEKH_VU_VERTICAL_RANGES,
    noteExtra: "Суффикс «В» в обозначении — вертикальная компоновка по графику производителя.",
  },
  {
    key: "vupr-p",
    series: "ИНТЕХ",
    designationPrefix: "ВУПР",
    designationSuffix: " П",
    title: "потолочная приточная",
    layout: "supply",
    page: "ventilyaczionnye-ustanovki-serii-inte/vu-pritochnaya-potolochnaya",
    sourceTitle: "Потолочные приточные",
    ranges: CEILING_P_RANGES,
  },
  {
    key: "vuvt-p",
    series: "ИНТЕХ",
    designationPrefix: "ВУВТ",
    designationSuffix: " П",
    title: "потолочная вытяжная",
    layout: "exhaust",
    page: "ventilyaczionnye-ustanovki-serii-inte/vu-vytyazhnaya-potolochnaya",
    sourceTitle: "Потолочные вытяжные",
    ranges: CEILING_P_RANGES,
  },
  {
    key: "vuprvt-p",
    series: "ИНТЕХ",
    designationPrefix: "ВУПРВТ",
    designationSuffix: " П",
    title: "потолочная приточно-вытяжная",
    layout: "supplyExhaust",
    page: "ventilyaczionnye-ustanovki-serii-inte/vu-pritochno-vytyazhnaya-potolochnaya",
    sourceTitle: "Потолочные приточно-вытяжные",
    ranges: SMALL_VU_RANGES,
    noteExtra:
      "На официальном графике страницы «Потолочные приточно-вытяжные» обозначение указано как «ВУВТ … П»; в каталоге принято «ВУПРВТ … П» по обозначению страницы (ПТЛ_ИН_ПРВТ).",
  },
  {
    key: "mvu-pr",
    series: "ЭКОТЕХ",
    designationPrefix: "МВУ ПР",
    title: "приточная горизонтальная (МВУ)",
    layout: "supply",
    page: "ventilyaczionnye-ustanovki-serii-ekot/mvu-pritochnaya-ekoteh",
    sourceTitle: "Приточные горизонтальные",
    ranges: INTEKH_MVU_RANGES,
  },
  {
    key: "mvu-vt",
    series: "ЭКОТЕХ",
    designationPrefix: "МВУ ВТ",
    title: "вытяжная горизонтальная (МВУ)",
    layout: "exhaust",
    page: "ventilyaczionnye-ustanovki-serii-ekot/mvu-vytyazhnaya-2",
    sourceTitle: "Вытяжные горизонтальные",
    ranges: INTEKH_MVU_RANGES,
  },
  {
    key: "mvu-prvt",
    series: "ЭКОТЕХ",
    designationPrefix: "МВУ ПРВТ",
    title: "приточно-вытяжная горизонтальная (МВУ)",
    layout: "supplyExhaust",
    page: "ventilyaczionnye-ustanovki-serii-ekot/mvu-pritochno-vytyazhnaya-ekoteh",
    sourceTitle: "Приточно-вытяжные горизонтальные",
    ranges: PRVT_RANGES,
  },
  {
    key: "vu-h",
    series: "ЭКОТЕХ",
    designationPrefix: "ВУ",
    modelQualifier: " (горизонтальная)",
    title: "моноблочная горизонтальная приточно-вытяжная",
    layout: "supplyExhaust",
    page: "ventilyaczionnye-ustanovki-serii-ekot/monoblochnye-gorizontalnye-ekoteh",
    sourceTitle: "Моноблочные горизонтальные",
    ranges: ECOTEH_VU_RANGES,
    noteExtra: "Обозначение по графику производителя — ВУ; уточнение компоновки добавлено в каталоге для отличия моделей.",
  },
  {
    key: "vu-v",
    series: "ЭКОТЕХ",
    designationPrefix: "ВУ",
    modelQualifier: " (вертикальная)",
    title: "моноблочная вертикальная приточно-вытяжная",
    layout: "supplyExhaust",
    page: "ventilyaczionnye-ustanovki-serii-ekot/vu-vertikalnaya-pritochno-vytyazhnaya-2",
    sourceTitle: "Моноблочные вертикальные",
    ranges: ECOTEH_VU_RANGES,
    noteExtra: "Обозначение по графику производителя — ВУ; уточнение компоновки добавлено в каталоге для отличия моделей.",
  },
];

function buildAhuItem(def: AhuTypeDef, min: number, max: number): AhuItem {
  const designation = `${def.designationPrefix} ${min}-${max}${def.designationSuffix ?? ""}`;
  const model = `${def.series} ${designation}${def.modelQualifier ?? ""}`;
  const notes = [
    "Типоразмер и диапазон расхода — по официальному графику «Типоразмер и производительность вентиляционных установок». Остальные аэродинамические характеристики (напор, площадь сечения, допустимая скорость, потери секций), масса, габариты, мощности и цена в открытых материалах не опубликованы — нет данных.",
    "По данным главной страницы intechvent.ru серийные модели выпускаются производительностью от 100 до 100 000 м³/ч; на опубликованных графиках типоразмеров минимальный диапазон — 150–300 м³/ч.",
    def.layout === "supplyExhaust"
      ? "КПД рекуперации — до 87 % (по описанию роторного рекуператора ИНТЕХ на сайте производителя)."
      : "",
    def.series === "ИНТЕХ"
      ? "Встроенная автоматика ИНТЕХ, сенсорная панель оператора, смотровые окна и подсветка; гибкие вставки в комплекте; опционально — фильтр бактерицидной очистки ФБО 1–4 категории и камера рециркуляции."
      : "Отдельный шкаф автоматики ЭКОТЕХ на базе ПЛК; гибкие вставки в комплекте; опционально — фильтр бактерицидной очистки ФБО 1–4 категории и камера рециркуляции.",
    INTECH_PUBLISHED_COMPONENTS_NOTE,
    def.noteExtra ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    id: `intech-${def.series === "ИНТЕХ" ? "inteh" : "ekoteh"}-${def.key}-${min}-${max}`,
    kind: "ahu",
    brand: def.series,
    manufacturer: INTECH_MANUFACTURER,
    model,
    name: `Установка вентиляционная ${def.series} ${def.title} ${designation}`,
    source: `Официальный сайт intechvent.ru — страница «${def.sourceTitle}» (серия ${def.series}), график «Типоразмер и производительность вентиляционных установок»`,
    sourceUrl: `${PRODUCTS_BASE}${def.page}/`,
    documentRevision: "страница сайта; дата публикации по sitemap — 2023-06-09",
    date: "2023-06-09",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    flowMinM3h: min,
    flowMaxM3h: max,
    sections: sectionsFor(def.series, def.layout),
    recoveryEfficiency: def.layout === "supplyExhaust" ? 0.87 : undefined,
    notes,
  };
}

function buildAhusCatalog(): CatalogRecord {
  const items: CatalogItem[] = [];
  for (const def of AHU_TYPES) {
    for (const [min, max] of def.ranges) {
      items.push(buildAhuItem(def, min, max));
    }
  }
  return {
    id: "intech-ahus",
    name: "Вентиляционные установки ИНТЕХ и ЭКОТЕХ (Вентиляционный завод «Интех»)",
    kind: "ahus",
    manufacturer: INTECH_MANUFACTURER,
    source:
      "Официальный сайт intechvent.ru — раздел «Продукция», страницы серий ИНТЕХ и ЭКОТЕХ, графики типоразмеров и производительностей, инструкции по эксплуатации (PDF)",
    sourceUrl: PRODUCTS_BASE,
    date: "2023-06-09",
    version: "публикация сайта (sitemap 2023-06-09)",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

function buildFiltersCatalog(): CatalogRecord {
  const filterSource =
    "Официальный сайт intechvent.ru — страницы «Фильтры для вентиляции» и серий ИНТЕХ/ЭКОТЕХ (описание воздушных фильтров собственного производства)";
  const commonFilter = {
    kind: "filter" as const,
    brand: "ИНТЕХ",
    manufacturer: INTECH_MANUFACTURER,
    source: filterSource,
    sourceUrl: FILTERS_URL,
    documentRevision: "страница сайта; дата публикации по sitemap — 2021-11-24",
    date: "2021-11-24",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified" as const,
    demo: false,
    filterClass: "EU3…H14",
  };
  const bag: FilterItem = {
    ...commonFilter,
    id: "intech-filter-bag",
    model: "Фильтр карманный ИНТЕХ",
    name: "Воздушный фильтр карманный ИНТЕХ",
    notes:
      "Карманное исполнение; класс очистки от EU3 до H14 (по странице комплектующих — от грубой G3–G4 до H14); рамка с уплотнительным профилем, датчик контроля засоренности; собственное производство. Габариты, расход, сопротивление, пылеёмкость и цена в открытых материалах не опубликованы — нет данных.",
  };
  const cassette: FilterItem = {
    ...commonFilter,
    id: "intech-filter-cassette",
    model: "Фильтр кассетный ИНТЕХ",
    name: "Воздушный фильтр кассетный ИНТЕХ",
    notes:
      "Кассетное исполнение; класс очистки от EU3 до H14 (по странице комплектующих — от грубой G3–G4 до H14); датчик контроля засоренности; собственное производство. Габариты, расход, сопротивление, пылеёмкость и цена в открытых материалах не опубликованы — нет данных.",
  };
  const fbo: FilterItem = {
    id: "intech-filter-fbo",
    kind: "filter",
    brand: "ИНТЕХ",
    manufacturer: INTECH_MANUFACTURER,
    model: "Фильтр бактерицидной очистки ФБО ИНТЕХ",
    name: "Фильтр бактерицидной очистки воздуха ФБО",
    source:
      "Официальный сайт intechvent.ru — страница «Фильтры бактерицидной очистки» и паспорт ФБО v1.00 (2023)",
    sourceUrl: FBO_URL,
    documentRevision: "v1.00 (2023); страница сайта — sitemap 2023-06-09",
    date: "2023-06-09",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    filterClass: "УФ, 1–4 категории",
    notes:
      "Бактерицидная обработка воздуха УФ-лампами низкого давления без озона: тип колбы T8, цоколь G13, срок службы ламп 9000 ч; 4 категории интенсивности УФ потока; питание 220 В, 50 Гц; температура обрабатываемого воздуха +10…+35 °C; время выхода на режим менее 1 мин. Габариты и потребляемая мощность — в листе технических данных, в открытых материалах не опубликованы — нет данных.",
  };
  return {
    id: "intech-filters",
    name: "Фильтры ИНТЕХ",
    kind: "filters",
    manufacturer: INTECH_MANUFACTURER,
    source:
      "Официальный сайт intechvent.ru — страницы «Фильтры для вентиляции», «Фильтры бактерицидной очистки» и серий ИНТЕХ/ЭКОТЕХ",
    sourceUrl: FILTERS_URL,
    date: "2021-11-24",
    version: "страницы сайта (sitemap 2021-11-24; паспорт ФБО v1.00 2023)",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items: [bag, cassette, fbo],
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

function buildValvesCatalog(): CatalogRecord {
  const valve: ValveItem = {
    id: "intech-valve-louver",
    kind: "valve",
    brand: "ИНТЕХ",
    manufacturer: INTECH_MANUFACTURER,
    model: "Клапан-жалюзи ИНТЕХ",
    name: "Клапан-жалюзи прямоугольного сечения ИНТЕХ/ЭКОТЕХ",
    source:
      "Официальный сайт intechvent.ru — страницы «Клапан-жалюзи», «Приводы вентиляции» и серий ИНТЕХ/ЭКОТЕХ",
    sourceUrl: VALVE_URL,
    documentRevision: "страница сайта; дата публикации по sitemap — 2021-11-24",
    date: "2021-11-24",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    valveType: "airDamper",
    actuator:
      "Электропривод Lufberg (Швейцария) с возвратной пружиной; приводы без пружины 2/4/8/16/24/32 Н·м, с возвратной пружиной 5/10/15 Н·м",
    notes:
      "Клапан-жалюзи прямоугольного сечения: корпус и жалюзи с резиновыми уплотнителями, ручной или электрический привод; в северном исполнении корпус утеплён, на лопатках и по периметру установлен греющий кабель; сохраняет работоспособность при любой пространственной ориентации. Размеры, сопротивление, Kv и напряжение в открытых материалах не опубликованы — нет данных.",
  };
  return {
    id: "intech-valves",
    name: "Клапаны и арматура ИНТЕХ",
    kind: "valves",
    manufacturer: INTECH_MANUFACTURER,
    source:
      "Официальный сайт intechvent.ru — страницы «Клапан-жалюзи», «Приводы вентиляции» и серий ИНТЕХ/ЭКОТЕХ",
    sourceUrl: VALVE_URL,
    date: "2021-11-24",
    version: "страницы сайта (sitemap 2021-11-24)",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items: [valve],
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

function buildSilencersCatalog(): CatalogRecord {
  const silencers: SilencerItem[] = [500, 1000].map((length) => ({
    id: `intech-silencer-${length}`,
    kind: "silencer",
    brand: "ИНТЕХ",
    manufacturer: INTECH_MANUFACTURER,
    model: `Шумоглушитель ИНТЕХ ${length} мм`,
    name: `Шумоглушитель вентиляционной установки ИНТЕХ, секция ${length} мм`,
    source:
      "Официальный сайт intechvent.ru — страницы серий ИНТЕХ и ЭКОТЕХ (описание шумоглушителей собственного производства)",
    sourceUrl: SERIES_INTEKH_URL,
    documentRevision: "страница сайта; дата публикации по sitemap — 2022-03-27",
    date: "2022-03-27",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified" as const,
    demo: false,
    lengthMm: length,
    notes:
      "Изготавливается из звукопоглощающего материала СТОПзвук с применением рассекателей воздушного потока; длина секции 500 или 1000 мм (описание серии ИНТЕХ/ЭКОТЕХ). Форма сечения, номинальный расход, сопротивление, снижение шума, масса и цена в открытых материалах не опубликованы — нет данных.",
  }));
  return {
    id: "intech-silencers",
    name: "Шумоглушители ИНТЕХ",
    kind: "silencers",
    manufacturer: INTECH_MANUFACTURER,
    source:
      "Официальный сайт intechvent.ru — страницы серий ИНТЕХ и ЭКОТЕХ (раздел «Шумоглушители»)",
    sourceUrl: SERIES_INTEKH_URL,
    date: "2022-03-27",
    version: "страницы сайта (sitemap 2022-03-27)",
    verifiedAt: INTECH_VERIFIED_AT,
    verificationStatus: "verified",
    demo: false,
    items: silencers,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

/** Проверенные встроенные каталоги Вентиляционного завода «Интех». */
export const INTECH_CATALOGS: CatalogRecord[] = [
  buildAhusCatalog(),
  buildFiltersCatalog(),
  buildValvesCatalog(),
  buildSilencersCatalog(),
];

export { PRODUCTS_BASE as INTECH_PRODUCTS_BASE, SERIES_EKOTEH_URL, SERIES_INTEKH_URL };
