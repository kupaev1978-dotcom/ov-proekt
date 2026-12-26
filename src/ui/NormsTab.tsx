import { useMemo, useState } from "react";
import { buildVerificationReport, verificationPercent, type VerificationItem } from "../norms/verification";
import { NORM_REGISTRY } from "../norms/registry";

function StatusBadge({ status }: { status: "verified" | "needs_check" }) {
  return (
    <span className={status === "verified" ? "badge-ok" : "badge-warn"}>
      {status === "verified" ? "проверено" : "требует сверки"}
    </span>
  );
}

export default function NormsTab() {
  const report = useMemo(() => buildVerificationReport(), []);
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [onlyNeedsCheck, setOnlyNeedsCheck] = useState(false);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);

  const shownGroups = report.groups.filter((g) => groupFilter === "all" || g.id === groupFilter);
  const pct = verificationPercent(report);
  const verifiedDocs = report.registry.filter((d) => d.status === "verified").map((d) => d.id);

  const itemRows = (items: VerificationItem[]) =>
    onlyNeedsCheck ? items.filter((i) => i.status === "needs_check") : items;

  return (
    <>
      <section className="card">
        <h2>Нормативная база и верификация</h2>
        <p className="muted small">
          Реестр документов и инвентаризация значений со статусами «проверено» и «требует сверки». Статус «проверено»
          ставится только для значений, сверенных с первоисточником; для каждого такого значения указаны источник и дата.
          Отчёт предназначен для предъявления проверяющему вместе с проектом.
        </p>
        <div className="stat-grid">
          <div className="stat-card">
            <div className="stat-value">{report.summary.total}</div>
            <div className="muted small">значений в реестре</div>
          </div>
          <div className="stat-card">
            <div className="stat-value ok">{report.summary.verified}</div>
            <div className="muted small">проверено ({pct} %)</div>
          </div>
          <div className="stat-card">
            <div className="stat-value warn">{report.summary.needsCheck}</div>
            <div className="muted small">требует сверки</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{report.summary.documents}</div>
            <div className="muted small">документов в реестре</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{report.summary.benchmarks}</div>
            <div className="muted small">эталонных примеров</div>
          </div>
        </div>
        <div className="progress" aria-label="Доля проверенных значений">
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>
        <p className="muted small">
          Отчёт сформирован {report.generatedAt}. Сверено документов: {report.summary.documentsVerified} из{" "}
          {report.summary.documents} ({verifiedDocs.join(", ") || "—"}). Проверенные значения — в таблице ниже и в
          инвентаризации; остальные справочники отмечены «требует сверки» с причиной. Полный отчёт — docs/VERIFICATION.md.
        </p>
      </section>

      <section className="card">
        <h2>Реестр редакций СП и ГОСТ</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Документ</th>
                <th>Редакция</th>
                <th>Область</th>
                <th>Статус</th>
                <th>Сверено / примечание</th>
              </tr>
            </thead>
            <tbody>
              {NORM_REGISTRY.map((d) => (
                <tr key={d.id}>
                  <td className="basis">
                    <strong>{d.id}</strong>
                    <div className="muted small">{d.title}</div>
                  </td>
                  <td>{d.edition}</td>
                  <td className="basis">{d.scope}</td>
                  <td>
                    <StatusBadge status={d.status} />
                  </td>
                  <td className="basis">
                    {d.verifiedScope ? <div>{d.verifiedScope}</div> : null}
                    {d.verifiedAt ? <div className="muted small">дата сверки: {d.verifiedAt}</div> : null}
                    {d.source ? <div className="muted small">источник: {d.source}</div> : null}
                    {d.notes ? <div className="muted small">{d.notes}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>Эталонные примеры расчётов</h2>
        <p className="muted small">
          Ручные эталоны, с которыми сравниваются результаты ядра в автотестах. При изменении методик эталоны должны
          обновляться вместе с методикой и сопровождаться ссылкой на источник.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Проверка</th>
                <th>Модуль</th>
                <th>Эталон</th>
                <th>Тест</th>
              </tr>
            </thead>
            <tbody>
              {report.benchmarks.map((b) => (
                <tr key={b.id}>
                  <td className="basis">
                    <strong>{b.title}</strong>
                    <div className="muted small">{b.note}</div>
                  </td>
                  <td>
                    <code>{b.module}</code>
                  </td>
                  <td className="basis">{b.reference}</td>
                  <td>
                    <code>{b.testFile}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>Инвентаризация значений</h2>
        <div className="form-row">
          <label>
            Группа
            <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
              <option value="all">Все группы ({report.groups.length})</option>
              {report.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title} — проверено {g.verified} из {g.items.length}
                </option>
              ))}
            </select>
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={onlyNeedsCheck} onChange={(e) => setOnlyNeedsCheck(e.target.checked)} />
            Только требующие сверки
          </label>
        </div>
        {shownGroups.map((g) => {
          const items = itemRows(g.items);
          const isOpen = groupFilter === g.id || openGroupId === g.id || (groupFilter === "all" && report.groups.length <= 2);
          return (
            <div key={g.id} className="verification-group">
              <div className="section-head">
                <h3>
                  {g.title} — проверено {g.verified} / {g.items.length}
                </h3>
                {groupFilter === "all" && (
                  <button onClick={() => setOpenGroupId(openGroupId === g.id ? null : g.id)}>
                    {openGroupId === g.id ? "Свернуть" : "Показать значения"}
                  </button>
                )}
              </div>
              {isOpen && (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Значение</th>
                        <th>Документ, пункт</th>
                        <th>Статус</th>
                        <th>Источник, дата</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it) => (
                        <tr key={it.id}>
                          <td className="basis">
                            {it.name}
                            {it.valueSummary ? <div className="muted small">{it.valueSummary}</div> : null}
                          </td>
                          <td className="basis">
                            {it.document}, {it.clause}
                            <div className="muted small">ред. {it.edition}</div>
                          </td>
                          <td>
                            <StatusBadge status={it.status} />
                          </td>
                          <td className="basis">
                            {it.source}
                            <div className="muted small">{it.date}</div>
                          </td>
                        </tr>
                      ))}
                      {items.length === 0 && (
                        <tr>
                          <td colSpan={4} className="muted">
                            В группе нет значений с выбранным статусом.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </section>
    </>
  );
}
