import { useMemo } from "react";
import { formatRu } from "../core/units";
import { screenTitle, type ProjectScreenId } from "../domain/dashboard";
import { buildProjectJournal } from "../domain/projectJournal";
import type { ProjectData } from "../domain/projectService";

export default function JournalView({
  data,
  onNavigate,
}: {
  data: ProjectData;
  onNavigate: (screen: ProjectScreenId) => void;
}) {
  const journal = useMemo(() => buildProjectJournal(data), [data]);
  const errors = journal.items.filter((item) => item.status === "error");
  const activeGroups = journal.groups.filter((g) => g.ok + g.warn + g.error > 0);

  return (
    <>
      <section className="card">
        <h2>Журнал проверок проекта</h2>
        <p className="muted small">
          Здесь собраны проверки и предупреждения всех модулей: нагрузки, воздухообмен, обработка воздуха, сети,
          оборудование, кондиционирование, дымоудаление, подпор, акустика, естественная вентиляция, гидравлика,
          инженерия и комплектность выпуска. Кнопка «Перейти» открывает исходный экран расчёта.
        </p>
        <div className="stat-grid">
          <div className="stat-card">
            <div className="stat-value ok-text">{formatRu(journal.okCount, 0)}</div>
            <div className="muted small">Пройдено</div>
          </div>
          <div className="stat-card">
            <div className={`stat-value${journal.warnCount > 0 ? " progress-text" : ""}`}>
              {formatRu(journal.warnCount, 0)}
            </div>
            <div className="muted small">Предупреждений</div>
          </div>
          <div className="stat-card">
            <div className={`stat-value${journal.errorCount > 0 ? " bad-text" : ""}`}>
              {formatRu(journal.errorCount, 0)}
            </div>
            <div className="muted small">Ошибок</div>
          </div>
        </div>
        <div className={`next-step journal-release${journal.ready ? "" : " journal-release-bad"}`}>
          <div className="next-step-main">
            <div className="next-step-caption">Готовность выпуска</div>
            <div className="next-step-title">
              {journal.errorCount > 0 ? "Выпуск не готов" : journal.warnCount > 0 ? "Выпуск с замечаниями" : "Выпуск готов"}
            </div>
            <p className="muted small">{journal.releaseMessage}</p>
          </div>
        </div>
        {errors.length > 0 && (
          <>
            <h3>Что осталось исправить</h3>
            <ul className="checks">
              {errors.map((item) => (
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
      </section>

      {activeGroups.map((group) => {
        const groupItems = journal.items.filter((item) => item.group === group.id);
        return (
          <section className="card" key={group.id}>
            <h2>{group.title}</h2>
            <p className="muted small">
              Пройдено: {group.ok} · предупреждений: {group.warn} · ошибок: {group.error}.
            </p>
            <ul className="checks">
              {groupItems.map((item) => (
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
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
