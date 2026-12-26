/**
 * Дашборд проекта: группировка экранов по этапам работы, готовность этапов,
 * сводные показатели и агрегированные проверки по выполненным расчётам.
 * Модуль только читает данные проекта и ничего не сохраняет.
 */

import type { CalculationRow, DuctNetworkRow, RoomRow } from "../db/db";
import { formatRu } from "../core/units";
import type { NetworkResult } from "../core/ductNetwork";
import { calcNetwork } from "./ductNetwork";
import {
  AIR_PERIOD_LABELS,
  AIR_PERIODS,
  calcRoomAirTreatmentAll,
  resolveAirHandling,
  type PeriodResults,
} from "./airTreatment";
import { parseAcousticsCalc } from "./acousticsData";
import { parseHydraulicsCalc } from "./hydraulicsData";
import { parseNaturalCalc } from "./naturalData";
import { parsePressCalc } from "./pressurizationData";
import { parseSmokeCalc } from "./smokeData";
import { buildKipSchedule } from "./kip";
import { buildReleaseCheck, type ReleaseCheckResult } from "./releaseCheck";
import type { ProjectData } from "./projectService";

export const DASHBOARD_SCREEN = "dashboard" as const;

/** Экраны проекта: дашборд и все рабочие вкладки. */
export type ProjectScreenId =
  | typeof DASHBOARD_SCREEN
  | "rooms"
  | "import"
  | "systems"
  | "loads"
  | "air"
  | "network"
  | "equipment"
  | "catalogs"
  | "hvac"
  | "smoke"
  | "press"
  | "acoustics"
  | "natural"
  | "hydraulics"
  | "engineering"
  | "report"
  | "exchange"
  | "norms";

export type StageId =
  | "initial"
  | "loads"
  | "exchange"
  | "air"
  | "networks"
  | "equipment"
  | "fire"
  | "engineering"
  | "release";

export type StageStatus = "done" | "progress" | "empty";

export interface StageScreenDef {
  id: ProjectScreenId;
  title: string;
}

export interface StageDef {
  id: StageId;
  title: string;
  shortTitle: string;
  hint: string;
  screens: StageScreenDef[];
}

export const STAGES: StageDef[] = [
  {
    id: "initial",
    title: "Исходные данные",
    shortTitle: "Данные",
    hint: "Помещения, этажи, климат и импорт — основа всех расчётов.",
    screens: [
      { id: "rooms", title: "Помещения" },
      { id: "import", title: "Импорт и планы" },
    ],
  },
  {
    id: "loads",
    title: "Нагрузки",
    shortTitle: "Нагрузки",
    hint: "Ограждения, инфильтрация, тепло- и влагопоступления, вредные вещества.",
    screens: [{ id: "loads", title: "Нагрузки" }],
  },
  {
    id: "exchange",
    title: "Воздухообмен",
    shortTitle: "Воздухообмен",
    hint: "Расходы помещений, системы и баланс здания; проверка естественной тяги.",
    screens: [
      { id: "systems", title: "Системы и баланс" },
      { id: "natural", title: "Естественная вентиляция" },
    ],
  },
  {
    id: "air",
    title: "Обработка воздуха",
    shortTitle: "Воздух",
    hint: "i-d диаграмма, нагрев, охлаждение, увлажнение и рекуперация.",
    screens: [{ id: "air", title: "Обработка воздуха (i-d)" }],
  },
  {
    id: "networks",
    title: "Сети",
    shortTitle: "Сети",
    hint: "Аэродинамика воздуховодов, увязка ветвей и акустика с шумоглушителями.",
    screens: [
      { id: "network", title: "Сеть воздуховодов" },
      { id: "acoustics", title: "Акустика и шумоглушители" },
    ],
  },
  {
    id: "equipment",
    title: "Оборудование",
    shortTitle: "Оборудование",
    hint: "Каталоги, подбор вентиляторов, установок, решёток и кондиционирования.",
    screens: [
      { id: "equipment", title: "Подбор оборудования" },
      { id: "catalogs", title: "Каталоги" },
      { id: "hvac", title: "Кондиционирование" },
    ],
  },
  {
    id: "fire",
    title: "Противопожарные расчёты",
    shortTitle: "Пожар",
    hint: "Дымоудаление и подпор воздуха, зоны МГН.",
    screens: [
      { id: "smoke", title: "Дымоудаление" },
      { id: "press", title: "Подпор и МГН" },
    ],
  },
  {
    id: "engineering",
    title: "Инженерия",
    shortTitle: "Инженерия",
    hint: "Категории помещений, электроснабжение, КИП и автоматика, гидравлика.",
    screens: [
      { id: "engineering", title: "Категории, электрика, КИП" },
      { id: "hydraulics", title: "Гидравлика" },
    ],
  },
  {
    id: "release",
    title: "Выпуск",
    shortTitle: "Выпуск",
    hint: "Отчёт, спецификация и ВОР, комплектность выпуска, обмен и нормативы.",
    screens: [
      { id: "report", title: "Отчёт" },
      { id: "exchange", title: "Спецификация и обмен" },
      { id: "norms", title: "Нормативы" },
    ],
  },
];

