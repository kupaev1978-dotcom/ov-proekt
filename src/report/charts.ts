/**
 * Графические материалы отчёта (фаза 11): акустический спектр и схема плана этажа
 * в виде SVG-строки — используются и в печатном отчёте, и для вставки в Word.
 */

import type { AcousticResult } from "../core/acoustics";
import type { FloorRow, RoomRow } from "../db/db";
import { formatRu } from "../core/units";
import { enthalpyKJkg, humidityRatioFromRH, temperatureFromEnthalpy, type AirPoint } from "../core/id";
import { checkRoomPlanArea, placementCentroid, placementVertices } from "../domain/floorPlan";
import { isValidPlanEquipment } from "../domain/planEquipment";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** График октавных уровней: расчётный уровень и предел по полосам 63…8000 Гц. */
export function acousticSpectrumSvg(result: AcousticResult): string {
  const W = 640;
  const H = 260;
  const padL = 44;
  const padB = 34;
  const padT = 24;
  const padR = 12;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const bandW = plotW / result.bandsHz.length;
  const max = Math.max(10, ...result.estimatedLpDb, ...result.limitDb) + 5;
  const min = Math.max(0, Math.min(...result.estimatedLpDb, ...result.limitDb) - 10);
  const y = (v: number) => padT + plotH - ((v - min) / (max - min)) * plotH;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui,Arial,sans-serif" font-size="10">`);
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(`<text x="${padL}" y="14" font-size="12" font-weight="700" fill="#0f172a">Октавный спектр шума: расчёт и предел, дБ</text>`);
  const ticks = 5;
  for (let i = 0; i <= ticks; i++) {
    const v = min + ((max - min) * i) / ticks;
    parts.push(`<line x1="${padL}" y1="${y(v)}" x2="${W - padR}" y2="${y(v)}" stroke="#e2e8f0" stroke-width="1"/>`);
    parts.push(`<text x="${padL - 6}" y="${y(v) + 3}" text-anchor="end" fill="#64748b">${formatRu(v, 0)}</text>`);
  }
  result.bandsHz.forEach((freq, i) => {
    const x0 = padL + i * bandW;
    const bw = Math.min(22, bandW * 0.32);
    const xEst = x0 + bandW / 2 - bw - 2;
    const xLim = x0 + bandW / 2 + 2;
    const est = result.estimatedLpDb[i] ?? 0;
    const lim = result.limitDb[i] ?? 0;
    parts.push(`<rect x="${xEst}" y="${y(est)}" width="${bw}" height="${Math.max(0, y(min) - y(est))}" fill="#0f766e"/>`);
    parts.push(`<rect x="${xLim}" y="${y(lim)}" width="${bw}" height="${Math.max(0, y(min) - y(lim))}" fill="#f59e0b"/>`);
    parts.push(`<text x="${x0 + bandW / 2}" y="${H - 14}" text-anchor="middle" fill="#334155">${freq}</text>`);
  });
  parts.push(`<rect x="${W - 205}" y="8" width="10" height="10" fill="#0f766e"/><text x="${W - 190}" y="17" fill="#334155">расчёт</text>`);
  parts.push(`<rect x="${W - 130}" y="8" width="10" height="10" fill="#f59e0b"/><text x="${W - 115}" y="17" fill="#334155">предел</text>`);
  parts.push(`<text x="${W / 2}" y="${H - 2}" text-anchor="middle" fill="#64748b" font-size="9">Среднегеометрическая частота, Гц · L_A расч. ${formatRu(result.estimatedDba, 1)} дБА / предел ${formatRu(result.limitDba, 0)} дБА</text>`);
  parts.push("</svg>");
  return parts.join("");
}

export interface IDChartPoint {
  key: string;
  label: string;
  state: AirPoint;
  kind: "outdoor" | "indoor" | "supply" | "stage";
}

const ID_W = 360;
const ID_H = 390;
const ID_PAD_L = 40;
const ID_PAD_R = 12;
const ID_PAD_T = 14;
const ID_PAD_B = 32;
const ID_PW = ID_W - ID_PAD_L - ID_PAD_R;
const ID_PH = ID_H - ID_PAD_T - ID_PAD_B;
const ID_PHI_VALUES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const ID_KIND_COLOR: Record<IDChartPoint["kind"], string> = {
  outdoor: "#2563eb",
  stage: "#64748b",
  supply: "#0f766e",
  indoor: "#d97706",
};

