import type { SmokeResult } from "../core/smoke";
import { formatRu } from "../core/units";
import type { SmokeScenario } from "../norms/smoke";
import { SMOKE_SCENARIO_LABELS } from "../norms/smoke";

interface Props {
  scenario: SmokeScenario;
  result: SmokeResult;
}

export default function SmokeScheme({ scenario, result }: Props) {
  const fanLabel =
    result.fanTempC <= 400 ? "F400 / F600" : result.fanTempC <= 600 ? "F600" : "спец. исполнение";
  const scenLabel =
    scenario === "corridor"
      ? "Коридор"
      : scenario === "parking"
        ? "Паркинг"
        : scenario === "atrium"
          ? "Атриум"
          : scenario === "mgn"
            ? "Зона МГН"
            : scenario === "multi"
              ? "Многоочаговый пожар"
              : "Помещение";

  return (
    <div className="smoke-scheme-wrap">
      <svg viewBox="0 0 380 240" className="id-chart" role="img" aria-label="Схема системы дымоудаления">
        <defs>
          <marker id="smoke-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="currentColor" />
          </marker>
        </defs>

        {/* Помещение / коридор */}
        <rect x={12} y={130} width={140} height={92} rx={6} fill="var(--card)" stroke="var(--border)" strokeWidth={1.4} />
        <rect x={14} y={132} width={136} height={30} fill="var(--border)" opacity={0.55} />
        <text x={20} y={150} fontSize={9} fill="var(--text)">
          Дымовой слой: {formatRu(result.smokeTempC, 0)} °C
        </text>
        <text x={20} y={178} fontSize={9} fill="var(--muted)">
          {scenLabel}
        </text>
        <text x={20} y={192} fontSize={9} fill="var(--muted)">
          G = {formatRu(result.massFlowKgS, 2)} кг/с
        </text>
        <text x={20} y={206} fontSize={9} fill="var(--muted)">
          L = {formatRu(result.volumeFlowM3h, 0)} м³/ч
        </text>
        {/* Очаг */}
        <path d="M 120 218 L 112 202 L 118 206 L 110 188 L 124 196 L 120 180 L 132 202 L 126 200 Z" fill="#d97706" opacity={0.85} />

        {/* Клапан */}
        <path
          d="M 82 130 L 82 108 L 168 108"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          markerEnd="url(#smoke-arrow)"
        />
        <rect x={62} y={96} width={60} height={24} rx={4} fill="var(--card)" stroke="var(--accent)" strokeWidth={1.4} />
        <text x={68} y={105} fontSize={8} fill="var(--text)">
          Клапан {result.valveCount} шт.
        </text>
        <text x={68} y={115} fontSize={8} fill="var(--muted)">
          v = {formatRu(result.valveVelocityMs, 1)} м/с
        </text>

        {/* Шахта */}
        <rect x={168} y={58} width={34} height={140} rx={4} fill="var(--head-bg)" stroke="var(--accent)" strokeWidth={1.6} />
        <text x={176} y={140} fontSize={8} fill="var(--muted)">
          Шахта
        </text>
        <text x={176} y={152} fontSize={8} fill="var(--muted)">
          {formatRu(result.shaftAreaM2, 2)} м²
        </text>

        {/* Вентилятор */}
        <circle cx={185} cy={38} r={18} fill="var(--card)" stroke="var(--accent)" strokeWidth={1.6} />
        <text x={185} y={36} fontSize={9} textAnchor="middle" fill="var(--text)">
          ДУ
        </text>
        <text x={185} y={46} fontSize={7} textAnchor="middle" fill="var(--muted)">
          {fanLabel}
        </text>
        <path
          d="M 203 30 L 250 16"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          markerEnd="url(#smoke-arrow)"
        />
        <text x={214} y={38} fontSize={8} fill="var(--muted)">
          Выброс
        </text>
        <text x={218} y={52} fontSize={8} fill="var(--muted)">
          L_в = {formatRu(result.fanVolumeFlowM3h, 0)} м³/ч
        </text>
        <text x={218} y={64} fontSize={8} fill="var(--muted)">
          T_в = {formatRu(result.fanTempC, 0)} °C
        </text>

        {/* Компенсация */}
        <path
          d="M 20 234 L 120 234 L 120 224"
          fill="none"
          stroke="#0f766e"
          strokeWidth={1.6}
          markerEnd="url(#smoke-arrow)"
        />
        <text x={24} y={228} fontSize={8} fill="var(--accent)">
          Компенсация: {formatRu(result.compensationM3h, 0)} м³/ч ({formatRu(result.compensationRatio * 100, 0)} %)
        </text>

        {/* Подписи справа */}
        <text x={238} y={150} fontSize={8} fill="var(--muted)">
          Сценарий: {SMOKE_SCENARIO_LABELS[scenario].split(" ")[0]}
        </text>
        <text x={238} y={164} fontSize={8} fill="var(--muted)">
          ρ = {formatRu(result.densityKgM3, 2)} кг/м³
        </text>
        <text x={238} y={178} fontSize={8} fill="var(--muted)">
          p_тр = {formatRu(result.requiredPressurePa, 0)} Па
        </text>

        {/* Расчётная схема подписи */}
        <text x={12} y={14} fontSize={9} fill="var(--muted)">
          Схема дымоудаления (принципиальная), СП 7.13130.2013
        </text>
      </svg>
    </div>
  );
}
