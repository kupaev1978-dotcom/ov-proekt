import {
  DEFAULT_JOURNAL_REMARK_FILTERS,
  JOURNAL_REMARK_STATUSES,
  JOURNAL_REMARK_STATUS_LABELS,
  type JournalDueFilter,
  type JournalRemarkEntry,
  type JournalRemarkFilters,
  type JournalRemarkStatus,
  type JournalRemarkStatusFilter,
} from "../domain/journalTracking";

export interface JournalRemarkDraft {
  status: JournalRemarkStatus | "";
  assignee: string;
  dueDate: string;
}

export const EMPTY_JOURNAL_REMARK_DRAFT: JournalRemarkDraft = {
  status: "",
  assignee: "",
  dueDate: "",
};

export function remarkDraftOf(
  remark?: Pick<JournalRemarkEntry, "status" | "assignee" | "dueDate">,
): JournalRemarkDraft {
  return {
    status: remark?.status ?? "",
    assignee: remark?.assignee ?? "",
    dueDate: remark?.dueDate ?? "",
  };
}

export function journalRemarkDraftsFromEntries(
  remarks: Pick<JournalRemarkEntry, "journalKey" | "status" | "assignee" | "dueDate">[],
): Record<string, JournalRemarkDraft> {
  const drafts: Record<string, JournalRemarkDraft> = {};
  for (const remark of remarks) {
    drafts[remark.journalKey] = remarkDraftOf(remark);
  }
  return drafts;
}

export function draftToFilterRemark(
  draft?: JournalRemarkDraft,
): Pick<JournalRemarkEntry, "status" | "assignee" | "dueDate"> | undefined {
  if (!draft || !draft.status) return undefined;
  return {
    status: draft.status,
    assignee: draft.assignee.trim() || undefined,
    dueDate: draft.dueDate || undefined,
  };
}

export function JournalRemarkEditor({
  draft,
  onChange,
}: {
  draft: JournalRemarkDraft;
  onChange: (next: JournalRemarkDraft) => void;
}) {
  return (
    <div className="journal-remark-editor">
      <label>
        Статус замечания
        <select
          value={draft.status}
          onChange={(e) => onChange({ ...draft, status: e.target.value as JournalRemarkStatus | "" })}
        >
          <option value="">не задано</option>
          {JOURNAL_REMARK_STATUSES.map((status) => (
            <option key={status} value={status}>
              {JOURNAL_REMARK_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Ответственный
        <input
          value={draft.assignee}
          onChange={(e) => onChange({ ...draft, assignee: e.target.value })}
          placeholder="ФИО или организация"
        />
      </label>
      <label>
        Срок
        <input
          type="date"
          value={draft.dueDate}
          onChange={(e) => onChange({ ...draft, dueDate: e.target.value })}
        />
      </label>
    </div>
  );
}

export function JournalFilterControls({
  filters,
  onChange,
  assignees,
  shown,
  total,
}: {
  filters: JournalRemarkFilters;
  onChange: (next: JournalRemarkFilters) => void;
  assignees: string[];
  shown: number;
  total: number;
}) {
  return (
    <div className="journal-filter-row">
      <label>
        Статус
        <select
          value={filters.status}
          onChange={(e) => onChange({ ...filters, status: e.target.value as JournalRemarkStatusFilter })}
        >
          <option value="all">Все статусы</option>
          <option value="untracked">Без отметки</option>
          {JOURNAL_REMARK_STATUSES.map((status) => (
            <option key={status} value={status}>
              {JOURNAL_REMARK_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Ответственный
        <select value={filters.assignee} onChange={(e) => onChange({ ...filters, assignee: e.target.value })}>
          <option value="">Все ответственные</option>
          <option value="__none__">Без ответственного</option>
          {assignees.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Срок
        <select value={filters.due} onChange={(e) => onChange({ ...filters, due: e.target.value as JournalDueFilter })}>
          <option value="all">Все сроки</option>
          <option value="overdue">Просроченные</option>
          <option value="with_due">С назначенным сроком</option>
          <option value="no_due">Без срока</option>
        </select>
      </label>
      <button
        type="button"
        onClick={() => onChange({ ...DEFAULT_JOURNAL_REMARK_FILTERS })}
        disabled={
          filters.status === "all" && filters.assignee === "" && filters.due === "all"
        }
      >
        Сбросить фильтры
      </button>
      <span className="muted small">
        Показано: {shown} из {total}
      </span>
    </div>
  );
}
