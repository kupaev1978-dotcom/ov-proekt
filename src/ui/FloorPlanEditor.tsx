import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import type { PlanEquipmentItem, PlanEquipmentKind, PlanPoint, RoomPlanPlacement, RoomRow } from "../db/db";
import type { ProjectData } from "../domain/projectService";
import type { CatalogRecord } from "../catalog/schema";
import {
  addFloorEquipment,
  deleteFloorEquipment,
  moveFloorEquipment,
  replaceFloorAirDevices,
  saveFloorPlanImage,
  updateFloor,
  updateRoomPlacement,
} from "../domain/projectService";
import { checkRoomPlanArea, placementCentroid, placementVertices, planPointDistance } from "../domain/floorPlan";
import { PLAN_EQUIPMENT_KINDS, planEquipmentKindLabel } from "../domain/planEquipment";
import {
  autoPlaceAirDistributors,
  type AutoPlaceAirDistributorsResult,
  type AutoPlaceSide,
} from "../domain/planEquipmentAuto";
import { grilleCandidatesFromCatalogs } from "../domain/equipment";
import { loadCatalogs } from "../domain/catalogService";
import { formatRu } from "../core/units";
import { PLAN_IMAGE_MAX_BYTES, isSupportedPlanImage, readPlanImageFile } from "./planImageFile";

const VIEW_H = 420;

type Tool = "pan" | "rect" | "polygon" | "scale" | "equipment";

const TOOLS: { id: Tool; label: string }[] = [
  { id: "pan", label: "Панорама" },
  { id: "rect", label: "Прямоугольник" },
  { id: "polygon", label: "Контур" },
  { id: "scale", label: "Масштаб" },
  { id: "equipment", label: "Оборудование" },
];

interface ViewState {
  zoom: number;
  panX: number;
  panY: number;
}

interface PanDrag {
  pointerId: number;
  startSvgX: number;
  startSvgY: number;
  panX: number;
  panY: number;
}

