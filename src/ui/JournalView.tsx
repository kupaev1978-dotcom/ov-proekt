import { useEffect, useMemo, useState } from "react";
import { formatRu } from "../core/units";
import { screenTitle, type ProjectScreenId } from "../domain/dashboard";
import { buildProjectJournal, isJournalItemClosed } from "../domain/projectJournal";
import { journalTopicKey } from "../domain/bcfSettings";
import {
  applyJournalRemarkChanges,
  collectJournalAssignees,
  DEFAULT_JOURNAL_REMARK_FILTERS,
  isClosedJournalRemarkStatus,
  isJournalRemarkOverdue,
  journalLocalTodayIso,
  journalRemarkMatchesFilters,
  journalRemarkStatusLabel,
  readJournalTracking,
  type JournalRemarkEntry,
  type JournalRemarkFilters,
} from "../domain/journalTracking";
import { updateProject, type ProjectData } from "../domain/projectService";
import {
  draftToFilterRemark,
  JournalFilterControls,
  JournalRemarkEditor,
  journalRemarkDraftsFromEntries,
  remarkDraftOf,
  type JournalRemarkDraft,
} from "./JournalRemarkControls";

export default function JournalView({
  data,
  onNavigate,
  onChanged,
}: {
  data: ProjectData;
  onNavigate: (screen: ProjectScreenId) => void;
  onChanged: () => Promise<void>;
}) {
  const journal = useMemo(() => buildProjectJournal(data), [data]);
  const [remarks, setRemarks] = useState<JournalRemarkEntry[]>(
    () => readJournalTracking(data.project).remarks,
  );
  const [drafts, setDrafts] = useState<Record<string, JournalRemarkDraft>>(() =>
    journalRemarkDraftsFromEntries(readJournalTracking(data.project).remarks),
  );
  const [filters, setFilters] = useState<JournalRemarkFilters>({ ...DEFAULT_JOURNAL_REMARK_FILTERS });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const loaded = readJournalTracking(data.project).remarks;
    setRemarks(loaded);
    setDrafts(journalRemarkDraftsFromEntries(loaded));
    setDirty(false);
  }, [data.project.id, data.project.journal]);

  const remarkByKey = useMemo(() => new Map(remarks.map((r) => [r.journalKey, r])), [remarks]);
  const assignees = useMemo(
    () =>
      collectJournalAssignees([
        ...remarks,
        ...Object.values(drafts).map((d) => ({ assignee: d.assignee })),
      ]),
    [remarks, drafts],
  );
  const todayIso = journalLocalTodayIso();

  const effectiveDraft = (key: string, fallback?: JournalRemarkEntry): JournalRemarkDraft => {
    const draft = drafts[key];
    if (draft) return draft;
    return remarkDraftOf(fallback ?? remarkByKey.get(key));
  };

  const effectiveFilterRemark = (key: string, fallback?: JournalRemarkEntry) => {
    const draft = drafts[key];
    if (draft) return draftToFilterRemark(draft);
    return fallback ?? remarkByKey.get(key);
  };

  const filteredItems = journal.items.filter((item) =>
    journalRemarkMatchesFilters(effectiveFilterRemark(journalTopicKey(item), item.remark), filters, todayIso),
  );
  const activeGroups = journal.groups.filter((g) => filteredItems.some((item) => item.group === g.id));
  const openErrors = journal.items.filter((item) => item.status === "error" && !isJournalItemClosed(item));
  const openWarnings = journal.items.filter((item) => item.status === "warn" && !isJournalItemClosed(item));

  const updateDraft = (key: string, next: JournalRemarkDraft) => {
    setDrafts((prev) => ({ ...prev, [key]: next }));
    setDirty(true);
    setSaveMessage(null);
    setSaveError(null);
  };

  const saveRemarks = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      const now = new Date().toISOString();
      const changes = journal.items.map((item) => {
        const key = journalTopicKey(item);
        const draft = drafts[key] ?? remarkDraftOf(remarkByKey.get(key));
        return {
          journalKey: key,
          status: draft.status,
          assignee: draft.assignee,
          dueDate: draft.dueDate,
        };
      });
      const next = applyJournalRemarkChanges(remarks, changes, now);
      await updateProject(data.project.id, { journal: { remarks: next } });
      setRemarks(next);
      setDrafts(journalRemarkDraftsFromEntries(next));
      setDirty(false);
      setSaveMessage("Отметки замечаний сохранены в проекте.");
      await onChanged();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const renderSaveRow = () => (
    <div className="journal-save-row">
      <button className="primary" disabled={saving || !dirty} onClick={() => void saveRemarks()}>
        {saving ? "Сохранение…" : "Сохранить отметки"}
      </button>
      {dirty && <span className="muted small">Есть несохранённые изменения</span>}
    </div>
  );

  return (
    <>
      <section className="card">
        <h2>Журнал проверок проекта</h2>
        <p className="muted small">
          Здесь собраны проверки и предупреждения всех модулей: нагрузки, воздухообмен, обработка воздуха, сети,
          оборудование, кондиционирование, дымоудаление, подпор, акустика, естественная вентиляция, гидравлика,
          инженерия и комплектность выпуска. Кнопка «Перейти» открывает исходный экран расчёта. Замечания можно
          отмечать как «в работе», «исправлено» или «принято», назначать ответственного и срок; закрытые замечания
          остаются в истории и не мешают оценке готовности выпуска.
        </p>
        <div className="stat-grid">
          <div className="stat-card">
            <div className="stat-value ok-text">{formatRu(journal.okCount, 0)}</div>
            <div className="muted small">Пройдено</div>
          </div>
          <div className="stat-card">
            <div className={`stat-value${journal.openWarnCount > 0 ? " progress-text" : ""}`}>
              {formatRu(journal.warnCount, 0)}
            </div>
            <div className="muted small">Предупреждений (незакрытых {formatRu(journal.openWarnCount, 0)})</div>
          </div>
          <div className="stat-card">
            <div className={`stat-value${journal.openErrorCount > 0 ? " bad-text" : ""}`}>
              {formatRu(journal.errorCount, 0)}
            </div>
            <div className="muted small">Ошибок (незакрытых {formatRu(journal.openErrorCount, 0)})</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{formatRu(journal.closedCount, 0)}</div>
            <div className="muted small">Закрыто замечаний</div>
          </div>
        </div>
        <div className={`next-step journal-release${journal.ready ? "" : " journal-release-bad"}`}>
          <div className="next-step-main">
            <div className="next-step-caption">Готовность выпуска</div>
            <div className="next-step-title">
              {!journal.ready
                ? "Выпуск не готов"
                : journal.openWarnCount > 0
                  ? "Выпуск с замечаниями"
                  : "Выпуск готов"}
            </div>
            <p className="muted small">{journal.releaseMessage}</p>
          </div>
        </div>

        <h3>Отметки и фильтры замечаний</h3>
        <p className="muted small">
          Статус, ответственный и срок сохраняются в проекте и учитываются в выгрузке BCF и архиве выпуска.
        </p>
        <JournalFilterControls
          filters={filters}
          onChange={setFilters}
          assignees={assignees}
          shown={filteredItems.length}
          total={journal.items.length}
        />
        {renderSaveRow()}
        {saveMessage && <p className="ok">{saveMessage}</p>}
        {saveError && <p className="warn">{saveError}</p>}

        {openErrors.length > 0 && (
          <>
            <h3>Что осталось исправить</h3>
            <ul className="checks">
              {openErrors.map((item) => (
                <li key={item.id} className="check-bad">
                  <span>✗</span> <strong>{item.groupTitle}</strong> — {item.title}: {item.message}{" "}
                  <button className="link" onClick={() => onNavigate(item.screen)}>
                    Перейти: {screenTitle(item.screen)}
                  </button>
                  <div className="muted small">Источник: {item.source}</div>
                </li>
              ))}
            </ul>
          </>
        )}
        {openErrors.length === 0 && openWarnings.length > 0 && (
          <p className="muted small">Незакрытых ошибок нет; остались предупреждения: {openWarnings.length}.</p>
        )}
      </section>

      {filteredItems.length === 0 && (
        <section className="card">
          <p className="muted">Нет проверок по выбранным фильтрам.</p>
        </section>
      )}

      {activeGroups.map((group) => {
        const groupItems = filteredItems.filter((item) => item.group === group.id);
        return (
          <section className="card" key={group.id}>
            <h2>{group.title}</h2>
            <p className="muted small">
              Пройдено: {group.ok} · предупреждений: {group.warn} · ошибок: {group.error}
              {(group.openWarn !== group.warn || group.openError !== group.error) &&
                ` · незакрытых предупреждений: ${group.openWarn}, ошибок: ${group.openError}`}
              .
            </p>
            <ul className="checks">
              {groupItems.map((item) => {
                const key = journalTopicKey(item);
                const draft = effectiveDraft(key, item.remark);
                const effectiveRemark = draftToFilterRemark(draft);
                const closed = isClosedJournalRemarkStatus(effectiveRemark?.status);
                const overdue = isJournalRemarkOverdue(effectiveRemark, todayIso);
                return (
                  <li
                    key={item.id}
                    className={item.status === "ok" ? "check-ok" : item.status === "error" ? "check-bad" : "check-warn"}
                  >
                    <span>{item.status === "ok" ? "✓" : item.status === "error" ? "✗" : "!"}</span>{" "}
                    <strong>{item.title}</strong> — {item.message}
                    <div className="journal-meta">
                      <span className="muted small">Источник: {item.source}</span>
                      <button className="link" onClick={() => onNavigate(item.screen)}>
                        Перейти: {screenTitle(item.screen)}
                      </button>
                    </div>
                    {effectiveRemark && (
                      <div className="journal-remark-badges">
                        <span className={`journal-remark-badge${closed ? " closed" : ""}`}>
                          Отметка: {journalRemarkStatusLabel(effectiveRemark.status)}
                        </span>
                        {effectiveRemark.assignee && (
                          <span className="journal-remark-badge">Ответственный: {effectiveRemark.assignee}</span>
                        )}
                        {effectiveRemark.dueDate && (
                          <span className={`journal-remark-badge${overdue ? " overdue" : ""}`}>
                            Срок: {effectiveRemark.dueDate}
                            {overdue ? " (просрочено)" : ""}
                          </span>
                        )}
                      </div>
                    )}
                    {(item.status !== "ok" || effectiveRemark) && (
                      <JournalRemarkEditor draft={draft} onChange={(next) => updateDraft(key, next)} />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {filteredItems.length > 0 && (
        <section className="card">
          <h3>Сохранение отметок</h3>
          {renderSaveRow()}
          {saveMessage && <p className="ok">{saveMessage}</p>}
          {saveError && <p className="warn">{saveError}</p>}
        </section>
      )}
    </>
  );
}
