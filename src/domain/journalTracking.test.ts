import { describe, it, expect } from "vitest";
import {
  applyJournalRemarkChanges,
  collectJournalAssignees,
  isClosedJournalRemarkStatus,
  isJournalRemarkOverdue,
  journalLocalTodayIso,
  journalRemarkMatchesFilters,
  journalRemarkStatusLabel,
  journalRemarkToBcfStatus,
  normalizeJournalDueDate,
  normalizeJournalTracking,
  readJournalTracking,
  DEFAULT_JOURNAL_REMARK_FILTERS,
  type JournalRemarkEntry,
} from "./journalTracking";

describe("отметки замечаний журнала", () => {
  it("нормализует статусы, ответственных, сроки и отбрасывает некорректные записи", () => {
    const raw = {
      journal: {
        remarks: [
          {
            journalKey: "g|s|Проверка",
            status: "in_progress",
            assignee: " Иванов И.И. ",
            dueDate: "2026-02-10",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-02T00:00:00.000Z",
          },
          {
            journalKey: "g|s|Проверка",
            status: "fixed",
            assignee: "",
            dueDate: "2026-13-99",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-03T00:00:00.000Z",
          },
          { journalKey: "bad", status: "unknown" },
          { journalKey: "", status: "accepted" },
          { journalKey: "k2", status: "accepted", dueDate: "2026-03-01T12:00:00.000Z" },
        ],
      },
    };
    const { remarks } = readJournalTracking(raw as { journal?: { remarks?: JournalRemarkEntry[] } });
    expect(remarks).toHaveLength(2);
    const first = remarks.find((r) => r.journalKey === "g|s|Проверка")!;
    expect(first.status).toBe("fixed");
    expect(first.updatedAt).toBe("2026-01-03T00:00:00.000Z");
    expect(first.assignee).toBeUndefined();
    expect(first.dueDate).toBeUndefined();
    const second = remarks.find((r) => r.journalKey === "k2")!;
    expect(second.status).toBe("accepted");
    expect(second.dueDate).toBe("2026-03-01");
    expect(normalizeJournalDueDate("2026-02-30")).toBeUndefined();
    expect(normalizeJournalDueDate("2026-02-28")).toBe("2026-02-28");
    expect(normalizeJournalTracking({ remarks }).remarks).toEqual(remarks);
  });

  it("применяет изменения, сохраняет историю и не трогает посторонние записи", () => {
    const existing = [
      {
        journalKey: "old",
        status: "in_progress" as const,
        assignee: "Петров",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      },
    ];
    const now = "2026-02-01T10:00:00.000Z";
    const next = applyJournalRemarkChanges(
      existing,
      [
        {
          journalKey: "k1",
          status: "in_progress",
          assignee: " Сидоров С.С. ",
          dueDate: "2026-02-15",
        },
        { journalKey: "old", status: "" },
      ],
      now,
    );
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({
      journalKey: "k1",
      status: "in_progress",
      assignee: "Сидоров С.С.",
      dueDate: "2026-02-15",
      createdAt: now,
      updatedAt: now,
    });
    const updated = applyJournalRemarkChanges(
      next,
      [{ journalKey: "k1", status: "fixed", assignee: "Сидоров С.С.", dueDate: "2026-02-15" }],
      "2026-02-02T10:00:00.000Z",
    );
    expect(updated[0]?.status).toBe("fixed");
    expect(updated[0]?.createdAt).toBe(now);
    expect(updated[0]?.updatedAt).toBe("2026-02-02T10:00:00.000Z");
    const orphan = applyJournalRemarkChanges(updated, [], "2026-02-03T00:00:00.000Z");
    expect(orphan).toEqual(updated);
  });

  it("определяет закрытые статусы, статус BCF, просрочку и фильтры", () => {
    expect(journalRemarkStatusLabel("in_progress")).toBe("в работе");
    expect(journalRemarkStatusLabel("fixed")).toBe("исправлено");
    expect(journalRemarkStatusLabel("accepted")).toBe("принято");
    expect(isClosedJournalRemarkStatus("in_progress")).toBe(false);
    expect(isClosedJournalRemarkStatus("fixed")).toBe(true);
    expect(isClosedJournalRemarkStatus("accepted")).toBe(true);
    expect(journalRemarkToBcfStatus(undefined)).toBe("Open");
    expect(journalRemarkToBcfStatus("in_progress")).toBe("Active");
    expect(journalRemarkToBcfStatus("fixed")).toBe("Closed");
    expect(journalRemarkToBcfStatus("accepted")).toBe("Closed");

    const today = journalLocalTodayIso(new Date(2026, 1, 10, 12, 0, 0));
    expect(today).toBe("2026-02-10");
    expect(isJournalRemarkOverdue({ status: "in_progress", dueDate: "2026-02-09" }, today)).toBe(true);
    expect(isJournalRemarkOverdue({ status: "fixed", dueDate: "2026-02-09" }, today)).toBe(false);
    expect(isJournalRemarkOverdue({ status: "in_progress", dueDate: "2026-02-10" }, today)).toBe(false);

    const remark = { status: "in_progress" as const, assignee: "Иванов", dueDate: "2026-02-09" };
    expect(journalRemarkMatchesFilters(remark, { ...DEFAULT_JOURNAL_REMARK_FILTERS }, today)).toBe(true);
    expect(journalRemarkMatchesFilters(remark, { status: "in_progress", assignee: "Иванов", due: "overdue" }, today)).toBe(true);
    expect(journalRemarkMatchesFilters(remark, { status: "fixed", assignee: "", due: "all" }, today)).toBe(false);
    expect(journalRemarkMatchesFilters(undefined, { status: "untracked", assignee: "__none__", due: "no_due" }, today)).toBe(true);
    expect(journalRemarkMatchesFilters(remark, { status: "all", assignee: "__none__", due: "all" }, today)).toBe(false);
    expect(journalRemarkMatchesFilters(remark, { status: "all", assignee: "", due: "with_due" }, today)).toBe(true);
    expect(journalRemarkMatchesFilters(remark, { status: "all", assignee: "", due: "no_due" }, today)).toBe(false);
    expect(collectJournalAssignees([{ assignee: "Петров" }, { assignee: " Иванов " }, { assignee: "Петров" }])).toEqual([
      "Иванов",
      "Петров",
    ]);
  });
});
