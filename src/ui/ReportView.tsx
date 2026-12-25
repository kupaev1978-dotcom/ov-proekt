import type { ProjectData } from "../domain/projectService";
import { buildAirExchangeReport, type ReportRow } from "../domain/report";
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

export default function ReportView({ data }: { data: ProjectData }) {
  const report = buildAirExchangeReport(data.project.name, data.summary, data.floors);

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
          <h1>{report.title}</h1>
          <p>{data.project.name}{data.project.city ? `, ${data.project.city}` : ""}</p>
          <p className="muted">Дата: {new Date().toLocaleDateString("ru-RU")}</p>
        </header>

        <h2>1. Общие сведения</h2>
        <ul>
          {report.intro.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>

        <h2>2. Расчётные расходы по помещениям</h2>
        <Table rows={report.table} />

        <h2>3. Сводка по системам</h2>
        <Table rows={report.systemTable} />

        <h2>4. Принятые допущения и предупреждения</h2>
        <ul>
          {report.assumptions.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>

        <h2>5. Нормативная база</h2>
        <ul>
          {report.normatives.map((n, i) => (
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
