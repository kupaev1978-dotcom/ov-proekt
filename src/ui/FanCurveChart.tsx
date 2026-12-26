import type { FanSelectionCandidateResult } from "../core/equipmentSelection";
import { fanPressureAt, sortedCurve, systemPressureAt } from "../core/equipmentSelection";
import { formatRu } from "../core/units";

interface Props {
  result: FanSelectionCandidateResult;
  requiredFlowM3h: number;
  requiredPressurePa: number;
  systemPressurePa: number;
}

const W = 360;
const H = 270;
const PAD_L = 44;
const PAD_R = 14;
const PAD_T = 14;
const PAD_B = 34;
const PW = W - PAD_L - PAD_R;
const PH = H - PAD_T - PAD_B;

export default function FanCurveChart({ result, requiredFlowM3h, requiredPressurePa, systemPressurePa }: Props) {
  const curve = sortedCurve(result.fan.curve);
  if (curve.length < 2) return null;

  const qMaxCurve = Math.max(...curve.map((p) => p.qM3h));
  const pMaxCurve = Math.max(...curve.map((p) => p.pPa));
  const qMax = Math.max(qMaxCurve, requiredFlowM3h, result.workingQ_M3h ?? 0) * 1.05;
  const pMax = Math.max(pMaxCurve, requiredPressurePa, result.workingP_Pa ?? 0) * 1.08;
  const x = (q: number) => PAD_L + (q / qMax) * PW;
  const y = (p: number) => PAD_T + PH - Math.min(1, Math.max(0, p / pMax)) * PH;

  const fanPath = curve
    .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.qM3h).toFixed(1)},${y(p.pPa).toFixed(1)}`)
    .join(" ");

  let sysPath = "";
  for (let i = 0; i <= 60; i++) {
    const q = (qMax * i) / 60;
    const p = systemPressureAt(q, requiredFlowM3h, systemPressurePa);
    if (p > pMax * 1.25) break;
    sysPath += `${i === 0 ? "M" : "L"}${x(q).toFixed(1)},${y(p).toFixed(1)} `;
  }

  const qTicks = 5;
  const pTicks = 5;

  return (
    <div className="chart-box">
      <svg viewBox={`0 0 ${W} ${H}`} className="id-chart" role="img" aria-label="Характеристика вентилятора и рабочая точка">
        <rect x={0} y={0} width={W} height={H} fill="var(--card)" />
        <rect x={PAD_L} y={PAD_T} width={PW} height={PH} fill="none" stroke="var(--border)" />
        {Array.from({ length: qTicks + 1 }, (_, i) => (qMax * i) / qTicks).map((q, i) => (
          <g key={`q${i}`}>
            <line x1={x(q)} y1={PAD_T} x2={x(q)} y2={PAD_T + PH} stroke="var(--border)" strokeWidth={0.5} />
            <text x={x(q)} y={PAD_T + PH + 12} fontSize={8} textAnchor="middle" fill="var(--muted)">
              {formatRu(q, 0)}
            </text>
          </g>
        ))}
        {Array.from({ length: pTicks + 1 }, (_, i) => (pMax * i) / pTicks).map((p, i) => (
          <g key={`p${i}`}>
            <line x1={PAD_L} y1={y(p)} x2={PAD_L + PW} y2={y(p)} stroke="var(--border)" strokeWidth={0.5} />
            <text x={PAD_L - 4} y={y(p) + 3} fontSize={8} textAnchor="end" fill="var(--muted)">
              {formatRu(p, 0)}
            </text>
          </g>
        ))}

        <path d={fanPath} fill="none" stroke="var(--accent)" strokeWidth={2} />
        <path d={sysPath} fill="none" stroke="#d97706" strokeWidth={1.4} strokeDasharray="5 3" />

        {/* Расчётная точка требуемого режима */}
        {requiredPressurePa > 0 && requiredFlowM3h > 0 && (
          <g>
            <line x1={x(requiredFlowM3h)} y1={y(requiredPressurePa) - 5} x2={x(requiredFlowM3h)} y2={y(requiredPressurePa) + 5} stroke="var(--muted)" strokeWidth={1.2} />
            <line x1={x(requiredFlowM3h) - 5} y1={y(requiredPressurePa)} x2={x(requiredFlowM3h) + 5} y2={y(requiredPressurePa)} stroke="var(--muted)" strokeWidth={1.2} />
            <text x={x(requiredFlowM3h) + 7} y={y(requiredPressurePa) - 5} fontSize={8} fill="var(--muted)">
              треб.
            </text>
          </g>
        )}

        {/* Рабочая точка */}
        {result.workingQ_M3h !== null && result.workingP_Pa !== null && (
          <g>
            <circle cx={x(result.workingQ_M3h)} cy={y(result.workingP_Pa)} r={5} fill="#2563eb" />
            <text x={x(result.workingQ_M3h) + 7} y={y(result.workingP_Pa) - 6} fontSize={9} fill="var(--text)">
              РТ: {formatRu(result.workingQ_M3h, 0)} м³/ч; {formatRu(result.workingP_Pa, 0)} Па
            </text>
          </g>
        )}

        <text x={PAD_L + PW} y={H - 4} fontSize={9} textAnchor="end" fill="var(--muted)">
          Q, м³/ч
        </text>
        <text x={6} y={PAD_T + 10} fontSize={9} fill="var(--muted)">
          p, Па
        </text>
      </svg>
      <p className="muted small">
        Сплошная линия — характеристика вентилятора по точкам каталога; штриховая — характеристика сети
        p = p_сист·(Q/Q_расч)²; синяя точка — рабочая точка; крестик — требуемый режим
        {requiredFlowM3h > 0 ? ` (${formatRu(requiredFlowM3h, 0)} м³/ч; ${formatRu(requiredPressurePa, 0)} Па)` : ""}.
        {fanPressureAt(result.fan.curve, requiredFlowM3h) === null && " Расчётный расход вне кривой."}
      </p>
    </div>
  );
}