const SCREEN_TITLES = new Map<ProjectScreenId, string>([[DASHBOARD_SCREEN, "Дашборд"]]);
for (const stage of STAGES) {
  for (const screen of stage.screens) SCREEN_TITLES.set(screen.id, screen.title);
}

export function screenTitle(id: ProjectScreenId): string {
  return SCREEN_TITLES.get(id) ?? "Раздел";
}

export function stageOfScreen(id: ProjectScreenId): StageDef | undefined {
  return STAGES.find((stage) => stage.screens.some((screen) => screen.id === id));
}

export const STAGE_STATUS_LABELS: Record<StageStatus, string> = {
  done: "Готово",
  progress: "В работе",
  empty: "Не начато",
};

const NEXT_HINTS: Record<StageId, string> = {
  initial: "Добавьте помещения вручную или импортируйте CSV/IFC — без них расчёты не выполняются.",
  loads: "Проверьте ограждения, инфильтрацию, тепло- и влагопоступления и вредности помещений.",
  exchange: "Проверьте расходы, системы и баланс притока и вытяжки; при необходимости — естественную тягу.",
  air: "Выберите схему обработки воздуха и устраните замечания проверок i-d диаграммы.",
  networks: "Создайте сеть по помещениям системы, проверьте скорости воздуха и увязку ветвей.",
  equipment: "Подберите оборудование по каталогам и сохраните подбор — он попадёт в спецификацию.",
  fire: "Выполните расчёты дымоудаления и подпора воздуха и проверьте результаты.",
  engineering: "Выполните гидравлический расчёт и проверьте категории, электрику и КИП.",
  release: "Проверьте спецификацию, отчёт и комплектность выпуска перед печатью.",
};

export interface StageScreenProgress {
  id: ProjectScreenId;
  title: string;
  badge?: string;
}

export interface StageProgress {
  id: StageId;
  title: string;
  hint: string;
  status: StageStatus;
  summary: string;
  screens: StageScreenProgress[];
}

export interface DashboardStats {
  rooms: number;
  floors: number;
  systems: number;
  networks: number;
  selections: number;
  calculations: number;
  calcDetail: {
    smoke: number;
    press: number;
    acoustics: number;
    natural: number;
    hydraulics: number;
  };
}

export interface DashboardCheckItem {
  scope: string;
  title: string;
  message: string;
}

export interface DashboardChecks {
  passed: number;
  failed: number;
  items: DashboardCheckItem[];
}

export interface DashboardNextStep {
  stageId: StageId;
  stageTitle: string;
  screen: ProjectScreenId;
  screenTitle: string;
  hint: string;
}

export interface DashboardModel {
  stats: DashboardStats;
  stages: StageProgress[];
  checks: DashboardChecks;
  release: ReleaseCheckResult;
  nextStep: DashboardNextStep;
}

interface CheckLike {
  title: string;
  ok: boolean;
  message: string;
}

interface SavedCalcEval {
  label: string;
  scope: string;
  checks: CheckLike[] | null;
}

interface NetworkEval {
  network: DuctNetworkRow;
  net: NetworkResult;
}