function idBounds(points: IDChartPoint[]): { tMin: number; tMax: number; dMax: number } {
  let tMin = -35;
  let tMax = 40;
  let dMax = 14;
  for (const p of points) {
    tMin = Math.min(tMin, p.state.tC - 3);
    tMax = Math.max(tMax, p.state.tC + 3);
    dMax = Math.max(dMax, p.state.dKgKg * 1000 + 1.5);
  }
  tMin = Math.floor(tMin / 5) * 5;
  tMax = Math.ceil(tMax / 5) * 5;
  dMax = Math.ceil(dMax / 2) * 2;
  dMax = Math.min(30, Math.max(8, dMax));
  return { tMin, tMax, dMax };
}

function clampIdD(dGkg: number, dMax: number): number {
  return Math.min(dMax, Math.max(0, dGkg));
}

/** Векторная i-d диаграмма отчёта в виде SVG-строки (для печати и PDF). */
export function idChartSvg(points: IDChartPoint[], pressurePa = 101325): string {
  const b = idBounds(points);
  const x = (dGkg: number) => ID_PAD_L + (dGkg / b.dMax) * ID_PW;
  const y = (t: number) => ID_PAD_T + ((b.tMax - t) / (b.tMax - b.tMin)) * ID_PH;
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ID_W} ${ID_H}" width="${ID_W}" height="${ID_H}" class="id-chart" font-family="DejaVu Sans, Arial, sans-serif">`,
  );
  parts.push(`<rect x="0" y="0" width="${ID_W}" height="${ID_H}" fill="#ffffff"/>`);
  parts.push(`<rect x="${ID_PAD_L}" y="${ID_PAD_T}" width="${ID_PW}" height="${ID_PH}" fill="none" stroke="#cbd5e1"/>`);

  const tTicks: number[] = [];
  const tStep = b.tMax - b.tMin > 80 ? 20 : 10;
  for (let t = Math.ceil(b.tMin / tStep) * tStep; t <= b.tMax; t += tStep) tTicks.push(t);
  for (const t of tTicks) {
    parts.push(`<line x1="${ID_PAD_L}" y1="${y(t).toFixed(1)}" x2="${ID_PAD_L + ID_PW}" y2="${y(t).toFixed(1)}" stroke="#e2e8f0" stroke-width="0.5"/>`);
    parts.push(`<text x="${ID_PAD_L - 4}" y="${(y(t) + 3).toFixed(1)}" font-size="8" text-anchor="end" fill="#64748b">${t}</text>`);
  }
  const dStep = b.dMax > 20 ? 5 : 2;
  for (let d = 0; d <= b.dMax; d += dStep) {
    parts.push(`<line x1="${x(d).toFixed(1)}" y1="${ID_PAD_T}" x2="${x(d).toFixed(1)}" y2="${ID_PAD_T + ID_PH}" stroke="#e2e8f0" stroke-width="0.5"/>`);
    parts.push(`<text x="${x(d).toFixed(1)}" y="${ID_PAD_T + ID_PH + 11}" font-size="8" text-anchor="middle" fill="#64748b">${d}</text>`);
  }
  const hMin = Math.floor(enthalpyKJkg(b.tMin, 0) / 20) * 20 - 20;
  const hMax = Math.ceil(enthalpyKJkg(b.tMax, b.dMax / 1000) / 20) * 20 + 20;
  for (let h = hMin; h <= hMax; h += 20) {
    let path = "";
    let open = false;
    for (let dG = 0; dG <= b.dMax + 0.001; dG += 0.5) {
      const t = temperatureFromEnthalpy(h, dG / 1000);
      if (t < b.tMin || t > b.tMax) {
        open = false;
        continue;
      }
      path += `${open ? "L" : "M"}${x(dG).toFixed(1)},${y(t).toFixed(1)} `;
      open = true;
    }
    if (path !== "") {
      parts.push(`<path d="${path.trim()}" fill="none" stroke="#cbd5e1" stroke-width="0.6" stroke-dasharray="4 3"/>`);
    }
  }
  for (const phi of ID_PHI_VALUES) {
    let path = "";
    let open = false;
    for (let t = b.tMin; t <= b.tMax; t += 1) {
      const dGkg = humidityRatioFromRH(t, phi, pressurePa) * 1000;
      if (!Number.isFinite(dGkg) || dGkg < 0 || dGkg > b.dMax) {
        open = false;
        continue;
      }
      path += `${open ? "L" : "M"}${x(dGkg).toFixed(1)},${y(t).toFixed(1)} `;
      open = true;
    }
    if (path !== "") {
      parts.push(
        `<path d="${path.trim()}" fill="none" stroke="${phi === 1 ? "#94a3b8" : "#e2e8f0"}" stroke-width="${phi === 1 ? 1 : 0.6}"/>`,
      );
    }
  }
  parts.push(`<text x="${ID_PAD_L + ID_PW}" y="${ID_PAD_T + ID_PH + 24}" font-size="9" text-anchor="end" fill="#64748b">d, г/кг</text>`);
  parts.push(`<text x="6" y="${ID_PAD_T + 10}" font-size="9" fill="#64748b">t, °C</text>`);

  const chain = points.filter((p) => p.kind !== "indoor");
  const indoor = points.find((p) => p.kind === "indoor") ?? null;
  const last = chain.length > 0 ? chain[chain.length - 1] : null;
  const chainPath = chain
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${x(clampIdD(p.state.dKgKg * 1000, b.dMax)).toFixed(1)},${y(p.state.tC).toFixed(1)}`,
    )
    .join(" ");
  if (chain.length > 1) {
    parts.push(`<path d="${chainPath}" fill="none" stroke="#0f766e" stroke-width="1.8"/>`);
  }
  if (last && indoor) {
    parts.push(
      `<line x1="${x(clampIdD(last.state.dKgKg * 1000, b.dMax)).toFixed(1)}" y1="${y(last.state.tC).toFixed(1)}" x2="${x(clampIdD(indoor.state.dKgKg * 1000, b.dMax)).toFixed(1)}" y2="${y(indoor.state.tC).toFixed(1)}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3"/>`,
    );
  }
  for (const p of [...chain, ...(indoor ? [indoor] : [])]) {
    const cx = x(clampIdD(p.state.dKgKg * 1000, b.dMax));
    const cy = y(p.state.tC);
    parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${ID_KIND_COLOR[p.kind]}"/>`);
    parts.push(`<text x="${(cx + 7).toFixed(1)}" y="${(cy - 5).toFixed(1)}" font-size="9" fill="#0f172a">${esc(p.label)}</text>`);
  }
  parts.push("</svg>");
  return parts.join("");
}

