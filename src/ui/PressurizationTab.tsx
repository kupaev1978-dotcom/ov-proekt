import { useEffect, useMemo, useState } from "react";
import type { CatalogRecord } from "../catalog/schema";
import type { FanSelectionCandidateResult } from "../core/equipmentSelection";
import { selectFans } from "../core/equipmentSelection";
import { calcPressurization, type PressurizationInput } from "../core/pressurization";
import { formatRu } from "../core/units";
import type { CalculationRow } from "../db/db";
import { loadCatalogs } from "../domain/catalogService";
import { fanCandidatesFromCatalogs } from "../domain/equipment";
import { defaultMgnZone, defaultPressInput, parsePressCalc } from "../domain/pressurizationData";
import type { ProjectData } from "../domain/projectService";
import { deletePressCalc, savePressCalc } from "../domain/pressurizationService";
import {
  MGN_DEFAULTS,
  MGN_PROJECTION_AREAS_M2,
  PRESSURE_OBJECTS,
  PRESSURE_OBJECT_LABELS,
  PRESSURIZATION_SOURCE,
  type PressureObjectType,
} from "../norms/pressurization";
import FanCurveChart from "./FanCurveChart";
import PressurizationScheme from "./PressurizationScheme";

function NumInput({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  hint?: string;
}) {
  const [text, setText] = useState(() => String(value).replace(".", ","));
  useEffect(() => {
    const parsed = Number(text.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(parsed) || Math.abs(parsed - value) > 1e-9) setText(String(value).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <label title={hint}>
      {label}
      <input
        value={text}
        inputMode="decimal"
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const n = Number(t.replace(/\s/g, "").replace(",", "."));
          if (t.trim() !== "" && Number.isFinite(n)) onChange(n);
        }}
        onBlur={() => {
          const n = Number(text.replace(/\s/g, "").replace(",", "."));
          if (!Number.isFinite(n)) setText(String(value).replace(".", ","));
        }}
      />
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="checkbox-label">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export default function PressurizationTab({
  data,
  onChanged,
}: {
  data: ProjectData;
  onChanged: () => Promise<void>;
}) {
  const defaultAmbient = data.climate.cold.tC;
  const defaultHeight = Math.max(6, data.floors.length * (data.building.floorHeightM ?? 3) + 3);
  const defaultClosedDoors = Math.max(1, data.floors.length);

  const [input, setInput] = useState<PressurizationInput>(() =>
    defaultPressInput("stairwell", "ПД1", {
      ambientTempC: defaultAmbient,
      closedDoorsCount: defaultClosedDoors,
      buildingHeightM: defaultHeight,
    }),
  );
  const [savedId, setSavedId] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<CatalogRecord[] | null>(null);
  const [selectedFanId, setSelectedFanId] = useState<string | null>(null);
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

  const update = <K extends keyof PressurizationInput>(key: K, value: PressurizationInput[K]) => {
    setInput((prev) => ({ ...prev, [key]: value }));
    setMessage(null);
    setIssue(null);
  };

  const updateMgn = (patch: Partial<NonNullable<PressurizationInput["mgn"]>>) => {
    setInput((prev) => ({
      ...prev,
      mgn: { ...(prev.mgn ?? defaultMgnZone()), ...patch },
    }));
    setMessage(null);
    setIssue(null);
  };

  const calc = useMemo(() => calcPressurization(input), [input]);
  const fanCandidates = useMemo(() => (catalogs ? fanCandidatesFromCatalogs(catalogs) : []), [catalogs]);

  const fanResults = useMemo<FanSelectionCandidateResult[]>(() => {
    if (!calc.ok || !calc.value || !catalogs) return [];
    const v = calc.value;
    const eligible = fanCandidates.filter((f) => f.maxTempC >= input.ambientTempC - 1e-6);
    return selectFans(eligible, {
      requiredFlowM3h: v.requiredFlowM3h,
      requiredPressurePa: v.requiredPressurePa,
      systemPressurePa: v.targetPressurePa + v.networkLossPa + v.shaftLossPa,
      motorReserve: 1.15,
      minEfficiency: 0.25,
      allowedExecutions: ["normal"],
    });
  }, [calc, catalogs, fanCandidates, input.ambientTempC]);

  const okFans = fanResults.filter((r) => r.ok);
  const shownFans = (okFans.length > 0 ? okFans : fanResults).slice(0, 8);
  const selectedFan = fanResults.find((r) => r.fan.id === selectedFanId && r.ok) ?? okFans[0] ?? null;

  const newCalc = () => {
    setInput(
      defaultPressInput("stairwell", "ПД1", {
        ambientTempC: defaultAmbient,
        closedDoorsCount: defaultClosedDoors,
        buildingHeightM: defaultHeight,
      }),
    );
    setSavedId(null);
    setSelectedFanId(null);
    setMessage(null);
    setIssue(null);
  };

  const openSaved = (row: CalculationRow) => {
    const parsed = parsePressCalc(row);
    if (!parsed) {
      setIssue("Не удалось прочитать сохранённый расчёт.");
      return;
    }
    setInput(parsed.input);
    setSavedId(row.id);
    setSelectedFanId(parsed.selectedFan?.fan.id ?? null);
    setMessage(null);
    setIssue(null);
  };

  const save = async () => {
    if (!calc.ok || !calc.value) {
      setIssue(calc.errors[0]?.message ?? "Расчёт не выполнен.");
      return;
    }
    try {
      const id = await savePressCalc(
        data.project.id,
        {
          input,
          result: calc.value,
          selectedFan: selectedFan ?? null,
          fanAlternatives: okFans.filter((r) => r.fan.id !== selectedFan?.fan.id).slice(0, 5),
        },
        savedId ?? undefined,
      );
      setSavedId(id);
      setMessage("Расчёт сохранён.");
      setIssue(null);
      await onChanged();
    } catch (e) {
      setIssue(e instanceof Error ? e.message : String(e));
    }
  };

  const removeSaved = async (id: string) => {
    await deletePressCalc(id);
    if (savedId === id) setSavedId(null);
    await onChanged();
  };

  const v = calc.ok && calc.value ? calc.value : null;
  const mgn = input.mgn;

  return (
    <>
      <section className="card">
        <h2>Подпор воздуха и зоны МГН</h2>
        <p className="muted small">
          Расчёт подпора в лестничные клетки, шахты лифтов, тамбуры-шлюзы, зоны безопасности МГН, переходные зоны
          и лифтовые холлы: перепад давления, расход через открытые двери и неплотности, тепловой напор, усилие
          открывания двери, КИД. Нормативные пределы и скорости сверены с СП 7.13130.2013, СП 59.13330.2020,
          СП 1.13130.2020, ГОСТ Р 57327-2016 и МР к СП 7.13130.2013; коэффициенты μ и щели — допущения. Сохранённые
          расчёты попадают в отчёт.
        </p>
        <div className="form-row">
          <label>
            Объект подпора
            <select
              value={input.objectType}
              onChange={(e) => {
                const next = e.target.value as PressureObjectType;
                setInput((prev) => ({
                  ...prev,
                  objectType: next,
                  name: `Подпор воздуха: ${PRESSURE_OBJECT_LABELS[next].toLowerCase()}`,
                  mgn: next === "mgnSafety" ? prev.mgn ?? defaultMgnZone() : prev.mgn,
                }));
                setMessage(null);
              }}
            >
              {PRESSURE_OBJECTS.map((o) => (
                <option key={o} value={o}>
                  {PRESSURE_OBJECT_LABELS[o]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Код системы
            <input value={input.systemCode} onChange={(e) => update("systemCode", e.target.value)} placeholder="ПД1" />
          </label>
          <label>
            Наименование расчёта
            <input value={input.name} onChange={(e) => update("name", e.target.value)} />
          </label>
        </div>
        <div className="form-row">
          <button className="primary" onClick={() => void save()}>
            Сохранить расчёт
          </button>
          <button onClick={newCalc}>Новый расчёт</button>
        </div>
        {message && <p className="ok">{message}</p>}
        {issue && <p className="warn">{issue}</p>}
        {savedId && <p className="muted small">Редактируется сохранённый расчёт.</p>}
      </section>

      <section className="card">
        <h2>Исходные данные</h2>

        <h3>Перепад давления и воздух</h3>
        <div className="form-row">
          <NumInput label="Целевой перепад ΔP, Па" value={input.targetPressurePa} onChange={(n) => update("targetPressurePa", n)} />
          <NumInput label="Минимальный перепад, Па" value={input.minPressurePa} onChange={(n) => update("minPressurePa", n)} />
          <NumInput label="Максимальный перепад, Па" value={input.maxPressurePa} onChange={(n) => update("maxPressurePa", n)} />
          <NumInput label="Температура наружного воздуха, °C" value={input.ambientTempC} onChange={(n) => update("ambientTempC", n)} />
          <NumInput label="Температура внутри, °C" value={input.indoorTempC} onChange={(n) => update("indoorTempC", n)} />
          <NumInput label="Высота здания (шахты), м" value={input.buildingHeightM} onChange={(n) => update("buildingHeightM", n)} />
          <NumInput label="Коэффициент расхода μ" value={input.dischargeCoefficient} onChange={(n) => update("dischargeCoefficient", n)} />
        </div>

        <h3>Двери и неплотности</h3>
        <div className="form-row">
          <NumInput label="Одновременно открытых дверей, шт." value={input.openDoorsCount} onChange={(n) => update("openDoorsCount", n)} />
          <NumInput label="Ширина двери b, м" value={input.doorWidthM} onChange={(n) => update("doorWidthM", n)} />
          <NumInput label="Высота двери h, м" value={input.doorHeightM} onChange={(n) => update("doorHeightM", n)} />
          <NumInput
            label="Мин. скорость в открытом проёме, м/с"
            value={input.minOpenDoorVelocityMs}
            onChange={(n) => update("minOpenDoorVelocityMs", n)}
          />
          <NumInput label="Закрытых дверей (неплотности), шт." value={input.closedDoorsCount} onChange={(n) => update("closedDoorsCount", n)} />
          <NumInput label="Щель по периметру двери, мм" value={input.doorGapMm} onChange={(n) => update("doorGapMm", n)} />
          <NumInput label="Щель под дверью (порог), мм" value={input.thresholdGapMm} onChange={(n) => update("thresholdGapMm", n)} />
          <NumInput label="Прочие неплотности/проёмы, м²" value={input.otherLeakAreaM2} onChange={(n) => update("otherLeakAreaM2", n)} />
          <NumInput label="Доводчик, Н" value={input.doorCloserForceN} onChange={(n) => update("doorCloserForceN", n)} />
          <NumInput label="Предел усилия открывания, Н" value={input.maxDoorForceN} onChange={(n) => update("maxDoorForceN", n)} />
        </div>

        <details>
          <summary>Сеть, вентилятор и клапан избыточного давления (КИД)</summary>
          <div className="form-row">
            <NumInput label="Потери сети подпора, Па" value={input.networkLossPa} onChange={(n) => update("networkLossPa", n)} />
            <NumInput label="Запас, %" value={input.reservePercent} onChange={(n) => update("reservePercent", n)} />
            <NumInput
              label="Высота шахты для аэродинамики, м (0 — без расчёта)"
              value={input.shaftHeightM ?? 0}
              onChange={(n) => update("shaftHeightM", Math.max(0, n))}
            />
            <NumInput
              label="Площадь сечения шахты, м²"
              value={input.shaftAreaM2 ?? 0}
              onChange={(n) => update("shaftAreaM2", Math.max(0, n))}
            />
            <NumInput
              label="Производительность КИД, м³/ч"
              value={input.reliefValveCapacityM3h}
              onChange={(n) => update("reliefValveCapacityM3h", n)}
            />
          </div>
          <p className="muted small">
            Нормативная основа: {PRESSURIZATION_SOURCE}. КИД подбирается на сброс избытка расхода при закрытых
            дверях; при нулевой производительности выдаётся рекомендация.
          </p>
        </details>

        {input.objectType === "mgnSafety" && mgn && (
          <>
            <h3>Зона безопасности МГН</h3>
            <div className="form-row">
              <NumInput label="Площадь зоны, м²" value={mgn.areaM2} onChange={(n) => updateMgn({ areaM2: n })} />
              <NumInput label="Ширина зоны, м" value={mgn.widthM} onChange={(n) => updateMgn({ widthM: n })} />
              <NumInput label="Глубина зоны, м" value={mgn.depthM} onChange={(n) => updateMgn({ depthM: n })} />
              <NumInput label="Мест для колясок, шт." value={mgn.places} onChange={(n) => updateMgn({ places: n })} />
              <NumInput label="Сопровождающих, чел." value={mgn.companions ?? 0} onChange={(n) => updateMgn({ companions: n })} />
              <NumInput label="Ширина двери в зону, м" value={mgn.doorWidthM} onChange={(n) => updateMgn({ doorWidthM: n })} />
            </div>
            <p className="muted small">
              Площадь по СП 1.13130.2020 п. 9.2.5 определяется по максимальному количеству МГН и площадям горизонтальных
              проекций по методике [2] (приказ МЧС России от 14.11.2022 № 1140: М4 — {formatRu(MGN_PROJECTION_AREAS_M2.wheelchair, 2)} м²/чел.)
              с учётом маневрирования; в расчёте принято консервативное допущение {MGN_DEFAULTS.areaPerPlaceM2} м² на место и
              минимальные размеры {MGN_DEFAULTS.minWidthM} × {MGN_DEFAULTS.minWidthM} м. Ширина двери ≥ 0,9 м —
              СП 59.13330.2020 п. 6.1.5 (проверено).
            </p>
            <div className="form-row">
              <Check label="У эвакуационного выхода / в лифтовом холле" checked={mgn.nearEvacuationExit} onChange={(b) => updateMgn({ nearEvacuationExit: b })} />
              <Check label="Огнестойкость конструкций подтверждена" checked={mgn.fireResistanceOk} onChange={(b) => updateMgn({ fireResistanceOk: b })} />
              <Check label="Автономность зоны" checked={mgn.autonomyOk} onChange={(b) => updateMgn({ autonomyOk: b })} />
              <Check label="Подпор воздуха предусмотрен" checked={mgn.pressurizationProvided} onChange={(b) => updateMgn({ pressurizationProvided: b })} />
              <Check label="Защита от дыма / дымоудаление" checked={mgn.smokeRemovalProvided} onChange={(b) => updateMgn({ smokeRemovalProvided: b })} />
              <Check label="Связь и оповещение" checked={mgn.communicationOk} onChange={(b) => updateMgn({ communicationOk: b })} />
              <Check label="Аварийное освещение" checked={mgn.lightingOk} onChange={(b) => updateMgn({ lightingOk: b })} />
              <Check label="Знаки и разметка" checked={mgn.signageOk} onChange={(b) => updateMgn({ signageOk: b })} />
            </div>
          </>
        )}
      </section>

      {v && (
        <section className="card">
          <h2>
            Результат: {input.systemCode || "ПД"} — {PRESSURE_OBJECT_LABELS[input.objectType]}
          </h2>
          <p>
            Расход через открытые двери: <strong>{formatRu(v.openDoorFlowM3h, 0)} м³/ч</strong> (v ={" "}
            {formatRu(v.openDoorVelocityMs, 2)} м/с) · подсосы через неплотности:{" "}
            <strong>{formatRu(v.leakageFlowM3h, 0)} м³/ч</strong> · суммарный расход:{" "}
            <strong>{formatRu(v.totalFlowM3h, 0)} м³/ч</strong>
          </p>
          <p>
            Вентилятор подпора: <strong>{formatRu(v.requiredFlowM3h, 0)} м³/ч</strong> при напоре{" "}
            <strong>{formatRu(v.requiredPressurePa, 0)} Па</strong> (ΔP {formatRu(v.targetPressurePa, 0)} Па + сеть{" "}
            {formatRu(v.networkLossPa, 0)} Па + шахта {formatRu(v.shaftLossPa, 0)} Па, запас {formatRu(v.reservePercent, 0)} %)
          </p>
          <p>
            Тепловой напор: {formatRu(v.stackEffectPa, 1)} Па · перепад в верхней зоне:{" "}
            <strong>{formatRu(v.maxEstimatedPressurePa, 1)} Па</strong> · усилие открывания двери:{" "}
            <strong>{formatRu(v.doorForceN, 1)} Н</strong> (предел {formatRu(v.doorForceLimitN, 0)} Н) · требуемая
            производительность КИД: <strong>{formatRu(v.reliefRequiredM3h, 0)} м³/ч</strong>
          </p>

          <h3>Проверки</h3>
          <ul className="checks">
            {v.checks.map((c) => (
              <li key={c.code} className={c.ok ? "check-ok" : "check-bad"}>
                <span>{c.ok ? "✓" : "✗"}</span> <strong>{c.title}.</strong> {c.message}
              </li>
            ))}
          </ul>
          {v.warnings.length > 0 && (
            <ul className="issues">
              {v.warnings.map((w, i) => (
                <li key={i}>{w.message}</li>
              ))}
            </ul>
          )}

          {v.mgnChecklist.length > 0 && (
            <>
              <h3>
                Чек-лист зоны безопасности МГН
                {v.mgnSummary
                  ? ` — соответствует ${v.mgnSummary.ok} из ${v.mgnSummary.total}, не соответствует ${v.mgnSummary.fail}`
                  : ""}
              </h3>
              <ul className="checks">
                {v.mgnChecklist.map((item) => (
                  <li key={item.code} className={item.status === "ok" ? "check-ok" : "check-bad"}>
                    <span>{item.status === "ok" ? "✓" : "✗"}</span> <strong>{item.title}.</strong> {item.message}
                    <div className="muted small">{item.ref}</div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3>Схема</h3>
          <PressurizationScheme objectType={input.objectType} result={v} />

          <details>
            <summary>Шаги расчёта</summary>
            <ul className="small">
              {v.steps.map((s, i) => (
                <li key={i}>
                  {s.formula}: {s.substitution} = {s.result} {s.unit}
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      {v && (
        <section className="card">
          <h2>Подбор вентилятора подпора</h2>
          <p className="muted small">
            Требуется: {formatRu(v.requiredFlowM3h, 0)} м³/ч; {formatRu(v.requiredPressurePa, 0)} Па. Подбор по
            каталогам вентиляторов обычного исполнения; выбранный вентилятор сохраняется вместе с расчётом.
          </p>
          {!catalogs ? (
            <p className="muted">Загрузка каталогов…</p>
          ) : fanResults.length === 0 ? (
            <p className="muted">
              В каталогах нет вентиляторов обычного исполнения, подходящих по температуре среды. Проверьте каталоги.
            </p>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Выбор</th>
                      <th>Модель</th>
                      <th>Рабочая точка</th>
                      <th>КПД</th>
                      <th>Запас</th>
                      <th>Двигатель, кВт</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownFans.map((r) => {
                      const active = selectedFan?.fan.id === r.fan.id;
                      return (
                        <tr key={r.fan.id} className={r.ok ? (active ? "row-active" : "") : "row-error"}>
                          <td>
                            <button className={active ? "primary" : ""} disabled={!r.ok} onClick={() => setSelectedFanId(r.fan.id)}>
                              {active ? "Выбран" : "Выбрать"}
                            </button>
                          </td>
                          <td>
                            <strong>{r.fan.model}</strong>
                            <div className="muted small">
                              {r.fan.catalogName ?? r.fan.source}
                              {r.fan.demo ? " · демо" : ""}
                            </div>
                          </td>
                          <td>
                            {r.workingQ_M3h !== null && r.workingP_Pa !== null
                              ? `${formatRu(r.workingQ_M3h, 0)} м³/ч; ${formatRu(r.workingP_Pa, 0)} Па`
                              : "не найдена"}
                          </td>
                          <td>{r.workingEfficiency !== null ? `${formatRu(r.workingEfficiency * 100, 0)} %` : "—"}</td>
                          <td>{r.pressureMarginPercent !== null ? `${formatRu(r.pressureMarginPercent, 0)} %` : "—"}</td>
                          <td>
                            {r.requiredMotorKw !== null ? formatRu(r.requiredMotorKw, 2) : "—"} / {formatRu(r.fan.motorPowerKw, 2)}
                          </td>
                          <td className={r.ok ? "" : "basis"}>{r.ok ? "✓ подходит" : r.issues[0] ?? "не проходит"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {selectedFan && (
                <>
                  <p className="muted small">
                    Выбран: <strong>{selectedFan.fan.model}</strong> ({selectedFan.fan.catalogName ?? selectedFan.fan.source} ·{" "}
                    {selectedFan.fan.source} · {selectedFan.fan.date}). Нажмите «Сохранить расчёт», чтобы закрепить выбор.
                  </p>
                  <FanCurveChart
                    result={selectedFan}
                    requiredFlowM3h={v.requiredFlowM3h}
                    requiredPressurePa={v.requiredPressurePa}
                    systemPressurePa={v.targetPressurePa + v.networkLossPa + v.shaftLossPa}
                  />
                </>
              )}
            </>
          )}
        </section>
      )}

      <section className="card">
        <h2>Сохранённые расчёты подпора</h2>
        {data.pressCalcs.length === 0 ? (
          <p className="muted">Сохранённых расчётов пока нет.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Система / расчёт</th>
                  <th>Объект</th>
                  <th>Расход, м³/ч</th>
                  <th>Напор, Па</th>
                  <th>Проверки</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.pressCalcs.map((row) => {
                  const parsed = parsePressCalc(row);
                  if (!parsed) return null;
                  const failed = parsed.result.checks.filter((c) => !c.ok).length;
                  const mgnFail = parsed.result.mgnSummary?.fail ?? 0;
                  return (
                    <tr key={row.id} className={row.id === savedId ? "row-active" : ""}>
                      <td>
                        <strong>{parsed.input.systemCode || "ПД"}</strong>
                        <div className="muted small">{parsed.input.name}</div>
                      </td>
                      <td>{PRESSURE_OBJECT_LABELS[parsed.input.objectType]}</td>
                      <td>{formatRu(parsed.result.requiredFlowM3h, 0)}</td>
                      <td>{formatRu(parsed.result.requiredPressurePa, 0)}</td>
                      <td className={failed + mgnFail > 0 ? "warn" : ""}>
                        {failed + mgnFail > 0 ? `замечаний: ${failed + mgnFail}` : "✓ все пройдены"}
                      </td>
                      <td className="actions">
                        <button onClick={() => openSaved(row)}>Открыть</button>
                        <button onClick={() => void removeSaved(row.id)}>Удалить</button>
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
