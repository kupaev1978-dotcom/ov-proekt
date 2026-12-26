import { useMemo } from "react";
import { formatRu } from "../core/units";
import {
  buildDashboard,
  STAGE_STATUS_LABELS,
  type ProjectScreenId,
  type StageStatus,
} from "../domain/dashboard";
import type { ProjectData } from "../domain/projectService";

function stageBadgeClass(status: StageStatus): string {
  if (status === "done") return "badge-ok";
  if (status === "progress") return "badge-progress";
  return "badge-muted";
}

export default function Dashboard({
  data,
  onNavigate,
}: {
  data: ProjectData;
  onNavigate: (screen: ProjectScreenId) => void;
}) {
  const model = useMemo(() => buildDashboard(data), [data]);
  const { stats, stages, checks, release, nextStep } = model;
  const stagesDone = stages.filter((s) => s.status === "done").length;

  const releaseLabel = release.failCount > 0 ? "Выпуск не готов" : release.warnCount > 0 ? "Выпуск с замечаниями" : "Выпуск готов";
  const releaseClass = release.failCount > 0 ? "badge-warn" : release.warnCount > 0 ? "badge-progress" : "badge-ok";

  return (
    <>
      <section className="card">
        <h2>Дашборд проекта</h2>
        <p className="muted small">
          Готовность этапов: {stagesDone} из {stages.length}. Данные сохраняются автоматически в этом браузере.
        </p>
        <div className="next-step">
          <div className="next-step-main">
            <div className="next-step-caption">Следующий шаг · {nextStep.stageTitle}</div>
            <div className="next-step-title">{nextStep.screenTitle}</div>
            <p className="muted small">{nextStep.hint}</p>
          </div>
          <button className="primary" onClick={() => onNavigate(nextStep.screen)}>
            Перейти
          </button>
        </div>
      </section>

      <div className="stat-grid dashboard-stats">
        <button className="stat-card stat-button" onClick={() => onNavigate("rooms")} title="Открыть помещения">
          <div className="stat-value">{formatRu(stats.rooms, 0)}</div>
          <div className="muted small">Помещения</div>
        </button>
        <button className="stat-card stat-button" onClick={() => onNavigate("systems")} title="Открыть системы и баланс">
          <div className="stat-value">{formatRu(stats.systems, 0)}</div>
          <div className="muted small">Системы</div>
        </button>
        <button
          className="stat-card stat-button"
          onClick={() => onNavigate("equipment")}
          title="Открыть подбор оборудования"
        >
          <div className="stat-value">{formatRu(stats.selections, 0)}</div>
          <div className="muted small">Подборы</div>
        </button>
        <button className="stat-card stat-button" onClick={() => onNavigate("report")} title="Открыть отчёт">
          <div className="stat-value">{formatRu(stats.calculations, 0)}</div>
          <div className="muted small">Расчёты</div>
        </button>
      </div>
      <p className="muted small calc-breakdown">
        Этажей: {stats.floors} · сетей: {stats.networks} · расчётов: дымоудаление {stats.calcDetail.smoke}, подпор{" "}
        {stats.calcDetail.press}, акустика {stats.calcDetail.acoustics}, естественная вентиляция{" "}
        {stats.calcDetail.natural}, гидравлика {stats.calcDetail.hydraulics}.
      </p>

      <section className="card">
        <h2>Готовность по этапам</h2>
        <p className="muted small">Нажмите на раздел, чтобы перейти сразу к нужному экрану.</p>
        <div className="stage-list">
          {stages.map((stage, i) => (
            <div key={stage.id} className={`stage-row stage-row-${stage.status}`}>
              <div className="stage-head">
                <span className="stage-num">{i + 1}</span>
                <div className="stage-info">
                  <strong>{stage.title}</strong>
                  <div className="muted small">{stage.summary}</div>
                </div>
                <span className={stageBadgeClass(stage.status)}>{STAGE_STATUS_LABELS[stage.status]}</span>
              </div>
              <p className="muted small stage-hint">{stage.hint}</p>
              <div className="stage-screens">
                {stage.screens.map((s) => (
                  <button key={s.id} className="chip" onClick={() => onNavigate(s.id)}>
                    {s.title}
                    {s.badge !== undefined && <span className="chip-badge">{s.badge}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Проверки</h2>
        <div className="stat-grid">
          <div className="stat-card">
            <div className="stat-value ok-text">{formatRu(checks.passed, 0)}</div>
            <div className="muted small">Пройдено проверок</div>
          </div>
          <div className="stat-card">
            <div className={`stat-value${checks.failed > 0 ? " bad-text" : ""}`}>{formatRu(checks.failed, 0)}</div>
            <div className="muted small">Не пройдено</div>
          </div>
        </div>
        {checks.items.length > 0 ? (
          <>
            <ul className="checks">
              {checks.items.slice(0, 8).map((item, idx) => (
                <li key={`${item.scope}-${item.title}-${idx}`} className="check-bad">
                  <span>✗</span> <strong>{item.scope}</strong> — {item.title}
                  {item.message ? `: ${item.message}` : ""}
                </li>
              ))}
            </ul>
            {checks.items.length > 8 && (
              <p className="muted small">Показаны первые 8 из {checks.items.length} непройденных проверок.</p>
            )}
          </>
        ) : (
          <p className="ok small">Непройденных проверок нет.</p>
        )}
        <div className="release-line">
          <span className={releaseClass}>{releaseLabel}</span>
          <span className="muted small">
            Комплектность: пройдено {release.okCount}, замечаний {release.warnCount}, ошибок {release.failCount}.
          </span>
          <button className="link" onClick={() => onNavigate("exchange")}>
            Комплектность и спецификация
          </button>
        </div>
      </section>
    </>
  );
}
