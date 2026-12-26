import { useCallback, useEffect, useState } from "react";
import type { ProjectRow, RoomRow } from "../db/db";
import {
  addImportedRooms,
  createFloor,
  createProject,
  createRoom,
  deleteRoom,
  duplicateRoom,
  getProjectData,
  listProjects,
  updateFloor,
  updateRoom,
  type ProjectData,
} from "../domain/projectService";
import { importRoomsCsv } from "../io/roomImport";
import { importSpacesIfc } from "../io/ifc";
import { purposeLabel } from "../norms/purposes";
import { formatRu } from "../core/units";
import { ENGINE_VERSION } from "../core/result";
import { DEMO_ROOMS } from "../demo/demoProject";
import { createFullDemoProject } from "../demo/fullDemo";
import AirTreatmentTab from "./AirTreatmentTab";
import AcousticsTab from "./AcousticsTab";
import CatalogsTab from "./CatalogsTab";
import DuctNetworkTab from "./DuctNetworkTab";
import EquipmentTab from "./EquipmentTab";
import ExchangeTab from "./ExchangeTab";
import HvacTab from "./HvacTab";
import HydraulicsTab from "./HydraulicsTab";
import EngineeringTab from "./EngineeringTab";
import LoadsTab from "./LoadsTab";
import NaturalVentTab from "./NaturalVentTab";
import NormsTab from "./NormsTab";
import PressurizationTab from "./PressurizationTab";
import ReportView from "./ReportView";
import RoomEdit from "./RoomEdit";
import SmokeTab from "./SmokeTab";
import { PURPOSES } from "./purposes";
import { computeVirtualWindow } from "./virtual";

type View = "home" | "project";
type Tab =
  | "rooms"
  | "import"
  | "systems"
  | "loads"
  | "air"
  | "network"
  | "equipment"
  | "smoke"
  | "press"
  | "hvac"
  | "acoustics"
  | "natural"
  | "hydraulics"
  | "engineering"
  | "catalogs"
  | "report"
  | "exchange"
  | "norms";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function App() {
  const [view, setView] = useState<View>("home");
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);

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

  const handleCreate = async (name: string, city: string) => {
    const id = await createProject(name.trim() || `Проект ${projects.length + 1}`, city);
    const data = await getProjectData(id);
    if (data) {
      const firstFloor = data.floors[0];
      if (firstFloor) {
        await addImportedRooms(firstFloor.id, DEMO_ROOMS.floor1.map((r) => ({ ...r })));
        const second = await createFloor(data.building.id);
        await addImportedRooms(second, DEMO_ROOMS.floor2);
      }
    }
    await refreshProjects();
    setActiveId(id);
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
            onCreate={handleCreate}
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
          />
        ) : null}
      </main>
    </div>
  );
}

