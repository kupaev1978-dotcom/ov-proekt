import { useMemo, useState } from "react";
import type { ProjectData } from "../domain/projectService";
import { updateProjectClimate, updateRoom } from "../domain/projectService";
import { outsideAirPoint } from "../core/climate";
import { DEFAULT_PRESSURE_PA } from "../core/id";
import { formatRu } from "../core/units";
import type { RoomLoads } from "../db/db";
import { CLIMATE_CITIES, CLIMATE_REGIONS, type ClimateParams } from "../norms/climate";
import RoomLoadsEdit from "./RoomLoadsEdit";

function toNum(value: string, fallback: number): number {
  const n = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

function toStr(v: number | undefined): string {
  return v === undefined ? "" : String(v).replace(".", ",");
}

export default function LoadsTab({
  data,
  onChanged,
}: {
  data: ProjectData;
  onChanged: () => Promise<void>;
}) {
  const climate = data.climate;
  const [city, setCity] = useState(climate.city);
  const [cityQuery, setCityQuery] = useState("");
  const [coldT, setColdT] = useState(toStr(climate.cold.tC));
  const [coldH, setColdH] = useState(toStr(climate.cold.hKJkg));
  const [coldWind, setColdWind] = useState(toStr(climate.cold.windMs));
  const [warmT, setWarmT] = useState(toStr(climate.warm.tC));
  const [warmH, setWarmH] = useState(toStr(climate.warm.hKJkg));
  const [warmWind, setWarmWind] = useState(toStr(climate.warm.windMs));
  const [pressure, setPressure] = useState(toStr(climate.pressurePa ?? DEFAULT_PRESSURE_PA));
  const [climateSaved, setClimateSaved] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);

  const preview: ClimateParams = {
    city,
    cold: {
      tC: toNum(coldT, climate.cold.tC),
      hKJkg: toNum(coldH, climate.cold.hKJkg),
      windMs: toNum(coldWind, climate.cold.windMs ?? 0),
    },
    warm: {
      tC: toNum(warmT, climate.warm.tC),
      hKJkg: toNum(warmH, climate.warm.hKJkg),
      windMs: toNum(warmWind, climate.warm.windMs ?? 0),
    },
    pressurePa: toNum(pressure, climate.pressurePa ?? DEFAULT_PRESSURE_PA),
    status: "needs_check",
    source: climate.source,
  };
  const coldPoint = outsideAirPoint(preview.cold, preview.pressurePa);
  const warmPoint = outsideAirPoint(preview.warm, preview.pressurePa);
  const currentCity = CLIMATE_CITIES.find((c) => c.city === city);
  const cityGroups = useMemo(() => {
    const q = cityQuery.trim().toLowerCase();
    const list = q
      ? CLIMATE_CITIES.filter(
          (c) => c.city.toLowerCase().includes(q) || (c.region ?? "").toLowerCase().includes(q),
        )
      : CLIMATE_CITIES;
    const byRegion = new Map<string, ClimateParams[]>();
    for (const c of list) {
      const region = c.region ?? "Прочие";
      const arr = byRegion.get(region);
      if (arr) arr.push(c);
      else byRegion.set(region, [c]);
    }
    const order = new Map(CLIMATE_REGIONS.map((r, i) => [r, i]));
    return Array.from(byRegion.entries()).sort(
      (a, b) =>
        (order.get(a[0]) ?? Number.MAX_SAFE_INTEGER) - (order.get(b[0]) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [cityQuery]);

  const selectCity = (name: string) => {
    const found = CLIMATE_CITIES.find((c) => c.city === name);
    setCity(name);
    if (found) {
      setColdT(toStr(found.cold.tC));
      setColdH(toStr(found.cold.hKJkg));
      setColdWind(toStr(found.cold.windMs));
      setWarmT(toStr(found.warm.tC));
      setWarmH(toStr(found.warm.hKJkg));
      setWarmWind(toStr(found.warm.windMs));
      setPressure(toStr(found.pressurePa ?? DEFAULT_PRESSURE_PA));
    }
    setClimateSaved(false);
  };

  const saveClimate = async () => {
    if (!Number.isFinite(preview.cold.tC) || !Number.isFinite(preview.warm.tC)) return;
    await updateProjectClimate(data.project.id, preview);
    setClimateSaved(true);
    await onChanged();
  };

  const editingRoom = editingRoomId ? data.rooms.find((r) => r.id === editingRoomId) : undefined;

  return (
    <>
      <section className="card">
        <h2>Климат города (СП 131.13330)</h2>
        <p className="muted">
          Параметры А — тёплый период, Б — холодный период по СП 131.13330.2025 (раздел 16, таблицы 5.1 и 6.1).
          Справочник содержит все 551 пункт таблиц; значения сверены с первоисточником, после ручного редактирования
          они считаются требующими сверки.
        </p>
        <div className="form-row">
          <label>
            Поиск по городам и регионам
            <input
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder="Например, Москва или Татарстан"
            />
          </label>
          <label>
            Город / населённый пункт
            <select value={currentCity ? city : ""} onChange={(e) => selectCity(e.target.value)}>
              {!currentCity && <option value="">{city || "— выберите город —"}</option>}
              {cityGroups.length === 0 && (
                <option value="" disabled>
                  — не найдено —
                </option>
              )}
              {cityGroups.map(([region, cities]) => (
                <optgroup key={region} label={region}>
                  {cities.map((c) => (
                    <option key={c.city} value={c.city}>
                      {c.city}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        {currentCity && (
          <p className="muted small">
            Регион: {currentCity.region ?? "—"} · статус:{" "}
            {currentCity.status === "needs_check" ? "требует сверки" : "проверено по СП 131.13330.2025"}
            {currentCity.comment ? ` — ${currentCity.comment}` : ""}
          </p>
        )}

        <h3>Холодный период (Б)</h3>
        <div className="form-row">
          <label>
            t_н, °C
            <input value={coldT} onChange={(e) => { setColdT(e.target.value); setClimateSaved(false); }} inputMode="decimal" />
          </label>
          <label>
            h_н, кДж/кг
            <input value={coldH} onChange={(e) => { setColdH(e.target.value); setClimateSaved(false); }} inputMode="decimal" />
          </label>
          <label>
            Ветер, м/с
            <input value={coldWind} onChange={(e) => { setColdWind(e.target.value); setClimateSaved(false); }} inputMode="decimal" />
          </label>
        </div>
        <p className="muted">
          d_н = {formatRu(coldPoint.dKgKg * 1000, 2)} г/кг · φ_н = {formatRu(coldPoint.phi * 100, 0)} % · p_п ={" "}
          {formatRu(coldPoint.pvPa, 0)} Па
        </p>

        <h3>Тёплый период (А)</h3>
        <div className="form-row">
          <label>
            t_н, °C
            <input value={warmT} onChange={(e) => { setWarmT(e.target.value); setClimateSaved(false); }} inputMode="decimal" />
          </label>
          <label>
            h_н, кДж/кг
            <input value={warmH} onChange={(e) => { setWarmH(e.target.value); setClimateSaved(false); }} inputMode="decimal" />
          </label>
          <label>
            Ветер, м/с
            <input value={warmWind} onChange={(e) => { setWarmWind(e.target.value); setClimateSaved(false); }} inputMode="decimal" />
          </label>
          <label>
            p_б, Па
            <input value={pressure} onChange={(e) => { setPressure(e.target.value); setClimateSaved(false); }} inputMode="numeric" />
          </label>
        </div>
        <p className="muted">
          d_н = {formatRu(warmPoint.dKgKg * 1000, 2)} г/кг · φ_н = {formatRu(warmPoint.phi * 100, 0)} % · p_п ={" "}
          {formatRu(warmPoint.pvPa, 0)} Па · ρ_н = {formatRu(warmPoint.rhoKgM3, 3)} кг/м³
        </p>

        <button className="primary" onClick={() => void saveClimate()}>
          Сохранить климат
        </button>
        {climateSaved && <span className="ok"> · сохранено</span>}
        <p className="muted small">
          Статус значений: 546 городов и населённых пунктов из 551 проверены по СП 131.13330.2025 (раздел 16,
          таблицы 5.1 и 6.1); 5 пунктов требуют сверки (Мариуполь, Запорожье, Аскания-Нова — скорость ветра принята
          1,0 м/с по правилу раздела 16; Биробиджан и Облучье — давление принято 1005 гПа по ближайшему пункту
          региона). После редактирования значения помечаются «требует сверки».
        </p>
      </section>

      <section className="card">
        <h2>Тепловлажностные нагрузки помещений</h2>
        <p>
          Теплопотери: <strong>{formatRu(data.summary.totalHeatLossW / 1000, 2)} кВт</strong> · Теплоизбытки явн.:{" "}
          <strong>{formatRu(data.summary.totalGainSensibleW / 1000, 2)} кВт</strong> · полн.:{" "}
          <strong>{formatRu(data.summary.totalGainTotalW / 1000, 2)} кВт</strong> · Влага:{" "}
          <strong>{formatRu(data.summary.totalMoistureKgS * 3600, 1)} кг/ч</strong>
        </p>
        <p className="muted small">
          Теплопоступления от людей, освещения и оборудования, климатические и микроклиматические значения — справочные,
          требуют сверки. Нажмите «Ограждения», чтобы задать конструкции, остекление, оборудование и вредности.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Эт.</th>
                <th>№</th>
                <th>Помещение</th>
                <th>Теплопотери, Вт</th>
                <th>Явн. поступл., Вт</th>
                <th>Полн. поступл., Вт</th>
                <th>Влага, г/ч</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.summary.rooms.map(({ room, floor, loads }) => {
                const l = loads && loads.ok ? loads.value : null;
                const warn = loads && !loads.ok ? loads.errors[0]?.message : null;
                return (
                  <tr key={room.id} className={l ? "" : "row-error"}>
                    <td>{floor?.number ?? "—"}</td>
                    <td>{room.number}</td>
                    <td>{room.name}</td>
                    <td>{l ? formatRu(l.heatLossW, 0) : warn ?? "ошибка"}</td>
                    <td>{l ? formatRu(l.gainSensibleW, 0) : "—"}</td>
                    <td>{l ? formatRu(l.gainTotalW, 0) : "—"}</td>
                    <td>{l ? formatRu(l.moistureGPerH, 0) : "—"}</td>
                    <td className="actions">
                      <button onClick={() => setEditingRoomId(room.id)}>Ограждения</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {editingRoom && (
        <RoomLoadsEdit
          room={editingRoom}
          onCancel={() => setEditingRoomId(null)}
          onSave={(loads: RoomLoads) => {
            void updateRoom(editingRoom.id, { loads }).then(() => {
              setEditingRoomId(null);
              return onChanged();
            });
          }}
        />
      )}
    </>
  );
}
