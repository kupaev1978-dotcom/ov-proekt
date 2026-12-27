import { useEffect, useMemo, useState } from "react";
import type { AirPeriod, AirScheme, HumidificationMode, RecoveryMode, AirTreatmentResult } from "../core/airHandling";
import type { CatalogRecord } from "../catalog/schema";
import { formatRu } from "../core/units";
import { loadCatalogs } from "../domain/catalogService";
import type { ProjectData } from "../domain/projectService";
import { updateProjectAirHandling } from "../domain/projectService";
import {
  AIR_PERIODS,
  AIR_PERIOD_LABELS,
  AIR_SCHEME_LABELS,
  HUMIDIFICATION_LABELS,
  RECOVERY_MODE_LABELS,
  STAGE_SHORT_LABELS,
  calcRoomAirTreatmentAll,
  resolveAirHandling,
} from "../domain/airTreatment";
import IDChart, { type IDChartPoint } from "./IDChart";
import AirCoilPicker from "./AirCoilPicker";

function parseNum(value: string, fallback: number): number {
  const n = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function stageLoadText(r: AirTreatmentResult, index: number): string {
  const s = r.stages[index];
  if (!s) return "—";
  if (s.kind === "mixing") return "—";
  if (s.kind === "recovery") {
    return s.loadW >= 0 ? `экономия ${formatRu(s.loadW / 1000, 2)} кВт` : `нагрев ${formatRu(-s.loadW / 1000, 2)} кВт`;
  }
  return `${s.loadW >= 0 ? "+" : "−"}${formatRu(Math.abs(s.loadW) / 1000, 2)} кВт`;
}

export default function AirTreatmentTab({
  data,
  onChanged,
}: {
  data: ProjectData;
  onChanged: () => Promise<void>;
}) {
  const saved = resolveAirHandling(data.project);
  const [scheme, setScheme] = useState<AirScheme>(saved.scheme);
  const [etaPercent, setEtaPercent] = useState(String(Math.round(saved.recoveryEfficiency * 100)));
  const [recoveryMode, setRecoveryMode] = useState<RecoveryMode>(saved.recoveryMode);
  const [recSharePercent, setRecSharePercent] = useState(String(Math.round(saved.recirculationShare * 100)));
  const [humidification, setHumidification] = useState<HumidificationMode>(saved.humidification);
  const [savedFlag, setSavedFlag] = useState(false);

  const candidates = data.summary.rooms.filter(
    (r) => r.result.ok && r.result.value !== null && r.result.value.supplyM3h > 0,
  );
  const [roomIdState, setRoomIdState] = useState<string>(candidates[0]?.room.id ?? "");
  const roomId = candidates.some((c) => c.room.id === roomIdState) ? roomIdState : candidates[0]?.room.id ?? "";
  const [period, setPeriod] = useState<AirPeriod>("warm");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<CatalogRecord[] | null>(null);
  useEffect(() => {
    let alive = true;
    void loadCatalogs()
      .then((list) => {
        if (alive) setCatalogs(list);
      })
      .catch(() => {
        if (alive) setCatalogs([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const settings = useMemo(
    () => ({
      scheme,
      recoveryEfficiency: clamp(parseNum(etaPercent, 60) / 100, 0, 0.95),
      recoveryMode,
      recirculationShare: clamp(parseNum(recSharePercent, 0) / 100, 0, 0.9),
      humidification,
    }),
    [scheme, etaPercent, recoveryMode, recSharePercent, humidification],
  );

  const current = candidates.find((c) => c.room.id === roomId) ?? null;

  const results = useMemo(() => {
    if (!current) return null;
    return calcRoomAirTreatmentAll(current.room, data.climate, settings);
  }, [current, data.climate, settings]);

  const res = results ? results[period] : null;

  const points: IDChartPoint[] = useMemo(() => {
    if (!res || !res.ok || !res.value) return [];
    const r = res.value;
    const chain: IDChartPoint[] = [
      { key: "outdoor", label: "Н", state: r.outdoor, kind: "outdoor" },
      ...r.stages.map((s, i) => ({
        key: `stage-${i}`,
        label: STAGE_SHORT_LABELS[s.kind] ?? s.kind,
        state: s.to,
        kind: "stage" as const,
      })),
    ];
    if (chain.length === 1) {
      chain.push({ key: "supply", label: "П", state: r.supply, kind: "supply" });
    } else {
      const last = chain[chain.length - 1]!;
      chain[chain.length - 1] = { ...last, key: "supply", label: "П", state: r.supply, kind: "supply" };
    }
    chain.push({ key: "indoor", label: "В", state: r.indoor, kind: "indoor" });
    return chain;
  }, [res]);

  const selectedPoint = points.find((p) => p.key === selectedKey) ?? null;

  const save = async () => {
    await updateProjectAirHandling(data.project.id, settings);
    setSavedFlag(true);
    await onChanged();
  };

  if (candidates.length === 0) {
    return (
      <section className="card">
        <h2>Обработка воздуха и i-d диаграмма</h2>
        <p className="muted">В проекте нет помещений с приточным расходом — обработка воздуха не рассчитывается.</p>
      </section>
    );
  }

  return (
    <>
      <section className="card">
        <h2>Обработка воздуха и i-d диаграмма</h2>
        <p className="muted small">
          Расчёт по стационарным параметрам трёх периодов; плотность воздуха 1,2 кг/м³. Справочные параметры и
          допущения — в отчёте. Выберите помещение и схему обработки.
        </p>
        <div className="form-row">
          <label>
            Помещение
            <select value={roomId} onChange={(e) => { setRoomIdState(e.target.value); setSelectedKey(null); }}>
              {candidates.map(({ room, result }) => (
                <option key={room.id} value={room.id}>
                  {room.number} · {room.name} · {formatRu(result.value!.supplyM3h, 0)} м³/ч
                </option>
              ))}
            </select>
          </label>
          <label>
            Схема обработки
            <select value={scheme} onChange={(e) => { setScheme(e.target.value as AirScheme); setSavedFlag(false); }}>
              {(Object.keys(AIR_SCHEME_LABELS) as AirScheme[]).map((s) => (
                <option key={s} value={s}>
                  {AIR_SCHEME_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {scheme === "recirculation" && (
          <div className="form-row">
            <label>
              Доля рециркуляции, %
              <input
                value={recSharePercent}
                onChange={(e) => { setRecSharePercent(e.target.value); setSavedFlag(false); }}
                inputMode="decimal"
              />
            </label>
          </div>
        )}
        {scheme === "recuperation" && (
          <div className="form-row">
            <label>
              КПД рекуперации, %
              <input
                value={etaPercent}
                onChange={(e) => { setEtaPercent(e.target.value); setSavedFlag(false); }}
                inputMode="decimal"
              />
            </label>
            <label>
              Режим рекуперации
              <select value={recoveryMode} onChange={(e) => { setRecoveryMode(e.target.value as RecoveryMode); setSavedFlag(false); }}>
                {(Object.keys(RECOVERY_MODE_LABELS) as RecoveryMode[]).map((m) => (
                  <option key={m} value={m}>
                    {RECOVERY_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="form-row">
          <label>
            Увлажнение
            <select value={humidification} onChange={(e) => { setHumidification(e.target.value as HumidificationMode); setSavedFlag(false); }}>
              {(Object.keys(HUMIDIFICATION_LABELS) as HumidificationMode[]).map((m) => (
                <option key={m} value={m}>
                  {HUMIDIFICATION_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button className="primary" onClick={() => void save()}>
          Сохранить схему
        </button>
        {savedFlag && <span className="ok"> · сохранено</span>}
      </section>

      {current && results && res && (
        <section className="card">
          <h2>
            {current.room.number} · {current.room.name}
          </h2>
          <div className="tabs period-tabs">
            {AIR_PERIODS.map((p) => (
              <button
                key={p}
                className={p === period ? "active" : ""}
                onClick={() => {
                  setPeriod(p);
                  setSelectedKey(null);
                }}
              >
                {AIR_PERIOD_LABELS[p]}
              </button>
            ))}
          </div>

          {!res.ok || !res.value ? (
            <p className="warn">{res.errors[0]?.message ?? "Ошибка расчёта обработки воздуха."}</p>
          ) : (
            <>
              <p className="muted small">
                {AIR_PERIOD_LABELS[period]}: t_н = {formatRu(res.value.outdoor.tC, 1)} °C, d_н ={" "}
                {formatRu(res.value.outdoor.dKgKg * 1000, 2)} г/кг; t_в = {formatRu(res.value.indoor.tC, 1)} °C; t_пр ={" "}
                {formatRu(res.value.supply.tC, 1)} °C, d_пр = {formatRu(res.value.supply.dKgKg * 1000, 2)} г/кг
                (цель {formatRu(res.value.targetTC, 1)} °C / {formatRu(res.value.targetDKgKg * 1000, 2)} г/кг).
              </p>

              <div className="id-chart-wrap">
                <IDChart
                  points={points}
                  pressurePa={data.climate.pressurePa}
                  selectedKey={selectedKey}
                  onSelect={setSelectedKey}
                />
              </div>
              <p className="muted small">
                Нажмите на точку диаграммы, чтобы увидеть её параметры. Линии: тонкие — φ = const (крайняя правая —
                100 %), штриховые — h = const.
              </p>
              {selectedPoint && (
                <p className="id-info">
                  <strong>{selectedPoint.label}</strong>: t = {formatRu(selectedPoint.state.tC, 1)} °C · d ={" "}
                  {formatRu(selectedPoint.state.dKgKg * 1000, 2)} г/кг · φ = {formatRu(selectedPoint.state.phi * 100, 0)} % · h ={" "}
                  {formatRu(selectedPoint.state.hKJkg, 1)} кДж/кг · ρ = {formatRu(selectedPoint.state.rhoKgM3, 3)} кг/м³
                </p>
              )}

              <p>
                Нагрев: <strong>{formatRu(res.value.heatingW / 1000, 2)} кВт</strong> · Охлаждение:{" "}
                <strong>{formatRu(res.value.coolingW / 1000, 2)} кВт</strong> · Увлажнение:{" "}
                <strong>{formatRu(res.value.humidificationKgH, 2)} кг/ч</strong> · Конденсат:{" "}
                <strong>{formatRu(res.value.condensateKgH, 2)} кг/ч</strong> · Рекуперация:{" "}
                <strong>{formatRu(res.value.recoveryW / 1000, 2)} кВт</strong>
              </p>

              <h3>Этапы обработки</h3>
              {res.value.stages.length === 0 ? (
                <p className="muted">Обработка не требуется: параметры наружного воздуха совпадают с требуемыми.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Этап</th>
                        <th>Вход</th>
                        <th>Выход</th>
                        <th>Нагрузка</th>
                        <th>Тепло-/хладоноситель, м³/ч</th>
                        <th>Влага, кг/ч</th>
                      </tr>
                    </thead>
                    <tbody>
                      {res.value.stages.map((s, i) => (
                        <tr key={i}>
                          <td>{s.title}</td>
                          <td>
                            {formatRu(s.from.tC, 1)} °C / {formatRu(s.from.dKgKg * 1000, 2)} г/кг
                          </td>
                          <td>
                            {formatRu(s.to.tC, 1)} °C / {formatRu(s.to.dKgKg * 1000, 2)} г/кг
                          </td>
                          <td>{stageLoadText(res.value!, i)}</td>
                          <td>{s.mediumFlowM3h !== undefined ? formatRu(s.mediumFlowM3h, 3) : "—"}</td>
                          <td>{s.moistureKgH !== undefined ? formatRu(s.moistureKgH, 2) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h3>Проверки</h3>
              <ul className="checks">
                {res.value.checks.map((c) => (
                  <li key={c.code} className={c.ok ? "check-ok" : "check-bad"}>
                    <span>{c.ok ? "✓" : "✗"}</span> <strong>{c.title}.</strong> {c.message}
                  </li>
                ))}
              </ul>
              {res.value.warnings.length > 0 && (
                <ul className="issues">
                  {res.value.warnings.map((w, i) => (
                    <li key={i}>{w.message}</li>
                  ))}
                </ul>
              )}
            </>
          )}

          <h3>Сводка по периодам</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Период</th>
                  <th>t_н, °C</th>
                  <th>t_пр, °C</th>
                  <th>d_пр, г/кг</th>
                  <th>Нагрев, кВт</th>
                  <th>Охлаждение, кВт</th>
                  <th>Увлажн., кг/ч</th>
                  <th>Конденсат, кг/ч</th>
                  <th>Рекуперация, кВт</th>
                </tr>
              </thead>
              <tbody>
                {AIR_PERIODS.map((p) => {
                  const rp = results[p];
                  if (!rp.ok || !rp.value) {
                    return (
                      <tr key={p}>
                        <td>{AIR_PERIOD_LABELS[p]}</td>
                        <td colSpan={8}>{rp.errors[0]?.message ?? "ошибка"}</td>
                      </tr>
                    );
                  }
                  const v = rp.value;
                  return (
                    <tr key={p} className={p === period ? "row-active" : ""}>
                      <td>{AIR_PERIOD_LABELS[p]}</td>
                      <td>{formatRu(v.outdoor.tC, 1)}</td>
                      <td>{formatRu(v.supply.tC, 1)}</td>
                      <td>{formatRu(v.supply.dKgKg * 1000, 2)}</td>
                      <td>{formatRu(v.heatingW / 1000, 2)}</td>
                      <td>{formatRu(v.coolingW / 1000, 2)}</td>
                      <td>{formatRu(v.humidificationKgH, 2)}</td>
                      <td>{formatRu(v.condensateKgH, 2)}</td>
                      <td>{formatRu(v.recoveryW / 1000, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {current && results && (
        <AirCoilPicker
          data={data}
          onChanged={onChanged}
          room={current.room}
          results={results}
          catalogs={catalogs}
        />
      )}
    </>
  );
}
