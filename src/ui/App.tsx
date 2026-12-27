import { useCallback, useEffect, useState } from "react";
import type { DuctNetworkRow, PlanEquipmentItem, ProjectRow, RoomRow } from "../db/db";
import {
  addImportedRooms,
  createFloor,
  createRoom,
  deleteRoom,
  duplicateRoom,
  getProjectData,
  listProjects,
  saveFloorPlanImage,
  saveNetwork,
  updateFloor,
  updateRoom,
  type ProjectData,
} from "../domain/projectService";
import { importRoomsCsv } from "../io/roomImport";
import { importProjectIfc } from "../io/ifc";
import { purposeLabel } from "../norms/purposes";
import { formatRu } from "../core/units";
import { ENGINE_VERSION } from "../core/result";
import {
  PROJECT_TEMPLATES,
  templateRoomCount,
  templateSystems,
  type ProjectTemplateId,
} from "../domain/projectTemplates";
import { createFullDemoProject } from "../demo/fullDemo";
import AirTreatmentTab from "./AirTreatmentTab";
import ActsTab from "./ActsTab";
import AcousticsTab from "./AcousticsTab";
import CatalogsTab from "./CatalogsTab";
import Dashboard from "./Dashboard";
import DuctNetworkTab from "./DuctNetworkTab";
import EquipmentTab from "./EquipmentTab";
import ExchangeTab from "./ExchangeTab";
import HvacTab from "./HvacTab";
import HydraulicsTab from "./HydraulicsTab";
import EngineeringTab from "./EngineeringTab";
import EnergyTab from "./EnergyTab";
import LoadsTab from "./LoadsTab";
import NaturalVentTab from "./NaturalVentTab";
import NormsTab from "./NormsTab";
import PressurizationTab from "./PressurizationTab";
import ReportView from "./ReportView";
import JournalView from "./JournalView";
import RoomEdit from "./RoomEdit";
import SmokeTab from "./SmokeTab";
import { PURPOSES } from "./purposes";
import { computeVirtualWindow } from "./virtual";
import { PLAN_IMAGE_MAX_BYTES, isSupportedPlanImage, readPlanImageFile } from "./planImageFile";
import FloorPlanEditor from "./FloorPlanEditor";
import ProjectWizard from "./ProjectWizard";
import {
  STAGES,
  stageOfScreen,
  type ProjectScreenId,
} from "../domain/dashboard";

type View = "home" | "project";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function App() {
  const [view, setView] = useState<View>("home");
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [newWizard, setNewWizard] = useState<{ templateId?: ProjectTemplateId } | null>(null);

  const refreshProjects = useCallback(async () => {
    setProjects(await listProjects());
  }, []);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const installApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleCreateFromTemplate = (templateId?: ProjectTemplateId) => {
    setNewWizard(templateId ? { templateId } : {});
  };

  const handleWizardDone = async (projectId: string) => {
    setNewWizard(null);
    await refreshProjects();
    setActiveId(projectId);
    setView("project");
  };

  const handleOpen = (id: string) => {
    setActiveId(id);
    setView("project");
  };

  return (
    <div className="app">
      <header className="app-header">
        <div>
          {view === "project" && (
            <button className="back" onClick={() => setView("home")}>
              ← Назад
            </button>
          )}
          <h1>ОВ-Проект</h1>
          <p className="subtitle">Рабочее место инженера-проектировщика ОВ</p>
        </div>
        <div className="header-side">
          <span className="version">ядро {ENGINE_VERSION}</span>
          {installPrompt && (
            <button className="install" onClick={() => void installApp()} title="Установить приложение на устройство">
              Установить приложение
            </button>
          )}
        </div>
      </header>

      <main className="app-main">
        {view === "home" ? (
          <Home
            projects={projects}
            onOpen={handleOpen}
            onOpenWizard={handleCreateFromTemplate}
            onCreateDemo={async () => {
              const id = await createFullDemoProject();
              await refreshProjects();
              handleOpen(id);
            }}
          />
        ) : activeId ? (
          <ProjectView
            key={activeId}
            projectId={activeId}
            onBack={() => setView("home")}
            onChanged={refreshProjects}
            onOpenProject={handleOpen}
            onCreateFromTemplate={handleCreateFromTemplate}
          />
        ) : null}
      </main>
      {newWizard && (
        <ProjectWizard
          mode="new"
          initialTemplateId={newWizard.templateId}
          onClose={() => setNewWizard(null)}
          onDone={(projectId) => void handleWizardDone(projectId)}
        />
      )}
    </div>
  );
}

