/**
 * Дашборд проекта: группировка экранов по этапам работы, готовность этапов,
 * сводные показатели и журнал проверок. Модуль только читает данные проекта.
 */

import type { RoomRow } from "../db/db";
import { formatRu } from "../core/units";
import { isHvacKind } from "./hvacData";
import { buildKipSchedule } from "./kip";
import { buildProjectJournal, isJournalItemClosed, type ProjectJournal } from "./projectJournal";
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
  | "energy"
  | "report"
  | "journal"
  | "acts"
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
      { id: "energy", title: "Энергоэффективность" },
      { id: "hydraulics", title: "Гидравлика" },
    ],
  },
  {
    id: "release",
    title: "Выпуск",
    shortTitle: "Выпуск",
    hint: "Отчёт, журнал проверок, акты, спецификация и ВОР, обмен и нормативы.",
    screens: [
      { id: "report", title: "Отчёт" },
      { id: "journal", title: "Журнал проверок" },
      { id: "acts", title: "Акты" },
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
  release: "Проверьте журнал проверок, спецификацию, отчёт и комплектность выпуска перед печатью.",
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
  journal: ProjectJournal;
  nextStep: DashboardNextStep;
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

export function buildDashboard(data: ProjectData): DashboardModel {
  const rooms = data.rooms;
  const journal = buildProjectJournal(data);
  const groupCounts = (
    id: string,
  ): { ok: number; warn: number; error: number; openWarn: number; openError: number } => {
    const g = journal.groups.find((x) => x.id === id);
    return g
      ? { ok: g.ok, warn: g.warn, error: g.error, openWarn: g.openWarn, openError: g.openError }
      : { ok: 0, warn: 0, error: 0, openWarn: 0, openError: 0 };
  };

  const roomsWithLoads = rooms.filter(hasLoadsData).length;
  const supplyRooms = data.summary.rooms.filter(
    (r) => r.result.ok && r.result.value !== null && r.result.value.supplyM3h > 0,
  ).length;
  const planFloors = data.floors.filter((f) => f.planImage).length;
  const hvacSelections = data.selections.filter((s) => isHvacKind(s.kind)).length;
  const kip = buildKipSchedule(data);

  const airGroup = groupCounts("air");
  const networksGroup = groupCounts("networks");
  const smokeGroup = groupCounts("smoke");
  const pressGroup = groupCounts("press");
  const hydraulicsGroup = groupCounts("hydraulics");

  const networksWithSections = data.networks.filter((n) => n.sections.length > 0).length;
  const networkSectionCount = data.networks.reduce((sum, n) => sum + n.sections.length, 0);
  const networkIssues = networksGroup.openError + networksGroup.openWarn;
  const fireErrors = smokeGroup.openError + pressGroup.openError;

  const initialDone = rooms.length > 0;
  const loadsAll = rooms.length > 0 && roomsWithLoads === rooms.length;
  const exchangeDone =
    rooms.length > 0 &&
    data.summary.errorCount === 0 &&
    (data.summary.totalSupplyM3h > 0 || data.summary.totalExhaustM3h > 0);
  const airDone = supplyRooms > 0 && airGroup.openError === 0;
  const networksDone =
    data.networks.length > 0 && networksWithSections > 0 && networksGroup.openError === 0 && networksGroup.openWarn === 0;
  const equipmentDone = data.selections.length > 0;
  const fireDone =
    data.smokeCalcs.length > 0 && data.pressCalcs.length > 0 && smokeGroup.openError === 0 && pressGroup.openError === 0;
  const engineeringDone = data.hydraulicsCalcs.length > 0 && hydraulicsGroup.openError === 0;
  const specItem = journal.releaseCheck.items.find((i) => i.id === "spec");
  const specClosed = journal.items.some(
    (i) => i.group === "completeness" && i.title === "Спецификация и ВОР" && isJournalItemClosed(i),
  );
  const specOk = specItem?.status === "ok" || specClosed;
  const releaseDone = rooms.length > 0 && journal.ready && specOk;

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
      status: airDone ? "done" : supplyRooms > 0 ? "progress" : "empty",
      summary:
        supplyRooms === 0
          ? "Нет помещений с приточным расходом — обработка воздуха не рассчитывается."
          : airGroup.openError === 0
            ? "Проверки обработки воздуха пройдены."
            : `Не пройдено проверок обработки воздуха: ${airGroup.openError}.`,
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
        fireErrors > 0 ? ` · непройденных проверок: ${fireErrors}` : ""
      }.`,
    },
    engineering: {
      status: engineeringDone ? "done" : kip.totals.total === 0 && data.hydraulicsCalcs.length === 0 ? "empty" : "progress",
      summary: `Гидравлика: ${data.hydraulicsCalcs.length} расч.${
        hydraulicsGroup.openError > 0 ? ` (ошибок: ${hydraulicsGroup.openError})` : ""
      } · точек КИП в ведомости: ${kip.totals.total}.`,
    },
    release: {
      status: rooms.length === 0 ? "empty" : releaseDone ? "done" : "progress",
      summary: `Журнал проверок: пройдено ${journal.okCount}, предупреждений ${journal.warnCount}, ошибок ${journal.errorCount}${
        journal.closedCount > 0 ? `, закрыто замечаний ${journal.closedCount}` : ""
      }${specOk ? " · спецификация сформирована" : " · спецификация пуста"}.`,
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
      case "journal":
        return journal.openErrorCount > 0
          ? `ошибок: ${journal.openErrorCount}`
          : journal.openWarnCount > 0
            ? `замечаний: ${journal.openWarnCount}`
            : journal.closedCount > 0
              ? `закрыто: ${journal.closedCount}`
              : "ок";
      case "acts":
        return data.project.acts && data.project.acts.length > 0 ? String(data.project.acts.length) : undefined;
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
    if (stageId === "release") {
      if (!journal.ready) return "journal";
      return specOk ? "report" : "exchange";
    }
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

  return { stats, stages, journal, nextStep };
}