export interface EnergyMonthlyChartPoint {
  label: string;
  totalKwh: number;
}

/** Линейный график потребления электроэнергии по месяцам, кВт·ч. */
export function energyMonthlyChartSvg(monthly: EnergyMonthlyChartPoint[]): string {
  const W = 640;
  const H = 260;
  const padL = 56;
  const padR = 16;
  const padT = 26;
  const padB = 40;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const values = monthly.map((m) => (Number.isFinite(m.totalKwh) ? Math.max(0, m.totalKwh) : 0));
  const rawMax = Math.max(1, ...values);
  const stepBase = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const step = stepBase >= 10 ? stepBase / 2 : 1;
  const max = Math.ceil((rawMax * 1.15) / step) * step;
  const x = (i: number) => padL + (monthly.length <= 1 ? plotW / 2 : (i / (monthly.length - 1)) * plotW);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui,Arial,sans-serif" font-size="10">`,
  );
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(
    `<text x="${padL}" y="16" font-size="12" font-weight="700" fill="#0f172a">Потребление электроэнергии по месяцам, кВт·ч</text>`,
  );
  const ticks = 5;
  for (let i = 0; i <= ticks; i++) {
    const v = (max * i) / ticks;
    const yy = y(v);
    parts.push(`<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}" stroke="#e2e8f0" stroke-width="1"/>`);
    parts.push(`<text x="${padL - 6}" y="${(yy + 3).toFixed(1)}" text-anchor="end" fill="#64748b">${formatRu(v, 0)}</text>`);
  }
  parts.push(`<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#94a3b8" stroke-width="1"/>`);
  parts.push(`<line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#94a3b8" stroke-width="1"/>`);
  if (monthly.length > 0) {
    const pts = monthly.map((_m, i) => `${x(i).toFixed(1)},${y(values[i] ?? 0).toFixed(1)}`).join(" ");
    parts.push(`<polyline points="${pts}" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`);
    monthly.forEach((m, i) => {
      const cx = x(i);
      const cy = y(values[i] ?? 0);
      parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.2" fill="#0f766e"/>`);
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${H - 20}" text-anchor="middle" fill="#334155">${esc(String(m.label).slice(0, 3))}</text>`,
      );
      if (values[i]! > 0) {
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(cy - 8).toFixed(1)}" text-anchor="middle" fill="#0f172a" font-size="8">${formatRu(values[i]!, 0)}</text>`,
        );
      }
    });
  }
  parts.push(`<text x="${W / 2}" y="${H - 4}" text-anchor="middle" fill="#64748b" font-size="9">Месяц · суммарное потребление вентиляторов, нагрева и охлаждения</text>`);
  parts.push("</svg>");
  return parts.join("");
}