function hasLoadsData(room: RoomRow): boolean {
  const l = room.loads;
  if (!l) return false;
  return Boolean(
    (l.envelope && l.envelope.length > 0) ||
      l.infiltrationAirChanges !== undefined ||
      l.glazingAreaM2 !== undefined ||
      l.equipmentW !== undefined ||
      l.lightingWm2 !== undefined ||
      l.moistureGPerH !== undefined ||
      (l.harmful && l.harmful.length > 0),
  );
}

const HVAC_SELECTION_KINDS: ReadonlySet<string> = new Set([
  "split",
  "precision",
  "multisplit",
  "vrf",
  "chiller",
  "fanCoil",
  "curtain",
]);

function calcInputLabel(row: CalculationRow): string | undefined {
  try {
    const input = JSON.parse(row.inputJson) as { systemCode?: unknown; name?: unknown };
    if (typeof input.systemCode === "string" && input.systemCode.trim()) return input.systemCode.trim();
    if (typeof input.name === "string" && input.name.trim()) return input.name.trim();
  } catch {
    // повреждённый вход — оставляем расчёт без подписи
  }
  return undefined;
}

function extractChecks(parsed: unknown): CheckLike[] | null {
  if (!parsed || typeof parsed !== "object") return null;
  const result = (parsed as { result?: unknown }).result;
  if (!result || typeof result !== "object") return null;
  const raw = (result as { checks?: unknown }).checks;
  if (!Array.isArray(raw)) return null;
  const checks: CheckLike[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const obj = c as Record<string, unknown>;
    checks.push({
      title: typeof obj.title === "string" ? obj.title : "Проверка",
      ok: obj.ok === true,
      message: typeof obj.message === "string" ? obj.message : "",
    });
  }
  return checks;
}

function evaluateSavedCalcs(data: ProjectData): SavedCalcEval[] {
  const groups: { label: string; rows: CalculationRow[]; parse: (row: CalculationRow) => unknown }[] = [
    { label: "Дымоудаление", rows: data.smokeCalcs, parse: parseSmokeCalc },
    { label: "Подпор и МГН", rows: data.pressCalcs, parse: parsePressCalc },
    { label: "Акустика", rows: data.acousticsCalcs, parse: parseAcousticsCalc },
    { label: "Естественная вентиляция", rows: data.naturalCalcs, parse: parseNaturalCalc },
    { label: "Гидравлика", rows: data.hydraulicsCalcs, parse: parseHydraulicsCalc },
  ];
  const out: SavedCalcEval[] = [];
  for (const group of groups) {
    for (const row of group.rows) {
      const code = calcInputLabel(row);
      out.push({
        label: group.label,
        scope: code ? `${group.label} · ${code}` : group.label,
        checks: extractChecks(group.parse(row)),
      });
    }
  }
  return out;
}

