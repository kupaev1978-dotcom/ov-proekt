import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { CatalogRecord } from "../catalog/schema";
import {
  calcHydraulics,
  selectPumps,
  type HydraulicBranchInput,
  type HydraulicEquipmentInput,
  type HydraulicInput,
  type HydraulicValveCandidate,
  type PumpCandidate,
  type PumpCandidateResult,
} from "../core/hydraulics";
import { formatRu } from "../core/units";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import { loadCatalogs } from "../domain/catalogService";
import { pumpCandidatesFromCatalogs, valveCandidatesFromCatalogs } from "../domain/equipment";
import { defaultHydraulicsInput, deleteHydraulicsCalc, parseHydraulicsCalc, saveHydraulicsCalc } from "../domain/hydraulicsService";
import type { ProjectData } from "../domain/projectService";
import { HYDRAULICS_DEFAULTS, HYDRAULICS_SOURCE, PIPE_MATERIALS, type PipeMaterialId } from "../norms/hydraulics";
import NumberField from "./NumberField";

function expandBranches(input: HydraulicInput): HydraulicBranchInput[] {
  const count = Math.max(1, Math.round(input.branchCount ?? 1));
  return Array.from({ length: count }, (_v, i) => ({
    name: `Ветвь ${i + 1}`,
    loadKw: input.totalLoadKw / count,
    lengthM: input.branchLengthM ?? 0,
    diameterMm: input.branchDiameterMm ?? input.mainDiameterMm,
    fittingsZeta: input.branchFittingsZeta ?? 0,
    terminalLossKPa: input.terminalLossKPa,
    equipmentLossKPa: 0,
  }));
}

function valveTitle(v: HydraulicValveCandidate): string {
  const dia = v.diameterMm !== undefined ? `Ду${v.diameterMm}` : "—";
  const src = v.demo ? " · демо" : "";
  return `${v.model} · ${dia} · Kvs ${formatRu(v.kvM3h, 2)} м³/ч${src}`;
}

