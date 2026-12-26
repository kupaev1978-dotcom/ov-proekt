/**
 * Отчёт о верификации нормативной базы (фаза 11): инвентаризация значений со статусом
 * «проверено / требует сверки», реестр документов и перечень эталонных примеров расчёта.
 */

import {
  ACOUSTICS_SOURCE,
  ACOUSTICS_VERIFIED_AT,
  ACOUSTICS_VERIFIED_SOURCE,
  DUCT_ATTENUATION_CLASSES,
  FAN_SPECTRUM_SHAPE_DB,
  HVAC_NOISE_CORRECTION_DB,
  NOISE_LIMIT_PRESETS,
  SILENCER_SPECTRUM_SHAPE,
  TONAL_NOISE_CORRECTION_DB,
} from "./acoustics";
import { CLIMATE_CITIES, CLIMATE_DATE } from "./climate";
import {
  DUCT_FITTINGS,
  DUCT_MATERIALS,
  DUCT_SORTAMENT_SOURCE,
  DUCT_STEEL_THICKNESS_BY_SIZE,
  DUCT_VELOCITY_LIMITS,
  EQUIPMENT_LOSS_PRESETS,
  RECT_SIDE_STEPS_MM,
  ROUND_DIAMETERS_MM,
} from "./ducts";
import { ENVELOPE_KINDS } from "./envelope";
import {
  HYDRAULICS_DEFAULTS,
  HYDRAULICS_SOURCE,
  PIPE_MATERIALS,
  PIPE_VELOCITY_LIMITS,
  WATER_PROPERTIES,
} from "./hydraulics";
import { MICROCLIMATE_DATE, PURPOSE_MICROCLIMATE } from "./microclimate";
import { NATURAL_VENT_SOURCE } from "./naturalVentilation";
import { PEOPLE_GAINS } from "./people";
import {
  MGN_DEFAULTS,
  NORM_LIFT_SHAFT_PRESSURE_MAX_PA,
  NORM_MIN_OPEN_VELOCITY_MS,
  NORM_MIN_OPEN_VELOCITY_SAFE_ZONE_MS,
  NORM_PRESSURE_MAX_PA,
  NORM_PRESSURE_MIN_PA,
  PRESSURIZATION_DEFAULTS,
  PRESSURIZATION_SOURCE,
} from "./pressurization";
import { purposeLabel } from "./purposes";
import { PURPOSE_NORMS, type PurposeNorm } from "./purposes";
import { NORM_REGISTRY, registryCoverage, type NormDocumentEntry } from "./registry";
import {
  CORRIDOR_INLET_SEGMENT_M,
  CORRIDOR_MAX_LENGTH_M,
  DOOR_PRESSURE_MAX_PA,
  NEGATIVE_IMBALANCE_MAX_PERCENT,
  SMOKE_AREA_PER_INLET_M2,
  SMOKE_DEFAULTS,
  SMOKE_FAN_EXECUTIONS,
  SMOKE_SOURCE,
  SMOKE_ZONE_MAX_AREA_M2,
  VALVE_MIN_SMOKE_RESISTANCE_M3KG,
} from "./smoke";
import { SOLAR_ORIENTATION } from "./solar";

export type ItemStatus = "verified" | "needs_check";

export interface VerificationItem {
  id: string;
  group: string;
  name: string;
  document: string;
  edition: string;
  clause: string;
  status: ItemStatus;
  source: string;
  date: string;
  valueSummary?: string;
  comment?: string;
}

export interface VerificationGroup {
  id: string;
  title: string;
  items: VerificationItem[];
  verified: number;
  needsCheck: number;
}

export interface VerificationBenchmark {
  id: string;
  title: string;
  module: string;
  reference: string;
  testFile: string;
  note: string;
}

export interface VerificationSummary {
  total: number;
  verified: number;
  needsCheck: number;
  documents: number;
  documentsVerified: number;
  benchmarks: number;
}

export interface VerificationReport {
  generatedAt: string;
  summary: VerificationSummary;
  groups: VerificationGroup[];
  registry: NormDocumentEntry[];
  benchmarks: VerificationBenchmark[];
}

const VERIFY_DATE = "2026-12-26";
const FIRE_VERIFY_DATE = "2026-12-26";

const SP7_EDITION = "2013, изм. 1–3";
const SP7_SOURCE =
  "СП 7.13130.2013 с изм. № 1–3 (полный текст с изм. № 3, firefinder.ru/normativka/sp-7-13130-2013, PDF; изм. № 3 утв. приказом МЧС России от 27.03.2025 № 251, введено 01.07.2025)";
const SP59_EDITION = "2020, изм. 1–4";
const SP59_SOURCE =
  "СП 59.13330.2020 с изм. № 1–4 (tiflocentre.ru/documents/sp59-13330-2020.php, PDF; изм. № 4 утв. приказом Минстроя России от 27.12.2024 № 938/пр)";
const SP1_EDITION = "2020, изм. 1–3";
const SP1_SOURCE =
  "СП 1.13130.2020 с изм. № 1–3 (firefinder.ru/normativka/sp-1-13130-2020, PDF; изм. № 3 утв. приказом МЧС России от 16.06.2025 № 502, начало действия 03.07.2025)";
const SP113_EDITION = "2023, изм. 1–4";
const SP113_SOURCE =
  "СП 113.13330.2023 с изм. № 1–4 (tiflocentre.ru/documents/sp_113.13330.2023.php; изм. № 4 утв. приказом Минстроя России от 02.09.2026 № 584/пр)";
const SP12_EDITION = "2009, изм. 1";
const SP12_SOURCE =
  "СП 12.13130.2009 с изм. № 1 (firefinder.ru/normativka/sp-12-13130-2009; приказ МЧС России от 25.03.2009 № 182, изм. № 1 — приказ от 09.12.2010 № 643)";
const SP484_SOURCE =
  "СП 484.1311500.2020 с изм. № 1 (firefinder.ru/normativka/sp-484-1311500-2020; изм. № 1 утв. приказом МЧС России от 27.03.2025 № 252, введено 01.09.2025)";
const SP486_SOURCE =
  "СП 486.1311500.2020 с изм. № 1 (firefinder.ru/normativka/sp-486-1311500-2020; изм. № 1 утв. приказом МЧС России от 16.05.2025 № 417, введено 16.06.2025)";
