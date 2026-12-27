import type { FloorRow } from "../db/db";
import type { BuildingSummary } from "./roomCalc";
import { roomVolumeM3 } from "./roomCalc";
import { purposeLabel } from "../norms/purposes";
import { formatRu } from "../core/units";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import { outsideAirPoint } from "../core/climate";
import { DEFAULT_PRESSURE_PA } from "../core/id";
import type { ClimateParams } from "../norms/climate";
import type { AirHandlingSettings, CalculationRow, DuctNetworkRow, RoomRow, SelectionRow } from "../db/db";
import type { AirPeriod } from "../core/airHandling";
import {
  AIR_PERIOD_LABELS,
  AIR_SCHEME_LABELS,
  HUMIDIFICATION_LABELS,
  RECOVERY_MODE_LABELS,
  calcRoomAirTreatment,
} from "./airTreatment";
import { calcNetwork } from "./ductNetwork";
import { parseSavedSelection } from "./equipment";
import { parseSavedCoilSelection } from "./coilData";
import { COIL_KIND_LABELS, COIL_MEDIUM_LABELS } from "../catalog/schema";
import { parseSmokeCalc } from "./smokeData";
import { parsePressCalc } from "./pressurizationData";
import { parseAcousticsCalc } from "./acousticsData";
import { parseNaturalCalc } from "./naturalData";
import { parseHydraulicsCalc } from "./hydraulicsData";
import { summarizeHvacSelections } from "./hvacData";
import { buildElectricalSchedule, type ElectricalSource } from "./electricalSchedule";
import { DEFAULT_PRESSURE_FALLBACK_PA } from "../core/energyEfficiency";
import { buildEnergyEfficiency } from "./energyEfficiency";
import { buildKipSchedule, kipDeviceKindLabel, type KipSource } from "./kip";
import { isValidPlanEquipment, planEquipmentKindLabel } from "./planEquipment";
import type { ProjectData } from "./projectService";
import { SMOKE_SCENARIO_LABELS } from "../norms/smoke";
import { PRESSURE_OBJECT_LABELS } from "../norms/pressurization";

export interface ReportRow {
  cells: string[];
  kind?: "header" | "data";
}

function optRu(v: number | null | undefined, digits: number): string {
  return v !== null && v !== undefined && Number.isFinite(v) ? formatRu(v, digits) : "нет данных";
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
    "Значения справочника назначений помещений носят справочный характер (статус «требует сверки»): по СП 60.13330.2020 (с изм. 1–3), п. 7.4.1 расход определяется расчётом по приложению Д, кратности приняты как допущение.",
  );
  assumptions.push("Расчётный расход воздуха принят по максимальному из обоснований отдельно для притока и вытяжки.");
  assumptions.push("Плотность воздуха 1,2 кг/м³; удельная теплоёмкость 1,005 кДж/(кг·К) — применительно к обоснованиям по теплоизбыткам.");

  const normatives = [
    "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — методики воздухообмена (значения требуют сверки с актуальной редакцией).",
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
    "СП 131.13330.2025 «Строительная климатология» — параметры А и Б (сверено по разделу 16, таблицам 5.1 и 6.1, 551 пункт; для 5 пунктов приняты значения при отсутствии данных — требуют сверки).",
    "СП 50.13330.2024 «Тепловая защита зданий» — сопротивления теплопередаче (нормируемое R по формуле 5.1 и таблице 3), теплопотери.",
    "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — параметры внутреннего воздуха, расчёт по теплоизбыткам и влагоизбыткам.",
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
  selections: SelectionRow[] = [],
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

  const coilRows: ReportRow[] = [
    {
      cells: [
        "Помещение",
        "Вид",
        "Среда",
        "Мощность требуемая, кВт",
        "Мощность каталога, кВт",
        "Расход воздуха, м³/ч",
        "Скорость в сечении, м/с",
        "Δp по воздуху, Па",
        "Расход теплоносителя, м³/ч",
        "Δp по теплоносителю, кПа",
        "Модель",
        "Производитель, каталог, источник",
        "Определяющий период и параметры воздуха",
        "Статус",
      ],
      kind: "header",
    },
  ];
  let heaterCount = 0;
  let coolerCount = 0;
  for (const row of selections) {
    const coil = parseSavedCoilSelection(row);
    if (!coil) continue;
    if (coil.kind === "heater") heaterCount++;
    else coolerCount++;
    const item = coil.selected.item;
    const airText =
      coil.input.airInletTC !== undefined && coil.input.airOutletTC !== undefined
        ? `${coil.input.governingPeriod ?? "—"}: ${formatRu(coil.input.airInletTC, 1)} → ${formatRu(coil.input.airOutletTC, 1)} °C`
        : coil.input.governingPeriod ?? "—";
    const status = coil.selected.ok
      ? "подобран"
      : `не проходит проверки${coil.selected.issues.length > 0 ? `: ${coil.selected.issues.join(" ")}` : ""}`;
    coilRows.push({
      cells: [
        coil.roomLabel,
        COIL_KIND_LABELS[coil.kind],
        COIL_MEDIUM_LABELS[item.medium],
        formatRu(coil.input.requiredPowerKw, 2),
        formatRu(item.powerKw, 2),
        formatRu(coil.selected.requiredAirflowM3h, 0),
        coil.selected.faceVelocityMs !== null ? formatRu(coil.selected.faceVelocityMs, 2) : "—",
        coil.selected.airPressureDropPa !== null ? formatRu(coil.selected.airPressureDropPa, 1) : "—",
        item.medium === "water" && coil.selected.requiredWaterFlowM3h !== null
          ? formatRu(coil.selected.requiredWaterFlowM3h, 3)
          : "—",
        coil.selected.waterPressureDropKPa !== null ? formatRu(coil.selected.waterPressureDropKPa, 1) : "—",
        `${item.model} (${catalogManufacturer(item)})`,
        catalogSourceText(item),
        airText,
        status,
      ],
      kind: "data",
    });
  }
  const coilCount = heaterCount + coolerCount;
  if (coilCount > 0) {
    tables.push({ title: "Подбор калориферов и охладителей", rows: coilRows });
    intro.push(
      `Сохранённых подборов калориферов и охладителей: ${coilCount} (нагревателей — ${heaterCount}, охладителей — ${coolerCount}).`,
    );
  }

  const assumptions = [
    "Расчёт обработки воздуха выполнен по стационарным параметрам для холодного и тёплого периодов; переходный период — на экране приложения (принято +8 °C и φ = 70 %).",
    "Температура приточного воздуха: холодный период — равна температуре помещения, тёплый период — ниже температуры помещения на 5 К; влагосодержание притока — из влажного баланса помещения при санитарной норме влажности.",
    "Плотность воздуха принята 1,2 кг/м³; для нагревателей принят теплоноситель 95/70 °C, для охладителей — холодная вода 7/12 °C (справочно, проверить по проекту).",
    "Расчёт является проектной оценкой и не заменяет подбор установки по каталогу производителя.",
  ];
  if (coilCount > 0) {
    assumptions.push(
      "Подбор калориферов и охладителей выполнен по каталогам: проверены мощность, расход воздуха, скорость в живом сечении, гидравлическое сопротивление по воздуху, расход и сопротивление по теплоносителю. Сопротивления пересчитаны квадратично от номинального расхода; для электрических нагревателей теплоноситель не учитывается.",
    );
  }

  const normatives = [
    "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — обработка воздуха, рециркуляция, минимальная подача наружного воздуха.",
    "СП 131.13330.2025 «Строительная климатология» — параметры наружного воздуха.",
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
    "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — допустимые скорости движения воздуха, требования к воздуховодам и балансировке.",
    "Справочники по аэродинамике вентиляционных систем — коэффициенты местных сопротивлений ζ и шероховатость (значения требуют сверки).",
  ];

  return {
    title: "Аэродинамический расчёт сети воздуховодов",
    entries,
    assumptions,
    normatives,
  };
}