/** Схематический план этажа: помещения в виде плиток с номером, названием и площадью (условная раскладка). */
export function floorPlanSvg(floor: FloorRow, rooms: RoomRow[]): string {
  const cols = Math.max(1, Math.ceil(Math.sqrt(rooms.length)));
  const rows = Math.max(1, Math.ceil(rooms.length / cols));
  const cellW = 190;
  const cellH = 74;
  const pad = 18;
  const W = cols * cellW + pad * 2;
  const H = rows * cellH + pad * 2 + 22;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui,Arial,sans-serif">`);
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(`<text x="${pad}" y="15" font-size="12" font-weight="700" fill="#0f172a">План этажа ${esc(floor.name ?? String(floor.number))} — условная схема помещений</text>`);
  rooms.forEach((room, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * cellW;
    const y = pad + 22 + row * cellH;
    parts.push(`<rect x="${x + 3}" y="${y + 3}" width="${cellW - 8}" height="${cellH - 8}" rx="4" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>`);
    parts.push(`<text x="${x + 12}" y="${y + 22}" font-size="11" font-weight="700" fill="#0f172a">${esc(room.number)} · ${esc(room.name.slice(0, 16))}</text>`);
    parts.push(`<text x="${x + 12}" y="${y + 38}" font-size="10" fill="#475569">S = ${formatRu(room.areaM2, 1)} м² · H = ${formatRu(room.heightM, 1)} м</text>`);
    parts.push(`<text x="${x + 12}" y="${y + 54}" font-size="9" fill="#64748b">${esc(room.purpose)}</text>`);
  });
  parts.push("</svg>");
  return parts.join("");
}

