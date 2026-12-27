/**
 * Настройки состава отчёта проекта: какие разделы включать в печатный отчёт,
 * PDF, PDF/A, Word, Excel и архив выпуска. Базовые разделы (общие сведения,
 * расходы по помещениям, сводка по системам) включаются всегда.
 * Выбранный состав хранится в ProjectRow.reportSections.
 */

import type { ProjectRow } from "../db/db";

export const REPORT_SECTION_IDS = [
  "loads",
  "airTreatment",
  "networks",
  "smoke",
  "press",
  "hvac",
  "equipment",
  "acoustics",
  "natural",
  "hydraulics",
  "engineering",
  "energy",
  "journal",
  "assumptions",
  "norms",
] as const;

export type ReportSectionId = (typeof REPORT_SECTION_IDS)[number];

export const DEFAULT_REPORT_SECTIONS: ReportSectionId[] = [...REPORT_SECTION_IDS];

export interface ReportSectionDef {
  id: ReportSectionId;
  /** Короткое название для флажка в интерфейсе. */
  label: string;
  /** Заголовок раздела в отчёте. */
  title: string;
  description: string;
}

export const REPORT_SECTION_DEFS: ReportSectionDef[] = [
  {
    id: "loads",
    label: "Нагрузки",
    title: "Тепловлажностные нагрузки",
    description: "Теплопотери, теплоизбытки, влагопоступления и вредности помещений.",
  },
  {
    id: "airTreatment",
    label: "Обработка воздуха",
    title: "Обработка приточного воздуха",
    description: "Схемы обработки, i-d диаграмма и нагрузки на нагрев, охлаждение и увлажнение.",
  },
  {
    id: "networks",
    label: "Сети",
    title: "Аэродинамический расчёт сети воздуховодов",
    description: "Участки сетей, потери давления и увязка ветвей.",
  },
  {
    id: "smoke",
    label: "Дымоудаление",
    title: "Дымоудаление",
    description: "Расчёты дымоудаления, проверки и подобранные вентиляторы.",
  },
  {
    id: "press",
    label: "Подпор",
    title: "Подпор воздуха и зоны МГН",
    description: "Расчёты подпора и чек-лист зоны безопасности МГН.",
  },
  {
    id: "hvac",
    label: "Кондиционирование",
    title: "Кондиционирование и холодоснабжение",
    description: "Сплит-системы, VRF, чиллеры, фанкойлы и воздушно-тепловые завесы.",
  },
  {
    id: "equipment",
    label: "Оборудование",
    title: "Подбор оборудования",
    description: "Сохранённые подборы вентиляторов, установок, решёток и кондиционеров.",
  },
  {
    id: "acoustics",
    label: "Акустика",
    title: "Акустический расчёт систем вентиляции",
    description: "Октавные уровни шума, акустика помещения, сеть и подбор шумоглушителей.",
  },
  {
    id: "natural",
    label: "Естественная вентиляция",
    title: "Естественная вентиляция",
    description: "Тепловой и ветровой напор, расход и эквивалентная площадь проёмов.",
  },
  {
    id: "hydraulics",
    label: "Гидравлика",
    title: "Гидравлика систем тепло- и холодоснабжения",
    description: "Ветви, арматура, увязка колец и подбор насосов.",
  },
  {
    id: "engineering",
    label: "Инженерия",
    title: "Инженерные системы: электроснабжение и автоматика",
    description: "Электрические нагрузки, кабели и автоматы, КИП, сигналы и блокировки.",
  },
  {
    id: "energy",
    label: "Энергоэффективность",
    title: "Энергоэффективность и годовое энергопотребление",
    description: "SFP, годовое потребление электроэнергии, рекуперация и целевые показатели.",
  },
  {
    id: "journal",
    label: "Журнал проверок",
    title: "Журнал проверок проекта",
    description: "Единый журнал проверок и предупреждений по модулям проекта.",
  },
  {
    id: "assumptions",
    label: "Допущения",
    title: "Принятые допущения и предупреждения",
    description: "Перечень принятых допущений и предупреждений по расчётам.",
  },
  {
    id: "norms",
    label: "Нормативы",
    title: "Нормативная база",
    description: "Нормативные документы и верификация нормативных значений.",
  },
];

const SECTION_ID_SET = new Set<string>(REPORT_SECTION_IDS);
const SECTION_DEF_BY_ID = new Map<ReportSectionId, ReportSectionDef>(REPORT_SECTION_DEFS.map((def) => [def.id, def]));

export function reportSectionDef(id: ReportSectionId): ReportSectionDef | undefined {
  return SECTION_DEF_BY_ID.get(id);
}