function collectChecks(
  data: ProjectData,
  networkEvals: NetworkEval[],
  airRoomNumber: string | null,
  airResults: PeriodResults | null,
  calcEvals: SavedCalcEval[],
): DashboardChecks {
  let passed = 0;
  const items: DashboardCheckItem[] = [];

  // Воздухообмен помещений: каждое помещение — отдельная проверка расчёта.
  for (const entry of data.summary.rooms) {
    if (entry.result.ok && entry.result.value) {
      passed++;
    } else {
      items.push({
        scope: "Воздухообмен",
        title: `${entry.room.number} · ${entry.room.name}`,
        message: entry.result.errors[0]?.message ?? "Расчёт не выполнен.",
      });
    }
  }

  // Обработка воздуха: проверки по первому помещению с приточным расходом.
  if (airRoomNumber && airResults) {
    for (const period of AIR_PERIODS) {
      const res = airResults[period];
      const scope = `Обработка воздуха · ${airRoomNumber} · ${AIR_PERIOD_LABELS[period]}`;
      if (!res.ok || !res.value) {
        items.push({
          scope,
          title: "Расчёт периода",
          message: res.errors[0]?.message ?? "Расчёт не выполнен.",
        });
        continue;
      }
      for (const check of res.value.checks) {
        if (check.ok) passed++;
        else items.push({ scope, title: check.title, message: check.message });
      }
    }
  }

  // Сети: скорости участков, увязка ветвей и ошибки расчёта.
  for (const { network, net } of networkEvals) {
    const scope = `Сеть ${network.systemCode}`;
    if (net.errors.length > 0) {
      for (const msg of net.errors) items.push({ scope, title: "Расчёт сети", message: msg });
      continue;
    }
    for (const sec of net.sections) {
      if (sec.velocityOk) {
        passed++;
      } else {
        items.push({
          scope,
          title: `${sec.section.name}: скорость воздуха`,
          message:
            sec.warnings[0] ??
            `Скорость ${formatRu(sec.velocityMs, 2)} м/с выше допустимой ${formatRu(sec.velocityLimitMs, 1)} м/с.`,
        });
      }
    }
    for (const m of net.mismatches) {
      if (m.ok) {
        passed++;
      } else {
        items.push({
          scope,
          title: `Увязка ветви «${m.name}»`,
          message: `Невязка ${formatRu(m.mismatchPercent, 1)} % при допуске ${formatRu(net.maxMismatchPercent, 0)} %. ${m.recommendation}`,
        });
      }
    }
  }

  // Сохранённые расчёты дымоудаления, подпора, акустики, естественной вентиляции и гидравлики.
  for (const ev of calcEvals) {
    if (!ev.checks) {
      items.push({
        scope: ev.scope,
        title: "Сохранённый расчёт",
        message: "Результат расчёта повреждён — пересчитайте и сохраните заново.",
      });
      continue;
    }
    if (ev.checks.length === 0) {
      items.push({
        scope: ev.scope,
        title: "Сохранённый расчёт",
        message: "В сохранённом расчёте нет проверок.",
      });
      continue;
    }
    for (const check of ev.checks) {
      if (check.ok) passed++;
      else items.push({ scope: ev.scope, title: check.title, message: check.message });
    }
  }

  return { passed, failed: items.length, items };
}

