import { useMemo, useState } from "react";
import { ELECTRICAL_SOURCE, type ElectricalConsumer } from "../core/electrical";
import { calcFireCategory, FIRE_CATEGORY_LABELS, type FireLoadMaterial } from "../core/fireCategory";
import { formatRu } from "../core/units";
import { buildElectricalSchedule } from "../domain/electricalSchedule";
import {
  normalizeElectricalSettings,
  readElectricalSettings,
  type ProjectElectricalSettings,
} from "../domain/electricalSettings";
import { buildKipSchedule, kipDeviceKindLabel, kipSignalLabel } from "../domain/kip";
import { updateProject, type ProjectData } from "../domain/projectService";
import NumberField from "./NumberField";

type Sub = "fire" | "electrical" | "kip";

const DEFAULT_MATERIALS: FireLoadMaterial[] = [
  { name: "Древесина", massKg: 100, heatOfCombustionMJkg: 16.7 },
  { name: "Бумага / картон", massKg: 0, heatOfCombustionMJkg: 17.5 },
  { name: "ЛВЖ", massKg: 0, heatOfCombustionMJkg: 42 },
];

export default function EngineeringTab({
  data,
  onChanged,
}: {
  data: ProjectData;
  onChanged?: () => Promise<void>;
}) {
  const [sub, setSub] = useState<Sub>("fire");

  return (
    <>
      <section className="card">
        <h2>Инженерные расчёты: категории, электрика, КИП</h2>
        <div className="tabs">
          <button className={sub === "fire" ? "active" : ""} onClick={() => setSub("fire")}>
            Категория помещения
          </button>
          <button className={sub === "electrical" ? "active" : ""} onClick={() => setSub("electrical")}>
            Электроснабжение
          </button>
          <button className={sub === "kip" ? "active" : ""} onClick={() => setSub("kip")}>
            КИП и автоматика
          </button>
        </div>
      </section>
      {sub === "fire" && <FireCategoryPanel />}
      {sub === "electrical" && <ElectricalPanel data={data} onChanged={onChanged} />}
      {sub === "kip" && <KipPanel data={data} />}
    </>
  );
}

