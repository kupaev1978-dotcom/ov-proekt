/**
 * Единый журнал проверок проекта: собирает проверки и предупреждения всех модулей
 * (нагрузки, воздухообмен, обработка воздуха, сети, оборудование, кондиционирование,
 * дымоудаление, подпор, акустика, естественная вентиляция, гидравлика, инженерия,
 * комплектность выпуска) в один список со статусом, пояснением, нормативным
 * источником и переходом к исходному экрану. Только читает данные проекта.
 */

import { formatRu } from "../core/units";
import { calcNetwork } from "./ductNetwork";
import {
  AIR_PERIOD_LABELS,
  AIR_PERIODS,
  calcRoomAirTreatmentAll,
  resolveAirHandling,
} from "./airTreatment";
import { parseAcousticsCalc } from "./acousticsData";
import { parseHydraulicsCalc } from "./hydraulicsData";
import { parseNaturalCalc } from "./naturalData";
import { parsePressCalc } from "./pressurizationData";
import { parseSmokeCalc } from "./smokeData";
import { parseSavedSelection } from "./equipment";
import { isHvacKind, parseHvacSelection } from "./hvacData";
import { buildElectricalSchedule } from "./electricalSchedule";
import { buildKipSchedule } from "./kip";
import { buildReleaseCheck, type ReleaseCheckResult } from "./releaseCheck";
import { journalTopicKey } from "./bcfSettings";
import {
  isClosedJournalRemarkStatus,
  readJournalTracking,
  type JournalRemarkEntry,
} from "./journalTracking";
import type { ProjectData } from "./projectService";
import type { ProjectScreenId } from "./dashboard";

export type JournalStatus = "ok" | "warn" | "error";

export type JournalGroupId =
  | "loads"
  | "exchange"
  | "air"
  | "networks"
  | "equipment"
  | "hvac"
  | "smoke"
  | "press"
  | "acoustics"
  | "natural"
  | "hydraulics"
  | "engineering"
  | "completeness";

export interface JournalGroupDef {
  id: JournalGroupId;
  title: string;
  screen: ProjectScreenId;
  source: string;
}

/** Модули журнала в порядке работы над проектом и их нормативные источники. */
export const JOURNAL_GROUPS: JournalGroupDef[] = [
  {
    id: "loads",
    title: "Нагрузки",
    screen: "loads",
    source: "СП 50.13330.2024; СП 60.13330.2020 (с изм. 1–3); СП 131.13330.2025; СанПиН 1.2.3685-21",
  },
  {
    id: "exchange",
    title: "Воздухообмен",
    screen: "rooms",
    source: "СП 60.13330.2020 (с изм. 1–3), п. 7.4.1; СанПиН 1.2.3685-21",
  },
  {
    id: "air",
    title: "Обработка воздуха",
    screen: "air",
    source: "СП 60.13330.2020 (с изм. 1–3); СанПиН 1.2.3685-21",
  },
  {
    id: "networks",
    title: "Сети воздуховодов",
    screen: "network",
    source: "СП 60.13330.2020 (с изм. 1–3) — допустимые скорости и балансировка; справочники аэродинамики (требуют сверки)",
  },
  {
    id: "equipment",
    title: "Подбор оборудования",
    screen: "equipment",
    source: "СП 60.13330.2020 (с изм. 1–3); каталоги производителей",
  },
  {
    id: "hvac",
    title: "Кондиционирование",
    screen: "hvac",
    source: "СП 60.13330.2020 (с изм. 1–3); СП 124.13330.2012 (с изм. 1–3)",
  },
  {
    id: "smoke",
    title: "Дымоудаление",
    screen: "smoke",
    source: "СП 7.13130.2013 (с изм. 1–3), пп. 7.4, 7.5, 7.8, 7.9, 7.11 а, 7.15–7.16, 7.20–7.22; МР к СП 7.13130.2013 (МД 137-13)",
  },
  {
    id: "press",
    title: "Подпор воздуха и МГН",
    screen: "press",
    source: "СП 7.13130.2013 (с изм. 1–3), пп. 7.4, 7.15–7.16; СП 59.13330.2020 (с изм. 1–4); СП 1.13130.2020 (с изм. 1–3)",
  },
  {
    id: "acoustics",
    title: "Акустика",
    screen: "acoustics",
    source: "СП 51.13330.2011 (с изм. 1–4), табл. 1; СП 271.1325800.2016, табл. 7.1",
  },
  {
    id: "natural",
    title: "Естественная вентиляция",
    screen: "natural",
    source: "СП 60.13330.2020 (с изм. 1–3); СП 131.13330.2025; СП 20.13330.2016",
  },
  {
    id: "hydraulics",
    title: "Гидравлика",
    screen: "hydraulics",
    source: "СП 124.13330.2012 (с изм. 1–3); СП 60.13330.2020 (с изм. 1–3)",
  },
  {
    id: "engineering",
    title: "Инженерия",
    screen: "engineering",
    source: "СП 484.1311500.2020 (с изм. № 1); СП 486.1311500.2020 (с изм. № 1); СП 12.13130.2009 (изм. 1), прил. Б; СП 256.1325800.2016; ПУЭ",
  },
  {
    id: "completeness",
    title: "Комплектность выпуска",
    screen: "exchange",
    source: "СП 60.13330.2020 (с изм. 1–3); СП 7.13130.2013 (с изм. 1–3); реестр нормативов проекта",
  },
];