const SP52_SOURCE =
  "СП 52.13330.2016 с изм. № 1, 2 (firefinder.ru/normativka/sp-52-13330-2016; изм. № 2 утв. приказом Минстроя России от 28.12.2021 № 1029/пр)";
const SP271_SOURCE =
  "СП 271.1325800.2016 (ecotvet.ru/npa/svpr/SP_271_1325800_2016; утв. приказом Минстроя России от 16.12.2016 № 959/пр)";
const GOST53300_SOURCE =
  "ГОСТ Р 53300-2009 с изм. № 1 (2020) и поправкой от 02.10.2024 (firefinder.ru/normativka/gost-r-53300-2009; изм. № 1 — приказ Росстандарта от 19.12.2019 № 1501-ст)";
const GOST53302_SOURCE =
  "ГОСТ Р 53302-2009 с изм. № 1 (normadocs.ru/gost_r_53302-2009; утв. приказом Росстандарта от 18.02.2009 № 78-ст, изм. № 1 — приказ от 09.12.2013 № 2216-ст)";
const GOST12004_SOURCE =
  "ГОСТ 12.1.004-91 с изм. № 1 (firefinder.ru/normativka/gost-12-1-004-91; утв. постановлением Госстандарта СССР от 14.06.1991 № 875)";

/** Эталонные примеры расчётов, проверяемые в автотестах (src/core/benchmarks.test.ts и др.). */
export const VERIFICATION_BENCHMARKS: VerificationBenchmark[] = [
  {
    id: "air-sensible",
    title: "Расход по явным теплоизбыткам: L = Q / (ρ·c·Δt)",
    module: "src/core/airExchange.ts",
    reference: "Q = 5000 Вт, ρ = 1,2 кг/м³, c = 1,005 кДж/(кг·К), Δt = 5 К → L = 5000 / (1,2·1,005·1000·5)·3600 ≈ 2985 м³/ч",
    testFile: "src/core/benchmarks.test.ts",
    note: "Ручной эталон; проверяется функция flowFromSensibleHeat и полный calcAirExchange.",
  },
  {
    id: "heat-loss-wall",
    title: "Теплопотери через стену: Q = A·Δt / R",
    module: "src/core/heatLoss.ts",
    reference: "A = 10 м², R = 2,0 м²·К/Вт, t_в = 20 °C, t_н = −20 °C → Q = 10·40 / 2 = 200 Вт",
    testFile: "src/core/benchmarks.test.ts",
    note: "Ручной эталон по формуле СП 50.13330 / СП 60.13330.",
  },
  {
    id: "id-enthalpy",
    title: "Энтальпия влажного воздуха: h = 1,006·t + d·(2501 + 1,86·t)",
    module: "src/core/id.ts",
    reference: "t = 20 °C, d = 10 г/кг → h = 1,006·20 + 0,010·(2501 + 1,86·20) = 45,492 кДж/кг",
    testFile: "src/core/benchmarks.test.ts",
    note: "Проверка стандартного соотношения и точки по t и φ.",
  },
  {
    id: "duct-friction",
    title: "Трение в воздуховоде по Альтшулю и динамическое давление",
    module: "src/core/aerodynamics.ts",
    reference: "L = 1000 м³/ч, d = 0,315 м, l = 10 м, сталь 0,0001 м: v = L/(3600·F); λ = 0,11·(k/d + 68/Re)^0,25; Δp = λ·l/d·ρv²/2",
    testFile: "src/core/benchmarks.test.ts",
    note: "Эталон ручного расчёта для круглого участка.",
  },
  {
    id: "duct-corridor",
    title: "Дымоудаление из коридора: G = k·A_д·√H_д",
    module: "src/core/smoke.ts",
    reference: "k = 1,2; A_д = 2,52 м²; H_д = 2,1 м → G = 1,2·2,52·√2,1 ≈ 4,38 кг/с",
    testFile: "src/core/benchmarks.test.ts",
    note: "Ручной эталон коридорной формулы (МР к СП 7.13130.2013).",
  },
  {
    id: "press-door-flow",
    title: "Расход через открытые двери подпора: L = 3600·v·F",
    module: "src/core/pressurization.ts",
    reference: "v = 1,3 м/с; 1 дверь 1,2×2,1 м → F = 2,52 м² → L = 3600·1,3·2,52 = 11 793,6 м³/ч",
    testFile: "src/core/benchmarks.test.ts",
    note: "Ручной эталон; проверяется openDoorFlowM3h при открытых дверях.",
  },
  {
    id: "natural-stack",
    title: "Тепловой и ветровой напор естественной вентиляции",
    module: "src/core/naturalVentilation.ts",
    reference: "h = 6 м, t_н = 20 °C, t_в = 24 °C, v = 3 м/с, C_в = 0,6: ρ = 353/(t+273,15); Δp_т = g·h·(ρ_н−ρ_в); Δp_в = 0,5·ρ_н·v²·C_в",
    testFile: "src/core/benchmarks.test.ts",
    note: "Ручной эталон по формулам ядра.",
  },
  {
    id: "acoustics-weighted",
    title: "Коррекция А и восстановление октавного спектра по L_A",
    module: "src/core/acoustics.ts",
    reference: "Сумма октавных уровней с коррекцией А [−26,2; −16,1; −8,6; −3,2; 0; +1,2; +1,0; −1,1] должна совпадать с паспортным L_A",
    testFile: "src/core/benchmarks.test.ts",
    note: "Проверка нормировки спектра; пределы СП 51.13330.2011 (таблица 1, с изм. № 1–4) — в реестре со статусом verified.",
  },
  {
    id: "hvac-water-flow",
    title: "Расход воды чиллера: G = 3,6·Q / (c·ΔT)",
    module: "src/core/hvac.ts",
    reference: "Q = 100 кВт, ΔT = 5 К, c = 4,186 кДж/(кг·К) → G = 100·3,6 / (4,186·5) ≈ 17,2 м³/ч",
    testFile: "src/core/benchmarks.test.ts",
    note: "Ручной эталон; проверяется через evaluateChiller.",
  },
  {
    id: "hydraulics-pump",
    title: "Гидравлика: потери на трение, требуемый напор и Kv балансировочного клапана",
    module: "src/core/hydraulics.ts",
    reference: "Δp = λ·(l/d)·ρv²/2 + Σζ·ρv²/2; Kv = G/√(Δp_бар); H_насоса = H_сети·(1 + запас/100)",
    testFile: "src/core/hydraulics.test.ts",
    note: "Эталон ручного расчёта для водяной сети и подбора насоса.",
  },
];

