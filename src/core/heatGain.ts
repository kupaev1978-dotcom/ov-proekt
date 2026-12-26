/**
 * Теплопоступления и влагопоступления помещения (тёплый период).
 * СИ: мощность Вт, влага кг/с.
 *
 * Люди:         Q = n · q_чел
 * Освещение:    Q = P_уст · k_осв
 * Оборудование: Q = P_уст · k_исп · k_одн
 * Солнце:       Q = Σ q_солн · A_ост · k_зат
 */

import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export interface PeopleGainInput {
  count: number;
  /** Явная теплота от человека, Вт. */
  qSensiblePerPersonW: number;
  /** Полная теплота от человека, Вт. */
  qTotalPerPersonW: number;
  /** Влаговыделения от человека, г/ч. */
  moistureGPerH?: number;
}

export interface SolarElementInput {
  /** Площадь остекления, м². */
  areaM2: number;
  /** Удельные поступления от солнечной радиации, Вт/м². */
  qWm2: number;
  /** Коэффициент затенения, доля 0…1. */
  shading?: number;
}

export interface GainsInput {
  people?: PeopleGainInput;
  lighting?: { powerW: number; coef?: number };
  equipment?: { powerW: number; coef?: number; usage?: number };
  solar?: SolarElementInput[];
  /** Прочие влаговыделения, г/ч. */
  otherMoistureGPerH?: number;
}

export interface GainsResult {
  peopleSensibleW: number;
  peopleTotalW: number;
  lightingW: number;
  equipmentW: number;
  solarW: number;
  totalSensibleW: number;
  totalFullW: number;
  moistureKgS: number;
}

function nonNegative(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) return 0;
  return value;
}

