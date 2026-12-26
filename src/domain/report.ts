import type { FloorRow } from "../db/db";
import type { BuildingSummary } from "./roomCalc";
import { roomVolumeM3 } from "./roomCalc";
import { purposeLabel } from "../norms/purposes";
import { formatRu } from "../core/units";
import { outsideAirPoint } from "../core/climate";
import { DEFAULT_PRESSURE_PA } from "../core/id";
import type { ClimateParams } from "../norms/climate";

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
