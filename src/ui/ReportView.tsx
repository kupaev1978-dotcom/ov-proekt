import { useEffect, useMemo, useState } from "react";
import type { ProjectData } from "../domain/projectService";
import type { ReportRow } from "../domain/report";
import { buildReportDocument, type ReportBlock } from "../domain/reportModel";
import {
  DEFAULT_REPORT_SECTIONS,
  REPORT_SECTION_DEFS,
  excludedReportSections,
  resolveReportSections,
  toggleReportSection,
  type ReportSectionId,
} from "../domain/reportSections";
import { updateProject } from "../domain/projectService";
import { buildReportPdf, buildReportPdfA, reportPdfFileName } from "../report/reportPdf";
import { PDF_A2B_LIMITATIONS, type PdfA2bValidationResult } from "../io/pdfA";
import { buildProjectDxf, dxfFileName, encodeDxfCp1251 } from "../io/dxf";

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

function downloadBytes(bytes: Uint8Array, fileName: string, mime: string): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadPdf(bytes: Uint8Array, fileName: string): void {
  downloadBytes(bytes, fileName, "application/pdf");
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
  onChanged,
}: {
  data: ProjectData;
  onOpenJournal?: () => void;
  onChanged?: () => Promise<void>;
}) {
  const model = useMemo(() => buildReportDocument(data), [data]);
  const [selectedSections, setSelectedSections] = useState<ReportSectionId[]>(() => resolveReportSections(data.project));
  const [sectionsBusy, setSectionsBusy] = useState(false);
  const [sectionsError, setSectionsError] = useState<string | null>(null);
  const excludedSections = useMemo(() => excludedReportSections(selectedSections), [selectedSections]);
  useEffect(() => {
    setSelectedSections(resolveReportSections(data.project));
  }, [data.project]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfMessage, setPdfMessage] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const [pdfaBusy, setPdfaBusy] = useState(false);
  const [pdfaMessage, setPdfaMessage] = useState<string | null>(null);
  const [pdfaError, setPdfaError] = useState(false);
  const [pdfaValidation, setPdfaValidation] = useState<PdfA2bValidationResult | null>(null);
  const [dxfMessage, setDxfMessage] = useState<string | null>(null);
  const [dxfError, setDxfError] = useState(false);

  const saveSections = async (next: ReportSectionId[]) => {
    if (sectionsBusy) return;
    setSectionsBusy(true);
    setSectionsError(null);
    const previous = selectedSections;
    setSelectedSections(next);
    try {
      await updateProject(data.project.id, { reportSections: next });
      if (onChanged) await onChanged();
    } catch (e) {
      setSelectedSections(previous);
      setSectionsError(e instanceof Error ? e.message : String(e));
    } finally {
      setSectionsBusy(false);
    }
  };

  const onToggleSection = (id: ReportSectionId, enabled: boolean) => {
    void saveSections(toggleReportSection(selectedSections, id, enabled));
  };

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

  const savePdfA = async () => {
    setPdfaBusy(true);
    setPdfaMessage(null);
    setPdfaError(false);
    setPdfaValidation(null);
    try {
      const result = await buildReportPdfA(data);
      downloadPdf(result.bytes, result.fileName);
      setPdfaValidation(result.validation);
      setPdfaError(!result.validation.conforms);
      setPdfaMessage(
        `PDF/A-2b сформирован: ${result.fileName} (${Math.max(1, Math.round(result.bytes.byteLength / 1024))} КБ). ${result.validation.summary}`,
      );
    } catch (e) {
      setPdfaError(true);
      setPdfaMessage(`Не удалось сформировать PDF/A: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setPdfaBusy(false);
    }
  };

  const saveDxf = () => {
    setDxfMessage(null);
    setDxfError(false);
    try {
      const fileName = dxfFileName(data.project.name);
      const bytes = encodeDxfCp1251(buildProjectDxf(data));
      downloadBytes(bytes, fileName, "application/dxf");
      setDxfMessage(`DXF сформирован: ${fileName} (${Math.max(1, Math.round(bytes.byteLength / 1024))} КБ).`);
    } catch (e) {
      setDxfError(true);
      setDxfMessage(`Не удалось сформировать DXF: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <section className="card report">
      <details className="no-print report-sections" open={excludedSections.length > 0}>
        <summary>
          Состав отчёта: выбрано {selectedSections.length} из {REPORT_SECTION_DEFS.length}
          {excludedSections.length > 0
            ? ` · исключены: ${excludedSections.map((def) => def.label).join(", ")}`
            : " · все разделы включены"}
        </summary>
        <p className="muted small">
          Флажки разделов применяются к печатному отчёту, PDF, PDF/A, Word, Excel и архиву выпуска. Базовые разделы
          «Общие сведения», «Расчётные расходы по помещениям» и «Сводка по системам» включаются всегда. Состав
          сохраняется в проекте.
        </p>
        <div className="report-sections-grid">
          {REPORT_SECTION_DEFS.map((def) => (
            <label key={def.id} className="report-section-option" title={def.description}>
              <input
                type="checkbox"
                checked={selectedSections.includes(def.id)}
                disabled={sectionsBusy}
                onChange={(e) => onToggleSection(def.id, e.target.checked)}
              />
              <span>{def.label}</span>
            </label>
          ))}
        </div>
        <div className="form-row">
          <button
            type="button"
            disabled={sectionsBusy || excludedSections.length === 0}
            onClick={() => void saveSections(DEFAULT_REPORT_SECTIONS)}
          >
            Включить все разделы
          </button>
        </div>
        {excludedSections.length > 0 && (
          <p className="warn small">
            Исключённые разделы: {excludedSections.map((def) => def.title).join("; ")}.
          </p>
        )}
        {sectionsBusy && <p className="muted small">Сохранение состава отчёта…</p>}
        {sectionsError && <p className="warn small">{sectionsError}</p>}
      </details>
      <div className="report-actions no-print">
        <button className="primary" onClick={() => window.print()}>
          Печать / PDF (A4)
        </button>
        <button className="primary" disabled={pdfBusy} onClick={() => void savePdf()}>
          {pdfBusy ? "Формирование PDF…" : "Скачать PDF"}
        </button>
        <button className="primary" disabled={pdfaBusy} onClick={() => void savePdfA()}>
          {pdfaBusy ? "Формирование PDF/A…" : "PDF/A для экспертизы"}
        </button>
        <button onClick={saveDxf}>Скачать DXF (план и сети)</button>
        {onOpenJournal && (
          <button onClick={onOpenJournal}>
            Журнал проверок: ошибок {model.journalSummary.openErrorCount ?? model.journalSummary.errorCount}, предупреждений{" "}
            {model.journalSummary.openWarnCount ?? model.journalSummary.warnCount}
            {model.journalSummary.closedCount ? `, закрыто замечаний ${model.journalSummary.closedCount}` : ""}
          </button>
        )}
        <p className="muted">
          «Скачать PDF» формирует файл A4 со шрифтом, таблицами, графикой, штампом и подписями офлайн. «PDF/A для
          экспертизы» дополнительно включает XMP-метаданные, цветовой профиль sRGB (OutputIntent), подмножество
          встроенного шрифта, закладки по разделам и автоматическую проверку соответствия. «Печать / PDF» открывает
          системное окно печати.
        </p>
        <p className="muted small">
          Ограничения PDF/A для экспертизы: {PDF_A2B_LIMITATIONS.join(" ")}
        </p>
      </div>
      {pdfMessage && <p className={pdfError ? "warn" : "ok"}>{pdfMessage}</p>}
      {pdfaMessage && <p className={pdfaError ? "warn" : "ok"}>{pdfaMessage}</p>}
      {dxfMessage && <p className={dxfError ? "warn" : "ok"}>{dxfMessage}</p>}
      {pdfaValidation && (
        <details className="no-print" open={!pdfaValidation.conforms}>
          <summary>
            Проверка соответствия PDF/A-2b:{" "}
            {pdfaValidation.conforms
              ? `пройдено ${pdfaValidation.checks.length} из ${pdfaValidation.checks.length}`
              : `не пройдено ${pdfaValidation.checks.filter((c) => c.status === "fail").length} из ${pdfaValidation.checks.length}`}
          </summary>
          <ul className="checks">
            {pdfaValidation.checks.map((c) => (
              <li key={c.id} className={c.status === "fail" ? "check-warn" : ""}>
                <strong>{c.status === "ok" ? "✓" : "✗"} {c.title}:</strong> {c.detail}
              </li>
            ))}
          </ul>
        </details>
      )}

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