/** Нормализовать список разделов: только известные идентификаторы в каноническом порядке. */
export function normalizeReportSections(value: unknown): ReportSectionId[] {
  if (!Array.isArray(value)) return [...DEFAULT_REPORT_SECTIONS];
  const selected = new Set<ReportSectionId>();
  for (const raw of value) {
    if (typeof raw === "string" && SECTION_ID_SET.has(raw)) selected.add(raw as ReportSectionId);
  }
  return REPORT_SECTION_IDS.filter((id) => selected.has(id));
}

/** Прочитать выбранные разделы из проекта; отсутствие настройки означает все разделы. */
export function resolveReportSections(project?: Pick<ProjectRow, "reportSections">): ReportSectionId[] {
  if (!project || !Array.isArray(project.reportSections)) return [...DEFAULT_REPORT_SECTIONS];
  return normalizeReportSections(project.reportSections);
}

export function isReportSectionSelected(
  sections: readonly ReportSectionId[],
  id: ReportSectionId,
): boolean {
  return sections.includes(id);
}

export function toggleReportSection(
  sections: readonly ReportSectionId[],
  id: ReportSectionId,
  enabled: boolean,
): ReportSectionId[] {
  const selected = new Set(normalizeReportSections([...sections]));
  if (enabled) selected.add(id);
  else selected.delete(id);
  return REPORT_SECTION_IDS.filter((sectionId) => selected.has(sectionId));
}

/** Разделы из списка, которые исключены из отчёта. */
export function excludedReportSections(sections: readonly ReportSectionId[]): ReportSectionDef[] {
  const selected = new Set(sections);
  return REPORT_SECTION_DEFS.filter((def) => !selected.has(def.id));
}

export type ReportLayoutKey = "general" | "rooms" | "systems" | "equipmentGroup" | ReportSectionId;

export interface ReportSectionLayoutEntry {
  key: ReportLayoutKey;
  number: number;
  title: string;
  heading: string;
}

export interface ReportSectionLayout {
  entries: ReportSectionLayoutEntry[];
  toc: string[];
  selected: ReportSectionId[];
  excluded: ReportSectionId[];
}

const PRE_GROUP_SECTIONS: ReportSectionId[] = ["loads", "airTreatment", "networks", "smoke", "press", "hvac"];
const POST_GROUP_SECTIONS: ReportSectionId[] = [
  "acoustics",
  "natural",
  "hydraulics",
  "journal",
  "assumptions",
  "norms",
];

function equipmentGroupTitle(selected: Set<ReportSectionId>): string | null {
  const equipment = selected.has("equipment");
  const engineering = selected.has("engineering");
  const energy = selected.has("energy");
  if (!equipment && !engineering && !energy) return null;
  if (equipment) {
    if (engineering && energy) return "Подбор оборудования";
    if (engineering) return "Подбор оборудования и инженерные системы";
    if (energy) return "Подбор оборудования и энергоэффективность";
    return "Подбор оборудования";
  }
  if (engineering && energy) return "Инженерные системы и энергоэффективность";
  if (engineering) return "Инженерные системы: электроснабжение и автоматика";
  return "Энергоэффективность и годовое энергопотребление";
}

/**
 * Порядок и нумерация разделов отчёта с учётом выбранного состава.
 * Базовые разделы (1–3) присутствуют всегда, инженерия и энергоэффективность
 * входят в общий блок подбора оборудования (с отдельными подразделами).
 */
export function buildReportSectionLayout(selectedInput: readonly ReportSectionId[]): ReportSectionLayout {
  const selected = normalizeReportSections([...selectedInput]);
  const selectedSet = new Set(selected);
  const entriesDraft: { key: ReportLayoutKey; title: string }[] = [
    { key: "general", title: "Общие сведения" },
    { key: "rooms", title: "Расчётные расходы по помещениям" },
    { key: "systems", title: "Сводка по системам" },
  ];
  for (const id of PRE_GROUP_SECTIONS) {
    if (!selectedSet.has(id)) continue;
    entriesDraft.push({ key: id, title: reportSectionDef(id)?.title ?? id });
  }
  const groupTitle = equipmentGroupTitle(selectedSet);
  if (groupTitle) entriesDraft.push({ key: "equipmentGroup", title: groupTitle });
  for (const id of POST_GROUP_SECTIONS) {
    if (!selectedSet.has(id)) continue;
    entriesDraft.push({ key: id, title: reportSectionDef(id)?.title ?? id });
  }
  const entries: ReportSectionLayoutEntry[] = entriesDraft.map((entry, index) => ({
    key: entry.key,
    number: index + 1,
    title: entry.title,
    heading: `${index + 1}. ${entry.title}`,
  }));
  return {
    entries,
    toc: entries.map((entry) => entry.heading),
    selected,
    excluded: REPORT_SECTION_IDS.filter((id) => !selectedSet.has(id)),
  };
}

export function reportSectionEntry(
  layout: ReportSectionLayout,
  key: ReportLayoutKey,
): ReportSectionLayoutEntry | undefined {
  return layout.entries.find((entry) => entry.key === key);
}