function FireCategoryPanel() {
  const [roomArea, setRoomArea] = useState(20);
  const [placementArea, setPlacementArea] = useState(10);
  const [materials, setMaterials] = useState<FireLoadMaterial[]>(DEFAULT_MATERIALS.map((m) => ({ ...m })));
  const [gases, setGases] = useState(false);
  const [liquids, setLiquids] = useState(false);

  const calc = useMemo(
    () =>
      calcFireCategory({
        roomAreaM2: roomArea,
        placementAreaM2: placementArea,
        materials,
        hasFlammableGases: gases,
        hasFlammableLiquids: liquids,
      }),
    [roomArea, placementArea, materials, gases, liquids],
  );
  const v = calc.ok ? calc.value : null;

  const setMat = (i: number, patch: Partial<FireLoadMaterial>) =>
    setMaterials((prev) => prev.map((m, idx) => (idx === i ? { ...m, ...patch } : m)));

  return (
    <section className="card">
      <h2>Категория помещения по пожарной нагрузке</h2>
      <p className="muted small">
        Упрощённая оценка по удельной пожарной нагрузке (СП 12.13130.2009 с изм. № 1, приложение Б, таблица Б.1):
        категории В1–В4 и Д. Для категорий А и Б требуется расчёт избыточного давления взрыва — здесь только признак
        наличия горючих газов/ЛВЖ.
      </p>
      <div className="form-row">
        <NumberField label="Площадь помещения, м²" value={roomArea} onChange={setRoomArea} />
        <NumberField label="Площадь размещения нагрузки, м²" value={placementArea} onChange={setPlacementArea} />
        <label className="checkbox-label">
          <input type="checkbox" checked={gases} onChange={(e) => setGases(e.target.checked)} />
          Горючие газы (категория А)
        </label>
        <label className="checkbox-label">
          <input type="checkbox" checked={liquids} onChange={(e) => setLiquids(e.target.checked)} />
          ЛВЖ / горючие пыли (категория Б)
        </label>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Материал</th>
              <th>Масса, кг</th>
              <th>Теплота сгорания, МДж/кг</th>
            </tr>
          </thead>
          <tbody>
            {materials.map((m, i) => (
              <tr key={i}>
                <td>
                  <input value={m.name} onChange={(e) => setMat(i, { name: e.target.value })} />
                </td>
                <td>
                  <NumberField label="" value={m.massKg} onChange={(n) => setMat(i, { massKg: Math.max(0, n) })} />
                </td>
                <td>
                  <NumberField label="" value={m.heatOfCombustionMJkg} onChange={(n) => setMat(i, { heatOfCombustionMJkg: Math.max(0, n) })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="form-row">
        <button onClick={() => setMaterials((prev) => [...prev, { name: "Материал", massKg: 0, heatOfCombustionMJkg: 16.7 }])}>
          Добавить материал
        </button>
      </div>
      {!calc.ok && <p className="warn">{calc.errors[0]?.message}</p>}
      {v && (
        <>
          <p>
            Категория: <strong>{FIRE_CATEGORY_LABELS[v.category]}</strong>
          </p>
          <p className="muted small">
            Пожарная нагрузка: {formatRu(v.totalFireLoadMJ, 1)} МДж; удельная: {formatRu(v.specificLoadMJm2, 1)} МДж/м² на площади{" "}
            {formatRu(v.placementAreaM2, 1)} м².
          </p>
          <p className="muted small">{v.categoryBasis}</p>
          <ul className="checks">
            {v.checks.map((c) => (
              <li key={c.code} className={c.ok ? "check-ok" : "check-bad"}>
                <span>{c.ok ? "✓" : "✗"}</span> {c.title}: {c.message}
              </li>
            ))}
          </ul>
          <ul className="issues">
            {v.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ElectricalPanel({
  data,
  onChanged,
}: {
  data: ProjectData;
  onChanged?: () => Promise<void>;
}) {
  const [settings, setSettings] = useState<ProjectElectricalSettings>(() => readElectricalSettings(data.project));
  const [message, setMessage] = useState<string | null>(null);
  const schedule = useMemo(() => buildElectricalSchedule(data, settings), [data, settings]);
  const v = schedule.result.ok ? schedule.result.value : null;
  const extras = settings.extraConsumers ?? [];

  const setExtra = (i: number, patch: Partial<ElectricalConsumer>) =>
    setSettings((prev) => ({
      ...prev,
      extraConsumers: (prev.extraConsumers ?? []).map((c, idx) => (idx === i ? { ...c, ...patch } : c)),
    }));

  const addExtra = () =>
    setSettings((prev) => ({
      ...prev,
      extraConsumers: [
        ...(prev.extraConsumers ?? []),
        { name: "Дополнительный потребитель", ratedPowerKw: 1, quantity: 1, demandFactor: 0.8, cosPhi: 0.85, phases: 1, voltageV: 220 },
      ],
    }));

  const removeExtra = (i: number) =>
    setSettings((prev) => ({
      ...prev,
      extraConsumers: (prev.extraConsumers ?? []).filter((_c, idx) => idx !== i),
    }));

  const saveSettings = async () => {
    await updateProject(data.project.id, { electrical: normalizeElectricalSettings(settings) });
    setMessage("Настройки расчёта сохранены в проекте.");
    if (onChanged) await onChanged();
  };

  return (
    <section className="card">
      <h2>Электроснабжение и электрические нагрузки</h2>
      <p className="muted small">
        Ведомость формируется по выбранному оборудованию проекта: вентиляторы, установки, насосы, чиллеры, кондиционеры,
        электронагреватели и приводы. Рассчитываются установленная и расчётная мощность с коэффициентом одновременности,
        токи, сечение кабелей, защитные аппараты и падение напряжения. {ELECTRICAL_SOURCE}.
      </p>
      <div className="form-row">
        <NumberField
          label="Коэффициент одновременности k_одн"
          value={settings.simultaneityFactor}
          onChange={(n) => setSettings((prev) => ({ ...prev, simultaneityFactor: Math.min(1, Math.max(0.1, n)) }))}
        />
        <NumberField
          label="Длина линии по умолчанию, м"
          value={settings.cableLengthM}
          onChange={(n) => setSettings((prev) => ({ ...prev, cableLengthM: Math.max(0, n) }))}
        />
        <NumberField
          label="Допустимое падение напряжения, %"
          value={settings.maxVoltageDropPercent}
          onChange={(n) => setSettings((prev) => ({ ...prev, maxVoltageDropPercent: Math.max(0.5, n) }))}
        />
        <button onClick={() => void saveSettings()}>Сохранить настройки</button>
      </div>
      {message && <p className="ok small">{message}</p>}
      {schedule.missingData.length > 0 && (
        <ul className="issues">
          {schedule.missingData.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}

      <h3>Дополнительные потребители (нагреватели, приводы и др.)</h3>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Потребитель</th>
              <th>P, кВт</th>
              <th>Кол-во</th>
              <th>k_с</th>
              <th>cosφ</th>
              <th>Фазы</th>
              <th>U, В</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {extras.map((c, i) => (
              <tr key={i}>
                <td>
                  <input value={c.name} onChange={(e) => setExtra(i, { name: e.target.value })} />
                </td>
                <td>
                  <NumberField label="" value={c.ratedPowerKw} onChange={(n) => setExtra(i, { ratedPowerKw: Math.max(0, n) })} />
                </td>
                <td>
                  <NumberField label="" value={c.quantity} onChange={(n) => setExtra(i, { quantity: Math.max(1, Math.round(n)) })} />
                </td>
                <td>
                  <NumberField label="" value={c.demandFactor ?? 0.8} onChange={(n) => setExtra(i, { demandFactor: Math.min(1, Math.max(0, n)) })} />
                </td>
                <td>
                  <NumberField label="" value={c.cosPhi ?? 0.85} onChange={(n) => setExtra(i, { cosPhi: Math.min(1, Math.max(0.1, n)) })} />
                </td>
                <td>
                  <select value={c.phases ?? 1} onChange={(e) => setExtra(i, { phases: Number(e.target.value) === 3 ? 3 : 1 })}>
                    <option value={3}>3</option>
                    <option value={1}>1</option>
                  </select>
                </td>
                <td>
                  <NumberField label="" value={c.voltageV ?? 220} onChange={(n) => setExtra(i, { voltageV: Math.max(1, n) })} />
                </td>
                <td className="actions">
                  <button onClick={() => removeExtra(i)}>Удалить</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="form-row">
        <button onClick={addExtra}>Добавить потребителя</button>
      </div>

      {!schedule.result.ok && (
        <p className="warn">
          {schedule.result.errors[0]?.message ?? "Нет потребителей для расчёта."} Выберите оборудование в разделах «Оборудование»,
          «Кондиционирование», «Дымоудаление», «Подпор», «Гидравлика» или добавьте потребителей вручную.
        </p>
      )}
      {v && (
        <>
          <h3>Сводка и ведомость нагрузок</h3>
          <p>
            Установленная мощность: <strong>{formatRu(v.installedKw, 2)} кВт</strong> · Расчётная при k_одн ={" "}
            {formatRu(v.simultaneityFactor, 2)}: <strong>{formatRu(v.demandKw, 2)} кВт</strong> · Ток группы:{" "}
            <strong>{formatRu(v.totalCurrentA, 1)} А</strong> · Вводной автомат:{" "}
            <strong>{v.feederBreakerA !== null ? `${v.feederBreakerA} А` : "—"}</strong> · Питающий кабель:{" "}
            <strong>{v.feederCableSectionMm2 !== null ? `${formatRu(v.feederCableSectionMm2, 1)} мм²` : "—"}</strong>
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Поз.</th>
                  <th>Потребитель</th>
                  <th>Категория</th>
                  <th>P уст., кВт</th>
                  <th>P расч., кВт</th>
                  <th>I, А</th>
                  <th>Автомат, А</th>
                  <th>Кабель, мм²</th>
                  <th>ΔU, %</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {schedule.rows.map((c) => (
                  <tr key={c.position} className={c.ok ? "" : "row-error"}>
                    <td>{c.position}</td>
                    <td className="basis">{c.name}</td>
                    <td>{c.category}</td>
                    <td>{formatRu(c.installedKw, 2)}</td>
                    <td>{formatRu(c.demandKw, 2)}</td>
                    <td>{formatRu(c.designCurrentA, 2)}</td>
                    <td>{c.breakerA ?? "—"}</td>
                    <td>{c.cableSectionMm2 ?? "—"}</td>
                    <td>{c.voltageDropPercent !== null ? formatRu(c.voltageDropPercent, 2) : "—"}</td>
                    <td className="basis">
                      {c.ok ? <span className="ok">ок</span> : <span className="warn">{c.issues[0]}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="checks">
            {v.checks.map((c) => (
              <li key={c.code} className={c.ok ? "check-ok" : "check-bad"}>
                <span>{c.ok ? "✓" : "✗"}</span> {c.title}: {c.message}
              </li>
            ))}
          </ul>
          <ul className="issues">
            {schedule.assumptions.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function KipPanel({ data }: { data: ProjectData }) {
  const schedule = useMemo(() => buildKipSchedule(data), [data]);
  return (
    <section className="card">
      <h2>Ведомость КИП и автоматики</h2>
      <p className="muted small">
        Формируется по сохранённым сетям, подборам оборудования и расчётам дымоудаления, подпора и гидравлики. Перечни
        датчиков, контроллеров, исполнительных механизмов, сигналов и блокировок — по СП 484.1311500.2020 и СП
        486.1311500.2020 (требуют сверки с проектом автоматики). Типы сигналов: AI — аналоговый вход, AO — аналоговый
        выход, DI — дискретный вход, DO — дискретный выход.
      </p>
      <p>
        Точек всего: <strong>{schedule.totals.total}</strong> · AI: {schedule.totals.AI} · AO: {schedule.totals.AO} · DI:{" "}
        {schedule.totals.DI} · DO: {schedule.totals.DO} · устройств: <strong>{schedule.deviceTotals.total}</strong> (датчики{" "}
        {schedule.deviceTotals.sensor}, контроллеры {schedule.deviceTotals.controller}, приводы {schedule.deviceTotals.actuator}) ·
        блокировок: <strong>{schedule.interlocks.length}</strong>
      </p>
      {schedule.rows.length === 0 && schedule.devices.length === 0 && schedule.interlocks.length === 0 ? (
        <p className="muted">Нет данных: создайте сети или выполните подборы/расчёты.</p>
      ) : (
        <>
          {schedule.devices.length > 0 && (
            <>
              <h3>Датчики, контроллеры и исполнительные механизмы</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Поз.</th>
                      <th>Система</th>
                      <th>Вид</th>
                      <th>Устройство</th>
                      <th>Тип / прибор</th>
                      <th>Кол-во</th>
                      <th>Примечание</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.devices.map((d) => (
                      <tr key={d.position}>
                        <td>{d.position}</td>
                        <td>{d.system}</td>
                        <td>{kipDeviceKindLabel(d.kind)}</td>
                        <td className="basis">{d.name}</td>
                        <td className="basis">{d.device}</td>
                        <td>{d.quantity}</td>
                        <td className="basis">{d.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {schedule.rows.length > 0 && (
            <>
              <h3>Сигналы ввода/вывода</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Поз.</th>
                      <th>Система</th>
                      <th>Оборудование</th>
                      <th>Параметр</th>
                      <th>Прибор / сигнал</th>
                      <th>Кол-во</th>
                      <th>Тип</th>
                      <th>Примечание</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.rows.map((r) => (
                      <tr key={r.position}>
                        <td>{r.position}</td>
                        <td>{r.system}</td>
                        <td className="basis">{r.equipment}</td>
                        <td className="basis">{r.parameter}</td>
                        <td className="basis">{r.device}</td>
                        <td>{r.quantity}</td>
                        <td title={kipSignalLabel(r.signal)}>{r.signal}</td>
                        <td className="basis">{r.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {schedule.interlocks.length > 0 && (
            <>
              <h3>Перечень сигналов и блокировок</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Поз.</th>
                      <th>Система</th>
                      <th>Блокировка / сигнал</th>
                      <th>Условие</th>
                      <th>Действие</th>
                      <th>Норматив</th>
                      <th>Примечание</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.interlocks.map((it) => (
                      <tr key={it.position}>
                        <td>{it.position}</td>
                        <td>{it.system}</td>
                        <td className="basis">{it.name}</td>
                        <td className="basis">{it.condition}</td>
                        <td className="basis">{it.action}</td>
                        <td className="basis">{it.normative}</td>
                        <td className="basis">{it.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