export interface EquipmentReport {
  title: string;
  intro: string[];
  tables: { title: string; rows: ReportRow[] }[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Подбор оборудования» по сохранённым подборам. */
export function buildEquipmentReport(selections: SelectionRow[]): EquipmentReport {
  const fanRows: ReportRow[] = [
    {
      cells: [
        "Система",
        "Требуемый расход, м³/ч",
        "Требуемый напор, Па",
        "Модель",
        "Производитель, каталог, источник",
        "Рабочая точка",
        "КПД, %",
        "Двигатель: требуется / каталог, кВт",
        "Шум, дБА",
        "Статус",
      ],
      kind: "header",
    },
  ];
  const ahuRows: ReportRow[] = [
    {
      cells: [
        "Система",
        "Расход, м³/ч",
        "Требуемый напор, Па",
        "Модель",
        "Производитель, каталог, источник",
        "Скорость в сечении, м/с",
        "Потери секций, Па",
        "Запас, %",
        "Статус",
      ],
      kind: "header",
    },
  ];
  const grilleRows: ReportRow[] = [
    {
      cells: [
        "Помещение / поток",
        "Расход, м³/ч",
        "Модель",
        "Кол-во, шт.",
        "Скорость, м/с",
        "Δp, Па",
        "Шум, дБА",
        "Производитель, каталог, источник",
        "Статус",
      ],
      kind: "header",
    },
  ];

  let fanCount = 0;
  let ahuCount = 0;
  let grilleCount = 0;

  for (const row of selections) {
    const parsed = parseSavedSelection(row);
    if (!parsed) continue;
    if (parsed.kind === "fan") {
      fanCount++;
      const f = parsed.selected.fan;
      const wp =
        parsed.selected.workingQ_M3h !== null && parsed.selected.workingP_Pa !== null
          ? `${formatRu(parsed.selected.workingQ_M3h, 0)} м³/ч; ${formatRu(parsed.selected.workingP_Pa, 0)} Па`
          : "не найдена";
      fanRows.push({
        cells: [
          parsed.systemCode,
          formatRu(parsed.requiredFlowM3h, 0),
          formatRu(parsed.requiredPressurePa, 0),
          `${f.model} (${catalogManufacturer(f)})`,
          catalogSourceText(f),
          wp,
          parsed.selected.workingEfficiency !== null ? formatRu(parsed.selected.workingEfficiency * 100, 0) : "—",
          `${parsed.selected.requiredMotorKw !== null ? formatRu(parsed.selected.requiredMotorKw, 2) : "—"} / ${formatRu(f.motorPowerKw, 2)}`,
          formatRu(f.noiseDba, 0),
          parsed.selected.ok ? "подобран" : "не проходит проверки",
        ],
        kind: "data",
      });
    } else if (parsed.kind === "ahu") {
      ahuCount++;
      const a = parsed.selected.ahu;
      const hasNoData = parsed.selected.warnings.some((w) => w.includes("нет данных"));
      ahuRows.push({
        cells: [
          parsed.systemCode,
          formatRu(parsed.requiredFlowM3h, 0),
          formatRu(parsed.requiredPressurePa, 0),
          `${a.model} (${catalogManufacturer(a)})`,
          catalogSourceText(a),
          optRu(parsed.selected.sectionVelocityMs, 2),
          optRu(parsed.selected.estimatedPressurePa, 0),
          optRu(parsed.selected.pressureMarginPercent, 0),
          parsed.selected.ok ? (hasNoData ? "подобрана; часть характеристик — нет данных" : "подобрана") : "не проходит проверки",
        ],
        kind: "data",
      });
    } else {
      grilleCount++;
      const g = parsed.selected.grille;
      grilleRows.push({
        cells: [
          `${parsed.roomLabel} (${parsed.side === "supply" ? "приток" : "вытяжка"})`,
          formatRu(parsed.flowM3h, 0),
          `${g.model} (${catalogManufacturer(g)})`,
          String(parsed.selected.count),
          formatRu(parsed.selected.velocityMs, 2),
          formatRu(parsed.selected.pressureDropPa, 1),
          formatRu(parsed.selected.noiseTotalDba, 1),
          catalogSourceText(g),
          parsed.selected.ok ? "подобран(а)" : "не проходит проверки",
        ],
        kind: "data",
      });
    }
  }

  const tables: { title: string; rows: ReportRow[] }[] = [];
  if (fanCount > 0) tables.push({ title: "Вентиляторы", rows: fanRows });
  if (ahuCount > 0) tables.push({ title: "Центральные установки", rows: ahuRows });
  if (grilleCount > 0) tables.push({ title: "Решётки и диффузоры", rows: grilleRows });

  const intro = [
    `Сохранённых подборов: ${fanCount + ahuCount + grilleCount} (вентиляторы — ${fanCount}, установки — ${ahuCount}, решётки/диффузоры — ${grilleCount}).`,
    "Рабочая точка вентилятора найдена как пересечение кривой Q–H каталога с характеристикой сети; мощность двигателя проверена с коэффициентом запаса; для решёток число определяется по допустимой скорости в живом сечении.",
  ];

  const assumptions = [
    "Подбор выполнен по каталогам оборудования: встроенным проверенным, встроенному демонстрационному (характеристики синтетические, не каталог производителя) и/или каталогам, импортированным пользователем. Проверенные и демонстрационные позиции не смешиваются; в таблицах указаны производитель, модель, каталог, источник, ревизия и статус проверки.",
    "Рабочая точка вентилятора определена по закону квадратичной характеристики сети p = p_сист·(Q/Q_расч)²; линейная интерполяция по точкам каталога. Кривые за пределами точек каталога не экстраполируются.",
    "Мощность двигателя проверена по формуле N = Q·p/(3600·η·η_пр·1000) с коэффициентом запаса; при отсутствии данных о передаче η_пр принят равным 1.",
    "Подбор решёток и диффузоров — по живому сечению и допустимой скорости; дальнобойность приведена справочно по каталогу и требует проверки расчётом струй.",
    "Подбор является проектным предложением; окончательные характеристики подтверждаются по актуальному каталогу производителя.",
    "Характеристики, отсутствующие в открытых материалах производителя (например, напор, площадь сечения, потери секций, габариты и масса), не рассчитываются и помечаются «нет данных»; подбор по таким позициям выполняется по опубликованному диапазону расхода с проверкой по паспорту или конструктору производителя.",
  ];

  const normatives = [
    "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — требования к вентиляторам, установкам и воздухораспределению.",
    "Каталоги производителей оборудования — источник характеристик, кривых Q–H и сопротивлений (по мере загрузки).",
  ];

  return {
    title: "Подбор оборудования",
    intro,
    tables,
    assumptions,
    normatives,
  };
}

export interface SmokeReportEntry {
  title: string;
  intro: string[];
  paramsRows: ReportRow[];
  checksRows: ReportRow[];
  fireSourcesRows: ReportRow[];
}

export interface SmokeReport {
  title: string;
  entries: SmokeReportEntry[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Дымоудаление» по сохранённым расчётам. */
export function buildSmokeReport(calcs: CalculationRow[]): SmokeReport {
  const entries: SmokeReportEntry[] = [];
  for (const row of calcs) {
    const parsed = parseSmokeCalc(row);
    if (!parsed) continue;
    const { input, result, selectedFan } = parsed;
    const title = `${input.systemCode || "ДУ"} — ${input.name || SMOKE_SCENARIO_LABELS[input.scenario]}`;
    const methodLabel =
      result.parkingMethod === "vniiipo"
        ? "способ расчёта паркинга: по методике ВНИИПО (МР к СП 7.13130.2013, п. 3.1.2, ф. (8))"
        : result.parkingMethod === "airChange"
          ? "способ расчёта паркинга: по кратности воздухообмена"
          : input.scenario === "multi"
            ? "многоочаговый сценарий (оценочная модель)"
            : "";
    const intro = [
      `Сценарий: ${SMOKE_SCENARIO_LABELS[input.scenario]}${methodLabel ? `; ${methodLabel}` : ""}`,
      `Массовый расход дыма: ${formatRu(result.massFlowKgS, 3)} кг/с`,
      `Температура дыма: ${formatRu(result.smokeTempC, 1)} °C; плотность ${formatRu(result.densityKgM3, 3)} кг/м³`,
      `Объёмный расход при температуре дыма: ${formatRu(result.volumeFlowM3h, 0)} м³/ч`,
      `Расход вентилятора (с подсосами): ${formatRu(result.fanVolumeFlowM3h, 0)} м³/ч при ${formatRu(result.fanTempC, 1)} °C`,
      `Компенсационный приток: ${formatRu(result.compensationM3h, 0)} м³/ч (${formatRu(result.compensationRatio * 100, 0)} %)`,
      `Требуемый напор вентилятора: ${formatRu(result.requiredPressurePa, 0)} Па`,
    ];
    if (result.fireSources && result.fireSources.length > 0) {
      intro.push(
        `Очагов пожара: ${result.fireSources.length}; минимальное расстояние между очагами: ${result.minFireSourceSpacingM !== null && result.minFireSourceSpacingM !== undefined ? `${formatRu(result.minFireSourceSpacingM, 2)} м` : "—"}; режим: ${result.firePlumeModeUsed === "merged" ? "объединённый факел" : "независимые очаги"}.`,
      );
    }

    const paramsRows: ReportRow[] = [{ cells: ["Параметр", "Значение"], kind: "header" }];
    const add = (p: string, v: string) => paramsRows.push({ cells: [p, v], kind: "data" });
    if (result.parkingMethod) {
      add(
        "Вариант расчёта паркинга",
        result.parkingMethod === "vniiipo"
          ? "по методике ВНИИПО (МР к СП 7.13130.2013, п. 3.1.2, ф. (8))"
          : "по кратности воздухообмена",
      );
    }
    if (result.parkingMethod === "vniiipo") {
      add(
        "Тип хранения и коэффициент мощности",
        `${result.parkingStorage ?? "maneuver"}; k = ${result.parkingTierFactor ?? 1}`,
      );
      add(
        "Расчётная мощность очага Q_f",
        `${formatRu((result.parkingFirePowerKw ?? 0) / 1000, 2)} МВт × ${result.parkingTierFactor ?? 1} = ${formatRu(result.fireHeatKw / 1000, 2)} МВт (МР п. 3.1.2: до 5,0 МВт для манежного паркинга)`,
      );
    }
    if (result.fireSources && result.fireSources.length > 0) {
      add("Количество очагов пожара", `${result.fireSources.length} шт.`);
      add(
        "Минимальное расстояние между очагами",
        result.minFireSourceSpacingM !== null && result.minFireSourceSpacingM !== undefined
          ? `${formatRu(result.minFireSourceSpacingM, 2)} м`
          : "—",
      );
      add(
        "Режим учёта очагов",
        result.firePlumeModeUsed === "merged"
          ? "объединённый факел с суммарной Q_к"
          : "сумма независимых конвективных колонок",
      );
    }
    add("Теплота пожара Q_пож", `${formatRu(result.fireHeatKw / 1000, 2)} МВт`);
    add("Конвективная составляющая Q_к", `${formatRu(result.convectiveKw, 1)} кВт`);
    if (result.flameHeightM !== null) add("Высота факела", `${formatRu(result.flameHeightM, 2)} м`);
    add("Массовый расход дыма", `${formatRu(result.massFlowKgS, 3)} кг/с`);
    add("Температура дыма", `${formatRu(result.smokeTempC, 1)} °C`);
    add("Плотность дыма", `${formatRu(result.densityKgM3, 3)} кг/м³`);
    add("Объёмный расход дыма", `${formatRu(result.volumeFlowM3h, 0)} м³/ч`);
    if (result.smokeLayerThicknessM !== null && result.smokeLayerThicknessM !== undefined) {
      add(
        "Дымовой слой и незадымляемая зона",
        `толщина ${formatRu(Math.max(0, result.smokeLayerThicknessM), 2)} м; нижняя граница z = ${formatRu(Math.max(0, input.roomHeightM - result.smokeLayerThicknessM), 2)} м`,
      );
    }
    if (result.requiredEvacuationHeightM !== null && result.requiredEvacuationHeightM !== undefined) {
      add(
        "Требуемая высота путей эвакуации",
        `${formatRu(result.requiredEvacuationHeightM, 2)} м (проверка незадымления: ${result.evacuationSmokeFreeOk === false ? "не проходит" : result.evacuationSmokeFreeOk === true ? "проходит" : "не выполнялась"})`,
      );
    }
    add(
      "Дымовые клапаны",
      `${result.valveCount} шт. × ${formatRu(result.valveAreaM2, 3)} м²; v = ${formatRu(result.valveVelocityMs, 2)} м/с`,
    );
    add("Требуемая площадь клапанов", `${formatRu(result.requiredValveAreaM2, 3)} м²`);
    add(
      "Подсосы (клапаны / шахта)",
      `${formatRu(result.leaksValveKgS, 3)} / ${formatRu(result.leaksShaftKgS, 3)} кг/с`,
    );
    add("Расход вентилятора", `${formatRu(result.fanVolumeFlowM3h, 0)} м³/ч при ${formatRu(result.fanTempC, 1)} °C`);
    add("Требуемое сечение шахты", `${formatRu(result.shaftAreaM2, 3)} м²`);
    add("Компенсационный приток", `${formatRu(result.compensationM3h, 0)} м³/ч`);
    if (selectedFan) {
      add(
        "Подобранный вентилятор",
        `${selectedFan.fan.model} (${catalogManufacturer(selectedFan.fan)}); ${catalogSourceText(selectedFan.fan)}`,
      );
      if (selectedFan.workingQ_M3h !== null && selectedFan.workingP_Pa !== null) {
        add(
          "Рабочая точка вентилятора",
          `${formatRu(selectedFan.workingQ_M3h, 0)} м³/ч; ${formatRu(selectedFan.workingP_Pa, 0)} Па`,
        );
      }
      add(
        "Исполнение вентилятора",
        `${selectedFan.fan.execution}; температура среды до ${formatRu(selectedFan.fan.maxTempC, 0)} °C; статус: ${selectedFan.ok ? "подобран" : "не проходит проверки"}`,
      );
    }

    const checksRows: ReportRow[] = [{ cells: ["Проверка", "Результат", "Сообщение"], kind: "header" }];
    for (const c of result.checks) {
      checksRows.push({ cells: [c.title, c.ok ? "проходит" : "не проходит", c.message], kind: "data" });
    }

    const fireSourcesRows: ReportRow[] = [
      { cells: ["Очаг", "X, м", "Y, м", "F, м²", "Q_пож, МВт", "Q_к, кВт", "G_i колонки, кг/с", "Ветвь формулы"], kind: "header" },
    ];
    for (const s of result.fireSources ?? []) {
      fireSourcesRows.push({
        cells: [
          s.name,
          formatRu(s.xM, 2),
          formatRu(s.yM, 2),
          formatRu(s.fireAreaM2, 2),
          formatRu(s.fireHeatKw / 1000, 2),
          formatRu(s.convectiveKw, 1),
          formatRu(s.massFlowKgS, 3),
          s.branch === "flame-zone" ? "ф. (8), зона факела" : "ф. (7), колонка",
        ],
        kind: "data",
      });
    }

    entries.push({ title, intro, paramsRows, checksRows, fireSourcesRows });
  }

  const assumptions = [
    "Расчёт дымоудаления — проектная оценка: нормативные пределы и требования приняты по СП 7.13130.2013 (с изм. № 1–3) — дымовая зона ≤ 3000 м², 500 м² на дымоприёмник, шаг 45/30/20 м, исполнения вентиляторов по п. 7.11 а, отрицательный дисбаланс ≤ 30 %, перепад на закрытых дверях эвакуационных выходов ≤ 150 Па; методики сверены с МР к СП 7.13130.2013 (МД 137-13, 2013): формулы (3), (7), (8), (17), высота факела и коэффициент α(T).",
    "Расход дыма из помещения/атриума/зоны МГН определён по формулам конвективной колонки (7), (8) МР; из коридора — по формуле (17) G = k·A_д·√H_д. Для паркинга сохранены два варианта: по кратности воздухообмена (принята 6 1/ч; по СП 113.13330.2023 п. 8.3.10 воздухообмен определяется расчётом по ассимиляции) и по методике ВНИИПО (МР п. 3.1.2, зависимость (8), Q_f до 5,0 МВт для манежного паркинга; для двух-/трёхъярусного механизированного хранения — 2·Q_f / 3·Q_f). Коэффициенты η = 0,9, r = 0,7 и площадь очага 2 м² — принятые допущения; Q_н = 13,8 МДж/кг и ψ_уд = 0,0145 кг/(м²·с) — прил. 1 МР («мебель + бытовые изделия»).",
    "Многоочаговый сценарий — оценочная модель: отдельной методики в МР к СП 7.13130.2013 нет; расход дыма определяется суммированием независимых колонок (7)/(8) или объединением очагов в один факел с суммарной Q_к; автоматический порог слияния 2·z — геометрическое допущение. Проверка незадымления путей эвакуации выполнена геометрически по положению нижней границы дымового слоя относительно принятой высоты путей эвакуации (для паркинга — верха дверных проёмов эвакуационных выходов и верха автомобилей верхнего яруса); время эвакуации и динамика опускания слоя не моделируются. Требуется сверка с проектом/СТУ.",
    "Температура дыма определена по упрощённому стационарному тепловому балансу с коэффициентом теплоотдачи α(T) по МР; полная формула (4) МР (с периметром дымового слоя и экспонентой), а также формулы (9), (16), (18) не реализованы — для ответственных объектов уточнить расчётом по полной методике.",
    "Подсосы через закрытые клапаны и стенки шахты и компенсационный приток учтены по справочным формулам; минимальное сопротивление дымогазопроницанию клапана — 2,4·10³ м³/кг (СП 7.13130.2013 п. 7.5); по прил. 3 МР типовые значения S_dm клапанов — 29 300…38 300 м³/кг в зависимости от температуры; коэффициенты подсосов стенок шахты f = 0,009/0,027 — справочные (классы герметичности). Окончательные значения — по паспортам клапанов и проекту.",
    "Требования к электроснабжению (I категория), АВР и ИБП, а также перепад давления на дверях эвакуации проверяются в разделах ЭОМ и подпора; управление противодымной вентиляцией — по СП 7.13130.2013 пп. 7.20–7.22 (опережение вытяжки 20–30 с).",
  ];

  const normatives = [
    "СП 7.13130.2013 (с изм. № 1–3) «Отопление, вентиляция и кондиционирование. Требования пожарной безопасности» — противодымная вентиляция: пп. 7.4, 7.5, 7.8, 7.9, 7.11 а, 7.15–7.16, 7.20–7.22, 8.8–8.10 (пределы и требования сверены).",
    "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — вентиляторы, воздуховоды, балансировка.",
    "СП 113.13330.2023 (с изм. № 1–4) «Стоянки автомобилей» — пп. 8.3.1, 8.3.10–8.3.14, 8.3.21: вентиляция и противодымная защита паркингов, воздухообмен расчётом (проверено).",
    "ГОСТ Р 53300-2009 (с изм. № 1) «Противодымная защита зданий и сооружений. Методы приемо-сдаточных и периодических испытаний» — таблица 1 (проверено; ссылка).",
    "Методические рекомендации к СП 7.13130.2013 (МД 137-13, ФГБУ ВНИИПО МЧС России, 2013) — формулы (3), (4), (7)–(9), (16)–(18), (59), (61), (65), п. 3.1.2, приложения 1 и 3 (проверено; в расчёте реализованы формулы (3), (7), (8), (17), α(T) и п. 3.1.2 для паркинга; многоочаговая модель — принятое допущение).",
  ];

  return { title: "Дымоудаление", entries, assumptions, normatives };
}

export interface PressReportEntry {
  title: string;
  intro: string[];
  paramsRows: ReportRow[];
  checksRows: ReportRow[];
  mgnRows: ReportRow[];
}

export interface PressReport {
  title: string;
  entries: PressReportEntry[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Подпор воздуха и зоны МГН» по сохранённым расчётам. */
export function buildPressurizationReport(calcs: CalculationRow[]): PressReport {
  const entries: PressReportEntry[] = [];

  for (const row of calcs) {
    const parsed = parsePressCalc(row);
    if (!parsed) continue;
    const { input, result, selectedFan } = parsed;
    const objLabel = PRESSURE_OBJECT_LABELS[input.objectType] ?? input.objectType;
    const title = `${input.systemCode || "ПД"} — ${input.name || objLabel}`;

    const intro = [
      `Объект подпора: ${objLabel}`,
      `Перепад давления при закрытых дверях: ${formatRu(result.targetPressurePa, 0)} Па`,
      `Расход через открытые двери: ${formatRu(result.openDoorFlowM3h, 0)} м³/ч (v = ${formatRu(result.openDoorVelocityMs, 2)} м/с)`,
      `Подсосы через неплотности: ${formatRu(result.leakageFlowM3h, 0)} м³/ч`,
      `Расчётный расход вентилятора: ${formatRu(result.requiredFlowM3h, 0)} м³/ч; требуемый напор: ${formatRu(result.requiredPressurePa, 0)} Па`,
      `Тепловой напор: ${formatRu(result.stackEffectPa, 1)} Па; расчётный перепад в верхней зоне: ${formatRu(result.maxEstimatedPressurePa, 1)} Па`,
      `Усилие открывания двери: ${formatRu(result.doorForceN, 1)} Н`,
    ];
    if (result.mgnSummary) {
      intro.push(
        `Чек-лист зоны МГН: соответствует пунктов ${result.mgnSummary.ok} из ${result.mgnSummary.total}, не соответствует — ${result.mgnSummary.fail}`,
      );
    }

    const paramsRows: ReportRow[] = [{ cells: ["Параметр", "Значение"], kind: "header" }];
    const add = (p: string, v: string) => paramsRows.push({ cells: [p, v], kind: "data" });
    add("Вид объекта", objLabel);
    add("Целевой перепад давления", `${formatRu(result.targetPressurePa, 0)} Па`);
    add("Площадь открытых дверей", `${formatRu(result.openDoorAreaM2, 2)} м²`);
    add("Расход через открытые двери", `${formatRu(result.openDoorFlowM3h, 0)} м³/ч`);
    add("Площадь неплотностей", `${formatRu(result.totalGapAreaM2, 4)} м²`);
    add("Подсосы через неплотности", `${formatRu(result.leakageFlowM3h, 0)} м³/ч`);
    add("Суммарный расход", `${formatRu(result.totalFlowM3h, 0)} м³/ч`);
    add("Расход вентилятора с запасом", `${formatRu(result.requiredFlowM3h, 0)} м³/ч (запас ${formatRu(result.reservePercent, 0)} %)`);
    add("Требуемый напор вентилятора", `${formatRu(result.requiredPressurePa, 0)} Па`);
    add("Тепловой (стековый) напор", `${formatRu(result.stackEffectPa, 1)} Па`);
    add("Перепад в верхней зоне", `${formatRu(result.maxEstimatedPressurePa, 1)} Па`);
    add("Требуемая производительность КИД", `${formatRu(result.reliefRequiredM3h, 0)} м³/ч`);
    add("Усилие открывания двери", `${formatRu(result.doorForceN, 1)} Н (предел ${formatRu(result.doorForceLimitN, 0)} Н)`);
    if (selectedFan) {
      add(
        "Подобранный вентилятор",
        `${selectedFan.fan.model} (${catalogManufacturer(selectedFan.fan)}); ${catalogSourceText(selectedFan.fan)}`,
      );
      if (selectedFan.workingQ_M3h !== null && selectedFan.workingP_Pa !== null) {
        add(
          "Рабочая точка вентилятора",
          `${formatRu(selectedFan.workingQ_M3h, 0)} м³/ч; ${formatRu(selectedFan.workingP_Pa, 0)} Па; статус: ${selectedFan.ok ? "подобран" : "не проходит проверки"}`,
        );
      }
    }

    const checksRows: ReportRow[] = [{ cells: ["Проверка", "Результат", "Сообщение"], kind: "header" }];
    for (const c of result.checks) {
      checksRows.push({ cells: [c.title, c.ok ? "проходит" : "не проходит", c.message], kind: "data" });
    }

    const mgnRows: ReportRow[] = [{ cells: ["Пункт чек-листа", "Статус", "Сообщение", "Норматив"], kind: "header" }];
    for (const item of result.mgnChecklist) {
      mgnRows.push({
        cells: [item.title, item.status === "ok" ? "соответствует" : "не соответствует", item.message, item.ref],
        kind: "data",
      });
    }

    entries.push({ title, intro, paramsRows, checksRows, mgnRows });
  }

  const assumptions = [
    "Расход воздуха через открытые двери определён по минимальной скорости истечения: 1,3 м/с для тамбур-шлюзов и лифтовых холлов, 1,5 м/с для безопасных зон МГН (СП 7.13130.2013 п. 7.15; МР к СП 7.13130.2013 пп. 4.3.1, 4.5); расход через неплотности закрытых дверей — по формуле истечения через щели при целевом перепаде давления.",
    "Нормативный диапазон избыточного давления 20…150 Па (в шахтах лифтов 20…70 Па) и предел 150 Па на закрытых дверях эвакуационных выходов приняты по СП 7.13130.2013 (с изм. № 1–3, пп. 7.4, 7.15–7.16) и МР к СП 7.13130.2013 (пп. 4.1.1, 4.3.1, 4.4, 4.5). Усилие открывания двери для МГН — 50 Н (СП 59.13330.2020 п. 6.1.5, СП 1.13130.2020 п. 9.3.8 и ГОСТ Р 57327-2016 п. 5.8; в текстах СП — «не более 50 Нм»); для металлических противопожарных дверей — не более 100 Н (ГОСТ Р 57327-2016 п. 5.8); для обычных дверей нормативное значение не установлено — 100 Н принято по аналогии как допущение.",
    "Тепловой (стековый) напор оценён по высоте здания и разности плотностей наружного и внутреннего воздуха; для высотных зданий требуется проверка верхней зоны и подбор КИД. Коэффициент расхода μ = 0,65, щели 1,5/5 мм и тепловой напор — принятые допущения; поэтажные зависимости МР (формулы (23)–(69)) и S_d дверей по паспортам не реализованы.",
    "Чек-лист зоны безопасности МГН — качественная проверка соответствия; требования к выделению зоны, связи и ширине двери (≥ 0,9 м) приняты по СП 59.13330.2020 (пп. 6.2.21, 6.2.25–6.2.28, 6.5.8) и СП 1.13130.2020 (пп. 9.2.1–9.2.6); площадь по СП 1.13130.2020 п. 9.2.5 определяется по максимальному количеству МГН и площадям горизонтальных проекций по методике [2] (приказ МЧС России от 14.11.2022 № 1140, прил. 2, п. 10, табл. П2.5: М4 — 0,96 м²/чел.) с учётом маневрирования; в расчёте принято консервативное допущение 3 м² на одно место и минимальные размеры 1,5×1,5 м.",
    "Подбор вентилятора подпора выполнен по каталогам; окончательный выбор — по каталогу производителя с подтверждением параметров.",
  ];

  const normatives = [
    "СП 7.13130.2013 (с изм. № 1–3) «Отопление, вентиляция и кондиционирование. Требования пожарной безопасности» — противодымная вентиляция, подпор воздуха (пп. 7.4, 7.15–7.16, 8.8–8.10; проверено).",
    "МР к СП 7.13130.2013 (МД 137-13, ФГБУ ВНИИПО МЧС России, 2013) — пп. 4.1.1, 4.3.1–4.3.2, 4.4, 4.5, формулы (23)–(69) (проверено; в расчёте — формула (59) в упрощённом виде и пределы).",
    "СП 59.13330.2020 (с изм. № 1–4) «Доступность зданий и сооружений для маломобильных групп населения» — пожаробезопасные зоны, усилие открывания дверей (пп. 6.1.5, 6.2.4, 6.2.21, 6.2.25–6.2.28, 6.5.8; проверено).",
    "СП 1.13130.2020 (с изм. № 1–3) «Системы противопожарной защиты. Эвакуационные пути и выходы» — эвакуационные выходы (пп. 4.2.19, 9.3.3), пожаробезопасные зоны (пп. 9.2.1–9.2.6), усилие открывания дверей (пп. 5.2.3, 9.3.8) (проверено).",
    "ГОСТ Р 57327-2016 «Двери металлические противопожарные. Общие технические требования и методы испытаний» — п. 5.8: усилие открывания ≤ 100 Н, на путях МГН ≤ 50 Н (проверено).",
    "Приказ МЧС России от 14.11.2022 № 1140 — приложение 2, п. 10, таблица П2.5: площади горизонтальной проекции МГН (проверено).",
    "ГОСТ Р 53300-2009 (с изм. № 1) — контроль избыточного давления и скоростей при испытаниях (таблица 1; проверено).",
    "СП 60.13330.2020 (с изм. 1–3) — вентиляторы, воздуховоды, балансировка.",
  ];

  return { title: "Подпор воздуха и зоны МГН", entries, assumptions, normatives };
}

export interface HvacReport {
  title: string;
  intro: string[];
  tables: { title: string; rows: ReportRow[] }[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Кондиционирование и холодоснабжение». */
export function buildHvacReport(selections: SelectionRow[], summary: BuildingSummary | null): HvacReport {
  const { items, totals } = summarizeHvacSelections(selections);

  const requiredCoolingKw = summary ? summary.totalGainTotalW / 1000 : null;
  const requiredHeatingKw = summary ? summary.totalHeatLossW / 1000 : null;

  const intro = [
    `Требуемая холодопроизводительность (по полным теплоизбыткам помещений): ${requiredCoolingKw !== null ? formatRu(requiredCoolingKw, 1) : "—"} кВт`,
    `Требуемая тепловая мощность (по теплопотерям помещений): ${requiredHeatingKw !== null ? formatRu(requiredHeatingKw, 1) : "—"} кВт`,
    `Подобрано оборудованием: холод ${formatRu(totals.coolingKw, 1)} кВт; тепло ${formatRu(totals.heatingKw, 1)} кВт; электрическая мощность ${formatRu(totals.electricKw, 2)} кВт; расход воздуха ${formatRu(totals.airflowM3h, 0)} м³/ч; позиций: ${totals.count}`,
  ];

  const tables: { title: string; rows: ReportRow[] }[] = [];

  const summaryRows: ReportRow[] = [
    { cells: ["Показатель", "Значение"], kind: "header" },
    { cells: ["Требуемая холодопроизводительность, кВт", requiredCoolingKw !== null ? formatRu(requiredCoolingKw, 1) : "—"], kind: "data" },
    { cells: ["Требуемая тепловая мощность, кВт", requiredHeatingKw !== null ? formatRu(requiredHeatingKw, 1) : "—"], kind: "data" },
    { cells: ["Подобрано холода, кВт", formatRu(totals.coolingKw, 1)], kind: "data" },
    { cells: ["Подобрано тепла, кВт", formatRu(totals.heatingKw, 1)], kind: "data" },
    { cells: ["Электрическая мощность подобранного оборудования, кВт", formatRu(totals.electricKw, 2)], kind: "data" },
    { cells: ["Расход воздуха подобранного оборудования, м³/ч", formatRu(totals.airflowM3h, 0)], kind: "data" },
    { cells: ["Количество подобранных позиций", String(totals.count)], kind: "data" },
  ];
  tables.push({ title: "Сводка по зданию", rows: summaryRows });

  const splitRows: ReportRow[] = [
    { cells: ["Объект", "Модель", "Производитель, каталог, источник", "Q_хол, кВт", "Q_тепл, кВт", "N, кВт", "Шум, дБА", "Статус"], kind: "header" },
  ];
  const vrfIndoorRows: ReportRow[] = [
    { cells: ["Помещение", "Внутренний блок", "Производитель, каталог, источник", "Q_хол, кВт", "Q_тепл, кВт", "Статус"], kind: "header" },
  ];
  const vrfOutdoorRows: ReportRow[] = [
    { cells: ["Помещение / система", "Наружный блок", "Производитель, каталог, источник", "Q_хол, кВт", "Q_тепл, кВт", "Коэффициент подключения", "Расчётная нагрузка, кВт", "Статус"], kind: "header" },
  ];
  const chillerRows: ReportRow[] = [
    { cells: ["Модель", "Производитель, каталог, источник", "Q_хол, кВт", "N, кВт", "EER", "Расход воды, м³/ч", "Статус"], kind: "header" },
  ];
  const fanCoilRows: ReportRow[] = [
    { cells: ["Помещение", "Модель", "Производитель, каталог, источник", "Q_хол, кВт", "Q_тепл, кВт", "Расход воды, м³/ч", "Δp, кПа", "Статус"], kind: "header" },
  ];
  const curtainRows: ReportRow[] = [
    { cells: ["Проём", "Модель", "Производитель, каталог, источник", "Тип", "Q_тепл, кВт", "L, м³/ч", "Статус"], kind: "header" },
  ];

  let hasSplit = false;
  let hasVrf = false;
  let hasChiller = false;
  let hasFanCoil = false;
  let hasCurtain = false;

  for (const sel of items) {
    if (sel.kind === "split" || sel.kind === "precision" || sel.kind === "multisplit") {
      hasSplit = true;
      const it = sel.selected.item;
      splitRows.push({
        cells: [
          sel.targetLabel,
          `${it.model} (${catalogManufacturer(it)})`,
          catalogSourceText(it),
          formatRu(it.coolingKw, 2),
          formatRu(it.heatingKw, 2),
          formatRu(it.powerCoolingKw, 2),
          formatRu(it.noiseIndoorDba, 0),
          sel.selected.ok ? "подобран" : "не проходит проверки",
        ],
        kind: "data",
      });
    } else if (sel.kind === "vrf") {
      hasVrf = true;
      for (const a of sel.assignments) {
        vrfIndoorRows.push({
          cells: [
            a.label,
            a.indoor ? `${a.indoor.model} (${catalogManufacturer(a.indoor)})` : "—",
            a.indoor ? catalogSourceText(a.indoor) : "—",
            a.indoor ? formatRu(a.indoor.coolingKw, 2) : "—",
            a.indoor ? formatRu(a.indoor.heatingKw, 2) : "—",
            a.ok ? "подобран" : `не проходит: ${a.issues[0] ?? ""}`,
          ],
          kind: "data",
        });
      }
      if (sel.selectedOutdoor) {
        const out = sel.selectedOutdoor;
        vrfOutdoorRows.push({
          cells: [
            "VRF-система",
            `${out.outdoor.model} (${catalogManufacturer(out.outdoor)})`,
            catalogSourceText(out.outdoor),
            formatRu(out.outdoor.coolingKw, 2),
            formatRu(out.outdoor.heatingKw, 2),
            out.connectionRatio !== null ? formatRu(out.connectionRatio, 2) : "—",
            formatRu(out.designCoolingKw, 2),
            out.ok ? "подобран" : "не проходит проверки",
          ],
          kind: "data",
        });
      }
    } else if (sel.kind === "chiller") {
      hasChiller = true;
      const it = sel.selected.item;
      chillerRows.push({
        cells: [
          `${it.model} (${catalogManufacturer(it)})`,
          catalogSourceText(it),
          formatRu(it.coolingKw, 1),
          formatRu(it.powerCoolingKw, 1),
          it.eer ? formatRu(it.eer, 2) : "—",
          formatRu(sel.selected.waterFlowM3h, 2),
          sel.selected.ok ? "подобран" : "не проходит проверки",
        ],
        kind: "data",
      });
    } else if (sel.kind === "fanCoil") {
      hasFanCoil = true;
      const it = sel.selected.item;
      fanCoilRows.push({
        cells: [
          sel.roomLabel,
          `${it.model} (${catalogManufacturer(it)})`,
          catalogSourceText(it),
          formatRu(it.coolingKw, 2),
          formatRu(it.heatingKw, 2),
          formatRu(sel.selected.waterFlowM3h, 2),
          formatRu(sel.selected.pressureDropKPa, 1),
          sel.selected.ok ? "подобран" : "не проходит проверки",
        ],
        kind: "data",
      });
    } else if (sel.kind === "curtain") {
      hasCurtain = true;
      const it = sel.selected.item;
      curtainRows.push({
        cells: [
          sel.openingLabel,
          `${it.model} (${catalogManufacturer(it)})`,
          catalogSourceText(it),
          it.curtainType === "electric" ? "электрическая" : "водяная",
          formatRu(it.heatingKw, 1),
          formatRu(it.airflowM3h, 0),
          sel.selected.ok ? "подобран" : "не проходит проверки",
        ],
        kind: "data",
      });
    }
  }

  if (hasSplit) tables.push({ title: "Сплит-системы, мультисплиты и прецизионные кондиционеры", rows: splitRows });
  if (hasVrf) {
    tables.push({ title: "VRF/VRV — внутренние блоки", rows: vrfIndoorRows });
    tables.push({ title: "VRF/VRV — наружные блоки", rows: vrfOutdoorRows });
  }
  if (hasChiller) tables.push({ title: "Чиллеры", rows: chillerRows });
  if (hasFanCoil) tables.push({ title: "Фанкойлы", rows: fanCoilRows });
  if (hasCurtain) tables.push({ title: "Воздушно-тепловые завесы", rows: curtainRows });

  const assumptions = [
    "Подбор оборудования кондиционирования выполнен по встроенным проверенным, встроенному демонстрационному каталогу (характеристики синтетические, не каталог производителя) и/или по загруженным каталогам; проверенные и демонстрационные позиции не смешиваются, в таблицах указаны производитель, модель, каталог, источник, ревизия и статус проверки.",
    "Требуемая холодопроизводительность принимается по полным теплоизбыткам помещений тёплого периода с запасом 5–10 %; теплопроизводительность — по теплопотерям холодного периода; проверены рабочие диапазоны наружных температур, длина трасс и перепад высот.",
    "Для VRF наружный блок подбирается по сумме нагрузок помещений с коэффициентом одновременности и проверкой коэффициента подключения внутренних блоков; окончательный подбор — по каталогу производителя.",
    "Расходы воды чиллеров и фанкойлов определены при перепаде температур 5 К (7/12 °C); потери давления фанкойлов пересчитаны квадратично от номинального расхода; гидравлическая увязка контура — отдельная задача.",
    "Воздушно-тепловые завесы подбираются по геометрии проёма и типу; тепловая мощность подтверждается теплотехническим расчётом.",
  ];

  const normatives = [
    "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — кондиционирование, воздушно-тепловые завесы.",
    "СП 124.13330.2012 (с изм. 1–3) «Тепловые сети» / СП 60.13330.2020 (с изм. 1–3) — гидравлические параметры тепло-/холодоносителя (справочно).",
    "Каталоги производителей оборудования кондиционирования и холодоснабжения — источник характеристик (по мере загрузки).",
  ];

  return { title: "Кондиционирование и холодоснабжение", intro, tables, assumptions, normatives };
}


export interface AcousticsReportEntry {
  title: string;
  intro: string[];
  octaveRows: ReportRow[];
  roomRows: ReportRow[];
  networkRows: ReportRow[];
  networkOctaveRows: ReportRow[];
  checksRows: ReportRow[];
  silencerRows: ReportRow[];
}

export interface AcousticsReport {
  title: string;
  entries: AcousticsReportEntry[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Акустический расчёт» по сохранённым расчётам шума. */
export function buildAcousticsReport(calcs: CalculationRow[]): AcousticsReport {
  const entries: AcousticsReportEntry[] = [];

  for (const row of calcs) {
    const parsed = parseAcousticsCalc(row);
    if (!parsed) continue;
    const { input, result, selectedSilencer, silencerAlternatives } = parsed;
    const title = `${input.systemCode || "СП"} — ${input.name || "Акустический расчёт"}`;
    const intro = [
      `Источник шума: L_A = ${formatRu(result.sourceDba, 1)} дБА`,
      `Предельный уровень: ${result.presetLabel}${input.applyHvacCorrection ? " (поправка −5 дБ для систем вентиляции)" : ""} — ${formatRu(result.limitDba, 0)} дБА`,
      `Расчётный уровень в точке: ${formatRu(result.estimatedDba, 1)} дБА; запас ${formatRu(result.marginDba, 1)} дБ`,
      result.requiredReductionDb > 0.05 || result.requiredReductionDba > 0.05
        ? `Требуется дополнительное снижение: ${formatRu(result.requiredReductionDb, 1)} дБ по октавам / ${formatRu(result.requiredReductionDba, 1)} дБА`
        : "Предельные уровни выполняются",
    ];
    if (selectedSilencer) {
      intro.push(
        `Выбранный шумоглушитель: ${selectedSilencer.item.model} (${catalogManufacturer(selectedSilencer.item)}); ${catalogSourceText(selectedSilencer.item)}; снижение ${formatRu(selectedSilencer.item.noiseReductionDba ?? 0, 1)} дБА × ${input.silencerCount}; Δp = ${formatRu(selectedSilencer.pressureDropPa, 1)} Па; расчётный уровень ${selectedSilencer.estimatedDba !== null ? formatRu(selectedSilencer.estimatedDba, 1) : "—"} дБА`,
      );
    }
    if (result.roomAcoustics) {
      const ra = result.roomAcoustics;
      const t500 = ra.reverberationTimeSec[3];
      intro.push(
        `Акустика помещения${input.roomLabel ? ` (${input.roomLabel})` : ""}: объём ${formatRu(ra.volumeM3, 1)} м³; площадь отделки S = ${formatRu(ra.totalSurfaceM2, 1)} м²; A(500 Гц) = ${formatRu(ra.equivalentAbsorptionAreaM2[3] ?? 0, 2)} м²; средний α(500) = ${formatRu(ra.meanAbsorption[3] ?? 0, 3)}; T(500) = ${t500 !== null && t500 !== undefined ? `${formatRu(t500, 2)} с` : "—"}`,
      );
    }
    if (result.network) {
      const net = result.network;
      intro.push(
        `Распространение шума по сети${input.networkLabel ? ` (${input.networkLabel})` : ""}: выпусков ${net.terminals.length}, включено в суммирование ${net.includedTerminalIds.length}; суммарный уровень в расчётной точке ${formatRu(net.summedDba, 1)} дБА, запас ${formatRu(net.marginDba, 1)} дБ`,
      );
    }

    const octaveRows: ReportRow[] = [
      {
        cells: [
          "Частота, Гц",
          "L_w источника, дБ",
          "Затухание в воздуховоде, дБ",
          "Глушитель, дБ",
          "Прочее, дБ",
          "L_w на выпуске, дБ",
          "L_p расчётный, дБ",
          "Предел, дБ",
          "Запас, дБ",
        ],
        kind: "header",
      },
    ];
    result.bandsHz.forEach((freq, i) => {
      octaveRows.push({
        cells: [
          String(freq),
          formatRu(result.sourcePowerDb[i] ?? 0, 1),
          formatRu(result.ductAttenuationDb[i] ?? 0, 1),
          formatRu(result.silencerAttenuationDb[i] ?? 0, 1),
          formatRu(result.extraAttenuationDb[i] ?? 0, 1),
          formatRu(result.terminalPowerDb[i] ?? 0, 1),
          formatRu(result.estimatedLpDb[i] ?? 0, 1),
          formatRu(result.limitDb[i] ?? 0, 1),
          formatRu(result.marginDb[i] ?? 0, 1),
        ],
        kind: "data",
      });
    });

    const checksRows: ReportRow[] = [{ cells: ["Проверка", "Результат", "Сообщение"], kind: "header" }];
    for (const c of result.checks) {
      checksRows.push({ cells: [c.title, c.ok ? "проходит" : "не проходит", c.message], kind: "data" });
    }

    const silencerRows: ReportRow[] = [
      {
        cells: ["Модель", "Производитель, каталог, источник", "Снижение, дБА", "Δp, Па", "Скорость, м/с", "L_A расч., дБА", "Статус"],
        kind: "header",
      },
    ];
    const cands = [
      ...(selectedSilencer ? [selectedSilencer] : []),
      ...silencerAlternatives.filter((a) => a.item.id !== selectedSilencer?.item.id),
    ];
    for (const c of cands) {
      silencerRows.push({
        cells: [
          `${c.item.model} (${catalogManufacturer(c.item)})`,
          catalogSourceText(c.item),
          formatRu(c.item.noiseReductionDba ?? 0, 1),
          formatRu(c.pressureDropPa, 1),
          c.velocityMs !== null ? formatRu(c.velocityMs, 2) : "—",
          c.estimatedDba !== null ? formatRu(c.estimatedDba, 1) : "—",
          c.ok ? "подобран" : c.issues[0] ?? "не проходит проверки",
        ],
        kind: "data",
      });
    }

    const roomRows: ReportRow[] = [];
    if (result.roomAcoustics) {
      roomRows.push({
        cells: ["Частота, Гц", "Эквивалентная площадь A, м²", "Средний α", "Время реверберации T, с"],
        kind: "header",
      });
      result.roomAcoustics.bandsHz.forEach((freq, i) => {
        const t = result.roomAcoustics?.reverberationTimeSec[i];
        roomRows.push({
          cells: [
            String(freq),
            formatRu(result.roomAcoustics?.equivalentAbsorptionAreaM2[i] ?? 0, 2),
            formatRu(result.roomAcoustics?.meanAbsorption[i] ?? 0, 3),
            t !== null && t !== undefined ? formatRu(t, 2) : "—",
          ],
          kind: "data",
        });
      });
    }

    const networkRows: ReportRow[] = [];
    const networkOctaveRows: ReportRow[] = [];
    if (result.network) {
      networkRows.push({
        cells: [
          "Выпуск",
          "Тип",
          "Помещение",
          "Участков пути",
          "L_w на выпуске (500 Гц), дБ",
          "Затухание пути (500 Гц), дБ",
          "L_p в помещении (500 Гц), дБ",
          "L_A, дБА",
          "Запас, дБА",
        ],
        kind: "header",
      });
      const included = new Set(result.network.includedTerminalIds);
      for (const t of result.network.terminals) {
        const kindLabel = t.kind === "grille" ? "решётка" : t.kind === "diffuser" ? "диффузор" : t.kind === "equipment" ? "оборудование" : "выпуск";
        networkRows.push({
          cells: [
            `${t.terminalLabel}${included.has(t.sectionId) ? "" : " (не учтён)"}`,
            kindLabel,
            t.roomLabel ?? "—",
            String(t.pathSectionIds.length),
            formatRu(t.terminalPowerDb[3] ?? 0, 1),
            formatRu(t.pathAttenuationDb[3] ?? 0, 1),
            formatRu(t.receiverLpDb[3] ?? 0, 1),
            formatRu(t.receiverDba, 1),
            formatRu(t.marginDba, 1),
          ],
          kind: "data",
        });
      }
      networkRows.push({
        cells: [
          "Суммарно по включённым выпускам",
          "—",
          result.network.targetRoomMatched ? "выбранное помещение" : "все выпуски",
          "—",
          formatRu(result.network.summedPowerDb[3] ?? 0, 1),
          "—",
          formatRu(result.network.summedLpDb[3] ?? 0, 1),
          formatRu(result.network.summedDba, 1),
          formatRu(result.network.marginDba, 1),
        ],
        kind: "data",
      });

      networkOctaveRows.push({
        cells: ["Выпуск / величина, Гц", ...result.bandsHz.map((freq) => String(freq))],
        kind: "header",
      });
      for (const t of result.network.terminals) {
        networkOctaveRows.push({
          cells: [`${t.terminalLabel} (L_w, дБ)`, ...t.terminalPowerDb.map((l) => formatRu(l, 1))],
          kind: "data",
        });
      }
      networkOctaveRows.push({
        cells: ["Суммарно L_p в помещении, дБ", ...result.network.summedLpDb.map((l) => formatRu(l, 1))],
        kind: "data",
      });
    }

    entries.push({ title, intro, octaveRows, roomRows, networkRows, networkOctaveRows, checksRows, silencerRows });
  }

  const assumptions = [
    "Октавный спектр вентилятора восстановлен по паспортному уровню звука по справочной форме (СП 271 не задаёт универсальную форму: п. 6.3.2, таблица 6.1; прил. Б); при наличии октавных уровней источника расчёт уточнить.",
    "Естественное затухание в воздуховодах принято по СП 271.1325800.2016, таблица 7.1 (круглые металлические воздуховоды; d > 1600 мм — по строке 810–1600 мм; прямоугольное сечение и теплоизоляция не учитываются). Распределение снижения шумоглушителя по октавам — справочная форма (прил. В СП 271 даёт таблицы В.1–В.4 для конкретных типоразмеров); уточнить по паспортам.",
    "Учтено затухание по длине воздуховода/участков, глушителю и дополнительное затухание; шум дросселей, отводов и генерация в решётках не рассчитываются.",
    "Предельные уровни приняты по СП 51.13330.2011 (с изм. № 1–4), таблица 1, с поправкой −5 дБ для оборудования систем вентиляции и кондиционирования (примечание 3); значения сверены по открытой публикации, перед проектом сверить с официальным изданием. Таблица 5.1 СП 271.1325800.2016 (2016) приведена справочно: её поз. 1 и 19 не совпадают с действующей таблицей 1 СП 51; затухание в прямых воздуховодах — по таблице 7.1 СП 271 (проверено).",
    "Уровень звука в расчётной точке оценён по полусферическому распространению от выпусков; при заданной отделке помещения эквивалентная площадь звукопоглощения A = Σ(α_i·S_i) и время реверберации T = 0,161·V/A (формула Сэбина) рассчитываются по октавам, постоянная помещения R учитывается по полосам; иначе отражения учитываются по среднему α или не учитываются.",
    "Коэффициенты звукопоглощения отделочных материалов — типовые справочные значения (не нормируемые), требуют сверки с паспортами материалов и справочниками; формула Сэбина — справочная методика.",
    "При расчёте по сети распространение выполняется по участкам от корня к выпускам (решёткам, диффузорам, оборудованию) с затуханием по длине (таблица 7.1 СП 271) и дополнительным затуханием; уровни выпусков и дополнительных источников суммируются энергетически (10·lg Σ 10^(0,1·L)); местные сопротивления, ответвления и генерация в выпусках не рассчитываются.",
  ];

  const normatives = [
    "СП 51.13330.2011 (с изм. № 1–4) «Защита от шума» — таблица 1, поз. 1, 4, 5–7, 9, 13, 14, 19, 20, примечания 3–4 (предельные уровни и поправки сверены).",
    "СП 271.1325800.2016 «Системы шумоглушения воздушного отопления, вентиляции и кондиционирования воздуха» — таблица 5.1 (допустимые УЗД систем ОВК с поправкой −5 дБ; справочно), п. 7.2.1, таблица 7.1 (затухание в прямых металлических воздуховодах; проверено), приложение В (таблицы В.1–В.4 — справочно); универсальные формы спектра вентилятора и снижения глушителя по октавам СП 271 не задаёт (таблица 6.1, прил. Б, В) — в расчёте допущения.",
    "СП 60.13330.2020 (с изм. 1–3) — вентиляторы, воздуховоды, требования к шуму в помещениях.",
    "Акустика помещения (A = ΣαS, T = 0,161·V/A) и распространение шума по сети — расчётная методика; коэффициенты звукопоглощения отделки — справочные значения, требуют сверки (см. отчёт о верификации).",
  ];

  return { title: "Акустический расчёт систем вентиляции", entries, assumptions, normatives };
}

export interface NaturalVentReportEntry {
  title: string;
  intro: string[];
  paramsRows: ReportRow[];
  checksRows: ReportRow[];
}

export interface NaturalVentReport {
  title: string;
  entries: NaturalVentReportEntry[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Естественная вентиляция» по сохранённым проверкам тяги. */
export function buildNaturalVentReport(calcs: CalculationRow[]): NaturalVentReport {
  const entries: NaturalVentReportEntry[] = [];

  for (const row of calcs) {
    const parsed = parseNaturalCalc(row);
    if (!parsed) continue;
    const { input, result } = parsed;
    const title = `${input.systemCode || "ЕВ"} — ${input.name || "Естественная вентиляция"}`;
    const intro = [
      `Высота между проёмами: ${formatRu(input.heightM, 2)} м; температуры наружного/внутреннего воздуха: ${formatRu(input.outdoorTempC, 1)} / ${formatRu(input.indoorTempC, 1)} °C`,
      `Тепловой напор: ${formatRu(result.thermalPressurePa, 2)} Па; ветровой напор: ${formatRu(result.windPressurePa, 2)} Па; всего: ${formatRu(result.totalPressurePa, 2)} Па`,
      `Расчётный расход через проёмы: ${formatRu(result.flowM3h, 0)} м³/ч; требуемый: ${formatRu(result.requiredFlowM3h, 0)} м³/ч`,
      result.meetsRequirements ? "Проверка выполнена: требования обеспечиваются" : "Проверка не выполнена: см. проверки ниже",
    ];

    const paramsRows: ReportRow[] = [{ cells: ["Параметр", "Значение"], kind: "header" }];
    const add = (p: string, v: string) => paramsRows.push({ cells: [p, v], kind: "data" });
    add("Плотность наружного воздуха", `${formatRu(result.outdoorDensityKgM3, 3)} кг/м³`);
    add("Плотность внутреннего воздуха", `${formatRu(result.indoorDensityKgM3, 3)} кг/м³`);
    add("Тепловой (стековый) напор", `${formatRu(result.thermalPressurePa, 2)} Па`);
    add("Ветровой напор", `${formatRu(result.windPressurePa, 2)} Па`);
    add("Располагаемый напор", `${formatRu(result.totalPressurePa, 2)} Па`);
    add("Напор на проёмы", `${formatRu(result.openingPressurePa, 2)} Па`);
    add("Площадь приточного проёма", `${formatRu(input.inletAreaM2, 3)} м²`);
    add("Площадь вытяжного проёма", `${formatRu(input.outletAreaM2, 3)} м²`);
    add("Эквивалентная площадь проёмов", `${formatRu(result.equivalentAreaM2, 3)} м²`);
    add("Требуемая эквивалентная площадь", result.requiredEquivalentAreaM2 !== null ? `${formatRu(result.requiredEquivalentAreaM2, 3)} м²` : "—");
    add("Расчётный расход", `${formatRu(result.flowM3h, 0)} м³/ч`);
    add("Требуемый расход", `${formatRu(result.requiredFlowM3h, 0)} м³/ч`);
    add("Сопротивление тракта", `${formatRu(result.networkLossPa, 2)} Па`);
    add("Запас по напору", `${formatRu(result.pressureMarginPa, 2)} Па`);

    const checksRows: ReportRow[] = [{ cells: ["Проверка", "Результат", "Сообщение"], kind: "header" }];
    for (const c of result.checks) {
      checksRows.push({ cells: [c.title, c.ok ? "проходит" : "не проходит", c.message], kind: "data" });
    }

    entries.push({ title, intro, paramsRows, checksRows });
  }

  const assumptions = [
    "Располагаемый напор определён по тепловому (стековому) и ветровому давлению; аэродинамические коэффициенты и распределение давления по фасадам требуют уточнения по СП 60.13330.2020 и проекту.",
    "Расход через проёмы определён по формуле истечения с эквивалентной площадью последовательно соединённых приточного и вытяжного проёмов.",
    "Сопротивление тракта учитывается как постоянная величина при требуемом расходе; при существенном отклонении расхода уточнить по аэродинамическому расчёту сети.",
    "Расчёт является оценочной проверкой возможности естественной тяги и не заменяет расчёт аэрации с учётом ветрового давления по фасадам и теплового баланса помещений.",
  ];

  const normatives = [
    "СП 60.13330.2020 (с изм. 1–3) «Отопление, вентиляция и кондиционирование воздуха» — естественная вентиляция, воздухообмен (сверить редакцию).",
    "СП 131.13330.2025 «Строительная климатология» — расчётные параметры наружного воздуха (сверка).",
    "СП 20.13330.2016 «Нагрузки и воздействия» — ветровое давление (справочно).",
  ];

  return { title: "Естественная вентиляция", entries, assumptions, normatives };
}


export interface HydraulicsReportEntry {
  title: string;
  intro: string[];
  paramsRows: ReportRow[];
  checksRows: ReportRow[];
  branchesRows: ReportRow[];
  valvesRows: ReportRow[];
  equipmentRows: ReportRow[];
  ringsRows: ReportRow[];
  pumpRows: ReportRow[];
}

export interface HydraulicsReport {
  title: string;
  entries: HydraulicsReportEntry[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Гидравлика систем тепло- и холодоснабжения» по сохранённым расчётам. */
export function buildHydraulicsReport(calcs: CalculationRow[]): HydraulicsReport {
  const entries: HydraulicsReportEntry[] = [];
  for (const row of calcs) {
    const parsed = parseHydraulicsCalc(row);
    if (!parsed) continue;
    const { input, result, selectedPump, pumpAlternatives } = parsed;
    const title = `${input.systemCode || "ХС"} — ${input.name || "Гидравлический расчёт"}`;
    const intro = [
      `Режим: ${input.mode === "cooling" ? "холодоснабжение" : "теплоснабжение"}; нагрузка ${formatRu(result.totalLoadKw, 1)} кВт; ΔT ${formatRu(result.deltaTK, 1)} К; материал труб: ${result.materialLabel}`,
      `Расход воды: ${formatRu(result.totalFlowM3h, 2)} м³/ч; магистраль ⌀${formatRu(result.main.diameterMm, 0)} мм, v = ${formatRu(result.main.velocityMs, 2)} м/с`,
      `Худшая ветвь «${result.worstBranchName}»: потери ${formatRu(result.worstPathPa, 0)} Па; требуемый напор насоса ${formatRu(result.requiredPumpHeadM, 2)} м (${formatRu(result.requiredPumpHeadPa, 0)} Па) с запасом ${formatRu(result.reservePercent, 0)} %`,
    ];
    if (selectedPump) {
      intro.push(
        `Выбран насос: ${selectedPump.item.model} (${catalogManufacturer(selectedPump.item)}); ${catalogSourceText(selectedPump.item)}; рабочая точка ${selectedPump.workingQ_M3h !== null ? formatRu(selectedPump.workingQ_M3h, 2) : "—"} м³/ч, ${selectedPump.workingH_M !== null ? formatRu(selectedPump.workingH_M, 2) : "—"} м; мощность ${selectedPump.item.powerKw} кВт`,
      );
    }
    const paramsRows: ReportRow[] = [{ cells: ["Параметр", "Значение"], kind: "header" }];
    const add = (p: string, v: string) => paramsRows.push({ cells: [p, v], kind: "data" });
    add("Расход воды", `${formatRu(result.totalFlowM3h, 2)} м³/ч`);
    add("Худшая ветвь", result.worstBranchName);
    add("Потери по худшей ветви", `${formatRu(result.worstPathPa, 0)} Па`);
    add("Требуемый напор насоса", `${formatRu(result.requiredPumpHeadM, 2)} м вод. ст. (${formatRu(result.requiredPumpHeadPa, 0)} Па)`);
    add("Требуемый расход насоса", `${formatRu(result.requiredPumpFlowM3h, 2)} м³/ч`);
    add("Потери в магистрали (подача+обратка)", `${formatRu(result.main.pipeLossPa, 0)} Па`);
    add("Сопротивление чиллера", `${formatRu(result.chillerLossPa, 0)} Па`);
    if (result.commonEquipmentLossPa !== undefined) {
      add("Потери в общем оборудовании (всего)", `${formatRu(result.commonEquipmentLossPa, 0)} Па`);
    }
    add("Технологические потери в оборудовании", `${result.equipmentLosses?.length ?? 0} поз.`);
    if (selectedPump) {
      const npshText =
        selectedPump.npshRequiredM !== null && selectedPump.npshRequiredM !== undefined
          ? `NPSHa ${selectedPump.npshAvailableM !== null && selectedPump.npshAvailableM !== undefined ? formatRu(selectedPump.npshAvailableM, 2) : "—"} м / NPSHr ${formatRu(selectedPump.npshRequiredM, 2)} м (${selectedPump.cavitationOk ? "кавитация не возникает" : "кавитационный запас недостаточен"})`
          : `NPSHa ${selectedPump.npshAvailableM !== null && selectedPump.npshAvailableM !== undefined ? formatRu(selectedPump.npshAvailableM, 2) : "—"} м; NPSHr не задан`;
      add("Кавитационный запас выбранного насоса", npshText);
    }

    const checksRows: ReportRow[] = [{ cells: ["Проверка", "Результат", "Сообщение"], kind: "header" }];
    for (const c of result.checks) {
      checksRows.push({ cells: [c.title, c.ok ? "проходит" : "не проходит", c.message], kind: "data" });
    }
    if (selectedPump?.checks) {
      for (const c of selectedPump.checks) {
        checksRows.push({
          cells: [`Насос ${selectedPump.item.model}: ${c.title}`, c.ok ? "проходит" : "не проходит", c.message],
          kind: "data",
        });
      }
    } else if (selectedPump) {
      checksRows.push({
        cells: [
          `Насос ${selectedPump.item.model}: проверки`,
          selectedPump.ok ? "проходит" : "не проходит",
          selectedPump.issues[0] ?? "Проверки насоса выполнены.",
        ],
        kind: "data",
      });
    }

    const branchesRows: ReportRow[] = [
      {
        cells: ["Ветвь", "Нагрузка, кВт", "Расход, м³/ч", "⌀, мм", "v, м/с", "Потери ветви, Па", "Δp клапана, Па", "Kv, м³/ч"],
        kind: "header",
      },
    ];
    for (const b of result.branches) {
      branchesRows.push({
        cells: [
          b.name,
          formatRu(b.loadKw, 1),
          formatRu(b.flowM3h, 2),
          formatRu(b.diameterMm, 0),
          formatRu(b.velocityMs, 2),
          formatRu(b.totalBranchLossPa, 0),
          formatRu(b.balancingValvePressurePa, 0),
          b.balancingKvRequired !== null ? formatRu(b.balancingKvRequired, 2) : "—",
        ],
        kind: "data",
      });
    }

    const valvesRows: ReportRow[] = [
      {
        cells: [
          "Ветвь",
          "Тип клапана",
          "Модель",
          "Производитель, каталог, источник",
          "Kv треб., м³/ч",
          "Kvs, м³/ч",
          "Δp, Па",
          "Авторитет",
          "Настройка",
          "Статус",
        ],
        kind: "header",
      },
    ];
    for (const b of result.branches) {
      if (b.controlValve) {
        valvesRows.push({
          cells: [
            b.name,
            "Регулирующий",
            b.controlValve.valve.model,
            catalogSourceText(b.controlValve.valve),
            "—",
            formatRu(b.controlValve.valve.kvM3h, 2),
            formatRu(b.controlValve.pressurePa, 0),
            b.controlValve.authority !== null ? formatRu(b.controlValve.authority, 2) : "—",
            "—",
            b.controlValve.ok ? "подобран" : b.controlValve.issues[0] ?? "не проходит",
          ],
          kind: "data",
        });
      }
      if (b.balancingValve) {
        valvesRows.push({
          cells: [
            b.name,
            "Балансировочный",
            b.balancingValve.valve.model,
            catalogSourceText(b.balancingValve.valve),
            b.balancingKvRequired !== null ? formatRu(b.balancingKvRequired, 2) : "—",
            formatRu(b.balancingValve.valve.kvM3h, 2),
            formatRu(b.balancingValve.pressurePa, 0),
            b.balancingValve.authority !== null ? formatRu(b.balancingValve.authority, 2) : "—",
            b.balancingValve.setting !== null
              ? `${formatRu(b.balancingValve.setting, 2)} ${b.balancingValve.settingUnit}${b.balancingValve.settingPercent !== null ? ` (${formatRu(b.balancingValve.settingPercent, 0)} %)` : ""}`
              : "—",
            b.balancingValve.ok ? "подобран" : b.balancingValve.issues[0] ?? "не проходит",
          ],
          kind: "data",
        });
      }
    }

    const equipmentRows: ReportRow[] = [
      { cells: ["Контур", "Оборудование", "Потери, Па"], kind: "header" },
    ];
    for (const e of result.equipmentLosses ?? []) {
      equipmentRows.push({
        cells: [
          e.scope === "common" ? "Общий" : `Ветвь «${e.branchName ?? "—"}»`,
          e.name,
          formatRu(e.pressurePa, 0),
        ],
        kind: "data",
      });
    }

    const ringsRows: ReportRow[] = [
      {
        cells: ["Кольцо", "Ветви", "Расход расч., м³/ч", "Естественное распределение, м³/ч", "Естественная невязка, %", "Невязка после настройки, %", "Статус"],
        kind: "header",
      },
    ];
    for (const r of result.rings ?? []) {
      ringsRows.push({
        cells: [
          r.ringId,
          r.branchNames.join(", "),
          formatRu(r.totalDesignFlowM3h, 2),
          r.branches.map((b) => `${b.branchName}: ${formatRu(b.naturalFlowM3h, 2)}`).join("; "),
          formatRu(r.maxNaturalMismatchPercent, 1),
          formatRu(r.maxFinalMismatchPercent, 1),
          r.ok ? "увязано" : "не увязано",
        ],
        kind: "data",
      });
    }

    const pumpRows: ReportRow[] = [
      {
        cells: [
          "Модель",
          "Производитель, каталог, источник",
          "Q, м³/ч",
          "H, м",
          "КПД, %",
          "N кат., кВт",
          "N треб., кВт",
          "Рабочая точка",
          "NPSHa, м",
          "NPSHr, м",
          "Кавитация",
          "Статус",
        ],
        kind: "header",
      },
    ];
    const cands = [...(selectedPump ? [selectedPump] : []), ...pumpAlternatives.filter((p) => p.item.id !== selectedPump?.item.id)];
    for (const p of cands) {
      const npsha = p.npshAvailableM;
      const npshr = p.npshRequiredM;
      pumpRows.push({
        cells: [
          `${p.item.model} (${catalogManufacturer(p.item)})`,
          catalogSourceText(p.item),
          formatRu(p.item.flowM3h, 1),
          formatRu(p.item.headM, 1),
          formatRu(p.efficiencyPercent !== undefined ? p.efficiencyPercent : p.item.efficiency * 100, 0),
          formatRu(p.item.powerKw, 2),
          p.requiredMotorKw !== null ? formatRu(p.requiredMotorKw, 2) : "—",
          p.workingQ_M3h !== null && p.workingH_M !== null ? `${formatRu(p.workingQ_M3h, 2)} м³/ч; ${formatRu(p.workingH_M, 2)} м` : "—",
          npsha !== null && npsha !== undefined ? formatRu(npsha, 2) : "—",
          npshr !== null && npshr !== undefined ? formatRu(npshr, 2) : "нет данных",
          p.cavitationChecked === false || npshr === null || npshr === undefined
            ? "не проверялась"
            : p.cavitationOk
              ? `запас ${formatRu(p.npshMarginM ?? 0, 2)} м`
              : "недостаточен",
          p.ok ? "подобран" : p.issues[0] ?? "не проходит проверки",
        ],
        kind: "data",
      });
    }
    entries.push({ title, intro, paramsRows, checksRows, branchesRows, valvesRows, equipmentRows, ringsRows, pumpRows });
  }

  return {
    title: "Гидравлика систем тепло- и холодоснабжения",
    entries,
    assumptions: [
      "Гидравлический расчёт выполнен для двухтрубной симметричной схемы: магистраль (подача и обратка), ветви и кольца (группы параллельных ветвей) к потребителям; потери в трубопроводах и арматуре определяются по длине, местным сопротивлениям Σζ и каталогам.",
      "Свойства воды приняты при 20 °C (ρ = 998 кг/м³, c = 4,186 кДж/(кг·К), ν = 1,004·10⁻⁶ м²/с); шероховатость труб — по справочнику материалов; перед проектом сверить с сортаментом.",
      "Kv и Kvs клапанов, характеристика настройки балансировочных клапанов и кривая Q–H насосов принимаются из каталогов; при отсутствии таблицы настройки применяется линейная зависимость Kv (справочно). Авторитет регулирующего клапана a = Δp_кл/(Δp_кл + Δp_контура) проверяется по справочному минимуму; для балансировочных клапанов настройка определяется обратной интерполяцией Kv(setting) с контролем невязки.",
      "Увязка колец рассматривается как распределение расходов между параллельными ветвями по равенству потерь давления (S = Δp/Q²); сложные многокольцевые сети требуют узлового расчёта. Потери в оборудовании (чиллер, теплообменник, фильтр, потребитель) задаются по паспортам и суммируются с потерями труб.",
      "Подбор насоса выполнен по кривой Q–H из каталога с проверкой рабочей точки, КПД, мощности двигателя и кавитационного запаса NPSHa ≥ NPSHr + запас; NPSHa рассчитан по давлению насыщенных паров воды (коэффициенты Антуана), давлению на всасывании и потерям всасывающей линии. Для демонстрационного каталога характеристики синтетические, для проверенных каталогов указаны производитель, модель и паспорт источника.",
    ],
    normatives: [
      "СП 124.13330.2012 (с изм. 1–3) «Тепловые сети» — гидравлический расчёт (справочно, требуется сверка).",
      "СП 60.13330.2020 (с изм. 1–3) — системы отопления, вентиляции и холодоснабжения, водяные контуры.",
      "Каталоги насосов и арматуры — источник характеристик (по мере загрузки).",
    ],
  };
}

export interface ElectricalReport {
  title: string;
  intro: string[];
  summaryRows: ReportRow[];
  loadRows: ReportRow[];
  checksRows: ReportRow[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Электроснабжение и электрические нагрузки» по выбранному оборудованию. */
export function buildElectricalReport(data: ElectricalSource): ElectricalReport {
  const schedule = buildElectricalSchedule(data);
  const ev = schedule.result.ok ? schedule.result.value : null;
  const summaryRows: ReportRow[] = [{ cells: ["Показатель", "Значение"], kind: "header" }];
  if (ev) {
    summaryRows.push(
      { cells: ["Потребителей в ведомости", String(schedule.rows.length)], kind: "data" },
      { cells: ["Установленная мощность, кВт", formatRu(ev.installedKw, 2)], kind: "data" },
      { cells: ["Коэффициент одновременности", formatRu(ev.simultaneityFactor, 2)], kind: "data" },
      { cells: ["Расчётная мощность, кВт", formatRu(ev.demandKw, 2)], kind: "data" },
      { cells: ["Расчётный ток группы, А", formatRu(ev.totalCurrentA, 1)], kind: "data" },
      { cells: ["Вводной автоматический выключатель, А", ev.feederBreakerA !== null ? String(ev.feederBreakerA) : "не подобран"], kind: "data" },
      { cells: ["Питающий кабель, мм²", ev.feederCableSectionMm2 !== null ? formatRu(ev.feederCableSectionMm2, 1) : "не подобран"], kind: "data" },
    );
  } else {
    summaryRows.push({ cells: ["Статус", schedule.result.errors[0]?.message ?? "Электрические нагрузки не рассчитаны."], kind: "data" });
  }

  const loadRows: ReportRow[] = [
    {
      cells: [
        "Поз.",
        "Потребитель",
        "Категория",
        "Система",
        "P уст., кВт",
        "Кол-во",
        "k_с",
        "cosφ",
        "Фазы",
        "U, В",
        "P расч., кВт",
        "I, А",
        "Автомат, А",
        "Кабель, мм²",
        "L, м",
        "ΔU, %",
        "Статус",
      ],
      kind: "header",
    },
  ];
  for (const r of schedule.rows) {
    loadRows.push({
      cells: [
        String(r.position),
        r.name,
        r.category,
        r.system,
        formatRu(r.installedKw, 2),
        String(r.quantity),
        formatRu(r.demandFactor, 2),
        formatRu(r.cosPhi, 2),
        String(r.phases),
        formatRu(r.voltageV, 0),
        formatRu(r.demandKw, 2),
        formatRu(r.designCurrentA, 2),
        r.breakerA !== null ? String(r.breakerA) : "—",
        r.cableSectionMm2 !== null ? formatRu(r.cableSectionMm2, r.cableSectionMm2 % 1 === 0 ? 0 : 1) : "—",
        formatRu(r.cableLengthM, 1),
        r.voltageDropPercent !== null ? formatRu(r.voltageDropPercent, 2) : "—",
        r.ok ? "ок" : r.issues[0] ?? "проверить",
      ],
      kind: "data",
    });
  }

  const checksRows: ReportRow[] = [{ cells: ["Проверка", "Результат", "Сообщение"], kind: "header" }];
  for (const c of ev?.checks ?? []) {
    checksRows.push({ cells: [c.title, c.ok ? "проходит" : "не проходит", c.message], kind: "data" });
  }

  const intro = ev
    ? [
        `Потребителей в ведомости: ${schedule.rows.length}; категорий оборудования: ${new Set(schedule.rows.map((r) => r.category)).size}`,
        `Установленная мощность: ${formatRu(ev.installedKw, 2)} кВт; расчётная с k_одн = ${formatRu(ev.simultaneityFactor, 2)}: ${formatRu(ev.demandKw, 2)} кВт`,
        `Расчётный ток группы: ${formatRu(ev.totalCurrentA, 1)} А; вводной автомат: ${ev.feederBreakerA !== null ? `${ev.feederBreakerA} А` : "не подобран"}; питающий кабель: ${ev.feederCableSectionMm2 !== null ? `${formatRu(ev.feederCableSectionMm2, 1)} мм²` : "не подобран"}`,
        `Не учтено позиций с недостающими данными: ${schedule.missingData.length}`,
      ]
    : [`Электрические нагрузки не рассчитаны: ${schedule.result.errors[0]?.message ?? "нет потребителей"}.`];

  return {
    title: "Электроснабжение и электрические нагрузки",
    intro,
    summaryRows,
    loadRows,
    checksRows,
    assumptions: schedule.assumptions,
    normatives: schedule.normatives,
  };
}

export interface AutomationReport {
  title: string;
  intro: string[];
  deviceRows: ReportRow[];
  signalRows: ReportRow[];
  interlockRows: ReportRow[];
  assumptions: string[];
  normatives: string[];
}

/** Раздел отчёта «Автоматизация, сигналы и блокировки» по ведомости КИП. */
export function buildAutomationReport(data: KipSource): AutomationReport {
  const kip = buildKipSchedule(data);

  const deviceRows: ReportRow[] = [
    { cells: ["Поз.", "Система", "Вид", "Устройство", "Тип / прибор", "Кол-во", "Примечание"], kind: "header" },
  ];
  for (const d of kip.devices) {
    deviceRows.push({
      cells: [
        String(d.position),
        d.system,
        kipDeviceKindLabel(d.kind),
        d.name,
        d.device,
        String(d.quantity),
        d.note || "—",
      ],
      kind: "data",
    });
  }

  const signalRows: ReportRow[] = [
    {
      cells: ["Поз.", "Система", "Оборудование", "Параметр", "Прибор / сигнал", "Кол-во", "Тип", "Примечание"],
      kind: "header",
    },
  ];
  for (const r of kip.rows) {
    signalRows.push({
      cells: [
        String(r.position),
        r.system,
        r.equipment,
        r.parameter,
        r.device,
        String(r.quantity),
        r.signal,
        r.note || "—",
      ],
      kind: "data",
    });
  }

  const interlockRows: ReportRow[] = [
    { cells: ["Поз.", "Система", "Блокировка / сигнал", "Условие", "Действие", "Норматив", "Примечание"], kind: "header" },
  ];
  for (const it of kip.interlocks) {
    interlockRows.push({
      cells: [
        String(it.position),
        it.system,
        it.name,
        it.condition,
        it.action,
        it.normative,
        it.note || "—",
      ],
      kind: "data",
    });
  }

  const intro = [
    `Датчиков/приборов: ${kip.deviceTotals.sensor}; контроллеров/шкафов: ${kip.deviceTotals.controller}; исполнительных механизмов: ${kip.deviceTotals.actuator}`,
    `Сигналов ввода/вывода: ${kip.totals.total} (AI ${kip.totals.AI}, AO ${kip.totals.AO}, DI ${kip.totals.DI}, DO ${kip.totals.DO})`,
    `Блокировок и сигналов автоматики: ${kip.interlocks.length}`,
    "Состав и алгоритмы требуют сверки с проектом автоматики, АПС и заданием на диспетчеризацию.",
  ];

  const assumptions = [
    "Перечни датчиков, контроллеров и исполнительных механизмов сформированы по сохранённым сетям, подборам оборудования, расчётам дымоудаления, подпора и гидравлики; один контроллер (шкаф) на систему — принятое допущение, уточняется по проекту автоматики.",
    "Состав сигналов и блокировок — проектная оценка; конкретные алгоритмы, адресация, резервирование и пожарные приоритеты уточняются по СП 484.1311500.2020, СП 486.1311500.2020 и проекту АПС/ППЗ.",
    "Требования СП 484.1311500.2020 и СП 486.1311500.2020 сверены в объёме редакции и области применения; пункты и числовые требования требуют сверки с действующими редакциями и проектом.",
    "Мощность электроприводов в ведомости электроснабжения при отсутствии каталожных данных принята 0,05 кВт на привод — допущение, уточнить по паспортам.",
  ];

  const normatives = [
    "СП 484.1311500.2020 (с изм. № 1) «Системы противопожарной защиты. Системы пожарной сигнализации и автоматизация систем противопожарной защиты» — редакция и область применения проверены; конкретные требования к автоматизации и алгоритмам требуют сверки с проектом.",
    "СП 486.1311500.2020 (с изм. № 1) «Системы противопожарной защиты. Перечень зданий, сооружений, помещений и оборудования, подлежащих защите автоматическими установками пожаротушения и системами пожарной сигнализации» — проверены п. 4.4, таблица 1 п. 4.1, таблица 3 пп. 27.1–27.2; перечень объектов в расчёте не проверяется.",
    "СП 7.13130.2013 (с изм. № 1–3), пп. 7.20–7.22 — управление противодымной вентиляцией (проверено).",
  ];

  return {
    title: "Автоматизация, сигналы и блокировки",
    intro,
    deviceRows,
    signalRows,
    interlockRows,
    assumptions,
    normatives,
  };
}

/** Таблица размещённого на планах этажей оборудования для отчёта. */
export function buildPlanEquipmentReport(data: ProjectData): ReportRow[] {
  const rows: ReportRow[] = [
    {
      cells: ["Этаж", "Помещение", "Тип", "Система", "Марка / подпись", "X, px", "Y, px"],
      kind: "header",
    },
  ];
  for (const floor of data.floors) {
    const floorRooms = data.rooms.filter((room) => room.floorId === floor.id);
    for (const item of floor.planEquipment ?? []) {
      if (!isValidPlanEquipment(item)) continue;
      const room = item.roomId ? floorRooms.find((r) => r.id === item.roomId) : undefined;
      rows.push({
        cells: [
          `${floor.number}${floor.name ? ` · ${floor.name}` : ""}`,
          room ? `${room.number} · ${room.name}` : "—",
          planEquipmentKindLabel(item.kind),
          item.systemCode,
          item.label?.trim() || "—",
          formatRu(item.x, 1),
          formatRu(item.y, 1),
        ],
        kind: "data",
      });
    }
  }
  return rows;
}

export interface EnergyReport {
  title: string;
  intro: string[];
  summaryRows: ReportRow[];
  systemRows: ReportRow[];
  monthlyRows: ReportRow[];
  checksRows: ReportRow[];
  monthly: { label: string; totalKwh: number }[];
  assumptions: string[];
  normatives: string[];
}

function energyCheckResultText(ok: boolean | null): string {
  return ok === null ? "нет данных" : ok ? "в пределах цели (требует сверки)" : "выше/ниже цели (требует сверки)";
}

/** Раздел отчёта «Энергоэффективность и годовое энергопотребление». */
export function buildEnergyReport(data: ProjectData): EnergyReport {
  const assessment = buildEnergyEfficiency(data);
  const checkByCode = new Map(assessment.checks.map((c) => [c.code, c]));
  const sfpCheck = checkByCode.get("sfp");
  const annualCheck = checkByCode.get("annualSpecific");
  const recoveryCheck = checkByCode.get("recovery");

  const intro = [
    `Объект: ${data.project.name}; климат: ${assessment.climateCity}; систем с расходом воздуха: ${assessment.systems.length}`,
    `Суммарный расчётный расход воздуха: ${formatRu(assessment.totalFlowM3h, 0)} м³/ч; установленная (расчётная) мощность вентиляторов: ${formatRu(assessment.designFanPowerKw, 2)} кВт`,
    `Годовое потребление электроэнергии: ${formatRu(assessment.annualTotalKwh, 0)} кВт·ч/год (вентиляторы ${formatRu(assessment.annualFanKwh, 0)}, нагрев ${formatRu(assessment.annualHeatingKwh, 0)}, охлаждение ${formatRu(assessment.annualCoolingKwh, 0)}); экономия от рекуперации: ${formatRu(assessment.annualRecoverySavingKwh, 0)} кВт·ч/год`,
    `Режим работы: ${formatRu(assessment.settings.hoursPerDay, 1)} ч/сут, ${formatRu(assessment.settings.daysPerWeek, 1)} дн/нед; коэффициент загрузки вентиляторов ${formatRu(assessment.settings.fanLoadFactor, 2)}; COP нагрева ${formatRu(assessment.settings.heatingCop, 2)}, охлаждения ${formatRu(assessment.settings.coolingCop, 2)}`,
    "Целевые удельные показатели приняты как справочные ориентиры и требуют сверки с проектом и действующими редакциями нормативных документов.",
  ];

  const summaryRows: ReportRow[] = [
    { cells: ["Показатель", "Значение", "Цель / проверка"], kind: "header" },
    {
      cells: [
        "Удельная мощность вентиляторов (SFP)",
        `${formatRu(assessment.specificFanPowerKwPerM3s, 2)} кВт/(м³/с)`,
        sfpCheck ? `${energyCheckResultText(sfpCheck.ok)}; ${sfpCheck.message}` : "—",
      ],
      kind: "data",
    },
    {
      cells: [
        "Годовое потребление электроэнергии",
        `${formatRu(assessment.annualTotalKwh, 0)} кВт·ч/год`,
        `вентиляторы ${formatRu(assessment.annualFanKwh, 0)}; нагрев ${formatRu(assessment.annualHeatingKwh, 0)}; охлаждение ${formatRu(assessment.annualCoolingKwh, 0)} кВт·ч/год`,
      ],
      kind: "data",
    },
    {
      cells: [
        "Экономия от рекуперации теплоты",
        `${formatRu(assessment.annualRecoverySavingKwh, 0)} кВт·ч/год`,
        recoveryCheck ? `${energyCheckResultText(recoveryCheck.ok)}; ${recoveryCheck.message}` : "—",
      ],
      kind: "data",
    },
    {
      cells: [
        "Удельное годовое потребление электроэнергии",
        assessment.specificAnnualKwhPerM2 !== null
          ? `${formatRu(assessment.specificAnnualKwhPerM2, 1)} кВт·ч/(м²·год)`
          : "нет данных",
        annualCheck ? `${energyCheckResultText(annualCheck.ok)}; ${annualCheck.message}` : "—",
      ],
      kind: "data",
    },
    {
      cells: [
        "Потребление без рекуперации (для сравнения)",
        `${formatRu(assessment.annualTotalWithoutRecoveryKwh, 0)} кВт·ч/год`,
        `экономия ${formatRu(assessment.annualRecoverySavingKwh, 0)} кВт·ч/год`,
      ],
      kind: "data",
    },
  ];

  const systemRows: ReportRow[] = [
    {
      cells: [
        "Система",
        "Тип",
        "Расход, м³/ч",
        "Напор, Па",
        "Источник напора",
        "КПД вентилятора, %",
        "SFP, кВт/(м³/с)",
        "Вентиляторы, кВт·ч/год",
        "Нагрев, кВт·ч/год",
        "Охлаждение, кВт·ч/год",
        "Рекуперация, кВт·ч/год",
        "Итого, кВт·ч/год",
        "Проверка",
      ],
      kind: "header",
    },
  ];
  for (const s of assessment.systems) {
    const sourceLabel =
      s.pressureSource === "network"
        ? "сеть"
        : s.pressureSource === "selection"
          ? "подбор"
          : `условно ${formatRu(DEFAULT_PRESSURE_FALLBACK_PA, 0)} Па`;
    systemRows.push({
      cells: [
        s.code,
        s.kind === "supply" ? "приточная" : "вытяжная",
        formatRu(s.flowM3h, 0),
        formatRu(s.pressurePa, 0),
        sourceLabel,
        formatRu(s.fanEfficiency * 100, 0),
        formatRu(s.specificFanPowerKwPerM3s, 2),
        formatRu(s.annualFanKwh, 0),
        formatRu(s.annualHeatingKwh, 0),
        formatRu(s.annualCoolingKwh, 0),
        formatRu(s.annualRecoverySavingKwh, 0),
        formatRu(s.annualTotalKwh, 0),
        s.checkMessage,
      ],
      kind: "data",
    });
  }

  const monthlyRows: ReportRow[] = [
    {
      cells: [
        "Месяц",
        "Средняя t наружного воздуха, °C",
        "Часов работы, ч",
        "Вентиляторы, кВт·ч",
        "Нагрев, кВт·ч",
        "Охлаждение, кВт·ч",
        "Экономия от рекуперации, кВт·ч",
        "Итого, кВт·ч",
      ],
      kind: "header",
    },
  ];
  for (const m of assessment.monthly) {
    monthlyRows.push({
      cells: [
        m.label,
        formatRu(m.avgOutdoorC, 1),
        formatRu(m.hours, 0),
        formatRu(m.fanKwh, 0),
        formatRu(m.heatingKwh, 0),
        formatRu(m.coolingKwh, 0),
        formatRu(m.recoverySavingKwh, 0),
        formatRu(m.totalKwh, 0),
      ],
      kind: "data",
    });
  }

  const checksRows: ReportRow[] = [
    { cells: ["Показатель", "Значение", "Цель", "Результат", "Пояснение", "Источник"], kind: "header" },
  ];
  for (const c of assessment.checks) {
    checksRows.push({
      cells: [
        c.title,
        c.valueText,
        c.targetText,
        c.ok === null ? "нет данных" : c.ok ? "в пределах цели" : "не выполняется",
        c.message,
        c.source,
      ],
      kind: "data",
    });
  }

  return {
    title: "Энергоэффективность и годовое энергопотребление",
    intro,
    summaryRows,
    systemRows,
    monthlyRows,
    checksRows,
    monthly: assessment.monthly.map((m) => ({ label: m.label.slice(0, 3), totalKwh: m.totalKwh })),
    assumptions: assessment.assumptions,
    normatives: assessment.normatives,
  };
}
