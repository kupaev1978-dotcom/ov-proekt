import { useMemo, useState } from "react";
import type { ProjectData } from "../domain/projectService";
import type { ReportRow } from "../domain/report";
import { buildReportDocument, type ReportBlock } from "../domain/reportModel";
import { buildReportPdf, reportPdfFileName } from "../report/reportPdf";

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

function downloadPdf(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function renderBlock(block: ReportBlock, key: number) {
  if (block.kind === "heading") {
    return block.level === 1 ? <h2 key={key}>{block.text}</h2> : <h3 key={key}>{block.text}</h3>;
  }
  if (block.kind === "paragraph") {
    return (
      <p key={key} className={block.small ? "muted small" : undefined}>
        {block.text}
      </p>
    );
  }
  if (block.kind === "list") {
    return (
      <ul key={key} className={block.small ? "muted small" : undefined}>
        {block.items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    );
  }
  if (block.kind === "table") {
    return <Table key={key} rows={block.rows} />;
  }
  return (
    <figure key={key} className="report-figure">
      {block.svg ? (
        <div dangerouslySetInnerHTML={{ __html: block.svg }} />
      ) : block.imageDataUrl ? (
        <img
          src={block.imageDataUrl}
          alt={block.caption ?? "План этажа"}
          style={{ maxWidth: "100%", height: "auto" }}
        />
      ) : null}
      {block.caption && <figcaption>{block.caption}</figcaption>}
    </figure>
  );
}

export default function ReportView({
  data,
  onOpenJournal,
}: {
  data: ProjectData;
  onOpenJournal?: () => void;
}) {
  const model = useMemo(() => buildReportDocument(data), [data]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfMessage, setPdfMessage] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState(false);

  const savePdf = async () => {
    setPdfBusy(true);
    setPdfMessage(null);
    setPdfError(false);
    try {
      const bytes = await buildReportPdf(data);
      const fileName = reportPdfFileName(data.project.name);
      downloadPdf(bytes, fileName);
      setPdfMessage(`PDF сформирован: ${fileName} (${Math.max(1, Math.round(bytes.byteLength / 1024))} КБ).`);
    } catch (e) {
      setPdfError(true);
      setPdfMessage(`Не удалось сформировать PDF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <section className="card report">
      <div className="report-actions no-print">
        <button className="primary" onClick={() => window.print()}>
          Печать / PDF (A4)
        </button>
        <button className="primary" disabled={pdfBusy} onClick={() => void savePdf()}>
          {pdfBusy ? "Формирование PDF…" : "Скачать PDF"}
        </button>
        {onOpenJournal && (
          <button onClick={onOpenJournal}>
            Журнал проверок: ошибок {model.journalSummary.errorCount}, предупреждений {model.journalSummary.warnCount}
          </button>
        )}
        <p className="muted">
          «Скачать PDF» формирует файл A4 со шрифтом, таблицами, графикой и номерами страниц офлайн. «Печать / PDF» открывает
          системное окно печати.
        </p>
      </div>
      {pdfMessage && <p className={pdfError ? "warn" : "ok"}>{pdfMessage}</p>}

      <article className="report-body">
        <header className="report-title">
          <p className="report-org">
            {model.title.organization} · ядро {model.title.engineVersion}
          </p>
          <h1>{model.title.heading}</h1>
          <p>{model.title.objectLine}</p>
          <p className="muted">{model.title.meta}</p>
          {model.title.customer && <p className="muted">Заказчик: {model.title.customer}</p>}
          <p className="muted">Дата: {model.title.date}</p>
        </header>

        <section className="report-toc">
          <h2>Содержание</h2>
          <ol>
            {model.toc.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ol>
        </section>

        {model.blocks.map((block, i) => renderBlock(block, i))}

        <footer className="report-sign">
          {model.signatures.map((s) => (
            <div key={s.role}>
              {s.role}: {s.name ? `${s.name}  ` : ""}______________________
            </div>
          ))}
          {model.organization && <div className="muted small">{model.organization}</div>}
        </footer>
      </article>
    </section>
  );
}
