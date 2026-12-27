import { useMemo } from "react";
import { formatRu } from "../core/units";
import {
  buildDashboard,
  screenTitle,
  STAGE_STATUS_LABELS,
  type ProjectScreenId,
  type StageStatus,
} from "../domain/dashboard";
import type { ProjectData } from "../domain/projectService";
import { isJournalItemClosed } from "../domain/projectJournal";
import { PROJECT_TEMPLATES, templateRoomCount, type ProjectTemplateId } from "../domain/projectTemplates";
import { buildProjectWizardSteps } from "../domain/projectWizard";

function stageBadgeClass(status: StageStatus): string {
  if (status === "done") return "badge-ok";
  if (status === "progress") return "badge-progress";
  return "badge-muted";
}

export default function Dashboard({
  data,
  onNavigate,
  onOpenWizard,
  onCreateFromTemplate,
}: {
  data: ProjectData;
  onNavigate: (screen: ProjectScreenId) => void;
  onOpenWizard: () => void;
  onCreateFromTemplate: (templateId?: ProjectTemplateId) => void;
}) {
  const model = useMemo(() => buildDashboard(data), [data]);
  const wizardSteps = useMemo(() => buildProjectWizardSteps(data), [data]);
  const wizardDone = wizardSteps.filter((s) => s.done).length;
  const { stats, stages, journal, nextStep } = model;
  const stagesDone = stages.filter((s) => s.status === "done").length;
  const errors = journal.items.filter((item) => item.status === "error" && !isJournalItemClosed(item));

  const releaseLabel = !journal.ready
    ? "Выпуск не готов"
    : journal.openWarnCount > 0
      ? "Выпуск с замечаниями"
      : "Выпуск готов";
  const releaseClass = !journal.ready ? "badge-warn" : journal.openWarnCount > 0 ? "badge-progress" : "badge-ok";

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

      <section className="card">
        <h2>Мастер первого проекта</h2>
        <p className="muted small">
          Пять шагов первого проекта: объект → город → этажи и помещения → системы → первый расчёт. Пройдено шагов:{" "}
          {wizardDone} из {wizardSteps.length}.
        </p>
        <div className="wizard-step-list">
          {wizardSteps.map((s, i) => (
            <span key={s.id} className={`wizard-step-chip${s.done ? " done" : ""}`}>
              {s.done ? "✓" : i + 1} {s.title}
            </span>
          ))}
        </div>
        {data.project.templateNotice && <p className="template-notice">{data.project.templateNotice}</p>}
        <div className="form-row">
          <button className={wizardDone < wizardSteps.length ? "primary" : ""} onClick={onOpenWizard}>
            {wizardDone < wizardSteps.length ? "Продолжить в мастере первого проекта" : "Открыть мастер первого проекта"}
          </button>
        </div>
        <div className="form-section">
          <h4>Создать новый проект из шаблона</h4>
          <p className="muted small">
            Откроется пошаговый мастер с выбранным шаблоном. Данные шаблонов демонстрационные и требуют проверки.
          </p>
          <div className="template-quick-grid">
            {PROJECT_TEMPLATES.map((template) => (
              <button key={template.id} onClick={() => onCreateFromTemplate(template.id)}>
                {template.title}
                <span className="muted small"> · {templateRoomCount(template)} пом.</span>
              </button>
            ))}
          </div>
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
            <div className="stat-value ok-text">{formatRu(journal.okCount, 0)}</div>
            <div className="muted small">Пройдено проверок</div>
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
        </div>
        {errors.length > 0 ? (
          <>
            <p className="warn small">Что осталось исправить:</p>
            <ul className="checks">
              {errors.slice(0, 5).map((item) => (
                <li key={item.id} className="check-bad">
                  <span>✗</span> <strong>{item.groupTitle}</strong> — {item.title}: {item.message}{" "}
                  <button className="link" onClick={() => onNavigate(item.screen)}>
                    Перейти: {screenTitle(item.screen)}
                  </button>
                </li>
              ))}
            </ul>
            {errors.length > 5 && (
              <p className="muted small">Показаны первые 5 из {errors.length} ошибок — полный список в журнале проверок.</p>
            )}
          </>
        ) : (
          <p className="ok small">
            Незакрытых ошибок нет — выпуск готов{journal.openWarnCount > 0 ? " с замечаниями" : ""}
            {journal.closedCount > 0 ? `; закрыто замечаний: ${journal.closedCount}` : ""}.
          </p>
        )}
        <div className="release-line">
          <span className={releaseClass}>{releaseLabel}</span>
          <span className="muted small">
            Журнал: пройдено {journal.okCount}, предупреждений {journal.warnCount}, ошибок {journal.errorCount}
            {journal.closedCount > 0 ? `, закрыто замечаний ${journal.closedCount}` : ""}.
          </span>
          <button className="link" onClick={() => onNavigate("journal")}>
            Открыть журнал проверок
          </button>
          <button className="link" onClick={() => onNavigate("exchange")}>
            Комплектность и спецификация
          </button>
        </div>
      </section>
    </>
  );
}
