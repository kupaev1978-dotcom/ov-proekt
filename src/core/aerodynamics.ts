/**
 * Аэродинамический расчёт участка воздуховода.
 * СИ: расход м³/с, размеры м, скорость м/с, потери Па, шероховатость м.
 */

import { CalcResult, CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

/** Кинематическая вязкость воздуха при 20 °C, м²/с. */
export const NU_AIR = 15.06e-6;

export interface DuctSectionInput {
  /** Расход, м³/с. */
  flowM3s: number;
  /** Длина участка, м. */
  lengthM: number;
  /** Круглый воздуховод: диаметр, м. */
  diameterM?: number;
  /** Прямоугольный воздуховод: стороны, м. */
  widthM?: number;
  heightM?: number;
  /** Шероховатость, м (сталь ≈ 0,0001 м). */
  roughnessM?: number;
  /** Сумма коэффициентов местных сопротивлений Σζ. */
  sumZeta?: number;
  /** Плотность воздуха, кг/м³. */
  rhoKgM3?: number;
  /** Вязкость, м²/с. */
  nuM2s?: number;
}

export interface DuctSectionResult {
  /** Площадь живого сечения, м². */
  areaM2: number;
  /** Скорость, м/с. */
  velocityMs: number;
  /** Эквивалентный диаметр, м. */
  equivalentDiameterM: number;
  /** Число Рейнольдса. */
  reynolds: number;
  /** Коэффициент трения λ. */
  lambda: number;
  /** Потери на трение, Па. */
  frictionPa: number;
  /** Потери в местных сопротивлениях, Па. */
  localPa: number;
  /** Суммарные потери, Па. */
  totalPa: number;
  /** Динамическое давление, Па. */
  dynamicPressurePa: number;
}

/** Коэффициент трения: формула Альтшуля. */
export function altshulLambda(re: number, roughnessM: number, diameterM: number): number {
  if (re <= 0 || diameterM <= 0) return 0;
  const relative = roughnessM / diameterM;
  return 0.11 * Math.pow(relative + 68 / re, 0.25);
}

/** Эквивалентный диаметр прямоугольного воздуховода. */
export function equivalentDiameterRect(widthM: number, heightM: number): number {
  return (2 * widthM * heightM) / (widthM + heightM);
}

/** Площадь круглого воздуховода. */
export function roundArea(diameterM: number): number {
  return (Math.PI * diameterM * diameterM) / 4;
}

/** Площадь прямоугольного воздуховода. */
export function rectArea(widthM: number, heightM: number): number {
  return widthM * heightM;
}

export function calcDuctSection(input: DuctSectionInput): CalcResult<DuctSectionResult> {
  if (!Number.isFinite(input.flowM3s) || input.flowM3s < 0) {
    return failure("BAD_FLOW", "Расход должен быть неотрицательным числом.", "Па");
  }
  if (!Number.isFinite(input.lengthM) || input.lengthM < 0) {
    return failure("BAD_LENGTH", "Длина участка должна быть неотрицательным числом.", "Па");
  }

  let area: number;
  let hydraulicDiameter: number;
  let shape: "round" | "rect";

  if (input.diameterM !== undefined) {
    if (!Number.isFinite(input.diameterM) || input.diameterM <= 0) {
      return failure("BAD_DIAMETER", "Диаметр должен быть положительным числом.", "Па");
    }
    area = roundArea(input.diameterM);
    hydraulicDiameter = input.diameterM;
    shape = "round";
  } else if (input.widthM !== undefined && input.heightM !== undefined) {
    if (input.widthM <= 0 || input.heightM <= 0) {
      return failure("BAD_SIZE", "Стороны прямоугольного воздуховода должны быть положительными.", "Па");
    }
    area = rectArea(input.widthM, input.heightM);
    hydraulicDiameter = equivalentDiameterRect(input.widthM, input.heightM);
    shape = "rect";
  } else {
    return failure("BAD_GEOMETRY", "Не заданы размеры воздуховода (диаметр или ширина и высота).", "Па");
  }

  const rho = input.rhoKgM3 ?? 1.2;
  const nu = input.nuM2s ?? NU_AIR;
  const roughness = input.roughnessM ?? 0.0001;
  const sumZeta = input.sumZeta ?? 0;

  const velocity = input.flowM3s / area;
  const re = (velocity * hydraulicDiameter) / nu;
  const lambda = altshulLambda(re, roughness, hydraulicDiameter);
  const dynamic = (rho * velocity * velocity) / 2;
  const friction = lambda * (input.lengthM / hydraulicDiameter) * dynamic;
  const local = sumZeta * dynamic;
  const total = friction + local;

  const steps: CalcStep[] = [
    {
      formula: shape === "round" ? "A = π·d²/4" : "A = a·b",
      substitution: shape === "round" ? `d = ${formatRu(input.diameterM!, 3)} м` : `a = ${formatRu(input.widthM!, 3)}; b = ${formatRu(input.heightM!, 3)} м`,
      result: formatRu(area, 4),
      unit: "м²",
    },
    {
      formula: "v = L / A",
      substitution: `${formatRu(input.flowM3s, 4)} / ${formatRu(area, 4)}`,
      result: formatRu(velocity, 2),
      unit: "м/с",
    },
    {
      formula: "d_экв = 2·a·b/(a + b)",
      substitution: shape === "rect" ? `2·${formatRu(input.widthM!, 3)}·${formatRu(input.heightM!, 3)}/(${formatRu(input.widthM!, 3)} + ${formatRu(input.heightM!, 3)})` : "круглый",
      result: formatRu(hydraulicDiameter, 3),
      unit: "м",
    },
    {
      formula: "Re = v·d_экв/ν",
      substitution: `${formatRu(velocity, 2)} · ${formatRu(hydraulicDiameter, 3)} / ${formatRu(nu, 8)}`,
      result: formatRu(re, 0),
      unit: "—",
    },
    {
      formula: "λ = 0,11·(k/d + 68/Re)^0,25",
      substitution: `k = ${formatRu(roughness * 1000, 3)} мм; d = ${formatRu(hydraulicDiameter, 3)} м`,
      result: formatRu(lambda, 4),
      unit: "—",
    },
    {
      formula: "Δp_тр = λ·(l/d)·(ρ·v²/2)",
      substitution: `${formatRu(lambda, 4)} · (${formatRu(input.lengthM, 1)}/${formatRu(hydraulicDiameter, 3)}) · ${formatRu(dynamic, 2)}`,
      result: formatRu(friction, 2),
      unit: "Па",
    },
    {
      formula: "Δp_м = Σζ·(ρ·v²/2)",
      substitution: `${formatRu(sumZeta, 2)} · ${formatRu(dynamic, 2)}`,
      result: formatRu(local, 2),
      unit: "Па",
    },
    {
      formula: "Δp = Δp_тр + Δp_м",
      substitution: `${formatRu(friction, 2)} + ${formatRu(local, 2)}`,
      result: formatRu(total, 2),
      unit: "Па",
    },
  ];

  return success<DuctSectionResult>(
    {
      areaM2: area,
      velocityMs: velocity,
      equivalentDiameterM: hydraulicDiameter,
      reynolds: re,
      lambda,
      frictionPa: friction,
      localPa: local,
      totalPa: total,
      dynamicPressurePa: dynamic,
    },
    "Па",
    steps,
    {
      applicability: [
        "Формула Альтшуля применима для турбулентного режима Re > 2320.",
        "Шероховатость по умолчанию 0,1 мм — для стальных воздуховодов; уточнить по материалу.",
      ],
      warnings:
        re < 2320
          ? [{ code: "LAMINAR", message: "Re < 2320 — режим ламинарный, формула Альтшуля неприменима." }]
          : [],
    },
  );
}
