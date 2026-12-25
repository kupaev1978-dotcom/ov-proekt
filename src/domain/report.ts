import type { FloorRow } from "../db/db";
import type { BuildingSummary } from "./roomCalc";
import { roomVolumeM3 } from "./roomCalc";
import { purposeLabel } from "../norms/purposes";
import { formatRu } from "../core/units";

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
