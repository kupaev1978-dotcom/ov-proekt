import { useMemo, useState } from "react";
import { calcNaturalVentilation, type NaturalVentInput } from "../core/naturalVentilation";
import { formatRu } from "../core/units";
import { defaultNaturalInput, deleteNaturalCalc, parseNaturalCalc, saveNaturalCalc } from "../domain/naturalService";
import type { ProjectData } from "../domain/projectService";
import { getPurposeMicroclimate } from "../norms/microclimate";
import { NATURAL_VENT_SOURCE } from "../norms/naturalVentilation";
import NumberField from "./NumberField";

type PeriodKey = "warm" | "cold";

export default function NaturalVentTab({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const [input, setInput] = useState<NaturalVentInput>(() => defaultNaturalInput());
  const [period, setPeriod] = useState<PeriodKey>("warm");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [issue, setIssue] = useState<string | null>(null);

  const update = <K extends keyof NaturalVentInput>(key: K, value: NaturalVentInput[K]) => {
    setInput((prev) => ({ ...prev, [key]: value }));
    setMessage(null);
    setIssue(null);
  };

  const calc = useMemo(() => calcNaturalVentilation(input), [input]);
  const v = calc.ok ? calc.value : null;

  const rooms = data.summary.rooms;

  const applyRoom = (roomId: string) => {
    if (!roomId) return;
    const entry = rooms.find((r) => r.room.id === roomId);
    if (!entry) return;
    const mc = getPurposeMicroclimate(entry.room.purpose);
    const flow = entry.result.ok && entry.result.value ? entry.result.value.exhaustM3h || entry.result.value.supplyM3h : 0;
    setInput((prev) => ({
      ...prev,
      name: `Естественная вентиляция: ${entry.room.number} · ${entry.room.name}`,
      indoorTempC: period === "warm" ? mc.tWarmC : mc.tColdC,
      requiredFlowM3h: Math.round(flow > 0 ? flow : prev.requiredFlowM3h),
      outdoorTempC: period === "warm" ? data.climate.warm.tC : data.climate.cold.tC,
      windSpeedMs:
        (period === "warm" ? data.climate.warm.windMs : data.climate.cold.windMs) ?? prev.windSpeedMs,
    }));
    setMessage(null);
    setIssue(null);
  };

  const applyPeriod = (key: PeriodKey) => {
    setPeriod(key);
    const outside = key === "warm" ? data.climate.warm : data.climate.cold;
    update("outdoorTempC", outside.tC);
    if (outside.windMs !== undefined) update("windSpeedMs", outside.windMs);
  };

  const openSaved = (id: string) => {
    const row = data.naturalCalcs.find((r) => r.id === id);
    const parsed = row ? parseNaturalCalc(row) : null;
    if (!parsed) {
      setIssue("Не удалось прочитать сохранённый расчёт.");
      return;
    }
    setInput(parsed.input);
    setSavedId(row!.id);
    setMessage(null);
    setIssue(null);
  };

  const save = async () => {
    if (!calc.ok || !calc.value) {
      setIssue(calc.errors[0]?.message ?? "Расчёт не выполнен.");
      return;
    }
    try {
      const id = await saveNaturalCalc(
        data.project.id,
        { input, result: calc.value },
        savedId ?? undefined,
      );
      setSavedId(id);
      setMessage("Проверка естественной вентиляции сохранена.");
      setIssue(null);
      await onChanged();
    } catch (e) {
      setIssue(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = async (id: string) => {
    await deleteNaturalCalc(id);
    if (savedId === id) setSavedId(null);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Проверка естественной вентиляции</h2>
        <p className="muted small">
          Проверка располагаемого напора от теплового (стекового) и ветрового давления, расхода через приточный и
          вытяжной проёмы и требуемой эквивалентной площади проёмов. Значения справочные — {NATURAL_VENT_SOURCE}.
        </p>
        <div className="form-row">
          <label>
            Подставить из помещения проекта
            <select value="" onChange={(e) => applyRoom(e.target.value)}>
              <option value="">— выбрать помещение —</option>
              {rooms.map(({ room, result }) => (
                <option key={room.id} value={room.id}>
                  {room.number} · {room.name}
                  {result.ok && result.value ? ` — ${formatRu(result.value.exhaustM3h || result.value.supplyM3h, 0)} м³/ч` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Период года (климат проекта)
            <select value={period} onChange={(e) => applyPeriod(e.target.value as PeriodKey)}>
              <option value="warm">Тёплый (А)</option>
              <option value="cold">Холодный (Б)</option>
            </select>
          </label>
          <label>
            Система
            <input value={input.systemCode} onChange={(e) => update("systemCode", e.target.value)} />
          </label>
          <label>
            Название
            <input value={input.name} onChange={(e) => update("name", e.target.value)} />
          </label>
        </div>
        <div className="form-row">
          <NumberField label="Высота между проёмами, м" value={input.heightM} onChange={(n) => update("heightM", n)} />
          <NumberField label="Температура наружного воздуха, °C" value={input.outdoorTempC} onChange={(n) => update("outdoorTempC", n)} />
          <NumberField label="Температура внутреннего воздуха, °C" value={input.indoorTempC} onChange={(n) => update("indoorTempC", n)} />
          <NumberField label="Скорость ветра, м/с" value={input.windSpeedMs} onChange={(n) => update("windSpeedMs", n)} />
          <NumberField
            label="Аэродинамический коэффициент C_в"
            value={input.windCoefficient}
            onChange={(n) => update("windCoefficient", n)}
            hint="Положительный — ветер помогает тяге; отрицательный — противодействует"
          />
          <NumberField label="Коэффициент расхода μ" value={input.dischargeCoefficient} onChange={(n) => update("dischargeCoefficient", n)} />
        </div>
        <div className="form-row">
          <NumberField label="Площадь приточного проёма, м²" value={input.inletAreaM2} onChange={(n) => update("inletAreaM2", n)} />
          <NumberField label="Площадь вытяжного проёма, м²" value={input.outletAreaM2} onChange={(n) => update("outletAreaM2", n)} />
          <NumberField label="Требуемый расход, м³/ч" value={input.requiredFlowM3h} onChange={(n) => update("requiredFlowM3h", n)} />
          <NumberField
            label="Сопротивление тракта, Па"
            value={input.networkLossPa}
            onChange={(n) => update("networkLossPa", Math.max(0, n))}
            hint="Потери в каналах и решётках при требуемом расходе; 0 — не учитывать"
          />
        </div>
        <div className="form-row">
          <button className="primary" disabled={!calc.ok} onClick={() => void save()}>
            Сохранить проверку
          </button>
          <button
            onClick={() => {
              setInput(defaultNaturalInput());
              setSavedId(null);
              setMessage(null);
              setIssue(null);
            }}
          >
            Новый расчёт
          </button>
        </div>
        {message && <p className="ok">{message}</p>}
        {issue && <p className="warn">{issue}</p>}
        {!calc.ok && <p className="warn">{calc.errors[0]?.message ?? "Ошибка расчёта."}</p>}
      </section>

      {v && (
        <section className="card">
          <h2>Результат: {input.systemCode || "ЕВ"} — {input.name}</h2>
          <p>
            Тепловой напор: <strong>{formatRu(v.thermalPressurePa, 2)} Па</strong> · Ветровой напор:{" "}
            <strong>{formatRu(v.windPressurePa, 2)} Па</strong> · Располагаемый напор:{" "}
            <strong className={v.totalPressurePa > 0 ? "" : "warn"}>{formatRu(v.totalPressurePa, 2)} Па</strong>
          </p>
          <p>
            Расход через проёмы: <strong>{formatRu(v.flowM3h, 0)} м³/ч</strong> · Требуемый:{" "}
            <strong>{formatRu(v.requiredFlowM3h, 0)} м³/ч</strong>
            {v.flowMarginPercent !== null && (
              <>
                {" "}· запас: <strong className={v.flowMarginPercent >= 0 ? "" : "warn"}>{formatRu(v.flowMarginPercent, 0)} %</strong>
              </>
            )}
          </p>
          <p className="muted small">
            Эквивалентная площадь проёмов: {formatRu(v.equivalentAreaM2, 3)} м²
            {v.requiredEquivalentAreaM2 !== null
              ? `; требуется не менее ${formatRu(v.requiredEquivalentAreaM2, 3)} м²`
              : ""}
            . Направление: {v.direction === "up" ? "снизу вверх" : v.direction === "down" ? "сверху вниз" : "нет тяги"}.
          </p>
          <ul className="checks">
            {v.checks.map((c) => (
              <li key={c.code} className={c.ok ? "check-ok" : "check-bad"}>
                <span>{c.ok ? "✓" : "✗"}</span> {c.title}: {c.message}
              </li>
            ))}
          </ul>
          <details>
            <summary>Шаги расчёта</summary>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Формула</th>
                    <th>Подстановка</th>
                    <th>Результат</th>
                    <th>Ед.</th>
                  </tr>
                </thead>
                <tbody>
                  {v.steps.map((s, i) => (
                    <tr key={i}>
                      <td>{s.formula}</td>
                      <td className="basis">{s.substitution}</td>
                      <td>{s.result}</td>
                      <td>{s.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <ul className="issues">
            {v.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Сохранённые проверки естественной вентиляции</h2>
        {data.naturalCalcs.length === 0 ? (
          <p className="muted">Сохранённых проверок пока нет.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Система</th>
                  <th>Располагаемый напор, Па</th>
                  <th>Расход, м³/ч</th>
                  <th>Требуемый, м³/ч</th>
                  <th>Статус</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.naturalCalcs.map((row) => {
                  const p = parseNaturalCalc(row);
                  if (!p) return null;
                  return (
                    <tr key={row.id}>
                      <td>{p.input.systemCode || "—"}</td>
                      <td>{formatRu(p.result.totalPressurePa, 2)}</td>
                      <td>{formatRu(p.result.flowM3h, 0)}</td>
                      <td>{formatRu(p.result.requiredFlowM3h, 0)}</td>
                      <td className={p.result.meetsRequirements ? "ok" : "warn"}>
                        {p.result.meetsRequirements ? "выполняется" : "не выполняется"}
                      </td>
                      <td className="actions">
                        <button onClick={() => openSaved(row.id)}>Открыть</button>
                        <button onClick={() => void remove(row.id)}>Удалить</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
