import { useEffect, useState } from "react";
import type { ProjectData } from "../domain/projectService";
import { deleteProjectAct, saveProjectAct } from "../domain/projectService";
import {
  ACT_COMMISSION_COLUMN_LABELS,
  ACT_FORMS,
  ACT_VERIFICATION_LABELS,
  actDocxBytes,
  actFieldDisplay,
  actFileName,
  actXlsxBytes,
  buildActValues,
  effectiveTableRows,
  getActForm,
  normalizeActValues,
  savedActLabel,
  type ActCommissionColumn,
  type ActElement,
  type ActFieldDef,
  type ActFormId,
  type ActValues,
  type SavedAct,
} from "../domain/acts";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DEFAULT_FORM_ID: ActFormId = "ventAcceptance";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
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

function emptyCommissionEntry(): ActValues["commission"][string] {
  return { organization: "", position: "", name: "", signature: "" };
}

export default function ActsTab({
  data,
  onChanged,
}: {
  data: ProjectData;
  onChanged: () => Promise<void>;
}) {
  const fallbackForm = ACT_FORMS[0] ?? getActForm(DEFAULT_FORM_ID)!;
  const [formId, setFormId] = useState<ActFormId>(DEFAULT_FORM_ID);
  const [draft, setDraft] = useState<ActValues>(() => buildActValues(data, DEFAULT_FORM_ID));
  const [title, setTitle] = useState(() => getActForm(DEFAULT_FORM_ID)?.title ?? fallbackForm.title);
  const [actId, setActId] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const form = getActForm(formId) ?? fallbackForm;
  const savedActs = [...(data.project.acts ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  useEffect(() => {
    document.body.classList.add("acts-print");
    return () => document.body.classList.remove("acts-print");
  }, []);

  const startNew = (id: ActFormId) => {
    const f = getActForm(id) ?? fallbackForm;
    setFormId(id);
    setDraft(buildActValues(data, id));
    setTitle(f.title);
    setActId(null);
    setCreatedAt(null);
    setMessage(null);
    setError(null);
  };

  const openSaved = (act: SavedAct) => {
    const f = getActForm(act.formId) ?? fallbackForm;
    setFormId(act.formId);
    setDraft(normalizeActValues(f, act.values));
    setTitle(act.title);
    setActId(act.id);
    setCreatedAt(act.createdAt);
    setMessage(null);
    setError(null);
  };

  const buildCurrentAct = (): SavedAct => {
    const now = new Date().toISOString();
    return {
      id: actId ?? crypto.randomUUID(),
      formId: form.id,
      title: title.trim() || form.title,
      createdAt: createdAt ?? now,
      updatedAt: now,
      values: normalizeActValues(form, draft),
    };
  };

  const save = async () => {
    setError(null);
    setMessage(null);
    try {
      const act = buildCurrentAct();
      const saved = await saveProjectAct(data.project.id, act);
      setActId(saved.id);
      setCreatedAt(saved.createdAt);
      setTitle(saved.title);
      setDraft(normalizeActValues(form, saved.values));
      setMessage("Акт сохранён в проекте.");
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const removeSaved = async (act: SavedAct) => {
    const label = savedActLabel(act, getActForm(act.formId));
    if (!window.confirm(`Удалить сохранённый акт «${label}»?`)) return;
    setError(null);
    setMessage(null);
    try {
      await deleteProjectAct(data.project.id, act.id);
      if (actId === act.id) {
        setActId(null);
        setCreatedAt(null);
        setTitle(form.title);
        setDraft(buildActValues(data, form.id));
      }
      setMessage("Акт удалён.");
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const download = (kind: "docx" | "xlsx") => {
    setError(null);
    setMessage(null);
    try {
      const act = buildCurrentAct();
      const bytes = kind === "docx" ? actDocxBytes(act, form) : actXlsxBytes(act, form);
      const fileName = actFileName(act, form, kind);
      downloadBytes(fileName, bytes, kind === "docx" ? DOCX_MIME : XLSX_MIME);
      setMessage(`Файл ${fileName} сформирован.`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const setField = (key: string, value: string) => {
    setDraft((d) => ({ ...d, fields: { ...d.fields, [key]: value } }));
  };

  const setCell = (tableKey: string, rowIdx: number, colIdx: number, value: string) => {
    setDraft((d) => {
      const rows = (d.tables[tableKey] ?? []).map((r) => [...r]);
      while (rows.length <= rowIdx) rows.push([]);
      const row = rows[rowIdx] ?? [];
      while (row.length <= colIdx) row.push("");
      row[colIdx] = value;
      rows[rowIdx] = row;
      return { ...d, tables: { ...d.tables, [tableKey]: rows } };
    });
  };

  const addTableRow = (tableKey: string, columns: number) => {
    setDraft((d) => {
      const rows = (d.tables[tableKey] ?? []).map((r) => [...r]);
      rows.push(Array.from({ length: columns }, () => ""));
      return { ...d, tables: { ...d.tables, [tableKey]: rows } };
    });
  };

  const removeTableRow = (tableKey: string, rowIdx: number) => {
    setDraft((d) => ({
      ...d,
      tables: { ...d.tables, [tableKey]: (d.tables[tableKey] ?? []).filter((_, i) => i !== rowIdx) },
    }));
  };

  const setCommission = (roleKey: string, column: ActCommissionColumn, value: string) => {
    setDraft((d) => ({
      ...d,
      commission: {
        ...d.commission,
        [roleKey]: { ...(d.commission[roleKey] ?? emptyCommissionEntry()), [column]: value },
      },
    }));
  };

  const renderFieldEditor = (f: ActFieldDef) => {
    const value = draft.fields[f.key] ?? "";
    const inputId = `act-field-${f.key}`;
    return (
      <label key={f.key} className={`act-field${f.multiline ? " act-field-wide" : ""}`} htmlFor={inputId}>
        <span className="act-field-label">{f.label}</span>
        {f.multiline ? (
          <textarea
            id={inputId}
            rows={3}
            value={value}
            onChange={(e) => setField(f.key, e.target.value)}
            placeholder={f.placeholder}
          />
        ) : (
          <input
            id={inputId}
            type={f.inputType === "date" ? "date" : "text"}
            value={value}
            onChange={(e) => setField(f.key, e.target.value)}
            placeholder={f.placeholder}
          />
        )}
      </label>
    );
  };

  const renderElementEditor = (el: ActElement, idx: number) => {
    if (el.kind === "heading") {
      return (
        <h3 key={`h-${idx}`} className="act-heading">
          {el.text}
        </h3>
      );
    }
    if (el.kind === "paragraph") {
      return (
        <p key={`p-${idx}`} className={el.bold ? "act-text act-text-bold" : "act-text"}>
          {el.text}
        </p>
      );
    }
    if (el.kind === "fields") {
      return (
        <div key={`fields-${idx}`} className="act-fields">
          {el.keys.map((key) => {
            const f = form.fields.find((x) => x.key === key);
            return f ? renderFieldEditor(f) : null;
          })}
        </div>
      );
    }
    if (el.kind === "fieldParagraph") {
      const f = form.fields.find((x) => x.key === el.key);
      if (!f) return null;
      return (
        <div key={`fp-${idx}`} className="act-field-paragraph">
          <span>{el.before}</span>
          <input
            value={draft.fields[el.key] ?? ""}
            onChange={(e) => setField(el.key, e.target.value)}
            aria-label={f.label}
          />
          <span>{el.after}</span>
        </div>
      );
    }
    if (el.kind === "table") {
      const table = form.tables.find((t) => t.key === el.key);
      if (!table) return null;
      const rows = draft.tables[table.key] ?? [];
      return (
        <div key={`table-${table.key}`} className="act-table-block">
          <h3>{table.title}</h3>
          {table.note && <p className="muted small">{table.note}</p>}
          <div className="table-wrap">
            <table className="table act-table">
              <thead>
                <tr>
                  {table.columns.map((c, ci) => (
                    <th key={ci}>{c}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri}>
                    {table.columns.map((c, ci) => (
                      <td key={ci}>
                        <input
                          value={row[ci] ?? ""}
                          onChange={(e) => setCell(table.key, ri, ci, e.target.value)}
                          aria-label={`${c}, строка ${ri + 1}`}
                        />
                      </td>
                    ))}
                    <td className="actions">
                      <button
                        type="button"
                        onClick={() => removeTableRow(table.key, ri)}
                        title="Удалить строку"
                        aria-label={`Удалить строку ${ri + 1}`}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={() => addTableRow(table.key, table.columns.length)}>
            Добавить строку
          </button>
        </div>
      );
    }
    if (el.kind === "commission") {
      return (
        <div key={`commission-${idx}`} className="act-table-block">
          <h3>{form.commission.title}</h3>
          <div className="table-wrap">
            <table className="table act-table act-commission-table">
              <thead>
                <tr>
                  <th>Роль</th>
                  {form.commission.columns.map((c) => (
                    <th key={c}>{ACT_COMMISSION_COLUMN_LABELS[c]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {form.commission.roles.map((role) => (
                  <tr key={role.key}>
                    <td className="act-role">{role.label}</td>
                    {form.commission.columns.map((c) => (
                      <td key={c}>
                        <input
                          value={draft.commission[role.key]?.[c] ?? ""}
                          onChange={(e) => setCommission(role.key, c, e.target.value)}
                          aria-label={`${role.label}: ${ACT_COMMISSION_COLUMN_LABELS[c]}`}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }
    return null;
  };

  const renderPrintField = (f: ActFieldDef) => (
    <div key={f.key} className="act-doc-field">
      <span className="act-doc-label">{f.label}:</span>{" "}
      <span className="act-doc-value">{actFieldDisplay(f, draft)}</span>
    </div>
  );

  const renderPrintElement = (el: ActElement, idx: number) => {
    if (el.kind === "heading") return <h3 key={`ph-${idx}`}>{el.text}</h3>;
    if (el.kind === "paragraph") {
      return (
        <p key={`pp-${idx}`} className={el.bold ? "act-doc-bold" : undefined}>
          {el.text}
        </p>
      );
    }
    if (el.kind === "fields") {
      return (
        <div key={`pf-${idx}`} className="act-doc-fields">
          {el.keys.map((key) => {
            const f = form.fields.find((x) => x.key === key);
            return f ? renderPrintField(f) : null;
          })}
        </div>
      );
    }
    if (el.kind === "fieldParagraph") {
      const f = form.fields.find((x) => x.key === el.key);
      if (!f) return null;
      return (
        <p key={`pfp-${idx}`} className="act-doc-field-paragraph">
          {el.before}
          <span className="act-doc-value">{actFieldDisplay(f, draft)}</span>
          {el.after}
        </p>
      );
    }
    if (el.kind === "table") {
      const table = form.tables.find((t) => t.key === el.key);
      if (!table) return null;
      const rows = effectiveTableRows(table, draft.tables[table.key] ?? []);
      return (
        <div key={`pt-${table.key}`} className="act-doc-table-block">
          <h3>{table.title}</h3>
          {table.note && <p className="act-doc-note">{table.note}</p>}
          <table className="act-doc-table">
            <thead>
              <tr>
                {table.columns.map((c, ci) => (
                  <th key={ci}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {table.columns.map((_, ci) => (
                    <td key={ci}>{row[ci] ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    if (el.kind === "commission") {
      return (
        <div key={`pc-${idx}`} className="act-doc-table-block">
          <h3>{form.commission.title}</h3>
          <table className="act-doc-table">
            <thead>
              <tr>
                <th>Роль</th>
                {form.commission.columns.map((c) => (
                  <th key={c}>{ACT_COMMISSION_COLUMN_LABELS[c]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {form.commission.roles.map((role) => (
                <tr key={role.key}>
                  <td>{role.label}</td>
                  {form.commission.columns.map((c) => (
                    <td key={c}>{draft.commission[role.key]?.[c] ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="acts-screen">
      <section className="card no-print">
        <h2>Акты сдачи инженерных сетей</h2>
        <p className="muted small">
          Бланки приёмо-сдаточных актов для вентиляции, кондиционирования, дымоудаления и подпора воздуха. Состав форм
          приведён по действующим редакциям первоисточников; формы, официальный образец которых не установлен, помечены
          «требует сверки». Поля автоматически заполняются по данным проекта и доступны для ручного редактирования.
        </p>
        <div className="act-form-grid">
          {ACT_FORMS.map((f) => {
            const active = formId === f.id;
            return (
              <button
                key={f.id}
                type="button"
                className={`act-form-card${active ? " active" : ""}`}
                onClick={() => {
                  if (!active) startNew(f.id);
                }}
                aria-pressed={active}
              >
                <span className="act-form-title">{f.title}</span>
                <span className={`badge-${f.verification === "verified" ? "verified" : "check"}`}>
                  {ACT_VERIFICATION_LABELS[f.verification]}
                </span>
              </button>
            );
          })}
        </div>
        <div className="act-meta">
          <span className={`badge-${form.verification === "verified" ? "verified" : "check"}`}>
            {ACT_VERIFICATION_LABELS[form.verification]}
          </span>
          <span className="muted small">Источник: {form.sourceTitle}</span>
        </div>
        <p className="muted small">
          <strong>Основание (форма):</strong> {form.basis}
        </p>
        <p className="muted small">
          <strong>Статус формы:</strong> {form.verificationNote}
        </p>
        <details className="act-notes">
          <summary>Примечания к форме ({form.notes.length})</summary>
          <ul className="issues">
            {form.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      </section>

      {savedActs.length > 0 && (
        <section className="card no-print">
          <h2>Сохранённые акты в проекте</h2>
          <ul className="act-saved-list">
            {savedActs.map((act) => {
              const actForm = getActForm(act.formId);
              return (
                <li key={act.id} className={actId === act.id ? "active" : ""}>
                  <div className="act-saved-info">
                    <strong>{savedActLabel(act, actForm)}</strong>
                    <span className="muted small">
                      {actForm?.shortTitle ?? act.formId} · обновлён{" "}
                      {new Date(act.updatedAt).toLocaleDateString("ru-RU")}
                    </span>
                  </div>
                  <div className="act-saved-actions">
                    <button type="button" onClick={() => openSaved(act)}>
                      Открыть
                    </button>
                    <button type="button" onClick={() => void removeSaved(act)}>
                      Удалить
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card no-print">
        <h2>Заполнение акта</h2>
        <label className="act-title-field">
          <span>Название акта</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="act-actions">
          <button className="primary" type="button" onClick={() => void save()}>
            Сохранить акт
          </button>
          <button type="button" onClick={() => download("docx")}>
            Скачать Word (.docx)
          </button>
          <button type="button" onClick={() => download("xlsx")}>
            Скачать Excel (.xlsx)
          </button>
          <button type="button" onClick={() => window.print()}>
            Печать A4
          </button>
          <button type="button" onClick={() => startNew(form.id)}>
            Новый бланк
          </button>
        </div>
        {message && <p className="ok small">{message}</p>}
        {error && <p className="warn small">{error}</p>}
        <p className="muted small">
          Word и Excel сохраняют структуру таблиц (реквизиты, таблицы и подписи — на отдельных листах Excel). Печать
          выводит только бланк акта на A4; в окне печати выберите принтер или «Сохранить в PDF».
        </p>
      </section>

      <section className="card no-print">
        <h2>{form.title}</h2>
        {form.elements.map((el, idx) => renderElementEditor(el, idx))}
      </section>

      <div className="act-print-document">
        <h1 className="act-doc-title">{title.trim() || form.title}</h1>
        <p className="act-doc-meta">Форма: {form.title}</p>
        <p className="act-doc-meta">Основание (форма): {form.basis}</p>
        <p className="act-doc-meta">
          Статус формы: {ACT_VERIFICATION_LABELS[form.verification]}. {form.verificationNote}
        </p>
        {form.elements.map((el, idx) => renderPrintElement(el, idx))}
      </div>
    </div>
  );
}
