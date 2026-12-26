import type { ProjectData } from "../domain/projectService";
import {
  buildAcousticsReport,
  buildAirExchangeReport,
  buildAirTreatmentReport,
  buildEquipmentReport,
  buildHvacReport,
  buildHydraulicsReport,
  buildLoadsReport,
  buildNaturalVentReport,
  buildNetworkReport,
  buildPressurizationReport,
  buildSmokeReport,
  type ReportRow,
} from "../domain/report";
import { resolveAirHandling } from "../domain/airTreatment";
import { ENGINE_VERSION } from "../core/result";
import type { AcousticResult } from "../core/acoustics";
import { parseAcousticsCalc } from "../domain/acousticsData";
import { outsideAirPoint } from "../core/climate";
import { pointFromTRH } from "../core/id";
import { resolveDocForm } from "../domain/docForm";
import { buildProjectJournal } from "../domain/projectJournal";
import { verificationReportLines } from "../norms/verification";
import { acousticSpectrumSvg, floorPlanSvg } from "../report/charts";
import IDChart, { type IDChartPoint } from "./IDChart";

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

function entrySpectrum(data: ProjectData, title: string): AcousticResult | null {
  let fallback: AcousticResult | null = null;
  for (const row of data.acousticsCalcs) {
    const p = parseAcousticsCalc(row);
    if (!p) continue;
    if (!fallback) fallback = p.result;
    const entryTitle = `${p.input.systemCode || "СП"} — ${p.input.name || "Акустический расчёт"}`;
    if (entryTitle === title) return p.result;
  }
  return fallback;
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

export default function ReportView({
  data,
  onOpenJournal,
}: {
  data: ProjectData;
  onOpenJournal?: () => void;
}) {
  const form = resolveDocForm(data.project);
  const journal = buildProjectJournal(data);
  const journalStatusLabel = (status: "ok" | "warn" | "error"): string =>
    status === "ok" ? "пройдено" : status === "warn" ? "предупреждение" : "ошибка";
  const journalRows: ReportRow[] = [
    { cells: ["Статус", "Модуль", "Проверка", "Пояснение", "Нормативный источник"], kind: "header" },
    ...journal.items.map((item) => ({
      cells: [
        journalStatusLabel(item.status),
        item.groupTitle,
        item.title,
        item.message,
        item.source,
      ],
      kind: "data" as const,
    })),
  ];
  const pB = data.climate.pressurePa ?? 101325;
  const idPoints: IDChartPoint[] = [
    { key: "out-warm", label: "Нар. тёплый", state: outsideAirPoint(data.climate.warm, pB), kind: "outdoor" },
    { key: "out-cold", label: "Нар. холодный", state: outsideAirPoint(data.climate.cold, pB), kind: "outdoor" },
    { key: "in", label: "Внутренний воздух", state: pointFromTRH(22, 0.5, pB), kind: "indoor" },
  ];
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
  const hydraulicsReport = buildHydraulicsReport(data.hydraulicsCalcs);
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
    ...hydraulicsReport.assumptions,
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
    ...hydraulicsReport.normatives,
  ]);

  return (
    <section className="card report">
      <div className="report-actions no-print">
        <button className="primary" onClick={() => window.print()}>
          Печать / PDF (A4)
        </button>
        {onOpenJournal && (
          <button onClick={onOpenJournal}>
            Журнал проверок: ошибок {journal.errorCount}, предупреждений {journal.warnCount}
          </button>
        )}
        <p className="muted">Откроется системное окно печати — выберите «Сохранить в PDF» или принтер.</p>
      </div>

      <article className="report-body">
        <header className="report-title">
          <p className="report-org">{form.organization || "ОВ-Проект"} · ядро {ENGINE_VERSION}</p>
          <h1>Отчёт по проекту</h1>
          <p>{form.objectName}{data.project.city ? `, ${data.project.city}` : ""}</p>
          <p className="muted">
            Шифр: {form.docCode || "—"} · Стадия: {form.stage || "—"} · Лист: {form.sheet || "—"}
            {form.totalSheets ? ` / ${form.totalSheets}` : ""}
          </p>
          {data.project.customer && <p className="muted">Заказчик: {data.project.customer}</p>}
          <p className="muted">Дата: {new Date().toLocaleDateString("ru-RU")}</p>
        </header>

        <section className="report-toc">
          <h2>Содержание</h2>
          <ol>
            <li>Общие сведения</li>
            <li>Расчётные расходы по помещениям</li>
            <li>Сводка по системам</li>
            <li>Тепловлажностные нагрузки</li>
            <li>Обработка приточного воздуха</li>
            <li>Аэродинамический расчёт сети воздуховодов</li>
            <li>Дымоудаление</li>
            <li>Подпор воздуха и зоны МГН</li>
            <li>Кондиционирование и холодоснабжение</li>
            <li>Подбор оборудования</li>
            <li>Акустический расчёт систем вентиляции</li>
            <li>Естественная вентиляция</li>
            <li>Гидравлика систем тепло- и холодоснабжения</li>
            <li>Журнал проверок проекта</li>
            <li>Принятые допущения и предупреждения</li>
            <li>Нормативная база</li>
          </ol>
        </section>

        <h2>1. Общие сведения</h2>
        <ul>
          {air.intro.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>

        <h2>2. Расчётные расходы по помещениям</h2>
        <Table rows={air.table} />
        {data.floors.map((f) => {
          const floorRooms = data.rooms.filter((r) => r.floorId === f.id);
          if (floorRooms.length === 0) return null;
          return (
            <figure key={f.id} className="report-figure">
              <div dangerouslySetInnerHTML={{ __html: floorPlanSvg(f, floorRooms) }} />
              <figcaption>Условная схема помещений этажа {f.number}</figcaption>
            </figure>
          );
        })}
        {data.floors.some((f) => f.planImage) && (
          <div className="report-figure">
            <h3>Планы этажей</h3>
            {data.floors
              .filter((f) => f.planImage)
              .map((f) => (
                <figure key={f.id} className="report-figure">
                  <img src={f.planImage} alt={`План этажа ${f.number}`} style={{ maxWidth: "100%", height: "auto" }} />
                  <figcaption>План этажа {f.number} {f.name ?? ""}</figcaption>
                </figure>
              ))}
          </div>
        )}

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
        <figure className="report-figure">
          <IDChart points={idPoints} pressurePa={pB} selectedKey={null} onSelect={() => {}} />
          <figcaption>i-d диаграмма: расчётные параметры наружного и внутреннего воздуха</figcaption>
        </figure>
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
              {entrySpectrum(data, entry.title) && (
                <figure className="report-figure">
                  <div dangerouslySetInnerHTML={{ __html: acousticSpectrumSvg(entrySpectrum(data, entry.title)!) }} />
                  <figcaption>Октавный спектр шума — {entry.title}</figcaption>
                </figure>
              )}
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

        <h2>13. Гидравлика систем тепло- и холодоснабжения</h2>
        {hydraulicsReport.entries.length === 0 ? (
          <p>Гидравлические расчёты не выполнялись.</p>
        ) : (
          hydraulicsReport.entries.map((entry) => (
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
              <h3>Ветви — {entry.title}</h3>
              <Table rows={entry.branchesRows} />
              <h3>Подбор насоса — {entry.title}</h3>
              <Table rows={entry.pumpRows} />
            </div>
          ))
        )}

        <h2>14. Журнал проверок проекта</h2>
        <p>
          {journal.releaseMessage} Пройдено проверок: {journal.okCount}, предупреждений: {journal.warnCount}, ошибок:{" "}
          {journal.errorCount}.
        </p>
        {journal.errorCount > 0 && (
          <>
            <h3>Что осталось исправить</h3>
            <ul>
              {journal.items
                .filter((item) => item.status === "error")
                .map((item) => (
                  <li key={item.id}>
                    {item.groupTitle} — {item.title}: {item.message} ({item.source})
                  </li>
                ))}
            </ul>
          </>
        )}
        <h3>Проверки по модулям</h3>
        <Table rows={journalRows} />

        <h2>15. Принятые допущения и предупреждения</h2>
        <ul>
          {assumptions.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>

        <h2>16. Нормативная база</h2>
        <ul>
          {normatives.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
        <h3>Верификация нормативных значений</h3>
        <ul>
          {verificationReportLines().map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>

        <footer className="report-sign">
          {form.signatories.map((s) => (
            <div key={s.role}>
              {s.role}: {s.name ? `${s.name}  ` : ""}______________________
            </div>
          ))}
          {form.organization && <div className="muted small">{form.organization}</div>}
        </footer>
      </article>
    </section>
  );
}
