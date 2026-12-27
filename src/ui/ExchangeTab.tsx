import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import type { RevisionRow } from "../db/db";
import { formatRu } from "../core/units";
import { buildDocx } from "../io/docx";
import { writeXlsx } from "../io/xlsxWrite";
import { exportProjectIfc } from "../io/ifc";
import { buildProjectDxf, dxfFileName, encodeDxfCp1251 } from "../io/dxf";
import { buildSpecDocBlocks, buildSpecSheets, buildWorkbookSheets } from "../domain/projectExport";
import { resolveDocForm, VOR_ACCESS_LEVELS, type ProjectDocForm, type VorAccessLevel } from "../domain/docForm";
import { buildProjectJournal, isJournalItemClosed } from "../domain/projectJournal";
import {
  applyJournalRemarkChanges,
  collectJournalAssignees,
  DEFAULT_JOURNAL_REMARK_FILTERS,
  isClosedJournalRemarkStatus,
  isJournalRemarkOverdue,
  journalLocalTodayIso,
  journalRemarkMatchesFilters,
  journalRemarkStatusLabel,
  readJournalTracking,
  type JournalRemarkEntry,
  type JournalRemarkFilters,
} from "../domain/journalTracking";
import { draftToFilterRemark, JournalFilterControls, JournalRemarkEditor, journalRemarkDraftsFromEntries, remarkDraftOf, type JournalRemarkDraft } from "./JournalRemarkControls";
import { excludedReportSections, resolveReportSections } from "../domain/reportSections";
import { buildReleaseArchive, buildReleaseArchivePlan } from "../io/releaseArchive";
import { updateProject } from "../domain/projectService";
import {
  BCF_DEFAULT_AUTHOR,
  journalTopicKey,
  readBcfSettings,
  type ProjectBcfComment,
  type ProjectBcfSettings,
} from "../domain/bcfSettings";
import { BCF_LIMITATIONS, exportProjectBcf } from "../io/bcf";
import {
  VOR_XML_SCHEMA_INFO,
  defaultVorXmlInput,
  formatVorSummary,
  prepareVorXmlExport,
  type VorSignatoryInput,
  type VorXmlInput,
} from "../domain/vorXml";
import { loadVorSchemaBundle, resolveVorSchemaVersion } from "../io/vorXsd";
import { md5Hex } from "../io/md5";
import { parseAcousticsCalc } from "../domain/acousticsData";
import { acousticSpectrumSvg, floorPlanSvg, floorPlanUnderlaySvg } from "../report/charts";
import { buildRevisionComparePdf, revisionComparePdfFileName } from "../report/revisionComparePdf";
import type { RevisionCompareSide } from "../domain/revisionCompare";
import { svgToPng } from "../report/svgToPng";
import {
  buildSnapshot,
  diffSnapshots,
  exportProjectJson,
  exportProjectZip,
  getMetrics,
  importSnapshot,
  listRevisions,
  parseProjectJson,
  parseProjectZip,
  parseRevisionContent,
  saveRevision,
  type EntityChanges,
  type RevisionContent,
  type SnapshotDiff,
} from "../domain/projectSnapshot";
import type { ProjectData } from "../domain/projectService";
import { buildProjectDocBlocks } from "../domain/reportDoc";
import { runSensitivity, type SensitivityRow } from "../domain/sensitivity";
import { buildSpecification, specToTable, vorToTable } from "../domain/specification";
import {
  buildMaterialStatement,
  hasMaterialStatementData,
  materialItemsTable,
  materialStatementNotes,
  materialSummaryTable,
  materialSystemsTable,
  materialThicknessTable,
} from "../domain/materials";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const ZIP_MIME = "application/zip";
const PDF_MIME = "application/pdf";

function fileSlug(name: string): string {
  const base = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "project";
}

