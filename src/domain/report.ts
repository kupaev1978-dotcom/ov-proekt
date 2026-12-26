import type { FloorRow } from "../db/db";
import type { BuildingSummary } from "./roomCalc";
import { roomVolumeM3 } from "./roomCalc";
import { purposeLabel } from "../norms/purposes";
import { formatRu } from "../core/units";
import { outsideAirPoint } from "../core/climate";
import { DEFAULT_PRESSURE_PA } from "../core/id";
import type { ClimateParams } from "../norms/climate";
import type { AirHandlingSettings, DuctNetworkRow, RoomRow } from "../db/db";
import type { AirPeriod } from "../core/airHandling";
import {
  AIR_PERIOD_LABELS,
  AIR_SCHEME_LABELS,
  HUMIDIFICATION_LABELS,
  RECOVERY_MODE_LABELS,
  calcRoomAirTreatment,
} from "./airTreatment";
import { calcNetwork } from "./ductNetwork";

export interface ReportRow {
  cells: string[];
  kind?: "header" | "data";
}

export interface AirExchangeReport {
  title: string;
  intro: string[];
  table: ReportRow[];
  systemTable: ReportRow[];
  assumptions: string[];
  normatives: string[];
}

export function buildAirExchangeReport(
  projectName: string,
  summary: BuildingSummary,
  _floors: FloorRow[],
): AirExchangeReport {
  const intro = [
    `Объект: ${projectName}`,
    `Количество помещений: ${summary.rooms.length}`,
    `Суммарный приток: ${formatRu(summary.totalSupplyM3h, 0)} м³/ч`,
    `Суммарная вытяжка: ${formatRu(summary.totalExhaustM3h, 0)} м³/ч`,
    `Дисбаланс: ${formatRu(summary.imbalanceM3h, 0)} м³/ч`,
  ];

  const table: ReportRow[] = [
    {
      cells: ["Этаж", "№", "Помещение", "Назначение", "S, м²", "H, м", "V, м³", "Приток, м³/ч", "Вытяжка, м³/ч", "Обоснование"],
      kind: "header",
    },
  ];

  for (const { room, floor, result } of summary.rooms) {
    if (!result.ok || !result.value) {
      table.push({
        cells: [
          String(floor?.number ?? "—"),
          room.number,
          room.name,
          purposeLabel(room.purpose),
          formatRu(room.areaM2, 1),
          formatRu(room.heightM, 2),
          formatRu(roomVolumeM3(room), 1),
          "ошибка",
          "ошибка",
          result.errors[0]?.message ?? "ошибка расчёта",
        ],
        kind: "data",
      });
      continue;
    }
    const basisText = [
      result.value.supplyBasisTitle ? `приток — ${result.value.supplyBasisTitle}` : null,
      result.value.exhaustBasisTitle ? `вытяжка — ${result.value.exhaustBasisTitle}` : null,
    ]
      .filter(Boolean)
      .join("; ");
    table.push({
      cells: [
        String(floor?.number ?? "—"),
        room.number,
        room.name,
        purposeLabel(room.purpose),
        formatRu(room.areaM2, 1),
        formatRu(room.heightM, 2),
        formatRu(roomVolumeM3(room), 1),
        formatRu(result.value.supplyM3h, 0),
        formatRu(result.value.exhaustM3h, 0),
        basisText || "—",
      ],
      kind: "data",
    });
  }

  const systemTable: ReportRow[] = [
    { cells: ["Система", "Тип", "Расход, м³/ч", "Помещений"], kind: "header" },
  ];
  for (const sys of summary.systems) {
    systemTable.push({
      cells: [
        sys.code,
        sys.kind === "supply" ? "приточная" : "вытяжная",
        formatRu(sys.flowM3h, 0),
        String(sys.roomIds.length),
      ],
      kind: "data",
    });
  }

  const assumptions: string[] = [];
  for (const { room, result } of summary.rooms) {
    for (const w of result.warnings) assumptions.push(`${room.number}: ${w.message}`);
    for (const e of result.errors) assumptions.push(`${room.number}: ${e.message}`);
  }
  assumptions.push(
    "Значения справочника назначений помещений носят справочный характер (статус «требует сверки») и подлежат проверке по актуальной редакции СП 60.13330.2020.",
  );
  assumptions.push("Расчётный расход воздуха принят по максимальному из обоснований отдельно для притока и вытяжки.");
  assumptions.push("Плотность воздуха 1,2 кг/м³; удельная теплоёмкость 1,005 кДж/(кг·К) — применительно к обоснованиям по теплоизбыткам.");

  const normatives = [
    "СП 60.13330.2020 «Отопление, вентиляция и кондиционирование воздуха» — методики воздухообмена (значения требуют сверки с актуальной редакцией).",
    "СанПиН 1.2.3685-21 — санитарные нормы параметров микроклимата (в части удельных расходов на человека).",
  ];

  return {
    title: "Расчёт воздухообмена",
    intro,
    table,
    systemTable,
    assumptions,
    normatives,
  };
}