interface EquipmentDragState {
  id: string;
  pointerId: number;
  offsetX: number;
  offsetY: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseDecimal(value: string): number | null {
  const normalized = value.replace(/\s/g, "").replace(",", ".");
  if (normalized === "") return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function clampZoom(value: number): number {
  return Math.min(12, Math.max(0.2, value));
}

function EquipmentMarker({
  item,
  x,
  y,
  roomNumber,
}: {
  item: PlanEquipmentItem;
  x: number;
  y: number;
  roomNumber?: string;
}) {
  const color = item.kind === "valve" ? "#b45309" : item.kind === "equipment" ? "#6d28d9" : "#0f766e";
  const label = `${item.systemCode}${item.label ? ` · ${item.label}` : ""}`;
  return (
    <g>
      <title>
        {planEquipmentKindLabel(item.kind)}
        {item.label ? ` ${item.label}` : ""} · система {item.systemCode}
        {roomNumber ? ` · пом. ${roomNumber}` : ""}
      </title>
      {item.kind === "grille" ? (
        <>
          <rect x={x - 10} y={y - 6} width={20} height={12} rx={1} fill="#ffffff" stroke={color} strokeWidth={1.6} />
          <line x1={x - 4} y1={y - 6} x2={x - 4} y2={y + 6} stroke={color} strokeWidth={1} />
          <line x1={x + 4} y1={y - 6} x2={x + 4} y2={y + 6} stroke={color} strokeWidth={1} />
        </>
      ) : item.kind === "diffuser" ? (
        <>
          <circle cx={x} cy={y} r={9} fill="#ffffff" stroke={color} strokeWidth={1.6} />
          <line x1={x - 9} y1={y} x2={x + 9} y2={y} stroke={color} strokeWidth={1} />
          <line x1={x} y1={y - 9} x2={x} y2={y + 9} stroke={color} strokeWidth={1} />
        </>
      ) : item.kind === "valve" ? (
        <>
          <polygon points={`${x - 11},${y - 7} ${x - 11},${y + 7} ${x},${y}`} fill="#ffffff" stroke={color} strokeWidth={1.6} />
          <polygon points={`${x + 11},${y - 7} ${x + 11},${y + 7} ${x},${y}`} fill="#ffffff" stroke={color} strokeWidth={1.6} />
        </>
      ) : (
        <>
          <rect x={x - 12} y={y - 8} width={24} height={16} rx={2} fill="#ffffff" stroke={color} strokeWidth={1.6} />
          <line x1={x - 12} y1={y - 8} x2={x + 12} y2={y + 8} stroke={color} strokeWidth={1} />
          <line x1={x - 12} y1={y + 8} x2={x + 12} y2={y - 8} stroke={color} strokeWidth={1} />
        </>
      )}
      <text
        x={x + 15}
        y={y - 6}
        fontSize={10}
        fontWeight={600}
        fill="#0f172a"
        stroke="#ffffff"
        strokeWidth={2.5}
        paintOrder="stroke"
        pointerEvents="none"
        style={{ userSelect: "none" }}
      >
        {label}
      </text>
      {roomNumber && (
        <text
          x={x + 15}
          y={y + 8}
          fontSize={9}
          fill="#475569"
          stroke="#ffffff"
          strokeWidth={2.5}
          paintOrder="stroke"
          pointerEvents="none"
          style={{ userSelect: "none" }}
        >
          пом. {roomNumber}
        </text>
      )}
    </g>
  );
}

export default function FloorPlanEditor({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  if (data.floors.length === 0) {
    return (
      <div className="form-section plan-editor">
        <h3>План этажа и разметка помещений</h3>
        <p className="muted">В проекте пока нет этажей — добавьте этаж, чтобы загрузить план.</p>
      </div>
    );
  }
  return <FloorPlanEditorInner data={data} onChanged={onChanged} />;
}

function FloorPlanEditorInner({ data, onChanged }: { data: ProjectData; onChanged: () => Promise<void> }) {
  const { floors, rooms } = data;
  const [floorId, setFloorId] = useState<string>(() => (floors.find((f) => f.planImage) ?? floors[0]!).id);
  const floor = floors.find((f) => f.id === floorId) ?? floors[0]!;
  const floorRooms = useMemo(() => rooms.filter((r) => r.floorId === floor.id), [rooms, floor.id]);

  const [selectedRoomId, setSelectedRoomId] = useState<string>(() => floorRooms[0]?.id ?? "");
  const selectedRoom: RoomRow | undefined = floorRooms.find((r) => r.id === selectedRoomId) ?? floorRooms[0];

  const [tool, setTool] = useState<Tool>("pan");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rectDraft, setRectDraft] = useState<{ start: PlanPoint; end: PlanPoint } | null>(null);
  const [polyDraft, setPolyDraft] = useState<PlanPoint[]>([]);
  const [scalePoints, setScalePoints] = useState<PlanPoint[]>([]);
  const [scaleMeters, setScaleMeters] = useState("");
  const [scaleInput, setScaleInput] = useState("");
  const [equipmentKind, setEquipmentKind] = useState<PlanEquipmentKind>("grille");
  const [equipmentSystem, setEquipmentSystem] = useState("");
  const [equipmentRoomId, setEquipmentRoomId] = useState<string>(() => floorRooms[0]?.id ?? "");
  const [equipmentLabel, setEquipmentLabel] = useState("");
  const [equipmentDrag, setEquipmentDrag] = useState<EquipmentDragState | null>(null);
  const [catalogs, setCatalogs] = useState<CatalogRecord[] | null>(null);
  const [autoSide, setAutoSide] = useState<AutoPlaceSide>("both");
  const [autoMaxVelocity, setAutoMaxVelocity] = useState("");
  const [autoWallOffset, setAutoWallOffset] = useState("0,5");
  const [autoCandidateId, setAutoCandidateId] = useState("");
  const [autoReport, setAutoReport] = useState<AutoPlaceAirDistributorsResult | null>(null);

  const systemCodes = useMemo(() => {
    const codes = new Set<string>();
    for (const sys of data.summary.systems) {
      if (sys.code.trim() !== "") codes.add(sys.code.trim());
    }
    for (const room of floorRooms) {
      if (room.supplySystem?.trim()) codes.add(room.supplySystem.trim());
      if (room.exhaustSystem?.trim()) codes.add(room.exhaustSystem.trim());
    }
    return [...codes];
  }, [data.summary.systems, floorRooms]);

  const grilleCandidates = useMemo(
    () => (catalogs ? grilleCandidatesFromCatalogs(catalogs) : []),
    [catalogs],
  );

  useEffect(() => {
    let alive = true;
    loadCatalogs()
      .then((list) => {
        if (alive) setCatalogs(list);
      })
      .catch(() => {
        if (alive) setCatalogs([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(null);
  const imgW = floor.planWidthPx && floor.planWidthPx > 0 ? floor.planWidthPx : naturalDims?.w ?? 1000;
  const imgH = floor.planHeightPx && floor.planHeightPx > 0 ? floor.planHeightPx : naturalDims?.h ?? 700;
  const hasPlan = Boolean(floor.planImage);
  const hasScale = Boolean(floor.planPxPerM && floor.planPxPerM > 0);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewW, setViewW] = useState(640);
  const [view, setView] = useState<ViewState>({ zoom: 1, panX: 0, panY: 0 });
  const [panDrag, setPanDrag] = useState<PanDrag | null>(null);

  // Сброс выбранного помещения и инструмента при смене этажа.
  useEffect(() => {
    const first = rooms.find((r) => r.floorId === floor.id)?.id ?? "";
    setSelectedRoomId(first);
    setTool("pan");
    setRectDraft(null);
    setPolyDraft([]);
    setScalePoints([]);
    setScaleMeters("");
    setEquipmentSystem("");
    setEquipmentRoomId(first);
    setEquipmentLabel("");
    setMessage(null);
    setError(null);
    setAutoReport(null);
    setEquipmentDrag(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floor.id]);

  // Определить размеры изображения плана для старой загрузки без сохранённых размеров.
  useEffect(() => {
    if (!floor.planImage) {
      setNaturalDims(null);
      return;
    }
    if (floor.planWidthPx && floor.planHeightPx) {
      setNaturalDims({ w: floor.planWidthPx, h: floor.planHeightPx });
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = img.naturalWidth || 1000;
      const h = img.naturalHeight || 700;
      setNaturalDims({ w, h });
      void updateFloor(floor.id, { planWidthPx: w, planHeightPx: h })
        .then(() => onChanged())
        .catch(() => undefined);
    };
    img.onerror = () => {
      if (!cancelled) setNaturalDims({ w: 1000, h: 700 });
    };
    img.src = floor.planImage;
    return () => {
      cancelled = true;
    };
  }, [floor.id, floor.planImage, floor.planWidthPx, floor.planHeightPx, onChanged]);

  // Ширина области просмотра для корректного преобразования координат указателя.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setViewW(Math.max(240, Math.floor(el.clientWidth)));
    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [floor.id, floor.planImage]);

  const fitView = useCallback(() => {
    const k = Math.min(viewW / Math.max(1, imgW), VIEW_H / Math.max(1, imgH)) * 0.94;
    setView({ zoom: 1, panX: (viewW - imgW * k) / 2, panY: (VIEW_H - imgH * k) / 2 });
  }, [viewW, imgW, imgH]);

  useEffect(() => {
    fitView();
  }, [floor.id, floor.planImage, imgW, imgH, viewW, fitView]);

  useEffect(() => {
    setScaleInput(floor.planPxPerM && floor.planPxPerM > 0 ? String(Number(floor.planPxPerM.toFixed(3))) : "");
  }, [floor.id, floor.planPxPerM]);

  const fitScale = Math.min(viewW / Math.max(1, imgW), VIEW_H / Math.max(1, imgH)) * 0.94;
  const scale = fitScale * view.zoom;

  const zoomAt = useCallback((svgX: number, svgY: number, factor: number) => {
    setView((prev) => {
      const nextZoom = clampZoom(prev.zoom * factor);
      const actual = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        panX: svgX - (svgX - prev.panX) * actual,
        panY: svgY - (svgY - prev.panY) * actual,
      };
    });
  }, []);

  const zoomBy = (factor: number) => zoomAt(viewW / 2, VIEW_H / 2, factor);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !hasPlan) return;
    const onWheel = (event: WheelEvent) => {
      const rect = svg.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) return;
      event.preventDefault();
      const sx = (event.clientX - rect.left) * (viewW / rect.width);
      const sy = (event.clientY - rect.top) * (VIEW_H / rect.height);
      zoomAt(sx, sy, event.deltaY < 0 ? 1.12 : 1 / 1.12);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [hasPlan, floor.id, viewW, zoomAt]);

  const clientToSvg = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return null;
    return {
      x: (clientX - rect.left) * (viewW / rect.width),
      y: (clientY - rect.top) * (VIEW_H / rect.height),
    };
  };

  const toImagePoint = (clientX: number, clientY: number): PlanPoint | null => {
    const p = clientToSvg(clientX, clientY);
    if (!p) return null;
    return { x: (p.x - view.panX) / scale, y: (p.y - view.panY) / scale };
  };

  const savePlacement = async (placement: RoomPlanPlacement) => {
    if (!selectedRoom) {
      setError("Сначала выберите помещение для разметки.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await updateRoomPlacement(selectedRoom.id, placement);
      setPolyDraft([]);
      setMessage(`Разметка помещения ${selectedRoom.number} сохранена.`);
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const clearPlacement = async () => {
    if (!selectedRoom?.planPlacement) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await updateRoomPlacement(selectedRoom.id);
      setMessage(`Разметка помещения ${selectedRoom.number} удалена.`);
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const saveScale = async (pxPerM: number): Promise<boolean> => {
    if (!Number.isFinite(pxPerM) || pxPerM <= 0) {
      setError("Масштаб должен быть положительным числом.");
      return false;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await updateFloor(floor.id, { planPxPerM: pxPerM });
      setMessage(
        `Масштаб плана сохранён: ${formatRu(pxPerM, 1)} px/м (1 м = ${formatRu(1 / pxPerM, 2)} px).`,
      );
      await onChanged();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setMessage(null);
    if (!isSupportedPlanImage(file)) {
      setError("Поддерживаются только изображения плана PNG или JPG.");
      return;
    }
    if (file.size > PLAN_IMAGE_MAX_BYTES) {
      setError("Файл плана больше 4 МБ — уменьшите изображение.");
      return;
    }
    setBusy(true);
    try {
      const loaded = await readPlanImageFile(file);
      await saveFloorPlanImage(floor.id, loaded.dataUrl, loaded.widthPx, loaded.heightPx);
      setMessage("План этажа загружен. Задайте масштаб по известному размеру и разметьте помещения.");
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (tool === "pan") {
      const p = clientToSvg(e.clientX, e.clientY);
      if (!p) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* захват указателя не критичен */
      }
      setPanDrag({
        pointerId: e.pointerId,
        startSvgX: p.x,
        startSvgY: p.y,
        panX: view.panX,
        panY: view.panY,
      });
      return;
    }
    if (tool === "rect") {
      if (!selectedRoom) {
        setError("Сначала выберите помещение для разметки.");
        return;
      }
      const pt = toImagePoint(e.clientX, e.clientY);
      if (!pt) return;
      setError(null);
      setMessage(null);
      setRectDraft({ start: pt, end: pt });
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* захват указателя не критичен */
      }
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (panDrag && e.pointerId === panDrag.pointerId) {
      const p = clientToSvg(e.clientX, e.clientY);
      if (!p) return;
      setView((prev) => ({
        ...prev,
        panX: panDrag.panX + (p.x - panDrag.startSvgX),
        panY: panDrag.panY + (p.y - panDrag.startSvgY),
      }));
      return;
    }
    if (rectDraft) {
      const pt = toImagePoint(e.clientX, e.clientY);
      if (pt) setRectDraft((draft) => (draft ? { ...draft, end: pt } : draft));
    }
  };

  const finishPointer = (e: ReactPointerEvent<SVGSVGElement>, commit: boolean) => {
    const captured = e.currentTarget.hasPointerCapture?.(e.pointerId);
    if (panDrag && e.pointerId === panDrag.pointerId) {
      setPanDrag(null);
      if (captured) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }
    if (rectDraft) {
      const draft = rectDraft;
      setRectDraft(null);
      if (captured) e.currentTarget.releasePointerCapture(e.pointerId);
      if (!commit) return;
      const width = Math.abs(draft.end.x - draft.start.x);
      const height = Math.abs(draft.end.y - draft.start.y);
      if (width < 4 || height < 4) {
        setError("Прямоугольник слишком мал — протяните его по помещению.");
        return;
      }
      void savePlacement({ kind: "rect", points: [draft.start, draft.end] });
    }
  };

  const handleClick = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (tool === "polygon") {
      const pt = toImagePoint(e.clientX, e.clientY);
      if (!pt) return;
      setError(null);
      setMessage(null);
      setPolyDraft((prev) => [...prev, pt]);
    } else if (tool === "scale") {
      const pt = toImagePoint(e.clientX, e.clientY);
      if (!pt) return;
      setError(null);
      setMessage(null);
      setScalePoints((prev) => (prev.length >= 2 ? [pt] : [...prev, pt]));
    } else if (tool === "equipment") {
      const pt = toImagePoint(e.clientX, e.clientY);
      if (!pt) return;
      void placeEquipment(pt);
    }
  };

  const finishPolygon = () => {
    if (polyDraft.length < 3) {
      setError("Для контура нужно не менее трёх точек.");
      return;
    }
    void savePlacement({ kind: "polygon", points: polyDraft });
  };

  const applySegmentScale = async () => {
    if (scalePoints.length < 2) {
      setError("Укажите две точки на плане для калибровки масштаба.");
      return;
    }
    const meters = parseDecimal(scaleMeters);
    if (meters === null || meters <= 0) {
      setError("Укажите реальную длину отрезка в метрах (положительное число).");
      return;
    }
    const px = planPointDistance(scalePoints[0]!, scalePoints[1]!);
    if (!(px > 1)) {
      setError("Точки отрезка слишком близко друг к другу.");
      return;
    }
    const saved = await saveScale(px / meters);
    if (saved) {
      setScalePoints([]);
      setScaleMeters("");
    }
  };

  const applyScaleInput = async () => {
    const value = parseDecimal(scaleInput);
    if (value === null || value <= 0) {
      setError("Введите масштаб в px/м — положительное число.");
      return;
    }
    await saveScale(value);
  };

  const placeEquipment = async (pt: PlanPoint) => {
    const systemCode = equipmentSystem.trim();
    if (systemCode === "") {
      setError("Укажите систему для оборудования (например, П1 или В1).");
      return;
    }
    const room = floorRooms.find((r) => r.id === equipmentRoomId) ?? selectedRoom;
    if (!room) {
      setError("Выберите помещение, к которому привязать оборудование.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await addFloorEquipment(floor.id, {
        kind: equipmentKind,
        systemCode,
        roomId: room.id,
        label: equipmentLabel.trim() || undefined,
        x: pt.x,
        y: pt.y,
      });
      setMessage(
        `${planEquipmentKindLabel(saved.kind)} ${saved.systemCode} размещён(а) в помещении ${room.number}. Кликните по плану, чтобы добавить ещё одну позицию.`,
      );
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const removeEquipment = async (equipmentId: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await deleteFloorEquipment(floor.id, equipmentId);
      setMessage("Оборудование удалено с плана.");
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const runAutoPlacement = async () => {
    const offsetM = parseDecimal(autoWallOffset);
    if (offsetM === null || offsetM < 0) {
      setError("Укажите отступ от стен в метрах — неотрицательное число.");
      return;
    }
    let maxVelocityMs: number | undefined;
    if (autoMaxVelocity.trim() !== "") {
      const parsed = parseDecimal(autoMaxVelocity);
      if (parsed === null || parsed <= 0) {
        setError("Допустимая скорость должна быть положительным числом, м/с.");
        return;
      }
      maxVelocityMs = parsed;
    }
    if (catalogs === null) {
      setError("Каталоги ещё загружаются — повторите через несколько секунд.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = autoPlaceAirDistributors(data, {
        floorId: floor.id,
        side: autoSide,
        fallbackCandidates: grilleCandidates,
        preferredCandidateId: autoCandidateId || undefined,
        maxVelocityMs,
        wallOffsetM: offsetM,
      });
      setAutoReport(result);
      if (result.items.length === 0) {
        setError(result.issues[0] ?? "Автоматическая расстановка не выполнена.");
        return;
      }
      await replaceFloorAirDevices(floor.id, result.processedRoomIds, result.items);
      setMessage(
        `Автоматически размещено решёток/диффузоров: ${result.items.length} в помещениях: ${result.processedRoomIds.length}. Позиции можно перетаскивать и удалять.`,
      );
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const startEquipmentDrag = (e: ReactPointerEvent<SVGGElement>, item: PlanEquipmentItem) => {
    if (busy) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    const pt = toImagePoint(e.clientX, e.clientY);
    if (!pt) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* захват указателя не критичен */
    }
    setEquipmentDrag({
      id: item.id,
      pointerId: e.pointerId,
      offsetX: item.x - pt.x,
      offsetY: item.y - pt.y,
      x: item.x,
      y: item.y,
      startX: item.x,
      startY: item.y,
    });
  };

  const moveEquipmentDrag = (e: ReactPointerEvent<SVGGElement>) => {
    if (!equipmentDrag || e.pointerId !== equipmentDrag.pointerId) return;
    e.stopPropagation();
    const pt = toImagePoint(e.clientX, e.clientY);
    if (!pt) return;
    const nx = Math.min(imgW, Math.max(0, pt.x + equipmentDrag.offsetX));
    const ny = Math.min(imgH, Math.max(0, pt.y + equipmentDrag.offsetY));
    setEquipmentDrag((prev) =>
      prev && prev.id === equipmentDrag.id && prev.pointerId === equipmentDrag.pointerId
        ? { ...prev, x: nx, y: ny }
        : prev,
    );
  };

  const finishEquipmentDrag = (e: ReactPointerEvent<SVGGElement>) => {
    if (!equipmentDrag || e.pointerId !== equipmentDrag.pointerId) return;
    e.stopPropagation();
    const drag = equipmentDrag;
    setEquipmentDrag(null);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* освобождение захвата не критично */
    }
    if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 0.5) return;
    void (async () => {
      setBusy(true);
      setError(null);
      setMessage(null);
      try {
        const moved = await moveFloorEquipment(
          floor.id,
          drag.id,
          Math.round(drag.x * 10) / 10,
          Math.round(drag.y * 10) / 10,
        );
        if (moved) {
          setMessage("Положение оборудования на плане обновлено.");
          await onChanged();
        }
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    })();
  };

  const selectedCheck = selectedRoom ? checkRoomPlanArea(selectedRoom, floor) : null;
  const mismatchCount = floorRooms.filter((r) => checkRoomPlanArea(r, floor)?.mismatch).length;
  const placedRooms = floorRooms.filter((r) => r.planPlacement);
  const floorEquipment = floor.planEquipment ?? [];
  const equipmentRoom = floorRooms.find((r) => r.id === equipmentRoomId) ?? selectedRoom;

  return (
    <div className="form-section plan-editor">
      <h3>План этажа и разметка помещений</h3>
      <p className="muted small">
        Загрузите подложку плана этажа (PNG или JPG, до 4 МБ), задайте масштаб по известному размеру и разметьте
        помещения прямоугольником или контуром. Зум — колесом мыши или кнопками, панорамирование — перетаскиванием в
        режиме «Панорама».
      </p>
      <div className="form-row">
        <label>
          Этаж
          <select
            value={floor.id}
            onChange={(e) => setFloorId(e.target.value)}
          >
            {floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.number} {f.name ?? ""}
                {f.planImage ? " · план загружен" : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Подложка плана (PNG/JPG)
          <input
            type="file"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            disabled={busy}
            onChange={(e) => {
              void onFilePicked(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {message && <p className="ok">{message}</p>}
      {error && <p className="warn">{error}</p>}
      {!hasPlan ? (
        <p className="muted">План этажа не загружен — выберите изображение PNG или JPG.</p>
      ) : (
        <>
          <div className="plan-toolbar">
            <div className="plan-tool-group">
              <span className="muted small">Инструмент:</span>
              {TOOLS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`chip${tool === item.id ? " active" : ""}`}
                  onClick={() => {
                    setTool(item.id);
                    setRectDraft(null);
                    setPolyDraft([]);
                    setError(null);
                    if (item.id === "equipment") {
                      if (selectedRoom) {
                        setEquipmentRoomId((prev) => prev || selectedRoom.id);
                        if (!equipmentSystem.trim()) {
                          setEquipmentSystem(selectedRoom.supplySystem?.trim() || selectedRoom.exhaustSystem?.trim() || systemCodes[0] || "");
                        }
                      } else if (!equipmentSystem.trim() && systemCodes[0]) {
                        setEquipmentSystem(systemCodes[0]);
                      }
                    }
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="plan-tool-group">
              <button type="button" onClick={() => zoomBy(0.8)} title="Уменьшить">
                −
              </button>
              <span className="muted small">{formatRu(view.zoom * 100, 0)} %</span>
              <button type="button" onClick={() => zoomBy(1.25)} title="Увеличить">
                +
              </button>
              <button type="button" onClick={fitView}>
                Вписать
              </button>
            </div>
          </div>
          <p className="muted small">
            {tool === "pan" && "Перетаскивайте план мышью или пальцем; колесо мыши — зум."}
            {tool === "rect" && "Выберите помещение и протяните прямоугольник по контуру помещения на плане."}
            {tool === "polygon" && "Кликайте по вершинам контура; завершите кнопкой «Завершить контур»."}
            {tool === "scale" &&
              "Кликните две точки с известным расстоянием (например, по размерной линии) и укажите длину в метрах."}
            {tool === "equipment" &&
              "Выберите тип, систему и помещение, затем кликните по плану, чтобы разместить оборудование. Размещённые маркеры можно перетаскивать."}
          </p>
          {floorRooms.length > 0 ? (
            <div className="form-row">
              <label>
                Помещение для разметки
                <select value={selectedRoom?.id ?? ""} onChange={(e) => setSelectedRoomId(e.target.value)}>
                  {floorRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.number} — {r.name}
                      {r.planPlacement ? " (размещено)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <div className="plan-selected-info">
                {selectedRoom && (
                  <>
                    <strong>
                      {selectedRoom.number} · {selectedRoom.name}
                    </strong>
                    {!selectedRoom.planPlacement ? (
                      <span className="muted small">не размещено на плане</span>
                    ) : selectedCheck ? (
                      <span className={selectedCheck.mismatch ? "warn small" : "ok small"}>
                        S на плане: {formatRu(selectedCheck.planAreaM2, 1)} м² · S в таблице:{" "}
                        {formatRu(selectedCheck.tableAreaM2, 1)} м² ·{" "}
                        {selectedCheck.mismatch
                          ? `расхождение ${formatRu(Math.abs(selectedCheck.deltaM2), 1)} м² (${formatRu(selectedCheck.deltaPercent, 1)} %)`
                          : "соответствует"}
                      </span>
                    ) : (
                      <span className="muted small">размещено; задайте масштаб для проверки площади</span>
                    )}
                    {selectedRoom.planPlacement && (
                      <button type="button" disabled={busy} onClick={() => void clearPlacement()}>
                        Удалить разметку
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <p className="muted small">На этом этаже пока нет помещений — добавьте их в таблице выше.</p>
          )}

          {floorRooms.length > 0 && (
            <div className="form-section plan-auto-placement">
              <h4>Автоматическая расстановка решёток и диффузоров</h4>
              <p className="muted small">
                Расстановка выполняется для помещений с разметкой на плане: по требуемому расходу притока или вытяжки,
                подобранному типоразмеру и допустимой скорости рассчитываются количество и точки установки внутри
                контура помещения с отступом от стен. Сохранённые позиции можно перетаскивать и удалять.
              </p>
              {placedRooms.length === 0 && (
                <p className="warn small">
                  На этаже нет помещений с разметкой плана — разметьте помещения прямоугольником или контуром, чтобы
                  выполнить автоматическую расстановку.
                </p>
              )}
              {!hasScale && (
                <p className="warn small">
                  Масштаб плана не задан: отступ от стен будет принят условно (8 % от меньшего размера помещения).
                  Откалибруйте масштаб для точного отступа в метрах.
                </p>
              )}
              <div className="form-row">
                <label>
                  Поток
                  <select value={autoSide} onChange={(e) => setAutoSide(e.target.value as AutoPlaceSide)}>
                    <option value="both">Приток и вытяжка</option>
                    <option value="supply">Только приток</option>
                    <option value="exhaust">Только вытяжка</option>
                  </select>
                </label>
                <label>
                  Допустимая скорость, м/с
                  <input
                    value={autoMaxVelocity}
                    onChange={(e) => setAutoMaxVelocity(e.target.value)}
                    inputMode="decimal"
                    placeholder="по паспорту типоразмера"
                  />
                </label>
                <label>
                  Отступ от стен, м
                  <input
                    value={autoWallOffset}
                    onChange={(e) => setAutoWallOffset(e.target.value)}
                    inputMode="decimal"
                    placeholder="0,5"
                  />
                </label>
                <label>
                  Типоразмер (если нет подбора)
                  <select
                    value={autoCandidateId}
                    onChange={(e) => setAutoCandidateId(e.target.value)}
                    disabled={grilleCandidates.length === 0}
                  >
                    <option value="">Автоподбор по каталогу</option>
                    {grilleCandidates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.brand && c.brand !== "—" ? `${c.brand} ` : ""}
                        {c.model} · {c.widthMm}×{c.heightMm} мм · A_жив = {formatRu(c.freeAreaM2, 3)} м² · v ≤{" "}
                        {formatRu(c.maxVelocityMs, 1)} м/с
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || catalogs === null || placedRooms.length === 0}
                  onClick={() => void runAutoPlacement()}
                >
                  Автоматически расставить
                </button>
              </div>
              <p className="muted small">
                Помещений с разметкой: {placedRooms.length} из {floorRooms.length}. Для помещений с сохранённым подбором
                решётки/диффузора используется подобранный типоразмер; для остальных — выбранный типоразмер или
                автоподбор по каталогу. При отсутствии разметки или расхода выводится пояснение.
              </p>
              {autoReport && (
                <div className="plan-auto-report">
                  <p className="muted small">
                    Размещено автоматически: {autoReport.items.length} поз. в помещениях:{" "}
                    {autoReport.processedRoomIds.length}. Прежние решётки и диффузоры в этих помещениях заменены.
                  </p>
                  {autoReport.issues.length > 0 && (
                    <ul className="issues">
                      {autoReport.issues.map((issue, i) => (
                        <li key={i}>{issue}</li>
                      ))}
                    </ul>
                  )}
                  {autoReport.rooms.some((r) => r.ok) && (
                    <ul className="checks">
                      {autoReport.rooms
                        .filter((r) => r.ok)
                        .map((r) => (
                          <li key={`${r.roomId}:${r.side}`} className="check-ok">
                            <span>✓</span> Помещение {r.roomNumber} ({r.side === "supply" ? "приток" : "вытяжка"}):{" "}
                            {r.placed} шт. {r.model ?? ""}
                            {r.velocityMs !== undefined ? `, v = ${formatRu(r.velocityMs, 2)} м/с` : ""}
                          </li>
                        ))}
                    </ul>
                  )}
                  <details className="muted small">
                    <summary>Допущения автоматической расстановки</summary>
                    <ul className="issues">
                      {autoReport.assumptions.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  </details>
                </div>
              )}
            </div>
          )}

          {tool === "polygon" && (
            <div className="form-row plan-draft-actions">
              <button type="button" className="primary" disabled={busy || polyDraft.length < 3 || !selectedRoom} onClick={finishPolygon}>
                Завершить контур
              </button>
              <button type="button" disabled={polyDraft.length === 0} onClick={() => setPolyDraft((p) => p.slice(0, -1))}>
                Удалить точку
              </button>
              <button type="button" disabled={polyDraft.length === 0} onClick={() => setPolyDraft([])}>
                Сбросить
              </button>
              <span className="muted small">Точек: {polyDraft.length}</span>
            </div>
          )}

          {tool === "scale" && (
            <div className="form-row plan-scale-controls">
              <label>
                Отрезок на плане
                <input readOnly value={scalePoints.length >= 2 ? `${formatRu(planPointDistance(scalePoints[0]!, scalePoints[1]!), 1)} px` : `${scalePoints.length} из 2 точек`} />
              </label>
              <label>
                Реальная длина, м
                <input value={scaleMeters} onChange={(e) => setScaleMeters(e.target.value)} inputMode="decimal" placeholder="например, 6" />
              </label>
              <button type="button" className="primary" disabled={busy || scalePoints.length < 2} onClick={() => void applySegmentScale()}>
                Применить масштаб
              </button>
              <label>
                Масштаб, px/м
                <input value={scaleInput} onChange={(e) => setScaleInput(e.target.value)} inputMode="decimal" placeholder="например, 20" />
              </label>
              <button type="button" disabled={busy} onClick={() => void applyScaleInput()}>
                Сохранить масштаб
              </button>
            </div>
          )}

          {tool === "equipment" && (
            <>
              <div className="form-row plan-equipment-controls">
                <label>
                  Тип оборудования
                  <select value={equipmentKind} onChange={(e) => setEquipmentKind(e.target.value as PlanEquipmentKind)}>
                    {PLAN_EQUIPMENT_KINDS.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Система
                  <input
                    list="plan-equipment-systems"
                    value={equipmentSystem}
                    onChange={(e) => setEquipmentSystem(e.target.value)}
                    placeholder="например, П1 или В1"
                  />
                  <datalist id="plan-equipment-systems">
                    {systemCodes.map((code) => (
                      <option key={code} value={code} />
                    ))}
                  </datalist>
                </label>
                <label>
                  Помещение
                  <select
                    value={equipmentRoom?.id ?? ""}
                    onChange={(e) => setEquipmentRoomId(e.target.value)}
                    disabled={floorRooms.length === 0}
                  >
                    {floorRooms.length === 0 && <option value="">нет помещений</option>}
                    {floorRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.number} — {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Марка / модель
                  <input
                    value={equipmentLabel}
                    onChange={(e) => setEquipmentLabel(e.target.value)}
                    placeholder="например, АМН 500×300"
                  />
                </label>
              </div>
              <p className="muted small">
                {floorRooms.length === 0
                  ? "На этаже нет помещений — добавьте помещение, чтобы привязать к нему оборудование."
                  : "Кликните по плану в месте установки. Оборудование сохраняется в проекте с привязкой к системе и помещению и выводится в DXF."}
              </p>
            </>
          )}

          <div className="plan-viewport" ref={wrapRef} style={{ height: VIEW_H }}>
            <svg
              ref={svgRef}
              width={viewW}
              height={VIEW_H}
              viewBox={`0 0 ${viewW} ${VIEW_H}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishPointer(e, true)}
              onPointerCancel={(e) => finishPointer(e, false)}
              onClick={handleClick}
              style={{ touchAction: "none", cursor: tool === "pan" ? (panDrag ? "grabbing" : "grab") : "crosshair" }}
            >
              <rect width={viewW} height={VIEW_H} fill="#f8fafc" />
              <g transform={`translate(${view.panX} ${view.panY}) scale(${scale})`}>
                <image
                  href={floor.planImage}
                  x={0}
                  y={0}
                  width={imgW}
                  height={imgH}
                  preserveAspectRatio="none"
                  pointerEvents="none"
                />
                {placedRooms.map((room) => {
                  const placement = room.planPlacement!;
                  const vertices = placementVertices(placement);
                  if (vertices.length < 3) return null;
                  const selected = selectedRoom?.id === room.id;
                  const check = checkRoomPlanArea(room, floor);
                  const stroke = selected ? "#b91c1c" : check?.mismatch ? "#b45309" : "#0f766e";
                  const fill = selected
                    ? "rgba(20,184,166,0.25)"
                    : check?.mismatch
                      ? "rgba(180,83,9,0.14)"
                      : "rgba(15,118,110,0.12)";
                  const centroid = placementCentroid(placement);
                  return (
                    <g key={room.id}>
                      <polygon
                        points={vertices.map((p) => `${p.x},${p.y}`).join(" ")}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={selected ? 2.5 : 1.5}
                        vectorEffect="non-scaling-stroke"
                      />
                      {centroid && (
                        <text
                          x={centroid.x}
                          y={centroid.y}
                          fontSize={12 / scale}
                          fontWeight={700}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill="#0f172a"
                          stroke="#ffffff"
                          strokeWidth={3 / scale}
                          paintOrder="stroke"
                          pointerEvents="none"
                          style={{ userSelect: "none" }}
                        >
                          {room.number}
                        </text>
                      )}
                    </g>
                  );
                })}
                {rectDraft && (
                  <rect
                    x={Math.min(rectDraft.start.x, rectDraft.end.x)}
                    y={Math.min(rectDraft.start.y, rectDraft.end.y)}
                    width={Math.abs(rectDraft.end.x - rectDraft.start.x)}
                    height={Math.abs(rectDraft.end.y - rectDraft.start.y)}
                    fill="rgba(20,184,166,0.18)"
                    stroke="#0f766e"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {polyDraft.length > 0 && (
                  <g>
                    <polyline
                      points={polyDraft.map((p) => `${p.x},${p.y}`).join(" ")}
                      fill="none"
                      stroke="#0f766e"
                      strokeWidth={2}
                      vectorEffect="non-scaling-stroke"
                    />
                    {polyDraft.map((p, i) => (
                      <circle key={i} cx={p.x} cy={p.y} r={4 / scale} fill="#0f766e" />
                    ))}
                  </g>
                )}
                {scalePoints.length > 0 && (
                  <g>
                    {scalePoints.length >= 2 && (
                      <line
                        x1={scalePoints[0]!.x}
                        y1={scalePoints[0]!.y}
                        x2={scalePoints[1]!.x}
                        y2={scalePoints[1]!.y}
                        stroke="#b45309"
                        strokeWidth={2}
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                    {scalePoints.map((p, i) => (
                      <circle key={i} cx={p.x} cy={p.y} r={5 / scale} fill="#b45309" />
                    ))}
                  </g>
                )}
              </g>
              {floorEquipment.map((item) => {
                const room = floorRooms.find((r) => r.id === item.roomId);
                const dragging = equipmentDrag?.id === item.id;
                const px = view.panX + (dragging && equipmentDrag ? equipmentDrag.x : item.x) * scale;
                const py = view.panY + (dragging && equipmentDrag ? equipmentDrag.y : item.y) * scale;
                return (
                  <g
                    key={item.id}
                    style={{ cursor: dragging ? "grabbing" : "grab" }}
                    onPointerDown={(e) => startEquipmentDrag(e, item)}
                    onPointerMove={moveEquipmentDrag}
                    onPointerUp={finishEquipmentDrag}
                    onPointerCancel={finishEquipmentDrag}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <EquipmentMarker
                      item={item}
                      x={px}
                      y={py}
                      roomNumber={room?.number}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {hasScale ? (
            <p className="muted small">
              Масштаб: {formatRu(floor.planPxPerM ?? 0, 1)} px/м (1 м = {formatRu(1 / (floor.planPxPerM ?? 1), 2)} px).
              Допуск проверки площади: 5 % (не менее 0,5 м²).
              {mismatchCount > 0 ? ` Несоответствий площади: ${mismatchCount}.` : ""}
            </p>
          ) : (
            <p className="warn small">
              Масштаб плана не задан — выберите инструмент «Масштаб» и укажите известное расстояние, чтобы проверять
              площади помещений.
            </p>
          )}

          {floorRooms.length > 0 && (
            <div className="table-wrap plan-room-table">
              <table className="table">
                <thead>
                  <tr>
                    <th>№</th>
                    <th>Помещение</th>
                    <th>S в таблице, м²</th>
                    <th>S на плане, м²</th>
                    <th>Проверка площади</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {floorRooms.map((room) => {
                    const check = checkRoomPlanArea(room, floor);
                    let status = "не размещено";
                    let statusClass = "muted";
                    if (room.planPlacement) {
                      if (!hasScale) {
                        status = "масштаб не задан";
                        statusClass = "muted";
                      } else if (check) {
                        if (check.mismatch) {
                          status = `расхождение ${formatRu(Math.abs(check.deltaM2), 1)} м² (${formatRu(check.deltaPercent, 1)} %)`;
                          statusClass = "warn";
                        } else {
                          status = "соответствует";
                          statusClass = "ok";
                        }
                      }
                    }
                    return (
                      <tr key={room.id}>
                        <td>{room.number}</td>
                        <td>{room.name}</td>
                        <td>{formatRu(room.areaM2, 1)}</td>
                        <td>{check ? formatRu(check.planAreaM2, 1) : "—"}</td>
                        <td className={statusClass}>{status}</td>
                        <td className="actions">
                          <button type="button" onClick={() => setSelectedRoomId(room.id)}>
                            Выбрать
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {floorEquipment.length > 0 && (
            <>
              <h4>Оборудование на плане этажа ({floorEquipment.length})</h4>
              <p className="muted small">
                Позиции оборудования можно перетаскивать на плане мышью или пальцем; для удаления используйте кнопку
                «Удалить».
              </p>
              <div className="table-wrap plan-room-table">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Тип</th>
                      <th>Система</th>
                      <th>Помещение</th>
                      <th>Марка / подпись</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {floorEquipment.map((item) => {
                      const room = floorRooms.find((r) => r.id === item.roomId);
                      return (
                        <tr key={item.id}>
                          <td>{planEquipmentKindLabel(item.kind)}</td>
                          <td>{item.systemCode}</td>
                          <td>{room ? `${room.number} · ${room.name}` : "—"}</td>
                          <td>{item.label ?? "—"}</td>
                          <td className="actions">
                            <button type="button" disabled={busy} onClick={() => void removeEquipment(item.id)}>
                              Удалить
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
