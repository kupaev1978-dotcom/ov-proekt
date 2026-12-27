import { useEffect, useMemo, useState } from "react";
import type { CatalogRecord } from "../catalog/schema";
import {
  calcSystemAcoustics,
  selectSilencers,
  type AcousticExtraSource,
  type AcousticInput,
  type AcousticNetworkSection,
  type SilencerCandidate,
  type SilencerCandidateResult,
} from "../core/acoustics";
import type { RoomFinishRow } from "../core/roomAcoustics";
import { formatRu } from "../core/units";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import { loadCatalogs } from "../domain/catalogService";
import { calcNetwork } from "../domain/ductNetwork";
import { parseSavedSelection, silencerCandidatesFromCatalogs } from "../domain/equipment";
import { deleteAcousticsCalc, parseAcousticsCalc, saveAcousticsCalc } from "../domain/acousticsService";
import {
  buildAcousticNetworkSections,
  defaultAcousticInput,
  defaultExtraSource,
  defaultRoomFinishArea,
  defaultRoomFinishRow,
} from "../domain/acousticsData";
import type { ProjectData } from "../domain/projectService";
import {
  ACOUSTICS_SOURCE,
  NOISE_LIMIT_PRESETS,
  OCTAVE_BANDS_HZ,
  noisePresetForPurpose,
  type NoisePresetId,
} from "../norms/acoustics";
import {
  DEFAULT_ROOM_FINISH_ID,
  ROOM_FINISH_PRESETS,
  ROOM_FINISHES_SOURCE,
  estimatedRoomSurfaceM2,
  getRoomFinishPreset,
} from "../norms/roomFinishes";
import NumberField from "./NumberField";