export function calcGains(input: GainsInput): CalcResult<GainsResult> {
  const warnings: { code: string; message: string }[] = [];
  const steps: CalcStep[] = [];

  // Люди.
  const peopleCount = nonNegative(input.people?.count);
  const qSensPer = nonNegative(input.people?.qSensiblePerPersonW);
  const qTotPer = nonNegative(input.people?.qTotalPerPersonW);
  const moistPer = nonNegative(input.people?.moistureGPerH);
  const peopleSensible = peopleCount * qSensPer;
  const peopleTotal = peopleCount * qTotPer;
  const peopleMoistureGPerH = peopleCount * moistPer;
  if (peopleCount > 0) {
    steps.push({
      formula: "Q_люди = n_чел · q_чел",
      substitution: `${formatRu(peopleCount, 0)} чел · ${formatRu(qSensPer, 0)} Вт (явн.) / ${formatRu(qTotPer, 0)} Вт (полн.)`,
      result: `${formatRu(peopleSensible, 0)} / ${formatRu(peopleTotal, 0)}`,
      unit: "Вт",
      note: "явная / полная теплота",
    });
  }

  // Освещение.
  const lightPower = nonNegative(input.lighting?.powerW);
  const lightCoefRaw = input.lighting?.coef;
  if (lightCoefRaw !== undefined && (!Number.isFinite(lightCoefRaw) || lightCoefRaw < 0 || lightCoefRaw > 1)) {
    warnings.push({ code: "BAD_LIGHT_COEF", message: "Коэффициент освещения вне 0…1 — принят 0,7." });
  }
  const lightCoef = lightCoefRaw !== undefined && Number.isFinite(lightCoefRaw) && lightCoefRaw >= 0 && lightCoefRaw <= 1 ? lightCoefRaw : 0.7;
  const lightingW = lightPower * lightCoef;
  if (lightPower > 0) {
    steps.push({
      formula: "Q_осв = P_уст · k_осв",
      substitution: `${formatRu(lightPower, 0)} Вт · ${formatRu(lightCoef, 2)}`,
      result: formatRu(lightingW, 0),
      unit: "Вт",
    });
  }

  // Оборудование.
  const equipPower = nonNegative(input.equipment?.powerW);
  const equipCoefRaw = input.equipment?.coef;
  const equipCoef = equipCoefRaw !== undefined && Number.isFinite(equipCoefRaw) && equipCoefRaw >= 0 && equipCoefRaw <= 1 ? equipCoefRaw : 0.8;
  const equipUsageRaw = input.equipment?.usage;
  const equipUsage = equipUsageRaw !== undefined && Number.isFinite(equipUsageRaw) && equipUsageRaw >= 0 && equipUsageRaw <= 1 ? equipUsageRaw : 0.5;
  if (equipCoefRaw !== undefined && (!Number.isFinite(equipCoefRaw) || equipCoefRaw < 0 || equipCoefRaw > 1)) {
    warnings.push({ code: "BAD_EQUIP_COEF", message: "Коэффициент оборудования вне 0…1 — принят 0,8." });
  }
  if (equipUsageRaw !== undefined && (!Number.isFinite(equipUsageRaw) || equipUsageRaw < 0 || equipUsageRaw > 1)) {
    warnings.push({ code: "BAD_EQUIP_USAGE", message: "Коэффициент одновременности вне 0…1 — принят 0,5." });
  }
  const equipmentW = equipPower * equipCoef * equipUsage;
  if (equipPower > 0) {
    steps.push({
      formula: "Q_об = P_уст · k_исп · k_одн",
      substitution: `${formatRu(equipPower, 0)} Вт · ${formatRu(equipCoef, 2)} · ${formatRu(equipUsage, 2)}`,
      result: formatRu(equipmentW, 0),
      unit: "Вт",
    });
  }

  // Солнечная радиация через остекление.
  let solarW = 0;
  const solarList = input.solar ?? [];
  for (const s of solarList) {
    const area = nonNegative(s.areaM2);
    const q = nonNegative(s.qWm2);
    const shadeRaw = s.shading;
    const shade = shadeRaw !== undefined && Number.isFinite(shadeRaw) && shadeRaw >= 0 && shadeRaw <= 1 ? shadeRaw : 1;
    solarW += q * area * shade;
  }
  if (solarList.length > 0) {
    steps.push({
      formula: "Q_солн = Σ q_солн · A_ост · k_зат",
      substitution: `${solarList.length} проём(ов)`,
      result: formatRu(solarW, 0),
      unit: "Вт",
    });
  }

  // Влага.
  const otherMoistureGPerH = nonNegative(input.otherMoistureGPerH);
  const moistureKgS = (peopleMoistureGPerH + otherMoistureGPerH) / 1000 / 3600;
  if (peopleMoistureGPerH + otherMoistureGPerH > 0) {
    steps.push({
      formula: "W = Σ W_чел + W_проч",
      substitution: `${formatRu(peopleMoistureGPerH, 0)} + ${formatRu(otherMoistureGPerH, 0)} г/ч`,
      result: formatRu((peopleMoistureGPerH + otherMoistureGPerH) / 1000, 4),
      unit: "кг/ч",
    });
  }

  const totalSensibleW = peopleSensible + lightingW + equipmentW + solarW;
  const totalFullW = peopleTotal + lightingW + equipmentW + solarW;

  if (!Number.isFinite(totalSensibleW) || !Number.isFinite(totalFullW) || !Number.isFinite(moistureKgS)) {
    return failure("NON_FINITE", "Расчёт поступлений дал нечисловой результат — проверить исходные данные.", "Вт");
  }

  steps.push({
    formula: "Q_явн = Q_люди.явн + Q_осв + Q_об + Q_солн",
    substitution: `${formatRu(peopleSensible, 0)} + ${formatRu(lightingW, 0)} + ${formatRu(equipmentW, 0)} + ${formatRu(solarW, 0)}`,
    result: formatRu(totalSensibleW, 0),
    unit: "Вт",
  });
  steps.push({
    formula: "Q_полн = Q_люди.полн + Q_осв + Q_об + Q_солн",
    substitution: `${formatRu(peopleTotal, 0)} + ${formatRu(lightingW, 0)} + ${formatRu(equipmentW, 0)} + ${formatRu(solarW, 0)}`,
    result: formatRu(totalFullW, 0),
    unit: "Вт",
  });

  return success<GainsResult>(
    {
      peopleSensibleW: peopleSensible,
      peopleTotalW: peopleTotal,
      lightingW,
      equipmentW,
      solarW,
      totalSensibleW,
      totalFullW,
      moistureKgS,
    },
    "Вт",
    steps,
    {
      warnings,
      applicability: [
        "Стационарный расчёт для тёплого периода при расчётных параметрах наружного воздуха (А).",
        "Теплопоступления от освещения, оборудования и солнечной радиации приняты явными; от людей — явная и полная.",
      ],
    },
  );
}