function makeItem(
  id: string,
  group: string,
  name: string,
  document: string,
  edition: string,
  clause: string,
  status: ItemStatus,
  source: string,
  date: string,
  valueSummary?: string,
  comment?: string,
): VerificationItem {
  return { id, group, name, document, edition, clause, status, source, date, valueSummary, comment };
}

function buildGroups(): VerificationGroup[] {
  const groups: VerificationGroup[] = [];
  let seq = 0;
  const group = (id: string, title: string, items: VerificationItem[]): VerificationGroup => {
    const verified = items.filter((i) => i.status === "verified").length;
    return { id, title, items, verified, needsCheck: items.length - verified };
  };
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  // 1. Назначения помещений (NormativeValue)
  {
    const items: VerificationItem[] = [];
    const fields: { key: keyof PurposeNorm; label: string }[] = [
      { key: "airChangesSupply", label: "Кратность притока" },
      { key: "airChangesExhaust", label: "Кратность вытяжки" },
      { key: "normPerPersonM3h", label: "Норма на человека" },
      { key: "normPerAreaM3h", label: "Норма на площадь" },
    ];
    for (const p of PURPOSE_NORMS) {
      for (const f of fields) {
        const v = p[f.key];
        if (!v || typeof v !== "object") continue;
        items.push(
          makeItem(
            nextId("purpose"),
            "purposes",
            `${p.label} — ${f.label}`,
            v.document,
            v.edition,
            v.clause,
            v.status,
            v.source,
            v.date,
            `${v.value} ${v.unit}`,
            v.comment,
          ),
        );
      }
    }
    groups.push(group("purposes", "Назначения помещений (кратности и удельные нормы)", items));
  }

  // 2. Микроклимат
  {
    const items = PURPOSE_MICROCLIMATE.map((m) =>
      makeItem(
        nextId("microclimate"),
        "microclimate",
        `${purposeLabel(m.purpose)} — микроклимат`,
        "СанПиН 1.2.3685-21 (ред. 24.12.2025); СП 60.13330.2020 (с изм. 1–3)",
        "2025 (ред.) / 2020, изм. 1–3",
        "таблицы 5.27, 5.28; п. 5.1 СП 60",
        m.status,
        m.source,
        MICROCLIMATE_DATE,
        `t хол. ${m.tColdC} °C, t теп. ${m.tWarmC} °C, φ ${m.rhPercent} %, v ${m.velocityMs} м/с, инфильтрация ${m.infiltrationAirChanges} 1/ч`,
        "Значение принято как расчётное (допущение); СанПиН устанавливает диапазоны оптимальных и допустимых параметров — требуется сверка с проектом.",
      ),
    );
    groups.push(group("microclimate", "Внутренний микроклимат помещений", items));
  }

  // 3. Тепловыделения людей
  {
    const items = Object.values(PEOPLE_GAINS).map((g) =>
      makeItem(
        nextId("people"),
        "people",
        `Люди — ${g.label}`,
        "Справочные данные (не норматив СанПиН/СП 60)",
        "—",
        "справочная таблица",
        g.status,
        g.source,
        VERIFY_DATE,
        `явная ${g.sensibleW} Вт, полная ${g.totalW} Вт, влага ${g.moistureGPerH} г/(ч·чел), поправка ${g.sensibleSlopePerK * 100} %/К`,
        "Тепловыделения людей не нормируются СанПиН 1.2.3685-21 и СП 60.13330.2020; приняты как допущение и требуют сверки со справочной литературой.",
      ),
    );
    groups.push(group("people", "Тепловлажностные выделения людей", items));
  }

  // 4. Солнечная радиация
  {
    const items = SOLAR_ORIENTATION.map((s) =>
      makeItem(
        nextId("solar"),
        "solar",
        `Солнечная радиация — ${s.label}`,
        "СП 131.13330.2025; методика теплопоступлений",
        "2025",
        "раздел 13; справочная таблица",
        s.status,
        s.source,
        VERIFY_DATE,
        `${s.qWm2} Вт/м² остекления`,
        "Ориентировочное значение для 56° с.ш.; расчёт по данным СП 131 (раздел 13) и методике теплопоступлений требует сверки.",
      ),
    );
    groups.push(group("solar", "Солнечная радиация через остекление", items));
  }

  // 5. Ограждающие конструкции
  {
    const items = ENVELOPE_KINDS.map((e) =>
      makeItem(
        nextId("envelope"),
        "envelope",
        `${e.label} — сопротивление теплопередаче по умолчанию`,
        "СП 50.13330.2024; СП 60.13330.2020 (с изм. 1–3)",
        "2024 / 2020, изм. 1–3",
        "п. 5.2, ф. (5.1), табл. 3; значение по умолчанию — допущение",
        e.status,
        e.source,
        VERIFY_DATE,
        `${e.defaultR} м²·К/Вт`,
        "Значение по умолчанию принято как типовое для примера; нормируемое R_о^тр определяется по формуле (5.1) и таблице 3 СП 50.13330.2024 в зависимости от ГСОП.",
      ),
    );
    groups.push(group("envelope", "Ограждающие конструкции и теплопотери", items));
  }

  // 6. Климат
  {
    const items = CLIMATE_CITIES.map((c) =>
      makeItem(
        nextId("climate"),
        "climate",
        `Климат — ${c.city}`,
        "СП 131.13330.2025",
        "2025",
        "раздел 16; табл. 5.1 (Б, 0,92) и 6.1 (А, 0,95); энтальпия — по i-d-диаграмме",
        c.status ?? "needs_check",
        c.source ?? "СП 131.13330.2025 — справочные значения",
        c.verifiedAt ?? CLIMATE_DATE,
        `Б: t ${c.cold.tC} °C, h ${c.cold.hKJkg} кДж/кг, ветер ${c.cold.windMs ?? "—"} м/с; А: t ${c.warm.tC} °C, h ${c.warm.hKJkg} кДж/кг, ветер ${c.warm.windMs ?? "—"} м/с; p ${c.pressurePa ?? 101325} Па`,
        c.comment,
      ),
    );
    groups.push(group("climate", "Климатические данные городов", items));
  }

  // 7. Воздуховоды и арматура
  {
    const items: VerificationItem[] = [];
    for (const m of DUCT_MATERIALS) {
      items.push(
        makeItem(
          nextId("duct"),
          "ducts",
          `Материал — ${m.label} (шероховатость)`,
          "СП 60.13330.2020 (с изм. 1–3); справочники аэродинамики",
          "2020, изм. 1–3",
          "справочное значение",
          m.status,
          m.source,
          VERIFY_DATE,
          `${m.roughnessM * 1000} мм`,
          "Эквивалентная шероховатость — справочная величина; табличного значения в СП 60 нет, требуется сверка со справочником.",
        ),
      );
    }
    for (const f of DUCT_FITTINGS) {
      items.push(
        makeItem(
          nextId("duct"),
          "ducts",
          `Фасонная часть — ${f.label} (ζ)`,
          "СП 60.13330.2020 (с изм. 1–3); справочники аэродинамики",
          "2020, изм. 1–3",
          "справочное значение",
          f.status,
          f.source,
          VERIFY_DATE,
          `ζ = ${f.zeta}`,
          "Коэффициент местного сопротивления — справочная величина; табличного значения в СП 60 нет, требуется сверка со справочником.",
        ),
      );
    }
    for (const v of DUCT_VELOCITY_LIMITS) {
      items.push(
        makeItem(nextId("duct"), "ducts", `Допустимая скорость — ${v.label}`, v.limit.document, v.limit.edition, v.limit.clause, v.limit.status, v.limit.source, v.limit.date, `${v.limit.value} ${v.limit.unit}`),
      );
    }
    items.push(
      makeItem(
        nextId("duct"),
        "ducts",
        "Сортамент круглых воздуховодов",
        "ГОСТ / сортамент производителя",
        "—",
        "справочный сортамент",
        "needs_check",
        DUCT_SORTAMENT_SOURCE,
        VERIFY_DATE,
        `${ROUND_DIAMETERS_MM.length} диаметров 100…2500 мм`,
        "Стандартный ряд диаметров принят по сортаменту производителей и ГОСТ; СП 60 ряд не устанавливает — требуется сверка с ГОСТ/сортаментом.",
      ),
    );
    items.push(
      makeItem(
        nextId("duct"),
        "ducts",
        "Сортамент прямоугольных воздуховодов",
        "ГОСТ / сортамент производителя",
        "—",
        "справочный сортамент",
        "needs_check",
        DUCT_SORTAMENT_SOURCE,
        VERIFY_DATE,
        `стороны ${RECT_SIDE_STEPS_MM.length} типоразмеров, отношение сторон ≤ 4`,
        "Ряд сторон принят по сортаменту производителей и ГОСТ; СП 60 ряд не устанавливает — требуется сверка с ГОСТ/сортаментом.",
      ),
    );
    for (const t of DUCT_STEEL_THICKNESS_BY_SIZE) {
      items.push(
        makeItem(
          nextId("duct"),
          "ducts",
          `Толщина стали воздуховода — до ${Number.isFinite(t.maxDimensionMm) ? t.maxDimensionMm : "> 2000"} мм`,
          "ГОСТ 14918; СП 60.13330.2020 (с изм. 1–3)",
          "2020, изм. 1–3",
          "справочная таблица",
          t.status,
          t.source,
          VERIFY_DATE,
          `${t.thicknessMm} мм`,
          "Ориентировочная таблица толщин; требуется сверка с ГОСТ и сортаментом производителя.",
        ),
      );
    }
    for (const p of EQUIPMENT_LOSS_PRESETS) {
      items.push(
        makeItem(
          nextId("duct"),
          "ducts",
          `Потери в оборудовании — ${p.label}`,
          "СП 60.13330.2020 (с изм. 1–3); каталоги",
          "2020, изм. 1–3",
          "справочный пресет",
          p.status,
          p.source,
          VERIFY_DATE,
          `${p.pressurePa} Па`,
          "Ориентировочное значение для графы «потери в оборудовании»; уточняется по каталогу производителя.",
        ),
      );
    }
    groups.push(group("ducts", "Воздуховоды, фасонные части и арматура", items));
  }

  // 8. Дымоудаление
  {
    const items = [
      makeItem(
        nextId("smoke"),
        "smoke",
        "Методика расчёта дымоудаления (конвективная колонка, коридор, паркинг)",
        "МР к СП 7.13130.2013 (МД 137-13)",
        "2013",
        "раздел 7 / МР",
        "needs_check",
        SMOKE_SOURCE,
        VERIFY_DATE,
        `F очага ${SMOKE_DEFAULTS.fireAreaM2} м², ψ_уд ${SMOKE_DEFAULTS.burnRateKgM2s} кг/(м²·с), Q_н ${SMOKE_DEFAULTS.heatOfCombustionKJkg} кДж/кг`,
        "Методики МР к СП 7.13130.2013 не сверялись; нормативные пределы СП 7 сверены отдельными строками.",
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Температура дымового слоя и плотность дыма",
        "МР к СП 7.13130.2013",
        "—",
        "формулы (7)–(8) МР",
        "needs_check",
        SMOKE_SOURCE,
        VERIFY_DATE,
        `α = 0,01163·exp(0,0023·T)`,
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Подсосы через закрытые клапаны — минимальное сопротивление дымогазопроницанию",
        "СП 7.13130.2013",
        SP7_EDITION,
        "п. 7.5, формула (3)",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        `S_dm ≥ ${VALVE_MIN_SMOKE_RESISTANCE_M3KG} м³/кг (2,4·10³); ΔG_кл = F_кл·√(ΔP/S_dm)`,
        "Формула ядра совпадает с формулой (3) с учётом (n−1) закрытых клапанов; фактическое S_dm принимать по протоколам испытаний.",
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Подсосы через стенки шахты — коэффициент f",
        "СП 7.13130.2013; справочные данные",
        SP7_EDITION,
        "справочно (норматив формулу не задаёт)",
        "needs_check",
        SMOKE_SOURCE,
        VERIFY_DATE,
        `ΔL_ш = f·P_c^0,65·A_ш; f = 0,009 (класс B) / 0,027 (класс A) л/(с·м²)`,
        "Расчётная зависимость и коэффициент f приняты по справочным данным, требуют сверки.",
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Площадь помещения на одно дымоприёмное устройство и дымовая зона",
        "СП 7.13130.2013",
        SP7_EDITION,
        "п. 7.9",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        `≤ ${SMOKE_AREA_PER_INLET_M2} м² на дымоприёмник; дымовая зона ≤ ${SMOKE_ZONE_MAX_AREA_M2} м²`,
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Шаг расстановки дымоприёмников в коридоре",
        "СП 7.13130.2013",
        SP7_EDITION,
        "п. 7.8",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        `прямой ${CORRIDOR_INLET_SEGMENT_M.straight} м; угловой ${CORRIDOR_INLET_SEGMENT_M.angled} м; кольцевой ${CORRIDOR_INLET_SEGMENT_M.ring} м`,
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Длина коридора и площадь дымовой зоны",
        "СП 7.13130.2013",
        SP7_EDITION,
        "п. 7.4",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        `коридор ≤ ${CORRIDOR_MAX_LENGTH_M} м; дымовая зона ≤ ${SMOKE_ZONE_MAX_AREA_M2} м²`,
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Отрицательный дисбаланс и перепад давления на закрытых дверях эвакуационных выходов",
        "СП 7.13130.2013",
        SP7_EDITION,
        "п. 7.4",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        `отрицательный дисбаланс ≤ ${NEGATIVE_IMBALANCE_MAX_PERCENT} %; перепад на закрытых дверях ≤ ${DOOR_PRESSURE_MAX_PA} Па`,
        "В ГОСТ Р 53300-2009 (табл. 1, п. 11) указано 15 % — расхождение с п. 7.4 СП 7; применять СП 7.",
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Компенсирующий приток — доля от расхода дыма",
        "СП 7.13130.2013; АВОК 5.5.1",
        SP7_EDITION,
        "п. 7.4 (предел дисбаланса); доля притока — допущение",
        "needs_check",
        SMOKE_SOURCE,
        VERIFY_DATE,
        `${SMOKE_DEFAULTS.compensationRatio * 100} % (диапазон 70…100 %)`,
        "Норматив ограничивает отрицательный дисбаланс (≤ 30 %), но не задаёт долю компенсации; 70…100 % и 85 % по умолчанию — расчётное допущение.",
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Исполнения вентиляторов дымоудаления (пределы огнестойкости)",
        "СП 7.13130.2013; ГОСТ Р 53302-2009",
        `${SP7_EDITION} / 2009, изм. 1`,
        "п. 7.11 а; ГОСТ Р 53302 п. 3.2.2",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        SMOKE_FAN_EXECUTIONS.map((e) => e.label).join("; "),
        "Ряд исполнений по п. 7.11 а; критерий потери функциональной способности — снижение подачи > 15 % или давления > 10 % (ГОСТ Р 53302 п. 3.2.2).",
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Управление и электроснабжение противодымной вентиляции",
        "СП 7.13130.2013",
        SP7_EDITION,
        "пп. 7.20–7.22",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        "опережение вытяжки 20–30 с; отключение общеобменной вентиляции; без тепловых расцепителей; преобразователи частоты — по ГОСТ Р 53302; вентиляторы без встроенных термоконтактов",
        "Оценка технического состояния — по ГОСТ Р 53300 (п. 7.21).",
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Компенсирующий приток, КИД и защита от избыточного давления",
        "СП 7.13130.2013",
        SP7_EDITION,
        "п. 7.16; пп. 8.8–8.10",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        "перепад на закрытых дверях эвакуационных выходов ≤ 150 Па; КИД и рассечки для сброса избытка; компенсирующий приток в нижнюю часть помещений",
        "Баланс притока и вытяжки и подбор КИД выполняются проектом; расход через КИД учитывается в балансе (п. 8.10).",
      ),
      makeItem(
        nextId("smoke"),
        "smoke",
        "Скорости в клапанах и шахте",
        "СП 7.13130.2013",
        SP7_EDITION,
        "справочно (норматив не задаёт)",
        "needs_check",
        SMOKE_SOURCE,
        VERIFY_DATE,
        `клапан ≤ ${SMOKE_DEFAULTS.maxValveVelocityMs} м/с; шахта ≤ ${SMOKE_DEFAULTS.shaftMaxVelocityMs} м/с`,
        "Значения по умолчанию приняты справочно и редактируются в расчёте.",
      ),
    ];
    groups.push(group("smoke", "Дымоудаление", items));
  }

  // 9. Подпор и МГН
  {
    const items = [
      makeItem(
        nextId("press"),
        "pressurization",
        "Нормативный диапазон избыточного давления при закрытых дверях",
        "СП 7.13130.2013",
        SP7_EDITION,
        "п. 7.15; п. 7.16 б",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        `${NORM_PRESSURE_MIN_PA}…${NORM_PRESSURE_MAX_PA} Па; в шахтах лифтов 20…${NORM_LIFT_SHAFT_PRESSURE_MAX_PA} Па; на закрытых дверях эвакуационных выходов ≤ ${DOOR_PRESSURE_MAX_PA} Па`,
        "Предел 150 Па на закрытых дверях — п. 7.4, 7.16; в шахтах лифтов — 20…70 Па (п. 7.16 б).",
      ),
      makeItem(
        nextId("press"),
        "pressurization",
        "Минимальная скорость в открытом дверном проёме",
        "СП 7.13130.2013",
        SP7_EDITION,
        "п. 7.15",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        `${NORM_MIN_OPEN_VELOCITY_MS} м/с — тамбур-шлюзы и лифтовые холлы; ${NORM_MIN_OPEN_VELOCITY_SAFE_ZONE_MS} м/с — безопасные зоны; завесы 10 м/с и толщина струи 0,03 м`,
        "Проверяется в ядре: для зон безопасности МГН требуется 1,5 м/с.",
      ),
      makeItem(
        nextId("press"),
        "pressurization",
        "Ширина эвакуационных выходов и двери в зону МГН",
        "СП 59.13330.2020; СП 1.13130.2020",
        `${SP59_EDITION} / ${SP1_EDITION}`,
        "пп. 6.2.4, 6.2.21 СП 59; п. 4.2.19 СП 1",
        "verified",
        `${SP59_SOURCE}; ${SP1_SOURCE}`,
        FIRE_VERIFY_DATE,
        "эвакуационный выход ≥ 1,2 м (более 15 МГН групп М2–М4); для группы М4 — ≥ 0,9 м; дверной проём ≥ 0,9 м",
        "Для помещений с 50 эвакуирующимися и более — ≥ 1,2 м (СП 1.13130.2020 п. 4.2.19).",
      ),
      makeItem(
        nextId("press"),
        "pressurization",
        "Предельное усилие открывания двери для МГН",
        "СП 59.13330.2020",
        SP59_EDITION,
        "п. 6.1.5",
        "verified",
        SP59_SOURCE,
        FIRE_VERIFY_DATE,
        `не более ${MGN_DEFAULTS.maxDoorForceN} Нм (в расчёте принято ${MGN_DEFAULTS.maxDoorForceN} Н)`,
        "Единица в тексте норматива — «Нм»; в СП 1.13130.2020 п. 5.2.3 — 50 Нм для зданий дошкольных образовательных организаций.",
      ),
      makeItem(
        nextId("press"),
        "pressurization",
        "Предельное усилие открывания двери (обычные двери)",
        "СП 1.13130.2020",
        SP1_EDITION,
        "общее значение в норме не установлено",
        "needs_check",
        PRESSURIZATION_SOURCE,
        VERIFY_DATE,
        `${PRESSURIZATION_DEFAULTS.maxDoorForceN} Н — принятое допущение`,
        "СП 1.13130.2020 п. 5.2.3 устанавливает 50 Нм только для дошкольных образовательных организаций; 100 Н принято допущением и редактируется.",
      ),
      makeItem(
        nextId("press"),
        "pressurization",
        "Коэффициент расхода μ и неплотности дверей",
        "СП 7.13130.2013; расчётные допущения",
        SP7_EDITION,
        "допущения (норматив не задаёт)",
        "needs_check",
        PRESSURIZATION_SOURCE,
        VERIFY_DATE,
        `μ = ${PRESSURIZATION_DEFAULTS.dischargeCoefficient}; щель ${PRESSURIZATION_DEFAULTS.doorGapMm} мм, порог ${PRESSURIZATION_DEFAULTS.thresholdGapMm} мм`,
      ),
      makeItem(
        nextId("press"),
        "pressurization",
        "Зона безопасности МГН — площадь и минимальные размеры",
        "СП 59.13330.2020; методика [5]",
        SP59_EDITION,
        "п. 6.2.26, таблица Б.2",
        "needs_check",
        PRESSURIZATION_SOURCE,
        VERIFY_DATE,
        `${MGN_DEFAULTS.areaPerPlaceM2} м²/место; ${MGN_DEFAULTS.minWidthM}×${MGN_DEFAULTS.minWidthM} м — допущение`,
        "Норматив задаёт расчёт площади по числу мест (таблица Б.2) и методике [5] (приказ МЧС России от 30.06.2009 № 382); 3 м²/место и 1,5×1,5 м прямо в тексте не установлены.",
      ),
      makeItem(
        nextId("press"),
        "pressurization",
        "Зона безопасности МГН — выделение, связь и ширина двери",
        "СП 59.13330.2020",
        SP59_EDITION,
        "пп. 6.2.25, 6.2.27, 6.2.28, 6.5.8; п. 6.1.5",
        "verified",
        SP59_SOURCE,
        FIRE_VERIFY_DATE,
        "не менее одной пожаробезопасной зоны на этаж; незадымляемая зона с противопожарными преградами; двусторонняя связь; ширина двери ≥ 0,9 м",
        "Типы зон и пределы огнестойкости — по СП 1.13130.2020; площадь — по п. 6.2.26.",
      ),
      makeItem(
        nextId("press"),
        "pressurization",
        "Клапан избыточного давления (КИД)",
        "СП 7.13130.2013",
        SP7_EDITION,
        "пп. 8.9, 8.10",
        "verified",
        SP7_SOURCE,
        FIRE_VERIFY_DATE,
        "сброс избытка для поддержания 20…150 Па; клапаны избыточного давления в противопожарном исполнении; расход учитывается в балансе",
        "Требуемая производительность КИД — расчётная оценка; конкретный клапан — по каталогу с подтверждёнными испытаниями (ГОСТ Р 70848).",
      ),
    ];
    groups.push(group("pressurization", "Подпор воздуха и зоны МГН", items));
  }

  // 10. Акустика
  {
    const items: VerificationItem[] = [];
    for (const p of NOISE_LIMIT_PRESETS) {
      items.push(
        makeItem(
          nextId("acoustics"),
          "acoustics",
          `Предельный уровень — ${p.label}`,
          "СП 51.13330.2011",
          "2011, изм. 1–4",
          p.reference.replace("СП 51.13330.2011, ", ""),
          p.status,
          p.source,
          p.verifiedAt ?? ACOUSTICS_VERIFIED_AT,
          `L_A = ${p.dbaLimit} дБА; октавы 63…8000 Гц: ${p.octaveLimitsDb.join(", ")} дБ`,
        ),
      );
    }
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Поправка для оборудования систем вентиляции и кондиционирования", "СП 51.13330.2011", "2011, изм. 1–4", "таблица 1, примечание 3", "verified", ACOUSTICS_VERIFIED_SOURCE, ACOUSTICS_VERIFIED_AT, `${HVAC_NOISE_CORRECTION_DB} дБ`),
    );
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Поправка на тональный и импульсный шум", "СП 51.13330.2011", "2011, изм. 1–4", "таблица 1, примечание 4", "verified", ACOUSTICS_VERIFIED_SOURCE, ACOUSTICS_VERIFIED_AT, `${TONAL_NOISE_CORRECTION_DB} дБ`),
    );
    items.push(
      makeItem(
        nextId("acoustics"),
        "acoustics",
        "Допустимые УЗД проникающего шума систем ОВК (таблица 5.1 СП 271.1325800.2016)",
        "СП 271.1325800.2016",
        "2016",
        "таблица 5.1, примечание 1",
        "verified",
        SP271_SOURCE,
        FIRE_VERIFY_DATE,
        "значения приведены с учётом поправки −5 дБ: офис 45 дБА, жилые день 35, классы 35, мед 30, торговля 55, кафе 50, спортзал 45, постоянные рабочие места 75",
        "Таблица 5.1 сверена по открытой публикации; в расчёте применяются действующие пределы СП 51 и примечание 3. Значения поз. 1 и 19 таблицы 5.1 (55 и 45 дБА) не совпадают с действующей редакцией СП 51 (60 и 40 дБА после поправки).",
      ),
    );
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Форма октавного спектра вентилятора (справочно)", "СП 271.1325800.2016", "2016", "справочная форма (сверить с паспортами)", "needs_check", ACOUSTICS_SOURCE, VERIFY_DATE, `относительно L_A: ${FAN_SPECTRUM_SHAPE_DB.join(", ")} дБ`),
    );
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Распределение снижения шумоглушителя по октавам (справочно)", "СП 271.1325800.2016", "2016", "справочная форма (сверить с паспортами)", "needs_check", ACOUSTICS_SOURCE, VERIFY_DATE, SILENCER_SPECTRUM_SHAPE.join(", ")),
    );
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Естественное затухание звука в воздуховодах (справочно)", "СП 271.1325800.2016", "2016", "справочная таблица (сверить с СП 271)", "needs_check", ACOUSTICS_SOURCE, VERIFY_DATE, `${DUCT_ATTENUATION_CLASSES.length} класса диаметров × 8 полос, дБ/м`),
    );
    groups.push(group("acoustics", "Акустика и шумоглушение", items));
  }

  // 11. Естественная вентиляция
  {
    const items = [
      makeItem(nextId("natural"), "natural", "Проверка естественной вентиляции: тепловой и ветровой напор, расход через проёмы", "СП 60.13330.2020 (с изм. 1–3); СП 131.13330.2025", "2020, изм. 1–3 / 2025", "п. 7.4.1; расчётная проверка", "needs_check", NATURAL_VENT_SOURCE, VERIFY_DATE, "Δp_т = g·h·(ρ_н−ρ_в); Δp_в = 0,5·ρ_н·v²·C_в; L = 3600·μ·F_экв·√(2Δp/ρ)", "Оценочная проверка тяги; методика и коэффициенты требуют сверки с СП 60 и проектом."),
      makeItem(nextId("natural"), "natural", "Аэродинамические коэффициенты и коэффициент расхода μ", "СП 20.13330.2016 (с изм. 1–6); СП 60.13330.2020 (с изм. 1–3)", "2016, изм. 1–6 / 2020, изм. 1–3", "справочные значения", "needs_check", NATURAL_VENT_SOURCE, VERIFY_DATE, "C_в = 0,6; μ = 0,6 (по умолчанию)", "Коэффициенты приняты как допущение; распределение ветрового давления по фасадам уточняется по СП 20 и проекту."),
    ];
    groups.push(group("natural", "Естественная вентиляция", items));
  }

  // 12. Гидравлика
  {
    const items: VerificationItem[] = [];
    for (const m of PIPE_MATERIALS) {
      items.push(
        makeItem(
          nextId("hydraulics"),
          "hydraulics",
          `Материал трубы — ${m.label} (эквивалентная шероховатость)`,
          "СП 124.13330.2012 (с изм. 1–3); справочники гидравлики",
          "2012, изм. 1–3",
          "справочное значение",
          m.status,
          m.source,
          VERIFY_DATE,
          `${m.roughnessMm} мм`,
          "Эквивалентная шероховатость — справочная величина; по СП 124 не нормируется, требуется сверка со справочником и сортаментом.",
        ),
      );
    }
    items.push(
      makeItem(
        nextId("hydraulics"),
        "hydraulics",
        "Предельные скорости воды в трубах",
        "СП 124.13330.2012 (с изм. 1–3); СП 60.13330.2020 (с изм. 1–3)",
        "2012, изм. 1–3 / 2020, изм. 1–3",
        "справочные значения",
        PIPE_VELOCITY_LIMITS.status,
        PIPE_VELOCITY_LIMITS.source,
        VERIFY_DATE,
        `магистраль ≤ ${PIPE_VELOCITY_LIMITS.mainMs} м/с; ответвление ≤ ${PIPE_VELOCITY_LIMITS.branchMs} м/с`,
        "Предельные скорости приняты справочно и редактируются в расчёте; требуется сверка с СП 124 и проектом.",
      ),
    );
    items.push(
      makeItem(
        nextId("hydraulics"),
        "hydraulics",
        "Свойства воды при 20 °C",
        "Справочные физические свойства воды",
        "—",
        "справочная таблица",
        WATER_PROPERTIES.status,
        WATER_PROPERTIES.source,
        VERIFY_DATE,
        `ρ = ${WATER_PROPERTIES.densityKgM3} кг/м³; c = ${WATER_PROPERTIES.specificHeatKJkgK} кДж/(кг·К); ν = ${WATER_PROPERTIES.kinematicViscosityM2s} м²/с`,
        "Физические свойства воды — справочные (не нормативный документ); для проектных температур уточнять по теплотехническим таблицам.",
      ),
    );
    items.push(
      makeItem(
        nextId("hydraulics"),
        "hydraulics",
        "Расчётные параметры гидравлики по умолчанию",
        "СП 124.13330.2012 (с изм. 1–3); СП 60.13330.2020 (с изм. 1–3)",
        "2012, изм. 1–3 / 2020, изм. 1–3",
        "настройки расчёта",
        "needs_check",
        HYDRAULICS_SOURCE,
        VERIFY_DATE,
        `ΔT = ${HYDRAULICS_DEFAULTS.deltaTK} К; запас ${HYDRAULICS_DEFAULTS.reservePercent} %; запас двигателя ${HYDRAULICS_DEFAULTS.motorReserve}`,
        "Параметры расчёта задаются пользователем; значения по умолчанию — допущения, требуют сверки с проектом.",
      ),
    );
    groups.push(group("hydraulics", "Гидравлика и тепловые сети", items));
  }

  // 13. Противопожарные и специальные нормативы
  {
    const items: VerificationItem[] = [
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Категория помещения В1–В4 по удельной пожарной нагрузке",
        "СП 12.13130.2009",
        SP12_EDITION,
        "приложение Б, таблица Б.1; п. Б.2",
        "verified",
        SP12_SOURCE,
        FIRE_VERIFY_DATE,
        "В1 — более 2200; В2 — 1401–2200; В3 — 181–1400; В4 — 1–180 МДж/м²",
        "Расчёт в приложении — упрощённая оценка по удельной нагрузке; условие п. Б.5 (Q ≥ 0,64·g_т·H²) и способ размещения нагрузки (п. Б.2) не проверяются; категории А и Б требуют расчёта избыточного давления взрыва по приложению А.",
      ),
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Стоянки автомобилей — вентиляция и воздухообмен",
        "СП 113.13330.2023",
        SP113_EDITION,
        "пп. 8.3.1, 8.3.10–8.3.14, 8.3.21",
        "verified",
        SP113_SOURCE,
        FIRE_VERIFY_DATE,
        "воздухообмен — расчётом по ассимиляции (2 % и 8 % въездов/выездов; CO 20 мг/м³; для встроенных в жилые здания — превышение вытяжки 20 %); 100 % резервирование оборудования подземных стоянок > 25 машино-мест",
        "Кратность 6 1/ч в нормах не задана — принятое допущение; для вентиляции и противодымной защиты применяются СП 60.13330 и СП 7.13130.",
      ),
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Стоянки автомобилей — тамбур-шлюзы и воздушные завесы",
        "СП 113.13330.2023",
        SP113_EDITION,
        "пп. 6.2.16–6.2.19",
        "verified",
        SP113_SOURCE,
        FIRE_VERIFY_DATE,
        "завесы над воротами изолированных рамп: скорость истечения ≥ 10 м/с, толщина струи ≥ 0,03 м; тамбур-шлюз подземных рамп глубиной не менее 1,5 м; подземные стоянки при двух этажах и более — тамбур-шлюзы 1-го типа с подпором",
        "Сопоставить с СП 7.13130.2013 п. 7.15 (сопловые аппараты завес — 10 м/с, 0,03 м).",
      ),
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Автоматика противопожарной защиты — редакция и область применения",
        "СП 484.1311500.2020",
        "2020, изм. 1",
        "раздел 1, раздел 5 (общие положения)",
        "verified",
        SP484_SOURCE,
        FIRE_VERIFY_DATE,
        "проектирование пожарной сигнализации и автоматизации противопожарной защиты; числовые требования в расчётах не используются",
        "Используется как нормативная ссылка для раздела автоматики/КИП.",
      ),
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Перечень объектов, подлежащих защите АУП и СПС",
        "СП 486.1311500.2020",
        "2020, изм. 1",
        "п. 4.4; таблица 1 п. 4.1; таблица 3 пп. 27.1–27.2",
        "verified",
        SP486_SOURCE,
        FIRE_VERIFY_DATE,
        "венткамеры (кроме вытяжных производственных категорий А и Б) и лифтовые шахты не подлежат защите АУП/СПС; хранение автомобилей в подземных этажах — АУП независимо от площади, в надземных — при 3 и более автомобилях",
        "Перечень в расчёте не проверяется — справочная ссылка; перед проектом АУП/СПС сверять таблицы 1–4.",
      ),
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Естественное и искусственное освещение — редакция",
        "СП 52.13330.2016",
        "2016, изм. 1–2",
        "раздел 1 (область применения)",
        "verified",
        SP52_SOURCE,
        FIRE_VERIFY_DATE,
        "редакция и область применения; числовые нормы освещённости не используются",
        "Таблицы 4.1–4.3 не сверялись; для расчёта освещения проверить отдельно.",
      ),
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Приёмо-сдаточные и периодические испытания противодымной защиты",
        "ГОСТ Р 53300-2009",
        "2009, изм. 1; поправка 02.10.2024",
        "таблица 1; пп. 3.5, 3.6, 4.17",
        "verified",
        GOST53300_SOURCE,
        FIRE_VERIFY_DATE,
        "избыточное давление 20–150 Па; скорость в открытой двери тамбур-шлюза ≥ 1,3 м/с, безопасной зоны ≥ 1,5 м/с; периодичность ≥ 1 раза в 2 года; контроль не менее 30 % систем; невязка ≤ 15 %",
        "В таблице 1 (п. 11) указан отрицательный дисбаланс ≤ 15 % против 30 % в СП 7.13130.2013 п. 7.4 — применять СП 7.",
      ),
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Критерий огнестойкости вентиляторов дымоудаления при испытаниях",
        "ГОСТ Р 53302-2009",
        "2009, изм. 1",
        "п. 3.2.2; п. 4.3; п. 9.1",
        "verified",
        GOST53302_SOURCE,
        FIRE_VERIFY_DATE,
        "потеря функциональной способности — снижение подачи более 15 % или давления более 10 % при температуре 200, 300, 400, 600 °C; предел огнестойкости — время до предельного состояния при температуре среды",
        "Фактические пределы огнестойкости определяются по ГОСТ Р 53302 согласно СП 7.13130.2013 п. 7.11 а.",
      ),
      makeItem(
        nextId("fire"),
        "fireSpecial",
        "Пожарная безопасность — общие требования (редакция и статус)",
        "ГОСТ 12.1.004-91",
        "1991, ред. 01.10.1993 (изм. 1)",
        "общая ссылка",
        "verified",
        GOST12004_SOURCE,
        FIRE_VERIFY_DATE,
        "редакция и статус; числовые требования в расчётах не используются",
        "Приложения с методами расчёта пожарного риска в приложении не реализованы.",
      ),
    ];
    groups.push(group("fireSpecial", "Противопожарные и специальные нормативы", items));
  }

  return groups;
}

