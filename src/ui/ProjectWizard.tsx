import { useMemo, useState } from "react";
import { formatRu } from "../core/units";
import type { ProjectData } from "../domain/projectService";
import {
  PROJECT_TEMPLATES,
  getProjectTemplate,
  templateRoomCount,
  templateSystems,
  type ProjectTemplateId,
} from "../domain/projectTemplates";
import {
  applyWizardToProject,
  buildProjectWizardSteps,
  buildWizardPreview,
  createProjectFromWizard,
  draftFromProjectData,
  draftFromTemplate,
  nextWizardKey,
  wizardMetaFromProject,
  WIZARD_STEPS,
  type WizardDraft,
  type WizardDraftRoom,
  type WizardMeta,
} from "../domain/projectWizard";
import { CLIMATE_CITIES } from "../norms/climate";
import { purposeLabel } from "../norms/purposes";
import { PURPOSES } from "./purposes";

interface ProjectWizardProps {
  mode: "new" | "project";
  data?: ProjectData;
  initialTemplateId?: ProjectTemplateId;
  onClose: () => void;
  onDone: (projectId: string) => void;
}

const TEMPLATE_CARDS_ID = "wizard-climate-cities";

function parseNum(value: string): number | null {
  const cleaned = value.replace(/\s/g, "").replace(",", ".");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export default function ProjectWizard({
  mode,
  data,
  initialTemplateId,
  onClose,
  onDone,
}: ProjectWizardProps) {
  const initialTemplate =
    mode === "new"
      ? getProjectTemplate(initialTemplateId ?? "office")
      : getProjectTemplate(data?.project.templateId);
  const initialMeta: WizardMeta =
    mode === "project" && data
      ? wizardMetaFromProject(data)
      : {
          projectName: "",
          buildingName: "Корпус 1",
          city: initialTemplate?.city ?? "Москва",
          templateId: initialTemplate?.id,
          templateNotice: initialTemplate?.notice,
        };
  const initialDraft =
    mode === "project" && data ? draftFromProjectData(data) : draftFromTemplate(initialTemplate);
  const initialStep = (() => {
    if (mode !== "project" || !data) return 0;
    const steps = buildProjectWizardSteps(data);
    const index = steps.findIndex((s) => !s.done);
    return index === -1 ? WIZARD_STEPS.length - 1 : index;
  })();

  const [step, setStep] = useState(initialStep);
  const [meta, setMeta] = useState<WizardMeta>(initialMeta);
  const [draft, setDraft] = useState<WizardDraft>(initialDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(
    () => buildWizardPreview(draft, meta, mode === "project" ? data?.climate : undefined),
    [draft, meta, mode, data],
  );
  const selectedTemplate = getProjectTemplate(meta.templateId);
  const totalRooms = draft.floors.reduce((sum, f) => sum + f.rooms.length, 0);
  const stepDone: boolean[] = [
    meta.projectName.trim().length > 0 && meta.buildingName.trim().length > 0,
    meta.city.trim().length > 0,
    draft.floors.length > 0 && totalRooms > 0,
    preview.summary.systems.length > 0,
    totalRooms > 0 && preview.summary.errorCount === 0,
  ];

  const chooseTemplate = (id: ProjectTemplateId | null) => {
    const template = getProjectTemplate(id ?? undefined);
    setMeta((prev) => ({
      ...prev,
      templateId: template?.id,
      templateNotice: template?.notice,
      city: mode === "new" && template ? template.city : prev.city,
    }));
    setDraft(draftFromTemplate(template));
  };

  const updateFloor = (floorKey: string, patch: { number?: number; name?: string }) => {
    setDraft((prev) => ({
      ...prev,
      floors: prev.floors.map((floor) => (floor.key === floorKey ? { ...floor, ...patch } : floor)),
    }));
  };

  const updateRoom = (floorKey: string, roomKey: string, patch: Partial<WizardDraftRoom>) => {
    setDraft((prev) => ({
      ...prev,
      floors: prev.floors.map((floor) =>
        floor.key === floorKey
          ? {
              ...floor,
              rooms: floor.rooms.map((room) => (room.key === roomKey ? { ...room, ...patch } : room)),
            }
          : floor,
      ),
    }));
  };

  const addFloor = () => {
    setDraft((prev) => {
      const nextNumber = prev.floors.reduce((max, f) => Math.max(max, f.number), 0) + 1;
      return {
        floors: [
          ...prev.floors,
          { key: nextWizardKey("floor"), number: nextNumber, name: `${nextNumber} этаж`, rooms: [] },
        ],
      };
    });
  };

  const removeFloor = (floorKey: string) => {
    setDraft((prev) => (prev.floors.length <= 1 ? prev : { floors: prev.floors.filter((f) => f.key !== floorKey) }));
  };

  const addRoom = (floorKey: string) => {
    setDraft((prev) => ({
      floors: prev.floors.map((floor) => {
        if (floor.key !== floorKey) return floor;
        const numbers = floor.rooms
          .map((r) => Number.parseInt(r.number, 10))
          .filter((n) => Number.isFinite(n));
        const nextNumber = numbers.length > 0 ? Math.max(...numbers) + 1 : floor.number * 100 + 1;
        const room: WizardDraftRoom = {
          key: nextWizardKey("room"),
          number: String(nextNumber),
          name: `Помещение ${nextNumber}`,
          purpose: "office",
          areaM2: 20,
          heightM: 3,
          supplySystem: floor.rooms[0]?.supplySystem ?? "П1",
          exhaustSystem: floor.rooms[0]?.exhaustSystem ?? "В1",
        };
        return { ...floor, rooms: [...floor.rooms, room] };
      }),
    }));
  };

  const removeRoom = (floorKey: string, roomKey: string) => {
    setDraft((prev) => ({
      floors: prev.floors.map((floor) =>
        floor.key === floorKey ? { ...floor, rooms: floor.rooms.filter((r) => r.key !== roomKey) } : floor,
      ),
    }));
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      let projectId: string;
      if (mode === "project" && data) {
        await applyWizardToProject(data.project.id, meta, draft);
        projectId = data.project.id;
      } else {
        projectId = await createProjectFromWizard(meta, draft);
      }
      onDone(projectId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const stepBody = () => {
    if (step === 0) {
      return (
        <>
          <p className="muted small">
            Шаблон заполняет этажи, помещения, типовые нагрузки и системы. Все данные шаблона демонстрационные —
            проверьте и замените их на проектные.
          </p>
          <div className="template-grid">
            {PROJECT_TEMPLATES.map((template) => {
              const systems = templateSystems(template);
              const active = meta.templateId === template.id;
              return (
                <button
                  key={template.id}
                  type="button"
                  className={`template-card${active ? " active" : ""}`}
                  onClick={() => chooseTemplate(template.id)}
                >
                  <strong>{template.title}</strong>
                  <span className="muted small">{template.description}</span>
                  <span className="muted small">
                    Этажей: {template.floors.length} · помещений: {templateRoomCount(template)}
                  </span>
                  <span className="muted small">
                    Типовые системы: {systems.map((s) => `${s.code} (${s.kind === "supply" ? "приток" : "вытяжка"})`).join(", ")}
                  </span>
                  <span className="template-demo-badge">демо-данные · требуют проверки</span>
                </button>
              );
            })}
            <button
              type="button"
              className={`template-card${meta.templateId === undefined && mode === "new" ? " active" : ""}`}
              onClick={() => chooseTemplate(null)}
            >
              <strong>Без шаблона</strong>
              <span className="muted small">Пустой проект с одним этажом — заполните помещения вручную.</span>
            </button>
          </div>
          {mode === "project" && totalRooms > 0 && (
            <p className="muted small">
              Выбор шаблона заменит текущие этажи и помещения проекта при сохранении мастера.
            </p>
          )}
          <div className="form-row">
            <label>
              Название объекта
              <input
                value={meta.projectName}
                onChange={(e) => setMeta((m) => ({ ...m, projectName: e.target.value }))}
                placeholder="ЖК «Северный», корпус 2"
              />
            </label>
            <label>
              Здание / корпус
              <input
                value={meta.buildingName}
                onChange={(e) => setMeta((m) => ({ ...m, buildingName: e.target.value }))}
                placeholder="Корпус 1"
              />
            </label>
          </div>
          {meta.templateNotice && <p className="template-notice">{meta.templateNotice}</p>}
        </>
      );
    }

    if (step === 1) {
      return (
        <>
          <p className="muted small">
            Город задаёт расчётные параметры наружного воздуха для теплопотерь, теплоизбытков и воздухообмена.
          </p>
          <div className="form-row">
            <label>
              Город
              <input
                value={meta.city}
                list={TEMPLATE_CARDS_ID}
                onChange={(e) => setMeta((m) => ({ ...m, city: e.target.value }))}
                placeholder="Москва"
              />
            </label>
          </div>
          <datalist id={TEMPLATE_CARDS_ID}>
            {CLIMATE_CITIES.map((c) => (
              <option key={c.city} value={c.city} />
            ))}
          </datalist>
          {preview.climateMatched ? (
            <p className="ok small">
              Климат: {preview.climate.city}, холодный период {formatRu(preview.climate.cold.tC, 1)} °C, тёплый период{" "}
              {formatRu(preview.climate.warm.tC, 1)} °C.
            </p>
          ) : (
            <p className="warn small">
              Город «{meta.city || "не указан"}» не найден в справочнике: используются параметры по умолчанию для{" "}
              {preview.climate.city}. Уточните климат в проекте после создания.
            </p>
          )}
          {meta.templateNotice && (
            <p className="template-notice">
              {selectedTemplate ? `Шаблон «${selectedTemplate.title}»: ` : ""}
              {meta.templateNotice}
            </p>
          )}
        </>
      );
    }

    if (step === 2) {
      return (
        <>
          <p className="muted small">
            Проверьте этажи и помещения: номера, названия, назначения, площади, высоты и число людей. Нагрузки
            шаблона сохранены для {preview.loadsRoomCount} из {totalRooms} помещений; изменить их можно после
            создания в разделе «Нагрузки».
          </p>
          {meta.templateNotice && <p className="template-notice">{meta.templateNotice}</p>}
          {draft.floors.map((floor) => (
            <div className="wizard-floor" key={floor.key}>
              <div className="wizard-floor-head">
                <label>
                  Этаж №
                  <input
                    type="number"
                    className="wizard-floor-number"
                    value={floor.number}
                    onChange={(e) => updateFloor(floor.key, { number: parseNum(e.target.value) ?? floor.number })}
                  />
                </label>
                <label>
                  Название этажа
                  <input
                    value={floor.name}
                    onChange={(e) => updateFloor(floor.key, { name: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  disabled={draft.floors.length <= 1}
                  onClick={() => removeFloor(floor.key)}
                >
                  Удалить этаж
                </button>
              </div>
              <div className="table-wrap">
                <table className="table wizard-rooms-table">
                  <thead>
                    <tr>
                      <th>№</th>
                      <th>Название</th>
                      <th>Назначение</th>
                      <th>S, м²</th>
                      <th>H, м</th>
                      <th>Люди</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {floor.rooms.map((room) => (
                      <tr key={room.key}>
                        <td>
                          <input
                            value={room.number}
                            onChange={(e) => updateRoom(floor.key, room.key, { number: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            value={room.name}
                            onChange={(e) => updateRoom(floor.key, room.key, { name: e.target.value })}
                          />
                        </td>
                        <td>
                          <select
                            value={room.purpose}
                            onChange={(e) =>
                              updateRoom(floor.key, room.key, {
                                purpose: e.target.value as WizardDraftRoom["purpose"],
                              })
                            }
                          >
                            {PURPOSES.map((p) => (
                              <option key={p.code} value={p.code}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            value={room.areaM2}
                            onChange={(e) =>
                              updateRoom(floor.key, room.key, { areaM2: parseNum(e.target.value) ?? 0 })
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            value={room.heightM}
                            onChange={(e) =>
                              updateRoom(floor.key, room.key, { heightM: parseNum(e.target.value) ?? 0 })
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            value={room.people ?? ""}
                            onChange={(e) => {
                              const n = parseNum(e.target.value);
                              updateRoom(floor.key, room.key, {
                                people: n !== null && n >= 0 ? Math.round(n) : undefined,
                              });
                            }}
                          />
                        </td>
                        <td className="actions">
                          <button type="button" onClick={() => removeRoom(floor.key, room.key)} title="Удалить помещение">
                            🗑
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" onClick={() => addRoom(floor.key)}>
                Добавить помещение
              </button>
            </div>
          ))}
          <div className="form-row">
            <button type="button" onClick={addFloor}>
              Добавить этаж
            </button>
          </div>
        </>
      );
    }

    if (step === 3) {
      return (
        <>
          <p className="muted small">
            Типовые системы взяты из назначений помещений шаблона. Коды притока и вытяжки можно изменить для каждого
            помещения; после создания системы и нагрузки редактируются в разделах «Помещения», «Нагрузки» и «Системы
            и баланс».
          </p>
          {meta.templateNotice && <p className="template-notice">{meta.templateNotice}</p>}
          <h3>Системы по расчёту</h3>
          {preview.summary.systems.length === 0 ? (
            <p className="warn small">Системы не определены — задайте коды притока и вытяжки помещениям.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Код</th>
                    <th>Тип</th>
                    <th>Расход, м³/ч</th>
                    <th>Помещений</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.summary.systems.map((system) => (
                    <tr key={`${system.kind}:${system.code}`}>
                      <td>{system.code}</td>
                      <td>{system.kind === "supply" ? "приточная" : "вытяжная"}</td>
                      <td>{formatRu(system.flowM3h, 0)}</td>
                      <td>{system.roomIds.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3>Привязка помещений к системам</h3>
          <div className="table-wrap">
            <table className="table wizard-rooms-table">
              <thead>
                <tr>
                  <th>Этаж</th>
                  <th>№</th>
                  <th>Помещение</th>
                  <th>Приток</th>
                  <th>Вытяжка</th>
                </tr>
              </thead>
              <tbody>
                {draft.floors.flatMap((floor) =>
                  floor.rooms.map((room) => (
                    <tr key={room.key}>
                      <td>{floor.number}</td>
                      <td>{room.number}</td>
                      <td>
                        {room.name}
                        <span className="muted small"> · {purposeLabel(room.purpose)}</span>
                      </td>
                      <td>
                        <input
                          value={room.supplySystem ?? ""}
                          onChange={(e) =>
                            updateRoom(floor.key, room.key, { supplySystem: e.target.value || undefined })
                          }
                          placeholder="П1"
                        />
                      </td>
                      <td>
                        <input
                          value={room.exhaustSystem ?? ""}
                          onChange={(e) =>
                            updateRoom(floor.key, room.key, { exhaustSystem: e.target.value || undefined })
                          }
                          placeholder="В1"
                        />
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          {totalRooms === 0 && <p className="muted small">Помещений пока нет — вернитесь к шагу «Этажи и помещения».</p>}
        </>
      );
    }

    return (
      <>
        <p className="muted small">
          Первый расчёт воздухообмена выполнен по текущим данным мастера. Проверьте расходы, дисбаланс и ошибки —
          после сохранения расчёт останется доступен на дашборде и в разделе «Помещения».
        </p>
        {meta.templateNotice && <p className="template-notice">{meta.templateNotice}</p>}
        <div className="stat-grid">
          <div className="stat-card">
            <div className="stat-value">{formatRu(preview.summary.totalSupplyM3h, 0)}</div>
            <div className="muted small">Приток, м³/ч</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{formatRu(preview.summary.totalExhaustM3h, 0)}</div>
            <div className="muted small">Вытяжка, м³/ч</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{formatRu(preview.summary.imbalanceM3h, 0)}</div>
            <div className="muted small">Дисбаланс, м³/ч</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{preview.summary.systems.length}</div>
            <div className="muted small">Систем</div>
          </div>
        </div>
        <p className="muted small">
          Этажей: {preview.floors.length} · помещений: {preview.rooms.length} · с нагрузками:{" "}
          {preview.loadsRoomCount} · ошибок расчёта: {preview.summary.errorCount} · предупреждений:{" "}
          {preview.summary.warningCount}. Климат: {preview.climate.city}.
        </p>
        {preview.summary.rooms.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Этаж</th>
                  <th>№</th>
                  <th>Помещение</th>
                  <th>Приток, м³/ч</th>
                  <th>Вытяжка, м³/ч</th>
                  <th>Проверка</th>
                </tr>
              </thead>
              <tbody>
                {preview.summary.rooms.map(({ room, floor, result }) => (
                  <tr key={room.id} className={result.ok ? "" : "row-error"}>
                    <td>{floor?.number ?? "—"}</td>
                    <td>{room.number}</td>
                    <td>{room.name}</td>
                    <td>{result.ok && result.value ? formatRu(result.value.supplyM3h, 0) : "ошибка"}</td>
                    <td>{result.ok && result.value ? formatRu(result.value.exhaustM3h, 0) : "ошибка"}</td>
                    <td>
                      {result.ok
                        ? result.warnings.length > 0
                          ? `предупреждений: ${result.warnings.length}`
                          : "ок"
                        : result.errors[0]?.message ?? "ошибка"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="warn small">Помещений нет — расчёт воздухообмена не выполнен. Добавьте помещения или выберите шаблон.</p>
        )}
      </>
    );
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Мастер первого проекта">
      <div className="modal modal-wizard">
        <div className="wizard-head">
          <div>
            <h3>Мастер первого проекта</h3>
            <p className="muted small">
              {mode === "new" ? "Новый проект по шагам" : `Настройка проекта «${data?.project.name ?? ""}» по шагам`}
            </p>
          </div>
          <button type="button" className="link" onClick={onClose}>
            Закрыть
          </button>
        </div>
        <div className="wizard-steps">
          {WIZARD_STEPS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className={`wizard-step${i === step ? " active" : ""}${stepDone[i] ? " done" : ""}`}
              onClick={() => setStep(i)}
            >
              <span className="wizard-step-num">{stepDone[i] ? "✓" : i + 1}</span>
              {s.title}
            </button>
          ))}
        </div>
        <p className="muted small">{WIZARD_STEPS[step]!.hint}</p>
        <div className="wizard-body">{stepBody()}</div>
        {error && <p className="warn">{error}</p>}
        <div className="modal-actions wizard-actions">
          <button type="button" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          {step > 0 && (
            <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={busy}>
              Назад
            </button>
          )}
          {step < WIZARD_STEPS.length - 1 ? (
            <button type="button" className="primary" onClick={() => setStep((s) => s + 1)}>
              Далее
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => void finish()} disabled={busy}>
              {busy ? "Сохранение…" : mode === "new" ? "Создать проект" : "Сохранить и завершить"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