function CellNumberInput({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
}) {
  const [text, setText] = useState(() => String(value).replace(".", ","));
  useEffect(() => {
    const parsed = Number(text.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(parsed) || Math.abs(parsed - value) > 1e-9) setText(String(value).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className="acoustic-cell-input"
      aria-label={label}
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
  );
}

export default function AcousticsTab({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const [input, setInput] = useState<AcousticInput>(() => defaultAcousticInput());
  const [flowM3h, setFlowM3h] = useState(1000);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<SilencerCandidate | null>(null);
  const [catalogs, setCatalogs] = useState<CatalogRecord[] | null>(null);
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

  const fanSelections = useMemo(
    () =>
      data.selections.flatMap((row) => {
        const parsed = parseSavedSelection(row);
        if (!parsed || parsed.kind !== "fan") return [];
        return [
          {
            id: row.id,
            label: `${parsed.systemCode} — ${parsed.selected.fan.model} (${formatRu(parsed.selected.fan.noiseDba, 0)} дБА)`,
            systemCode: parsed.systemCode,
            fanModel: parsed.selected.fan.model,
            noiseDba: parsed.selected.fan.noiseDba,
            octaveSpectrum: parsed.selected.fan.soundPowerByOctaveDb,
            requiredFlowM3h: parsed.requiredFlowM3h,
          },
        ];
      }),
    [data.selections],
  );

  const update = <K extends keyof AcousticInput>(key: K, value: AcousticInput[K]) => {
    setInput((prev) => ({ ...prev, [key]: value }));
    setMessage(null);
    setIssue(null);
  };

  const applyRoom = (roomId: string) => {
    if (roomId === "") {
      setInput((prev) => ({ ...prev, roomId: undefined, roomLabel: undefined }));
      setMessage(null);
      setIssue(null);
      return;
    }
    const room = data.rooms.find((r) => r.id === roomId);
    if (!room) return;
    const roomVolume = room.areaM2 * Math.max(0.1, room.heightM);
    setInput((prev) => ({
      ...prev,
      roomId: room.id,
      roomLabel: `${room.number} · ${room.name}`,
      roomVolumeM3: roomVolume,
      presetId: noisePresetForPurpose(room.purpose),
      roomFinishes:
        prev.roomFinishes && prev.roomFinishes.length > 0
          ? prev.roomFinishes
          : [defaultRoomFinishRow(defaultRoomFinishArea(roomVolume), DEFAULT_ROOM_FINISH_ID)],
    }));
    setMessage(null);
    setIssue(null);
  };

  const applyNetwork = (networkId: string) => {
    if (networkId === "") {
      setInput((prev) => ({
        ...prev,
        networkId: undefined,
        networkLabel: undefined,
        networkSections: undefined,
      }));
      setMessage(null);
      setIssue(null);
      return;
    }
    const network = data.networks.find((n) => n.id === networkId);
    if (!network) return;
    const sections: AcousticNetworkSection[] = buildAcousticNetworkSections(network, data.rooms);
    let flow = 0;
    try {
      flow = calcNetwork(network).totalFlowM3h;
    } catch {
      flow = 0;
    }
    setInput((prev) => ({
      ...prev,
      systemCode: network.systemCode || prev.systemCode,
      networkId: network.id,
      networkLabel: `${network.systemCode} (${network.systemKind === "supply" ? "приточная" : "вытяжная"})`,
      networkSections: sections,
    }));
    if (flow > 0) setFlowM3h(Math.round(flow));
    setMessage(null);
    setIssue(null);
  };

  const updateFinish = (index: number, patch: Partial<RoomFinishRow>) => {
    update(
      "roomFinishes",
      (input.roomFinishes ?? []).map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  };

  const addFinish = () => {
    update("roomFinishes", [...(input.roomFinishes ?? []), defaultRoomFinishRow(0, DEFAULT_ROOM_FINISH_ID)]);
  };

  const removeFinish = (index: number) => {
    update(
      "roomFinishes",
      (input.roomFinishes ?? []).filter((_row, i) => i !== index),
    );
  };

  const applyFinishPreset = (index: number, presetId: string) => {
    if (presetId === "custom") {
      updateFinish(index, { presetId: "custom" });
      return;
    }
    const preset = getRoomFinishPreset(presetId);
    updateFinish(index, {
      name: preset.label,
      presetId: preset.id,
      absorption: preset.absorption.slice(),
    });
  };

  const updateExtraSource = (index: number, patch: Partial<AcousticExtraSource>) => {
    update(
      "extraSources",
      (input.extraSources ?? []).map((s, i) => (i === index ? { ...s, ...patch } : s)),
    );
  };

  const addExtraSource = () => {
    update("extraSources", [...(input.extraSources ?? []), defaultExtraSource()]);
  };

  const removeExtraSource = (index: number) => {
    update(
      "extraSources",
      (input.extraSources ?? []).filter((_s, i) => i !== index),
    );
  };

  const applyFan = (id: string) => {
    if (id === "") return;
    const fan = fanSelections.find((f) => f.id === id);
    if (!fan) return;
    setInput((prev) => ({
      ...prev,
      systemCode: fan.systemCode,
      name: `Система ${fan.systemCode} — ${fan.fanModel}`,
      sourceDba: fan.noiseDba,
      sourceOctavePowerDb: fan.octaveSpectrum,
    }));
    if (fan.requiredFlowM3h > 0) setFlowM3h(Math.round(fan.requiredFlowM3h));
    setMessage(null);
    setIssue(null);
  };

  const effectiveInput = useMemo<AcousticInput>(() => {
    if (!selectedCandidate) return input;
    return {
      ...input,
      silencerCount: Math.max(1, Math.round(input.silencerCount) || 1),
      silencerReductionDba: selectedCandidate.noiseReductionDba ?? 0,
      silencerInsertionLossDb: selectedCandidate.insertionLossDb,
    };
  }, [input, selectedCandidate]);

  const calc = useMemo(() => calcSystemAcoustics(effectiveInput), [effectiveInput]);

  const candidates = useMemo(() => (catalogs ? silencerCandidatesFromCatalogs(catalogs) : []), [catalogs]);
  const baseInput = useMemo<AcousticInput>(
    () => ({ ...input, silencerCount: 0, silencerReductionDba: 0, silencerInsertionLossDb: undefined }),
    [input],
  );
  const silencerResults = useMemo<SilencerCandidateResult[]>(() => {
    if (!catalogs || candidates.length === 0) return [];
    return selectSilencers(candidates, baseInput, {
      flowM3h,
      ductEquivalentDiameterMm: input.ductEquivalentDiameterMm,
      count: Math.max(1, Math.round(input.silencerCount) || 1),
    });
  }, [catalogs, candidates, baseInput, flowM3h, input.ductEquivalentDiameterMm, input.silencerCount]);

  const selectedResult = useMemo(
    () => (selectedCandidate ? silencerResults.find((r) => r.item.id === selectedCandidate.id) ?? null : null),
    [selectedCandidate, silencerResults],
  );

  const choose = (candidate: SilencerCandidate) => {
    setSelectedCandidate(candidate);
    setInput((prev) => ({ ...prev, silencerCount: Math.max(1, Math.round(prev.silencerCount) || 1) }));
    setMessage(null);
    setIssue(null);
  };

  const clearSilencer = () => {
    setSelectedCandidate(null);
    setInput((prev) => ({ ...prev, silencerCount: 0, silencerReductionDba: 0, silencerInsertionLossDb: undefined }));
  };

  const openSaved = (id: string) => {
    const row = data.acousticsCalcs.find((r) => r.id === id);
    const parsed = row ? parseAcousticsCalc(row) : null;
    if (!parsed) {
      setIssue("Не удалось прочитать сохранённый расчёт.");
      return;
    }
    setInput(parsed.input);
    setSavedId(row!.id);
    setSelectedCandidate(parsed.selectedSilencer?.item ?? null);
    if (parsed.flowM3h !== undefined && parsed.flowM3h > 0) setFlowM3h(parsed.flowM3h);
    setMessage(null);
    setIssue(null);
  };

  const save = async () => {
    if (!calc.ok || !calc.value) {
      setIssue(calc.errors[0]?.message ?? "Расчёт не выполнен.");
      return;
    }
    try {
      const alternatives = silencerResults
        .filter((r) => r.ok && r.item.id !== selectedCandidate?.id)
        .slice(0, 5);
      const id = await saveAcousticsCalc(
        data.project.id,
        {
          input: effectiveInput,
          result: calc.value,
          selectedSilencer: selectedResult ?? (selectedCandidate ? silencerResults.find((r) => r.item.id === selectedCandidate.id) ?? null : null),
          silencerAlternatives: alternatives,
          flowM3h,
        },
        savedId ?? undefined,
      );
      setSavedId(id);
      setMessage("Акустический расчёт сохранён.");
      setIssue(null);
      await onChanged();
    } catch (e) {
      setIssue(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = async (id: string) => {
    await deleteAcousticsCalc(id);
    if (savedId === id) setSavedId(null);
    await onChanged();
  };

  const v = calc.ok ? calc.value : null;

  return (
    <>
      <section className="card">
        <h2>Акустический расчёт вентиляционной системы</h2>
        <p className="muted small">
          Октавный расчёт шума вентилятора в полосах 63…8000 Гц с учётом естественного затухания в воздуховоде
          (СП 271.1325800.2016, таблица 7.1), шумоглушителя и расстояния до расчётной точки; сравнение с предельными
          уровнями по СП 51.13330.2011 (таблица 1, с изм. № 1–4) с поправкой −5 дБ для оборудования систем вентиляции.
          Предельные уровни и затухание сверены; справочные формы спектра и глушителя — {ACOUSTICS_SOURCE}.
        </p>
        <div className="form-row">
          <label>
            Вентилятор из сохранённых подборов
            <select value="" onChange={(e) => applyFan(e.target.value)}>
              <option value="">— выбрать для подстановки —</option>
              {fanSelections.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Система
            <input value={input.systemCode} onChange={(e) => update("systemCode", e.target.value)} />
          </label>
          <label>
            Название расчёта
            <input value={input.name} onChange={(e) => update("name", e.target.value)} />
          </label>
        </div>
        <div className="form-row">
          <label>
            Помещение (расчётная точка и отделка)
            <select value={input.roomId ?? ""} onChange={(e) => applyRoom(e.target.value)}>
              <option value="">— не выбрано (вручную) —</option>
              {data.rooms.map((r) => {
                const floor = data.floors.find((f) => f.id === r.floorId);
                return (
                  <option key={r.id} value={r.id}>
                    эт. {floor?.number ?? "—"} · {r.number} · {r.name}
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            Сеть воздуховодов для распространения шума
            <select value={input.networkId ?? ""} onChange={(e) => applyNetwork(e.target.value)}>
              <option value="">— без сети (одиночный тракт) —</option>
              {data.networks.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.systemCode} · {n.systemKind === "supply" ? "приточная" : "вытяжная"} · участков {n.sections.length}
                </option>
              ))}
            </select>
          </label>
        </div>
        {input.networkLabel && (
          <p className="muted small">
            Выбрана сеть: {input.networkLabel}; участков для расчёта: {input.networkSections?.length ?? 0}. Расчёт
            распространяет октавные уровни по участкам до выпусков (решёток, диффузоров, оборудования) и суммирует их.
          </p>
        )}
        <div className="form-row">
          <NumberField label="Уровень звука вентилятора, дБА" value={input.sourceDba} onChange={(n) => update("sourceDba", n)} />
          <NumberField label="Расход системы, м³/ч" value={flowM3h} onChange={setFlowM3h} />
          <NumberField label="Длина тракта, м" value={input.ductLengthM} onChange={(n) => update("ductLengthM", n)} />
          <NumberField
            label="Эквивалентный диаметр, мм"
            value={input.ductEquivalentDiameterMm}
            onChange={(n) => update("ductEquivalentDiameterMm", n)}
          />
          <NumberField label="Расстояние до точки, м" value={input.receiverDistanceM} onChange={(n) => update("receiverDistanceM", n)} />
          <NumberField label="Количество выпусков" value={input.terminalCount} onChange={(n) => update("terminalCount", n)} />
          <NumberField
            label="Объём помещения, м³ (0 — без отражений)"
            value={input.roomVolumeM3 ?? 0}
            onChange={(n) => update("roomVolumeM3", n > 0 ? n : undefined)}
          />
          <NumberField
            label="Среднее звукопоглощение α (если отделка не задана)"
            value={input.meanAbsorption ?? 0.2}
            hint="Применяется при заданном объёме помещения, если не задана таблица отделки; площадь поверхностей оценивается как 6·V^(2/3)"
            onChange={(n) => update("meanAbsorption", n > 0 && n < 1 ? n : 0.2)}
          />
        </div>
        <div className="form-row">
          <label>
            Предельный уровень (СП 51.13330.2011, с изм. № 1–4)
            <select value={input.presetId} onChange={(e) => update("presetId", e.target.value as NoisePresetId)}>
              {NOISE_LIMIT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.dbaLimit} дБА ({p.reference})
                </option>
              ))}
            </select>
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={input.applyHvacCorrection}
              onChange={(e) => update("applyHvacCorrection", e.target.checked)}
            />
            Поправка −5 дБ для систем вентиляции (прим. 3)
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={!!input.tonalCorrection}
              onChange={(e) => update("tonalCorrection", e.target.checked)}
            />
            Тональный / импульсный шум −5 дБ (прим. 4)
          </label>
        </div>
        {!selectedCandidate && (
          <div className="form-row">
            <NumberField
              label="Глушителей последовательно (вручную)"
              value={input.silencerCount}
              onChange={(n) => update("silencerCount", Math.max(0, Math.round(n)))}
            />
            <NumberField
              label="Снижение шума глушителя, дБА"
              value={input.silencerReductionDba}
              onChange={(n) => update("silencerReductionDba", Math.max(0, n))}
            />
          </div>
        )}
        {selectedCandidate && (
          <div className="form-row">
            <p className="ok small">
              Выбран шумоглушитель: {selectedCandidate.model} ({catalogManufacturer(selectedCandidate)}), снижение{" "}
              {formatRu(selectedCandidate.noiseReductionDba ?? 0, 1)} дБА × {Math.max(1, Math.round(input.silencerCount) || 1)}.{" "}
              {catalogSourceText(selectedCandidate)}
            </p>
            <NumberField
              label="Количество последовательно"
              value={Math.max(1, Math.round(input.silencerCount) || 1)}
              onChange={(n) => update("silencerCount", Math.max(1, Math.round(n)))}
            />
            <button onClick={clearSilencer}>Снять глушитель</button>
          </div>
        )}
        {(input.roomVolumeM3 ?? 0) > 0 && (
          <div className="form-section">
            <h3>Отделка помещения: A и время реверберации T</h3>
            <p className="muted small">
              Эквивалентная площадь звукопоглощения A = Σ(α_i·S_i) и время реверберации T = 0,161·V/A по октавным
              полосам 63…8000 Гц. Коэффициенты звукопоглощения — справочные, требуют сверки: {ROOM_FINISHES_SOURCE}.
            </p>
            {(input.roomFinishes ?? []).length > 0 ? (
              <div className="table-wrap">
                <table className="table acoustic-finish-table">
                  <thead>
                    <tr>
                      <th>Отделка / материал</th>
                      <th>S, м²</th>
                      {OCTAVE_BANDS_HZ.map((freq) => (
                        <th key={freq}>{freq}</th>
                      ))}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {(input.roomFinishes ?? []).map((row, idx) => {
                      const presetValue =
                        row.presetId && ROOM_FINISH_PRESETS.some((p) => p.id === row.presetId) ? row.presetId : "custom";
                      return (
                        <tr key={idx}>
                          <td className="basis">
                            <select value={presetValue} onChange={(e) => applyFinishPreset(idx, e.target.value)}>
                              {ROOM_FINISH_PRESETS.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label}
                                </option>
                              ))}
                              <option value="custom">Свои коэффициенты</option>
                            </select>
                            {presetValue === "custom" && (
                              <input
                                value={row.name}
                                onChange={(e) => updateFinish(idx, { name: e.target.value, presetId: "custom" })}
                                placeholder="Название отделки"
                              />
                            )}
                          </td>
                          <td>
                            <CellNumberInput
                              value={row.areaM2}
                              onChange={(n) => updateFinish(idx, { areaM2: Math.max(0, n) })}
                              label="Площадь отделки, м²"
                            />
                          </td>
                          {OCTAVE_BANDS_HZ.map((freq, band) => (
                            <td key={freq}>
                              <CellNumberInput
                                value={row.absorption[band] ?? 0}
                                onChange={(n) =>
                                  updateFinish(idx, {
                                    presetId: "custom",
                                    absorption: row.absorption.map((v, i) =>
                                      i === band ? Math.min(1, Math.max(0, n)) : v,
                                    ),
                                  })
                                }
                                label={`Коэффициент звукопоглощения ${freq} Гц`}
                              />
                            </td>
                          ))}
                          <td className="actions">
                            <button type="button" onClick={() => removeFinish(idx)} title="Удалить строку отделки">
                              ✕
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">Отделка не задана — используется среднее α из параметров выше.</p>
            )}
            <div className="form-row">
              <button type="button" onClick={addFinish}>
                Добавить строку отделки
              </button>
              <button
                type="button"
                disabled={!(input.roomVolumeM3 && input.roomVolumeM3 > 0)}
                onClick={() =>
                  update("roomFinishes", [
                    defaultRoomFinishRow(defaultRoomFinishArea(input.roomVolumeM3 ?? 0), DEFAULT_ROOM_FINISH_ID),
                  ])
                }
              >
                Заполнить по объёму (6·V^(2/3))
              </button>
              <span className="muted small">
                Оценочная площадь поверхностей: {formatRu(estimatedRoomSurfaceM2(input.roomVolumeM3 ?? 0), 1)} м²
              </span>
            </div>
          </div>
        )}

        <div className="form-section">
          <h3>Дополнительные источники шума</h3>
          <p className="muted small">
            Суммируются с основным источником по звуковой мощности (10·lg Σ 10^(0,1·L)); для источников без паспортного
            октавного спектра применяется справочная форма спектра вентилятора.
          </p>
          {(input.extraSources ?? []).length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Источник</th>
                    <th>Уровень звука, дБА</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {(input.extraSources ?? []).map((src, idx) => (
                    <tr key={src.id || idx}>
                      <td className="basis">
                        <input
                          value={src.label}
                          onChange={(e) => updateExtraSource(idx, { label: e.target.value })}
                          placeholder="Название источника"
                        />
                      </td>
                      <td>
                        <CellNumberInput
                          value={src.sourceDba}
                          onChange={(n) =>
                            updateExtraSource(idx, { sourceDba: Math.max(0, n), octavePowerDb: undefined })
                          }
                          label="Уровень звука дополнительного источника, дБА"
                        />
                      </td>
                      <td className="actions">
                        <button type="button" onClick={() => removeExtraSource(idx)}>
                          Удалить
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button type="button" onClick={addExtraSource}>
            Добавить источник
          </button>
        </div>

        <div className="form-row">
          <button className="primary" disabled={!calc.ok} onClick={() => void save()}>
            Сохранить расчёт
          </button>
          <button
            onClick={() => {
              setInput(defaultAcousticInput());
              setSavedId(null);
              setSelectedCandidate(null);
              setFlowM3h(1000);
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
            <h2>Результат: {input.systemCode || "СП"} — {input.name}</h2>
            <p>
              Источник: <strong>{formatRu(v.sourceDba, 1)} дБА</strong> · Расчётный уровень:{" "}
              <strong>{formatRu(v.estimatedDba, 1)} дБА</strong> · Предел:{" "}
              <strong>{formatRu(v.limitDba, 0)} дБА</strong> · Запас:{" "}
              <strong className={v.marginDba >= 0 ? "" : "warn"}>{formatRu(v.marginDba, 1)} дБ</strong>
            </p>
            <p className="muted small">
              Требуется дополнительное снижение: {formatRu(v.requiredReductionDb, 1)} дБ по октавам /{" "}
              {formatRu(v.requiredReductionDba, 1)} дБА. Предельный уровень: {v.presetLabel}. Модель распространения:{" "}
              {v.spreadingModel === "room" ? "помещение с отражениями" : "свободное поле"}
              {v.roomConstantM2 !== null ? `, R(500 Гц) = ${formatRu(v.roomConstantM2, 1)} м²` : ""}
              {v.roomAcoustics
                ? `; отделка: S = ${formatRu(v.roomAcoustics.totalSurfaceM2, 1)} м², A(500) = ${formatRu(v.roomAcoustics.equivalentAbsorptionAreaM2[3] ?? 0, 2)} м², T(500) = ${v.roomAcoustics.reverberationTimeSec[3] !== null ? formatRu(v.roomAcoustics.reverberationTimeSec[3] ?? 0, 2) : "—"} с`
                : ""}
              {v.network
                ? `; по сети: выпусков ${v.network.terminals.length}, включено ${v.network.includedTerminalIds.length}, суммарно ${formatRu(v.network.summedDba, 1)} дБА`
                : ""}
              .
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
                    <th>Гц</th>
                    <th>L_w ист., дБ</th>
                    <th>Воздуховод, дБ</th>
                    <th>Глушитель, дБ</th>
                    <th>Прочее, дБ</th>
                    <th>L_w выпуск, дБ</th>
                    <th>L_p расч., дБ</th>
                    <th>Предел, дБ</th>
                    <th>Запас, дБ</th>
                  </tr>
                </thead>
                <tbody>
                  {v.bandsHz.map((freq, i) => (
                    <tr key={freq}>
                      <td>{freq}</td>
                      <td>{formatRu(v.sourcePowerDb[i] ?? 0, 1)}</td>
                      <td>{formatRu(v.ductAttenuationDb[i] ?? 0, 1)}</td>
                      <td>{formatRu(v.silencerAttenuationDb[i] ?? 0, 1)}</td>
                      <td>{formatRu(v.extraAttenuationDb[i] ?? 0, 1)}</td>
                      <td>{formatRu(v.terminalPowerDb[i] ?? 0, 1)}</td>
                      <td>{formatRu(v.estimatedLpDb[i] ?? 0, 1)}</td>
                      <td>{formatRu(v.limitDb[i] ?? 0, 1)}</td>
                      <td className={(v.marginDb[i] ?? 0) < 0 ? "warn" : ""}>{formatRu(v.marginDb[i] ?? 0, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="issues">
              {v.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </section>

          {v.roomAcoustics && (
            <section className="card">
              <h2>Акустика помещения{input.roomLabel ? `: ${input.roomLabel}` : ""}</h2>
              <p>
                Объём помещения: <strong>{formatRu(v.roomAcoustics.volumeM3, 1)} м³</strong> · площадь отделки:{" "}
                <strong>{formatRu(v.roomAcoustics.totalSurfaceM2, 1)} м²</strong> · A(500 Гц):{" "}
                <strong>{formatRu(v.roomAcoustics.equivalentAbsorptionAreaM2[3] ?? 0, 2)} м²</strong> · T(500 Гц):{" "}
                <strong>
                  {v.roomAcoustics.reverberationTimeSec[3] !== null
                    ? `${formatRu(v.roomAcoustics.reverberationTimeSec[3] ?? 0, 2)} с`
                    : "—"}
                </strong>
              </p>
              <p className="muted small">
                Эквивалентная площадь звукопоглощения A = Σ(α_i·S_i); время реверберации T = 0,161·V/A (формула Сэбина,
                справочная методика). Коэффициенты звукопоглощения отделки — справочные: {ROOM_FINISHES_SOURCE}.
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Гц</th>
                      <th>A, м²</th>
                      <th>α средний</th>
                      <th>T, с</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.roomAcoustics.bandsHz.map((freq, i) => (
                      <tr key={freq}>
                        <td>{freq}</td>
                        <td>{formatRu(v.roomAcoustics?.equivalentAbsorptionAreaM2[i] ?? 0, 2)}</td>
                        <td>{formatRu(v.roomAcoustics?.meanAbsorption[i] ?? 0, 3)}</td>
                        <td>
                          {v.roomAcoustics?.reverberationTimeSec[i] !== null &&
                          v.roomAcoustics?.reverberationTimeSec[i] !== undefined
                            ? formatRu(v.roomAcoustics.reverberationTimeSec[i] ?? 0, 2)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {v.network && (
            <section className="card">
              <h2>Распространение шума по сети{input.networkLabel ? `: ${input.networkLabel}` : ""}</h2>
              <p>
                Выпусков в сети: <strong>{v.network.terminals.length}</strong> · включено в расчёт:{" "}
                <strong>{v.network.includedTerminalIds.length}</strong>
                {v.network.targetRoomMatched ? " (выбранное помещение)" : ""} · суммарный уровень:{" "}
                <strong>{formatRu(v.network.summedDba, 1)} дБА</strong> · предел:{" "}
                <strong>{formatRu(v.network.limitDba, 0)} дБА</strong> · запас:{" "}
                <strong className={v.network.marginDba >= 0 ? "" : "warn"}>
                  {formatRu(v.network.marginDba, 1)} дБ
                </strong>
              </p>
              <p className="muted small">
                Уровни на выпусках получены вычитанием затухания по пути (длина участков — СП 271.1325800.2016, таблица
                7.1) и суммированием по мощности. Местные сопротивления, ответвления и генерация в решётках не
                рассчитываются.
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Выпуск</th>
                      <th>Тип</th>
                      <th>Помещение</th>
                      <th>Участки пути</th>
                      <th>L_w вып. (500), дБ</th>
                      <th>Затухание (500), дБ</th>
                      <th>L_p (500), дБ</th>
                      <th>L_A, дБА</th>
                      <th>Запас, дБА</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.network.terminals.map((t) => (
                      <tr key={t.sectionId} className={t.inTargetRoom ? "" : "muted"}>
                        <td className="basis">{t.terminalLabel}</td>
                        <td>{t.kind === "grille" ? "решётка" : t.kind === "diffuser" ? "диффузор" : t.kind === "equipment" ? "оборудование" : "выпуск"}</td>
                        <td>{t.roomLabel ?? "—"}</td>
                        <td className="basis">{t.pathSectionIds.length}</td>
                        <td>{formatRu(t.terminalPowerDb[3] ?? 0, 1)}</td>
                        <td>{formatRu(t.pathAttenuationDb[3] ?? 0, 1)}</td>
                        <td>{formatRu(t.receiverLpDb[3] ?? 0, 1)}</td>
                        <td className={t.receiverDba > t.limitDba ? "warn" : ""}>{formatRu(t.receiverDba, 1)}</td>
                        <td className={(t.marginDba ?? 0) < 0 ? "warn" : ""}>{formatRu(t.marginDba, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details>
                <summary>Октавные уровни звуковой мощности на выпусках, дБ</summary>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Выпуск</th>
                        {v.network.terminals[0]?.terminalPowerDb.map((_val, i) => <th key={i}>{OCTAVE_BANDS_HZ[i]}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {v.network.terminals.map((t) => (
                        <tr key={t.sectionId}>
                          <td className="basis">{t.terminalLabel}</td>
                          {t.terminalPowerDb.map((level, i) => (
                            <td key={i}>{formatRu(level, 1)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </section>
          )}

          <section className="card">
            <h2>Подбор шумоглушителей</h2>
            <p className="muted small">
              Кандидаты из каталогов шумоглушителей проверяются по акустике (с учётом отделки помещения и распространения
              по сети, если они заданы), скорости в живом сечении (расход {formatRu(flowM3h, 0)} м³/ч), номинальному
              расходу и типоразмеру воздуховода. Значения демо-каталога — синтетические.
            </p>
            {!catalogs ? (
              <p className="muted">Загрузка каталогов…</p>
            ) : silencerResults.length === 0 ? (
              <p className="muted">В каталогах нет шумоглушителей. Загрузите каталог на вкладке «Каталоги».</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Модель</th>
                      <th>Типоразмер</th>
                      <th>Снижение, дБА</th>
                      <th>Δp, Па</th>
                      <th>v, м/с</th>
                      <th>L_A расч., дБА</th>
                      <th>Статус</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {silencerResults.slice(0, 30).map((r) => (
                      <tr key={r.item.id} className={r.ok ? "" : "row-error"}>
                        <td>
                          <strong>{r.item.model}</strong>
                          <div className="muted small">{catalogSourceText(r.item)}</div>
                        </td>
                        <td>
                          {r.item.shape === "round"
                            ? `⌀ ${r.item.diameterMm ?? "—"} мм`
                            : `${r.item.widthMm ?? "—"}×${r.item.heightMm ?? "—"} мм`}
                          <div className="muted small">L = {r.item.lengthMm} мм</div>
                        </td>
                        <td>{formatRu(r.item.noiseReductionDba ?? 0, 1)}</td>
                        <td>{formatRu(r.pressureDropPa, 1)}</td>
                        <td className={r.velocityOk ? "" : "warn"}>
                          {r.velocityMs !== null ? formatRu(r.velocityMs, 2) : "—"}
                        </td>
                        <td>{r.estimatedDba !== null ? formatRu(r.estimatedDba, 1) : "—"}</td>
                        <td className="basis">
                          {r.ok ? (
                            <span className="ok">подобран</span>
                          ) : (
                            <span className="warn">{r.issues[0] ?? "не проходит проверки"}</span>
                          )}
                          {r.warnings.length > 0 && <div className="muted small">{r.warnings[0]}</div>}
                        </td>
                        <td className="actions">
                          <button
                            className={selectedCandidate?.id === r.item.id ? "primary" : ""}
                            disabled={!r.ok}
                            onClick={() => choose(r.item)}
                            title="Выбрать шумоглушитель"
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
          </section>
        </>
      )}

      <section className="card">
        <h2>Сохранённые акустические расчёты</h2>
        {data.acousticsCalcs.length === 0 ? (
          <p className="muted">Сохранённых расчётов пока нет.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Система</th>
                  <th>Источник, дБА</th>
                  <th>Расчётный, дБА</th>
                  <th>Предел, дБА</th>
                  <th>Глушитель</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.acousticsCalcs.map((row) => {
                  const p = parseAcousticsCalc(row);
                  if (!p) return null;
                  return (
                    <tr key={row.id}>
                      <td>{p.input.systemCode || "—"}</td>
                      <td>{formatRu(p.result.sourceDba, 1)}</td>
                      <td>{formatRu(p.result.estimatedDba, 1)}</td>
                      <td>{formatRu(p.result.limitDba, 0)}</td>
                      <td>
                        {p.selectedSilencer ? (
                          <>
                            <strong>{p.selectedSilencer.item.model}</strong>
                            <div className="muted small">
                              {catalogManufacturer(p.selectedSilencer.item)} · {catalogSourceText(p.selectedSilencer.item)}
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