export interface LoadsReport {
  title: string;
  intro: string[];
  table: ReportRow[];
  assumptions: string[];
  normatives: string[];
}

/** Отчёт по тепловлажностным нагрузкам помещений. */
export function buildLoadsReport(
  projectName: string,
  summary: BuildingSummary,
  climate: ClimateParams,
): LoadsReport {
  const pB = climate.pressurePa ?? DEFAULT_PRESSURE_PA;
  const warm = outsideAirPoint(climate.warm, pB);

  const intro = [
    `Объект: ${projectName}`,
    `Город: ${climate.city}`,
    `Холодный период (Б): t_н = ${formatRu(climate.cold.tC, 1)} °C, h_н = ${formatRu(climate.cold.hKJkg, 1)} кДж/кг`,
    `Тёплый период (А): t_н = ${formatRu(climate.warm.tC, 1)} °C, h_н = ${formatRu(climate.warm.hKJkg, 1)} кДж/кг; d_н = ${formatRu(warm.dKgKg * 1000, 1)} г/кг, φ_н = ${formatRu(warm.phi * 100, 0)} %`,
    `Суммарные теплопотери помещений: ${formatRu(summary.totalHeatLossW / 1000, 2)} кВт`,
    `Суммарные теплоизбытки: явные ${formatRu(summary.totalGainSensibleW / 1000, 2)} кВт, полные ${formatRu(summary.totalGainTotalW / 1000, 2)} кВт`,
    `Суммарные влагопоступления: ${formatRu(summary.totalMoistureKgS * 3600, 1)} кг/ч`,
  ];

  const table: ReportRow[] = [
    {
      cells: [
        "Этаж",
        "№",
        "Помещение",
        "t_в хол., °C",
        "t_в теп., °C",
        "Теплопотери, Вт",
        "Явные, Вт",
        "Полные, Вт",
        "Влага, г/ч",
        "Воздух по теплоизб., м³/ч",
      ],
      kind: "header",
    },
  ];

  const roomsWithoutEnvelope: string[] = [];
  const warningTexts = new Set<string>();

  for (const { room, floor, loads, result } of summary.rooms) {
    if (!loads?.ok || !loads.value) {
      table.push({
        cells: [String(floor?.number ?? "—"), room.number, room.name, "—", "—", "ошибка", "ошибка", "ошибка", "ошибка", "—"],
        kind: "data",
      });
      const firstError = loads?.errors[0]?.message;
      if (firstError) warningTexts.add(`${room.number}: ${firstError}`);
      continue;
    }
    const l = loads.value;
    for (const w of loads.warnings) warningTexts.add(`${room.number}: ${w.message}`);
    if (l.envelopeCount === 0) roomsWithoutEnvelope.push(room.number);
    const supplyByHeat =
      result.ok && result.value
        ? result.value.bases.find((b) => b.kind === "sensibleHeat")?.flowM3h
        : undefined;
    table.push({
      cells: [
        String(floor?.number ?? "—"),
        room.number,
        room.name,
        formatRu(l.tInternalColdC, 1),
        formatRu(l.tInternalWarmC, 1),
        formatRu(l.heatLossW, 0),
        formatRu(l.gainSensibleW, 0),
        formatRu(l.gainTotalW, 0),
        formatRu(l.moistureGPerH, 0),
        supplyByHeat !== undefined ? formatRu(supplyByHeat, 0) : "—",
      ],
      kind: "data",
    });
  }

  table.push({
    cells: [
      "",
      "",
      "Итого",
      "",
      "",
      formatRu(summary.totalHeatLossW, 0),
      formatRu(summary.totalGainSensibleW, 0),
      formatRu(summary.totalGainTotalW, 0),
      formatRu(summary.totalMoistureKgS * 3600, 0),
      "",
    ],
    kind: "data",
  });

  const assumptions: string[] = [...warningTexts];
  if (roomsWithoutEnvelope.length > 0) {
    assumptions.push(
      `Ограждающие конструкции не заданы для помещений: ${roomsWithoutEnvelope.join(", ")} — теплопотери через ограждения для них не учтены, учтена только инфильтрация.`,
    );
  }
  assumptions.push(
    "Температура, влажность, категория работы людей, удельные теплопоступления от освещения и оборудования приняты по справочнику назначений (статус «требует сверки»).",
  );
  assumptions.push(
    "Солнечная радиация учтена только через остекление по ориентации и коэффициенту затенения; поступления через покрытия не учитываются.",
  );
  assumptions.push(
    `Для обоснования воздухообмена по теплоизбыткам принята разность температур приточного и внутреннего воздуха 5 К; параметры притока — по наружному воздуху тёплого периода (прямоточная схема).`,
  );
  assumptions.push(
    "Явная теплота от людей пересчитана от значения при 20 °C линейно: 2 % на 1 К (справочно); полная теплота принята постоянной.",
  );

  const normatives = [
    "СП 131.13330.2020 «Строительная климатология» — параметры А и Б (значения требуют сверки с актуальной редакцией).",
    "СП 50.13330.2012 «Тепловая защита зданий» — сопротивления теплопередаче, теплопотери.",
    "СП 60.13330.2020 «Отопление, вентиляция и кондиционирование воздуха» — параметры внутреннего воздуха, расчёт по теплоизбыткам и влагоизбыткам.",
    "СанПиН 1.2.3685-21 — параметры микроклимата, ПДК вредных веществ.",
  ];

  return {
    title: "Тепловлажностные нагрузки помещений",
    intro,
    table,
    assumptions,
    normatives,
  };
}

