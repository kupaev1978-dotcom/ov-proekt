/**
 * Графические материалы отчёта (фаза 11): акустический спектр и схема плана этажа
 * в виде SVG-строки — используются и в печатном отчёте, и для вставки в Word.
 */

import type { AcousticResult } from "../core/acoustics";
import type { FloorRow, RoomRow } from "../db/db";
import { formatRu } from "../core/units";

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
