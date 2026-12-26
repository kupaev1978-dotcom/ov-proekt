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
  NORM_MIN_OPEN_VELOCITY_MS,
  NORM_PRESSURE_MAX_PA,
  NORM_PRESSURE_MIN_PA,
  PRESSURIZATION_DEFAULTS,
  PRESSURIZATION_SOURCE,
} from "./pressurization";
import { purposeLabel } from "./purposes";
import { PURPOSE_NORMS, type PurposeNorm } from "./purposes";
import { NORM_REGISTRY, registryCoverage, type NormDocumentEntry } from "./registry";
import { SMOKE_DEFAULTS, SMOKE_FAN_EXECUTIONS, SMOKE_SOURCE } from "./smoke";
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
    note: "Проверка нормировки спектра; пределы СП 51.13330.2011 (таблица 1) — в реестре со статусом verified.",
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
      makeItem(nextId("smoke"), "smoke", "Методика расчёта дымоудаления (конвективная колонка, коридор, паркинг)", "СП 7.13130.2013; МР", "2013", "раздел 7 / МР", "needs_check", SMOKE_SOURCE, "2026-12-25", `F очага ${SMOKE_DEFAULTS.fireAreaM2} м², ψ_уд ${SMOKE_DEFAULTS.burnRateKgM2s} кг/(м²·с), Q_н ${SMOKE_DEFAULTS.heatOfCombustionKJkg} кДж/кг`),
      makeItem(nextId("smoke"), "smoke", "Температура дымового слоя и плотность дыма", "МР к СП 7.13130.2013", "—", "формулы (7)–(8)", "needs_check", SMOKE_SOURCE, "2026-12-25", `α = 0,01163·exp(0,0023·T)`),
      makeItem(nextId("smoke"), "smoke", "Подсосы через закрытые клапаны и стенки шахты", "СП 7.13130.2013", "2013", "п. 7.11 а, б", "needs_check", SMOKE_SOURCE, "2026-12-25", `S_dm ${SMOKE_DEFAULTS.valveLeakageS} м³/кг; вакуум ${SMOKE_DEFAULTS.shaftVacuumPa} Па`),
      makeItem(nextId("smoke"), "smoke", "Компенсирующий приток и дисбаланс", "СП 7.13130.2013; АВОК 5.5.1", "2013", "раздел 7", "needs_check", SMOKE_SOURCE, "2026-12-25", `доля ${SMOKE_DEFAULTS.compensationRatio * 100} %, дисбаланс ≤ 30 %`),
      makeItem(nextId("smoke"), "smoke", "Исполнения вентиляторов дымоудаления F400/F600", "СП 7.13130.2013; ГОСТ Р 53302-2009", "2013 / 2009", "раздел 7", "needs_check", SMOKE_SOURCE, "2026-12-25", SMOKE_FAN_EXECUTIONS.map((e) => e.label).join("; ")),
      makeItem(nextId("smoke"), "smoke", "Скорости в клапанах и шахте", "СП 7.13130.2013", "2013", "уточнить пункт", "needs_check", SMOKE_SOURCE, "2026-12-25", `клапан ≤ ${SMOKE_DEFAULTS.maxValveVelocityMs} м/с; шахта ≤ ${SMOKE_DEFAULTS.shaftMaxVelocityMs} м/с`),
    ];
    groups.push(group("smoke", "Дымоудаление", items));
  }

  // 9. Подпор и МГН
  {
    const items = [
      makeItem(nextId("press"), "pressurization", "Нормативный диапазон перепада давления при закрытых дверях", "СП 7.13130.2013", "2013", "пп. 7.15–7.16", "needs_check", PRESSURIZATION_SOURCE, "2026-12-25", `${NORM_PRESSURE_MIN_PA}…${NORM_PRESSURE_MAX_PA} Па`),
      makeItem(nextId("press"), "pressurization", "Минимальная скорость в открытом дверном проёме", "СП 7.13130.2013 / МР", "2013", "уточнить пункт", "needs_check", PRESSURIZATION_SOURCE, "2026-12-25", `${NORM_MIN_OPEN_VELOCITY_MS} м/с`),
      makeItem(nextId("press"), "pressurization", "Коэффициент расхода μ и неплотности дверей", "СП 7.13130.2013", "2013", "уточнить пункт", "needs_check", PRESSURIZATION_SOURCE, "2026-12-25", `μ = ${PRESSURIZATION_DEFAULTS.dischargeCoefficient}; щель ${PRESSURIZATION_DEFAULTS.doorGapMm} мм, порог ${PRESSURIZATION_DEFAULTS.thresholdGapMm} мм`),
      makeItem(nextId("press"), "pressurization", "Предельное усилие открывания двери", "СП 1.13130.2020; СП 59.13330.2020", "2020", "уточнить пункт", "needs_check", PRESSURIZATION_SOURCE, "2026-12-25", `обычная ${PRESSURIZATION_DEFAULTS.maxDoorForceN} Н; МГН ${MGN_DEFAULTS.maxDoorForceN} Н`),
      makeItem(nextId("press"), "pressurization", "Зона безопасности МГН", "СП 59.13330.2020", "2020", "уточнить пункт", "needs_check", PRESSURIZATION_SOURCE, "2026-12-25", `площадь ${MGN_DEFAULTS.areaPerPlaceM2} м²/место, размеры ${MGN_DEFAULTS.minWidthM}×${MGN_DEFAULTS.minWidthM} м, дверь ${MGN_DEFAULTS.minDoorWidthM} м`),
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
          "с изменениями",
          p.reference.replace("СП 51.13330.2011, ", ""),
          p.status,
          p.source,
          p.verifiedAt ?? ACOUSTICS_VERIFIED_AT,
          `L_A = ${p.dbaLimit} дБА; октавы 63…8000 Гц: ${p.octaveLimitsDb.join(", ")} дБ`,
        ),
      );
    }
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Поправка для оборудования систем вентиляции и кондиционирования", "СП 51.13330.2011", "с изменениями", "таблица 1, примечание 3", "verified", ACOUSTICS_VERIFIED_SOURCE, ACOUSTICS_VERIFIED_AT, `${HVAC_NOISE_CORRECTION_DB} дБ`),
    );
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Поправка на тональный и импульсный шум", "СП 51.13330.2011", "с изменениями", "таблица 1, примечание 4", "verified", ACOUSTICS_VERIFIED_SOURCE, ACOUSTICS_VERIFIED_AT, `${TONAL_NOISE_CORRECTION_DB} дБ`),
    );
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Форма октавного спектра вентилятора (справочно)", "СП 271.1325800.2016", "2016", "справочная форма", "needs_check", ACOUSTICS_SOURCE, VERIFY_DATE, `относительно L_A: ${FAN_SPECTRUM_SHAPE_DB.join(", ")} дБ`),
    );
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Распределение снижения шумоглушителя по октавам (справочно)", "СП 271.1325800.2016", "2016", "справочная форма", "needs_check", ACOUSTICS_SOURCE, VERIFY_DATE, SILENCER_SPECTRUM_SHAPE.join(", ")),
    );
    items.push(
      makeItem(nextId("acoustics"), "acoustics", "Естественное затухание звука в воздуховодах (справочно)", "СП 271.1325800.2016", "2016", "справочная таблица", "needs_check", ACOUSTICS_SOURCE, VERIFY_DATE, `${DUCT_ATTENUATION_CLASSES.length} класса диаметров × 8 полос, дБ/м`),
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
