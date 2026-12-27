/**
 * Отметки замечаний журнала проверок: статус («в работе», «исправлено»,
 * «принято»), ответственный и срок. Хранятся в ProjectRow.journal и
 * учитываются в журнале, выгрузке BCF и архиве выпуска.
 */

export const JOURNAL_REMARK_STATUSES = ["in_progress", "fixed", "accepted"] as const;

export type JournalRemarkStatus = (typeof JOURNAL_REMARK_STATUSES)[number];

export const JOURNAL_REMARK_STATUS_LABELS: Record<JournalRemarkStatus, string> = {
  in_progress: "в работе",
  fixed: "исправлено",
  accepted: "принято",
};

export interface JournalRemarkEntry {
  /** Стабильный ключ замечания журнала (группа|экран|заголовок). */
  journalKey: string;
  status: JournalRemarkStatus;
  assignee?: string;
  /** Срок в формате ГГГГ-ММ-ДД. */
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectJournalTracking {
  remarks?: JournalRemarkEntry[];
}

export interface JournalRemarkChange {
  journalKey: string;
  status?: JournalRemarkStatus | "";
  assignee?: string;
  dueDate?: string;
}

export type JournalRemarkStatusFilter = "all" | "untracked" | JournalRemarkStatus;
export type JournalDueFilter = "all" | "overdue" | "with_due" | "no_due";

export interface JournalRemarkFilters {
  status: JournalRemarkStatusFilter;
  assignee: string;
  due: JournalDueFilter;
}

export const DEFAULT_JOURNAL_REMARK_FILTERS: JournalRemarkFilters = {
  status: "all",
  assignee: "",
  due: "all",
};

const STATUS_SET = new Set<string>(JOURNAL_REMARK_STATUSES);

export function journalRemarkStatusLabel(status?: JournalRemarkStatus): string {
  return status ? JOURNAL_REMARK_STATUS_LABELS[status] : "—";
}

export function isClosedJournalRemarkStatus(status?: JournalRemarkStatus): boolean {
  return status === "fixed" || status === "accepted";
}

/** Статус темы BCF 2.1 по отметке журнала. */
export function journalRemarkToBcfStatus(status?: JournalRemarkStatus): "Open" | "Active" | "Closed" {
  if (!status) return "Open";
  if (status === "in_progress") return "Active";
  return "Closed";
}

export function normalizeJournalDueDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (raw === "") return undefined;
  const datePart = raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return undefined;
  const d = new Date(`${datePart}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString().slice(0, 10) === datePart ? datePart : undefined;
}

function validIso(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : value;
}

function normalizeRemark(raw: unknown): JournalRemarkEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<JournalRemarkEntry>;
  const journalKey = typeof r.journalKey === "string" ? r.journalKey.trim() : "";
  if (journalKey === "") return null;
  const status = typeof r.status === "string" && STATUS_SET.has(r.status) ? (r.status as JournalRemarkStatus) : null;
  if (!status) return null;
  const createdAt = validIso(r.createdAt) ?? new Date(0).toISOString();
  const updatedAt = validIso(r.updatedAt) ?? createdAt;
  const out: JournalRemarkEntry = {
    journalKey,
    status,
    createdAt,
    updatedAt,
  };
  const assignee = typeof r.assignee === "string" ? r.assignee.trim() : "";
  if (assignee !== "") out.assignee = assignee;
  const dueDate = normalizeJournalDueDate(r.dueDate);
  if (dueDate) out.dueDate = dueDate;
  return out;
}

/** Прочитать и нормализовать отметки журнала из проекта (последняя запись по ключу). */
export function readJournalTracking(project?: { journal?: ProjectJournalTracking }): {
  remarks: JournalRemarkEntry[];
} {
  const raw = project?.journal?.remarks;
  if (!Array.isArray(raw)) return { remarks: [] };
  const map = new Map<string, JournalRemarkEntry>();
  raw.forEach((item) => {
    const normalized = normalizeRemark(item);
    if (!normalized) return;
    map.delete(normalized.journalKey);
    map.set(normalized.journalKey, normalized);
  });
  return { remarks: [...map.values()] };
}

export function normalizeJournalTracking(settings: ProjectJournalTracking): ProjectJournalTracking {
  return { remarks: readJournalTracking({ journal: settings }).remarks };
}

/** Применить изменения отметок, сохранив остальные записи (историю) без изменений. */
export function applyJournalRemarkChanges(
  existing: JournalRemarkEntry[],
  changes: JournalRemarkChange[],
  now = new Date().toISOString(),
): JournalRemarkEntry[] {
  const result = existing.map((r) => ({ ...r }));
  for (const change of changes) {
    const key = change.journalKey.trim();
    if (key === "") continue;
    const index = result.findIndex((r) => r.journalKey === key);
    const prev = index >= 0 ? result[index] : undefined;
    if (!change.status) {
      if (index >= 0) result.splice(index, 1);
      continue;
    }
    const entry: JournalRemarkEntry = {
      journalKey: key,
      status: change.status,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    const assignee = change.assignee?.trim();
    if (assignee) entry.assignee = assignee;
    const dueDate = normalizeJournalDueDate(change.dueDate);
    if (dueDate) entry.dueDate = dueDate;
    if (index >= 0) result[index] = entry;
    else result.push(entry);
  }
  return result;
}

export function journalRemarkSummary(remark: Pick<JournalRemarkEntry, "status" | "assignee" | "dueDate">): string {
  const parts = [`статус: ${journalRemarkStatusLabel(remark.status)}`];
  if (remark.assignee?.trim()) parts.push(`ответственный: ${remark.assignee.trim()}`);
  if (remark.dueDate) parts.push(`срок: ${remark.dueDate}`);
  return parts.join("; ");
}

/** Локальная дата в формате ГГГГ-ММ-ДД для сравнения сроков. */
export function journalLocalTodayIso(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isJournalRemarkOverdue(
  remark: Pick<JournalRemarkEntry, "status" | "dueDate"> | undefined,
  todayIso: string,
): boolean {
  if (!remark?.dueDate) return false;
  if (isClosedJournalRemarkStatus(remark.status)) return false;
  return remark.dueDate < todayIso;
}

export function journalRemarkMatchesFilters(
  remark: Pick<JournalRemarkEntry, "status" | "assignee" | "dueDate"> | undefined,
  filters: JournalRemarkFilters,
  todayIso: string,
): boolean {
  if (filters.status !== "all") {
    if (filters.status === "untracked") {
      if (remark) return false;
    } else if (remark?.status !== filters.status) {
      return false;
    }
  }
  if (filters.assignee !== "") {
    if (filters.assignee === "__none__") {
      if (remark?.assignee?.trim()) return false;
    } else if (remark?.assignee?.trim() !== filters.assignee) {
      return false;
    }
  }
  if (filters.due !== "all") {
    const due = remark?.dueDate;
    if (filters.due === "with_due" && !due) return false;
    if (filters.due === "no_due" && due) return false;
    if (filters.due === "overdue" && !isJournalRemarkOverdue(remark, todayIso)) return false;
  }
  return true;
}

export function collectJournalAssignees(
  remarks: { assignee?: string }[],
): string[] {
  const set = new Set<string>();
  for (const r of remarks) {
    const name = r.assignee?.trim();
    if (name) set.add(name);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "ru"));
}
