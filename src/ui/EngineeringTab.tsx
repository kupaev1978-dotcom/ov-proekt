import { useMemo, useState } from "react";
import { calcElectrical, ELECTRICAL_SOURCE, type ElectricalConsumer } from "../core/electrical";
import { calcFireCategory, FIRE_CATEGORY_LABELS, type FireLoadMaterial } from "../core/fireCategory";
import { formatRu } from "../core/units";
import { buildKipSchedule, kipSignalLabel } from "../domain/kip";
import type { ProjectData } from "../domain/projectService";
import NumberField from "./NumberField";

type Sub = "fire" | "electrical" | "kip";

const DEFAULT_MATERIALS: FireLoadMaterial[] = [
  { name: "Древесина", massKg: 100, heatOfCombustionMJkg: 16.7 },
  { name: "Бумага / картон", massKg: 0, heatOfCombustionMJkg: 17.5 },
  { name: "ЛВЖ", massKg: 0, heatOfCombustionMJkg: 42 },
];

const DEFAULT_CONSUMERS: ElectricalConsumer[] = [
  { name: "Вентилятор П1", ratedPowerKw: 5.5, quantity: 1, demandFactor: 0.8, cosPhi: 0.85, phases: 3, voltageV: 380 },
  { name: "Насос ХС1", ratedPowerKw: 2.2, quantity: 1, demandFactor: 0.8, cosPhi: 0.85, phases: 3, voltageV: 380 },
];

export default function EngineeringTab({ data }: { data: ProjectData }) {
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
      {sub === "electrical" && <ElectricalPanel />}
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

function ElectricalPanel() {
  const [consumers, setConsumers] = useState<ElectricalConsumer[]>(DEFAULT_CONSUMERS.map((c) => ({ ...c })));
  const [cableLength, setCableLength] = useState(30);
  const [maxDrop, setMaxDrop] = useState(5);

  const calc = useMemo(
    () => calcElectrical({ consumers, cableLengthM: cableLength, maxVoltageDropPercent: maxDrop }),
    [consumers, cableLength, maxDrop],
  );
  const v = calc.ok ? calc.value : null;
  const setC = (i: number, patch: Partial<ElectricalConsumer>) =>
    setConsumers((prev) => prev.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));

  return (
    <section className="card">
      <h2>Электрические нагрузки</h2>
      <p className="muted small">
        Установленная и расчётная мощность, ток, подбор кабеля и автомата, проверка падения напряжения. {ELECTRICAL_SOURCE}.
      </p>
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
            {consumers.map((c, i) => (
              <tr key={i}>
                <td>
                  <input value={c.name} onChange={(e) => setC(i, { name: e.target.value })} />
                </td>
                <td>
                  <NumberField label="" value={c.ratedPowerKw} onChange={(n) => setC(i, { ratedPowerKw: Math.max(0, n) })} />
                </td>
                <td>
                  <NumberField label="" value={c.quantity} onChange={(n) => setC(i, { quantity: Math.max(1, Math.round(n)) })} />
                </td>
                <td>
                  <NumberField label="" value={c.demandFactor ?? 0.8} onChange={(n) => setC(i, { demandFactor: Math.min(1, Math.max(0, n)) })} />
                </td>
                <td>
                  <NumberField label="" value={c.cosPhi ?? 0.85} onChange={(n) => setC(i, { cosPhi: Math.min(1, Math.max(0.1, n)) })} />
                </td>
                <td>
                  <select value={c.phases ?? 3} onChange={(e) => setC(i, { phases: Number(e.target.value) === 1 ? 1 : 3 })}>
                    <option value={3}>3</option>
                    <option value={1}>1</option>
                  </select>
                </td>
                <td>
                  <NumberField label="" value={c.voltageV ?? 380} onChange={(n) => setC(i, { voltageV: Math.max(1, n) })} />
                </td>
                <td className="actions">
                  <button onClick={() => setConsumers((prev) => prev.filter((_x, idx) => idx !== i))}>Удалить</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="form-row">
        <button onClick={() => setConsumers((prev) => [...prev, { name: "Потребитель", ratedPowerKw: 1, quantity: 1, demandFactor: 0.8, cosPhi: 0.85, phases: 1, voltageV: 220 }])}>
          Добавить потребителя
        </button>
        <NumberField label="Длина линии, м" value={cableLength} onChange={(n) => setCableLength(Math.max(0, n))} />
        <NumberField label="Допустимое падение напряжения, %" value={maxDrop} onChange={(n) => setMaxDrop(Math.max(0.5, n))} />
      </div>
      {!calc.ok && <p className="warn">{calc.errors[0]?.message}</p>}
      {v && (
        <>
          <p>
            Установленная мощность: <strong>{formatRu(v.installedKw, 2)} кВт</strong> · Расчётная:{" "}
            <strong>{formatRu(v.demandKw, 2)} кВт</strong> · Приведённый ток: <strong>{formatRu(v.totalCurrentA, 1)} А</strong>
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Потребитель</th>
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
                {v.consumers.map((c) => (
                  <tr key={c.name} className={c.ok ? "" : "row-error"}>
                    <td>{c.name}</td>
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
            {v.warnings.map((w, i) => (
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
        Формируется по сохранённым сетям, подборам оборудования и расчётам дымоудаления и подпора. Типы сигналов: AI —
        аналоговый вход, AO — аналоговый выход, DI — дискретный вход, DO — дискретный выход.
      </p>
      <p>
        Точек всего: <strong>{schedule.totals.total}</strong> · AI: {schedule.totals.AI} · AO: {schedule.totals.AO} · DI:{" "}
        {schedule.totals.DI} · DO: {schedule.totals.DO}
      </p>
      {schedule.rows.length === 0 ? (
        <p className="muted">Нет данных: создайте сети или выполните подборы/расчёты.</p>
      ) : (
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
      )}
    </section>
  );
}
