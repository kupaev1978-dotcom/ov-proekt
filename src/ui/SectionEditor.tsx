import { useState } from "react";
import type { DuctSectionData, DuctShape, SectionKind } from "../core/ductNetwork";
import { formatRu } from "../core/units";
import type { RoomRow } from "../db/db";
import { collectDescendantIds, previewSection } from "../domain/ductNetwork";
import { DUCT_FITTINGS, DUCT_MATERIALS, defaultVelocityLimitMs } from "../norms/ducts";

interface Props {
  section: DuctSectionData;
  sections: DuctSectionData[];
  rooms: RoomRow[];
  isNew: boolean;
  onSave: (section: DuctSectionData) => void;
  onCancel: () => void;
}

function numStr(v: number | undefined): string {
  return v === undefined ? "" : String(v).replace(".", ",");
}

function parse(s: string): number | null {
  const cleaned = s.replace(/\s/g, "").replace(",", ".");
  if (cleaned.trim() === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export default function SectionEditor({ section, sections, rooms, isNew, onSave, onCancel }: Props) {
  const [name, setName] = useState(section.name);
  const [parentId, setParentId] = useState(section.parentId ?? "");
  const [roomId, setRoomId] = useState(section.roomId ?? "");
  const [kind, setKind] = useState<SectionKind>(section.kind);
  const [shape, setShape] = useState<DuctShape>(section.shape);
  const [sizing, setSizing] = useState<"auto" | "manual">(section.sizing);
  const [flow, setFlow] = useState(numStr(section.flowM3h));
  const [length, setLength] = useState(numStr(section.lengthM));
  const [diameter, setDiameter] = useState(numStr(section.diameterMm));
  const [width, setWidth] = useState(numStr(section.widthMm));
  const [height, setHeight] = useState(numStr(section.heightMm));
  const [velocityLimit, setVelocityLimit] = useState(
    numStr(section.velocityLimitMs ?? defaultVelocityLimitMs(section.kind)),
  );
  const [materialId, setMaterialId] = useState(
    () => DUCT_MATERIALS.find((m) => m.roughnessM === section.roughnessM)?.id ?? "galvanized",
  );
  const [fittings, setFittings] = useState<{ id: string; count: string }[]>(
    section.fittings.map((f) => ({ id: f.id, count: String(f.count) })),
  );
  const [extraZeta, setExtraZeta] = useState(numStr(section.extraZeta));
  const [notes, setNotes] = useState(section.notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const excluded = new Set<string>([section.id, ...collectDescendantIds(sections, section.id)]);
  const parentOptions = sections.filter((s) => !excluded.has(s.id));

  const material = DUCT_MATERIALS.find((m) => m.id === materialId) ?? DUCT_MATERIALS[0]!;

  const candidate: DuctSectionData = {
    id: section.id,
    name: name.trim() || "Участок",
    parentId: parentId || null,
    flowM3h: parse(flow) ?? 0,
    lengthM: parse(length) ?? 0,
    kind,
    shape,
    sizing,
    diameterMm: sizing === "manual" && shape === "round" ? parse(diameter) ?? undefined : undefined,
    widthMm: sizing === "manual" && shape === "rect" ? parse(width) ?? undefined : undefined,
    heightMm: sizing === "manual" && shape === "rect" ? parse(height) ?? undefined : undefined,
    roughnessM: material.roughnessM,
    fittings: fittings
      .map((f) => ({ id: f.id, count: Math.max(0, Math.round(parse(f.count) ?? 0)) }))
      .filter((f) => f.count > 0),
    extraZeta: parse(extraZeta) ?? 0,
    velocityLimitMs: parse(velocityLimit) ?? undefined,
    roomId: roomId || undefined,
    notes: notes.trim() || undefined,
  };

  const preview = previewSection(candidate);

  const changeKind = (next: SectionKind) => {
    const prevDefault = defaultVelocityLimitMs(kind);
    const currentLimit = parse(velocityLimit);
    setKind(next);
    if (currentLimit === null || Math.abs(currentLimit - prevDefault) < 1e-9) {
      setVelocityLimit(String(defaultVelocityLimitMs(next)));
    }
  };

  const changeSizing = (next: "auto" | "manual") => {
    setSizing(next);
    if (next === "manual" && preview) {
      if (shape === "round" && !diameter) setDiameter(String(preview.size.diameterMm ?? ""));
      if (shape === "rect") {
        if (!width) setWidth(String(preview.size.widthMm ?? ""));
        if (!height) setHeight(String(preview.size.heightMm ?? ""));
      }
    }
  };

  const addFitting = (id: string) => {
    if (!id) return;
    setFittings((prev) => [...prev, { id, count: "1" }]);
  };

  const handleSave = () => {
    if (!name.trim()) {
      setError("Укажите название участка.");
      return;
    }
    const flowN = parse(flow);
    if (flowN === null || flowN < 0) {
      setError("Расход должен быть неотрицательным числом.");
      return;
    }
    const lengthN = parse(length);
    if (lengthN === null || lengthN < 0) {
      setError("Длина должна быть неотрицательным числом.");
      return;
    }
    if (sizing === "manual") {
      if (shape === "round" && !((parse(diameter) ?? 0) > 0)) {
        setError("Для ручного подбора укажите диаметр воздуховода, мм.");
        return;
      }
      if (shape === "rect" && (!((parse(width) ?? 0) > 0) || !((parse(height) ?? 0) > 0))) {
        setError("Для ручного подбора укажите ширину и высоту воздуховода, мм.");
        return;
      }
    }
    setError(null);
    onSave(candidate);
  };

  return (
    <div className="modal-overlay">
      <div className="modal modal-wide">
        <h3>{isNew ? "Новый участок сети" : "Участок сети"}</h3>
        {error && <p className="warn">{error}</p>}

        <div className="form-row">
          <label>
            Название
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Магистраль П1" />
          </label>
          <label>
            Родительский участок
            <select value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">— начало сети (от установки) —</option>
              {parentOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({formatRu(s.flowM3h, 0)} м³/ч)
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="form-row">
          <label>
            Расход, м³/ч
            <input value={flow} onChange={(e) => setFlow(e.target.value)} inputMode="decimal" />
          </label>
          <label>
            Длина, м
            <input value={length} onChange={(e) => setLength(e.target.value)} inputMode="decimal" />
          </label>
          <label>
            Вид участка
            <select value={kind} onChange={(e) => changeKind(e.target.value as SectionKind)}>
              <option value="main">Магистраль</option>
              <option value="branch">Ответвление</option>
            </select>
          </label>
          <label>
            Допустимая скорость, м/с
            <input value={velocityLimit} onChange={(e) => setVelocityLimit(e.target.value)} inputMode="decimal" />
          </label>
        </div>

        <div className="form-row">
          <label>
            Форма сечения
            <select
              value={shape}
              onChange={(e) => {
                setShape(e.target.value as DuctShape);
                setSizing("auto");
              }}
            >
              <option value="round">Круглое</option>
              <option value="rect">Прямоугольное</option>
            </select>
          </label>
          <label>
            Подбор сечения
            <select value={sizing} onChange={(e) => changeSizing(e.target.value as "auto" | "manual")}>
              <option value="auto">Автоматически (по скорости)</option>
              <option value="manual">Вручную</option>
            </select>
          </label>
          {sizing === "manual" && shape === "round" && (
            <label>
              Диаметр, мм
              <input value={diameter} onChange={(e) => setDiameter(e.target.value)} inputMode="decimal" />
            </label>
          )}
          {sizing === "manual" && shape === "rect" && (
            <>
              <label>
                Ширина, мм
                <input value={width} onChange={(e) => setWidth(e.target.value)} inputMode="decimal" />
              </label>
              <label>
                Высота, мм
                <input value={height} onChange={(e) => setHeight(e.target.value)} inputMode="decimal" />
              </label>
            </>
          )}
          <label>
            Материал
            <select value={materialId} onChange={(e) => setMaterialId(e.target.value)}>
              {DUCT_MATERIALS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} (k = {formatRu(m.roughnessM * 1000, 2)} мм)
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="form-row">
          <label>
            Помещение (для ветви)
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">— не привязано —</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.number} · {r.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Дополнительное Σζ (сверх фасонных частей)
            <input value={extraZeta} onChange={(e) => setExtraZeta(e.target.value)} inputMode="decimal" />
          </label>
        </div>

        <h3>Фасонные части и элементы</h3>
        {fittings.length === 0 && <p className="muted small">Не заданы. Добавьте отводы, тройники, решётки и т. д.</p>}
        <div className="fittings">
          {fittings.map((f, idx) => {
            const def = DUCT_FITTINGS.find((x) => x.id === f.id);
            return (
              <div key={`${f.id}-${idx}`} className="fitting-row">
                <span className="fitting-name">{def?.label ?? f.id}</span>
                <input
                  className="fitting-count"
                  value={f.count}
                  onChange={(e) =>
                    setFittings((prev) => prev.map((x, i) => (i === idx ? { ...x, count: e.target.value } : x)))
                  }
                  inputMode="numeric"
                  aria-label="Количество"
                />
                <span className="muted">ζ = {formatRu(def?.zeta ?? 0, 2)}</span>
                <button type="button" onClick={() => setFittings((prev) => prev.filter((_, i) => i !== idx))}>
                  ×
                </button>
              </div>
            );
          })}
        </div>
        <label className="add-fitting">
          <select value="" onChange={(e) => addFitting(e.target.value)}>
            <option value="">+ Добавить фасонную часть…</option>
            {DUCT_FITTINGS.filter((x) => !fittings.some((f) => f.id === x.id)).map((x) => (
              <option key={x.id} value={x.id}>
                {x.label} (ζ = {formatRu(x.zeta, 2)})
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          Значения ζ справочные, требуют сверки. Потери в фильтре, калорифере и шумоглушителе установки задаются
          общими потерями в оборудовании (ориентировочно, по справочнику: фильтр 150 Па, калорифер 80 Па,
          охладитель 120 Па, шумоглушитель 50 Па).
        </p>

        <div className="form-row">
          <label>
            Примечание
            <input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>

        {preview && (
          <p className={preview.velocityOk ? "ok" : "warn"}>
            Сечение: <strong>{preview.sizeLabel}</strong> ({preview.autoSelected ? "автоподбор" : "вручную"}) · скорость{" "}
            {formatRu(preview.velocityMs, 2)} м/с (допустимо {formatRu(preview.velocityLimitMs, 1)} м/с) · Σζ ={" "}
            {formatRu(preview.zetaTotal, 2)} · Δp участка = {formatRu(preview.totalPa, 1)} Па
            {!preview.velocityOk && " — скорость выше допустимой"}
          </p>
        )}

        <div className="modal-actions">
          <button onClick={onCancel}>Отмена</button>
          <button className="primary" onClick={handleSave}>
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}
