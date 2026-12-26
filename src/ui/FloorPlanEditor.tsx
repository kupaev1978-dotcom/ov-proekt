import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import type { PlanPoint, RoomPlanPlacement, RoomRow } from "../db/db";
import type { ProjectData } from "../domain/projectService";
import { saveFloorPlanImage, updateFloor, updateRoomPlacement } from "../domain/projectService";
import { checkRoomPlanArea, placementCentroid, placementVertices, planPointDistance } from "../domain/floorPlan";
import { formatRu } from "../core/units";
import { PLAN_IMAGE_MAX_BYTES, isSupportedPlanImage, readPlanImageFile } from "./planImageFile";

const VIEW_H = 420;

type Tool = "pan" | "rect" | "polygon" | "scale";

const TOOLS: { id: Tool; label: string }[] = [
  { id: "pan", label: "Панорама" },
  { id: "rect", label: "Прямоугольник" },
  { id: "polygon", label: "Контур" },
  { id: "scale", label: "Масштаб" },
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
    setMessage(null);
    setError(null);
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

  const selectedCheck = selectedRoom ? checkRoomPlanArea(selectedRoom, floor) : null;
  const mismatchCount = floorRooms.filter((r) => checkRoomPlanArea(r, floor)?.mismatch).length;
  const placedRooms = floorRooms.filter((r) => r.planPlacement);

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
        </>
      )}
    </div>
  );
}
