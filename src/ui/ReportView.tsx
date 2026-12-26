import type { ProjectData } from "../domain/projectService";
import {
  buildAcousticsReport,
  buildAirExchangeReport,
  buildAirTreatmentReport,
  buildEquipmentReport,
  buildHvacReport,
  buildLoadsReport,
  buildNaturalVentReport,
  buildNetworkReport,
  buildPressurizationReport,
  buildSmokeReport,
  type ReportRow,
} from "../domain/report";
import { resolveAirHandling } from "../domain/airTreatment";
import { ENGINE_VERSION } from "../core/result";

function Table({ rows }: { rows: ReportRow[] }) {
  return (
    <table className="report-table">
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className={row.kind === "header" ? "report-head" : ""}>
            {row.cells.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

export default function ReportView({ data }: { data: ProjectData }) {
  const air = buildAirExchangeReport(data.project.name, data.summary, data.floors);
  const loads = buildLoadsReport(data.project.name, data.summary, data.climate);
  const airTreatment = buildAirTreatmentReport(
    data.project.name,
    data.rooms,
    data.climate,
    resolveAirHandling(data.project),
  );
  const networkReport = buildNetworkReport(data.project.name, data.networks, data.rooms);
  const equipmentReport = buildEquipmentReport(data.selections);
  const smokeReport = buildSmokeReport(data.smokeCalcs);
  const pressReport = buildPressurizationReport(data.pressCalcs);
  const hvacReport = buildHvacReport(data.selections, data.summary);
  const acousticsReport = buildAcousticsReport(data.acousticsCalcs);
  const naturalReport = buildNaturalVentReport(data.naturalCalcs);
  const assumptions = unique([
    ...air.assumptions,
    ...loads.assumptions,
    ...airTreatment.assumptions,
    ...networkReport.assumptions,
    ...equipmentReport.assumptions,
    ...smokeReport.assumptions,
    ...pressReport.assumptions,
    ...hvacReport.assumptions,
    ...acousticsReport.assumptions,
    ...naturalReport.assumptions,
  ]);
  const normatives = unique([
    ...air.normatives,
    ...loads.normatives,
    ...airTreatment.normatives,
    ...networkReport.normatives,
    ...equipmentReport.normatives,
    ...smokeReport.normatives,
    ...pressReport.normatives,
    ...hvacReport.normatives,
    ...acousticsReport.normatives,
    ...naturalReport.normatives,
  ]);

  return (
    <section className="card report">
      <div className="report-actions no-print">
        <button className="primary" onClick={() => window.print()}>
          Печать / PDF (A4)
        </button>
        <p className="muted">Откроется системное окно печати — выберите «Сохранить в PDF» или принтер.</p>
      </div>

      <article className="report-body">
        <header className="report-title">
          <p className="report-org">ОВ-Проект · ядро {ENGINE_VERSION}</p>
          <h1>Отчёт по проекту</h1>
          <p>{data.project.name}{data.project.city ? `, ${data.project.city}` : ""}</p>
          <p className="muted">Дата: {new Date().toLocaleDateString("ru-RU")}</p>
        </header>

        <h2>1. Общие сведения</h2>
        <ul>
          {air.intro.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>

        <h2>2. Расчётные расходы по помещениям</h2>
        <Table rows={air.table} />

        <h2>3. Сводка по системам</h2>
        <Table rows={air.systemTable} />

        <h2>4. Тепловлажностные нагрузки</h2>
        <ul>
          {loads.intro.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        <Table rows={loads.table} />

        <h2>5. Обработка приточного воздуха</h2>
        <ul>
          {airTreatment.intro.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        {airTreatment.tables.map((t) => (
          <div key={t.title}>
            <h3>{t.title}</h3>
            <Table rows={t.rows} />
          </div>
        ))}

        <h2>6. Аэродинамический расчёт сети воздуховодов</h2>
        {networkReport.entries.length === 0 ? (
          <p>Сети воздуховодов для систем не созданы.</p>
        ) : (
          networkReport.entries.map((entry) => (
            <div key={entry.systemCode}>
              <h3>{entry.title}</h3>
              <ul>
                {entry.intro.slice(1).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <Table rows={entry.sectionRows} />
              <h3>Увязка ветвей — {entry.title}</h3>
              <Table rows={entry.mismatchRows} />
            </div>
          ))
        )}

        <h2>7. Дымоудаление</h2>
        {smokeReport.entries.length === 0 ? (
          <p>Расчёты дымоудаления не выполнялись.</p>
        ) : (
          smokeReport.entries.map((entry) => (
            <div key={entry.title}>
              <h3>{entry.title}</h3>
              <ul>
                {entry.intro.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <Table rows={entry.paramsRows} />
              <h3>Проверки — {entry.title}</h3>
              <Table rows={entry.checksRows} />
            </div>
          ))
        )}

        <h2>8. Подпор воздуха и зоны МГН</h2>
        {pressReport.entries.length === 0 ? (
          <p>Расчёты подпора воздуха не выполнялись.</p>
        ) : (
          pressReport.entries.map((entry) => (
            <div key={entry.title}>
              <h3>{entry.title}</h3>
              <ul>
                {entry.intro.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <Table rows={entry.paramsRows} />
              <h3>Проверки — {entry.title}</h3>
              <Table rows={entry.checksRows} />
              {entry.mgnRows.length > 1 && (
                <>
                  <h3>Чек-лист зоны безопасности МГН — {entry.title}</h3>
                  <Table rows={entry.mgnRows} />
                </>
              )}
            </div>
          ))
        )}

        <h2>9. Кондиционирование и холодоснабжение</h2>
        <ul>
          {hvacReport.intro.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        {hvacReport.tables.map((t) => (
          <div key={t.title}>
            <h3>{t.title}</h3>
            <Table rows={t.rows} />
          </div>
        ))}

        <h2>10. Подбор оборудования</h2>
        {equipmentReport.tables.length === 0 ? (
          <p>Подбор оборудования не выполнялся.</p>
        ) : (
          <>
            <ul>
              {equipmentReport.intro.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            {equipmentReport.tables.map((t) => (
              <div key={t.title}>
                <h3>{t.title}</h3>
                <Table rows={t.rows} />
              </div>
            ))}
          </>
        )}

        <h2>11. Акустический расчёт систем вентиляции</h2>
        {acousticsReport.entries.length === 0 ? (
          <p>Акустические расчёты не выполнялись.</p>
        ) : (
          acousticsReport.entries.map((entry) => (
            <div key={entry.title}>
              <h3>{entry.title}</h3>
              <ul>
                {entry.intro.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <Table rows={entry.octaveRows} />
              <h3>Проверки — {entry.title}</h3>
              <Table rows={entry.checksRows} />
              {entry.silencerRows.length > 1 && (
                <>
                  <h3>Подбор шумоглушителей — {entry.title}</h3>
                  <Table rows={entry.silencerRows} />
                </>
              )}
            </div>
          ))
        )}

        <h2>12. Естественная вентиляция</h2>
        {naturalReport.entries.length === 0 ? (
          <p>Проверки естественной вентиляции не выполнялись.</p>
        ) : (
          naturalReport.entries.map((entry) => (
            <div key={entry.title}>
              <h3>{entry.title}</h3>
              <ul>
                {entry.intro.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <Table rows={entry.paramsRows} />
              <h3>Проверки — {entry.title}</h3>
              <Table rows={entry.checksRows} />
            </div>
          ))
        )}

        <h2>13. Принятые допущения и предупреждения</h2>
        <ul>
          {assumptions.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>

        <h2>14. Нормативная база</h2>
        <ul>
          {normatives.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>

        <footer className="report-sign">
          <div>Разработал: ______________________</div>
          <div>Проверил: ______________________</div>
        </footer>
      </article>
    </section>
  );
}