function downloadBytes(fileName: string, bytes: Uint8Array, mime: string): void {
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

function downloadText(fileName: string, text: string, mime: string): void {
  downloadBytes(fileName, new TextEncoder().encode(text), mime);
}

function digitsForUnit(unit: string): number {
  if (unit === "кг/с") return 3;
  if (unit === "Па") return 1;
  if (unit === "кВт") return 2;
  if (unit === "шт.") return 0;
  return 0;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

type SubTab = "export" | "spec" | "revisions" | "transfer" | "sensitivity";

const SUB_TABS: { id: SubTab; label: string }[] = [
  { id: "export", label: "Экспорт" },
  { id: "spec", label: "Спецификация и ВОР" },
  { id: "revisions", label: "Ревизии" },
  { id: "transfer", label: "Обмен проектом" },
  { id: "sensitivity", label: "Чувствительность" },
];

export default function ExchangeTab({
  data,
  onImported,
  onChanged,
}: {
  data: ProjectData;
  onImported: (projectId: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [sub, setSub] = useState<SubTab>("export");
  return (
    <>
      <section className="card">
        <h2>Отчётность, спецификация и обмен</h2>
        <p className="muted small">
          Документы Word (.docx) и книги Excel (.xlsx) формируются прямо в браузере без внешних библиотек. PDF A4
          формируется собственным генератором офлайн кнопкой «Скачать PDF» на вкладке «Отчёт»; там же доступна печать
          браузера.
        </p>
        <div className="tabs">
          {SUB_TABS.map((t) => (
            <button key={t.id} className={sub === t.id ? "active" : ""} onClick={() => setSub(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </section>
      {sub === "export" && <ExportPanel data={data} onChanged={onChanged} />}
      {sub === "spec" && <SpecPanel data={data} onChanged={onChanged} />}
      {sub === "revisions" && <RevisionsPanel data={data} />}
      {sub === "transfer" && <TransferPanel data={data} onImported={onImported} />}
      {sub === "sensitivity" && <SensitivityPanel data={data} />}
    </>
  );
}

function ExportPanel({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slug = fileSlug(data.project.name);
  const [form, setForm] = useState<ProjectDocForm>(() => ({ ...resolveDocForm(data.project) }));
  const [savedForm, setSavedForm] = useState<string | null>(null);
  const journal = useMemo(() => buildProjectJournal(data), [data]);
  const archivePlan = useMemo(() => buildReleaseArchivePlan(data, { journal }), [data, journal]);
  const excludedReportDefs = useMemo(() => excludedReportSections(resolveReportSections(data.project)), [data.project]);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveMessage, setArchiveMessage] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const journalIssues = useMemo(
    () => journal.items.filter((item) => item.status === "error" || item.status === "warn"),
    [journal],
  );
  const [bcfMessage, setBcfMessage] = useState<string | null>(null);
  const [bcfError, setBcfError] = useState<string | null>(null);
  const [bcfAuthor, setBcfAuthor] = useState(() => readBcfSettings(data.project).author);
  const [bcfSettings, setBcfSettings] = useState<ProjectBcfSettings>(() => {
    const loaded = readBcfSettings(data.project);
    return { author: loaded.author, comments: loaded.comments };
  });
  const [bcfCommentDrafts, setBcfCommentDrafts] = useState<Record<string, string>>(() => {
    const drafts: Record<string, string> = {};
    for (const comment of readBcfSettings(data.project).comments) {
      if (comment.journalKey) drafts[comment.journalKey] = comment.text;
    }
    return drafts;
  });
  const [newBcfTitle, setNewBcfTitle] = useState("");
  const [newBcfText, setNewBcfText] = useState("");
  const standaloneBcfComments = (bcfSettings.comments ?? []).filter((c) => !c.journalKey);
  const [journalTracking, setJournalTracking] = useState<JournalRemarkEntry[]>(
    () => readJournalTracking(data.project).remarks,
  );
  const [journalRemarkDrafts, setJournalRemarkDrafts] = useState<Record<string, JournalRemarkDraft>>(() =>
    journalRemarkDraftsFromEntries(readJournalTracking(data.project).remarks),
  );
  const [journalFilters, setJournalFilters] = useState<JournalRemarkFilters>({ ...DEFAULT_JOURNAL_REMARK_FILTERS });
  const journalRemarkByKey = useMemo(
    () => new Map(journalTracking.map((r) => [r.journalKey, r])),
    [journalTracking],
  );
  const todayIso = journalLocalTodayIso();

  useEffect(() => {
    setForm({ ...resolveDocForm(data.project) });
  }, [data.project]);

  useEffect(() => {
    const loaded = readJournalTracking(data.project).remarks;
    setJournalTracking(loaded);
    setJournalRemarkDrafts(journalRemarkDraftsFromEntries(loaded));
  }, [data.project.id, data.project.journal]);

  const effectiveJournalDraft = (key: string, fallback?: JournalRemarkEntry): JournalRemarkDraft => {
    const draft = journalRemarkDrafts[key];
    if (draft) return draft;
    return remarkDraftOf(fallback ?? journalRemarkByKey.get(key));
  };

  const effectiveJournalFilterRemark = (key: string, fallback?: JournalRemarkEntry) => {
    const draft = journalRemarkDrafts[key];
    if (draft) return draftToFilterRemark(draft);
    return fallback ?? journalRemarkByKey.get(key);
  };

  const journalAssignees = collectJournalAssignees([
    ...journalTracking,
    ...Object.values(journalRemarkDrafts).map((d) => ({ assignee: d.assignee })),
  ]);
  const filteredJournalIssues = journalIssues.filter((item) =>
    journalRemarkMatchesFilters(
      effectiveJournalFilterRemark(journalTopicKey(item), item.remark),
      journalFilters,
      todayIso,
    ),
  );

  const saveForm = async () => {
    setError(null);
    try {
      await updateProject(data.project.id, {
        docForm: {
          ...form,
          organization: form.organization?.trim(),
          docCode: form.docCode?.trim(),
          stage: form.stage?.trim(),
          sheet: form.sheet?.trim(),
          totalSheets: form.totalSheets?.trim(),
          specHeaders: form.specHeaders?.map((h) => h.trim()),
          vorHeaders: form.vorHeaders?.map((h) => h.trim()),
        },
      });
      setSavedForm("Оформление документации сохранено в проекте.");
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const compileBcfSettings = (): ProjectBcfSettings => {
    const now = new Date().toISOString();
    const authorName = bcfAuthor.trim() || data.project.executor?.trim() || BCF_DEFAULT_AUTHOR;
    const existing = bcfSettings.comments ?? [];
    const existingByKey = new Map<string, ProjectBcfComment>();
    for (const comment of existing) {
      if (comment.journalKey) existingByKey.set(comment.journalKey, comment);
    }
    const issueKeys = new Set(journalIssues.map((item) => journalTopicKey(item)));
    const preserved = existing.filter((c) => !c.journalKey || !issueKeys.has(c.journalKey));
    const updated: ProjectBcfComment[] = [];
    for (const item of journalIssues) {
      const key = journalTopicKey(item);
      const text = (bcfCommentDrafts[key] ?? "").trim();
      if (text === "") continue;
      const prev = existingByKey.get(key);
      updated.push({
        id: prev?.id ?? crypto.randomUUID(),
        journalKey: key,
        text,
        author: authorName,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
      });
    }
    return { author: authorName, comments: [...preserved, ...updated] };
  };

  const compileJournalTracking = (): JournalRemarkEntry[] => {
    const now = new Date().toISOString();
    const changes = journalIssues.map((item) => {
      const key = journalTopicKey(item);
      const draft =
        journalRemarkDrafts[key] ?? remarkDraftOf(journalRemarkByKey.get(key) ?? item.remark);
      return {
        journalKey: key,
        status: draft.status,
        assignee: draft.assignee,
        dueDate: draft.dueDate,
      };
    });
    return applyJournalRemarkChanges(journalTracking, changes, now);
  };

  const saveBcfSettings = async () => {
    setBcfError(null);
    setBcfMessage(null);
    try {
      const settings = compileBcfSettings();
      const tracking = compileJournalTracking();
      await updateProject(data.project.id, { bcf: settings, journal: { remarks: tracking } });
      setBcfSettings(settings);
      setJournalTracking(tracking);
      setJournalRemarkDrafts(journalRemarkDraftsFromEntries(tracking));
      setBcfMessage("Автор, комментарии и отметки журнала BCF сохранены в проекте.");
      await onChanged();
    } catch (e) {
      setBcfError(errorText(e));
    }
  };

  const downloadBcf = async () => {
    setBcfError(null);
    setBcfMessage(null);
    try {
      const settings = compileBcfSettings();
      const tracking = compileJournalTracking();
      await updateProject(data.project.id, { bcf: settings, journal: { remarks: tracking } });
      setBcfSettings(settings);
      setJournalTracking(tracking);
      setJournalRemarkDrafts(journalRemarkDraftsFromEntries(tracking));
      const exportData: ProjectData = {
        ...data,
        project: { ...data.project, bcf: settings, journal: { remarks: tracking } },
      };
      const result = exportProjectBcf(exportData, { settings, now: new Date().toISOString() });
      downloadBytes(result.fileName, result.bytes, ZIP_MIME);
      setBcfMessage(
        result.topicCount === 0
          ? `Пакет BCF 2.1 сформирован: ${result.fileName}, но тем нет — в журнале нет ошибок и предупреждений, сохранённых комментариев тоже нет.`
          : `Пакет BCF 2.1 сформирован: ${result.fileName} (тем: ${result.topicCount}, комментариев: ${result.commentCount}, точек обзора: ${result.viewpointCount}).`,
      );
      if (onChanged) await onChanged();
    } catch (e) {
      setBcfError(errorText(e));
    }
  };

  const addStandaloneBcfComment = () => {
    const text = newBcfText.trim();
    if (text === "") {
      setBcfError("Введите текст своего замечания.");
      return;
    }
    const now = new Date().toISOString();
    const comment: ProjectBcfComment = {
      id: crypto.randomUUID(),
      title: newBcfTitle.trim() || "Замечание пользователя",
      text,
      author: bcfAuthor.trim() || data.project.executor?.trim() || BCF_DEFAULT_AUTHOR,
      createdAt: now,
    };
    setBcfSettings((prev) => ({ ...prev, comments: [...(prev.comments ?? []), comment] }));
    setNewBcfTitle("");
    setNewBcfText("");
    setBcfError(null);
    setBcfMessage("Замечание добавлено. Сохраните комментарии или скачайте BCF.");
  };

  const removeStandaloneBcfComment = (commentId: string) => {
    setBcfSettings((prev) => ({
      ...prev,
      comments: (prev.comments ?? []).filter((c) => c.id !== commentId),
    }));
  };

  const saveWord = async () => {
    setError(null);
    setMessage(null);
    try {
      const images: { png: Uint8Array; widthPx: number; heightPx: number; caption?: string }[] = [];
      const warnings: string[] = [];
      const addSvg = async (svg: string, caption: string) => {
        try {
          const png = await svgToPng(svg, 900);
          images.push({ ...png, caption });
        } catch (e) {
          warnings.push(`${caption}: ${errorText(e)}`);
        }
      };
      for (const row of data.acousticsCalcs) {
        const parsed = parseAcousticsCalc(row);
        if (parsed) await addSvg(acousticSpectrumSvg(parsed.result), `Октавный спектр — ${parsed.input.systemCode || "СП"} ${parsed.input.name || ""}`);
      }
      for (const f of data.floors) {
        const rooms = data.rooms.filter((r) => r.floorId === f.id);
        if (f.planImage) {
          await addSvg(
            floorPlanUnderlaySvg(f, rooms),
            `План этажа ${f.number} ${f.name ?? ""} — помещения на подложке`.trim(),
          );
        } else if (rooms.length > 0) {
          await addSvg(floorPlanSvg(f, rooms), `Условная схема помещений — этаж ${f.number}`);
        }
      }
      const bytes = buildDocx(buildProjectDocBlocks(data, { images }));
      const fileName = `ov-proekt-${slug}-report.docx`;
      downloadBytes(fileName, bytes, DOCX_MIME);
      setMessage(`Документ Word сформирован: ${fileName}${images.length > 0 ? ` (вставлено изображений: ${images.length})` : ""}${warnings.length > 0 ? `; замечания: ${warnings.join("; ")}` : ""}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saveExcel = () => {
    setError(null);
    setMessage(null);
    try {
      const bytes = writeXlsx(buildWorkbookSheets(data));
      const fileName = `ov-proekt-${slug}-report.xlsx`;
      downloadBytes(fileName, bytes, XLSX_MIME);
      setMessage(`Книга Excel сформирована: ${fileName}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saveDxf = () => {
    setError(null);
    setMessage(null);
    try {
      const dxf = buildProjectDxf(data);
      const fileName = dxfFileName(data.project.name);
      downloadBytes(fileName, encodeDxfCp1251(dxf), "application/dxf");
      const netCount = data.networks.filter((n) => n.sections.length > 0).length;
      const equipCount = data.floors.reduce((sum, f) => sum + (f.planEquipment?.length ?? 0), 0);
      setMessage(
        `DXF сформирован: ${fileName} (этажей: ${data.floors.length}, сетей: ${netCount}, оборудования на планах: ${equipCount}; ASCII R12, единицы — мм).`,
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  const downloadArchive = async () => {
    setArchiveBusy(true);
    setArchiveError(null);
    setArchiveMessage(null);
    try {
      const result = await buildReleaseArchive(data);
      downloadBytes(result.fileName, result.bytes, ZIP_MIME);
      const sizeKb = Math.max(1, Math.round(result.totalBytes / 1024));
      setArchiveMessage(
        `Архив выпуска сформирован: ${result.fileName} (файлов: ${result.fileCount}, ${sizeKb} КБ; размеры и SHA-256 записаны в manifest.json).${
          result.warnings.length > 0 ? ` Замечания: ${result.warnings.join(" ")}` : ""
        }`,
      );
    } catch (e) {
      setArchiveError(errorText(e));
    } finally {
      setArchiveBusy(false);
    }
  };

  return (
    <>
      <section className="card">
        <h2>Архив выпуска проекта</h2>
        <p className="muted small">
          Один ZIP-архив с текущими результатами выпуска: отчёт PDF и PDF/A-2b, отчёт Word и Excel, спецификация и ВОР
          (XLSX и XML), сохранённые акты (Word и Excel), модель IFC, чертёж DXF, резервная копия проекта JSON и
          manifest.json со списком файлов, размерами и контрольными суммами SHA-256. Все файлы формируются заново
          офлайн из текущего состояния проекта.
        </p>
        {excludedReportDefs.length > 0 && (
          <p className="warn small">
            Из отчётных файлов архива исключены разделы, отключённые в разделе «Отчёт»:{" "}
            {excludedReportDefs.map((def) => def.title).join("; ")}.
          </p>
        )}
        <p className={journal.ready ? "ok small" : "warn small"}>
          Комплектность по журналу проекта: {journal.releaseMessage} Пройдено проверок {journal.okCount}, предупреждений{" "}
          {journal.warnCount} (незакрытых {journal.openWarnCount}), ошибок {journal.errorCount} (незакрытых{" "}
          {journal.openErrorCount}), закрыто замечаний {journal.closedCount}.
          {!journal.ready && " Архив можно сформировать, но в manifest.json будет зафиксировано, что выпуск не готов."}
        </p>
        {journal.openErrorCount > 0 && (
          <details>
            <summary>Что осталось исправить ({journal.openErrorCount})</summary>
            <ul className="checks">
              {journal.items
                .filter((it) => it.status === "error" && !isJournalItemClosed(it))
                .map((it) => (
                  <li key={it.id} className="check-bad">
                    <span>✗</span> <strong>{it.groupTitle}</strong> — {it.title}: {it.message}
                  </li>
                ))}
            </ul>
          </details>
        )}
        {archivePlan.vorXml.formErrors.length > 0 && archivePlan.blockers.length === 0 && (
          <div>
            <p className="warn small">
              ВОР XML (схема {archivePlan.vorXml.version}) будет сформирован с замечаниями к реквизитам:{" "}
              {archivePlan.vorXml.formErrors.join(" ")}
            </p>
            <p className="muted small">
              Реквизиты ВОР заполняются на вкладке «Спецификация и ВОР» и сохраняются в проекте.
            </p>
          </div>
        )}
        {archivePlan.blockers.length > 0 && (
          <div>
            <p className="warn small">Сборка архива недоступна — устраните замечания:</p>
            <ul className="checks">
              {archivePlan.blockers.map((blocker, i) => (
                <li key={i} className="check-bad">
                  <span>✗</span> {blocker}
                </li>
              ))}
            </ul>
            <p className="muted small">
              Реквизиты ВОР заполняются на вкладке «Спецификация и ВОР» и сохраняются в проекте.
            </p>
          </div>
        )}
        <div className="form-row">
          <button className="primary" disabled={archiveBusy || !archivePlan.canBuild} onClick={() => void downloadArchive()}>
            {archiveBusy ? "Формирование архива…" : "Скачать архив выпуска"}
          </button>
        </div>
        {archiveMessage && <p className="ok">{archiveMessage}</p>}
        {archiveError && <p className="warn">{archiveError}</p>}
        <h3>Состав архива</h3>
        <ul className="checks">
          {archivePlan.items.map((item) => (
            <li
              key={item.id}
              className={item.status === "ready" ? "check-ok" : item.status === "warning" ? "check-warn" : "check-bad"}
            >
              <span>{item.status === "ready" ? "✓" : item.status === "warning" ? "!" : "✗"}</span>{" "}
              <strong>{item.groupTitle}:</strong> {item.title} — <code>{item.path}</code>
              {item.note && <div className="muted small">{item.note}</div>}
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Экспорт отчёта</h2>
      <p className="muted small">
        Word содержит полный отчёт по разделам (воздухообмен, нагрузки, обработка воздуха, сети, дымоудаление, подпор,
        кондиционирование, подбор оборудования, допущения, нормативы). Excel — книгу с листами по разделам, включая
        спецификацию и ВОР.
      </p>
      <div className="form-row">
        <button className="primary" onClick={() => void saveWord()}>
          Скачать отчёт Word (.docx)
        </button>
        <button className="primary" onClick={saveExcel}>
          Скачать книгу Excel (.xlsx)
        </button>
        <button
          onClick={() => {
            try {
              const ifc = exportProjectIfc({
                projectName: data.project.name,
                buildingName: data.building.name,
                floors: data.floors,
                rooms: data.rooms,
                networks: data.networks,
              });
              const fileName = `ov-proekt-${slug}-model.ifc`;
              downloadText(fileName, ifc, "application/x-step;charset=utf-8");
              const sections = data.networks.reduce((sum, n) => sum + n.sections.length, 0);
              const fittings = data.networks.reduce((sum, n) => sum + n.sections.reduce((s, sec) => s + sec.fittings.length, 0), 0);
              const placed = data.floors.reduce((sum, f) => sum + (f.planEquipment?.length ?? 0), 0);
              setMessage(
                `Файл IFC сформирован: ${fileName} (помещений: ${data.rooms.length}, сетей: ${data.networks.length}, участков: ${sections}, фасонных частей: ${fittings}, оборудования на планах: ${placed}).`,
              );
            } catch (e) {
              setError(errorText(e));
            }
          }}
        >
          Скачать IFC (модель)
        </button>
        <button onClick={saveDxf}>Скачать DXF (план и сети)</button>
      </div>
      {message && <p className="ok">{message}</p>}
      {error && <p className="warn">{error}</p>}

      <h3>Замечания BCF 2.1</h3>
      <p className="muted small">
        Выгрузка замечаний в открытый формат BCF 2.1 (ZIP). Темы формируются из ошибок и предупреждений журнала проверок и
        сохранённых пользователем комментариев; точки обзора привязываются к GUID помещений, систем и элементов
        собственного IFC-экспорта. Если в проекте есть план этажа и координаты оборудования (при заданном масштабе),
        камера точки обзора устанавливается по этим координатам.
      </p>
      <div className="form-row">
        <label>
          Автор замечаний
          <input
            value={bcfAuthor}
            onChange={(e) => setBcfAuthor(e.target.value)}
            placeholder={BCF_DEFAULT_AUTHOR}
          />
        </label>
        <button onClick={() => void saveBcfSettings()}>Сохранить комментарии и отметки</button>
        <button className="primary" onClick={() => void downloadBcf()}>
          Скачать BCF (.bcf)
        </button>
      </div>
      {bcfMessage && <p className="ok">{bcfMessage}</p>}
      {bcfError && <p className="warn">{bcfError}</p>}
      <p className="muted small">
        Тем из журнала: {journalIssues.length} (ошибок: {journalIssues.filter((i) => i.status === "error").length},
        предупреждений: {journalIssues.filter((i) => i.status === "warn").length}; закрыто замечаний:{" "}
        {journal.closedCount}); своих замечаний: {standaloneBcfComments.length}. Статус темы BCF соответствует отметке
        журнала (Open / Active / Closed), ответственный и срок выгружаются в тему, отметка — в комментарий с датой;
        ошибки получают приоритет High, предупреждения — Medium; автор и дата прикладываются к темам и комментариям.
      </p>

      <details className="bcf-journal-comments" open={journalIssues.length > 0 && journalIssues.length <= 10}>
        <summary>
          Замечания журнала, отметки и комментарии ({filteredJournalIssues.length} из {journalIssues.length})
        </summary>
        {journalIssues.length === 0 ? (
          <p className="muted small">
            В журнале нет ошибок и предупреждений — темы BCF будут сформированы только из сохранённых пользователем
            комментариев.
          </p>
        ) : (
          <>
            <JournalFilterControls
              filters={journalFilters}
              onChange={setJournalFilters}
              assignees={journalAssignees}
              shown={filteredJournalIssues.length}
              total={journalIssues.length}
            />
            {filteredJournalIssues.length === 0 ? (
              <p className="muted small">Нет замечаний по выбранным фильтрам.</p>
            ) : (
              <div className="bcf-comment-list">
                {filteredJournalIssues.map((item) => {
                  const key = journalTopicKey(item);
                  const draft = effectiveJournalDraft(key, item.remark);
                  const effectiveRemark = draftToFilterRemark(draft);
                  const closed = isClosedJournalRemarkStatus(effectiveRemark?.status);
                  const overdue = isJournalRemarkOverdue(effectiveRemark, todayIso);
                  return (
                    <div key={`${key}-${item.id}`} className="bcf-comment-item">
                      <span>
                        <strong>{item.groupTitle}</strong> — {item.title}{" "}
                        <span className={item.status === "error" ? "badge-check" : "badge-demo"}>
                          {item.status === "error" ? "ошибка" : "предупреждение"}
                        </span>
                      </span>
                      <span className="muted small">{item.message}</span>
                      {effectiveRemark && (
                        <div className="journal-remark-badges">
                          <span className={`journal-remark-badge${closed ? " closed" : ""}`}>
                            Отметка: {journalRemarkStatusLabel(effectiveRemark.status)}
                          </span>
                          {effectiveRemark.assignee && (
                            <span className="journal-remark-badge">Ответственный: {effectiveRemark.assignee}</span>
                          )}
                          {effectiveRemark.dueDate && (
                            <span className={`journal-remark-badge${overdue ? " overdue" : ""}`}>
                              Срок: {effectiveRemark.dueDate}
                              {overdue ? " (просрочено)" : ""}
                            </span>
                          )}
                        </div>
                      )}
                      <JournalRemarkEditor
                        draft={draft}
                        onChange={(next) =>
                          setJournalRemarkDrafts((prev) => ({ ...prev, [key]: next }))
                        }
                      />
                      <textarea
                        rows={2}
                        value={bcfCommentDrafts[key] ?? ""}
                        onChange={(e) => setBcfCommentDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder="Ваш комментарий к замечанию (необязательно)"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </details>

      <h4>Свои замечания</h4>
      <div className="form-col bcf-new-comment">
        <label>
          Заголовок
          <input
            value={newBcfTitle}
            onChange={(e) => setNewBcfTitle(e.target.value)}
            placeholder="например, Проверить расстановку решёток"
          />
        </label>
        <label>
          Текст замечания
          <textarea
            rows={2}
            value={newBcfText}
            onChange={(e) => setNewBcfText(e.target.value)}
            placeholder="Опишите замечание; можно указать номер помещения, систему или марку оборудования для привязки точки обзора"
          />
        </label>
        <div className="form-row">
          <button onClick={addStandaloneBcfComment}>Добавить замечание</button>
        </div>
      </div>
      {standaloneBcfComments.length > 0 && (
        <ul className="project-list bcf-saved-comments">
          {standaloneBcfComments.map((comment) => (
            <li key={comment.id}>
              <strong>{comment.title || "Замечание пользователя"}</strong>{" "}
              <span className="muted small">
                {comment.author ?? bcfAuthor} · {new Date(comment.createdAt).toLocaleString("ru-RU")}
              </span>
              <div>{comment.text}</div>
              <button className="link" onClick={() => removeStandaloneBcfComment(comment.id)}>
                Удалить
              </button>
            </li>
          ))}
        </ul>
      )}
      <details className="muted small">
        <summary>Ограничения обмена с Revit/ARCHICAD</summary>
        <ul className="issues">
          {BCF_LIMITATIONS.map((limitation, i) => (
            <li key={i}>{limitation}</li>
          ))}
        </ul>
      </details>

      <h3>Комплектность выпуска</h3>
      <p className="muted small">
        Готовность к выпуску:{" "}
        {journal.ready
          ? journal.openWarnCount > 0
            ? "разделы заполнены, есть замечания"
            : "обязательные разделы заполнены"
          : "выпуск не готов — есть ошибки"}{" "}
        · пройдено проверок {journal.okCount}, предупреждений {journal.warnCount} (незакрытых {journal.openWarnCount}), ошибок{" "}
        {journal.errorCount} (незакрытых {journal.openErrorCount}), закрыто замечаний {journal.closedCount}.
      </p>
      {journal.openErrorCount > 0 ? (
        <>
          <p className="warn small">Что осталось исправить:</p>
          <ul className="checks">
            {journal.items
              .filter((it) => it.status === "error" && !isJournalItemClosed(it))
              .map((it) => (
                <li key={it.id} className="check-bad">
                  <span>✗</span> <strong>{it.groupTitle}</strong> — {it.title}: {it.message}
                </li>
              ))}
          </ul>
        </>
      ) : (
        <p className="ok small">
          Незакрытых ошибок нет — выпуск готов{journal.openWarnCount > 0 ? " с замечаниями" : ""}
          {journal.closedCount > 0 ? `; закрыто замечаний: ${journal.closedCount}` : ""}; полный список проверок — в
          «Журнале проверок».
        </p>
      )}

      <h3>Оформление документации</h3>
      <p className="muted small">
        Титул, штамп, подписи и формы спецификации/ВОР сохраняются в проекте и используются в отчёте, Word, PDF,
        спецификации и актах. PDF/A-2b для экспертизы формируется отдельной командой на вкладке «Отчёт» (встроенный
        шрифт с подмножеством символов, XMP, ICC-профиль sRGB, закладки, штамп и подписи).
      </p>
      <div className="form-row">
        <label>
          Организация
          <input value={form.organization ?? ""} onChange={(e) => setForm((f) => ({ ...f, organization: e.target.value }))} />
        </label>
        <label>
          Шифр проекта
          <input value={form.docCode ?? ""} onChange={(e) => setForm((f) => ({ ...f, docCode: e.target.value }))} placeholder="ОВ-2026-001" />
        </label>
        <label>
          Стадия
          <input value={form.stage ?? ""} onChange={(e) => setForm((f) => ({ ...f, stage: e.target.value }))} placeholder="П / Р" />
        </label>
        <label>
          Лист
          <input value={form.sheet ?? ""} onChange={(e) => setForm((f) => ({ ...f, sheet: e.target.value }))} />
        </label>
        <label>
          Листов
          <input value={form.totalSheets ?? ""} onChange={(e) => setForm((f) => ({ ...f, totalSheets: e.target.value }))} />
        </label>
      </div>
      <div className="form-row">
        <label>
          Название формы спецификации
          <input value={form.specFormName ?? ""} onChange={(e) => setForm((f) => ({ ...f, specFormName: e.target.value }))} />
        </label>
        <label>
          Название формы ВОР
          <input value={form.vorFormName ?? ""} onChange={(e) => setForm((f) => ({ ...f, vorFormName: e.target.value }))} />
        </label>
      </div>
      <div className="form-row">
        <label>
          Заголовки колонок спецификации (через ;)
          <input
            value={(form.specHeaders ?? []).join("; ")}
            onChange={(e) => setForm((f) => ({ ...f, specHeaders: e.target.value.split(";").map((h) => h.trim()) }))}
          />
        </label>
        <label>
          Заголовки колонок ВОР (через ;)
          <input
            value={(form.vorHeaders ?? []).join("; ")}
            onChange={(e) => setForm((f) => ({ ...f, vorHeaders: e.target.value.split(";").map((h) => h.trim()) }))}
          />
        </label>
      </div>
      <div className="form-row">
        {(form.signatories ?? []).map((s, i) => (
          <label key={i}>
            {s.role}
            <input
              value={s.name}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  signatories: (f.signatories ?? []).map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)),
                }))
              }
              placeholder="Ф. И. О."
            />
          </label>
        ))}
        <button className="primary" onClick={() => void saveForm()}>
          Сохранить оформление
        </button>
      </div>
      {savedForm && <p className="ok">{savedForm}</p>}
      {error && <p className="warn">{error}</p>}
      <h3>PDF</h3>
      <p className="muted">
        PDF A4 формируется собственным генератором офлайн: откройте вкладку «Отчёт» и нажмите «Скачать PDF» — файл
        содержит титул, содержание с номерами страниц, таблицы, векторные графики, изображения планов, колонтитулы и
        номера страниц (шрифт DejaVu Sans встроен в файл). Дополнительно доступна печать браузера «Печать / PDF (A4)».
      </p>
      </section>
    </>
  );
}

function DataTable({ rows, basisColumns = [] }: { rows: (string | number)[][]; basisColumns?: number[] }) {
  if (rows.length <= 1) return null;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {(rows[0] ?? []).map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(1).map((row, ri) => (
            <tr key={ri}>
              {row.map((c, ci) => (
                <td key={ci} className={basisColumns.includes(ci) ? "basis" : ""}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SpecPanel({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const spec = useMemo(() => buildSpecification(data), [data]);
  const specTable = useMemo(() => specToTable(spec.items), [spec]);
  const vorTable = useMemo(() => vorToTable(spec.vor), [spec]);
  const material = useMemo(() => {
    const statement = buildMaterialStatement(data, spec);
    return {
      statement,
      hasData: hasMaterialStatementData(statement),
      summary: materialSummaryTable(statement),
      thickness: materialThicknessTable(statement),
      systems: materialSystemsTable(statement),
      items: materialItemsTable(statement),
      notes: materialStatementNotes(statement),
    };
  }, [data, spec]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slug = fileSlug(data.project.name);
  const [vorForm, setVorForm] = useState<VorXmlInput>(() => defaultVorXmlInput(data));
  const [vorMessage, setVorMessage] = useState<string | null>(null);
  const [vorError, setVorError] = useState<string | null>(null);
  const [vorErrors, setVorErrors] = useState<string[]>([]);
  const [vorBusy, setVorBusy] = useState(false);
  const activeVersion = resolveVorSchemaVersion();
  const activeSchemaFile =
    activeVersion === "5.01" ? VOR_XML_SCHEMA_INFO.fileName501 : VOR_XML_SCHEMA_INFO.fileName;

  useEffect(() => {
    setVorForm(defaultVorXmlInput(data));
  }, [data.project]);

  const setVorSignatory = (which: "composer" | "verifier", patch: Partial<VorSignatoryInput>) => {
    setVorForm((f) => ({ ...f, [which]: { ...f[which], ...patch } }));
  };

  const onBaseFilePicked = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        const md5 = md5Hex(new Uint8Array(reader.result));
        setVorForm((f) => ({ ...f, baseFile: file.name, baseFileMd5: md5 }));
        setVorMessage(`Файл обоснований выбран: ${file.name}; MD5 ${md5}.`);
        setVorError(null);
      }
    };
    reader.onerror = () => setVorError("Не удалось прочитать файл обоснований.");
    reader.readAsArrayBuffer(file);
  };

  const saveVorForm = async () => {
    setVorError(null);
    setVorMessage(null);
    setVorErrors([]);
    try {
      const cur = resolveDocForm(data.project);
      const signs = cur.signatories.map((s) => ({ ...s }));
      const applySign = (role: string, re: RegExp, val: VorSignatoryInput) => {
        let idx = signs.findIndex((s) => re.test(s.role));
        if (idx < 0) idx = signs.findIndex((s) => s.role === role);
        if (idx < 0) signs.push({ role, name: val.name.trim(), position: val.position.trim() });
        else signs[idx] = { ...signs[idx]!, name: val.name.trim(), position: val.position.trim() };
      };
      applySign("Разработал", /разраб|состав/i, vorForm.composer);
      applySign("Проверил", /провер/i, vorForm.verifier);
      await updateProject(data.project.id, {
        docForm: {
          ...(data.project.docForm ?? {}),
          organization: vorForm.organization.trim(),
          docCode: vorForm.number.trim(),
          objectName: vorForm.objectName.trim(),
          vorConstructionSite: vorForm.constructionSite.trim(),
          vorReason: vorForm.reason.trim(),
          vorBaseFile: vorForm.baseFile.trim(),
          vorBaseFileMd5: vorForm.baseFileMd5.trim(),
          vorBasePages: vorForm.pages.trim(),
          vorAccessLevel: vorForm.accessLevel,
          signatories: signs,
        },
      });
      setVorMessage("Реквизиты ВОР сохранены в проекте.");
      await onChanged();
    } catch (e) {
      setVorError(errorText(e));
    }
  };

  const exportVorXml = async () => {
    setVorBusy(true);
    setVorError(null);
    setVorMessage(null);
    setVorErrors([]);
    try {
      const bundle = await loadVorSchemaBundle(activeVersion);
      const outcome = prepareVorXmlExport(data, vorForm, bundle);
      if (!outcome.ok || !outcome.result) {
        setVorErrors(outcome.errors.length > 0 ? outcome.errors : ["Не удалось сформировать файл ВОР."]);
        setVorError("Выгрузка ВОР не сформирована — исправьте замечания ниже.");
        return;
      }
      downloadText(outcome.result.fileName, outcome.result.xml, "application/xml;charset=utf-8");
      setVorMessage(
        `Файл ВОР сформирован и проверен по XSD ${bundle.fileName} (версия ${bundle.version}): ${outcome.result.fileName}. ${formatVorSummary(outcome.result)}`,
      );
    } catch (e) {
      setVorError(`Не удалось сформировать XML ВОР: ${errorText(e)}`);
    } finally {
      setVorBusy(false);
    }
  };

  const saveWord = () => {
    setError(null);
    setMessage(null);
    try {
      const bytes = buildDocx(buildSpecDocBlocks(data));
      const fileName = `ov-proekt-${slug}-spec.docx`;
      downloadBytes(fileName, bytes, DOCX_MIME);
      setMessage(`Документ Word сформирован: ${fileName}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saveExcel = () => {
    setError(null);
    setMessage(null);
    try {
      const bytes = writeXlsx(buildSpecSheets(spec, material.statement));
      const fileName = `ov-proekt-${slug}-spec.xlsx`;
      downloadBytes(fileName, bytes, XLSX_MIME);
      setMessage(`Книга Excel сформирована: ${fileName}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <section className="card">
        <h2>Спецификация оборудования и ведомость объёмов работ</h2>
        <p className="muted small">
          Спецификация собирается из сохранённых подборов оборудования, расчётов дымоудаления и подпора, а также из сетей
          воздуховодов проекта. Позиции из демонстрационного каталога помечены «демо».
        </p>
        <div className="form-row">
          <button className="primary" onClick={saveWord}>
            Скачать Word (.docx)
          </button>
          <button className="primary" onClick={saveExcel}>
            Скачать Excel (.xlsx)
          </button>
        </div>
        {message && <p className="ok">{message}</p>}
        {error && <p className="warn">{error}</p>}
        <ul className="issues">
          {spec.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h3>Спецификация оборудования</h3>
        {spec.items.length === 0 ? (
          <p className="muted">
            Позиции не сформированы: выполните подборы оборудования и создайте сети воздуховодов.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {(specTable[0] ?? []).map((h, i) => (
                    <th key={i}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {specTable.slice(1).map((row, ri) => (
                  <tr key={ri}>
                    {row.map((c, ci) => (
                      <td key={ci} className={ci === 1 || ci === 6 ? "basis" : ""}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h3>Ведомость объёмов работ</h3>
        {spec.vor.length === 0 ? (
          <p className="muted">Работы не определены — нет позиций спецификации.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {(vorTable[0] ?? []).map((h, i) => (
                    <th key={i}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {vorTable.slice(1).map((row, ri) => (
                  <tr key={ri}>
                    {row.map((c, ci) => (
                      <td key={ci} className={ci === 0 ? "basis" : ""}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h3>Сводная ведомость материалов</h3>
        <p className="muted small">
          Формируется из текущей спецификации и рассчитанных сетей воздуховодов проекта. Оценочные массы помечены «оценка»,
          позиции из демонстрационного каталога — «демо».
        </p>
        {!material.hasData ? (
          <p className="muted">
            Данных для ведомости материалов пока нет: выполните подборы оборудования и создайте сети воздуховодов.
          </p>
        ) : (
          <>
            <h4>Сводные показатели по категориям материалов</h4>
            <DataTable rows={material.summary} basisColumns={[0]} />
            <h4>Площадь и масса воздуховодов по толщине стали</h4>
            <DataTable rows={material.thickness} basisColumns={[0]} />
            <h4>Суммарные показатели по системам</h4>
            <DataTable rows={material.systems} basisColumns={[0]} />
            <h4>Детализация ведомости материалов по позициям</h4>
            <DataTable rows={material.items} basisColumns={[2]} />
            <ul className="issues">
              {material.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card">
        <h3>Выгрузка ВОР в XML (схема Минстроя)</h3>
        <p className="muted small">
          Сейчас действует схема {activeSchemaFile} (версия {activeVersion}); {VOR_XML_SCHEMA_INFO.nextVersionNote}{" "}
          Переключение версий выполняется автоматически по дате. Файл формируется с расширением .gge в кодировке UTF-8
          и перед скачиванием проверяется по встроенной XSD; обязательные реквизиты проверяются отдельно. В схемах 3.01 и
          5.01 отдельного элемента организации нет — организация сохраняется в реквизитах проекта и проверяется перед
          выгрузкой; подписанты указываются в Composer и Verifier (для 5.01 — ФИО не менее чем из двух слов: фамилия и
          имя). Для схемы 5.01 обязательна контрольная сумма MD5 файла обоснований (fileCheckSum) — можно выбрать файл,
          чтобы заполнить имя и MD5 автоматически.
        </p>
        <div className="form-row">
          <label>
            Организация
            <input
              value={vorForm.organization}
              onChange={(e) => setVorForm((f) => ({ ...f, organization: e.target.value }))}
            />
          </label>
          <label>
            Наименование стройки (ConstructionSite)
            <input
              value={vorForm.constructionSite}
              onChange={(e) => setVorForm((f) => ({ ...f, constructionSite: e.target.value }))}
            />
          </label>
          <label>
            Наименование объекта (ObjectName)
            <input
              value={vorForm.objectName}
              onChange={(e) => setVorForm((f) => ({ ...f, objectName: e.target.value }))}
            />
          </label>
        </div>
        <div className="form-row">
          <label>
            Номер ВОР (Num, необязательно)
            <input value={vorForm.number} onChange={(e) => setVorForm((f) => ({ ...f, number: e.target.value }))} />
          </label>
          <label>
            Основание — раздел ПД (Reason)
            <input value={vorForm.reason} onChange={(e) => setVorForm((f) => ({ ...f, reason: e.target.value }))} />
          </label>
        </div>
        <div className="form-row">
          <label>
            Файл обоснований (FileName, имя с расширением)
            <input
              value={vorForm.baseFile}
              onChange={(e) => setVorForm((f) => ({ ...f, baseFile: e.target.value }))}
              placeholder="report.pdf"
            />
          </label>
          <label>
            Страницы обоснований (PageNumber, через пробел)
            <input
              value={vorForm.pages}
              onChange={(e) => setVorForm((f) => ({ ...f, pages: e.target.value }))}
              placeholder="1"
            />
          </label>
          <label>
            Уровень доступа (AccessLevel)
            <select
              value={vorForm.accessLevel}
              onChange={(e) => setVorForm((f) => ({ ...f, accessLevel: e.target.value as VorAccessLevel | "" }))}
            >
              <option value="">не указывать</option>
              {VOR_ACCESS_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-row">
          <label>
            MD5 файла обоснований (fileCheckSum, для схемы 5.01)
            <input
              value={vorForm.baseFileMd5}
              onChange={(e) => setVorForm((f) => ({ ...f, baseFileMd5: e.target.value }))}
              placeholder="32 шестнадцатеричных символа"
            />
          </label>
          <label>
            Выбрать файл обоснований (заполнить имя и MD5)
            <input
              type="file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                onBaseFilePicked(file);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <div className="form-row">
          <label>
            Составитель: ФИО (Composer)
            <input
              value={vorForm.composer.name}
              onChange={(e) => setVorSignatory("composer", { name: e.target.value })}
              placeholder="Ф. И. О."
            />
          </label>
          <label>
            Составитель: должность
            <input
              value={vorForm.composer.position}
              onChange={(e) => setVorSignatory("composer", { position: e.target.value })}
              placeholder="Должность"
            />
          </label>
          <label>
            Проверяющий: ФИО (Verifier)
            <input
              value={vorForm.verifier.name}
              onChange={(e) => setVorSignatory("verifier", { name: e.target.value })}
              placeholder="Ф. И. О."
            />
          </label>
          <label>
            Проверяющий: должность
            <input
              value={vorForm.verifier.position}
              onChange={(e) => setVorSignatory("verifier", { position: e.target.value })}
              placeholder="Должность"
            />
          </label>
        </div>
        <div className="form-row">
          <button onClick={() => void saveVorForm()}>Сохранить реквизиты ВОР</button>
          <button className="primary" disabled={vorBusy} onClick={() => void exportVorXml()}>
            {vorBusy ? "Формирование XML…" : "Скачать ВОР XML (.gge)"}
          </button>
        </div>
        {vorMessage && <p className="ok">{vorMessage}</p>}
        {vorError && <p className="warn">{vorError}</p>}
        {vorErrors.length > 0 && (
          <ul className="issues">
            {vorErrors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function EntityChangeLists({ title, changes }: { title: string; changes: EntityChanges }) {
  const total = changes.added.length + changes.removed.length + changes.changed.length;
  if (total === 0) return null;
  return (
    <div>
      <h3>{title}</h3>
      {changes.added.length > 0 && (
        <>
          <p className="ok">Добавлено ({changes.added.length}):</p>
          <ul className="issues">
            {changes.added.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </>
      )}
      {changes.removed.length > 0 && (
        <>
          <p className="warn">Удалено ({changes.removed.length}):</p>
          <ul className="issues">
            {changes.removed.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </>
      )}
      {changes.changed.length > 0 && (
        <>
          <p className="muted">Изменено ({changes.changed.length}):</p>
          <ul className="issues">
            {changes.changed.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function DiffView({ diff }: { diff: SnapshotDiff }) {
  if (!diff.hasChanges) {
    return <p className="ok">Изменений между выбранными состояниями не найдено.</p>;
  }
  return (
    <div>
      {diff.metrics.length > 0 && (
        <>
          <h3>Изменение сводных показателей</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Показатель</th>
                  <th>Было</th>
                  <th>Стало</th>
                  <th>Изменение</th>
                  <th>Δ, %</th>
                </tr>
              </thead>
              <tbody>
                {diff.metrics.map((m) => {
                  const digits = digitsForUnit(m.unit);
                  return (
                    <tr key={m.key}>
                      <td>{m.label}</td>
                      <td>
                        {formatRu(m.before, digits)} {m.unit}
                      </td>
                      <td>
                        {formatRu(m.after, digits)} {m.unit}
                      </td>
                      <td>
                        {m.delta > 0 ? "+" : ""}
                        {formatRu(m.delta, digits)} {m.unit}
                      </td>
                      <td>{m.deltaPct === null ? "—" : `${m.deltaPct > 0 ? "+" : ""}${formatRu(m.deltaPct, 1)} %`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <EntityChangeLists
        title="Помещения"
        changes={{ added: diff.rooms.added, removed: diff.rooms.removed, changed: diff.rooms.changed }}
      />
      {diff.rooms.details.length > 0 && (
        <div>
          <h3>Изменения по помещениям</h3>
          {diff.rooms.details.map((d) => (
            <div key={d.roomId}>
              <p>
                <strong>{d.label}</strong>
              </p>
              <ul className="issues">
                {d.changes.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <EntityChangeLists title="Сети воздуховодов" changes={diff.networks} />
      <EntityChangeLists title="Сохранённые подборы" changes={diff.selections} />
      <EntityChangeLists title="Расчёты дымоудаления" changes={diff.smokeCalcs} />
      <EntityChangeLists title="Расчёты подпора" changes={diff.pressCalcs} />
      <EntityChangeLists title="Акустические расчёты" changes={diff.acousticsCalcs} />
      <EntityChangeLists title="Проверки естественной вентиляции" changes={diff.naturalCalcs} />
      <EntityChangeLists title="Гидравлические расчёты" changes={diff.hydraulicsCalcs} />
    </div>
  );
}

function RevisionsPanel({ data }: { data: ProjectData }) {
  const [revisions, setRevisions] = useState<RevisionRow[]>([]);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [compareA, setCompareA] = useState("current");
  const [compareB, setCompareB] = useState("current");
  const [diff, setDiff] = useState<SnapshotDiff | null>(null);
  const [compareNote, setCompareNote] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfMessage, setPdfMessage] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const projectId = data.project.id;
  const refresh = useCallback(async () => {
    const list = await listRevisions(projectId);
    setRevisions(list);
    return list;
  }, [projectId]);

  useEffect(() => {
    let alive = true;
    void listRevisions(projectId).then((list) => {
      if (!alive) return;
      setRevisions(list);
      const first = list[0];
      setCompareA((prev) => (prev === "current" && first ? first.id : prev));
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const save = async () => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const row = await saveRevision(projectId, data, comment);
      await refresh();
      setComment("");
      setMessage(`Ревизия №${row.number} сохранена. SHA-256: ${row.inputHash}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const sideLabel = (value: string): string => {
    if (value === "current") return "текущее состояние";
    const row = revisions.find((r) => r.id === value);
    return row ? `ревизия №${row.number}` : "—";
  };

  const resolveSide = (value: string): RevisionContent | null => {
    if (value === "current") return { snapshot: buildSnapshot(data), metrics: getMetrics(data) };
    const row = revisions.find((r) => r.id === value);
    return row ? parseRevisionContent(row) : null;
  };

  const describeSide = (value: string): RevisionCompareSide | null => {
    if (value === "current") {
      return {
        label: "Текущее состояние",
        date: new Date().toLocaleString("ru-RU"),
        comment: "Текущее состояние проекта",
      };
    }
    const row = revisions.find((r) => r.id === value);
    if (!row) return null;
    return {
      label: `Ревизия №${row.number}`,
      date: new Date(row.createdAt).toLocaleString("ru-RU"),
      comment: row.comment,
      hash: row.inputHash,
    };
  };

  const prepareComparison = (): { diff: SnapshotDiff; note: string } | { error: string } => {
    if (compareA === compareB) return { error: "Выберите два разных состояния для сравнения." };
    const a = resolveSide(compareA);
    const b = resolveSide(compareB);
    if (!a || !b) return { error: "Не удалось прочитать выбранную ревизию." };
    return {
      diff: diffSnapshots(a.snapshot, b.snapshot, a.metrics, b.metrics),
      note: `Сравнение: A — ${sideLabel(compareA)}; B — ${sideLabel(compareB)}.`,
    };
  };

  const compare = () => {
    setError(null);
    setPdfMessage(null);
    setPdfError(null);
    const res = prepareComparison();
    if ("error" in res) {
      setDiff(null);
      setCompareNote(null);
      setError(res.error);
      return;
    }
    setDiff(res.diff);
    setCompareNote(res.note);
  };

  const saveComparePdf = async () => {
    setPdfMessage(null);
    setPdfError(null);
    const res = prepareComparison();
    if ("error" in res) {
      setPdfError(res.error);
      return;
    }
    setDiff(res.diff);
    setCompareNote(res.note);
    const sideA = describeSide(compareA);
    const sideB = describeSide(compareB);
    if (!sideA || !sideB) {
      setPdfError("Не удалось определить параметры выбранных ревизий.");
      return;
    }
    setPdfBusy(true);
    try {
      const form = resolveDocForm(data.project);
      const bytes = await buildRevisionComparePdf({
        projectName: data.project.name,
        objectName: form.objectName || data.project.name,
        organization: form.organization || "ОВ-Проект",
        docCode: form.docCode,
        stage: form.stage,
        sheet: form.sheet,
        totalSheets: form.totalSheets,
        sideA,
        sideB,
        diff: res.diff,
      });
      const fileName = revisionComparePdfFileName(data.project.name);
      downloadBytes(fileName, bytes, PDF_MIME);
      setPdfMessage(`Сравнение PDF сформировано: ${fileName} (${Math.max(1, Math.round(bytes.byteLength / 1024))} КБ).`);
    } catch (e) {
      setPdfError(`Не удалось сформировать сравнение PDF: ${errorText(e)}`);
    } finally {
      setPdfBusy(false);
    }
  };

  const options = (value: string) => (
    <>
      <option value="current">Текущее состояние</option>
      {revisions.map((r) => (
        <option key={r.id} value={r.id}>
          Ревизия №{r.number} от {new Date(r.createdAt).toLocaleString("ru-RU")}
        </option>
      ))}
      {revisions.every((r) => r.id !== value) && value !== "current" && <option value={value}>Ревизия</option>}
    </>
  );

  return (
    <>
      <section className="card">
        <h2>Ревизии проекта</h2>
        <p className="muted small">
          Ревизия — снимок проекта с контрольной суммой SHA-256 канонического JSON. По ревизиям можно сравнить
          показатели и состав помещений, сетей, подборов и расчётов.
        </p>
        <div className="form-row">
          <label>
            Комментарий к ревизии
            <input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Например: после изменения теплоизоляции"
            />
          </label>
          <button className="primary" disabled={busy} onClick={() => void save()}>
            Сохранить ревизию
          </button>
        </div>
        {message && <p className="ok">{message}</p>}
        {error && <p className="warn">{error}</p>}
        {revisions.length === 0 ? (
          <p className="muted">Ревизий пока нет — сохраните первую.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>№</th>
                  <th>Дата</th>
                  <th>Комментарий</th>
                  <th>SHA-256</th>
                  <th>Сравнить</th>
                </tr>
              </thead>
              <tbody>
                {revisions.map((r) => (
                  <tr key={r.id}>
                    <td>{r.number}</td>
                    <td>{new Date(r.createdAt).toLocaleString("ru-RU")}</td>
                    <td className="basis">{r.comment ?? "—"}</td>
                    <td>
                      <code title={r.inputHash}>{r.inputHash.slice(0, 12)}…</code>
                    </td>
                    <td className="actions">
                      <button
                        title="Выбрать как A"
                        className={compareA === r.id ? "active" : ""}
                        onClick={() => setCompareA(r.id)}
                      >
                        A
                      </button>
                      <button
                        title="Выбрать как B"
                        className={compareB === r.id ? "active" : ""}
                        onClick={() => setCompareB(r.id)}
                      >
                        B
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h3>Сравнение ревизий</h3>
        <div className="form-row">
          <label>
            Состояние A
            <select value={compareA} onChange={(e) => setCompareA(e.target.value)}>
              {options(compareA)}
            </select>
          </label>
          <label>
            Состояние B
            <select value={compareB} onChange={(e) => setCompareB(e.target.value)}>
              {options(compareB)}
            </select>
          </label>
          <button className="primary" onClick={compare}>
            Сравнить
          </button>
          <button className="primary" disabled={pdfBusy} onClick={() => void saveComparePdf()}>
            {pdfBusy ? "Формирование PDF…" : "Скачать сравнение PDF"}
          </button>
        </div>
        <p className="muted small">
          PDF сравнения выбранных состояний A и B оформляется в стиле отчёта (A4, шрифт, колонтитулы и номера
          страниц) с датой и подписями ревизий; при отсутствии различий в документе явно указывается, что изменений нет.
        </p>
        {pdfMessage && <p className="ok">{pdfMessage}</p>}
        {pdfError && <p className="warn">{pdfError}</p>}
        {compareNote && <p className="muted small">{compareNote}</p>}
        {diff && <DiffView diff={diff} />}
      </section>
    </>
  );
}

function TransferPanel({ data, onImported }: { data: ProjectData; onImported: (projectId: string) => void }) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const saveZip = async () => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await exportProjectZip(data);
      downloadBytes(res.fileName, res.bytes, ZIP_MIME);
      setMessage(
        `Архив проекта сформирован: ${res.fileName} (SHA-256 данных: ${res.checksum.slice(0, 16)}…).`,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const saveJson = async () => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await exportProjectJson(data);
      downloadText(res.fileName, res.content, "application/json");
      setMessage(`Файл проекта сформирован: ${res.fileName} (SHA-256 данных: ${res.checksum.slice(0, 16)}…).`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const buf = await file.arrayBuffer();
      const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
      const isZip =
        file.name.toLowerCase().endsWith(".zip") ||
        (head.length === 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04);
      const parsed = isZip ? await parseProjectZip(buf) : await parseProjectJson(new TextDecoder().decode(buf));
      const newProjectId = await importSnapshot(parsed.snapshot);
      setBusy(false);
      setMessage(
        `Проект «${parsed.snapshot.project.name}» импортирован как новый проект (помещений: ${parsed.snapshot.rooms.length}).`,
      );
      onImported(newProjectId);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    } finally {
      input.value = "";
    }
  };

  return (
    <>
      <section className="card">
        <h2>Экспорт проекта</h2>
        <p className="muted small">
          ZIP-архив содержит manifest.json с контрольными суммами SHA-256 и project.json — полный снимок проекта (проект,
          корпус, этажи, помещения, сети, подборы, расчёты дымоудаления, подпора, акустики и естественной вентиляции). JSON — тот же снимок одним файлом.
        </p>
        <div className="form-row">
          <button className="primary" disabled={busy} onClick={() => void saveZip()}>
            Скачать проект ZIP (.zip)
          </button>
          <button disabled={busy} onClick={() => void saveJson()}>
            Скачать проект JSON (.json)
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Импорт проекта</h2>
        <p className="muted small">
          Импорт проверяет формат, контрольную сумму SHA-256 снимка и целостность файлов архива по manifest.json. Проект
          создаётся как новый (текущий проект не изменяется) и сразу открывается.
        </p>
        <label>
          Файл проекта (.zip или .json)
          <input
            type="file"
            accept=".zip,.json,application/zip,application/json"
            disabled={busy}
            onChange={(e) => void handleFile(e)}
          />
        </label>
        {busy && <p className="muted">Обработка файла…</p>}
        {message && <p className="ok">{message}</p>}
        {error && <p className="warn">{error}</p>}
      </section>
    </>
  );
}

function SensitivityPanel({ data }: { data: ProjectData }) {
  const [rows, setRows] = useState<SensitivityRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    setError(null);
    try {
      setRows(runSensitivity(data));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <section className="card">
      <h2>Анализ чувствительности</h2>
      <p className="muted small">
        Односторонняя оценка «что если»: исходные данные отклоняются на заданный процент при прочих равных. Результат —
        ориентир для выбора запасов, он не заменяет пересчёт и не является нормативным требованием.
      </p>
      <button className="primary" onClick={run}>
        Выполнить расчёт
      </button>
      {error && <p className="warn">{error}</p>}
      {rows !== null && rows.length === 0 && (
        <p className="muted">Нет данных для анализа: добавьте помещения с расходами, сети, расчёты дымоудаления или подпора.</p>
      )}
      {rows !== null && rows.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Группа</th>
                <th>Фактор</th>
                <th>Показатель</th>
                <th>Было</th>
                <th>Стало</th>
                <th>Δ, %</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const digits = digitsForUnit(r.unit);
                return (
                  <tr key={i}>
                    <td>{r.group}</td>
                    <td className="basis">{r.factor}</td>
                    <td>{r.metric}</td>
                    <td>
                      {formatRu(r.before, digits)} {r.unit}
                    </td>
                    <td>
                      {formatRu(r.after, digits)} {r.unit}
                    </td>
                    <td>{r.deltaPct === null ? "—" : `${r.deltaPct > 0 ? "+" : ""}${formatRu(r.deltaPct, 1)} %`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