export function buildDashboard(data: ProjectData): DashboardModel {
  const rooms = data.rooms;
  const release = buildReleaseCheck(data);
  const networkEvals: NetworkEval[] = data.networks.map((network) => ({ network, net: calcNetwork(network) }));
  const airCandidate = data.summary.rooms.find(
    (r) => r.result.ok && r.result.value !== null && r.result.value.supplyM3h > 0,
  );
  const airResults = airCandidate
    ? calcRoomAirTreatmentAll(airCandidate.room, data.climate, resolveAirHandling(data.project))
    : null;
  const calcEvals = evaluateSavedCalcs(data);
  const checks = collectChecks(
    data,
    networkEvals,
    airCandidate?.room.number ?? null,
    airResults,
    calcEvals,
  );

  const roomsWithLoads = rooms.filter(hasLoadsData).length;
  const supplyRooms = data.summary.rooms.filter(
    (r) => r.result.ok && r.result.value !== null && r.result.value.supplyM3h > 0,
  ).length;
  const planFloors = data.floors.filter((f) => f.planImage).length;
  const hvacSelections = data.selections.filter((s) => HVAC_SELECTION_KINDS.has(s.kind)).length;
  const kip = buildKipSchedule(data);

  let airFailed = 0;
  let airChecked = 0;
  if (airCandidate && airResults) {
    for (const period of AIR_PERIODS) {
      const res = airResults[period];
      if (!res.ok || !res.value) {
        airFailed++;
        continue;
      }
      for (const check of res.value.checks) {
        airChecked++;
        if (!check.ok) airFailed++;
      }
    }
  }

  const networksWithSections = data.networks.filter((n) => n.sections.length > 0).length;
  const networkSectionCount = data.networks.reduce((sum, n) => sum + n.sections.length, 0);
  let networkIssues = 0;
  for (const { net } of networkEvals) {
    networkIssues += net.errors.length;
    networkIssues += net.sections.filter((s) => !s.velocityOk).length;
    networkIssues += net.mismatches.filter((m) => !m.ok).length;
  }

  const calcGroupFailed = (label: string): number =>
    calcEvals.filter(
      (e) => e.label === label && (e.checks === null || e.checks.length === 0 || e.checks.some((c) => !c.ok)),
    ).length;
  const fireFailed = calcGroupFailed("Дымоудаление") + calcGroupFailed("Подпор и МГН");
  const hydraulicsFailed = calcGroupFailed("Гидравлика");

  const initialDone = rooms.length > 0;
  const loadsAll = rooms.length > 0 && roomsWithLoads === rooms.length;
  const exchangeDone =
    rooms.length > 0 &&
    data.summary.errorCount === 0 &&
    (data.summary.totalSupplyM3h > 0 || data.summary.totalExhaustM3h > 0);
  const airDone = Boolean(airCandidate && airResults) && airChecked > 0 && airFailed === 0;
  const networksDone = data.networks.length > 0 && networksWithSections > 0 && networkIssues === 0;
  const equipmentDone = data.selections.length > 0;
  const fireDone = data.smokeCalcs.length > 0 && data.pressCalcs.length > 0 && fireFailed === 0;
  const engineeringDone = data.hydraulicsCalcs.length > 0 && hydraulicsFailed === 0;
  const specItem = release.items.find((i) => i.id === "spec");
  const specOk = specItem?.status === "ok";
  const releaseDone = rooms.length > 0 && release.failCount === 0 && specOk;

  const stageState: Record<StageId, { status: StageStatus; summary: string }> = {
    initial: {
      status: initialDone ? "done" : "empty",
      summary: initialDone
        ? `Помещений: ${rooms.length} · этажей: ${data.floors.length} · климат: ${data.project.city ?? "город не указан"}`
        : "Помещения не заданы — добавьте вручную или импортируйте CSV/IFC.",
    },
    loads: {
      status: loadsAll ? "done" : rooms.length === 0 || roomsWithLoads === 0 ? "empty" : "progress",
      summary:
        rooms.length === 0
          ? "Сначала задайте помещения."
          : `Нагрузки заданы для ${roomsWithLoads} из ${rooms.length} помещений.`,
    },
    exchange: {
      status: exchangeDone ? "done" : rooms.length === 0 ? "empty" : "progress",
      summary:
        rooms.length === 0
          ? "Нет помещений для расчёта воздухообмена."
          : `Приток ${formatRu(data.summary.totalSupplyM3h, 0)} м³/ч · вытяжка ${formatRu(data.summary.totalExhaustM3h, 0)} м³/ч · систем: ${data.summary.systems.length}${
              data.summary.errorCount > 0 ? ` · ошибок расчёта: ${data.summary.errorCount}` : ""
            }.`,
    },
    air: {
      status: airDone ? "done" : airCandidate ? "progress" : "empty",
      summary: !airCandidate
        ? "Нет помещений с приточным расходом — обработка воздуха не рассчитывается."
        : airFailed === 0
          ? `Проверено по помещению ${airCandidate.room.number}: все проверки пройдены.`
          : `Проверено по помещению ${airCandidate.room.number}: не пройдено проверок — ${airFailed}.`,
    },
    networks: {
      status: data.networks.length === 0 ? "empty" : networksDone ? "done" : "progress",
      summary:
        data.networks.length === 0
          ? "Сети воздуховодов не созданы."
          : `Сетей: ${data.networks.length} · участков: ${networkSectionCount}${
              networkIssues > 0 ? ` · замечаний: ${networkIssues}` : " · скорости и увязка в допуске"
            }.`,
    },
    equipment: {
      status: equipmentDone ? "done" : "empty",
      summary: equipmentDone
        ? `Сохранённых подборов: ${data.selections.length} (подборы кондиционирования: ${hvacSelections}).`
        : "Подборы оборудования не сохранены — откройте каталоги и выполните подбор.",
    },
    fire: {
      status: data.smokeCalcs.length + data.pressCalcs.length === 0 ? "empty" : fireDone ? "done" : "progress",
      summary: `Дымоудаление: ${data.smokeCalcs.length} · подпор и МГН: ${data.pressCalcs.length}${
        fireFailed > 0 ? ` · расчётов с замечаниями: ${fireFailed}` : ""
      }.`,
    },
    engineering: {
      status: engineeringDone ? "done" : kip.totals.total === 0 && data.hydraulicsCalcs.length === 0 ? "empty" : "progress",
      summary: `Гидравлика: ${data.hydraulicsCalcs.length} расч.${
        hydraulicsFailed > 0 ? ` (замечаний: ${hydraulicsFailed})` : ""
      } · точек КИП в ведомости: ${kip.totals.total}.`,
    },
    release: {
      status: rooms.length === 0 ? "empty" : releaseDone ? "done" : "progress",
      summary: `Комплектность выпуска: пройдено ${release.okCount}, замечаний ${release.warnCount}, ошибок ${release.failCount}${
        specOk ? " · спецификация сформирована" : " · спецификация пуста"
      }.`,
    },
  };

  const screenBadge = (id: ProjectScreenId): string | undefined => {
    switch (id) {
      case "rooms":
        return String(rooms.length);
      case "import":
        return planFloors > 0 ? `план: ${planFloors}` : undefined;
      case "loads":
        return `${roomsWithLoads}/${rooms.length}`;
      case "systems":
        return String(data.summary.systems.length);
      case "natural":
        return String(data.naturalCalcs.length);
      case "air":
        return String(supplyRooms);
      case "network":
        return String(data.networks.length);
      case "acoustics":
        return String(data.acousticsCalcs.length);
      case "equipment":
        return String(data.selections.length);
      case "hvac":
        return String(hvacSelections);
      case "smoke":
        return String(data.smokeCalcs.length);
      case "press":
        return String(data.pressCalcs.length);
      case "engineering":
        return kip.totals.total > 0 ? `КИП: ${kip.totals.total}` : undefined;
      case "hydraulics":
        return String(data.hydraulicsCalcs.length);
      default:
        return undefined;
    }
  };

  const stages: StageProgress[] = STAGES.map((def) => {
    const state = stageState[def.id];
    return {
      id: def.id,
      title: def.title,
      hint: def.hint,
      status: state.status,
      summary: state.summary,
      screens: def.screens.map((s) => ({ id: s.id, title: s.title, badge: screenBadge(s.id) })),
    };
  });

  const stats: DashboardStats = {
    rooms: rooms.length,
    floors: data.floors.length,
    systems: data.summary.systems.length,
    networks: data.networks.length,
    selections: data.selections.length,
    calculations:
      data.smokeCalcs.length +
      data.pressCalcs.length +
      data.acousticsCalcs.length +
      data.naturalCalcs.length +
      data.hydraulicsCalcs.length,
    calcDetail: {
      smoke: data.smokeCalcs.length,
      press: data.pressCalcs.length,
      acoustics: data.acousticsCalcs.length,
      natural: data.naturalCalcs.length,
      hydraulics: data.hydraulicsCalcs.length,
    },
  };

  const nextScreenForStage = (stageId: StageId): ProjectScreenId => {
    if (stageId === "initial") return "rooms";
    if (stageId === "loads") return "loads";
    if (stageId === "exchange") return "systems";
    if (stageId === "air") return "air";
    if (stageId === "networks") return data.networks.length === 0 || networkIssues > 0 ? "network" : "acoustics";
    if (stageId === "equipment") return data.selections.length === 0 ? "equipment" : "hvac";
    if (stageId === "fire") return data.smokeCalcs.length === 0 ? "smoke" : "press";
    if (stageId === "engineering") return "hydraulics";
    if (stageId === "release") return specOk ? "report" : "exchange";
    return "rooms";
  };

  const pendingStage = stages.find((s) => s.status !== "done");
  const nextScreen: ProjectScreenId = pendingStage ? nextScreenForStage(pendingStage.id) : "report";
  const nextStep: DashboardNextStep = {
    stageId: pendingStage?.id ?? "release",
    stageTitle: pendingStage ? pendingStage.title : "Все этапы готовы",
    screen: nextScreen,
    screenTitle: screenTitle(nextScreen),
    hint: pendingStage ? NEXT_HINTS[pendingStage.id] : "Все этапы готовы — проверьте отчёт и выпустите документацию.",
  };

  return { stats, stages, checks, release, nextStep };
}
