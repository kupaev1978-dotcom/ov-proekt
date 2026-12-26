import { useEffect, useMemo, useState } from "react";
import type { DuctSectionData } from "../core/ductNetwork";
import { formatRu } from "../core/units";
import type { DuctNetworkRow } from "../db/db";
import { NETWORK_DEFAULTS, calcNetwork, generateNetworkFromSystem } from "../domain/ductNetwork";
import type { ProjectData } from "../domain/projectService";
import { saveNetwork } from "../domain/projectService";
import { defaultVelocityLimitMs } from "../norms/ducts";
import DuctScheme from "./DuctScheme";
import SectionEditor from "./SectionEditor";

function parseNum(value: string, fallback: number): number {
  const n = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

export default function DuctNetworkTab({
  data,
  onChanged,
}: {
  data: ProjectData;
  onChanged: () => Promise<void>;
}) {
  const systems = data.summary.systems;
  const [systemKey, setSystemKey] = useState(() =>
    systems[0] ? `${systems[0].kind}:${systems[0].code}` : "",
  );
  const system = systems.find((s) => `${s.kind}:${s.code}` === systemKey) ?? systems[0] ?? null;

  const network = system
    ? data.networks.find(
        (n) => n.projectId === data.project.id && n.systemCode === system.code && n.systemKind === system.kind,
      ) ?? null
    : null;
  const net = useMemo(() => (network ? calcNetwork(network) : null), [network]);

  const [editing, setEditing] = useState<{ section: DuctSectionData; isNew: boolean } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [eqLoss, setEqLoss] = useState(String(NETWORK_DEFAULTS.equipmentLossPa));
  const [reserve, setReserve] = useState(String(NETWORK_DEFAULTS.reservePercent));
  const [maxMismatch, setMaxMismatch] = useState(String(NETWORK_DEFAULTS.maxMismatchPercent));
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    if (!network) return;
    setEqLoss(String(network.equipmentLossPa ?? NETWORK_DEFAULTS.equipmentLossPa));
    setReserve(String(network.reservePercent ?? NETWORK_DEFAULTS.reservePercent));
    setMaxMismatch(String(network.maxMismatchPercent ?? NETWORK_DEFAULTS.maxMismatchPercent));
    // Синхронизация при смене системы; после сохранения значения уже актуальны.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network?.id]);

  const persistSections = async (sections: DuctSectionData[]) => {
    if (!network) return;
    await saveNetwork({ ...network, sections });
    await onChanged();
  };

  const createFromRooms = async () => {
    if (!system) return;
    const sections = generateNetworkFromSystem(data.summary, system.code, system.kind);
    if (sections.length === 0) {
      setMessage("В системе нет помещений с положительным расходом — добавьте участки вручную.");
      return;
    }
    const row: DuctNetworkRow = {
      id: crypto.randomUUID(),
      projectId: data.project.id,
      systemCode: system.code,
      systemKind: system.kind,
      sections,
      equipmentLossPa: NETWORK_DEFAULTS.equipmentLossPa,
      reservePercent: NETWORK_DEFAULTS.reservePercent,
      maxMismatchPercent: NETWORK_DEFAULTS.maxMismatchPercent,
      updatedAt: new Date().toISOString(),
    };
    await saveNetwork(row);
    setMessage(null);
    await onChanged();
  };

  const createEmpty = async () => {
    if (!system) return;
    const row: DuctNetworkRow = {
      id: crypto.randomUUID(),
      projectId: data.project.id,
      systemCode: system.code,
      systemKind: system.kind,
      sections: [],
      equipmentLossPa: NETWORK_DEFAULTS.equipmentLossPa,
      reservePercent: NETWORK_DEFAULTS.reservePercent,
      maxMismatchPercent: NETWORK_DEFAULTS.maxMismatchPercent,
      updatedAt: new Date().toISOString(),
    };
    await saveNetwork(row);
    await onChanged();
  };

  const startAddSection = () => {
    const parent = network?.sections.find((s) => s.kind === "main") ?? network?.sections[0];
    setEditing({
      isNew: true,
      section: {
        id: crypto.randomUUID(),
        name: "Новый участок",
        parentId: parent ? parent.id : null,
        flowM3h: 0,
        lengthM: 5,
        kind: "branch",
        shape: "round",
        sizing: "auto",
        fittings: [],
        velocityLimitMs: defaultVelocityLimitMs("branch"),
      },
    });
  };

  const saveSection = async (sec: DuctSectionData) => {
    if (!network) return;
    const exists = network.sections.some((s) => s.id === sec.id);
    const sections = exists
      ? network.sections.map((s) => (s.id === sec.id ? sec : s))
      : [...network.sections, sec];
    setEditing(null);
    await persistSections(sections);
  };

  const removeSection = async (id: string) => {
    if (!network) return;
    const target = network.sections.find((s) => s.id === id);
    if (!target) return;
    const sections = network.sections
      .filter((s) => s.id !== id)
      .map((s) => (s.parentId === id ? { ...s, parentId: target.parentId } : s));
    await persistSections(sections);
  };

  const saveSettings = async () => {
    if (!network) return;
    await saveNetwork({
      ...network,
      equipmentLossPa: Math.max(0, parseNum(eqLoss, NETWORK_DEFAULTS.equipmentLossPa)),
      reservePercent: Math.max(0, parseNum(reserve, NETWORK_DEFAULTS.reservePercent)),
      maxMismatchPercent: Math.max(0, parseNum(maxMismatch, NETWORK_DEFAULTS.maxMismatchPercent)),
    });
    setSettingsSaved(true);
    await onChanged();
  };

  if (systems.length === 0) {
    return (
      <section className="card">
        <h2>Сеть воздуховодов и аэродинамика</h2>
        <p className="muted">
          В проекте нет систем с расходами. Добавьте помещения с притоком или вытяжкой — системы появятся
          автоматически.
        </p>
      </section>
    );
  }

  const roomById = new Map(data.rooms.map((r) => [r.id, r]));
  const sectionById = network ? new Map(network.sections.map((s) => [s.id, s])) : new Map();
  const resultById = net ? new Map(net.sections.map((r) => [r.section.id, r])) : new Map();
  const worstLeaf = net?.worstLeafId ? sectionById.get(net.worstLeafId) : undefined;

  return (
    <>
      <section className="card">
        <h2>Сеть воздуховодов и аэродинамика</h2>
        <p className="muted small">
          Топология — дерево участков: магистраль от установки и ответвления к помещениям. Расчёт — по формулам
          Альтшуля для трения и Σζ для местных сопротивлений; размеры подбираются по стандартному ряду из
          условия допустимой скорости.
        </p>
        <div className="form-row">
          <label>
            Система
            <select
              value={system ? `${system.kind}:${system.code}` : ""}
              onChange={(e) => {
                setSystemKey(e.target.value);
                setEditing(null);
                setMessage(null);
              }}
            >
              {systems.map((s) => (
                <option key={`${s.kind}:${s.code}`} value={`${s.kind}:${s.code}`}>
                  {s.code} ({s.kind === "supply" ? "приточная" : "вытяжная"}) — {formatRu(s.flowM3h, 0)} м³/ч
                </option>
              ))}
            </select>
          </label>
        </div>

        {!network && system && (
          <>
            <p className="muted">
              Для системы {system.code} сеть ещё не создана. Можно создать её по помещениям системы (магистраль и
              ветви с расходами помещений) или начать с пустой и добавить участки вручную.
            </p>
            <div className="form-row">
              <button className="primary" onClick={() => void createFromRooms()}>
                Создать сеть по помещениям системы
              </button>
              <button onClick={() => void createEmpty()}>Создать пустую сеть</button>
            </div>
            {message && <p className="warn">{message}</p>}
          </>
        )}
      </section>

      {network && net && (
        <>
          <section className="card">
            <h2>
              Система {network.systemCode} · {network.systemKind === "supply" ? "приточная" : "вытяжная"}
            </h2>
            <p>
              Расход системы: <strong>{formatRu(net.totalFlowM3h, 0)} м³/ч</strong> · Потери сети (по наиболее
              нагруженной ветви{worstLeaf ? ` «${worstLeaf.name}»` : ""}):{" "}
              <strong>{formatRu(net.networkLossPa, 1)} Па</strong> · Потери в оборудовании:{" "}
              <strong>{formatRu(net.equipmentLossPa, 1)} Па</strong> · Запас:{" "}
              <strong>{formatRu(net.reservePercent, 0)} %</strong>
            </p>
            <p>
              Требуемый напор вентилятора: <strong>{formatRu(net.requiredPressurePa, 1)} Па</strong> · Требуемый
              расход: <strong>{formatRu(net.requiredFlowM3h, 0)} м³/ч</strong>
              {net.velocityWarnings > 0 && (
                <span className="warn"> · превышений скорости: {net.velocityWarnings}</span>
              )}
            </p>
            {net.errors.length > 0 && (
              <ul className="issues">
                {net.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}

            <h3>Настройки расчёта</h3>
            <div className="form-row">
              <label>
                Потери в оборудовании установки, Па
                <input value={eqLoss} onChange={(e) => { setEqLoss(e.target.value); setSettingsSaved(false); }} inputMode="decimal" />
              </label>
              <label>
                Запас напора, %
                <input value={reserve} onChange={(e) => { setReserve(e.target.value); setSettingsSaved(false); }} inputMode="decimal" />
              </label>
              <label>
                Допустимая невязка ветвей, %
                <input value={maxMismatch} onChange={(e) => { setMaxMismatch(e.target.value); setSettingsSaved(false); }} inputMode="decimal" />
              </label>
            </div>
            <button className="primary" onClick={() => void saveSettings()}>
              Сохранить настройки
            </button>
            {settingsSaved && <span className="ok"> · сохранено</span>}
            <p className="muted small">
              Потери в оборудовании — сумма сопротивлений фильтра, калорифера, охладителя, шумоглушителя и
              клапанов по каталогу; при отсутствии каталога задайте ориентировочно (справочно: фильтр 150 Па,
              калорифер 80 Па, охладитель 120 Па, шумоглушитель 50 Па).
            </p>
          </section>

          <section className="card">
            <h2>Схема сети</h2>
            {network.sections.length === 0 ? (
              <p className="muted">Участков пока нет.</p>
            ) : (
              <>
                <DuctScheme
                  sections={network.sections}
                  results={net.sections}
                  selectedId={editing?.section.id ?? null}
                  onSelect={(id) => {
                    const s = sectionById.get(id);
                    if (s) setEditing({ section: s, isNew: false });
                  }}
                />
                <p className="muted small">Нажмите на участок схемы, чтобы отредактировать его.</p>
              </>
            )}

            <h3>Участки сети</h3>
            <div className="form-row">
              <button className="primary" onClick={startAddSection}>
                Добавить участок
              </button>
            </div>
            {network.sections.length === 0 ? (
              <p className="muted">Добавьте первый участок — магистраль от установки.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Участок</th>
                      <th>L, м³/ч</th>
                      <th>l, м</th>
                      <th>Сечение</th>
                      <th>v / доп., м/с</th>
                      <th>Σζ</th>
                      <th>Δp тр / м, Па</th>
                      <th>Δp уч., Па</th>
                      <th>По пути, Па</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {network.sections.map((s) => {
                      const r = resultById.get(s.id);
                      return (
                        <tr key={s.id} className={!r || !r.velocityOk ? "row-error" : ""}>
                          <td>
                            {s.name}
                            {s.roomId && roomById.get(s.roomId) ? (
                              <span className="muted small"> ({roomById.get(s.roomId)!.number})</span>
                            ) : null}
                          </td>
                          <td>{formatRu(s.flowM3h, 0)}</td>
                          <td>{formatRu(s.lengthM, 1)}</td>
                          <td>
                            {r ? r.sizeLabel : "—"}
                            {r?.autoSelected ? <span className="muted small"> авто</span> : null}
                          </td>
                          <td>
                            {r ? `${formatRu(r.velocityMs, 2)} / ${formatRu(r.velocityLimitMs, 1)}` : "—"}
                          </td>
                          <td>{r ? formatRu(r.zetaTotal, 2) : "—"}</td>
                          <td>{r ? `${formatRu(r.frictionPa, 1)} / ${formatRu(r.localPa, 1)}` : "—"}</td>
                          <td>{r ? formatRu(r.totalPa, 1) : "—"}</td>
                          <td>{r ? formatRu(r.pathLossPa, 1) : "—"}</td>
                          <td className="actions">
                            <button onClick={() => setEditing({ section: s, isNew: false })} title="Редактировать">
                              ✏️
                            </button>
                            <button onClick={() => void removeSection(s.id)} title="Удалить">
                              🗑
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {net.warnings.length > 0 && (
              <>
                <h3>Предупреждения</h3>
                <ul className="issues">
                  {net.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="card">
            <h2>Увязка ветвей</h2>
            <p className="muted small">
              Невязка считается от наиболее нагруженной ветви; допуск —{" "}
              {formatRu(net.maxMismatchPercent, 0)} %. Для ветвей с превышением показана требуемая дополнительная
              потеря давления (диафрагма или балансировочный клапан).
            </p>
            {net.mismatches.length === 0 ? (
              <p className="muted">Нет конечных ветвей для увязки.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Ветвь</th>
                      <th>Потери по пути, Па</th>
                      <th>Невязка, %</th>
                      <th>Диафрагма, Па</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    {net.mismatches.map((m) => {
                      const sec = sectionById.get(m.sectionId);
                      const room = sec?.roomId ? roomById.get(sec.roomId) : undefined;
                      return (
                        <tr key={m.sectionId} className={m.ok ? "" : "row-error"}>
                          <td>{room ? `${room.number} · ${room.name}` : m.name}</td>
                          <td>{formatRu(m.pathLossPa, 1)}</td>
                          <td>{formatRu(m.mismatchPercent, 1)}</td>
                          <td>{m.ok ? "—" : formatRu(m.requiredDampingPa, 0)}</td>
                          <td className={m.ok ? "" : "basis"}>{m.ok ? "✓ в допуске" : m.recommendation}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {editing && (
        <SectionEditor
          section={editing.section}
          sections={network?.sections ?? []}
          rooms={data.rooms}
          isNew={editing.isNew}
          onSave={(sec) => void saveSection(sec)}
          onCancel={() => setEditing(null)}
        />
      )}
    </>
  );
}
