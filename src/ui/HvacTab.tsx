import { useEffect, useMemo, useState } from "react";
import type { CatalogRecord } from "../catalog/schema";
import {
  selectChillers,
  selectCurtains,
  selectFanCoils,
  selectSplits,
  selectVrf,
  type ChillerCandidateResult,
  type CurtainCandidateResult,
  type FanCoilCandidateResult,
  type SplitCandidateResult,
} from "../core/hvac";
import { formatRu } from "../core/units";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import { deleteSelection, loadCatalogs, saveSelection } from "../domain/catalogService";
import {
  chillerCandidatesFromCatalogs,
  curtainCandidatesFromCatalogs,
  fanCoilCandidatesFromCatalogs,
  splitCandidatesFromCatalogs,
  vrfCandidatesFromCatalogs,
} from "../domain/equipment";
import { isHvacKind, parseHvacSelection, summarizeHvacSelections, type SavedHvacSelection } from "../domain/hvacData";
import type { ProjectData } from "../domain/projectService";

function NumInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  const [text, setText] = useState(() => String(value).replace(".", ","));
  useEffect(() => {
    const parsed = Number(text.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(parsed) || Math.abs(parsed - value) > 1e-9) setText(String(value).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <label>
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

interface RoomLoadOption {
  roomId: string;
  label: string;
  coolingKw: number;
  heatingKw: number;
  areaM2: number;
}

const HVAC_KIND_LABELS: Record<string, string> = {
  split: "Сплит-система",
  precision: "Прецизионный кондиционер",
  multisplit: "Мультисплит",
  vrf: "VRF/VRV",
  chiller: "Чиллер",
  fanCoil: "Фанкойл",
  curtain: "Воздушно-тепловая завеса",
};

function useRoomLoads(data: ProjectData): RoomLoadOption[] {
  return useMemo(
    () =>
      data.summary.rooms.flatMap((r) => {
        if (!r.loads?.ok || !r.loads.value) return [];
        return [
          {
            roomId: r.room.id,
            label: `${r.room.number} · ${r.room.name}`,
            coolingKw: r.loads.value.gainTotalW / 1000,
            heatingKw: r.loads.value.heatLossW / 1000,
            areaM2: r.room.areaM2,
          },
        ];
      }),
    [data.summary.rooms],
  );
}

export default function HvacTab({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const [catalogs, setCatalogs] = useState<CatalogRecord[] | null>(null);
  const [sub, setSub] = useState<"local" | "vrf" | "chiller" | "fanCoil" | "curtain">("local");

  useEffect(() => {
    let alive = true;
    void loadCatalogs().then((list) => {
      if (alive) setCatalogs(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const roomLoads = useRoomLoads(data);
  const hvacSummary = useMemo(() => summarizeHvacSelections(data.selections), [data.selections]);
  const requiredCoolingKw = data.summary.totalGainTotalW / 1000;
  const requiredHeatingKw = data.summary.totalHeatLossW / 1000;

  return (
    <>
      <section className="card">
        <h2>Кондиционирование и холодоснабжение</h2>
        <p className="muted small">
          Подбор сплит-систем и мультисплитов, прецизионных кондиционеров, VRF/VRV, чиллеров, фанкойлов и
          воздушно-тепловых завес по каталогам. Расчётные нагрузки помещений берутся из тепловлажностных расчётов
          (тёплый и холодный периоды). Подборы сохраняются в проекте и попадают в отчёт.
        </p>
        <div className="tabs">
          <button className={sub === "local" ? "active" : ""} onClick={() => setSub("local")}>
            Сплит / мультисплит / прецизионный
          </button>
          <button className={sub === "vrf" ? "active" : ""} onClick={() => setSub("vrf")}>
            VRF / VRV
          </button>
          <button className={sub === "chiller" ? "active" : ""} onClick={() => setSub("chiller")}>
            Чиллер
          </button>
          <button className={sub === "fanCoil" ? "active" : ""} onClick={() => setSub("fanCoil")}>
            Фанкойл
          </button>
          <button className={sub === "curtain" ? "active" : ""} onClick={() => setSub("curtain")}>
            Воздушно-тепловая завеса
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Сводка по зданию</h2>
        <p>
          Требуется по расчёту: холод <strong>{formatRu(requiredCoolingKw, 1)} кВт</strong> (полные теплоизбытки) ·
          тепло <strong>{formatRu(requiredHeatingKw, 1)} кВт</strong> (теплопотери)
        </p>
        <p>
          Подобрано оборудованием: холод <strong>{formatRu(hvacSummary.totals.coolingKw, 1)} кВт</strong> · тепло{" "}
          <strong>{formatRu(hvacSummary.totals.heatingKw, 1)} кВт</strong> · электрическая мощность{" "}
          <strong>{formatRu(hvacSummary.totals.electricKw, 2)} кВт</strong> · расход воздуха{" "}
          <strong>{formatRu(hvacSummary.totals.airflowM3h, 0)} м³/ч</strong> · позиций: {hvacSummary.totals.count}
        </p>
        {hvacSummary.totals.coolingKw > 0 && requiredCoolingKw > 0 && (
          <p className="muted small">
            Покрытие расчётной холодопроизводительности подобранным оборудованием:{" "}
            {formatRu((hvacSummary.totals.coolingKw / requiredCoolingKw) * 100, 0)} %.
          </p>
        )}
      </section>

      {!catalogs ? (
        <section className="card">
          <p className="muted">Загрузка каталогов…</p>
        </section>
      ) : sub === "local" ? (
        <LocalPicker data={data} roomLoads={roomLoads} catalogs={catalogs} onChanged={onChanged} />
      ) : sub === "vrf" ? (
        <VrfPicker data={data} roomLoads={roomLoads} catalogs={catalogs} onChanged={onChanged} />
      ) : sub === "chiller" ? (
        <ChillerPicker data={data} catalogs={catalogs} onChanged={onChanged} />
      ) : sub === "fanCoil" ? (
        <FanCoilPicker data={data} roomLoads={roomLoads} catalogs={catalogs} onChanged={onChanged} />
      ) : (
        <CurtainPicker data={data} catalogs={catalogs} onChanged={onChanged} />
      )}

      <SavedHvacList data={data} onChanged={onChanged} />
    </>
  );
}

// --- Общие элементы таблиц -----------------------------------------------------

function StatusCell({ issues }: { issues: string[] }) {
  if (issues.length === 0) return <td>✓ подходит</td>;
  return <td className="basis warn">{issues[0]}</td>;
}

// --- Сплит / мультисплит / прецизионный -----------------------------------------

function LocalPicker({
  data,
  roomLoads,
  catalogs,
  onChanged,
}: {
  data: ProjectData;
  roomLoads: RoomLoadOption[];
  catalogs: CatalogRecord[];
  onChanged: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"split" | "precision" | "multisplit">("split");
  const [roomId, setRoomId] = useState("");
  const room = roomLoads.find((r) => r.roomId === roomId) ?? roomLoads[0] ?? null;

  const [indoorType, setIndoorType] = useState("");
  const [maxNoise, setMaxNoise] = useState("");
  const [pipeLength, setPipeLength] = useState("15");
  const [heightDiff, setHeightDiff] = useState("5");
  const [marginPct, setMarginPct] = useState("7");
  const [requireHeating, setRequireHeating] = useState(false);
  const [simultaneity, setSimultaneity] = useState("0.9");
  const [selectedRooms, setSelectedRooms] = useState<Set<string>>(() => new Set(roomLoads.map((r) => r.roomId)));
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const candidates = useMemo(() => splitCandidatesFromCatalogs(catalogs), [catalogs]);
  const modeCandidates = useMemo(() => {
    if (mode === "precision") return candidates.filter((c) => c.indoorUnitType === "precision");
    if (mode === "multisplit") return candidates.filter((c) => c.multiSplit);
    return candidates.filter((c) => c.indoorUnitType !== "precision" && !c.multiSplit);
  }, [candidates, mode]);

  const selectedRoomList = roomLoads.filter((r) => selectedRooms.has(r.roomId));
  const groupCooling = selectedRoomList.reduce((s, r) => s + r.coolingKw, 0);
  const groupHeating = selectedRoomList.reduce((s, r) => s + r.heatingKw, 0);
  const sim = Math.max(0.1, Math.min(1, Number(simultaneity.replace(",", ".")) || 0.9));

  const results = useMemo<SplitCandidateResult[]>(() => {
    const marginPercent = Number(marginPct.replace(",", ".")) || 7;
    const pipe = Number(pipeLength.replace(",", ".")) || undefined;
    const height = Number(heightDiff.replace(",", ".")) || undefined;
    const noise = maxNoise.trim() === "" ? undefined : Number(maxNoise.replace(",", ".")) || undefined;
    if (mode === "multisplit") {
      if (selectedRoomList.length === 0) return [];
      return selectSplits(modeCandidates, {
        requiredCoolingKw: groupCooling * sim,
        requiredHeatingKw: groupHeating * sim,
        requireHeating,
        multiSplit: true,
        roomsCount: selectedRoomList.length,
        marginPercent,
        pipeLengthM: pipe,
        heightDiffM: height,
        outdoorTempCoolingC: data.climate.warm.tC,
        outdoorTempHeatingC: data.climate.cold.tC,
      });
    }
    if (!room) return [];
    return selectSplits(modeCandidates, {
      requiredCoolingKw: room.coolingKw,
      requiredHeatingKw: room.heatingKw,
      requireHeating,
      indoorType: indoorType || undefined,
      maxNoiseDba: noise,
      pipeLengthM: pipe,
      heightDiffM: height,
      outdoorTempCoolingC: data.climate.warm.tC,
      outdoorTempHeatingC: data.climate.cold.tC,
      roomAreaM2: room.areaM2,
      marginPercent,
      multiSplit: false,
    });
  }, [
    mode,
    modeCandidates,
    room,
    selectedRoomList.length,
    groupCooling,
    groupHeating,
    sim,
    marginPct,
    pipeLength,
    heightDiff,
    maxNoise,
    requireHeating,
    indoorType,
    data.climate.warm.tC,
    data.climate.cold.tC,
  ]);

  const targetId = mode === "multisplit" ? "group" : room?.roomId ?? "";
  const targetLabel =
    mode === "multisplit" ? `Мультисплит: ${selectedRoomList.length} помещений` : room?.label ?? "";
  const savedId = `${data.project.id}:${mode}:${targetId}`;
  const existing = data.selections.find((s) => s.id === savedId);

  const choose = async (r: SplitCandidateResult) => {
    await saveSelection({
      id: savedId,
      projectId: data.project.id,
      kind: mode,
      roomId: mode === "multisplit" ? undefined : room?.roomId,
      payloadJson: JSON.stringify({
        kind: mode,
        targetId,
        targetLabel,
        input: {
          requiredCoolingKw: mode === "multisplit" ? groupCooling * sim : room?.coolingKw ?? 0,
          requiredHeatingKw: mode === "multisplit" ? groupHeating * sim : room?.heatingKw ?? 0,
          requireHeating,
          multiSplit: mode === "multisplit",
          roomsCount: mode === "multisplit" ? selectedRoomList.length : 1,
        },
        selected: r,
        alternatives: results.filter((x) => x.ok && x.item.id !== r.item.id).slice(0, 5),
      }),
    });
    setSavedNote(`Сохранено: ${r.item.model} (${targetLabel}).`);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Местные кондиционеры</h2>
        <div className="form-row">
          <label>
            Режим подбора
            <select value={mode} onChange={(e) => setMode(e.target.value as "split" | "precision" | "multisplit")}>
              <option value="split">Сплит-система (одно помещение)</option>
              <option value="precision">Прецизионный кондиционер (одно помещение)</option>
              <option value="multisplit">Мультисплит (группа помещений)</option>
            </select>
          </label>
          {mode !== "multisplit" && (
            <>
              <label>
                Помещение
                <select value={room?.roomId ?? ""} onChange={(e) => { setRoomId(e.target.value); setSavedNote(null); }}>
                  {roomLoads.map((r) => (
                    <option key={r.roomId} value={r.roomId}>
                      {r.label} — холод {formatRu(r.coolingKw, 1)} кВт / тепло {formatRu(r.heatingKw, 1)} кВт
                    </option>
                  ))}
                </select>
              </label>
              {mode === "split" && (
                <label>
                  Тип внутреннего блока
                  <select value={indoorType} onChange={(e) => setIndoorType(e.target.value)}>
                    <option value="">Любой</option>
                    <option value="wall">Настенный</option>
                    <option value="duct">Канальный</option>
                    <option value="cassette">Кассетный</option>
                    <option value="floorCeiling">Напольно-потолочный</option>
                  </select>
                </label>
              )}
            </>
          )}
        </div>

        {mode === "multisplit" && (
          <>
            <p className="muted small">
              Отметьте помещения для мультисплита. Суммарная нагрузка: холод {formatRu(groupCooling, 1)} кВт, тепло{" "}
              {formatRu(groupHeating, 1)} кВт.
            </p>
            <div className="form-row">
              {roomLoads.map((r) => (
                <label key={r.roomId} className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={selectedRooms.has(r.roomId)}
                    onChange={(e) => {
                      setSelectedRooms((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(r.roomId);
                        else next.delete(r.roomId);
                        return next;
                      });
                    }}
                  />
                  {r.label}
                </label>
              ))}
            </div>
            <NumInput label="Коэффициент одновременности" value={sim} onChange={(n) => setSimultaneity(String(n))} />
          </>
        )}

        <div className="form-row">
          <NumInput label="Запас по мощности, %" value={Number(marginPct.replace(",", ".")) || 7} onChange={(n) => setMarginPct(String(n))} />
          <NumInput label="Длина трассы, м" value={Number(pipeLength.replace(",", ".")) || 0} onChange={(n) => setPipeLength(String(n))} />
          <NumInput label="Перепад высот, м" value={Number(heightDiff.replace(",", ".")) || 0} onChange={(n) => setHeightDiff(String(n))} />
          <label>
            Шум не более, дБА
            <input value={maxNoise} onChange={(e) => setMaxNoise(e.target.value)} inputMode="decimal" placeholder="не ограничен" />
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={requireHeating} onChange={(e) => setRequireHeating(e.target.checked)} />
            Проверять теплопроизводительность (обогрев)
          </label>
        </div>
        <p className="muted small">
          Расчётные температуры наружного воздуха: тёплый период {formatRu(data.climate.warm.tC, 1)} °C, холодный{" "}
          {formatRu(data.climate.cold.tC, 1)} °C. Рециркуляционные кондиционеры не подают наружный воздух —
          вентиляция обеспечивается отдельной системой.
        </p>
        {existing && <p className="ok small">Подбор для этого объекта уже сохранён — см. список ниже.</p>}
        {savedNote && <p className="ok">{savedNote}</p>}
      </section>

      <section className="card">
        <h2>
          Результаты: {results.length} моделей
          {mode === "multisplit" && selectedRoomList.length === 0 ? " (выберите помещения)" : ""}
        </h2>
        {results.length === 0 ? (
          <p className="muted">Нет подходящих позиций выбранного типа.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Модель</th>
                  <th>Тип / каталог</th>
                  <th>Q_хол, кВт</th>
                  <th>Q_тепл, кВт</th>
                  <th>N, кВт</th>
                  <th>Шум, дБА</th>
                  <th>Запас</th>
                  <th>Статус</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {results.slice(0, 12).map((r) => (
                  <tr key={r.item.id} className={r.ok ? "" : "row-error"}>
                    <td>
                      <strong>{r.item.model}</strong>
                      <div className="muted small">{catalogManufacturer(r.item)}</div>
                    </td>
                    <td className="basis">
                      {r.item.indoorUnitType}
                      {r.item.multiSplit ? ` · мультисплит до ${r.item.maxIndoorUnits}` : ""} ·{" "}
                      {catalogSourceText(r.item)}
                    </td>
                    <td>{formatRu(r.item.coolingKw, 1)}</td>
                    <td>{formatRu(r.item.heatingKw, 1)}</td>
                    <td>{formatRu(r.item.powerCoolingKw, 2)}</td>
                    <td>{formatRu(r.item.noiseIndoorDba, 0)}</td>
                    <td>{r.coolingMarginPercent !== null ? `${formatRu(r.coolingMarginPercent, 0)} %` : "—"}</td>
                    <StatusCell issues={r.issues} />
                    <td className="actions">
                      <button className="primary" disabled={!r.ok} onClick={() => void choose(r)}>
                        Выбрать
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

// --- VRF -----------------------------------------------------------------------

function VrfPicker({
  data,
  roomLoads,
  catalogs,
  onChanged,
}: {
  data: ProjectData;
  roomLoads: RoomLoadOption[];
  catalogs: CatalogRecord[];
  onChanged: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(roomLoads.map((r) => r.roomId)));
  const [indoorType, setIndoorType] = useState("");
  const [maxNoise, setMaxNoise] = useState("");
  const [simultaneity, setSimultaneity] = useState("0.9");
  const [pipeLength, setPipeLength] = useState("80");
  const [heightDiff, setHeightDiff] = useState("30");
  const [marginPct, setMarginPct] = useState("5");
  const [selectedOutdoorId, setSelectedOutdoorId] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const candidates = useMemo(() => vrfCandidatesFromCatalogs(catalogs), [catalogs]);
  const rooms = roomLoads.filter((r) => selected.has(r.roomId));
  const sim = Math.max(0.1, Math.min(1, Number(simultaneity.replace(",", ".")) || 0.9));

  const result = useMemo(() => {
    if (rooms.length === 0) return null;
    return selectVrf(candidates, candidates, {
      rooms: rooms.map((r) => ({ roomId: r.roomId, label: r.label, coolingKw: r.coolingKw, heatingKw: r.heatingKw, areaM2: r.areaM2 })),
      indoorType: indoorType || undefined,
      maxIndoorNoiseDba: maxNoise.trim() === "" ? undefined : Number(maxNoise.replace(",", ".")) || undefined,
      simultaneity: sim,
      pipeLengthM: Number(pipeLength.replace(",", ".")) || undefined,
      heightDiffM: Number(heightDiff.replace(",", ".")) || undefined,
      outdoorTempCoolingC: data.climate.warm.tC,
      outdoorTempHeatingC: data.climate.cold.tC,
      marginPercent: Number(marginPct.replace(",", ".")) || 5,
    });
  }, [rooms, candidates, indoorType, maxNoise, sim, pipeLength, heightDiff, marginPct, data.climate.warm.tC, data.climate.cold.tC]);

  const selectedOutdoor =
    result?.outdoorOptions.find((o) => o.outdoor.id === selectedOutdoorId && o.ok) ??
    result?.outdoorOptions.find((o) => o.ok) ??
    result?.outdoorOptions[0] ??
    null;

  const savedId = `${data.project.id}:vrf:main`;
  const existing = data.selections.find((s) => s.id === savedId);

  const save = async () => {
    if (!result || !selectedOutdoor) return;
    await saveSelection({
      id: savedId,
      projectId: data.project.id,
      kind: "vrf",
      payloadJson: JSON.stringify({
        kind: "vrf",
        input: { rooms: rooms.map((r) => ({ roomId: r.roomId, label: r.label, coolingKw: r.coolingKw, heatingKw: r.heatingKw, areaM2: r.areaM2 })), simultaneity: sim },
        assignments: result.assignments,
        selectedOutdoor,
        alternatives: result.outdoorOptions.filter((o) => o.ok && o.outdoor.id !== selectedOutdoor.outdoor.id).slice(0, 5),
      }),
    });
    setSavedNote(`Сохранён подбор VRF: ${selectedOutdoor.outdoor.model}.`);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>VRF / VRV</h2>
        <p className="muted small">
          Внутренние блоки подбираются по помещениям, наружный — по сумме нагрузок с коэффициентом одновременности и
          проверкой коэффициента подключения, числа блоков, длины трасс и перепада высот.
        </p>
        {roomLoads.length === 0 ? (
          <p className="muted">Нет помещений с рассчитанными нагрузками.</p>
        ) : (
          <div className="form-row">
            {roomLoads.map((r) => (
              <label key={r.roomId} className="checkbox-label">
                <input
                  type="checkbox"
                  checked={selected.has(r.roomId)}
                  onChange={(e) => {
                    setSelected((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(r.roomId);
                      else next.delete(r.roomId);
                      return next;
                    });
                    setSavedNote(null);
                  }}
                />
                {r.label} ({formatRu(r.coolingKw, 1)} кВт)
              </label>
            ))}
          </div>
        )}
        <div className="form-row">
          <label>
            Тип внутренних блоков
            <select value={indoorType} onChange={(e) => setIndoorType(e.target.value)}>
              <option value="">Любой</option>
              <option value="wall">Настенный</option>
              <option value="duct">Канальный</option>
              <option value="cassette">Кассетный</option>
              <option value="floorCeiling">Напольно-потолочный</option>
            </select>
          </label>
          <NumInput label="Коэффициент одновременности" value={sim} onChange={(n) => setSimultaneity(String(n))} />
          <NumInput label="Запас по мощности, %" value={Number(marginPct.replace(",", ".")) || 5} onChange={(n) => setMarginPct(String(n))} />
          <NumInput label="Длина трассы, м" value={Number(pipeLength.replace(",", ".")) || 0} onChange={(n) => setPipeLength(String(n))} />
          <NumInput label="Перепад высот, м" value={Number(heightDiff.replace(",", ".")) || 0} onChange={(n) => setHeightDiff(String(n))} />
          <label>
            Шум внутренних блоков, дБА
            <input value={maxNoise} onChange={(e) => setMaxNoise(e.target.value)} inputMode="decimal" placeholder="не ограничен" />
          </label>
        </div>
        {existing && <p className="ok small">Подбор VRF уже сохранён — см. список ниже.</p>}
        {savedNote && <p className="ok">{savedNote}</p>}
      </section>

      {result && (
        <>
          <section className="card">
            <h2>Внутренние блоки</h2>
            <p className="muted small">
            Помещений выбрано: {result.assignments.length}. Суммарные нагрузки: холод{" "}
            {formatRu(result.assignments.reduce((s, a) => s + a.requiredCoolingKw, 0), 1)} кВт (с запасом), тепло{" "}
            {formatRu(result.assignments.reduce((s, a) => s + a.requiredHeatingKw, 0), 1)} кВт.
            </p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Помещение</th>
                    <th>Внутренний блок</th>
                    <th>Q_хол, кВт</th>
                    <th>Q_тепл, кВт</th>
                    <th>Шум, дБА</th>
                    <th>Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {result.assignments.map((a) => (
                    <tr key={a.roomId} className={a.ok ? "" : "row-error"}>
                      <td>{a.label}</td>
                      <td>
                        {a.indoor ? (
                          <>
                            <strong>{a.indoor.model}</strong>
                            <div className="muted small">
                              {catalogSourceText(a.indoor)}
                            </div>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>{a.indoor ? formatRu(a.indoor.coolingKw, 1) : "—"}</td>
                      <td>{a.indoor ? formatRu(a.indoor.heatingKw, 1) : "—"}</td>
                      <td>{a.indoor?.noiseDba !== undefined ? formatRu(a.indoor.noiseDba, 0) : "—"}</td>
                      <StatusCell issues={a.issues} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h2>Наружные блоки</h2>
            <p className="muted small">
              Суммарная номинальная мощность внутренних блоков:{" "}
              {formatRu(result.indoorTotalCoolingKw, 1)} кВт. Расчётная нагрузка с коэффициентом одновременности{" "}
              {formatRu(result.simultaneity, 2)}: холод {formatRu(result.designCoolingKw, 1)} кВт, тепло{" "}
              {formatRu(result.designHeatingKw, 1)} кВт.
            </p>
            {result.outdoorOptions.length === 0 ? (
              <p className="muted">В каталоге нет наружных блоков VRF.</p>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Выбор</th>
                        <th>Модель</th>
                        <th>Q_хол, кВт</th>
                        <th>Q_тепл, кВт</th>
                        <th>K_подкл</th>
                        <th>Запас</th>
                        <th>Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.outdoorOptions.slice(0, 8).map((o) => {
                        const active = selectedOutdoor?.outdoor.id === o.outdoor.id;
                        return (
                          <tr key={o.outdoor.id} className={o.ok ? (active ? "row-active" : "") : "row-error"}>
                            <td>
                              <button
                                className={active ? "primary" : ""}
                                disabled={!o.ok}
                                onClick={() => setSelectedOutdoorId(o.outdoor.id)}
                              >
                                {active ? "Выбран" : "Выбрать"}
                              </button>
                            </td>
                            <td>
                              <strong>{o.outdoor.model}</strong>
                              <div className="muted small">
                                {catalogSourceText(o.outdoor)}
                              </div>
                            </td>
                            <td>{formatRu(o.outdoor.coolingKw, 1)}</td>
                            <td>{formatRu(o.outdoor.heatingKw, 1)}</td>
                            <td>{o.connectionRatio !== null ? formatRu(o.connectionRatio, 2) : "—"}</td>
                            <td>{o.coolingMarginPercent !== null ? `${formatRu(o.coolingMarginPercent, 0)} %` : "—"}</td>
                            <StatusCell issues={o.issues} />
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="form-row">
                  <button className="primary" disabled={!selectedOutdoor?.ok} onClick={() => void save()}>
                    Сохранить подбор VRF
                  </button>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}

// --- Чиллер --------------------------------------------------------------------

function ChillerPicker({
  data,
  catalogs,
  onChanged,
}: {
  data: ProjectData;
  catalogs: CatalogRecord[];
  onChanged: () => Promise<void>;
}) {
  const [requiredCooling, setRequiredCooling] = useState(() => Math.max(1, Math.round((data.summary.totalGainTotalW / 1000) * 10) / 10));
  const [requiredHeating, setRequiredHeating] = useState(() => Math.max(0, Math.round((data.summary.totalHeatLossW / 1000) * 10) / 10));
  const [requireHeating, setRequireHeating] = useState(false);
  const [marginPct, setMarginPct] = useState("7");
  const [coolT, setCoolT] = useState("22.6");
  const [heatT, setHeatT] = useState("-25");
  const [deltaT, setDeltaT] = useState("5");
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const candidates = useMemo(() => chillerCandidatesFromCatalogs(catalogs), [catalogs]);
  const results = useMemo<ChillerCandidateResult[]>(
    () =>
      selectChillers(candidates, {
        requiredCoolingKw: requiredCooling,
        requiredHeatingKw: requiredHeating,
        requireHeating,
        marginPercent: Number(marginPct.replace(",", ".")) || 7,
        outdoorTempCoolingC: Number(coolT.replace(",", ".")) || undefined,
        outdoorTempHeatingC: Number(heatT.replace(",", ".")) || undefined,
        chilledWaterDeltaTK: Number(deltaT.replace(",", ".")) || 5,
      }),
    [candidates, requiredCooling, requiredHeating, requireHeating, marginPct, coolT, heatT, deltaT],
  );

  const savedId = `${data.project.id}:chiller:main`;
  const existing = data.selections.find((s) => s.id === savedId);

  const choose = async (r: ChillerCandidateResult) => {
    await saveSelection({
      id: savedId,
      projectId: data.project.id,
      kind: "chiller",
      payloadJson: JSON.stringify({
        kind: "chiller",
        input: { requiredCoolingKw: requiredCooling, requiredHeatingKw: requiredHeating, requireHeating, marginPercent: Number(marginPct) || 7 },
        selected: r,
        alternatives: results.filter((x) => x.ok && x.item.id !== r.item.id).slice(0, 5),
      }),
    });
    setSavedNote(`Сохранено: ${r.item.model}.`);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Чиллер</h2>
        <p className="muted small">
          Подбор по требуемой холодопроизводительности здания (по умолчанию — сумма полных теплоизбытков помещений) с
          проверкой диапазона наружных температур, расхода воды и энергоэффективности.
        </p>
        <div className="form-row">
          <NumInput label="Требуемая холодопроизводительность, кВт" value={requiredCooling} onChange={setRequiredCooling} />
          <NumInput label="Требуемая тепловая мощность, кВт" value={requiredHeating} onChange={setRequiredHeating} />
          <NumInput label="Запас, %" value={Number(marginPct.replace(",", ".")) || 7} onChange={(n) => setMarginPct(String(n))} />
          <NumInput label="Температура наружного воздуха (охлаждение), °C" value={Number(coolT.replace(",", ".")) || 0} onChange={(n) => setCoolT(String(n))} />
          <NumInput label="Температура наружного воздуха (обогрев), °C" value={Number(heatT.replace(",", ".")) || 0} onChange={(n) => setHeatT(String(n))} />
          <NumInput label="Перепад температур воды, К" value={Number(deltaT.replace(",", ".")) || 5} onChange={(n) => setDeltaT(String(n))} />
          <label className="checkbox-label">
            <input type="checkbox" checked={requireHeating} onChange={(e) => setRequireHeating(e.target.checked)} />
            Проверять теплопроизводительность
          </label>
        </div>
        {existing && <p className="ok small">Подбор чиллера уже сохранён — см. список ниже.</p>}
        {savedNote && <p className="ok">{savedNote}</p>}
      </section>

      <section className="card">
        <h2>Результаты: {results.length} моделей</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Модель</th>
                <th>Каталог</th>
                <th>Q_хол, кВт</th>
                <th>Q_тепл, кВт</th>
                <th>N, кВт</th>
                <th>EER</th>
                <th>G_воды, м³/ч</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {results.slice(0, 12).map((r) => (
                <tr key={r.item.id} className={r.ok ? "" : "row-error"}>
                  <td>
                    <strong>{r.item.model}</strong>
                    <div className="muted small">{catalogManufacturer(r.item)}</div>
                  </td>
                  <td className="basis">
                    {catalogSourceText(r.item)}
                  </td>
                  <td>{formatRu(r.item.coolingKw, 1)}</td>
                  <td>{formatRu(r.item.heatingKw ?? 0, 1)}</td>
                  <td>{formatRu(r.item.powerCoolingKw, 1)}</td>
                  <td>{r.item.eer ? formatRu(r.item.eer, 2) : "—"}</td>
                  <td>{formatRu(r.waterFlowM3h, 2)}</td>
                  <StatusCell issues={r.issues} />
                  <td className="actions">
                    <button className="primary" disabled={!r.ok} onClick={() => void choose(r)}>
                      Выбрать
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// --- Фанкойл -------------------------------------------------------------------

function FanCoilPicker({
  data,
  roomLoads,
  catalogs,
  onChanged,
}: {
  data: ProjectData;
  roomLoads: RoomLoadOption[];
  catalogs: CatalogRecord[];
  onChanged: () => Promise<void>;
}) {
  const [roomId, setRoomId] = useState("");
  const room = roomLoads.find((r) => r.roomId === roomId) ?? roomLoads[0] ?? null;
  const [fcType, setFcType] = useState("");
  const [maxNoise, setMaxNoise] = useState("");
  const [marginPct, setMarginPct] = useState("7");
  const [deltaT, setDeltaT] = useState("5");
  const [maxDp, setMaxDp] = useState("");
  const [requireHeating, setRequireHeating] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const candidates = useMemo(() => fanCoilCandidatesFromCatalogs(catalogs), [catalogs]);
  const results = useMemo<FanCoilCandidateResult[]>(() => {
    if (!room) return [];
    return selectFanCoils(candidates, {
      requiredCoolingKw: room.coolingKw,
      requiredHeatingKw: room.heatingKw,
      requireHeating,
      marginPercent: Number(marginPct.replace(",", ".")) || 7,
      fcType: fcType || undefined,
      maxNoiseDba: maxNoise.trim() === "" ? undefined : Number(maxNoise.replace(",", ".")) || undefined,
      waterDeltaTK: Number(deltaT.replace(",", ".")) || 5,
      maxWaterPressureDropKPa: maxDp.trim() === "" ? undefined : Number(maxDp.replace(",", ".")) || undefined,
    });
  }, [room, candidates, requireHeating, marginPct, fcType, maxNoise, deltaT, maxDp]);

  const savedId = room ? `${data.project.id}:fanCoil:${room.roomId}` : "";
  const existing = data.selections.find((s) => s.id === savedId);

  if (!room) {
    return (
      <section className="card">
        <h2>Фанкойл</h2>
        <p className="muted">Нет помещений с рассчитанными нагрузками.</p>
      </section>
    );
  }

  const choose = async (r: FanCoilCandidateResult) => {
    await saveSelection({
      id: savedId,
      projectId: data.project.id,
      kind: "fanCoil",
      roomId: room.roomId,
      payloadJson: JSON.stringify({
        kind: "fanCoil",
        roomId: room.roomId,
        roomLabel: room.label,
        input: { requiredCoolingKw: room.coolingKw, requiredHeatingKw: room.heatingKw, requireHeating },
        selected: r,
        alternatives: results.filter((x) => x.ok && x.item.id !== r.item.id).slice(0, 5),
      }),
    });
    setSavedNote(`Сохранено для ${room.label}: ${r.item.model}.`);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Фанкойл</h2>
        <div className="form-row">
          <label>
            Помещение
            <select value={room.roomId} onChange={(e) => { setRoomId(e.target.value); setSavedNote(null); }}>
              {roomLoads.map((r) => (
                <option key={r.roomId} value={r.roomId}>
                  {r.label} — холод {formatRu(r.coolingKw, 1)} кВт / тепло {formatRu(r.heatingKw, 1)} кВт
                </option>
              ))}
            </select>
          </label>
          <label>
            Тип фанкойла
            <select value={fcType} onChange={(e) => setFcType(e.target.value)}>
              <option value="">Любой</option>
              <option value="wall">Настенный</option>
              <option value="duct">Канальный</option>
              <option value="cassette">Кассетный</option>
              <option value="floorCeiling">Напольно-потолочный</option>
            </select>
          </label>
          <NumInput label="Запас, %" value={Number(marginPct.replace(",", ".")) || 7} onChange={(n) => setMarginPct(String(n))} />
          <NumInput label="Перепад температур воды, К" value={Number(deltaT.replace(",", ".")) || 5} onChange={(n) => setDeltaT(String(n))} />
          <label>
            Сопротивление по воде не более, кПа
            <input value={maxDp} onChange={(e) => setMaxDp(e.target.value)} inputMode="decimal" placeholder="не ограничено" />
          </label>
          <label>
            Шум не более, дБА
            <input value={maxNoise} onChange={(e) => setMaxNoise(e.target.value)} inputMode="decimal" placeholder="не ограничен" />
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={requireHeating} onChange={(e) => setRequireHeating(e.target.checked)} />
            Проверять теплопроизводительность
          </label>
        </div>
        {existing && <p className="ok small">Подбор фанкойла для помещения уже сохранён.</p>}
        {savedNote && <p className="ok">{savedNote}</p>}
      </section>

      <section className="card">
        <h2>Результаты: {results.length} моделей</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Модель</th>
                <th>Тип / каталог</th>
                <th>Q_хол, кВт</th>
                <th>Q_тепл, кВт</th>
                <th>L, м³/ч</th>
                <th>G_воды, м³/ч</th>
                <th>Δp, кПа</th>
                <th>Шум, дБА</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {results.slice(0, 12).map((r) => (
                <tr key={r.item.id} className={r.ok ? "" : "row-error"}>
                  <td>
                    <strong>{r.item.model}</strong>
                    <div className="muted small">{catalogManufacturer(r.item)}</div>
                  </td>
                  <td className="basis">
                    {r.item.fcType} · {catalogSourceText(r.item)}
                  </td>
                  <td>{formatRu(r.item.coolingKw, 1)}</td>
                  <td>{formatRu(r.item.heatingKw, 1)}</td>
                  <td>{formatRu(r.item.airflowM3h, 0)}</td>
                  <td>{formatRu(r.waterFlowM3h, 2)}</td>
                  <td>{formatRu(r.pressureDropKPa, 1)}</td>
                  <td>{formatRu(r.item.noiseDba, 0)}</td>
                  <StatusCell issues={r.issues} />
                  <td className="actions">
                    <button className="primary" disabled={!r.ok} onClick={() => void choose(r)}>
                      Выбрать
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// --- Воздушно-тепловая завеса ---------------------------------------------------

function CurtainPicker({
  data,
  catalogs,
  onChanged,
}: {
  data: ProjectData;
  catalogs: CatalogRecord[];
  onChanged: () => Promise<void>;
}) {
  const [opening, setOpening] = useState("Входная группа");
  const [doorWidth, setDoorWidth] = useState(1.2);
  const [doorHeight, setDoorHeight] = useState(2.1);
  const [curtainType, setCurtainType] = useState("");
  const [mounting, setMounting] = useState("");
  const [maxNoise, setMaxNoise] = useState("");
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const candidates = useMemo(() => curtainCandidatesFromCatalogs(catalogs), [catalogs]);
  const results = useMemo<CurtainCandidateResult[]>(
    () =>
      selectCurtains(candidates, {
        doorWidthM: doorWidth,
        doorHeightM: doorHeight,
        curtainType: curtainType || undefined,
        mounting: mounting || undefined,
        maxNoiseDba: maxNoise.trim() === "" ? undefined : Number(maxNoise.replace(",", ".")) || undefined,
      }),
    [candidates, doorWidth, doorHeight, curtainType, mounting, maxNoise],
  );

  const slug = opening.trim().toLowerCase().replace(/\s+/g, "-") || "main";
  const savedId = `${data.project.id}:curtain:${slug}`;
  const existing = data.selections.find((s) => s.id === savedId);

  const choose = async (r: CurtainCandidateResult) => {
    await saveSelection({
      id: savedId,
      projectId: data.project.id,
      kind: "curtain",
      payloadJson: JSON.stringify({
        kind: "curtain",
        openingLabel: opening || "Проём",
        input: { doorWidthM: doorWidth, doorHeightM: doorHeight },
        selected: r,
        alternatives: results.filter((x) => x.ok && x.item.id !== r.item.id).slice(0, 5),
      }),
    });
    setSavedNote(`Сохранено: ${r.item.model}.`);
    await onChanged();
  };

  return (
    <>
      <section className="card">
        <h2>Воздушно-тепловая завеса</h2>
        <div className="form-row">
          <label>
            Проём / наименование
            <input value={opening} onChange={(e) => setOpening(e.target.value)} />
          </label>
          <NumInput label="Ширина проёма, м" value={doorWidth} onChange={setDoorWidth} />
          <NumInput label="Высота проёма, м" value={doorHeight} onChange={setDoorHeight} />
          <label>
            Тип завесы
            <select value={curtainType} onChange={(e) => setCurtainType(e.target.value)}>
              <option value="">Любой</option>
              <option value="electric">Электрическая</option>
              <option value="water">Водяная</option>
            </select>
          </label>
          <label>
            Установка
            <select value={mounting} onChange={(e) => setMounting(e.target.value)}>
              <option value="">Любая</option>
              <option value="horizontal">Горизонтальная</option>
              <option value="vertical">Вертикальная</option>
            </select>
          </label>
          <label>
            Шум не более, дБА
            <input value={maxNoise} onChange={(e) => setMaxNoise(e.target.value)} inputMode="decimal" placeholder="не ограничен" />
          </label>
        </div>
        {existing && <p className="ok small">Подбор завесы для этого проёма уже сохранён.</p>}
        {savedNote && <p className="ok">{savedNote}</p>}
      </section>

      <section className="card">
        <h2>Результаты: {results.length} моделей</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Модель</th>
                <th>Тип / каталог</th>
                <th>Проём до, м</th>
                <th>Q_тепл, кВт</th>
                <th>L, м³/ч</th>
                <th>Шум, дБА</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {results.slice(0, 12).map((r) => (
                <tr key={r.item.id} className={r.ok ? "" : "row-error"}>
                  <td>
                    <strong>{r.item.model}</strong>
                    <div className="muted small">{catalogManufacturer(r.item)}</div>
                  </td>
                  <td className="basis">
                    {r.item.curtainType === "electric" ? "электрическая" : "водяная"} · {r.item.mounting} ·{" "}
                    {catalogSourceText(r.item)}
                  </td>
                  <td>
                    {formatRu(r.item.maxDoorWidthM, 1)} × {formatRu(r.item.maxDoorHeightM, 1)}
                  </td>
                  <td>{formatRu(r.item.heatingKw, 1)}</td>
                  <td>{formatRu(r.item.airflowM3h, 0)}</td>
                  <td>{r.item.noiseDba ? formatRu(r.item.noiseDba, 0) : "—"}</td>
                  <StatusCell issues={r.issues} />
                  <td className="actions">
                    <button className="primary" disabled={!r.ok} onClick={() => void choose(r)}>
                      Выбрать
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// --- Сохранённые подборы кондиционирования -------------------------------------

function SavedHvacList({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const rows = data.selections.filter((s) => isHvacKind(s.kind));
  if (rows.length === 0) return null;

  const labelOf = (sel: SavedHvacSelection): { target: string; model: string; source: string; status: string } => {
    if (sel.kind === "vrf") {
      const out = sel.selectedOutdoor?.outdoor;
      return {
        target: "VRF-система",
        model: out?.model ?? "—",
        source: out ? `${catalogManufacturer(out)} · ${catalogSourceText(out)}` : "—",
        status: sel.selectedOutdoor?.ok ? "✓ подобран" : "не завершён",
      };
    }
    if (sel.kind === "curtain") {
      return {
        target: sel.openingLabel,
        model: sel.selected.item.model,
        source: `${catalogManufacturer(sel.selected.item)} · ${catalogSourceText(sel.selected.item)}`,
        status: sel.selected.ok ? "✓ подобран" : "не проходит",
      };
    }
    if (sel.kind === "fanCoil") {
      return {
        target: sel.roomLabel,
        model: sel.selected.item.model,
        source: `${catalogManufacturer(sel.selected.item)} · ${catalogSourceText(sel.selected.item)}`,
        status: sel.selected.ok ? "✓ подобран" : "не проходит",
      };
    }
    if (sel.kind === "chiller") {
      return {
        target: "Чиллер",
        model: sel.selected.item.model,
        source: `${catalogManufacturer(sel.selected.item)} · ${catalogSourceText(sel.selected.item)}`,
        status: sel.selected.ok ? "✓ подобран" : "не проходит",
      };
    }
    return {
      target: sel.targetLabel,
      model: sel.selected.item.model,
      source: `${catalogManufacturer(sel.selected.item)} · ${catalogSourceText(sel.selected.item)}`,
      status: sel.selected.ok ? "✓ подобран" : "не проходит",
    };
  };

  return (
    <section className="card">
      <h2>Сохранённые подборы кондиционирования</h2>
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
            {rows.map((row) => {
              const parsed = parseHvacSelection(row);
              if (!parsed) return null;
              const info = labelOf(parsed);
              return (
                <tr key={row.id}>
                  <td>{HVAC_KIND_LABELS[row.kind] ?? row.kind}</td>
                  <td>{info.target}</td>
                  <td>{info.model}</td>
                  <td className="basis">{info.source}</td>
                  <td className={info.status.startsWith("✓") ? "" : "warn"}>{info.status}</td>
                  <td className="actions">
                    <button
                      onClick={() =>
                        void deleteSelection(row.id).then(onChanged)
                      }
                    >
                      Удалить
                    </button>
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
