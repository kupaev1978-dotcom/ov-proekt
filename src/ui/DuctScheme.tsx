import type { DuctSectionData, SectionResult } from "../core/ductNetwork";
import { formatRu } from "../core/units";

interface Props {
  sections: DuctSectionData[];
  results: SectionResult[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}

const NODE_W = 136;
const NODE_H = 52;
const GAP_X = 34;
const GAP_Y = 12;
const PAD = 12;

interface LayoutNode {
  id: string;
  x: number;
  y: number;
  depth: number;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function buildLayout(sections: DuctSectionData[]): { nodes: LayoutNode[]; width: number; height: number } {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const s of sections) {
    if (s.parentId && byId.has(s.parentId)) {
      const arr = children.get(s.parentId) ?? [];
      arr.push(s.id);
      children.set(s.parentId, arr);
    } else {
      roots.push(s.id);
    }
  }

  const nodes: LayoutNode[] = [];
  const placed = new Set<string>();
  let cursor = PAD;

  const place = (id: string, depth: number): number => {
    if (placed.has(id)) return cursor;
    placed.add(id);
    const kids = (children.get(id) ?? []).filter((k) => !placed.has(k));
    let top: number;
    if (kids.length === 0) {
      top = cursor;
      cursor += NODE_H + GAP_Y;
    } else {
      const centers = kids.map((k) => place(k, depth + 1) + NODE_H / 2);
      top = (Math.min(...centers) + Math.max(...centers)) / 2 - NODE_H / 2;
    }
    nodes.push({ id, x: PAD + depth * (NODE_W + GAP_X), y: top, depth });
    return top;
  };

  for (const r of roots) {
    place(r, 0);
    cursor += 6;
  }

  const maxDepth = nodes.reduce((m, n) => Math.max(m, n.depth), 0);
  const width = PAD * 2 + (maxDepth + 1) * NODE_W + maxDepth * GAP_X;
  const height = Math.max(cursor + PAD, 90);
  return { nodes, width: Math.max(width, 240), height };
}

export default function DuctScheme({ sections, results, selectedId, onSelect }: Props) {
  if (sections.length === 0) return null;
  const { nodes, width, height } = buildLayout(sections);
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const resultById = new Map(results.map((r) => [r.section.id, r]));

  return (
    <div className="duct-scheme-wrap">
      <svg
        className="duct-scheme"
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        role="img"
        aria-label="Схема сети воздуховодов"
      >
        {/* Связи */}
        {sections.map((s) => {
          if (!s.parentId) return null;
          const child = nodeById.get(s.id);
          const parent = nodeById.get(s.parentId);
          if (!child || !parent) return null;
          const x1 = parent.x + NODE_W;
          const y1 = parent.y + NODE_H / 2;
          const x2 = child.x;
          const y2 = child.y + NODE_H / 2;
          const mx = x1 + (x2 - x1) / 2;
          return (
            <path
              key={`edge-${s.id}`}
              d={`M ${x1} ${y1} L ${mx} ${y1} L ${mx} ${y2} L ${x2} ${y2}`}
              fill="none"
              stroke="var(--muted)"
              strokeWidth={1.2}
            />
          );
        })}

        {/* Узлы */}
        {nodes.map((n) => {
          const s = sectionById.get(n.id);
          if (!s) return null;
          const r = resultById.get(n.id);
          const selected = selectedId === n.id;
          const isRoot = !s.parentId;
          return (
            <g
              key={`node-${n.id}`}
              transform={`translate(${n.x},${n.y})`}
              onClick={() => onSelect?.(n.id)}
              style={{ cursor: onSelect ? "pointer" : "default" }}
            >
              <title>
                {s.name}: {formatRu(s.flowM3h, 0)} м³/ч, {s.lengthM} м
                {r ? `, ${r.sizeLabel}, ${formatRu(r.velocityMs, 2)} м/с, ${formatRu(r.totalPa, 1)} Па` : ""}
              </title>
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={8}
                fill="var(--card)"
                stroke={selected ? "var(--accent)" : isRoot ? "var(--accent)" : "var(--border)"}
                strokeWidth={selected ? 2.2 : 1.2}
              />
              <text x={8} y={14} fontSize={9} fontWeight={600} fill="var(--text)">
                {truncate(s.name, 23)}
              </text>
              <text x={8} y={27} fontSize={8} fill="var(--muted)">
                {formatRu(s.flowM3h, 0)} м³/ч · {s.lengthM} м
              </text>
              <text x={8} y={40} fontSize={8} fill={r && !r.velocityOk ? "var(--danger)" : "var(--muted)"}>
                {r ? `${r.sizeLabel} · ${formatRu(r.velocityMs, 1)} м/с` : "—"}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