/** Подложка плана этажа с марками размещённых помещений (номер и название) для отчёта и печати. */
export function floorPlanUnderlaySvg(floor: FloorRow, rooms: RoomRow[]): string {
  const W = floor.planWidthPx && floor.planWidthPx > 0 ? Math.round(floor.planWidthPx) : 1000;
  const H = floor.planHeightPx && floor.planHeightPx > 0 ? Math.round(floor.planHeightPx) : 700;
  const fontSize = Math.max(11, Math.min(34, Math.min(W, H) * 0.022));
  const strokeW = Math.max(2, Math.min(6, Math.min(W, H) * 0.003));
  const placed = rooms.filter((r) => r.floorId === floor.id && r.planPlacement);
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui,Arial,sans-serif">`,
  );
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  if (floor.planImage) {
    parts.push(
      `<image href="${esc(floor.planImage)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`,
    );
  }
  for (const room of placed) {
    const placement = room.planPlacement;
    if (!placement) continue;
    const vertices = placementVertices(placement);
    if (vertices.length < 3) continue;
    const check = checkRoomPlanArea(room, floor);
    const color = check?.mismatch ? "#b45309" : "#0f766e";
    const points = vertices.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    parts.push(`<polygon points="${points}" fill="none" stroke="${color}" stroke-width="${strokeW.toFixed(1)}"/>`);
    const centroid = placementCentroid(placement);
    if (!centroid) continue;
    const label = `${room.number} · ${room.name}`;
    const shown = Array.from(label).length > 34 ? `${Array.from(label).slice(0, 33).join("")}…` : label;
    const width = Array.from(shown).length * fontSize * 0.58 + fontSize * 0.8;
    const height = fontSize * 1.45;
    parts.push(
      `<rect x="${(centroid.x - width / 2).toFixed(1)}" y="${(centroid.y - height / 2).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="${(fontSize * 0.25).toFixed(1)}" fill="#ffffff" stroke="${color}" stroke-width="${Math.max(1, strokeW * 0.35).toFixed(1)}"/>`,
    );
    parts.push(
      `<text x="${centroid.x.toFixed(1)}" y="${(centroid.y + fontSize * 0.35).toFixed(1)}" font-size="${fontSize.toFixed(1)}" font-weight="700" text-anchor="middle" fill="#0f172a">${esc(shown)}</text>`,
    );
  }
  const equipment = (floor.planEquipment ?? []).filter(isValidPlanEquipment);
  const eqSize = Math.max(3, Math.min(12, Math.min(W, H) * 0.008));
  const eqStroke = Math.max(1, eqSize * 0.16);
  const eqFont = Math.max(7, Math.min(fontSize * 0.7, eqSize * 1.15));
  for (const item of equipment) {
    const x = Math.min(W, Math.max(0, item.x));
    const y = Math.min(H, Math.max(0, item.y));
    const color = item.kind === "valve" ? "#b45309" : item.kind === "equipment" ? "#6d28d9" : "#0f766e";
    if (item.kind === "grille") {
      const w = eqSize * 1.8;
      const h = eqSize * 1.1;
      parts.push(`<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="#ffffff" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
      parts.push(`<line x1="${(x - w / 6).toFixed(1)}" y1="${(y - h / 2).toFixed(1)}" x2="${(x - w / 6).toFixed(1)}" y2="${(y + h / 2).toFixed(1)}" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
      parts.push(`<line x1="${(x + w / 6).toFixed(1)}" y1="${(y - h / 2).toFixed(1)}" x2="${(x + w / 6).toFixed(1)}" y2="${(y + h / 2).toFixed(1)}" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
    } else if (item.kind === "diffuser") {
      parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${eqSize.toFixed(1)}" fill="#ffffff" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
      parts.push(`<line x1="${(x - eqSize).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x + eqSize).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
      parts.push(`<line x1="${x.toFixed(1)}" y1="${(y - eqSize).toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + eqSize).toFixed(1)}" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
    } else if (item.kind === "valve") {
      const w = eqSize * 1.2;
      const h = eqSize * 0.8;
      parts.push(`<polygon points="${(x - w).toFixed(1)},${(y - h).toFixed(1)} ${(x - w).toFixed(1)},${(y + h).toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}" fill="#ffffff" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
      parts.push(`<polygon points="${(x + w).toFixed(1)},${(y - h).toFixed(1)} ${(x + w).toFixed(1)},${(y + h).toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}" fill="#ffffff" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
    } else {
      const w = eqSize * 1.3;
      const h = eqSize * 0.9;
      parts.push(`<rect x="${(x - w).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${(w * 2).toFixed(1)}" height="${(h * 2).toFixed(1)}" fill="#ffffff" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
      parts.push(`<line x1="${(x - w).toFixed(1)}" y1="${(y - h).toFixed(1)}" x2="${(x + w).toFixed(1)}" y2="${(y + h).toFixed(1)}" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
      parts.push(`<line x1="${(x - w).toFixed(1)}" y1="${(y + h).toFixed(1)}" x2="${(x + w).toFixed(1)}" y2="${(y - h).toFixed(1)}" stroke="${color}" stroke-width="${eqStroke.toFixed(1)}"/>`);
    }
    const label = `${item.systemCode}${item.label ? ` · ${item.label}` : ""}`;
    const shown = Array.from(label).length > 28 ? `${Array.from(label).slice(0, 27).join("")}…` : label;
    parts.push(
      `<text x="${(x + eqSize * 1.2).toFixed(1)}" y="${(y - eqSize * 0.8).toFixed(1)}" font-size="${eqFont.toFixed(1)}" font-weight="600" fill="#0f172a" stroke="#ffffff" stroke-width="${Math.max(1, eqFont * 0.25).toFixed(1)}">${esc(shown)}</text>`,
    );
  }
  parts.push("</svg>");
  return parts.join("");
}