export default function HydraulicsTab({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const [input, setInput] = useState<HydraulicInput>(() => defaultHydraulicsInput());
  const [savedId, setSavedId] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<CatalogRecord[] | null>(null);
  const [selectedPump, setSelectedPump] = useState<PumpCandidate | null>(null);
  const [autoValves, setAutoValves] = useState(true);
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

  const updateBranch = (index: number, patch: Partial<HydraulicBranchInput>) => {
    setInput((prev) => {
      const list = (prev.branches ?? []).slice();
      const current = list[index];
      if (!current) {
        const name = patch.name;
        if (!name) return prev;
        list.push({
          ...patch,
          name,
          loadKw: patch.loadKw ?? 0,
          lengthM: patch.lengthM ?? 0,
        });
      } else {
        list[index] = { ...current, ...patch };
      }
      return { ...prev, branches: list };
    });
    setMessage(null);
    setIssue(null);
  };

  const valveCandidates = useMemo(() => (catalogs ? valveCandidatesFromCatalogs(catalogs) : []), [catalogs]);
  const controlValves = useMemo(
    () => valveCandidates.filter((v) => v.valveType === "controlValve"),
    [valveCandidates],
  );
  const balancingValves = useMemo(
    () => valveCandidates.filter((v) => v.valveType === "balancingValve"),
    [valveCandidates],
  );
  const pumpCandidates = useMemo(() => (catalogs ? pumpCandidatesFromCatalogs(catalogs) : []), [catalogs]);

  const calc = useMemo(
    () =>
      calcHydraulics(input, {
        controlValves,
        balancingValves,
        autoSelectValves: autoValves,
      }),
    [input, controlValves, balancingValves, autoValves],
  );
  const v = calc.ok ? calc.value : null;
  const fluidTempC = input.fluidTempC ?? (input.mode === "heating" ? 70 : 7);

  const pumpResults = useMemo<PumpCandidateResult[]>(() => {
    if (!v || pumpCandidates.length === 0) return [];
    return selectPumps(pumpCandidates, {
      requiredFlowM3h: v.requiredPumpFlowM3h,
      requiredHeadM: v.requiredPumpHeadM,
      systemHeadM: v.systemHeadAtDesignM,
      motorReserve: 1.15,
      fluidTempC,
      suctionPressureKPa: input.suctionPressureKPa ?? HYDRAULICS_DEFAULTS.suctionPressureKPa,
      suctionStaticHeadM: input.suctionStaticHeadM ?? 0,
      suctionLossKPa: input.suctionLossKPa ?? 0,
      npshMarginM: input.npshMarginM ?? HYDRAULICS_DEFAULTS.npshMarginM,
    });
  }, [v, pumpCandidates, fluidTempC, input.suctionPressureKPa, input.suctionStaticHeadM, input.suctionLossKPa, input.npshMarginM]);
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

  const equipment = input.equipment ?? [];
  const setEquipment = (list: HydraulicEquipmentInput[]) => update("equipment", list);
  const branches = input.branches;
  const hasValveResults = v?.branches.some((b) => b.controlValve || b.balancingValve) ?? false;

  return (
    <>
      <section className="card">
        <h2>Гидравлика тепло- и холодоснабжения</h2>
        <p className="muted small">
          Двухтрубная схема: магистраль (подача + обратка), ветви и кольца к потребителям. Расчёт потерь давления по
          каталогам арматуры (Kv, авторитет, настройка), увязка ветвей и колец, потери в оборудовании, подбор насоса по
          кривой Q–H с КПД, мощностью и проверкой кавитации. Значения справочные — {HYDRAULICS_SOURCE}.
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
            <select
              value={input.mode}
              onChange={(e) => {
                const mode = e.target.value as "cooling" | "heating";
                setInput((prev) => ({ ...prev, mode, fluidTempC: mode === "heating" ? 70 : 7 }));
                setMessage(null);
                setIssue(null);
              }}
            >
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
          <NumberField label="Сопротивление потребителя, кПа" value={input.terminalLossKPa} onChange={(n) => update("terminalLossKPa", n)} />
          <NumberField label="Сопротивление чиллера, кПа" value={input.chillerLossKPa ?? 0} onChange={(n) => update("chillerLossKPa", n)} />
          <NumberField label="Запас напора, %" value={input.reservePercent} onChange={(n) => update("reservePercent", n)} />
          <label>
            <span>Арматура из каталогов</span>
            <span>
              <input type="checkbox" checked={autoValves} onChange={(e) => setAutoValves(e.target.checked)} />{" "}
              подбирать автоматически
            </span>
          </label>
        </div>
        {!branches && (
          <>
            <div className="form-row">
              <NumberField label="Число ветвей" value={input.branchCount ?? 1} onChange={(n) => update("branchCount", Math.max(1, Math.round(n)))} />
              <NumberField label="Длина ветви (одна труба), м" value={input.branchLengthM ?? 0} onChange={(n) => update("branchLengthM", n)} />
              <NumberField label="Диаметр ветви, мм" value={input.branchDiameterMm ?? 50} onChange={(n) => update("branchDiameterMm", n)} />
              <NumberField label="Σζ ветви" value={input.branchFittingsZeta ?? 0} onChange={(n) => update("branchFittingsZeta", n)} />
            </div>
            <div className="form-row">
              <button onClick={() => update("branches", expandBranches(input))}>Редактировать ветви по отдельности</button>
            </div>
          </>
        )}
        {branches && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Ветвь</th>
                  <th>Нагрузка, кВт</th>
                  <th>Длина, м</th>
                  <th>⌀, мм</th>
                  <th>Σζ</th>
                  <th>Потребитель, кПа</th>
                  <th>Оборудование ветви, кПа</th>
                  <th>Кольцо</th>
                  <th>Регулирующий клапан</th>
                  <th>Балансировочный клапан</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {branches.map((b, i) => (
                  <tr key={`${b.name}-${i}`}>
                    <td>
                      <input value={b.name} onChange={(e) => updateBranch(i, { name: e.target.value })} aria-label="Название ветви" />
                    </td>
                    <td>
                      <input
                        inputMode="decimal"
                        value={String(b.loadKw).replace(".", ",")}
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(",", "."));
                          if (Number.isFinite(n)) updateBranch(i, { loadKw: n });
                        }}
                        aria-label="Нагрузка ветви"
                      />
                    </td>
                    <td>
                      <input
                        inputMode="decimal"
                        value={String(b.lengthM).replace(".", ",")}
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(",", "."));
                          if (Number.isFinite(n)) updateBranch(i, { lengthM: n });
                        }}
                        aria-label="Длина ветви"
                      />
                    </td>
                    <td>
                      <input
                        inputMode="decimal"
                        value={String(b.diameterMm ?? input.branchDiameterMm ?? input.mainDiameterMm).replace(".", ",")}
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(",", "."));
                          if (Number.isFinite(n)) updateBranch(i, { diameterMm: n });
                        }}
                        aria-label="Диаметр ветви"
                      />
                    </td>
                    <td>
                      <input
                        inputMode="decimal"
                        value={String(b.fittingsZeta ?? 0).replace(".", ",")}
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(",", "."));
                          if (Number.isFinite(n)) updateBranch(i, { fittingsZeta: n });
                        }}
                        aria-label="Σζ ветви"
                      />
                    </td>
                    <td>
                      <input
                        inputMode="decimal"
                        value={String(b.terminalLossKPa ?? input.terminalLossKPa).replace(".", ",")}
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(",", "."));
                          if (Number.isFinite(n)) updateBranch(i, { terminalLossKPa: n });
                        }}
                        aria-label="Сопротивление потребителя ветви"
                      />
                    </td>
                    <td>
                      <input
                        inputMode="decimal"
                        value={String(b.equipmentLossKPa ?? 0).replace(".", ",")}
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(",", "."));
                          if (Number.isFinite(n)) updateBranch(i, { equipmentLossKPa: n });
                        }}
                        aria-label="Потери оборудования ветви"
                      />
                    </td>
                    <td>
                      <input
                        value={b.ringId ?? ""}
                        placeholder="—"
                        onChange={(e) => updateBranch(i, { ringId: e.target.value.trim() || undefined })}
                        aria-label="Кольцо"
                      />
                    </td>
                    <td>
                      <select
                        value={b.controlValve?.id ?? ""}
                        onChange={(e) => {
                          const found = controlValves.find((cv) => cv.id === e.target.value);
                          updateBranch(i, { controlValve: found });
                        }}
                        aria-label="Регулирующий клапан"
                      >
                        <option value="">Авто из каталога</option>
                        {b.controlValve && !controlValves.some((cv) => cv.id === b.controlValve?.id) && (
                          <option value={b.controlValve.id}>{valveTitle(b.controlValve)}</option>
                        )}
                        {controlValves.map((cv) => (
                          <option key={cv.id} value={cv.id}>
                            {valveTitle(cv)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        value={b.balancingValve?.id ?? ""}
                        onChange={(e) => {
                          const found = balancingValves.find((bval) => bval.id === e.target.value);
                          updateBranch(i, { balancingValve: found });
                        }}
                        aria-label="Балансировочный клапан"
                      >
                        <option value="">Авто из каталога</option>
                        {b.balancingValve && !balancingValves.some((bval) => bval.id === b.balancingValve?.id) && (
                          <option value={b.balancingValve.id}>{valveTitle(b.balancingValve)}</option>
                        )}
                        {balancingValves.map((bval) => (
                          <option key={bval.id} value={bval.id}>
                            {valveTitle(bval)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="actions">
                      <button
                        disabled={branches.length <= 1}
                        onClick={() =>
                          setInput((prev) => ({ ...prev, branches: (prev.branches ?? []).filter((_x, idx) => idx !== i) }))
                        }
                      >
                        Удалить
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="form-row">
              <button
                onClick={() => {
                  const n = (branches.length + 1);
                  const base = branches[branches.length - 1];
                  updateBranch(branches.length, {
                    name: `Ветвь ${n}`,
                    loadKw: base?.loadKw ?? 0,
                    lengthM: base?.lengthM ?? input.branchLengthM ?? 0,
                    diameterMm: base?.diameterMm ?? input.branchDiameterMm,
                    fittingsZeta: base?.fittingsZeta ?? input.branchFittingsZeta,
                    terminalLossKPa: base?.terminalLossKPa ?? input.terminalLossKPa,
                    equipmentLossKPa: 0,
                  });
                }}
              >
                Добавить ветвь
              </button>
              <button
                onClick={() => {
                  const nextCount = branches.length;
                  const totalLoad = branches.reduce((s, b) => s + b.loadKw, 0);
                  update("branches", undefined);
                  update("branchCount", nextCount);
                  if (totalLoad > 0) update("totalLoadKw", totalLoad);
                }}
              >
                Свернуть к одинаковым ветвям
              </button>
            </div>
          </div>
        )}
        <details>
          <summary>Потери в оборудовании и параметры всасывания</summary>
          <p className="muted small">
            Дополнительные потери в общем оборудовании (теплообменник, фильтр, арматура) задаются по паспортам и
            суммируются с сопротивлением чиллера и потерями труб. Параметры всасывания используются для проверки
            кавитации насоса (NPSH).
          </p>
          {equipment.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Оборудование</th>
                    <th>Потери, кПа</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {equipment.map((eq, i) => (
                    <tr key={i}>
                      <td>
                        <input
                          value={eq.name}
                          onChange={(e) =>
                            setEquipment(equipment.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)))
                          }
                          aria-label="Название оборудования"
                        />
                      </td>
                      <td>
                        <input
                          inputMode="decimal"
                          value={String(eq.pressureDropKPa).replace(".", ",")}
                          onChange={(e) => {
                            const n = Number(e.target.value.replace(",", "."));
                            if (Number.isFinite(n)) {
                              setEquipment(equipment.map((x, idx) => (idx === i ? { ...x, pressureDropKPa: n } : x)));
                            }
                          }}
                          aria-label="Потери оборудования, кПа"
                        />
                      </td>
                      <td className="actions">
                        <button onClick={() => setEquipment(equipment.filter((_x, idx) => idx !== i))}>Удалить</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="form-row">
            <button
              onClick={() => setEquipment([...equipment, { name: "Оборудование", location: "common", pressureDropKPa: 10 }])}
            >
              Добавить оборудование
            </button>
          </div>
          <div className="form-row">
            <NumberField label="Температура воды, °C" value={fluidTempC} onChange={(n) => update("fluidTempC", n)} />
            <NumberField
              label="Давление на всасывании (абс.), кПа"
              value={input.suctionPressureKPa ?? HYDRAULICS_DEFAULTS.suctionPressureKPa}
              onChange={(n) => update("suctionPressureKPa", n)}
            />
            <NumberField
              label="Подпор на всасывании, м"
              value={input.suctionStaticHeadM ?? 0}
              onChange={(n) => update("suctionStaticHeadM", n)}
            />
            <NumberField
              label="Потери всасывающей линии, кПа"
              value={input.suctionLossKPa ?? 0}
              onChange={(n) => update("suctionLossKPa", n)}
            />
            <NumberField
              label="Запас NPSH, м"
              value={input.npshMarginM ?? HYDRAULICS_DEFAULTS.npshMarginM}
              onChange={(n) => update("npshMarginM", n)}
            />
          </div>
          <div className="form-row">
            <NumberField
              label="Минимальный авторитет клапана"
              value={input.controlValveAuthorityMin ?? HYDRAULICS_DEFAULTS.controlValveAuthorityMin}
              onChange={(n) => update("controlValveAuthorityMin", n)}
            />
            <NumberField
              label="Допустимая невязка увязки, %"
              value={input.ringTolerancePercent ?? HYDRAULICS_DEFAULTS.ringTolerancePercent}
              onChange={(n) => update("ringTolerancePercent", n)}
            />
          </div>
        </details>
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
              {formatRu(v.main.pipeLossPa, 0)} Па. Общее оборудование: {formatRu(v.commonEquipmentLossPa ?? v.chillerLossPa, 0)} Па. Свойства воды: ρ = {formatRu(v.densityKgM3, 0)} кг/м³, c = {formatRu(v.specificHeatKJkgK, 3)} кДж/(кг·К).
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
                    <th>Kv треб., м³/ч</th>
                    <th>Кольцо</th>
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
                      <td>{b.ringId ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {hasValveResults && (
              <>
                <h3>Арматура и настройка</h3>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Ветвь</th>
                        <th>Тип</th>
                        <th>Модель</th>
                        <th>Kvs, м³/ч</th>
                        <th>Δp, Па</th>
                        <th>Авторитет</th>
                        <th>Настройка</th>
                        <th>Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {v.branches.flatMap((b) => {
                        const rows: ReactElement[] = [];
                        if (b.controlValve) {
                          rows.push(
                            <tr key={`${b.name}-cv`} className={b.controlValve.ok ? "" : "row-error"}>
                              <td>{b.name}</td>
                              <td>Регулирующий</td>
                              <td>
                                {b.controlValve.valve.model}
                                <div className="muted small">{catalogSourceText(b.controlValve.valve)}</div>
                              </td>
                              <td>{formatRu(b.controlValve.valve.kvM3h, 2)}</td>
                              <td>{formatRu(b.controlValve.pressurePa, 0)}</td>
                              <td>{b.controlValve.authority !== null ? formatRu(b.controlValve.authority, 2) : "—"}</td>
                              <td>—</td>
                              <td className="basis">
                                {b.controlValve.ok ? <span className="ok">подобран</span> : <span className="warn">{b.controlValve.issues[0] ?? "не проходит"}</span>}
                              </td>
                            </tr>,
                          );
                        }
                        if (b.balancingValve) {
                          rows.push(
                            <tr key={`${b.name}-bv`} className={b.balancingValve.ok ? "" : "row-error"}>
                              <td>{b.name}</td>
                              <td>Балансировочный</td>
                              <td>
                                {b.balancingValve.valve.model}
                                <div className="muted small">{catalogSourceText(b.balancingValve.valve)}</div>
                              </td>
                              <td>{formatRu(b.balancingValve.valve.kvM3h, 2)}</td>
                              <td>{formatRu(b.balancingValve.pressurePa, 0)}</td>
                              <td>{b.balancingValve.authority !== null ? formatRu(b.balancingValve.authority, 2) : "—"}</td>
                              <td>
                                {b.balancingValve.setting !== null
                                  ? `${formatRu(b.balancingValve.setting, 2)} ${b.balancingValve.settingUnit}`
                                  : "—"}
                                {b.balancingValve.settingPercent !== null && (
                                  <div className="muted small">{formatRu(b.balancingValve.settingPercent, 0)} % хода</div>
                                )}
                              </td>
                              <td className="basis">
                                {b.balancingValve.ok ? <span className="ok">подобран</span> : <span className="warn">{b.balancingValve.issues[0] ?? "не проходит"}</span>}
                              </td>
                            </tr>,
                          );
                        }
                        return rows;
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {(v.equipmentLosses?.length ?? 0) > 0 && (
              <>
                <h3>Потери в оборудовании</h3>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Контур</th>
                        <th>Оборудование</th>
                        <th>Потери, Па</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.equipmentLosses ?? []).map((e, i) => (
                        <tr key={i}>
                          <td>{e.scope === "common" ? "Общий" : `Ветвь «${e.branchName ?? "—"}»`}</td>
                          <td>{e.name}</td>
                          <td>{formatRu(e.pressurePa, 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {(v.rings?.length ?? 0) > 0 && (
              <>
                <h3>Увязка колец</h3>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Кольцо</th>
                        <th>Ветви</th>
                        <th>Расход расч., м³/ч</th>
                        <th>Естественное распределение, м³/ч</th>
                        <th>Невязка естественная, %</th>
                        <th>Невязка после настройки, %</th>
                        <th>Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.rings ?? []).map((r) => (
                        <tr key={r.ringId} className={r.ok ? "" : "row-error"}>
                          <td>{r.ringId}</td>
                          <td>{r.branchNames.join(", ")}</td>
                          <td>{formatRu(r.totalDesignFlowM3h, 2)}</td>
                          <td>{r.branches.map((b) => `${b.branchName}: ${formatRu(b.naturalFlowM3h, 2)}`).join("; ")}</td>
                          <td>{formatRu(r.maxNaturalMismatchPercent, 1)}</td>
                          <td>{formatRu(r.maxFinalMismatchPercent, 1)}</td>
                          <td>{r.ok ? <span className="ok">увязано</span> : <span className="warn">не увязано</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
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
              каталогов насосов проверяются по кривой Q–H, рабочей точке, КПД, мощности двигателя и кавитационному запасу
              (NPSHa = {formatRu(pumpResults[0]?.npshAvailableM ?? 0, 2)} м при t = {formatRu(fluidTempC, 1)} °C).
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
                      <th>N треб., кВт</th>
                      <th>NPSHa / NPSHr, м</th>
                      <th>Кавитация</th>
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
                        <td>{formatRu(r.efficiencyPercent, 0)}</td>
                        <td>
                          {r.workingQ_M3h !== null && r.workingH_M !== null
                            ? `${formatRu(r.workingQ_M3h, 2)} м³/ч; ${formatRu(r.workingH_M, 2)} м`
                            : "—"}
                        </td>
                        <td>{r.requiredMotorKw !== null ? formatRu(r.requiredMotorKw, 2) : "—"}</td>
                        <td>
                          {r.npshAvailableM !== null ? formatRu(r.npshAvailableM, 2) : "—"} /{" "}
                          {r.npshRequiredM !== null ? formatRu(r.npshRequiredM, 2) : "нет данных"}
                        </td>
                        <td className={r.cavitationOk ? "" : "warn"}>
                          {!r.cavitationChecked
                            ? "не проверялась"
                            : r.cavitationOk
                              ? `запас ${formatRu(r.npshMarginM ?? 0, 2)} м`
                              : "недостаточен"}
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
              <>
                <p className="muted small">
                  Выбран насос: <strong>{selectedPump.model}</strong> ({catalogManufacturer(selectedPump)}).{" "}
                  {catalogSourceText(selectedPump)}. Сохраните расчёт, чтобы закрепить выбор.
                </p>
                {selectedResult && (
                  <ul className="checks">
                    {selectedResult.checks.map((c) => (
                      <li key={c.code} className={c.ok ? "check-ok" : "check-bad"}>
                        <span>{c.ok ? "✓" : "✗"}</span> {c.title}: {c.message}
                      </li>
                    ))}
                  </ul>
                )}
              </>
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