const GROUP_BY_ID = new Map<JournalGroupId, JournalGroupDef>(JOURNAL_GROUPS.map((g) => [g.id, g]));

export interface JournalItem {
  id: string;
  group: JournalGroupId;
  groupTitle: string;
  title: string;
  status: JournalStatus;
  message: string;
  /** Нормативный источник проверки. */
  source: string;
  /** Экран проекта, где находится исходный расчёт. */
  screen: ProjectScreenId;
  /** Отметка замечания: статус, ответственный и срок (если задана). */
  remark?: JournalRemarkEntry;
}

export function isJournalItemClosed(item: Pick<JournalItem, "remark">): boolean {
  return isClosedJournalRemarkStatus(item.remark?.status);
}

export interface JournalGroupSummary {
  id: JournalGroupId;
  title: string;
  ok: number;
  warn: number;
  error: number;
  /** Незакрытые предупреждения (без «исправлено» и «принято»). */
  openWarn: number;
  /** Незакрытые ошибки (без «исправлено» и «принято»). */
  openError: number;
}

export interface ProjectJournal {
  items: JournalItem[];
  groups: JournalGroupSummary[];
  okCount: number;
  warnCount: number;
  errorCount: number;
  openWarnCount: number;
  openErrorCount: number;
  closedCount: number;
  ready: boolean;
  releaseMessage: string;
  releaseCheck: ReleaseCheckResult;
}

interface CheckLike {
  title: string;
  ok: boolean;
  message: string;
}

const COMPLETENESS_SOURCES: Record<string, string> = {
  spec: "СП 60.13330.2020 (с изм. 1–3); форма спецификации и ВОР — по заданию заказчика",
  docform: "Оформление документации — по заданию заказчика (титул, штамп, подписи)",
  norms: "Реестр нормативов проекта; СП 60.13330.2020 (с изм. 1–3); СП 131.13330.2025; СП 50.13330.2024",
};

function joinMessages(issues: string[], fallback: string): string {
  const text = issues.join(" ").trim();
  return text || fallback;
}

