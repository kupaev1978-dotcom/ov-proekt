import type { PressurizationResult } from "../core/pressurization";
import { formatRu } from "../core/units";
import { PRESSURE_OBJECT_LABELS, type PressureObjectType } from "../norms/pressurization";

interface Props {
  objectType: PressureObjectType;
  result: PressurizationResult;
}

export default function PressurizationScheme({ objectType, result }: Props) {
  const label = PRESSURE_OBJECT_LABELS[objectType];
  const short =
    objectType === "stairwell"
      ? "ЛК Н1/Н2"
      : objectType === "liftShaft"
        ? "Шахта лифта"
        : objectType === "airlock"
          ? "Тамбур-шлюз"
          : objectType === "mgnSafety"
            ? "Зона МГН"
            : objectType === "liftHall"
              ? "Лифтовой холл"
              : "Переходная зона";

  return (
    <div className="smoke-scheme-wrap">
      <svg viewBox="0 0 380 230" className="id-chart" role="img" aria-label="Схема системы подпора воздуха">
        <defs>
          <marker id="press-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="currentColor" />
          </marker>
        </defs>

        {/* Вентилятор */}
        <circle cx={44} cy={42} r={18} fill="var(--card)" stroke="var(--accent)" strokeWidth={1.6} />
        <text x={44} y={40} fontSize={9} textAnchor="middle" fill="var(--text)">
          ПД
        </text>
        <text x={44} y={50} fontSize={7} textAnchor="middle" fill="var(--muted)">
          подпор
        </text>
        <text x={70} y={22} fontSize={8} fill="var(--muted)">
          L = {formatRu(result.requiredFlowM3h, 0)} м³/ч
        </text>
        <text x={70} y={34} fontSize={8} fill="var(--muted)">
          p = {formatRu(result.requiredPressurePa, 0)} Па
        </text>

        {/* Воздуховод в защищаемый объём */}
        <path
          d="M 62 42 L 112 42 L 112 70"
          fill="none"
          stroke="var(--accent)"
          strokeWidth={1.8}
          markerEnd="url(#press-arrow)"
        />

        {/* Защищаемый объект */}
        <rect x={90} y={72} width={160} height={118} rx={8} fill="var(--head-bg)" stroke="var(--accent)" strokeWidth={1.6} />
        <text x={170} y={92} fontSize={10} textAnchor="middle" fill="var(--text)">
          {short}
        </text>
        <text x={170} y={108} fontSize={9} textAnchor="middle" fill="var(--muted)">
          ΔP = {formatRu(result.targetPressurePa, 0)} Па
        </text>
        <text x={170} y={122} fontSize={8} textAnchor="middle" fill="var(--muted)">
          верхняя зона: {formatRu(result.maxEstimatedPressurePa, 0)} Па
        </text>
        <text x={170} y={138} fontSize={8} textAnchor="middle" fill="var(--muted)">
          ρ = {formatRu(result.densityKgM3, 2)} кг/м³
        </text>
        <text x={170} y={152} fontSize={8} textAnchor="middle" fill="var(--muted)">
          тепловой напор: {formatRu(result.stackEffectPa, 1)} Па
        </text>

        {/* Открытая дверь */}
        <path d="M 150 190 L 150 214" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#press-arrow)" />
        <text x={158} y={206} fontSize={8} fill="var(--muted)">
          Открытая дверь: v = {formatRu(result.openDoorVelocityMs, 2)} м/с
        </text>
        <text x={158} y={218} fontSize={8} fill="var(--muted)">
          L = {formatRu(result.openDoorFlowM3h, 0)} м³/ч
        </text>

        {/* Неплотности */}
        <path d="M 90 160 L 74 160" fill="none" stroke="currentColor" strokeWidth={1.2} markerEnd="url(#press-arrow)" />
        <text x={14} y={150} fontSize={8} fill="var(--muted)">
          Неплотности:
        </text>
        <text x={14} y={162} fontSize={8} fill="var(--muted)">
          {formatRu(result.leakageFlowM3h, 0)} м³/ч
        </text>

        {/* КИД */}
        <path d="M 250 120 L 286 120" fill="none" stroke="currentColor" strokeWidth={1.4} markerEnd="url(#press-arrow)" />
        <rect x={286} y={106} width={70} height={30} rx={5} fill="var(--card)" stroke="var(--border)" strokeWidth={1.2} />
        <text x={292} y={118} fontSize={8} fill="var(--text)">
          КИД
        </text>
        <text x={292} y={129} fontSize={8} fill="var(--muted)">
          ≥ {formatRu(result.reliefRequiredM3h, 0)} м³/ч
        </text>

        {/* Усилие на дверь */}
        <text x={14} y={30} fontSize={8} fill="var(--muted)">
          Усилие открывания двери:
        </text>
        <text x={14} y={42} fontSize={8} fill={result.doorForceOk ? "var(--muted)" : "var(--danger)"}>
          {formatRu(result.doorForceN, 1)} Н (предел {formatRu(result.doorForceLimitN, 0)} Н)
        </text>

        <text x={14} y={222} fontSize={8} fill="var(--muted)">
          {label} · СП 7.13130.2013 (с изм. № 1–3), пп. 7.15–7.16
        </text>
      </svg>
    </div>
  );
}
