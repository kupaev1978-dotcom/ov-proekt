import { useState } from "react";
import type { EnvelopeKind, Orientation } from "../core/heatLoss";
import type { EnvelopeElementRow, HarmfulSourceRow, RoomLoads, RoomRow } from "../db/db";
import { ENVELOPE_KINDS, envelopeKindData } from "../norms/envelope";
import { getPurposeMicroclimate } from "../norms/microclimate";
import { ORIENTATION_LABELS } from "../core/heatLoss";
import { purposeLabel } from "../norms/purposes";
import { formatRu } from "../core/units";

export interface RoomLoadsEditProps {
  room: RoomRow;
  onSave: (loads: RoomLoads) => void;
  onCancel: () => void;
}

interface EnvelopeDraft {
  key: number;
  kind: EnvelopeKind;
  area: string;
  r: string;
  extra: string;
  orientation: Orientation;
}

interface HarmfulDraft {
  key: number;
  name: string;
  emission: string;
  pdk: string;
  background: string;
}

let nextKey = 1;

function numStr(v: number | undefined): string {
  return v === undefined ? "" : String(v).replace(".", ",");
}

function parse(s: string): number | null {
  const cleaned = s.replace(/\s/g, "").replace(",", ".");
  if (cleaned.trim() === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const ORIENTATIONS: Orientation[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export default function RoomLoadsEdit({ room, onSave, onCancel }: RoomLoadsEditProps) {
  const micro = getPurposeMicroclimate(room.purpose);
  const initial = room.loads ?? {};

  const [envelope, setEnvelope] = useState<EnvelopeDraft[]>(() =>
    (initial.envelope ?? []).map((e) => ({
      key: nextKey++,
      kind: e.kind,
      area: numStr(e.areaM2),
      r: numStr(e.resistanceM2KW),
      extra: numStr(e.addition !== undefined ? e.addition * 100 : undefined),
      orientation: e.orientation ?? "S",
    })),
  );
  const [infiltration, setInfiltration] = useState(numStr(initial.infiltrationAirChanges));
  const [glazingArea, setGlazingArea] = useState(numStr(initial.glazingAreaM2));
  const [glazingOrientation, setGlazingOrientation] = useState<Orientation>(initial.glazingOrientation ?? "S");
  const [glazingShading, setGlazingShading] = useState(numStr(initial.glazingShading));
  const [equipmentW, setEquipmentW] = useState(numStr(initial.equipmentW));
  const [lightingWm2, setLightingWm2] = useState(numStr(initial.lightingWm2));
  const [moisture, setMoisture] = useState(numStr(initial.moistureGPerH));
  const [harmful, setHarmful] = useState<HarmfulDraft[]>(() =>
    (initial.harmful ?? []).map((h) => ({
      key: nextKey++,
      name: h.name,
      emission: numStr(h.emissionMgPerH),
      pdk: numStr(h.pdkMgM3),
      background: numStr(h.backgroundMgM3),
    })),
  );
  const [error, setError] = useState<string | null>(null);

  const addEnvelope = () => {
    setEnvelope((prev) => [
      ...prev,
      { key: nextKey++, kind: "wall", area: "", r: numStr(envelopeKindData("wall").defaultR), extra: "", orientation: "S" },
    ]);
  };

  const updateEnvelope = (key: number, patch: Partial<EnvelopeDraft>) => {
    setEnvelope((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const removeEnvelope = (key: number) => {
    setEnvelope((prev) => prev.filter((row) => row.key !== key));
  };

  const addHarmful = () => {
    setHarmful((prev) => [...prev, { key: nextKey++, name: "", emission: "", pdk: "", background: "" }]);
  };

  const updateHarmful = (key: number, patch: Partial<HarmfulDraft>) => {
    setHarmful((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const removeHarmful = (key: number) => {
    setHarmful((prev) => prev.filter((row) => row.key !== key));
  };

  const handleSave = () => {
    const envelopeRows: EnvelopeElementRow[] = [];
    for (const row of envelope) {
      if (row.area.trim() === "" && row.r.trim() === "") continue;
      const area = parse(row.area);
      const r = parse(row.r);
      if (area === null || area <= 0) {
        setError("Проверьте площади ограждений: должно быть положительное число.");
        return;
      }
      if (r === null || r <= 0) {
        setError("Проверьте сопротивление теплопередаче R: должно быть положительное число.");
        return;
      }
      const extra = parse(row.extra);
      envelopeRows.push({
        kind: row.kind,
        name: envelopeKindData(row.kind).label,
        areaM2: area,
        resistanceM2KW: r,
        addition: extra !== null ? extra / 100 : undefined,
        orientation: row.kind === "window" ? row.orientation : undefined,
      });
    }

    const harmfulRows: HarmfulSourceRow[] = [];
    for (const row of harmful) {
      const emission = parse(row.emission);
      if (row.name.trim() === "" && emission === null) continue;
      const pdk = parse(row.pdk);
      if (emission === null || pdk === null || pdk <= 0) {
        setError("Для вредного вещества укажите выделение и ПДК (положительное число).");
        return;
      }
      harmfulRows.push({
        name: row.name.trim() || "Вредное вещество",
        emissionMgPerH: emission,
        pdkMgM3: pdk,
        backgroundMgM3: parse(row.background) ?? 0,
      });
    }

    const loads: RoomLoads = {};
    if (envelopeRows.length > 0) loads.envelope = envelopeRows;
    const inf = parse(infiltration);
    if (inf !== null && inf >= 0) loads.infiltrationAirChanges = inf;
    const ga = parse(glazingArea);
    if (ga !== null && ga >= 0) loads.glazingAreaM2 = ga;
    if (glazingOrientation !== "S") loads.glazingOrientation = glazingOrientation;
    const shade = parse(glazingShading);
    if (shade !== null && shade >= 0 && shade <= 1) loads.glazingShading = shade;
    const eq = parse(equipmentW);
    if (eq !== null && eq >= 0) loads.equipmentW = eq;
    const lt = parse(lightingWm2);
    if (lt !== null && lt >= 0) loads.lightingWm2 = lt;
    const mo = parse(moisture);
    if (mo !== null && mo >= 0) loads.moistureGPerH = mo;
    if (harmfulRows.length > 0) loads.harmful = harmfulRows;

    setError(null);
    onSave(loads);
  };

  return (
    <div className="modal-overlay">
      <div className="modal modal-wide">
        <h3>
          Нагрузки помещения {room.number} · {room.name}
        </h3>
        <p className="muted small">
          Справочно для «{purposeLabel(room.purpose)}»: t_в холодный {formatRu(micro.tColdC, 1)} °C, тёплый{" "}
          {formatRu(micro.tWarmC, 1)} °C, φ {formatRu(micro.rhPercent, 0)} %; инфильтрация{" "}
          {formatRu(micro.infiltrationAirChanges, 2)} 1/ч. Значения — «требует сверки».
        </p>

        <div className="form-section">
          <div className="section-head">
            <h4>Ограждающие конструкции (теплопотери)</h4>
            <button onClick={addEnvelope}>+ элемент</button>
          </div>
          {envelope.length === 0 && <p className="muted small">Ограждения не заданы — будет учтена только инфильтрация.</p>}
          {envelope.map((row) => (
            <div className="loads-row" key={row.key}>
              <div className="loads-grid">
                <label>
                  Тип
                  <select
                    value={row.kind}
                    onChange={(e) => {
                      const kind = e.target.value as EnvelopeKind;
                      updateEnvelope(row.key, {
                        kind,
                        r: row.r === "" ? numStr(envelopeKindData(kind).defaultR) : row.r,
                      });
                    }}
                  >
                    {ENVELOPE_KINDS.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Площадь, м²
                  <input value={row.area} onChange={(e) => updateEnvelope(row.key, { area: e.target.value })} inputMode="decimal" />
                </label>
                <label>
                  R, м²·К/Вт
                  <input value={row.r} onChange={(e) => updateEnvelope(row.key, { r: e.target.value })} inputMode="decimal" />
                </label>
                <label>
                  β, %
                  <input value={row.extra} onChange={(e) => updateEnvelope(row.key, { extra: e.target.value })} inputMode="decimal" />
                </label>
                {row.kind === "window" && (
                  <label>
                    Ориентация
                    <select
                      value={row.orientation}
                      onChange={(e) => updateEnvelope(row.key, { orientation: e.target.value as Orientation })}
                    >
                      {ORIENTATIONS.map((o) => (
                        <option key={o} value={o}>
                          {ORIENTATION_LABELS[o]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <button className="icon" onClick={() => removeEnvelope(row.key)} title="Удалить элемент">
                ✕
              </button>
            </div>
          ))}
        </div>

        <div className="form-section">
          <h4>Инфильтрация и остекление</h4>
          <div className="form-row">
            <label>
              Инфильтрация, 1/ч
              <input
                value={infiltration}
                onChange={(e) => setInfiltration(e.target.value)}
                placeholder={String(micro.infiltrationAirChanges)}
                inputMode="decimal"
              />
            </label>
            <label>
              Площадь остекления, м²
              <input value={glazingArea} onChange={(e) => setGlazingArea(e.target.value)} inputMode="decimal" />
            </label>
            <label>
              Ориентация остекления
              <select value={glazingOrientation} onChange={(e) => setGlazingOrientation(e.target.value as Orientation)}>
                {ORIENTATIONS.map((o) => (
                  <option key={o} value={o}>
                    {ORIENTATION_LABELS[o]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Затенение, 0…1
              <input value={glazingShading} onChange={(e) => setGlazingShading(e.target.value)} placeholder="1" inputMode="decimal" />
            </label>
          </div>
          <p className="muted small">
            Если площадь остекления не задана, солнечные поступления считаются по окнам из списка ограждений с их ориентацией.
          </p>
        </div>

        <div className="form-section">
          <h4>Тепло- и влагопоступления</h4>
          <div className="form-row">
            <label>
              Оборудование, Вт
              <input
                value={equipmentW}
                onChange={(e) => setEquipmentW(e.target.value)}
                placeholder={formatRu(Number.isFinite(room.areaM2) ? room.areaM2 * micro.equipmentWm2 : 0, 0)}
                inputMode="decimal"
              />
            </label>
            <label>
              Освещение, Вт/м²
              <input
                value={lightingWm2}
                onChange={(e) => setLightingWm2(e.target.value)}
                placeholder={String(micro.lightingWm2)}
                inputMode="decimal"
              />
            </label>
            <label>
              Прочая влага, г/ч
              <input value={moisture} onChange={(e) => setMoisture(e.target.value)} inputMode="decimal" />
            </label>
          </div>
        </div>

        <div className="form-section">
          <div className="section-head">
            <h4>Вредные вещества</h4>
            <button onClick={addHarmful}>+ вещество</button>
          </div>
          {harmful.length === 0 && <p className="muted small">Не заданы — расчёт по вредностям не выполняется.</p>}
          {harmful.map((row) => (
            <div className="loads-row" key={row.key}>
              <div className="loads-grid">
                <label>
                  Вещество
                  <input value={row.name} onChange={(e) => updateHarmful(row.key, { name: e.target.value })} placeholder="CO₂" />
                </label>
                <label>
                  Выделение, мг/ч
                  <input value={row.emission} onChange={(e) => updateHarmful(row.key, { emission: e.target.value })} inputMode="decimal" />
                </label>
                <label>
                  ПДК, мг/м³
                  <input value={row.pdk} onChange={(e) => updateHarmful(row.key, { pdk: e.target.value })} inputMode="decimal" />
                </label>
                <label>
                  Фон, мг/м³
                  <input value={row.background} onChange={(e) => updateHarmful(row.key, { background: e.target.value })} inputMode="decimal" />
                </label>
              </div>
              <button className="icon" onClick={() => removeHarmful(row.key)} title="Удалить вещество">
                ✕
              </button>
            </div>
          ))}
        </div>

        {error && <p className="warn">{error}</p>}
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