export function buildProjectJournal(data: ProjectData): ProjectJournal {
  let seq = 0;
  const items: JournalItem[] = [];

  const add = (
    group: JournalGroupId,
    title: string,
    status: JournalStatus,
    message: string,
    screen?: ProjectScreenId,
    source?: string,
  ): void => {
    const def = GROUP_BY_ID.get(group);
    if (!def) return;
    items.push({
      id: `j${++seq}`,
      group,
      groupTitle: def.title,
      title,
      status,
      message,
      source: source && source.trim().length > 0 ? source : def.source,
      screen: screen ?? def.screen,
    });
  };

  const addChecks = (
    group: JournalGroupId,
    label: string,
    checks: readonly CheckLike[],
    screen: ProjectScreenId,
    failStatus: JournalStatus = "error",
  ): void => {
    for (const c of checks) {
      add(group, `${label}: ${c.title}`, c.ok ? "ok" : failStatus, c.message, screen);
    }
  };

  const addWarnings = (
    group: JournalGroupId,
    label: string,
    warnings: readonly string[],
    screen: ProjectScreenId,
  ): void => {
    for (const w of warnings) add(group, `${label}: замечание`, "warn", w, screen);
  };

  const reportEvaluation = (
    group: JournalGroupId,
    title: string,
    ok: boolean,
    issues: string[],
    warnings: string[],
    screen: ProjectScreenId,
  ): void => {
    if (!ok) add(group, title, "error", joinMessages(issues, "Выбранная позиция не проходит проверки."), screen);
    else if (warnings.length > 0) add(group, title, "warn", warnings.join(" "), screen);
    else add(group, title, "ok", "Выбранная позиция проходит проверки.", screen);
  };

  // --- Нагрузки -------------------------------------------------------------------
  if (data.rooms.length === 0) {
    add("loads", "Помещения не заданы", "warn", "Тепловлажностные нагрузки не рассчитаны — нет помещений.", "rooms");
  } else {
    let loadsProblems = 0;
    for (const entry of data.summary.rooms) {
      const loads = entry.loads;
      if (!loads) continue;
      const label = `${entry.room.number} · ${entry.room.name}`;
      if (!loads.ok || !loads.value) {
        loadsProblems++;
        add("loads", label, "error", loads.errors[0]?.message ?? "Ошибка расчёта нагрузок помещения.", "loads");
        continue;
      }
      for (const w of loads.warnings) {
        loadsProblems++;
        add("loads", `${label}: замечание`, "warn", w.message, "loads");
      }
    }
    if (loadsProblems === 0) {
      add(
        "loads",
        "Тепловлажностные нагрузки помещений",
        "ok",
        `Помещений рассчитано: ${data.rooms.length}; замечаний нет.`,
        "loads",
      );
    }
  }

  // --- Воздухообмен ---------------------------------------------------------------
  if (data.rooms.length === 0) {
    add("exchange", "Помещения не заданы", "error", "Расчёт воздухообмена не выполнен — добавьте помещения.", "rooms");
  } else {
    for (const entry of data.summary.rooms) {
      const label = `${entry.room.number} · ${entry.room.name}`;
      if (!entry.result.ok || !entry.result.value) {
        add("exchange", label, "error", entry.result.errors[0]?.message ?? "Ошибка расчёта воздухообмена.", "rooms");
        continue;
      }
      if (entry.result.warnings.length > 0) {
        add(
          "exchange",
          `${label}: замечания`,
          "warn",
          entry.result.warnings.map((w) => w.message).join(" "),
          "rooms",
        );
      }
    }
    if (data.summary.errorCount === 0) {
      add(
        "exchange",
        "Воздухообмен здания",
        "ok",
        `Помещений: ${data.rooms.length}; приток ${formatRu(data.summary.totalSupplyM3h, 0)} м³/ч, вытяжка ${formatRu(
          data.summary.totalExhaustM3h,
          0,
        )} м³/ч, дисбаланс ${formatRu(data.summary.imbalanceM3h, 0)} м³/ч.`,
        "systems",
      );
    }
  }

  // --- Обработка воздуха ----------------------------------------------------------
  const airCandidate = data.summary.rooms.find(
    (r) => r.result.ok && r.result.value !== null && r.result.value.supplyM3h > 0,
  );
  if (!airCandidate) {
    if (data.rooms.length > 0) {
      add(
        "air",
        "Обработка воздуха не рассчитана",
        "warn",
        "Нет помещений с приточным расходом — обработка воздуха не выполняется.",
        "air",
      );
    }
  } else {
    const airResults = calcRoomAirTreatmentAll(airCandidate.room, data.climate, resolveAirHandling(data.project));
    for (const period of AIR_PERIODS) {
      const res = airResults[period];
      const label = `${airCandidate.room.number} · ${AIR_PERIOD_LABELS[period]}`;
      if (!res.ok || !res.value) {
        add("air", label, "error", res.errors[0]?.message ?? "Ошибка расчёта обработки воздуха.", "air");
        continue;
      }
      const failed = res.value.checks.filter((c) => !c.ok);
      for (const c of failed) add("air", `${label}: ${c.title}`, "error", c.message, "air");
      if (failed.length === 0) {
        add(
          "air",
          label,
          "ok",
          `Проверок пройдено: ${res.value.checks.length} из ${res.value.checks.length}.`,
          "air",
        );
      }
      addWarnings("air", label, res.value.warnings.map((w) => w.message), "air");
    }
  }

  // --- Сети воздуховодов ----------------------------------------------------------
  if (data.networks.length === 0) {
    if (data.rooms.length > 0) {
      add(
        "networks",
        "Сети воздуховодов не созданы",
        "warn",
        "Создайте сеть по помещениям системы на экране «Сеть воздуховодов».",
        "network",
      );
    }
  } else {
    for (const network of data.networks) {
      const net = calcNetwork(network);
      const label = `Сеть ${network.systemCode}`;
      if (net.errors.length > 0) {
        for (const msg of net.errors) add("networks", label, "error", msg, "network");
        continue;
      }
      let issues = 0;
      for (const sec of net.sections) {
        if (!sec.velocityOk) {
          issues++;
          add(
            "networks",
            `${label} · ${sec.section.name}: скорость воздуха`,
            "warn",
            sec.warnings[0] ??
              `Скорость ${formatRu(sec.velocityMs, 2)} м/с выше допустимой ${formatRu(sec.velocityLimitMs, 1)} м/с.`,
            "network",
          );
        }
      }
      for (const m of net.mismatches) {
        if (!m.ok) {
          issues++;
          add(
            "networks",
            `${label} · увязка ветви «${m.name}»`,
            "warn",
            `Невязка ${formatRu(m.mismatchPercent, 1)} % при допуске ${formatRu(net.maxMismatchPercent, 0)} %. ${m.recommendation}`,
            "network",
          );
        }
      }
      if (issues === 0) {
        add(
          "networks",
          label,
          "ok",
          `Участков: ${net.sections.length}; скорости в допуске, невязка ветвей в пределах ${formatRu(
            net.maxMismatchPercent,
            0,
          )} %.`,
          "network",
        );
      }
    }
  }

  // --- Подбор оборудования (вентиляторы, установки, решётки) ----------------------
  const hasNonHvacSelections = data.selections.some((row) => !isHvacKind(row.kind));
  if (!hasNonHvacSelections) {
    if (data.rooms.length > 0 && data.selections.length === 0) {
      add(
        "equipment",
        "Подбор оборудования не выполнен",
        "warn",
        "Сохранённых подборов нет — подберите вентиляторы, установки или решётки по каталогам.",
        "equipment",
      );
    }
  } else {
    for (const row of data.selections) {
      if (isHvacKind(row.kind)) continue;
      const parsed = parseSavedSelection(row);
      if (!parsed) {
        add("equipment", `Подбор (${row.kind})`, "warn", "Сохранённый подбор повреждён — выполните подбор заново.", "equipment");
        continue;
      }
      if (parsed.kind === "fan") {
        const sel = parsed.selected;
        reportEvaluation(
          "equipment",
          `Вентилятор ${parsed.systemCode} · ${sel.fan.model}`,
          sel.ok,
          sel.issues,
          sel.warnings,
          "equipment",
        );
      } else if (parsed.kind === "ahu") {
        const sel = parsed.selected;
        reportEvaluation(
          "equipment",
          `Установка ${parsed.systemCode} · ${sel.ahu.model}`,
          sel.ok,
          sel.issues,
          sel.warnings,
          "equipment",
        );
      } else {
        const sel = parsed.selected;
        reportEvaluation(
          "equipment",
          `Решётка ${parsed.roomLabel} · ${sel.grille.model}`,
          sel.ok,
          sel.issues,
          sel.warnings,
          "equipment",
        );
      }
    }
  }

  // --- Кондиционирование и холодоснабжение ---------------------------------------
  const hvacRows = data.selections.filter((row) => isHvacKind(row.kind));
  if (hvacRows.length === 0) {
    if (data.rooms.length > 0 && data.summary.totalGainTotalW > 0) {
      add(
        "hvac",
        "Кондиционирование не подобрано",
        "warn",
        "В помещениях есть теплоизбытки, но подборы кондиционирования не сохранены.",
        "hvac",
      );
    }
  } else {
    for (const row of hvacRows) {
      const parsed = parseHvacSelection(row);
      if (!parsed) {
        add("hvac", `Подбор (${row.kind})`, "warn", "Сохранённый подбор повреждён — выполните подбор заново.", "hvac");
        continue;
      }
      if (parsed.kind === "split" || parsed.kind === "precision" || parsed.kind === "multisplit") {
        const sel = parsed.selected;
        reportEvaluation(
          "hvac",
          `${parsed.targetLabel} · ${sel.item.model}`,
          sel.ok,
          sel.issues,
          sel.warnings,
          "hvac",
        );
      } else if (parsed.kind === "chiller") {
        const sel = parsed.selected;
        reportEvaluation("hvac", `Чиллер · ${sel.item.model}`, sel.ok, sel.issues, sel.warnings, "hvac");
      } else if (parsed.kind === "fanCoil") {
        const sel = parsed.selected;
        reportEvaluation("hvac", `Фанкойл ${parsed.roomLabel} · ${sel.item.model}`, sel.ok, sel.issues, sel.warnings, "hvac");
      } else if (parsed.kind === "curtain") {
        const sel = parsed.selected;
        reportEvaluation("hvac", `Завеса ${parsed.openingLabel} · ${sel.item.model}`, sel.ok, sel.issues, sel.warnings, "hvac");
      } else if (parsed.kind === "vrf") {
        for (const a of parsed.assignments) {
          if (!a.indoor) {
            add("hvac", `VRF · ${a.label}`, "warn", "Внутренний блок не подобран.", "hvac");
          } else if (!a.ok) {
            add(
              "hvac",
              `VRF · ${a.label} · ${a.indoor.model}`,
              "error",
              joinMessages(a.issues, "Внутренний блок не проходит проверки."),
              "hvac",
            );
          } else {
            add("hvac", `VRF · ${a.label} · ${a.indoor.model}`, "ok", "Внутренний блок подобран.", "hvac");
          }
        }
        if (!parsed.selectedOutdoor) {
          add("hvac", "VRF · наружный блок", "warn", "Наружный блок не подобран.", "hvac");
        } else {
          const out = parsed.selectedOutdoor;
          reportEvaluation("hvac", `VRF · ${out.outdoor.model}`, out.ok, out.issues, out.warnings, "hvac");
        }
      }
    }
  }

  // --- Дымоудаление ---------------------------------------------------------------
  if (data.smokeCalcs.length === 0) {
    if (data.rooms.length > 0) {
      add(
        "smoke",
        "Расчёты дымоудаления не выполнялись",
        "warn",
        "Выполните расчёт дымоудаления для помещений, коридоров, атриумов, паркинга, многоочагового сценария или зон МГН.",
        "smoke",
      );
    }
  } else {
    for (const row of data.smokeCalcs) {
      const parsed = parseSmokeCalc(row);
      if (!parsed) {
        add("smoke", "Сохранённый расчёт", "error", "Результат расчёта повреждён — пересчитайте и сохраните заново.", "smoke");
        continue;
      }
      const label = `Дымоудаление${parsed.input.systemCode ? ` · ${parsed.input.systemCode}` : ""}`;
      addChecks("smoke", label, parsed.result.checks, "smoke");
      addWarnings("smoke", label, parsed.result.warnings.map((w) => w.message), "smoke");
      if (parsed.selectedFan) {
        const fan = parsed.selectedFan;
        reportEvaluation("smoke", `${label}: вентилятор ${fan.fan.model}`, fan.ok, fan.issues, fan.warnings, "smoke");
      }
    }
  }

  // --- Подпор воздуха и зоны МГН ------------------------------------------------
  if (data.pressCalcs.length === 0) {
    if (data.rooms.length > 0) {
      add(
        "press",
        "Расчёты подпора не выполнялись",
        "warn",
        "Выполните расчёт подпора лестничных клеток, шахт лифтов, тамбуров или зон безопасности МГН.",
        "press",
      );
    }
  } else {
    for (const row of data.pressCalcs) {
      const parsed = parsePressCalc(row);
      if (!parsed) {
        add("press", "Сохранённый расчёт", "error", "Результат расчёта повреждён — пересчитайте и сохраните заново.", "press");
        continue;
      }
      const label = `Подпор${parsed.input.systemCode ? ` · ${parsed.input.systemCode}` : ""}`;
      addChecks("press", label, parsed.result.checks, "press");
      for (const m of parsed.result.mgnChecklist ?? []) {
        add("press", `${label}: ${m.title}`, m.status === "ok" ? "ok" : "error", m.message, "press", m.ref);
      }
      addWarnings("press", label, (parsed.result.warnings ?? []).map((w) => w.message), "press");
      if (parsed.selectedFan) {
        const fan = parsed.selectedFan;
        reportEvaluation("press", `${label}: вентилятор ${fan.fan.model}`, fan.ok, fan.issues, fan.warnings, "press");
      }
    }
  }

  // --- Акустика ---------------------------------------------------------------
  if (data.acousticsCalcs.length === 0) {
    if (data.rooms.length > 0) {
      add(
        "acoustics",
        "Акустические расчёты не выполнялись",
        "warn",
        "Выполните расчёт шума систем вентиляции и подбор шумоглушителей.",
        "acoustics",
      );
    }
  } else {
    for (const row of data.acousticsCalcs) {
      const parsed = parseAcousticsCalc(row);
      if (!parsed) {
        add("acoustics", "Сохранённый расчёт", "error", "Результат расчёта повреждён — пересчитайте и сохраните заново.", "acoustics");
        continue;
      }
      const label = `Акустика${parsed.input.systemCode ? ` · ${parsed.input.systemCode}` : ""}`;
      addChecks("acoustics", label, parsed.result.checks, "acoustics");
      addWarnings("acoustics", label, parsed.result.warnings, "acoustics");
      if (parsed.selectedSilencer) {
        const s = parsed.selectedSilencer;
        reportEvaluation("acoustics", `${label}: глушитель ${s.item.brand} ${s.item.model}`, s.ok, s.issues, s.warnings, "acoustics");
      }
    }
  }

  // --- Естественная вентиляция --------------------------------------------------
  if (data.naturalCalcs.length === 0) {
    if (data.rooms.length > 0) {
      add(
        "natural",
        "Проверки естественной вентиляции не выполнялись",
        "warn",
        "Выполните проверку естественной тяги для помещений с естественной вентиляцией.",
        "natural",
      );
    }
  } else {
    for (const row of data.naturalCalcs) {
      const parsed = parseNaturalCalc(row);
      if (!parsed) {
        add("natural", "Сохранённый расчёт", "error", "Результат расчёта повреждён — пересчитайте и сохраните заново.", "natural");
        continue;
      }
      const label = `Естественная вентиляция${parsed.input.systemCode ? ` · ${parsed.input.systemCode}` : ""}`;
      addChecks("natural", label, parsed.result.checks, "natural");
      addWarnings("natural", label, parsed.result.warnings, "natural");
    }
  }

  // --- Гидравлика ---------------------------------------------------------------
  if (data.hydraulicsCalcs.length === 0) {
    if (data.rooms.length > 0) {
      add(
        "hydraulics",
        "Гидравлические расчёты не выполнялись",
        "warn",
        "Выполните гидравлический расчёт систем тепло- и холодоснабжения и подбор насосов.",
        "hydraulics",
      );
    }
  } else {
    for (const row of data.hydraulicsCalcs) {
      const parsed = parseHydraulicsCalc(row);
      if (!parsed) {
        add("hydraulics", "Сохранённый расчёт", "error", "Результат расчёта повреждён — пересчитайте и сохраните заново.", "hydraulics");
        continue;
      }
      const label = `Гидравлика${parsed.input.systemCode ? ` · ${parsed.input.systemCode}` : ""}`;
      addChecks("hydraulics", label, parsed.result.checks, "hydraulics");
      addWarnings("hydraulics", label, parsed.result.warnings, "hydraulics");
      if (parsed.selectedPump) {
        const p = parsed.selectedPump;
        reportEvaluation("hydraulics", `${label}: насос ${p.item.brand} ${p.item.model}`, p.ok, p.issues, p.warnings, "hydraulics");
      }
    }
  }

  // --- Инженерия (КИП и автоматика, категории и электроснабжение) ----------------
  const kip = buildKipSchedule(data);
  if (kip.totals.total > 0) {
    add(
      "engineering",
      "КИП и автоматика",
      "ok",
      `Точек в ведомости: ${kip.totals.total} (AI ${kip.totals.AI}, AO ${kip.totals.AO}, DI ${kip.totals.DI}, DO ${kip.totals.DO}); устройств: ${kip.deviceTotals.total} (датчики ${kip.deviceTotals.sensor}, контроллеры ${kip.deviceTotals.controller}, приводы ${kip.deviceTotals.actuator}); блокировок: ${kip.interlocks.length}.`,
      "engineering",
    );
  } else if (data.rooms.length > 0) {
    add(
      "engineering",
      "КИП и автоматика",
      "warn",
      "Ведомость КИП пуста — создайте сети, подборы или расчёты дымоудаления и подпора.",
      "engineering",
    );
  }
  const electrical = buildElectricalSchedule(data);
  if (electrical.result.ok && electrical.result.value && electrical.rows.length > 0) {
    const ev = electrical.result.value;
    const failed = ev.checks.filter((c) => !c.ok);
    add(
      "engineering",
      "Электроснабжение",
      failed.length > 0 ? "warn" : "ok",
      `Потребителей: ${electrical.rows.length}; установленная ${formatRu(ev.installedKw, 2)} кВт; расчётная ${formatRu(ev.demandKw, 2)} кВт (k_одн = ${formatRu(ev.simultaneityFactor, 2)}); ток группы ${formatRu(ev.totalCurrentA, 1)} А.${
        failed.length > 0 ? ` Замечания: ${failed.map((c) => c.message).join(" ")}` : " Кабели и автоматы подобраны по справочным таблицам."
      }`,
      "engineering",
    );
  } else if (data.rooms.length > 0) {
    add(
      "engineering",
      "Электроснабжение",
      "warn",
      "Электрические нагрузки не сформированы — выполните подборы оборудования или добавьте потребителей на экране «Инженерия».",
      "engineering",
    );
  }

  // --- Комплектность выпуска (спецификация, оформление, нормативы) ----------------
  const releaseCheck = buildReleaseCheck(data);
  const completenessIds = new Set(["spec", "docform", "norms"]);
  for (const it of releaseCheck.items) {
    if (!completenessIds.has(it.id)) continue;
    const status: JournalStatus = it.status === "ok" ? "ok" : it.status === "warn" ? "warn" : "error";
    add(
      "completeness",
      it.title,
      status,
      it.message,
      it.id === "norms" ? "norms" : "exchange",
      COMPLETENESS_SOURCES[it.id],
    );
  }

  // Отметки замечаний из проекта (статус, ответственный, срок).
  const tracking = readJournalTracking(data.project);
  const remarkByKey = new Map(tracking.remarks.map((r) => [r.journalKey, r]));
  for (const item of items) {
    const remark = remarkByKey.get(journalTopicKey(item));
    if (remark) item.remark = remark;
  }

  // Сортировка: модули в порядке этапов, внутри модуля — сначала ошибки, затем предупреждения и пройденные.
  const groupRank = new Map<JournalGroupId, number>(JOURNAL_GROUPS.map((g, i) => [g.id, i]));
  const statusRank: Record<JournalStatus, number> = { error: 0, warn: 1, ok: 2 };
  items.sort((a, b) => {
    const ga = groupRank.get(a.group) ?? 0;
    const gb = groupRank.get(b.group) ?? 0;
    if (ga !== gb) return ga - gb;
    if (statusRank[a.status] !== statusRank[b.status]) return statusRank[a.status] - statusRank[b.status];
    return a.id.localeCompare(b.id, "ru", { numeric: true });
  });

  const groups: JournalGroupSummary[] = JOURNAL_GROUPS.map((def) => {
    let ok = 0;
    let warn = 0;
    let error = 0;
    let openWarn = 0;
    let openError = 0;
    for (const item of items) {
      if (item.group !== def.id) continue;
      const closed = isJournalItemClosed(item);
      if (item.status === "ok") ok++;
      else if (item.status === "warn") {
        warn++;
        if (!closed) openWarn++;
      } else {
        error++;
        if (!closed) openError++;
      }
    }
    return { id: def.id, title: def.title, ok, warn, error, openWarn, openError };
  });

  const okCount = items.filter((i) => i.status === "ok").length;
  const warnCount = items.filter((i) => i.status === "warn").length;
  const errorCount = items.filter((i) => i.status === "error").length;
  const openWarnCount = items.filter((i) => i.status === "warn" && !isJournalItemClosed(i)).length;
  const openErrorCount = items.filter((i) => i.status === "error" && !isJournalItemClosed(i)).length;
  const closedCount = items.filter((i) => isJournalItemClosed(i)).length;
  const ready = openErrorCount === 0;
  const closedNote = closedCount > 0 ? `; закрытых замечаний — ${closedCount}` : "";
  const releaseMessage = !ready
    ? `Выпуск не готов: осталось исправить ошибок — ${openErrorCount}${openWarnCount > 0 ? `, замечаний — ${openWarnCount}` : ""}${closedNote}.`
    : openWarnCount > 0
      ? `Выпуск готов с замечаниями: предупреждений — ${openWarnCount}${closedNote}.`
      : closedCount > 0
        ? `Выпуск готов: незакрытых замечаний нет${closedNote}.`
        : "Выпуск готов: все проверки пройдены.";

  return {
    items,
    groups,
    okCount,
    warnCount,
    errorCount,
    openWarnCount,
    openErrorCount,
    closedCount,
    ready,
    releaseMessage,
    releaseCheck,
  };
}