function Home({
  projects,
  onOpen,
  onCreate,
  onCreateDemo,
}: {
  projects: ProjectRow[];
  onOpen: (id: string) => void;
  onCreate: (name: string, city: string) => void;
  onCreateDemo: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [demoBusy, setDemoBusy] = useState(false);

  return (
    <>
      <section className="card">
        <h2>Новый проект</h2>
        <p className="muted">
          Проект создаётся с демонстрационными помещениями на двух этажах — можно сразу посмотреть
          расчёт воздухообмена и отчёт, а затем заменить данные своими.
        </p>
        <div className="form-row">
          <label>
            Название
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ЖК «Северный», корпус 2" />
          </label>
          <label>
            Город
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Москва" />
          </label>
        </div>
        <div className="form-row">
          <button className="primary" onClick={() => onCreate(name, city)}>
            Создать проект
          </button>
          <button
            disabled={demoBusy}
            onClick={() => {
              setDemoBusy(true);
              void onCreateDemo().finally(() => setDemoBusy(false));
            }}
          >
            {demoBusy ? "Создание…" : "Создать полный демо-проект"}
          </button>
        </div>
        <p className="muted small">
          Полный демо-проект заполняется помещениями с нагрузками, сетями П1/П2/В1/В2, подборами вентилятора и
          сплит-системы, расчётами дымоудаления, подпора, акустики с шумоглушителем и проверкой естественной вентиляции —
          удобно изучить все вкладки и отчёты.
        </p>
      </section>

      <section className="card">
        <h2>Мои проекты</h2>
        {projects.length === 0 ? (
          <p className="muted">Пока нет проектов. Создайте первый — он заполнится демо-данными.</p>
        ) : (
          <ul className="project-list">
            {projects.map((p) => (
              <li key={p.id}>
                <button className="link" onClick={() => onOpen(p.id)}>
                  {p.name}
                </button>
                {p.city && <span className="muted"> — {p.city}</span>}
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
}: {
  projectId: string;
  onBack: () => void;
  onChanged: () => void;
  onOpenProject: (id: string) => void;
}) {
  const [data, setData] = useState<ProjectData | null>(null);
  const [tab, setTab] = useState<Tab>("rooms");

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

  return (
    <>
      <section className="card">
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
      </section>

      <nav className="tabs">
        <button className={tab === "rooms" ? "active" : ""} onClick={() => setTab("rooms")}>Помещения</button>
        <button className={tab === "loads" ? "active" : ""} onClick={() => setTab("loads")}>Нагрузки</button>
        <button className={tab === "air" ? "active" : ""} onClick={() => setTab("air")}>Воздух (i-d)</button>
        <button className={tab === "network" ? "active" : ""} onClick={() => setTab("network")}>Сеть</button>
        <button className={tab === "equipment" ? "active" : ""} onClick={() => setTab("equipment")}>Оборудование</button>
        <button className={tab === "smoke" ? "active" : ""} onClick={() => setTab("smoke")}>Дымоудаление</button>
        <button className={tab === "press" ? "active" : ""} onClick={() => setTab("press")}>Подпор и МГН</button>
        <button className={tab === "hvac" ? "active" : ""} onClick={() => setTab("hvac")}>Кондиционирование</button>
        <button className={tab === "acoustics" ? "active" : ""} onClick={() => setTab("acoustics")}>Акустика</button>
        <button className={tab === "natural" ? "active" : ""} onClick={() => setTab("natural")}>Естественная вентиляция</button>
        <button className={tab === "hydraulics" ? "active" : ""} onClick={() => setTab("hydraulics")}>Гидравлика</button>
        <button className={tab === "engineering" ? "active" : ""} onClick={() => setTab("engineering")}>Инженерия</button>
        <button className={tab === "catalogs" ? "active" : ""} onClick={() => setTab("catalogs")}>Каталоги</button>
        <button className={tab === "import" ? "active" : ""} onClick={() => setTab("import")}>Импорт CSV</button>
        <button className={tab === "systems" ? "active" : ""} onClick={() => setTab("systems")}>Системы</button>
        <button className={tab === "report" ? "active" : ""} onClick={() => setTab("report")}>Отчёт</button>
        <button className={tab === "exchange" ? "active" : ""} onClick={() => setTab("exchange")}>Экспорт и обмен</button>
        <button className={tab === "norms" ? "active" : ""} onClick={() => setTab("norms")}>Нормативы</button>
      </nav>

      {tab === "rooms" && (
        <RoomsTab data={data} onChanged={afterChange} />
      )}
      {tab === "loads" && <LoadsTab data={data} onChanged={afterChange} />}
      {tab === "air" && <AirTreatmentTab data={data} onChanged={afterChange} />}
      {tab === "network" && <DuctNetworkTab data={data} onChanged={afterChange} />}
      {tab === "equipment" && <EquipmentTab data={data} onChanged={afterChange} />}
      {tab === "smoke" && <SmokeTab data={data} onChanged={afterChange} />}
      {tab === "press" && <PressurizationTab data={data} onChanged={afterChange} />}
      {tab === "hvac" && <HvacTab data={data} onChanged={afterChange} />}
      {tab === "acoustics" && <AcousticsTab data={data} onChanged={afterChange} />}
      {tab === "natural" && <NaturalVentTab data={data} onChanged={afterChange} />}
      {tab === "hydraulics" && <HydraulicsTab data={data} onChanged={afterChange} />}
      {tab === "engineering" && <EngineeringTab data={data} />}
      {tab === "catalogs" && <CatalogsTab />}
      {tab === "import" && <ImportTab data={data} onImported={afterChange} />}
      {tab === "systems" && <SystemsTab data={data} />}
      {tab === "report" && <ReportView data={data} />}
      {tab === "exchange" && <ExchangeTab data={data} onImported={onOpenProject} onChanged={afterChange} />}
      {tab === "norms" && <NormsTab />}

      <button className="back" onClick={onBack}>← Назад к проектам</button>
    </>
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

      {floors.some((f) => f.planImage) && (
        <div>
          <h3>Планы этажей</h3>
          {floors
            .filter((f) => f.planImage)
            .map((f) => (
              <details key={f.id}>
                <summary>
                  Этаж {f.number} {f.name ?? ""}
                </summary>
                <img src={f.planImage} alt={`План этажа ${f.number}`} style={{ maxWidth: "100%", height: "auto", borderRadius: 8 }} />
              </details>
            ))}
        </div>
      )}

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
    const parsed = importSpacesIfc(ifcText);
    let addedRooms = 0;
    for (const fl of parsed.floors) {
      const existing = data.floors.find((f) => (f.name ?? `Этаж ${f.number}`) === fl.name);
      let targetId = existing?.id;
      if (!targetId) {
        targetId = await createFloor(data.building.id);
        await updateFloor(targetId, { name: fl.name });
      }
      addedRooms += await addImportedRooms(targetId, fl.rooms);
    }
    setIfcMessage(
      parsed.issues.length > 0
        ? `Импортировано помещений: ${addedRooms}. ${parsed.issues.join(" ")}`
        : `Импортировано помещений из IFC: ${addedRooms} (этажей: ${parsed.floors.length}). Площадь и назначение перенесены из ObjectType — уточните.`,
    );
    setIfcText("");
    await onImported();
  };

  const onPlanFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setPlanMessage("Файл плана больше 4 МБ — уменьшите изображение.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : null;
      if (!url) return;
      void updateFloor(planFloorId, { planImage: url }).then(async () => {
        setPlanMessage("План этажа сохранён.");
        await onImported();
      });
    };
    reader.readAsDataURL(file);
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
        Упрощённый обмен с Revit / ARCHICAD: читаются помещения IfcSpace (имя, номер, этаж, площадь и назначение из
        ObjectType формата ОВ-Проект). Геометрия не переносится. Можно вставить текст IFC или выбрать файл .ifc.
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
        Импортировать помещения из IFC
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
            accept="image/*"
            onChange={(e) => {
              onPlanFile(e.target.files?.[0]);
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
