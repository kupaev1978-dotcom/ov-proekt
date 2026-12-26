import { useEffect, useMemo, useState } from "react";
import type { CatalogRecord } from "../catalog/schema";
import { calcHydraulics, selectPumps, type HydraulicInput, type PumpCandidate, type PumpCandidateResult } from "../core/hydraulics";
import { formatRu } from "../core/units";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import { loadCatalogs } from "../domain/catalogService";
import { pumpCandidatesFromCatalogs } from "../domain/equipment";
import { defaultHydraulicsInput, deleteHydraulicsCalc, parseHydraulicsCalc, saveHydraulicsCalc } from "../domain/hydraulicsService";
import type { ProjectData } from "../domain/projectService";
import { HYDRAULICS_SOURCE, PIPE_MATERIALS, type PipeMaterialId } from "../norms/hydraulics";
import NumberField from "./NumberField";

export default function HydraulicsTab({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const [input, setInput] = useState<HydraulicInput>(() => defaultHydraulicsInput());
  const [savedId, setSavedId] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<CatalogRecord[] | null>(null);
  const [selectedPump, setSelectedPump] = useState<PumpCandidate | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [issue, setIssue] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void loadCatalogs().then((list) => {
      if (alive) setCatalogs(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const update = <K extends keyof HydraulicInput>(key: K, value: HydraulicInput[K]) => {
    setInput((prev) => ({ ...prev, [key]: value }));
    setMessage(null);
    setIssue(null);
  };

  const calc = useMemo(() => calcHydraulics(input), [input]);
  const v = calc.ok ? calc.value : null;
  const pumpCandidates = useMemo(() => (catalogs ? pumpCandidatesFromCatalogs(catalogs) : []), [catalogs]);
  const pumpResults = useMemo<PumpCandidateResult[]>(() => {
    if (!v || pumpCandidates.length === 0) return [];
    return selectPumps(pumpCandidates, {
      requiredFlowM3h: v.requiredPumpFlowM3h,
      requiredHeadM: v.requiredPumpHeadM,
      systemHeadM: v.systemHeadAtDesignM,
      motorReserve: 1.15,
      fluidTempC: input.mode === "heating" ? 70 : 7,
    });
  }, [v, pumpCandidates, input.mode]);
  const selectedResult = selectedPump ? pumpResults.find((r) => r.item.id === selectedPump.id) ?? null : null;

  const openSaved = (id: string) => {
    const row = data.hydraulicsCalcs.find((r) => r.id === id);
    const parsed = row ? parseHydraulicsCalc(row) : null;
    if (!parsed) {
      setIssue("Не удалось прочитать сохранённый расчёт.");
      return;
    }
    setInput(parsed.input);
    setSavedId(row!.id);
    setSelectedPump(parsed.selectedPump?.item ?? null);
    setMessage(null);
    setIssue(null);
  };

  const save = async () => {
    if (!calc.ok || !calc.value) {
      setIssue(calc.errors[0]?.message ?? "Расчёт не выполнен.");
      return;
    }
    try {
      const id = await saveHydraulicsCalc(
        data.project.id,
        {
          input,
          result: calc.value,
          selectedPump: selectedResult ?? (selectedPump ? pumpResults.find((r) => r.item.id === selectedPump.id) ?? null : null),
          pumpAlternatives: pumpResults.filter((r) => r.ok && r.item.id !== selectedPump?.id).slice(0, 5),
        },
        savedId ?? undefined,
      );
      setSavedId(id);
      setMessage("Гидравлический расчёт сохранён.");
      setIssue(null);
      await onChanged();
    } catch (e) {
      setIssue(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = async (id: string) => {
    await deleteHydraulicsCalc(id);
    if (savedId === id) setSavedId(null);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Гидравлика тепло- и холодоснабжения</h2>
        <p className="muted small">
          Двухтрубная схема: магистраль (подача + обратка) и ветви к потребителям. Расчёт потерь давления, требуемого
          напора и Kv балансировочных клапанов, подбор насоса по каталогу. Значения справочные — {HYDRAULICS_SOURCE}.
        </p>
        <div className="form-row">
          <label>
            Система
            <input value={input.systemCode} onChange={(e) => update("systemCode", e.target.value)} />
          </label>
          <label>
            Название
            <input value={input.name} onChange={(e) => update("name", e.target.value)} />
          </label>
          <label>
            Режим
            <select value={input.mode} onChange={(e) => update("mode", e.target.value as "cooling" | "heating")}>
              <option value="cooling">Холодоснабжение</option>
              <option value="heating">Теплоснабжение</option>
            </select>
          </label>
          <label>
            Материал труб
            <select value={input.materialId} onChange={(e) => update("materialId", e.target.value as PipeMaterialId)}>
              {PIPE_MATERIALS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} (шероховатость {m.roughnessMm} мм)
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-row">
          <NumberField label="Нагрузка, кВт" value={input.totalLoadKw} onChange={(n) => update("totalLoadKw", n)} />
          <NumberField label="Перепад температур ΔT, К" value={input.deltaTK} onChange={(n) => update("deltaTK", n)} />
          <NumberField label="Длина магистрали (одна труба), м" value={input.mainLengthM} onChange={(n) => update("mainLengthM", n)} />
          <NumberField label="Диаметр магистрали, мм" value={input.mainDiameterMm} onChange={(n) => update("mainDiameterMm", n)} />
          <NumberField label="Σζ магистрали" value={input.mainFittingsZeta ?? 0} onChange={(n) => update("mainFittingsZeta", n)} />
        </div>
        <div className="form-row">
          <NumberField label="Число ветвей" value={input.branchCount ?? 1} onChange={(n) => update("branchCount", Math.max(1, Math.round(n)))} />
          <NumberField label="Длина ветви (одна труба), м" value={input.branchLengthM ?? 0} onChange={(n) => update("branchLengthM", n)} />
          <NumberField label="Диаметр ветви, мм" value={input.branchDiameterMm ?? 50} onChange={(n) => update("branchDiameterMm", n)} />
          <NumberField label="Σζ ветви" value={input.branchFittingsZeta ?? 0} onChange={(n) => update("branchFittingsZeta", n)} />
          <NumberField label="Сопротивление потребителя, кПа" value={input.terminalLossKPa} onChange={(n) => update("terminalLossKPa", n)} />
          <NumberField label="Сопротивление чиллера, кПа" value={input.chillerLossKPa ?? 0} onChange={(n) => update("chillerLossKPa", n)} />
          <NumberField label="Запас напора, %" value={input.reservePercent} onChange={(n) => update("reservePercent", n)} />
        </div>
        <div className="form-row">
          <button className="primary" disabled={!calc.ok} onClick={() => void save()}>
            Сохранить расчёт
          </button>
          <button
            onClick={() => {
              setInput(defaultHydraulicsInput());
              setSavedId(null);
              setSelectedPump(null);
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
        <>
          <section className="card">
            <h2>Результат: {input.systemCode || "ХС"} — {input.name}</h2>
            <p>
              Расход воды: <strong>{formatRu(v.totalFlowM3h, 2)} м³/ч</strong> · Требуемый напор насоса:{" "}
              <strong>{formatRu(v.requiredPumpHeadM, 2)} м вод. ст.</strong> ({formatRu(v.requiredPumpHeadPa, 0)} Па) · Худшая ветвь:{" "}
              <strong>{v.worstBranchName}</strong>
            </p>
            <p className="muted small">
              Магистраль ⌀{formatRu(v.main.diameterMm, 0)} мм: v = {formatRu(v.main.velocityMs, 2)} м/с, потери подача+обратка{" "}
              {formatRu(v.main.pipeLossPa, 0)} Па. Свойства воды: ρ = {formatRu(v.densityKgM3, 0)} кг/м³, c = {formatRu(v.specificHeatKJkgK, 3)} кДж/(кг·К).
            </p>
            <ul className="checks">
              {v.checks.map((c) => (
                <li key={c.code} className={c.ok ? "check-ok" : "check-bad"}>
                  <span>{c.ok ? "✓" : "✗"}</span> {c.title}: {c.message}
                </li>
              ))}
            </ul>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ветвь</th>
                    <th>Нагрузка, кВт</th>
                    <th>Расход, м³/ч</th>
                    <th>⌀, мм</th>
                    <th>v, м/с</th>
                    <th>Потери ветви, Па</th>
                    <th>Клапан: Δp, Па</th>
                    <th>Kv, м³/ч</th>
                  </tr>
                </thead>
                <tbody>
                  {v.branches.map((b) => (
                    <tr key={b.name}>
                      <td>{b.name}</td>
                      <td>{formatRu(b.loadKw, 1)}</td>
                      <td>{formatRu(b.flowM3h, 2)}</td>
                      <td>{formatRu(b.diameterMm, 0)}</td>
                      <td className={b.velocityOk ? "" : "warn"}>{formatRu(b.velocityMs, 2)}</td>
                      <td>{formatRu(b.totalBranchLossPa, 0)}</td>
                      <td>{formatRu(b.balancingValvePressurePa, 0)}</td>
                      <td>{b.balancingKvRequired !== null ? formatRu(b.balancingKvRequired, 2) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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

          <section className="card">
            <h2>Подбор насоса</h2>
            <p className="muted small">
              Требуется {formatRu(v.requiredPumpFlowM3h, 2)} м³/ч при напоре {formatRu(v.requiredPumpHeadM, 2)} м. Кандидаты из
              каталогов насосов проверяются по кривой Q–H, рабочей точке и мощности двигателя.
            </p>
            {!catalogs ? (
              <p className="muted">Загрузка каталогов…</p>
            ) : pumpResults.length === 0 ? (
              <p className="muted">В каталогах нет насосов.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Модель</th>
                      <th>Q ном., м³/ч</th>
                      <th>H ном., м</th>
                      <th>N, кВт</th>
                      <th>КПД, %</th>
                      <th>Рабочая точка</th>
                      <th>Статус</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {pumpResults.slice(0, 15).map((r) => (
                      <tr key={r.item.id} className={r.ok ? "" : "row-error"}>
                        <td>
                          <strong>{r.item.model}</strong>
                          <div className="muted small">{catalogSourceText(r.item)}</div>
                        </td>
                        <td>{formatRu(r.item.flowM3h, 1)}</td>
                        <td>{formatRu(r.item.headM, 1)}</td>
                        <td>{formatRu(r.item.powerKw, 2)}</td>
                        <td>{formatRu(r.item.efficiency * 100, 0)}</td>
                        <td>
                          {r.workingQ_M3h !== null && r.workingH_M !== null
                            ? `${formatRu(r.workingQ_M3h, 2)} м³/ч; ${formatRu(r.workingH_M, 2)} м`
                            : "—"}
                        </td>
                        <td className="basis">
                          {r.ok ? <span className="ok">подобран</span> : <span className="warn">{r.issues[0] ?? "не проходит"}</span>}
                        </td>
                        <td className="actions">
                          <button
                            className={selectedPump?.id === r.item.id ? "primary" : ""}
                            disabled={!r.ok}
                            onClick={() => setSelectedPump(r.item)}
                          >
                            Выбрать
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {selectedPump && (
              <p className="muted small">
                Выбран насос: <strong>{selectedPump.model}</strong> ({catalogManufacturer(selectedPump)}).{" "}
                {catalogSourceText(selectedPump)}. Сохраните расчёт, чтобы закрепить выбор.
              </p>
            )}
          </section>
        </>
      )}

      <section className="card">
        <h2>Сохранённые гидравлические расчёты</h2>
        {data.hydraulicsCalcs.length === 0 ? (
          <p className="muted">Сохранённых расчётов пока нет.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Система</th>
                  <th>Расход, м³/ч</th>
                  <th>Напор, м</th>
                  <th>Насос</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.hydraulicsCalcs.map((row) => {
                  const p = parseHydraulicsCalc(row);
                  if (!p) return null;
                  return (
                    <tr key={row.id}>
                      <td>{p.input.systemCode || "—"}</td>
                      <td>{formatRu(p.result.requiredPumpFlowM3h, 2)}</td>
                      <td>{formatRu(p.result.requiredPumpHeadM, 2)}</td>
                      <td>
                        {p.selectedPump ? (
                          <>
                            <strong>{p.selectedPump.item.model}</strong>
                            <div className="muted small">
                              {catalogManufacturer(p.selectedPump.item)} · {catalogSourceText(p.selectedPump.item)}
                            </div>
                          </>
                        ) : (
                          "—"
                        )}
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