function Home({
  projects,
  onOpen,
  onOpenWizard,
  onCreateDemo,
}: {
  projects: ProjectRow[];
  onOpen: (id: string) => void;
  onOpenWizard: (templateId?: ProjectTemplateId) => void;
  onCreateDemo: () => Promise<void>;
}) {
  const [demoBusy, setDemoBusy] = useState(false);
  const lastProject = projects[0];

  const startDemo = () => {
    setDemoBusy(true);
    void onCreateDemo().finally(() => setDemoBusy(false));
  };

  return (
    <>
      <section className="card">
        <h2>Быстрые действия</h2>
        <div className="quick-actions">
          {lastProject && (
            <button className="primary" onClick={() => onOpen(lastProject.id)}>
              Продолжить: {lastProject.name}
            </button>
          )}
          <button disabled={demoBusy} onClick={startDemo}>
            {demoBusy ? "Создание…" : "Создать полный демо-проект"}
          </button>
        </div>
        <p className="muted small">
          {lastProject
            ? "Проект открывается на дашборде: готовность этапов, проверки, кнопка «Следующий шаг» и быстрые переходы к нужным экранам."
            : "Начните с шаблона ниже, откройте пошаговый мастер или создайте полный демо-проект — в нём заполнены все разделы, удобно изучить работу."}
        </p>
      </section>

      <section className="card">
        <h2>Шаблоны проектов</h2>
        <p className="muted small">
          Создайте проект из шаблона: этажи, помещения, типовые нагрузки и системы уже заполнены и доступны для
          редактирования. Данные шаблонов демонстрационные и требуют проверки.
        </p>
        <div className="template-grid">
          {PROJECT_TEMPLATES.map((template) => {
            const systems = templateSystems(template);
            return (
              <div className="template-card" key={template.id}>
                <strong>{template.title}</strong>
                <span className="muted small">{template.description}</span>
                <span className="muted small">
                  Этажей: {template.floors.length} · помещений: {templateRoomCount(template)}
                </span>
                <span className="muted small">
                  Типовые системы: {systems.map((s) => `${s.code} (${s.kind === "supply" ? "приток" : "вытяжка"})`).join(", ")}
                </span>
                <span className="template-demo-badge">демо-данные · требуют проверки</span>
                <button className="primary" onClick={() => onOpenWizard(template.id)}>
                  Создать из шаблона
                </button>
              </div>
            );
          })}
        </div>
        <div className="form-row">
          <button onClick={() => onOpenWizard()}>Открыть пошаговый мастер</button>
        </div>
        <p className="muted small">
          Мастер проведёт по шагам: объект → город → этажи и помещения → системы → первый расчёт. Название, город,
          помещения и системы можно изменить на любом шаге; после создания доступны разделы «Помещения», «Нагрузки» и
          «Системы и баланс».
        </p>
      </section>

      <section className="card">
        <h2>Этапы работы</h2>
        <p className="muted small">
          Работа над проектом идёт по этапам. На дашборде видно, какие этапы готовы, что осталось сделать и какие
          проверки не пройдены.
        </p>
        <ol className="stage-hints">
          {STAGES.map((s) => (
            <li key={s.id}>
              <strong>{s.title}</strong> — <span className="muted">{s.hint}</span>
            </li>
          ))}
        </ol>
        <p className="muted small">
          Данные сохраняются в этом браузере. Для резервной копии откройте «Выпуск → Спецификация и обмен» и скачайте
          проект в ZIP или JSON.
        </p>
      </section>

      <section className="card">
        <h2>Мои проекты</h2>
        {projects.length === 0 ? (
          <p className="muted">Пока нет проектов. Выберите шаблон или откройте пошаговый мастер.</p>
        ) : (
          <ul className="project-list">
            {projects.map((p) => (
              <li key={p.id}>
                <button className="link" onClick={() => onOpen(p.id)}>
                  {p.name}
                </button>
                {p.city && <span className="muted"> — {p.city}</span>}
                <span className="muted small"> · обновлён {new Date(p.updatedAt).toLocaleDateString("ru-RU")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function ProjectView({
  projectId,
  onBack,
  onChanged,
  onOpenProject,
  onCreateFromTemplate,
}: {
  projectId: string;
  onBack: () => void;
  onChanged: () => void;
  onOpenProject: (id: string) => void;
  onCreateFromTemplate: (templateId?: ProjectTemplateId) => void;
}) {
  const [data, setData] = useState<ProjectData | null>(null);
  const [screen, setScreen] = useState<ProjectScreenId>("dashboard");
  const [wizardOpen, setWizardOpen] = useState(false);

  const reload = useCallback(async () => {
    setData(await getProjectData(projectId));
  }, [projectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const afterChange = useCallback(async () => {
    await reload();
    onChanged();
  }, [reload, onChanged]);

  if (!data) return <p className="muted">Загрузка…</p>;

  const { project, floors, rooms, summary } = data;
  const currentStage = stageOfScreen(screen);
  const stageNumber = currentStage ? STAGES.findIndex((s) => s.id === currentStage.id) + 1 : 0;

  return (
    <div className="project-shell">
      <aside className="side-nav no-print" aria-label="Этапы проекта">
        <button
          className={`side-dash${screen === "dashboard" ? " active" : ""}`}
          onClick={() => setScreen("dashboard")}
        >
          Дашборд
        </button>
        {STAGES.map((stage, i) => (
          <div className="side-stage" key={stage.id}>
            <div className="side-stage-title">
              {i + 1}. {stage.title}
            </div>
            {stage.screens.map((s) => (
              <button
                key={s.id}
                className={`side-link${screen === s.id ? " active" : ""}`}
                onClick={() => setScreen(s.id)}
              >
                {s.title}
              </button>
            ))}
          </div>
        ))}
      </aside>

      <div className="project-main">
        <section className="card project-head">
          <h2>{project.name}</h2>
          <p className="muted">
            {project.city ?? "город не указан"} · {floors.length} этаж(а) · {rooms.length} помещений
          </p>
          <p>
            Приток: <strong>{formatRu(summary.totalSupplyM3h, 0)} м³/ч</strong> · Вытяжка:{" "}
            <strong>{formatRu(summary.totalExhaustM3h, 0)} м³/ч</strong> · Дисбаланс:{" "}
            <strong>{formatRu(summary.imbalanceM3h, 0)} м³/ч</strong>
            {summary.errorCount > 0 && <span className="warn"> · ошибок расчёта: {summary.errorCount}</span>}
          </p>
          <p className="muted">
            Теплопотери: {formatRu(summary.totalHeatLossW / 1000, 2)} кВт · Теплоизбытки (полн.):{" "}
            {formatRu(summary.totalGainTotalW / 1000, 2)} кВт · Влага: {formatRu(summary.totalMoistureKgS * 3600, 1)} кг/ч ·
            Климат: {data.climate.city}
          </p>
          {project.templateNotice && <p className="template-notice">{project.templateNotice}</p>}
        </section>

        {currentStage && (
          <div className="stage-bar no-print">
            <div className="stage-bar-title">
              Этап {stageNumber}: {currentStage.title}
            </div>
            <div className="stage-chips">
              {currentStage.screens.map((s) => (
                <button
                  key={s.id}
                  className={`chip${screen === s.id ? " active" : ""}`}
                  onClick={() => setScreen(s.id)}
                >
                  {s.title}
                </button>
              ))}
            </div>
            <p className="muted small">{currentStage.hint}</p>
          </div>
        )}

        {screen === "dashboard" && (
          <Dashboard
            data={data}
            onNavigate={(next) => setScreen(next)}
            onOpenWizard={() => setWizardOpen(true)}
            onCreateFromTemplate={onCreateFromTemplate}
          />
        )}
        {screen === "rooms" && <RoomsTab data={data} onChanged={afterChange} />}
        {screen === "loads" && <LoadsTab data={data} onChanged={afterChange} />}
        {screen === "air" && <AirTreatmentTab data={data} onChanged={afterChange} />}
        {screen === "network" && <DuctNetworkTab data={data} onChanged={afterChange} />}
        {screen === "equipment" && <EquipmentTab data={data} onChanged={afterChange} />}
        {screen === "smoke" && <SmokeTab data={data} onChanged={afterChange} />}
        {screen === "press" && <PressurizationTab data={data} onChanged={afterChange} />}
        {screen === "hvac" && <HvacTab data={data} onChanged={afterChange} />}
        {screen === "acoustics" && <AcousticsTab data={data} onChanged={afterChange} />}
        {screen === "natural" && <NaturalVentTab data={data} onChanged={afterChange} />}
        {screen === "hydraulics" && <HydraulicsTab data={data} onChanged={afterChange} />}
        {screen === "engineering" && <EngineeringTab data={data} onChanged={afterChange} />}
        {screen === "energy" && (
          <EnergyTab data={data} onChanged={afterChange} onOpenReport={() => setScreen("report")} />
        )}
        {screen === "catalogs" && <CatalogsTab />}
        {screen === "import" && <ImportTab data={data} onImported={afterChange} />}
        {screen === "systems" && <SystemsTab data={data} />}
        {screen === "report" && (
          <ReportView data={data} onOpenJournal={() => setScreen("journal")} onChanged={afterChange} />
        )}
        {screen === "journal" && (
          <JournalView data={data} onNavigate={(next) => setScreen(next)} onChanged={afterChange} />
        )}
        {screen === "acts" && <ActsTab data={data} onChanged={afterChange} />}
        {screen === "exchange" && <ExchangeTab data={data} onImported={onOpenProject} onChanged={afterChange} />}
        {screen === "norms" && <NormsTab />}

        <button className="back" onClick={onBack}>← Назад к проектам</button>
      </div>

      <nav className="bottom-nav no-print" aria-label="Навигация по этапам">
        <button
          className={screen === "dashboard" ? "active" : ""}
          onClick={() => setScreen("dashboard")}
        >
          Дашборд
        </button>
        {STAGES.map((stage) => (
          <button
            key={stage.id}
            className={currentStage?.id === stage.id ? "active" : ""}
            onClick={() => setScreen(stage.screens[0]?.id ?? "dashboard")}
          >
            {stage.shortTitle}
          </button>
        ))}
      </nav>
      {wizardOpen && (
        <ProjectWizard
          mode="project"
          data={data}
          onClose={() => setWizardOpen(false)}
          onDone={() => {
            setWizardOpen(false);
            void afterChange().then(() => setScreen("dashboard"));
          }}
        />
      )}
    </div>
  );
}

function RoomsTab({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const { rooms, floors, summary } = data;
  const floorById = new Map(floors.map((f) => [f.id, f]));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newFloorId, setNewFloorId] = useState(floors[0]?.id ?? "");
  const [newNumber, setNewNumber] = useState("");
  const [newName, setNewName] = useState("");
  const [newPurpose, setNewPurpose] = useState<string>("office");
  const [newArea, setNewArea] = useState("");
  const [newHeight, setNewHeight] = useState("3");
  const [newPeople, setNewPeople] = useState("");
  const [scrollTop, setScrollTop] = useState(0);

  const editingRoom = editingId ? rooms.find((r) => r.id === editingId) : undefined;
  const virtual = computeVirtualWindow({
    count: summary.rooms.length,
    rowHeight: 48,
    scrollTop,
    viewportHeight: 520,
    overscan: 8,
    maxRows: 120,
  });
  const visibleRoomRows = virtual.virtualized ? summary.rooms.slice(virtual.start, virtual.end) : summary.rooms;

  const addRoom = async () => {
    const area = Number(newArea.replace(/\s/g, "").replace(",", "."));
    if (!newFloorId || !newNumber.trim() || !Number.isFinite(area) || area <= 0) return;
    const height = Number(newHeight.replace(",", "."));
    const people = Number(newPeople);
    await createRoom(newFloorId, {
      number: newNumber.trim(),
      name: newName.trim() || `Помещение ${newNumber.trim()}`,
      purpose: newPurpose as RoomRow["purpose"],
      areaM2: area,
      heightM: Number.isFinite(height) && height > 0 ? height : 3,
      people: newPeople.trim() !== "" && Number.isFinite(people) ? Math.max(0, Math.round(people)) : undefined,
    });
    setNewNumber("");
    setNewName("");
    setNewArea("");
    setNewPeople("");
    await onChanged();
  };

  return (
    <section className="card">
      <h2>Помещения</h2>
      {virtual.virtualized && (
        <p className="muted small">
          Показаны строки {virtual.start + 1}–{virtual.end} из {summary.rooms.length} (таблица прокручивается).
        </p>
      )}
      <div
        className="table-wrap"
        style={virtual.virtualized ? { maxHeight: 560, overflowY: "auto" } : undefined}
        onScroll={virtual.virtualized ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
      >
        <table className={virtual.virtualized ? "table table-virtual" : "table"}>
          <thead>
            <tr>
              <th>Эт.</th>
              <th>№</th>
              <th>Название</th>
              <th>Назначение</th>
              <th>S, м²</th>
              <th>Приток, м³/ч</th>
              <th>Вытяжка, м³/ч</th>
              <th>Обоснование</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {virtual.virtualized && virtual.topSpacerHeight > 0 && (
              <tr aria-hidden="true">
                <td colSpan={9} style={{ height: virtual.topSpacerHeight, padding: 0, border: "none" }} />
              </tr>
            )}
            {visibleRoomRows.map(({ room, floor, result }) => (
              <tr key={room.id} className={result.ok ? "" : "row-error"}>
                <td>{floor?.number ?? "—"}</td>
                <td>{room.number}</td>
                <td>{room.name}</td>
                <td>{purposeLabel(room.purpose)}</td>
                <td>{formatRu(room.areaM2, 1)}</td>
                <td>{result.ok && result.value ? formatRu(result.value.supplyM3h, 0) : "ошибка"}</td>
                <td>{result.ok && result.value ? formatRu(result.value.exhaustM3h, 0) : "ошибка"}</td>
                <td className="basis">
                  {result.ok && result.value
                    ? [
                        result.value.supplyBasisTitle ? `Приток: ${result.value.supplyBasisTitle}` : null,
                        result.value.exhaustBasisTitle ? `Вытяжка: ${result.value.exhaustBasisTitle}` : null,
                      ]
                        .filter(Boolean)
                        .join("; ") || "—"
                    : result.errors[0]?.message ?? "—"}
                </td>
                <td className="actions">
                  <button onClick={() => setEditingId(room.id)} title="Редактировать">✏️</button>
                  <button
                    onClick={() => void duplicateRoom(room.id).then(onChanged)}
                    title="Дублировать"
                  >
                    ⧉
                  </button>
                  <button onClick={() => void deleteRoom(room.id).then(onChanged)} title="Удалить">🗑</button>
                </td>
              </tr>
            ))}
            {virtual.virtualized && virtual.bottomSpacerHeight > 0 && (
              <tr aria-hidden="true">
                <td colSpan={9} style={{ height: virtual.bottomSpacerHeight, padding: 0, border: "none" }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <FloorPlanEditor data={data} onChanged={onChanged} />

      {editingRoom && (
        <RoomEdit
          room={editingRoom}
          onCancel={() => setEditingId(null)}
          onSave={(patch) => {
            void updateRoom(editingRoom.id, patch).then(() => {
              setEditingId(null);
              return onChanged();
            });
          }}
        />
      )}

      <h3>Добавить помещение</h3>
      <div className="form-row">
        <label>
          Этаж
          <select value={newFloorId} onChange={(e) => setNewFloorId(e.target.value)}>
            {floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.number}
              </option>
            ))}
          </select>
        </label>
        <label>
          №
          <input value={newNumber} onChange={(e) => setNewNumber(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Название
          <input value={newName} onChange={(e) => setNewName(e.target.value)} />
        </label>
        <label>
          Назначение
          <select value={newPurpose} onChange={(e) => setNewPurpose(e.target.value)}>
            {PURPOSES.map((p) => (
              <option key={p.code} value={p.code}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          S, м²
          <input value={newArea} onChange={(e) => setNewArea(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Высота, м
          <input value={newHeight} onChange={(e) => setNewHeight(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Люди
          <input value={newPeople} onChange={(e) => setNewPeople(e.target.value)} inputMode="numeric" />
        </label>
      </div>
      <button className="primary" onClick={() => void addRoom()}>
        Добавить
      </button>

      {floorById.size > 0 && (
        <p className="muted">
          Этажей в проекте: {floors.length}.{" "}
          <button className="link" onClick={() => void createFloor(data.building.id).then(onChanged)}>
            Добавить этаж
          </button>
        </p>
      )}
    </section>
  );
}

function ImportTab({ data, onImported }: { data: ProjectData; onImported: () => Promise<void> }) {
  const [floorId, setFloorId] = useState(data.floors[0]?.id ?? "");
  const [text, setText] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [added, setAdded] = useState<number | null>(null);
  const [ifcText, setIfcText] = useState("");
  const [ifcMessage, setIfcMessage] = useState<string | null>(null);
  const [planFloorId, setPlanFloorId] = useState(data.floors[0]?.id ?? "");
  const [planMessage, setPlanMessage] = useState<string | null>(null);

  const doImport = async () => {
    if (!floorId || !text.trim()) return;
    const parsed = importRoomsCsv(text);
    const count = await addImportedRooms(floorId, parsed.rooms);
    setIssues(parsed.issues.map((i) => `Строка ${i.row}: ${i.message}`));
    setAdded(count);
    setText("");
    await onImported();
  };

  const doIfcImport = async () => {
    if (!ifcText.trim()) return;
    const parsed = importProjectIfc(ifcText);
    let addedRooms = 0;
    const floorNameToId = new Map<string, string>();
    for (const fl of parsed.floors) {
      const existing = data.floors.find((f) => (f.name ?? `Этаж ${f.number}`) === fl.name);
      let targetId = existing?.id;
      if (!targetId) {
        targetId = await createFloor(data.building.id);
        await updateFloor(targetId, { name: fl.name });
      }
      floorNameToId.set(fl.name, targetId);
      if (fl.rooms.length > 0) addedRooms += await addImportedRooms(targetId, fl.rooms);
    }
    const fresh = await getProjectData(data.project.id);
    const resolveRoomId = (roomId?: string, roomNumber?: string, floorName?: string): string | undefined => {
      if (roomId && fresh?.rooms.some((r) => r.id === roomId)) return roomId;
      if (roomNumber) {
        const floorId = floorName ? floorNameToId.get(floorName) : undefined;
        const exact = fresh?.rooms.find((r) => r.number === roomNumber && (!floorId || r.floorId === floorId));
        if (exact) return exact.id;
        const byNumber = fresh?.rooms.find((r) => r.number === roomNumber);
        if (byNumber) return byNumber.id;
      }
      return undefined;
    };

    let addedNetworks = 0;
    let addedSections = 0;
    let addedFittings = 0;
    const existingNetworks = fresh?.networks ?? data.networks;
    for (const net of parsed.networks) {
      const sections = net.sections.map((sec) => ({
        id: sec.id,
        name: sec.name,
        parentId: sec.parentId,
        flowM3h: sec.flowM3h,
        lengthM: sec.lengthM,
        kind: sec.kind,
        shape: sec.shape,
        sizing: sec.sizing,
        diameterMm: sec.diameterMm,
        widthMm: sec.widthMm,
        heightMm: sec.heightMm,
        roughnessM: sec.roughnessM,
        fittings: sec.fittings.map((f) => ({
          id: f.id,
          count: f.count,
          ...(f.zetaOverride !== undefined ? { zetaOverride: f.zetaOverride } : {}),
          ...(f.axis ? { axis: { ...f.axis } } : {}),
        })),
        extraZeta: sec.extraZeta,
        velocityLimitMs: sec.velocityLimitMs,
        roomId: resolveRoomId(sec.roomId, sec.roomNumber, sec.floorName),
        notes: sec.notes,
        ...(sec.axis ? { axis: { start: { ...sec.axis.start }, end: { ...sec.axis.end } } } : {}),
      }));
      const existing = existingNetworks.find((n) => n.systemCode === net.systemCode && n.systemKind === net.systemKind);
      const row: DuctNetworkRow = {
        id: existing?.id ?? crypto.randomUUID(),
        projectId: data.project.id,
        systemCode: net.systemCode,
        systemKind: net.systemKind,
        sections,
        equipmentLossPa: net.equipmentLossPa,
        reservePercent: net.reservePercent,
        maxMismatchPercent: net.maxMismatchPercent,
        updatedAt: new Date().toISOString(),
      };
      await saveNetwork(row);
      addedNetworks++;
      addedSections += sections.length;
      addedFittings += sections.reduce((sum, s) => sum + s.fittings.length, 0);
    }

    const equipmentByFloor = new Map<string, PlanEquipmentItem[]>();
    let addedEquipment = 0;
    for (const eq of parsed.equipment) {
      const floorId =
        (eq.floorName ? floorNameToId.get(eq.floorName) : undefined) ??
        fresh?.floors.find((f) => eq.floorName && (f.name ?? `Этаж ${f.number}`) === eq.floorName)?.id ??
        (eq.floorNumber !== undefined ? fresh?.floors.find((f) => f.number === eq.floorNumber)?.id : undefined) ??
        fresh?.floors[0]?.id;
      if (!floorId) continue;
      const item: PlanEquipmentItem = {
        id: eq.id,
        kind: eq.kind,
        systemCode: eq.systemCode || "П1",
        roomId: resolveRoomId(eq.roomId, eq.roomNumber, eq.floorName),
        label: eq.label,
        x: eq.x ?? 0,
        y: eq.y ?? 0,
      };
      const list = equipmentByFloor.get(floorId) ?? [];
      list.push(item);
      equipmentByFloor.set(floorId, list);
      addedEquipment++;
    }
    for (const [floorId, items] of equipmentByFloor) {
      const existingFloor = fresh?.floors.find((f) => f.id === floorId);
      const existingItems = existingFloor?.planEquipment ?? [];
      const importedIds = new Set(items.map((it) => it.id));
      const merged = [...existingItems.filter((it) => !importedIds.has(it.id)), ...items];
      await updateFloor(floorId, { planEquipment: merged });
    }

    setIfcMessage(
      parsed.issues.length > 0
        ? `Импортировано помещений: ${addedRooms}, сетей: ${addedNetworks} (участков: ${addedSections}, фасонных частей: ${addedFittings}), оборудования: ${addedEquipment}. ${parsed.issues.join(" ")}`
        : `Импортировано из IFC: помещений ${addedRooms} (этажей: ${parsed.floors.length}), сетей ${addedNetworks} (участков: ${addedSections}, фасонных частей: ${addedFittings}), оборудования ${addedEquipment}. Привязка к системам и помещениям, расходы и осевая геометрия перенесены; назначение помещений уточните.`,
    );
    setIfcText("");
    await onImported();
  };

  const onPlanFile = async (file: File | undefined) => {
    if (!file) return;
    setPlanMessage(null);
    if (!isSupportedPlanImage(file)) {
      setPlanMessage("Поддерживаются только изображения плана PNG или JPG.");
      return;
    }
    if (file.size > PLAN_IMAGE_MAX_BYTES) {
      setPlanMessage("Файл плана больше 4 МБ — уменьшите изображение.");
      return;
    }
    try {
      const loaded = await readPlanImageFile(file);
      await saveFloorPlanImage(planFloorId, loaded.dataUrl, loaded.widthPx, loaded.heightPx);
      setPlanMessage("План этажа сохранён. Разметить помещения и задать масштаб можно в разделе «Помещения».");
      await onImported();
    } catch (e) {
      setPlanMessage(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
    <section className="card">
      <h2>Импорт помещений из CSV</h2>
      <p className="muted">
        Колонки: Номер; Наименование; Назначение; Площадь; Высота; Люди; Приток; Вытяжка; Примечание.
        Разделитель — точка с запятой, запятая или табуляция. Русская запятая в числах поддерживается.
      </p>
      <label>
        Этаж
        <select value={floorId} onChange={(e) => setFloorId(e.target.value)}>
          {data.floors.map((f) => (
            <option key={f.id} value={f.id}>
              {f.number}
            </option>
          ))}
        </select>
      </label>
      <textarea
        rows={7}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"Номер;Наименование;Назначение;Площадь;Высота;Люди\n101;Офис;офис;24;3;4"}
      />
      <button className="primary" onClick={() => void doImport()}>
        Импортировать
      </button>
      {added !== null && <p className="ok">Добавлено помещений: {added}</p>}
      {issues.length > 0 && (
        <ul className="issues">
          {issues.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}
    </section>

    <section className="card">
      <h2>Импорт из IFC (BIM)</h2>
      <p className="muted small">
        Упрощённый обмен с Revit / ARCHICAD: читаются и записываются помещения IfcSpace, участки сетей IfcDuctSegment
        (расход, длина, сечение, осевая геометрия), фасонные части и клапаны/решётки (IfcDuctFitting, IfcValve,
        IfcAirTerminal) и оборудование с привязкой к системам и помещениям (Pset_OVProekt). Полная 3D-геометрия не
        переносится. Можно вставить текст IFC или выбрать файл .ifc.
      </p>
      <div className="form-row">
        <label>
          Файл .ifc
          <input
            type="file"
            accept=".ifc,.step,.stp,text/plain"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const r = new FileReader();
              r.onload = () => setIfcText(typeof r.result === "string" ? r.result : "");
              r.readAsText(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <textarea rows={5} value={ifcText} onChange={(e) => setIfcText(e.target.value)} placeholder="ISO-10303-21; ... IFCSPACE(...)" />
      <button className="primary" onClick={() => void doIfcImport()}>
        Импортировать из IFC (помещения, сети и оборудование)
      </button>
      {ifcMessage && <p className="ok small">{ifcMessage}</p>}
    </section>

    <section className="card">
      <h2>План этажа</h2>
      <p className="muted small">
        Загрузите изображение плана (PNG/JPG, до 4 МБ) — оно сохранится в проекте и будет доступно на вкладке
        «Помещения» и в отчёте.
      </p>
      <div className="form-row">
        <label>
          Этаж
          <select value={planFloorId} onChange={(e) => setPlanFloorId(e.target.value)}>
            {data.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.number} {f.name ?? ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Файл плана
          <input
            type="file"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            onChange={(e) => {
              void onPlanFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {planMessage && <p className="ok small">{planMessage}</p>}
    </section>
    </>
  );
}

function SystemsTab({ data }: { data: ProjectData }) {
  const { summary } = data;
  return (
    <section className="card">
      <h2>Системы</h2>
      {summary.systems.length === 0 ? (
        <p className="muted">Пока нет систем: добавьте помещения с расходами.</p>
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
              {summary.systems.map((s) => (
                <tr key={s.kind + s.code}>
                  <td>{s.code}</td>
                  <td>{s.kind === "supply" ? "приточная" : "вытяжная"}</td>
                  <td>{formatRu(s.flowM3h, 0)}</td>
                  <td>{s.roomIds.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted">
        Дисбаланс по зданию: {formatRu(summary.imbalanceM3h, 0)} м³/ч
        {summary.imbalanceM3h > 0
          ? " — приток больше вытяжки (подпор)."
          : summary.imbalanceM3h < 0
            ? " — вытяжка больше притока (разрежение)."
            : " — баланс сходится."}
      </p>
    </section>
  );
}