export interface AirTreatmentReport {
  title: string;
  intro: string[];
  tables: { title: string; rows: ReportRow[] }[];
  assumptions: string[];
  normatives: string[];
}

/** Отчёт по обработке приточного воздуха: холодный и тёплый периоды по помещениям. */
export function buildAirTreatmentReport(
  projectName: string,
  rooms: RoomRow[],
  climate: ClimateParams,
  settings: AirHandlingSettings,
): AirTreatmentReport {
  const intro = [
    `Объект: ${projectName}`,
    `Схема обработки приточного воздуха: ${AIR_SCHEME_LABELS[settings.scheme]}`,
    `Увлажнение: ${HUMIDIFICATION_LABELS[settings.humidification]}`,
  ];
  if (settings.scheme === "recuperation") {
    intro.push(
      `Рекуперация: КПД ${formatRu(settings.recoveryEfficiency * 100, 0)} %, режим — ${RECOVERY_MODE_LABELS[settings.recoveryMode]}`,
    );
  }
  if (settings.scheme === "recirculation") {
    intro.push(`Доля рециркуляции: ${formatRu(settings.recirculationShare * 100, 0)} %`);
  }

  const tables: { title: string; rows: ReportRow[] }[] = [];
  const periods: AirPeriod[] = ["cold", "warm"];
  for (const period of periods) {
    const rows: ReportRow[] = [
      {
        cells: [
          "№",
          "Помещение",
          "L, м³/ч",
          "t_н, °C",
          "t_пр, °C",
          "d_пр, г/кг",
          "Нагрев, кВт",
          "Охлаждение, кВт",
          "Влага, кг/ч",
          "Рекуперация, кВт",
        ],
        kind: "header",
      },
    ];
    for (const room of rooms) {
      const r = calcRoomAirTreatment(room, climate, settings, period);
      if (!r.ok || !r.value) continue;
      const v = r.value;
      const moistureText =
        v.humidificationKgH > 0.005
          ? `+${formatRu(v.humidificationKgH, 2)}`
          : v.condensateKgH > 0.005
            ? `−${formatRu(v.condensateKgH, 2)}`
            : "—";
      rows.push({
        cells: [
          room.number,
          room.name,
          formatRu(v.flowM3h, 0),
          formatRu(v.outdoor.tC, 1),
          formatRu(v.supply.tC, 1),
          formatRu(v.supply.dKgKg * 1000, 2),
          formatRu(v.heatingW / 1000, 2),
          formatRu(v.coolingW / 1000, 2),
          moistureText,
          formatRu(v.recoveryW / 1000, 2),
        ],
        kind: "data",
      });
    }
    tables.push({ title: AIR_PERIOD_LABELS[period], rows });
  }

  const assumptions = [
    "Расчёт обработки воздуха выполнен по стационарным параметрам для холодного и тёплого периодов; переходный период — на экране приложения (принято +8 °C и φ = 70 %).",
    "Температура приточного воздуха: холодный период — равна температуре помещения, тёплый период — ниже температуры помещения на 5 К; влагосодержание притока — из влажного баланса помещения при санитарной норме влажности.",
    "Плотность воздуха принята 1,2 кг/м³; для нагревателей принят теплоноситель 95/70 °C, для охладителей — холодная вода 7/12 °C (справочно, проверить по проекту).",
    "Расчёт является проектной оценкой и не заменяет подбор установки по каталогу производителя.",
  ];

  const normatives = [
    "СП 60.13330.2020 «Отопление, вентиляция и кондиционирование воздуха» — обработка воздуха, рециркуляция, минимальная подача наружного воздуха.",
    "СП 131.13330.2020 «Строительная климатология» — параметры наружного воздуха.",
    "СанПиН 1.2.3685-21 — санитарные требования к параметрам микроклимата.",
  ];

  return {
    title: "Обработка приточного воздуха",
    intro,
    tables,
    assumptions,
    normatives,
  };
}