export function buildVerificationReport(): VerificationReport {
  const groups = buildGroups();
  const all = groups.flatMap((g) => g.items);
  const verified = all.filter((i) => i.status === "verified").length;
  const cov = registryCoverage();
  return {
    generatedAt: new Date().toISOString().slice(0, 10),
    summary: {
      total: all.length,
      verified,
      needsCheck: all.length - verified,
      documents: cov.total,
      documentsVerified: cov.verified,
      benchmarks: VERIFICATION_BENCHMARKS.length,
    },
    groups,
    registry: NORM_REGISTRY,
    benchmarks: VERIFICATION_BENCHMARKS,
  };
}

export function verificationPercent(report: VerificationReport): number {
  return report.summary.total > 0 ? Math.round((report.summary.verified / report.summary.total) * 100) : 0;
}

/**
 * Строки для раздела «Нормативная база» отчёта: сводка верификации, по каждой группе —
 * доля проверенных значений, а для проверенных значений — документ, редакция, пункт,
 * источник и дата. Полная инвентаризация со статусами всех значений — на вкладке «Нормативы».
 */
export function verificationReportLines(report: VerificationReport = buildVerificationReport()): string[] {
  const pct = verificationPercent(report);
  const lines: string[] = [
    `Верификация нормативных значений: проверено ${report.summary.verified} из ${report.summary.total} (${pct} %); документов в реестре ${report.summary.documents}, сверено ${report.summary.documentsVerified}. Полная инвентаризация — на вкладке «Нормативы».`,
  ];
  for (const g of report.groups) {
    lines.push(`Группа «${g.title}»: проверено ${g.verified} из ${g.items.length}.`);
    for (const it of g.items) {
      if (it.status !== "verified") continue;
      lines.push(
        `  проверено: ${it.name} — ${it.document}, ред. ${it.edition}, ${it.clause}; источник: ${it.source}; дата сверки: ${it.date}.`,
      );
    }
  }
  return lines;
}

export { VERIFY_DATE as VERIFICATION_DATE };
