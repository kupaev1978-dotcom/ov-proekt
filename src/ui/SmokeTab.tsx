import { useEffect, useMemo, useState } from "react";
import type { CatalogRecord } from "../catalog/schema";
import type { FanSelectionCandidateResult } from "../core/equipmentSelection";
import { selectFans } from "../core/equipmentSelection";
import { calcSmoke, type SmokeInput } from "../core/smoke";
import { formatRu } from "../core/units";
import { catalogSourceText } from "../core/catalogRef";
import type { CalculationRow } from "../db/db";
import { loadCatalogs } from "../domain/catalogService";
import { fanCandidatesFromCatalogs } from "../domain/equipment";
import type { ProjectData } from "../domain/projectService";
import { defaultFireSources, defaultSmokeInput, deleteSmokeCalc, parseSmokeCalc, saveSmokeCalc } from "../domain/smokeService";
import {
  FIRE_PLUME_MODE_LABELS,
  PARKING_METHOD_LABELS,
  PARKING_STORAGE_LABELS,
  PARKING_VNIIPO,
  SMOKE_DEFAULTS,
  SMOKE_FAN_EXECUTIONS,
  SMOKE_SCENARIO_LABELS,
  SMOKE_SCENARIOS,
  SMOKE_SOURCE,
  type FirePlumeMode,
  type ParkingCalculationMethod,
  type ParkingStorageType,
  type SmokeScenario,
} from "../norms/smoke";
import FanCurveChart from "./FanCurveChart";
import SmokeScheme from "./SmokeScheme";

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

const SCENARIO_SHORT: Record<SmokeScenario, string> = {
  room: "Помещение",
  corridor: "Коридор",
  atrium: "Атриум",
  parking: "Паркинг",
  mgn: "Зона МГН",
  multi: "Многоочаговый пожар",
};

function FireSourceInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      style={{ width: 76 }}
      value={String(value).replace(".", ",")}
      onChange={(e) => {
        const n = Number(e.target.value.replace(/\s/g, "").replace(",", "."));
        if (e.target.value.trim() !== "" && Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

export default function SmokeTab({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const [input, setInput] = useState<SmokeInput>(() => defaultSmokeInput("room"));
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

  const update = <K extends keyof SmokeInput>(key: K, value: SmokeInput[K]) => {
    setInput((prev) => ({ ...prev, [key]: value }));
    setMessage(null);
    setIssue(null);
  };

  const updateFireSource = (index: number, patch: Partial<NonNullable<SmokeInput["fireSources"]>[number]>) => {
    setInput((prev) => {
      const list = (prev.fireSources ?? defaultFireSources(prev.fireAreaM2)).map((s, i) =>
        i === index ? { ...s, ...patch } : s,
      );
      return { ...prev, fireSources: list };
    });
    setMessage(null);
    setIssue(null);
  };

  const calc = useMemo(() => calcSmoke(input), [input]);
  const fanCandidates = useMemo(() => (catalogs ? fanCandidatesFromCatalogs(catalogs) : []), [catalogs]);

  const fanResults = useMemo<FanSelectionCandidateResult[]>(() => {
    if (!calc.ok || !calc.value || !catalogs) return [];
    const v = calc.value;
    const eligible = fanCandidates.filter((f) => f.maxTempC >= v.fanTempC - 1e-6);
    const allowed =
      v.fanTempC <= 400 ? ["smokeF400", "smokeF600"] : v.fanTempC <= 600 ? ["smokeF600"] : [];
    return selectFans(eligible, {
      requiredFlowM3h: v.fanVolumeFlowM3h,
      requiredPressurePa: v.requiredPressurePa,
      systemPressurePa: v.networkLossPa + v.shaftLossPa,
      motorReserve: 1.15,
      minEfficiency: 0.2,
      allowedExecutions: allowed,
    });
  }, [calc, catalogs, fanCandidates]);

  const okFans = fanResults.filter((r) => r.ok);
  const shownFans = (okFans.length > 0 ? okFans : fanResults).slice(0, 8);
  const selectedFan =
    fanResults.find((r) => r.fan.id === selectedFanId && r.ok) ?? okFans[0] ?? null;

  const newCalc = () => {
    setInput(defaultSmokeInput("room"));
    setSavedId(null);
    setSelectedFanId(null);
    setMessage(null);
    setIssue(null);
  };

  const openSaved = (row: CalculationRow) => {
    const parsed = parseSmokeCalc(row);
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
      const id = await saveSmokeCalc(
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
    await deleteSmokeCalc(id);
    if (savedId === id) setSavedId(null);
    await onChanged();
  };

  const scenario = input.scenario;
  const v = calc.ok && calc.value ? calc.value : null;

  return (
    <>
      <section className="card">
        <h2>Дымоудаление</h2>
        <p className="muted small">
          Расчёт по сценариям: помещение, коридор, атриум, паркинг, зона МГН. Методика сверена с МР к СП 7.13130.2013
          (формулы (3), (7), (8), (17), высота факела и α(T)); коэффициенты η, r, площадь очага и подсосы через шахту —
          принятые допущения. Сохранённые расчёты попадают в отчёт.
        </p>
        <div className="form-row">
          <label>
            Сценарий
            <select
              value={scenario}
              onChange={(e) => {
                const next = e.target.value as SmokeScenario;
                setInput((prev) => ({
                  ...prev,
                  scenario: next,
                  name: `Дымоудаление: ${SMOKE_SCENARIO_LABELS[next].toLowerCase()}`,
                  ...(next === "multi" && (!prev.fireSources || prev.fireSources.length === 0)
                    ? { fireSources: defaultFireSources(prev.fireAreaM2), firePlumeMode: "auto" as FirePlumeMode }
                    : {}),
                }));
                setMessage(null);
              }}
            >
              {SMOKE_SCENARIOS.map((s) => (
                <option key={s} value={s}>
                  {SMOKE_SCENARIO_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Код системы
            <input value={input.systemCode} onChange={(e) => update("systemCode", e.target.value)} placeholder="ДУ1" />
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

        {scenario === "room" || scenario === "atrium" || scenario === "mgn" || scenario === "multi" ? (
          <>
            <h3>{scenario === "multi" ? "Помещение / дымовая зона (многоочаговый пожар)" : "Помещение / дымовая зона"}</h3>
            <div className="form-row">
              <NumInput label="Площадь помещения (зоны), м²" value={input.roomAreaM2} onChange={(n) => update("roomAreaM2", n)} />
              <NumInput label="Высота помещения, м" value={input.roomHeightM} onChange={(n) => update("roomHeightM", n)} />
              <NumInput
                label="Высота незадымляемой зоны y, м"
                value={input.smokeFreeHeightM}
                onChange={(n) => update("smokeFreeHeightM", n)}
              />
              <NumInput
                label="Высота путей эвакуации (верх проёмов), м"
                value={input.evacuationPathHeightM ?? SMOKE_DEFAULTS.evacuationPathHeightM}
                onChange={(n) => update("evacuationPathHeightM", n)}
                hint="Проверка незадымления: нижняя граница дымового слоя должна быть не ниже этой высоты"
              />
              <NumInput
                label="Площадь теплообмена дымового слоя F, м²"
                value={input.smokeZoneAreaM2}
                onChange={(n) => update("smokeZoneAreaM2", n)}
                hint="Потолок и стены дымовой зоны, участвующие в теплоотдаче"
              />
            </div>
          </>
        ) : scenario === "corridor" ? (
          <>
            <h3>Коридор и дверь выхода</h3>
            <div className="form-row">
              <NumInput label="Площадь двери выхода A_д, м²" value={input.doorAreaM2 ?? 0} onChange={(n) => update("doorAreaM2", n)} />
              <NumInput label="Высота двери H_д, м" value={input.doorHeightM ?? 0} onChange={(n) => update("doorHeightM", n)} />
              <label>
                Тип здания (k)
                <select
                  value={input.buildingType ?? "public"}
                  onChange={(e) => update("buildingType", e.target.value as "residential" | "public")}
                >
                  <option value="public">Общественное (k = 1,2)</option>
                  <option value="residential">Жилое (k = 1,0)</option>
                </select>
              </label>
              <NumInput
                label="Длина коридора, м"
                value={input.corridorLengthM ?? 0}
                onChange={(n) => update("corridorLengthM", n)}
              />
              <label>
                Форма коридора
                <select
                  value={input.corridorShape ?? "straight"}
                  onChange={(e) => update("corridorShape", e.target.value as "straight" | "angled" | "ring")}
                >
                  <option value="straight">Прямой (45 м на дымоприёмник)</option>
                  <option value="angled">Угловой (30 м)</option>
                  <option value="ring">Кольцевой (20 м)</option>
                </select>
              </label>
              <NumInput
                label="Площадь теплообмена дымового слоя F, м²"
                value={input.smokeZoneAreaM2}
                onChange={(n) => update("smokeZoneAreaM2", n)}
              />
            </div>
          </>
        ) : (
          <>
            <h3>Паркинг</h3>
            <div className="form-row">
              <NumInput label="Площадь паркинга, м²" value={input.roomAreaM2} onChange={(n) => update("roomAreaM2", n)} />
              <NumInput label="Высота, м" value={input.roomHeightM} onChange={(n) => update("roomHeightM", n)} />
              <label>
                Вариант расчёта
                <select
                  value={input.parkingMethod ?? "airChange"}
                  onChange={(e) => update("parkingMethod", e.target.value as ParkingCalculationMethod)}
                >
                  {(Object.keys(PARKING_METHOD_LABELS) as ParkingCalculationMethod[]).map((m) => (
                    <option key={m} value={m}>
                      {PARKING_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              <NumInput
                label="Высота незадымляемой зоны y (низ дымового слоя), м"
                value={input.smokeFreeHeightM}
                onChange={(n) => update("smokeFreeHeightM", n)}
              />
              <NumInput
                label={input.parkingMethod === "vniiipo" ? "Верх дверных проёмов эвакуационных выходов, м" : "Высота путей эвакуации, м"}
                value={input.evacuationPathHeightM ?? SMOKE_DEFAULTS.evacuationPathHeightM}
                onChange={(n) => update("evacuationPathHeightM", n)}
              />
              <NumInput
                label="Площадь теплообмена дымового слоя F, м²"
                value={input.smokeZoneAreaM2}
                onChange={(n) => update("smokeZoneAreaM2", n)}
              />
            </div>
            {(input.parkingMethod ?? "airChange") === "vniiipo" ? (
              <>
                <div className="form-row">
                  <label>
                    Тип хранения автомобилей
                    <select
                      value={input.parkingStorage ?? "maneuver"}
                      onChange={(e) => update("parkingStorage", e.target.value as ParkingStorageType)}
                    >
                      {(Object.keys(PARKING_STORAGE_LABELS) as ParkingStorageType[]).map((s) => (
                        <option key={s} value={s}>
                          {PARKING_STORAGE_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <NumInput
                    label="Расчётная мощность очага Q_f (манежный), кВт"
                    value={input.parkingFirePowerKw ?? PARKING_VNIIPO.firePowerKw}
                    onChange={(n) => update("parkingFirePowerKw", n)}
                    hint="По МР к СП 7.13130.2013, п. 3.1.2 — до 5,0 МВт; для 2-/3-ярусного хранения удваивается/утраивается"
                  />
                  {(input.parkingStorage ?? "maneuver") !== "maneuver" && (
                    <NumInput
                      label="Верх автомобилей верхнего яруса, м (0 — не задано)"
                      value={input.parkingUpperTierCarTopM ?? 0}
                      onChange={(n) => update("parkingUpperTierCarTopM", Math.max(0, n))}
                    />
                  )}
                </div>
                <p className="muted small">
                  Методика ВНИИПО (МР к СП 7.13130.2013, п. 3.1.2): для закрытых автостоянок применяется зависимость (8)
                  G_к = 0,032·(r·Q_f)^(3/5)·(H − h); Q_f до {formatRu(PARKING_VNIIPO.firePowerLimitKw / 1000, 1)} МВт для
                  манежного паркинга; нижняя граница дымового слоя — не ниже верха дверных проёмов эвакуационных выходов
                  {input.parkingStorage !== undefined && input.parkingStorage !== "maneuver"
                    ? " и верха автомобилей верхнего яруса"
                    : ""}
                  . Значения Q_f и коэффициенты 2/3 — по тексту МР, требуют сверки с проектом.
                </p>
              </>
            ) : (
              <div className="form-row">
                <NumInput
                  label="Кратность воздухообмена n, 1/ч"
                  value={input.airChangeRate ?? 0}
                  onChange={(n) => update("airChangeRate", n)}
                />
              </div>
            )}
          </>
        )}

        <h3>Очаг пожара</h3>
        {scenario === "multi" ? (
          <>
            <p className="muted small">
              Многоочаговый сценарий: задайте число очагов, их координаты в плане помещения и площадь каждого очага.
              Координаты используются для оценки взаимного расположения и расстояния между очагами; пожарная нагрузка
              (Q_н, ψ_уд, η) — общая для всех очагов.
            </p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Очаг</th>
                    <th>X, м</th>
                    <th>Y, м</th>
                    <th>Площадь очага F_i, м²</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {(input.fireSources ?? defaultFireSources(input.fireAreaM2)).map((s, i) => (
                    <tr key={i}>
                      <td>
                        <input
                          aria-label={`Название очага ${i + 1}`}
                          value={s.name ?? `Очаг ${i + 1}`}
                          onChange={(e) => updateFireSource(i, { name: e.target.value })}
                        />
                      </td>
                      <td>
                        <FireSourceInput label={`X очага ${i + 1}, м`} value={s.xM} onChange={(n) => updateFireSource(i, { xM: n })} />
                      </td>
                      <td>
                        <FireSourceInput label={`Y очага ${i + 1}, м`} value={s.yM} onChange={(n) => updateFireSource(i, { yM: n })} />
                      </td>
                      <td>
                        <FireSourceInput
                          label={`Площадь очага ${i + 1}, м²`}
                          value={s.fireAreaM2}
                          onChange={(n) => updateFireSource(i, { fireAreaM2: Math.max(0.01, n) })}
                        />
                      </td>
                      <td className="actions">
                        <button
                          disabled={(input.fireSources ?? defaultFireSources(input.fireAreaM2)).length <= 1}
                          onClick={() =>
                            setInput((prev) => ({
                              ...prev,
                              fireSources: (prev.fireSources ?? defaultFireSources(prev.fireAreaM2)).filter((_x, idx) => idx !== i),
                            }))
                          }
                        >
                          Удалить
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="form-row">
              <button
                onClick={() =>
                  setInput((prev) => {
                    const list = (prev.fireSources ?? defaultFireSources(prev.fireAreaM2)).slice();
                    const maxX = list.reduce((m, s) => Math.max(m, s.xM), 0);
                    list.push({
                      name: `Очаг ${list.length + 1}`,
                      xM: maxX + SMOKE_DEFAULTS.multiFireSpacingM,
                      yM: 0,
                      fireAreaM2: prev.fireAreaM2,
                    });
                    return { ...prev, fireSources: list };
                  })
                }
              >
                Добавить очаг
              </button>
              <label>
                Режим учёта очагов
                <select
                  value={input.firePlumeMode ?? "auto"}
                  onChange={(e) => update("firePlumeMode", e.target.value as FirePlumeMode)}
                >
                  {(Object.keys(FIRE_PLUME_MODE_LABELS) as FirePlumeMode[]).map((m) => (
                    <option key={m} value={m}>
                      {FIRE_PLUME_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-row">
              <NumInput
                label="Удельная скорость выгорания ψ_уд, кг/(м²·с)"
                value={input.burnRateKgM2s}
                onChange={(n) => update("burnRateKgM2s", n)}
              />
              <NumInput
                label="Теплота сгорания Q_н, кДж/кг"
                value={input.heatOfCombustionKJkg}
                onChange={(n) => update("heatOfCombustionKJkg", n)}
              />
              <NumInput label="Полнота сгорания η" value={input.combustionEfficiency} onChange={(n) => update("combustionEfficiency", n)} />
              <NumInput label="Доля конвективной теплоты α_к" value={input.convectiveShare} onChange={(n) => update("convectiveShare", n)} />
              <NumInput label="Температура внутреннего воздуха, °C" value={input.ambientTempC} onChange={(n) => update("ambientTempC", n)} />
            </div>
          </>
        ) : scenario === "parking" && (input.parkingMethod ?? "airChange") === "vniiipo" ? (
          <div className="form-row">
            <NumInput label="Доля конвективной теплоты α_к" value={input.convectiveShare} onChange={(n) => update("convectiveShare", n)} />
            <NumInput label="Температура внутреннего воздуха, °C" value={input.ambientTempC} onChange={(n) => update("ambientTempC", n)} />
            <NumInput
              label="Площадь теплообмена дымового слоя F, м²"
              value={input.smokeZoneAreaM2}
              onChange={(n) => update("smokeZoneAreaM2", n)}
            />
          </div>
        ) : (
          <div className="form-row">
            <NumInput label="Площадь очага F_очага, м²" value={input.fireAreaM2} onChange={(n) => update("fireAreaM2", n)} />
            <NumInput
              label="Удельная скорость выгорания ψ_уд, кг/(м²·с)"
              value={input.burnRateKgM2s}
              onChange={(n) => update("burnRateKgM2s", n)}
            />
            <NumInput
              label="Теплота сгорания Q_н, кДж/кг"
              value={input.heatOfCombustionKJkg}
              onChange={(n) => update("heatOfCombustionKJkg", n)}
            />
            <NumInput label="Полнота сгорания η" value={input.combustionEfficiency} onChange={(n) => update("combustionEfficiency", n)} />
            <NumInput label="Доля конвективной теплоты α_к" value={input.convectiveShare} onChange={(n) => update("convectiveShare", n)} />
            <NumInput label="Температура внутреннего воздуха, °C" value={input.ambientTempC} onChange={(n) => update("ambientTempC", n)} />
          </div>
        )}
        <p className="muted small">Нормативная и методическая основа: {SMOKE_SOURCE}. Значения по умолчанию — для проверки сценария, редактируются.</p>

        <h3>Дымовые клапаны / дымоприёмники</h3>
        <div className="form-row">
          <NumInput label="Количество, шт." value={input.valveCount} onChange={(n) => update("valveCount", n)} />
          <NumInput
            label="Площадь проходного сечения одного клапана, м²"
            value={input.valveAreaM2}
            onChange={(n) => update("valveAreaM2", n)}
          />
          <NumInput
            label="Допустимая скорость в клапане, м/с"
            value={input.maxValveVelocityMs ?? 10}
            onChange={(n) => update("maxValveVelocityMs", n)}
          />
        </div>

        <details>
          <summary>Подсосы, шахта, вентилятор и компенсация</summary>
          <div className="form-row">
            <NumInput label="Этажей на шахте (n)" value={input.floorsOnShaft ?? 1} onChange={(n) => update("floorsOnShaft", n)} />
            <NumInput label="Разрежение у клапана, Па" value={input.shaftVacuumPa ?? 50} onChange={(n) => update("shaftVacuumPa", n)} />
            <NumInput
              label="Удельное сопротивление клапана S_dm, м³/кг"
              value={input.valveLeakageS ?? 2400}
              onChange={(n) => update("valveLeakageS", n)}
            />
            <NumInput label="Площадь стенок шахты, м²" value={input.shaftWallAreaM2 ?? 0} onChange={(n) => update("shaftWallAreaM2", n)} />
            <label>
              Класс герметичности шахты
              <select
                value={input.shaftLeakClass ?? "B"}
                onChange={(e) => update("shaftLeakClass", e.target.value as "A" | "B")}
              >
                <option value="B">Класс B (f = 0,009)</option>
                <option value="A">Класс A (f = 0,027)</option>
              </select>
            </label>
            <NumInput
              label="Макс. скорость в шахте, м/с"
              value={input.shaftMaxVelocityMs ?? 15}
              onChange={(n) => update("shaftMaxVelocityMs", n)}
            />
            <NumInput
              label="Высота шахты для аэродинамики, м (0 — без расчёта)"
              value={input.shaftHeightM ?? 0}
              onChange={(n) => update("shaftHeightM", Math.max(0, n))}
            />
            <NumInput label="Потери сети дымоудаления, Па" value={input.networkLossPa ?? 0} onChange={(n) => update("networkLossPa", n)} />
            <NumInput
              label="Запас напора вентилятора, %"
              value={input.fanReservePercent ?? 15}
              onChange={(n) => update("fanReservePercent", n)}
            />
            <NumInput
              label="Доля компенсационного притока (0,7…1,0)"
              value={input.compensationRatio ?? 0.85}
              onChange={(n) => update("compensationRatio", n)}
            />
          </div>
          <p className="muted small">
            Требования к исполнению вентиляторов (справочно): {SMOKE_FAN_EXECUTIONS.map((e) => e.label).join("; ")}.
          </p>
        </details>
      </section>

      {v && (
        <section className="card">
          <h2>
            Результат: {input.systemCode || "ДУ"} — {SCENARIO_SHORT[scenario]}
          </h2>
          <p>
            Расход дыма: <strong>{formatRu(v.massFlowKgS, 3)} кг/с</strong> · температура:{" "}
            <strong>{formatRu(v.smokeTempC, 1)} °C</strong> · плотность: <strong>{formatRu(v.densityKgM3, 3)} кг/м³</strong> ·
            объёмный расход: <strong>{formatRu(v.volumeFlowM3h, 0)} м³/ч</strong>
          </p>
          <p>
            Вентилятор (с подсосами): <strong>{formatRu(v.fanVolumeFlowM3h, 0)} м³/ч</strong> при{" "}
            <strong>{formatRu(v.fanTempC, 1)} °C</strong> · требуемый напор:{" "}
            <strong>{formatRu(v.requiredPressurePa, 0)} Па</strong>
          </p>
          <p>
            Подсосы: клапаны {formatRu(v.leaksValveKgS, 3)} кг/с, шахта {formatRu(v.leaksShaftKgS, 3)} кг/с · компенсация:{" "}
            <strong>{formatRu(v.compensationM3h, 0)} м³/ч</strong> ({formatRu(v.compensationRatio * 100, 0)} %) · сечение шахты:{" "}
            {formatRu(v.shaftAreaM2, 3)} м²
            {v.flameHeightM !== null ? ` · высота факела: ${formatRu(v.flameHeightM, 2)} м` : ""}
            {v.smokeLayerThicknessM !== null && v.smokeLayerThicknessM !== undefined
              ? ` · толщина дымового слоя: ${formatRu(Math.max(0, v.smokeLayerThicknessM), 2)} м`
              : ""}
          </p>
          {v.parkingMethod && (
            <p className="muted small">
              Вариант паркинга: <strong>{PARKING_METHOD_LABELS[v.parkingMethod]}</strong>
              {v.parkingMethod === "vniiipo"
                ? ` · ${PARKING_STORAGE_LABELS[v.parkingStorage ?? "maneuver"]}; Q_f = ${formatRu((v.parkingFirePowerKw ?? 0) / 1000, 2)} МВт × ${v.parkingTierFactor ?? 1} = ${formatRu(v.fireHeatKw / 1000, 2)} МВт`
                : ""}
            </p>
          )}
          {v.fireSources && v.fireSources.length > 0 && (
            <>
              <p className="muted small">
                Очагов пожара: <strong>{v.fireSources.length}</strong> · минимальное расстояние между очагами:{" "}
                <strong>
                  {v.minFireSourceSpacingM !== null && v.minFireSourceSpacingM !== undefined
                    ? `${formatRu(v.minFireSourceSpacingM, 2)} м`
                    : "—"}
                </strong>{" "}
                · режим: <strong>{v.firePlumeModeUsed === "merged" ? "объединённый факел" : "независимые колонки"}</strong>
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Очаг</th>
                      <th>X, м</th>
                      <th>Y, м</th>
                      <th>F, м²</th>
                      <th>Q_пож, МВт</th>
                      <th>Q_к, кВт</th>
                      <th>G_i колонки, кг/с</th>
                      <th>Ветвь</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.fireSources.map((s, i) => (
                      <tr key={i}>
                        <td>{s.name}</td>
                        <td>{formatRu(s.xM, 2)}</td>
                        <td>{formatRu(s.yM, 2)}</td>
                        <td>{formatRu(s.fireAreaM2, 2)}</td>
                        <td>{formatRu(s.fireHeatKw / 1000, 2)}</td>
                        <td>{formatRu(s.convectiveKw, 1)}</td>
                        <td>{formatRu(s.massFlowKgS, 3)}</td>
                        <td>{s.branch === "flame-zone" ? "ф. (8), зона факела" : "ф. (7), колонка"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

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

          <h3>Схема</h3>
          <SmokeScheme scenario={scenario} result={v} />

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
          <h2>Подбор вентилятора дымоудаления</h2>
          <p className="muted small">
            Требуется: {formatRu(v.fanVolumeFlowM3h, 0)} м³/ч; {formatRu(v.requiredPressurePa, 0)} Па; среда до{" "}
            {formatRu(v.fanTempC, 0)} °C. Подбор — по каталогам вентиляторов с исполнением F400/F600; выбранный
            вентилятор сохраняется вместе с расчётом.
          </p>
          {!catalogs ? (
            <p className="muted">Загрузка каталогов…</p>
          ) : fanResults.length === 0 ? (
            <p className="muted">
              В каталогах нет вентиляторов дымоудаления (исполнение F400/F600) с допустимой температурой среды.
              Проверьте каталоги или исходные данные.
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
                      <th>Среда, °C</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownFans.map((r) => {
                      const active = selectedFan?.fan.id === r.fan.id;
                      return (
                        <tr key={r.fan.id} className={r.ok ? (active ? "row-active" : "") : "row-error"}>
                          <td>
                            <button
                              className={active ? "primary" : ""}
                              disabled={!r.ok}
                              onClick={() => setSelectedFanId(r.fan.id)}
                            >
                              {active ? "Выбран" : "Выбрать"}
                            </button>
                          </td>
                          <td>
                            <strong>{r.fan.model}</strong>
                            <div className="muted small">
                              {r.fan.execution} · {catalogSourceText(r.fan)}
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
                          <td>до {formatRu(r.fan.maxTempC, 0)}</td>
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
                    Выбран: <strong>{selectedFan.fan.model}</strong> ({catalogSourceText(selectedFan.fan)}). Нажмите
                    «Сохранить расчёт», чтобы закрепить выбор.
                  </p>
                  <FanCurveChart
                    result={selectedFan}
                    requiredFlowM3h={v.fanVolumeFlowM3h}
                    requiredPressurePa={v.requiredPressurePa}
                    systemPressurePa={v.networkLossPa + v.shaftLossPa}
                  />
                </>
              )}
            </>
          )}
        </section>
      )}

      <section className="card">
        <h2>Сохранённые расчёты дымоудаления</h2>
        {data.smokeCalcs.length === 0 ? (
          <p className="muted">Сохранённых расчётов пока нет.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Система / расчёт</th>
                  <th>Сценарий</th>
                  <th>Расход вентилятора, м³/ч</th>
                  <th>Температура, °C</th>
                  <th>Проверки</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.smokeCalcs.map((row) => {
                  const parsed = parseSmokeCalc(row);
                  if (!parsed) return null;
                  const failed = parsed.result.checks.filter((c) => !c.ok).length;
                  return (
                    <tr key={row.id} className={row.id === savedId ? "row-active" : ""}>
                      <td>
                        <strong>{parsed.input.systemCode || "ДУ"}</strong>
                        <div className="muted small">{parsed.input.name}</div>
                      </td>
                      <td>{SMOKE_SCENARIO_LABELS[parsed.input.scenario]}</td>
                      <td>{formatRu(parsed.result.fanVolumeFlowM3h, 0)}</td>
                      <td>{formatRu(parsed.result.fanTempC, 0)}</td>
                      <td className={failed > 0 ? "warn" : ""}>
                        {failed > 0 ? `не пройдено: ${failed}` : "✓ все пройдены"}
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