export interface NetworkReportEntry {
  systemCode: string;
  title: string;
  intro: string[];
  sectionRows: ReportRow[];
  mismatchRows: ReportRow[];
}

export interface NetworkReport {
  title: string;
  entries: NetworkReportEntry[];
  assumptions: string[];
  normatives: string[];
}

/** Отчёт по аэродинамическому расчёту сетей воздуховодов. */
export function buildNetworkReport(
  projectName: string,
  networks: DuctNetworkRow[],
  rooms: RoomRow[],
): NetworkReport {
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const entries: NetworkReportEntry[] = [];

  for (const network of networks) {
    if (network.sections.length === 0) continue;
    const res = calcNetwork(network);
    const intro = [
      `Объект: ${projectName}`,
      `Система ${network.systemCode} (${network.systemKind === "supply" ? "приточная" : "вытяжная"})`,
      `Расход системы: ${formatRu(res.totalFlowM3h, 0)} м³/ч`,
      `Потери сети (по наиболее нагруженной ветви): ${formatRu(res.networkLossPa, 1)} Па`,
      `Потери в оборудовании установки: ${formatRu(res.equipmentLossPa, 1)} Па; запас напора: ${formatRu(res.reservePercent, 0)} %`,
      `Требуемый напор вентилятора: ${formatRu(res.requiredPressurePa, 1)} Па; требуемый расход: ${formatRu(res.requiredFlowM3h, 0)} м³/ч`,
    ];

    const sectionRows: ReportRow[] = [
      {
        cells: ["Участок", "L, м³/ч", "l, м", "Сечение", "v, м/с", "Σζ", "Δp тр, Па", "Δp м, Па", "Δp уч., Па", "Δp по пути, Па"],
        kind: "header",
      },
    ];
    for (const r of res.sections) {
      sectionRows.push({
        cells: [
          r.section.name,
          formatRu(r.section.flowM3h, 0),
          formatRu(r.section.lengthM, 1),
          r.sizeLabel,
          formatRu(r.velocityMs, 2),
          formatRu(r.zetaTotal, 2),
          formatRu(r.frictionPa, 1),
          formatRu(r.localPa, 1),
          formatRu(r.totalPa, 1),
          formatRu(r.pathLossPa, 1),
        ],
        kind: "data",
      });
    }

    const mismatchRows: ReportRow[] = [
      { cells: ["Ветвь", "Потери по пути, Па", "Невязка, %", "Требуемая диафрагма, Па", "Статус"], kind: "header" },
    ];
    const networkSections = new Map(network.sections.map((s) => [s.id, s]));
    for (const m of res.mismatches) {
      const sec = networkSections.get(m.sectionId);
      const room = sec?.roomId ? roomById.get(sec.roomId) : undefined;
      mismatchRows.push({
        cells: [
          room ? `${room.number} · ${room.name}` : m.name,
          formatRu(m.pathLossPa, 1),
          formatRu(m.mismatchPercent, 1),
          m.ok ? "—" : formatRu(m.requiredDampingPa, 0),
          m.ok ? "в допуске" : m.recommendation,
        ],
        kind: "data",
      });
    }

    entries.push({
      systemCode: network.systemCode,
      title: `Система ${network.systemCode}`,
      intro,
      sectionRows,
      mismatchRows,
    });
  }

  const assumptions = [
    "Аэродинамический расчёт выполнен по формуле Альтшуля для трения и коэффициентам местных сопротивлений Σζ из справочника; значения ζ, шероховатости и ряд типоразмеров справочные и требуют сверки.",
    "Сечения подбираются автоматически по минимальному стандартному типоразмеру из условия допустимой скорости; при ручном выборе скорость проверяется отдельно.",
    "Увязка ветвей рассчитывается относительно наиболее нагруженной ветви; требуемая диафрагма — дополнительное сопротивление для её уравнивания. Допуск невязки задаётся в настройках сети.",
    "Потери в оборудовании установки (фильтр, калорифер, охладитель, шумоглушитель, клапаны) приняты по данным проекта; при отсутствии каталога — ориентировочно.",
  ];

  const normatives = [
    "СП 60.13330.2020 «Отопление, вентиляция и кондиционирование воздуха» — допустимые скорости движения воздуха, требования к воздуховодам и балансировке.",
    "Справочники по аэродинамике вентиляционных систем — коэффициенты местных сопротивлений ζ и шероховатость (значения требуют сверки).",
  ];

  return {
    title: "Аэродинамический расчёт сети воздуховодов",
    entries,
    assumptions,
    normatives,
  };
}
