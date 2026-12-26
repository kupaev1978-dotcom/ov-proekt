import { useEffect, useMemo, useState } from "react";
import {
  FAN_EXECUTION_LABELS,
  FAN_TYPE_LABELS,
  GRILLE_TYPE_LABELS,
  type CatalogRecord,
  type FanExecution,
  type FanType,
  type GrilleType,
} from "../catalog/schema";
import {
  selectAhus,
  selectFans,
  selectGrilles,
  type AhuCandidateResult,
  type FanSelectionCandidateResult,
  type GrilleCandidateResult,
} from "../core/equipmentSelection";
import { calcNetwork } from "../domain/ductNetwork";
import { deleteSelection, loadCatalogs, saveSelection } from "../domain/catalogService";
import {
  ahuCandidatesFromCatalogs,
  fanCandidatesFromCatalogs,
  grilleCandidatesFromCatalogs,
  parseSavedSelection,
  type SavedAhuSelection,
  type SavedFanSelection,
  type SavedGrilleSelection,
} from "../domain/equipment";
import type { ProjectData } from "../domain/projectService";
import { formatRu } from "../core/units";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import FanCurveChart from "./FanCurveChart";

function parseNumStr(s: string, fallback: number): number {
  const n = Number(s.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

function parseOptNum(s: string): number | undefined {
  const t = s.trim();
  if (!t) return undefined;
  const n = Number(t.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function optText(v: number | undefined | null, digits: number, unit = ""): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return "нет данных";
  return `${formatRu(v, digits)}${unit ? ` ${unit}` : ""}`;
}

function networkKey(code: string, kind: string): string {
  return `${kind}:${code}`;
}

function useNetworks(data: ProjectData) {
  return useMemo(
    () =>
      data.networks
        .map((network) => ({ network, net: calcNetwork(network) }))
        .filter((x) => x.net.totalFlowM3h > 0),
    [data.networks],
  );
}

export default function EquipmentTab({
  data,
  onChanged,
}: {
  data: ProjectData;
  onChanged: () => Promise<void>;
}) {
  const [catalogs, setCatalogs] = useState<CatalogRecord[] | null>(null);
  const [sub, setSub] = useState<"fan" | "ahu" | "grille">("fan");

  useEffect(() => {
    let alive = true;
    void loadCatalogs().then((list) => {
      if (alive) setCatalogs(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <>
      <section className="card">
        <h2>Подбор оборудования</h2>
        <p className="muted small">
          Подбор по каталогам: встроенный демонстрационный каталог и загруженные каталоги. Расход и требуемый напор
          берутся из рассчитанной сети (вкладка «Сеть»). Недемонстрационные каталоги — на вкладке «Каталоги».
        </p>
        <div className="tabs">
          <button className={sub === "fan" ? "active" : ""} onClick={() => setSub("fan")}>
            Вентилятор
          </button>
          <button className={sub === "ahu" ? "active" : ""} onClick={() => setSub("ahu")}>
            Центральная установка
          </button>
          <button className={sub === "grille" ? "active" : ""} onClick={() => setSub("grille")}>
            Решётки и диффузоры
          </button>
        </div>
      </section>

      {!catalogs ? (
        <section className="card">
          <p className="muted">Загрузка каталогов…</p>
        </section>
      ) : sub === "fan" ? (
        <FanPicker data={data} catalogs={catalogs} onChanged={onChanged} />
      ) : sub === "ahu" ? (
        <AhuPicker data={data} catalogs={catalogs} onChanged={onChanged} />
      ) : (
        <GrillePicker data={data} catalogs={catalogs} onChanged={onChanged} />
      )}

      <SavedSelections data={data} onChanged={onChanged} />
    </>
  );
}

// --- Вентилятор ----------------------------------------------------------------

function FanPicker({
  data,
  catalogs,
  onChanged,
}: {
  data: ProjectData;
  catalogs: CatalogRecord[];
  onChanged: () => Promise<void>;
}) {
  const netOptions = useNetworks(data);
  const [sysKey, setSysKey] = useState("");
  const selected = netOptions.find((o) => networkKey(o.network.systemCode, o.network.systemKind) === sysKey) ?? netOptions[0] ?? null;

  const [fanType, setFanType] = useState<string>("");
  const [execution, setExecution] = useState<string>("");
  const [maxNoise, setMaxNoise] = useState("");
  const [minEffPct, setMinEffPct] = useState("25");
  const [reservePct, setReservePct] = useState("15");
  const [hz, setHz] = useState("50");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const candidates = useMemo(() => fanCandidatesFromCatalogs(catalogs), [catalogs]);

  const selectedKey = selected ? networkKey(selected.network.systemCode, selected.network.systemKind) : "";
  const existing = selected
    ? data.selections.find((s) => s.id === `${data.project.id}:fan:${selected.network.systemKind}:${selected.network.systemCode}`)
    : undefined;

  const results = useMemo(() => {
    if (!selected) return [];
    const requiredFlowM3h = selected.net.totalFlowM3h;
    const requiredPressurePa = selected.net.requiredPressurePa;
    const systemPressurePa = selected.net.networkLossPa + selected.net.equipmentLossPa;
    return selectFans(candidates, {
      requiredFlowM3h,
      requiredPressurePa,
      systemPressurePa,
      fanType: fanType || undefined,
      execution: execution || undefined,
      maxNoiseDba: parseOptNum(maxNoise),
      minEfficiency: Math.max(0, parseNumStr(minEffPct, 25)) / 100,
      motorReserve: 1 + Math.max(0, parseNumStr(reservePct, 15)) / 100,
      speedRatio: Math.max(10, parseNumStr(hz, 50)) / 50,
    });
  }, [selected, candidates, fanType, execution, maxNoise, minEffPct, reservePct, hz]);

  const focus = results.find((r) => r.fan.id === focusId) ?? results[0] ?? null;

  if (!selected || netOptions.length === 0) {
    return (
      <section className="card">
        <h2>Подбор вентилятора</h2>
        <p className="muted">
          Сначала создайте и рассчитайте сеть воздуховодов на вкладке «Сеть» — оттуда берутся расход и требуемый
          напор.
        </p>
      </section>
    );
  }

  const requiredFlowM3h = selected.net.totalFlowM3h;
  const requiredPressurePa = selected.net.requiredPressurePa;
  const systemPressurePa = selected.net.networkLossPa + selected.net.equipmentLossPa;
  const okCount = results.filter((r) => r.ok).length;

  const choose = async (r: FanSelectionCandidateResult) => {
    const payload: SavedFanSelection = {
      kind: "fan",
      systemCode: selected.network.systemCode,
      requiredFlowM3h,
      requiredPressurePa,
      systemPressurePa,
      optionsNote: `тип: ${fanType || "любой"}; исполнение: ${execution || "любое"}; η ≥ ${minEffPct} %; запас двигателя ${reservePct} %; частота ${hz} Гц`,
      selected: r,
      alternatives: results.filter((x) => x.ok && x.fan.id !== r.fan.id).slice(0, 5),
    };
    await saveSelection({
      id: `${data.project.id}:fan:${selected.network.systemKind}:${selected.network.systemCode}`,
      projectId: data.project.id,
      kind: "fan",
      systemCode: selected.network.systemCode,
      payloadJson: JSON.stringify(payload),
    });
    setSavedNote(`Выбран вентилятор ${r.fan.model} для системы ${selected.network.systemCode}.`);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Подбор вентилятора</h2>
        <div className="form-row">
          <label>
            Система (из рассчитанных сетей)
            <select value={selectedKey} onChange={(e) => { setSysKey(e.target.value); setFocusId(null); setSavedNote(null); }}>
              {netOptions.map(({ network, net }) => (
                <option key={network.id} value={networkKey(network.systemCode, network.systemKind)}>
                  {network.systemCode} ({network.systemKind === "supply" ? "приток" : "вытяжка"}) — {formatRu(net.totalFlowM3h, 0)} м³/ч;{" "}
                  {formatRu(net.requiredPressurePa, 0)} Па
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted small">
          Требуемый расход: <strong>{formatRu(requiredFlowM3h, 0)} м³/ч</strong> · требуемый напор (с запасом):{" "}
          <strong>{formatRu(requiredPressurePa, 0)} Па</strong> · потери системы без запаса (кривая сети):{" "}
          {formatRu(systemPressurePa, 0)} Па
        </p>
        <div className="form-row">
          <label>
            Тип вентилятора
            <select value={fanType} onChange={(e) => setFanType(e.target.value)}>
              <option value="">Любой</option>
              {(Object.keys(FAN_TYPE_LABELS) as FanType[]).map((t) => (
                <option key={t} value={t}>
                  {FAN_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Исполнение
            <select value={execution} onChange={(e) => setExecution(e.target.value)}>
              <option value="">Любое</option>
              {(Object.keys(FAN_EXECUTION_LABELS) as FanExecution[]).map((t) => (
                <option key={t} value={t}>
                  {FAN_EXECUTION_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Шум не более, дБА
            <input value={maxNoise} onChange={(e) => setMaxNoise(e.target.value)} inputMode="decimal" placeholder="не ограничен" />
          </label>
          <label>
            Мин. КПД, %
            <input value={minEffPct} onChange={(e) => setMinEffPct(e.target.value)} inputMode="decimal" />
          </label>
          <label>
            Запас мощности двигателя, %
            <input value={reservePct} onChange={(e) => setReservePct(e.target.value)} inputMode="decimal" />
          </label>
          <label>
            Частота вращения, Гц (регулировка)
            <input value={hz} onChange={(e) => setHz(e.target.value)} inputMode="decimal" />
          </label>
        </div>
        {existing && (
          <p className="ok small">
            Для системы {selected.network.systemCode} уже сохранён подбор — см. раздел «Сохранённые подборы».
          </p>
        )}
        {savedNote && <p className="ok">{savedNote}</p>}
      </section>

      <section className="card">
        <h2>
          Результаты подбора: {results.length} моделей, подходящих по условиям — {okCount}
        </h2>
        {results.length === 0 ? (
          <p className="muted">В каталоге нет вентиляторов с выбранными фильтрами.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Модель</th>
                  <th>Рабочая точка</th>
                  <th>КПД</th>
                  <th>Запас напора</th>
                  <th>Двигатель, кВт</th>
                  <th>Шум, дБА</th>
                  <th>Цена, ₽</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {results.slice(0, 15).map((r) => {
                  const active = focus?.fan.id === r.fan.id;
                  return (
                    <tr key={r.fan.id} className={r.ok ? (active ? "row-active" : "") : "row-error"}>
                      <td>
                        <strong>{r.fan.model}</strong>
                        <div className="muted small">
                          {FAN_TYPE_LABELS[r.fan.fanType as FanType] ?? r.fan.fanType} ·{" "}
                          {FAN_EXECUTION_LABELS[r.fan.execution as FanExecution] ?? r.fan.execution} ·{" "}
                          {catalogSourceText(r.fan)}
                        </div>
                      </td>
                      <td>
                        {r.workingQ_M3h !== null && r.workingP_Pa !== null
                          ? `${formatRu(r.workingQ_M3h, 0)} м³/ч; ${formatRu(r.workingP_Pa, 0)} Па`
                          : "не найдена"}
                      </td>
                      <td>{r.workingEfficiency !== null ? `${formatRu(r.workingEfficiency * 100, 0)} %` : "—"}</td>
                      <td className={r.pressureMarginPercent !== null && r.pressureMarginPercent < 0 ? "warn" : ""}>
                        {r.pressureMarginPercent !== null ? `${formatRu(r.pressureMarginPercent, 0)} %` : "—"}
                      </td>
                      <td className={r.motorOk ? "" : "warn"}>
                        {r.requiredMotorKw !== null ? `${formatRu(r.requiredMotorKw, 2)} / ${formatRu(r.fan.motorPowerKw, 2)}` : `— / ${formatRu(r.fan.motorPowerKw, 2)}`}
                      </td>
                      <td>{formatRu(r.fan.noiseDba, 0)}</td>
                      <td>{r.fan.priceRub ? formatRu(r.fan.priceRub, 0) : "—"}</td>
                      <td className="actions">
                        <button onClick={() => setFocusId(r.fan.id)} title="Показать на графике">📈</button>
                        <button className="primary" disabled={!r.ok} onClick={() => void choose(r)} title="Сохранить подбор">
                          Выбрать
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">
          В таблице — первые 15 вариантов, отсортированных по КПД и мощности. Неподходящие варианты показаны красным;
          причину видно в блоке ниже при выборе строки.
        </p>
      </section>

      {focus && (
        <section className="card">
          <h2>
            {focus.fan.model} — {focus.fan.name}
          </h2>
          <p className="muted small">
            Производитель: <strong>{catalogManufacturer(focus.fan)}</strong> · {catalogSourceText(focus.fan)}
          </p>
          <p className="muted small">
            Паспорт: {formatRu(focus.fan.flowMinM3h ?? 0, 0)}…{formatRu(focus.fan.flowMaxM3h, 0)} м³/ч ·{" "}
            {formatRu(focus.fan.pressureMaxPa, 0)} Па · {formatRu(focus.fan.rpm, 0)} об/мин ·{" "}
            {focus.fan.voltageV ? `${formatRu(focus.fan.voltageV, 0)} В` : "—"} ·{" "}
            {focus.fan.currentA ? `${formatRu(focus.fan.currentA, 1)} А` : "—"} · до {formatRu(focus.fan.maxTempC, 0)} °C
            {focus.fan.dimensions ? ` · ${focus.fan.dimensions}` : ""}
            {focus.fan.massKg ? ` · ${formatRu(focus.fan.massKg, 0)} кг` : ""}
          </p>
          <FanCurveChart
            result={focus}
            requiredFlowM3h={requiredFlowM3h}
            requiredPressurePa={requiredPressurePa}
            systemPressurePa={systemPressurePa}
          />
          {focus.issues.length > 0 && (
            <ul className="issues">
              {focus.issues.map((i, idx) => (
                <li key={idx}>{i}</li>
              ))}
            </ul>
          )}
          {focus.warnings.length > 0 && (
            <ul className="issues">
              {focus.warnings.map((i, idx) => (
                <li key={idx}>{i}</li>
              ))}
            </ul>
          )}
          <details>
            <summary>Шаги расчёта</summary>
            <ul className="small">
              {focus.steps.map((s, idx) => (
                <li key={idx}>
                  {s.formula}: {s.substitution} = {s.result} {s.unit}
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
    </>
  );
}

// --- Центральная установка -----------------------------------------------------

const AHU_SECTION_CHOICES: { kind: string; label: string }[] = [
  { kind: "filter", label: "Фильтр" },
  { kind: "heater", label: "Калорифер" },
  { kind: "cooler", label: "Охладитель" },
  { kind: "humidifier", label: "Увлажнитель" },
  { kind: "recovery", label: "Рекуператор" },
  { kind: "silencer", label: "Шумоглушитель" },
];

function AhuPicker({
  data,
  catalogs,
  onChanged,
}: {
  data: ProjectData;
  catalogs: CatalogRecord[];
  onChanged: () => Promise<void>;
}) {
  const netOptions = useNetworks(data);
  const [sysKey, setSysKey] = useState("");
  const selected = netOptions.find((o) => networkKey(o.network.systemCode, o.network.systemKind) === sysKey) ?? netOptions[0] ?? null;

  const [sectionOn, setSectionOn] = useState<Record<string, boolean>>({
    filter: true,
    heater: true,
    cooler: true,
    humidifier: false,
    recovery: true,
    silencer: true,
  });
  const [focusId, setFocusId] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const candidates = useMemo(() => ahuCandidatesFromCatalogs(catalogs), [catalogs]);
  const selectedKey = selected ? networkKey(selected.network.systemCode, selected.network.systemKind) : "";
  const existing = selected
    ? data.selections.find((s) => s.id === `${data.project.id}:ahu:${selected.network.systemKind}:${selected.network.systemCode}`)
    : undefined;

  const sectionKinds = useMemo(
    () => AHU_SECTION_CHOICES.filter((s) => sectionOn[s.kind]).map((s) => s.kind),
    [sectionOn],
  );

  const results = useMemo(() => {
    if (!selected) return [];
    return selectAhus(candidates, {
      flowM3h: selected.net.totalFlowM3h,
      requiredPressurePa: selected.net.requiredPressurePa,
      sectionKinds,
    });
  }, [selected, candidates, sectionKinds]);

  const focus = results.find((r) => r.ahu.id === focusId) ?? results[0] ?? null;

  if (!selected || netOptions.length === 0) {
    return (
      <section className="card">
        <h2>Подбор центральной установки</h2>
        <p className="muted">
          Сначала создайте и рассчитайте сеть воздуховодов на вкладке «Сеть» — оттуда берутся расход и требуемый
          напор установки.
        </p>
      </section>
    );
  }

  const requiredFlowM3h = selected.net.totalFlowM3h;
  const requiredPressurePa = selected.net.requiredPressurePa;
  const okCount = results.filter((r) => r.ok).length;

  const choose = async (r: AhuCandidateResult) => {
    const payload: SavedAhuSelection = {
      kind: "ahu",
      systemCode: selected.network.systemCode,
      requiredFlowM3h,
      requiredPressurePa,
      sectionKinds,
      selected: r,
      alternatives: results.filter((x) => x.ok && x.ahu.id !== r.ahu.id).slice(0, 5),
    };
    await saveSelection({
      id: `${data.project.id}:ahu:${selected.network.systemKind}:${selected.network.systemCode}`,
      projectId: data.project.id,
      kind: "ahu",
      systemCode: selected.network.systemCode,
      payloadJson: JSON.stringify(payload),
    });
    setSavedNote(`Выбрана установка ${r.ahu.model} для системы ${selected.network.systemCode}.`);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Подбор центральной установки</h2>
        <div className="form-row">
          <label>
            Система (из рассчитанных сетей)
            <select value={selectedKey} onChange={(e) => { setSysKey(e.target.value); setFocusId(null); setSavedNote(null); }}>
              {netOptions.map(({ network, net }) => (
                <option key={network.id} value={networkKey(network.systemCode, network.systemKind)}>
                  {network.systemCode} ({network.systemKind === "supply" ? "приток" : "вытяжка"}) — {formatRu(net.totalFlowM3h, 0)} м³/ч;{" "}
                  {formatRu(net.requiredPressurePa, 0)} Па
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted small">
          Требуемый расход: <strong>{formatRu(requiredFlowM3h, 0)} м³/ч</strong> · требуемый напор:{" "}
          <strong>{formatRu(requiredPressurePa, 0)} Па</strong>. Клапан и вентиляторный блок входят в установку всегда;
          выберите остальные секции.
        </p>
        <div className="form-row">
          {AHU_SECTION_CHOICES.map((s) => (
            <label key={s.kind} className="checkbox-label">
              <input
                type="checkbox"
                checked={!!sectionOn[s.kind]}
                onChange={(e) => setSectionOn((prev) => ({ ...prev, [s.kind]: e.target.checked }))}
              />
              {s.label}
            </label>
          ))}
        </div>
        {existing && (
          <p className="ok small">Для системы {selected.network.systemCode} уже сохранён подбор установки.</p>
        )}
        {savedNote && <p className="ok">{savedNote}</p>}
      </section>

      <section className="card">
        <h2>
          Результаты подбора: {results.length} моделей, подходящих — {okCount}
        </h2>
        {results.length === 0 ? (
          <p className="muted">В каталоге нет центральных установок.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Модель</th>
                  <th>Диапазон расхода, м³/ч</th>
                  <th>Напор макс., Па</th>
                  <th>Скорость в сечении, м/с</th>
                  <th>Потери секций, Па</th>
                  <th>Запас, %</th>
                  <th>Цена, ₽</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {results.slice(0, 15).map((r) => {
                  const active = focus?.ahu.id === r.ahu.id;
                  return (
                    <tr key={r.ahu.id} className={r.ok ? (active ? "row-active" : "") : "row-error"}>
                      <td>
                        <strong>{r.ahu.model}</strong>
                        <div className="muted small">
                          {catalogSourceText(r.ahu)} · Lном: {optText(r.ahu.ratedFlowM3h, 0, "м³/ч")}
                        </div>
                      </td>
                      <td>
                        {optText(r.ahu.flowMinM3h, 0)}…{optText(r.ahu.flowMaxM3h, 0)}
                      </td>
                      <td>{optText(r.ahu.maxPressurePa, 0)}</td>
                      <td>{optText(r.sectionVelocityMs, 2)}</td>
                      <td>{optText(r.estimatedPressurePa, 0)}</td>
                      <td className={r.pressureMarginPercent !== null && r.pressureMarginPercent < 0 ? "warn" : ""}>
                        {r.pressureMarginPercent !== null ? formatRu(r.pressureMarginPercent, 0) : "нет данных"}
                      </td>
                      <td>{r.ahu.priceRub !== undefined ? formatRu(r.ahu.priceRub, 0) : "нет данных"}</td>
                      <td className="actions">
                        <button onClick={() => setFocusId(r.ahu.id)} title="Подробнее">👁</button>
                        <button className="primary" disabled={!r.ok} onClick={() => void choose(r)}>
                          Выбрать
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {focus && (
        <section className="card">
          <h2>
            {focus.ahu.model} — {focus.ahu.name}
          </h2>
          <p className="muted small">
            Производитель: <strong>{catalogManufacturer(focus.ahu)}</strong> · {catalogSourceText(focus.ahu)}
          </p>
          <p className="muted small">
            Диапазон расхода: {formatRu(focus.ahu.flowMinM3h, 0)}…{formatRu(focus.ahu.flowMaxM3h, 0)} м³/ч · Lном:{" "}
            {optText(focus.ahu.ratedFlowM3h, 0, "м³/ч")} · макс. напор: {optText(focus.ahu.maxPressurePa, 0, "Па")} ·
            площадь сечения: {optText(focus.ahu.faceAreaM2, 3, "м²")} · допустимая скорость:{" "}
            {optText(focus.ahu.maxSectionVelocityMs, 1, "м/с")} · скорость в сечении:{" "}
            {optText(focus.sectionVelocityMs, 2, "м/с")} · потери секций: {optText(focus.estimatedPressurePa, 0, "Па")}
          </p>
          <p className="muted small">
            Габариты: {focus.ahu.dimensions ?? "нет данных"} · масса: {optText(focus.ahu.massKg, 0, "кг")} · вентилятор:{" "}
            {optText(focus.ahu.fanPowerKw, 1, "кВт")} · нагрев: {optText(focus.ahu.heatingPowerKw, 1, "кВт")} · охлаждение:{" "}
            {optText(focus.ahu.coolingPowerKw, 1, "кВт")} · КПД рекуперации:{" "}
            {focus.ahu.recoveryEfficiency !== undefined
              ? `${formatRu(focus.ahu.recoveryEfficiency * 100, 0)} %`
              : "нет данных"}
          </p>
          <h3>Состав секций и потери при рабочем расходе</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Секция</th>
                  <th>Потери, Па</th>
                  <th>Характеристика / источник данных</th>
                </tr>
              </thead>
              <tbody>
                {focus.sections.map((s) => (
                  <tr key={s.kind}>
                    <td>{s.label}</td>
                    <td>{s.pressurePa !== null ? formatRu(s.pressurePa, 1) : "нет данных"}</td>
                    <td className="basis">{s.note ?? "нет данных"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {focus.issues.length > 0 && (
            <ul className="issues">
              {focus.issues.map((i, idx) => (
                <li key={idx}>{i}</li>
              ))}
            </ul>
          )}
          {focus.warnings.length > 0 && (
            <ul className="issues">
              {focus.warnings.map((i, idx) => (
                <li key={idx}>{i}</li>
              ))}
            </ul>
          )}
          <details>
            <summary>Шаги расчёта</summary>
            <ul className="small">
              {focus.steps.map((s, idx) => (
                <li key={idx}>
                  {s.formula}: {s.substitution} = {s.result} {s.unit}
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
    </>
  );
}

// --- Решётки и диффузоры --------------------------------------------------------

function GrillePicker({
  data,
  catalogs,
  onChanged,
}: {
  data: ProjectData;
  catalogs: CatalogRecord[];
  onChanged: () => Promise<void>;
}) {
  const roomOptions = useMemo(
    () =>
      data.summary.rooms.filter(
        (r) =>
          r.result.ok &&
          r.result.value !== null &&
          (r.result.value.supplyM3h > 0 || r.result.value.exhaustM3h > 0),
      ),
    [data.summary.rooms],
  );
  const [roomId, setRoomId] = useState("");
  const roomEntry = roomOptions.find((r) => r.room.id === roomId) ?? roomOptions[0] ?? null;
  const [side, setSide] = useState<"supply" | "exhaust">("supply");
  const [grilleType, setGrilleType] = useState<string>("");
  const [maxVelocity, setMaxVelocity] = useState("");
  const [maxNoise, setMaxNoise] = useState("");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const candidates = useMemo(() => grilleCandidatesFromCatalogs(catalogs), [catalogs]);

  const supplyFlow = roomEntry?.result.value?.supplyM3h ?? 0;
  const exhaustFlow = roomEntry?.result.value?.exhaustM3h ?? 0;
  const effectiveSide = side === "supply" && supplyFlow > 0 ? "supply" : side === "exhaust" && exhaustFlow > 0 ? "exhaust" : supplyFlow > 0 ? "supply" : "exhaust";
  const flowM3h = effectiveSide === "supply" ? supplyFlow : exhaustFlow;

  const existing = roomEntry
    ? data.selections.find((s) => s.id === `${data.project.id}:grille:${roomEntry.room.id}:${effectiveSide}`)
    : undefined;

  const results = useMemo(() => {
    if (!roomEntry || !(flowM3h > 0)) return [];
    return selectGrilles(candidates, {
      flowM3h,
      grilleType: grilleType || undefined,
      maxVelocityMs: parseOptNum(maxVelocity),
      maxNoiseDba: parseOptNum(maxNoise),
    });
  }, [roomEntry, flowM3h, candidates, grilleType, maxVelocity, maxNoise]);

  const focus = results.find((r) => r.grille.id === focusId) ?? results[0] ?? null;

  if (!roomEntry) {
    return (
      <section className="card">
        <h2>Подбор решёток и диффузоров</h2>
        <p className="muted">В проекте нет помещений с приточным или вытяжным расходом.</p>
      </section>
    );
  }

  const okCount = results.filter((r) => r.ok).length;

  const choose = async (r: GrilleCandidateResult) => {
    const roomLabel = `${roomEntry.room.number} · ${roomEntry.room.name}`;
    const payload: SavedGrilleSelection = {
      kind: "grille",
      roomId: roomEntry.room.id,
      roomLabel,
      side: effectiveSide,
      flowM3h,
      selected: r,
      alternatives: results.filter((x) => x.ok && x.grille.id !== r.grille.id).slice(0, 5),
    };
    await saveSelection({
      id: `${data.project.id}:grille:${roomEntry.room.id}:${effectiveSide}`,
      projectId: data.project.id,
      kind: "grille",
      roomId: roomEntry.room.id,
      payloadJson: JSON.stringify(payload),
    });
    setSavedNote(`Для ${roomLabel} (${effectiveSide === "supply" ? "приток" : "вытяжка"}) выбрано: ${r.count} шт. ${r.grille.model}.`);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Подбор решёток и диффузоров</h2>
        <div className="form-row">
          <label>
            Помещение
            <select value={roomEntry.room.id} onChange={(e) => { setRoomId(e.target.value); setFocusId(null); setSavedNote(null); }}>
              {roomOptions.map((r) => (
                <option key={r.room.id} value={r.room.id}>
                  {r.room.number} · {r.room.name} — приток {formatRu(r.result.value?.supplyM3h ?? 0, 0)} / вытяжка{" "}
                  {formatRu(r.result.value?.exhaustM3h ?? 0, 0)} м³/ч
                </option>
              ))}
            </select>
          </label>
          <label>
            Поток
            <select
              value={effectiveSide}
              onChange={(e) => {
                setSide(e.target.value as "supply" | "exhaust");
                setFocusId(null);
                setSavedNote(null);
              }}
            >
              <option value="supply" disabled={supplyFlow <= 0}>
                Приток — {formatRu(supplyFlow, 0)} м³/ч
              </option>
              <option value="exhaust" disabled={exhaustFlow <= 0}>
                Вытяжка — {formatRu(exhaustFlow, 0)} м³/ч
              </option>
            </select>
          </label>
        </div>
        <div className="form-row">
          <label>
            Тип
            <select value={grilleType} onChange={(e) => setGrilleType(e.target.value)}>
              <option value="">Любой</option>
              {(Object.keys(GRILLE_TYPE_LABELS) as GrilleType[]).map((t) => (
                <option key={t} value={t}>
                  {GRILLE_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Скорость не более, м/с
            <input value={maxVelocity} onChange={(e) => setMaxVelocity(e.target.value)} inputMode="decimal" placeholder="по каталогу" />
          </label>
          <label>
            Шум не более, дБА
            <input value={maxNoise} onChange={(e) => setMaxNoise(e.target.value)} inputMode="decimal" placeholder="не ограничен" />
          </label>
        </div>
        {existing && (
          <p className="ok small">Подбор для этого помещения и потока уже сохранён.</p>
        )}
        {savedNote && <p className="ok">{savedNote}</p>}
      </section>

      <section className="card">
        <h2>
          Результаты подбора: {results.length} моделей, подходящих — {okCount}
        </h2>
        {flowM3h <= 0 ? (
          <p className="muted">У выбранного помещения нет расхода для этого потока.</p>
        ) : results.length === 0 ? (
          <p className="muted">В каталоге нет решёток или диффузоров с выбранным фильтром.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Модель</th>
                  <th>Размер, мм</th>
                  <th>Живое сечение, м²</th>
                  <th>Кол-во, шт.</th>
                  <th>Расход на шт., м³/ч</th>
                  <th>Скорость, м/с</th>
                  <th>Δp, Па</th>
                  <th>Шум, дБА</th>
                  <th>Дальнобойность, м</th>
                  <th>Цена, ₽</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {results.slice(0, 15).map((r) => {
                  const active = focus?.grille.id === r.grille.id;
                  return (
                    <tr key={r.grille.id} className={r.ok ? (active ? "row-active" : "") : "row-error"}>
                      <td>
                        <strong>{r.grille.model}</strong>
                        <div className="muted small">
                          {GRILLE_TYPE_LABELS[r.grille.grilleType as GrilleType] ?? r.grille.grilleType} ·{" "}
                          {catalogSourceText(r.grille)}
                        </div>
                      </td>
                      <td>
                        {r.grille.widthMm}×{r.grille.heightMm}
                      </td>
                      <td>{formatRu(r.grille.freeAreaM2, 3)}</td>
                      <td>{r.count}</td>
                      <td>{formatRu(r.flowPerGrilleM3h, 0)}</td>
                      <td>{formatRu(r.velocityMs, 2)}</td>
                      <td>{formatRu(r.pressureDropPa, 1)}</td>
                      <td>{formatRu(r.noiseTotalDba, 1)}</td>
                      <td>{r.throwM !== null ? formatRu(r.throwM, 1) : "—"}</td>
                      <td>{r.priceTotalRub ? formatRu(r.priceTotalRub, 0) : "—"}</td>
                      <td className="actions">
                        <button onClick={() => setFocusId(r.grille.id)} title="Подробнее">👁</button>
                        <button className="primary" disabled={!r.ok} onClick={() => void choose(r)}>
                          Выбрать
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">
          Число решёток подбирается из условия скорости в живом сечении. Дальнобойность приведена по каталогу (для
          номинального расхода) — ориентировочно; при необходимости уточнить расчётом струй.
        </p>
      </section>

      {focus && (
        <section className="card">
          <h2>
            {focus.grille.model} — {focus.grille.name}
          </h2>
          <p className="muted small">
            Производитель: <strong>{catalogManufacturer(focus.grille)}</strong> · {catalogSourceText(focus.grille)}
            {focus.grille.material ? ` · ${focus.grille.material}` : ""}
          </p>
          <p className="muted small">
            Количество: <strong>{focus.count} шт.</strong> · скорость {formatRu(focus.velocityMs, 2)} м/с · Δp{" "}
            {formatRu(focus.pressureDropPa, 1)} Па · шум {formatRu(focus.noiseTotalDba, 1)} дБА
            {focus.priceTotalRub ? ` · ${formatRu(focus.priceTotalRub, 0)} ₽` : ""}
          </p>
          {focus.issues.length > 0 && (
            <ul className="issues">
              {focus.issues.map((i, idx) => (
                <li key={idx}>{i}</li>
              ))}
            </ul>
          )}
          {focus.warnings.length > 0 && (
            <ul className="issues">
              {focus.warnings.map((i, idx) => (
                <li key={idx}>{i}</li>
              ))}
            </ul>
          )}
          <details>
            <summary>Шаги расчёта</summary>
            <ul className="small">
              {focus.steps.map((s, idx) => (
                <li key={idx}>
                  {s.formula}: {s.substitution} = {s.result} {s.unit}
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
    </>
  );
}

// --- Сохранённые подборы -------------------------------------------------------

function SavedSelections({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const [note, setNote] = useState<string | null>(null);
  if (data.selections.length === 0) return null;

  const remove = async (id: string) => {
    await deleteSelection(id);
    setNote("Подбор удалён.");
    await onChanged();
  };

  return (
    <section className="card">
      <h2>Сохранённые подборы</h2>
      {note && <p className="ok">{note}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Вид</th>
              <th>Объект</th>
              <th>Модель</th>
              <th>Производитель, каталог, источник</th>
              <th>Статус</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.selections.map((row) => {
              const parsed = parseSavedSelection(row);
              if (!parsed) return null;
              if (parsed.kind === "fan") {
                return (
                  <tr key={row.id}>
                    <td>Вентилятор</td>
                    <td>{parsed.systemCode}</td>
                    <td>
                      {parsed.selected.fan.model} ({catalogManufacturer(parsed.selected.fan)})
                    </td>
                    <td className="basis">{catalogSourceText(parsed.selected.fan)}</td>
                    <td className={parsed.selected.ok ? "" : "warn"}>{parsed.selected.ok ? "✓ подобран" : "✗ не проходит"}</td>
                    <td className="actions">
                      <button onClick={() => void remove(row.id)}>Удалить</button>
                    </td>
                  </tr>
                );
              }
              if (parsed.kind === "ahu") {
                return (
                  <tr key={row.id}>
                    <td>Установка</td>
                    <td>{parsed.systemCode}</td>
                    <td>
                      {parsed.selected.ahu.model} ({catalogManufacturer(parsed.selected.ahu)})
                    </td>
                    <td className="basis">{catalogSourceText(parsed.selected.ahu)}</td>
                    <td className={parsed.selected.ok ? "" : "warn"}>{parsed.selected.ok ? "✓ подобрана" : "✗ не проходит"}</td>
                    <td className="actions">
                      <button onClick={() => void remove(row.id)}>Удалить</button>
                    </td>
                  </tr>
                );
              }
              return (
                <tr key={row.id}>
                  <td>Решётка/диффузор</td>
                  <td>
                    {parsed.roomLabel} ({parsed.side === "supply" ? "приток" : "вытяжка"})
                  </td>
                  <td>
                    {parsed.selected.count} шт. {parsed.selected.grille.model} ({catalogManufacturer(parsed.selected.grille)})
                  </td>
                  <td className="basis">{catalogSourceText(parsed.selected.grille)}</td>
                  <td className={parsed.selected.ok ? "" : "warn"}>{parsed.selected.ok ? "✓ подобрано" : "✗ не проходит"}</td>
                  <td className="actions">
                    <button onClick={() => void remove(row.id)}>Удалить</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
