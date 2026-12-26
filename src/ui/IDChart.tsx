import { useMemo } from "react";
import type { AirPoint } from "../core/id";
import { enthalpyKJkg, humidityRatioFromRH, temperatureFromEnthalpy } from "../core/id";

export interface IDChartPoint {
  key: string;
  label: string;
  state: AirPoint;
  kind: "outdoor" | "indoor" | "supply" | "stage";
}

interface Props {
  points: IDChartPoint[];
  pressurePa?: number;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
}

const W = 360;
const H = 390;
const PAD_L = 40;
const PAD_R = 12;
const PAD_T = 14;
const PAD_B = 32;
const PW = W - PAD_L - PAD_R;
const PH = H - PAD_T - PAD_B;

const PHI_VALUES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

const KIND_COLOR: Record<IDChartPoint["kind"], string> = {
  outdoor: "#2563eb",
  stage: "#64748b",
  supply: "#0f766e",
  indoor: "#d97706",
};

interface Bounds {
  tMin: number;
  tMax: number;
  dMax: number;
}

function computeBounds(points: IDChartPoint[]): Bounds {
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

function clampD(dGkg: number, dMax: number): number {
  return Math.min(dMax, Math.max(0, dGkg));
}

export default function IDChart({ points, pressurePa = 101325, selectedKey, onSelect }: Props) {
  const b = computeBounds(points);
  const x = (dGkg: number) => PAD_L + (dGkg / b.dMax) * PW;
  const y = (t: number) => PAD_T + ((b.tMax - t) / (b.tMax - b.tMin)) * PH;

  const phiPaths = useMemo(() => {
    return PHI_VALUES.map((phi) => {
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
      return { phi, path };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b.tMin, b.tMax, b.dMax, pressurePa]);

  const hPaths = useMemo(() => {
    const result: { h: number; path: string }[] = [];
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
      if (path !== "") result.push({ h, path });
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b.tMin, b.tMax, b.dMax]);

  const chain = points.filter((p) => p.kind !== "indoor");
  const indoor = points.find((p) => p.kind === "indoor") ?? null;
  const last = chain.length > 0 ? chain[chain.length - 1] : null;

  const chainPath = chain
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${x(clampD(p.state.dKgKg * 1000, b.dMax)).toFixed(1)},${y(p.state.tC).toFixed(1)}`,
    )
    .join(" ");

  const tTicks: number[] = [];
  const tStep = b.tMax - b.tMin > 80 ? 20 : 10;
  for (let t = Math.ceil(b.tMin / tStep) * tStep; t <= b.tMax; t += tStep) tTicks.push(t);
  const dStep = b.dMax > 20 ? 5 : 2;
  const dTicks: number[] = [];
  for (let d = 0; d <= b.dMax; d += dStep) dTicks.push(d);

  return (
    <svg
      className="id-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="i-d диаграмма влажного воздуха с точками процесса"
      onClick={() => onSelect(null)}
    >
      <rect x={0} y={0} width={W} height={H} fill="var(--card)" />
      <rect x={PAD_L} y={PAD_T} width={PW} height={PH} fill="none" stroke="var(--border)" />

      {/* Сетка по температуре */}
      {tTicks.map((t) => (
        <g key={`t${t}`}>
          <line x1={PAD_L} y1={y(t)} x2={PAD_L + PW} y2={y(t)} stroke="var(--border)" strokeWidth={0.5} />
          <text x={PAD_L - 4} y={y(t) + 3} fontSize={8} textAnchor="end" fill="var(--muted)">
            {t}
          </text>
        </g>
      ))}
      {/* Сетка по влагосодержанию */}
      {dTicks.map((d) => (
        <g key={`d${d}`}>
          <line x1={x(d)} y1={PAD_T} x2={x(d)} y2={PAD_T + PH} stroke="var(--border)" strokeWidth={0.5} />
          <text x={x(d)} y={PAD_T + PH + 11} fontSize={8} textAnchor="middle" fill="var(--muted)">
            {d}
          </text>
        </g>
      ))}

      {/* Линии энтальпии */}
      {hPaths.map((h) => (
        <path key={`h${h.h}`} d={h.path} fill="none" stroke="var(--border)" strokeWidth={0.6} strokeDasharray="4 3" />
      ))}

      {/* Кривые относительной влажности */}
      {phiPaths.map((p) => (
        <path
          key={`phi${p.phi}`}
          d={p.path}
          fill="none"
          stroke={p.phi === 1 ? "var(--muted)" : "var(--border)"}
          strokeWidth={p.phi === 1 ? 1 : 0.6}
        />
      ))}

      {/* Подписи осей */}
      <text x={PAD_L + PW} y={PAD_T + PH + 24} fontSize={9} textAnchor="end" fill="var(--muted)">
        d, г/кг
      </text>
      <text x={6} y={PAD_T + 10} fontSize={9} fill="var(--muted)">
        t, °C
      </text>

      {/* Линия процесса */}
      {chain.length > 1 && <path d={chainPath} fill="none" stroke="var(--accent)" strokeWidth={1.8} strokeLinejoin="round" />}
      {last && indoor && (
        <line
          x1={x(clampD(last.state.dKgKg * 1000, b.dMax))}
          y1={y(last.state.tC)}
          x2={x(clampD(indoor.state.dKgKg * 1000, b.dMax))}
          y2={y(indoor.state.tC)}
          stroke="var(--muted)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      )}

      {/* Точки */}
      {[...chain, ...(indoor ? [indoor] : [])].map((p) => {
        const cx = x(clampD(p.state.dKgKg * 1000, b.dMax));
        const cy = y(p.state.tC);
        const selected = p.key === selectedKey;
        return (
          <g
            key={p.key}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(selected ? null : p.key);
            }}
            style={{ cursor: "pointer" }}
          >
            <circle cx={cx} cy={cy} r={selected ? 7 : 4.5} fill={KIND_COLOR[p.kind]} stroke={selected ? "var(--text)" : "none"} strokeWidth={1.5} />
            <text x={cx + 7} y={cy - 5} fontSize={9} fill="var(--text)">
              {p.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
