/**
 * Воздухообмен помещения: все обоснования, выбор максимума, пояснение выбора.
 * Внутри — СИ: расход м³/с, плотность кг/м³, тепло Вт, влага кг/с, вредности кг/с.
 */

import { CalcResult, CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export interface AirExchangeInput {  /** Объём помещения, м³. */
  volumeM3: number;
  /** Число людей. */
  people: number;
  /** Площадь, м². */
  areaM2: number;
  /** Кратность притока/вытяжки, 1/ч. */
  airChangesSupply?: number;
  airChangesExhaust?: number;
  /** Санитарная норма на человека, м³/ч·чел. */
  normPerPersonM3h?: number;
  /** Удельная норма на м², м³/ч·м². */
  normPerAreaM3h?: number;
  /** Явные теплоизбытки, Вт. */
  qSensibleW?: number;
  /** Полные теплоизбытки, Вт. */
  qTotalW?: number;
  /** Влагопоступления, кг/с. */
  moistureKgS?: number;
  /** Выделение вредного вещества, кг/с. */
  harmfulKgS?: number;
  /** ПДК, кг/м³ (например, 20 мг/м³ = 20e-6 кг/м³). */
  pdkKgM3?: number;
  /** Фоновая концентрация в приточном воздухе, кг/м³. */
  backgroundKgM3?: number;
  /** Температура удаляемого и приточного воздуха, °C. */
  tExhaustC?: number;
  tSupplyC?: number;
  /** Плотность воздуха, кг/м³. */
  rhoKgM3?: number;
  /** Энтальпии, кДж/кг. */
  hExhaustKJkg?: number;
  hSupplyKJkg?: number;
  /** Влагосодержания, кг/кг. */
  dExhaustKgKg?: number;
  dSupplyKgKg?: number;
  /** Удельная теплоёмкость воздуха, кДж/(кг·К). */
  cpKJkgK?: number;
}

export type BasisKind =
  | "airChanges"
  | "perPerson"
  | "perArea"
  | "sensibleHeat"
  | "totalHeat"
  | "moisture"
  | "harmful";

/** Какому потоку относится обоснование: притоку, вытяжке или обоим (баланс). */
export type AirFlowSide = "supply" | "exhaust" | "both";

export interface BasisResult {
  kind: BasisKind;
  title: string;
  /** Расход, м³/с. */
  flowM3s: number;
  /** Расход, м³/ч. */
  flowM3h: number;
  /** К какому потоку относится обоснование. */
  appliesTo: AirFlowSide;
  steps: CalcStep[];
  note?: string;
}

export interface AirExchangeResult {
  supplyM3s: number;
  exhaustM3s: number;
  supplyM3h: number;
  exhaustM3h: number;
  bases: BasisResult[];
  /** Определяющее обоснование притока (может отсутствовать). */
  supplyBasis: BasisKind | null;
  /** Определяющее обоснование вытяжки (может отсутствовать). */
  exhaustBasis: BasisKind | null;
  /** Заголовок определяющего обоснования притока. */
  supplyBasisTitle: string | null;
  /** Заголовок определяющего обоснования вытяжки. */
  exhaustBasisTitle: string | null;
  /** Обоснование доминирующего потока — для компактного показа в таблицах. */
  chosenBasis: BasisKind | null;
  imbalanceM3h: number;
  explanation: string;
}

const DEFAULT_RHO = 1.2;
const DEFAULT_CP = 1.005;

/** Теплоизбытки (явные) → расход, м³/с. */
export function flowFromSensibleHeat(
  qSensibleW: number,
  rho: number,
  cpKJkgK: number,
  tExhaustC: number,
  tSupplyC: number,
): number | null {
  const dt = tExhaustC - tSupplyC;
  if (dt <= 0) return null;
  return qSensibleW / (rho * cpKJkgK * 1000 * dt);
}

/** Полные теплоизбытки через энтальпию → расход, м³/с. */
export function flowFromTotalHeat(
  qTotalW: number,
  rho: number,
  hExhaustKJkg: number,
  hSupplyKJkg: number,
): number | null {
  const dh = hExhaustKJkg - hSupplyKJkg;
  if (dh <= 0) return null;
  return qTotalW / (rho * dh * 1000);
}

/** Влагоизбытки → расход, м³/с. */
export function flowFromMoisture(
  moistureKgS: number,
  rho: number,
  dExhaustKgKg: number,
  dSupplyKgKg: number,
): number | null {
  const dd = dExhaustKgKg - dSupplyKgKg;
  if (dd <= 0) return null;
  return moistureKgS / (rho * dd);
}

/** Вредные вещества → расход, м³/с. */
export function flowFromHarmful(harmfulKgS: number, pdkKgM3: number, backgroundKgM3: number): number | null {
  const dc = pdkKgM3 - backgroundKgM3;
  if (dc <= 0) return null;
  return harmfulKgS / dc;
}

/** Полный расчёт воздухообмена с выбором максимума по каждому обоснованию. */
export function calcAirExchange(input: AirExchangeInput): CalcResult<AirExchangeResult> {
  if (!Number.isFinite(input.volumeM3) || input.volumeM3 < 0) {
    return failure("BAD_VOLUME", "Объём помещения должен быть неотрицательным числом.", "м³/с");
  }
  if (!Number.isFinite(input.people) || input.people < 0) {
    return failure("BAD_PEOPLE", "Число людей должно быть неотрицательным числом.", "м³/с");
  }
  const rho = input.rhoKgM3 ?? DEFAULT_RHO;
  const cp = input.cpKJkgK ?? DEFAULT_CP;
  const bases: BasisResult[] = [];
  const warnings: { code: string; message: string }[] = [];

  const push = (
    kind: BasisKind,
    title: string,
    flowM3s: number,
    appliesTo: AirFlowSide,
    steps: CalcStep[],
    note?: string,
  ) => {
    if (!Number.isFinite(flowM3s) || flowM3s < 0) return;
    bases.push({ kind, title, flowM3s, flowM3h: flowM3s * 3600, appliesTo, steps, note });
  };

  // 1. По кратности.
  const nSupply = input.airChangesSupply;
  const nExhaust = input.airChangesExhaust;
  if (nSupply !== undefined && Number.isFinite(nSupply)) {
    const flow = (nSupply * input.volumeM3) / 3600;
    push("airChanges", "По кратности (приток)", flow, "supply", [
      {
        formula: "L = n · V / 3600",
        substitution: `${formatRu(nSupply, 2)} · ${formatRu(input.volumeM3, 1)} / 3600`,
        result: formatRu(flow * 3600, 1),
        unit: "м³/ч",
      },
    ]);
  }
  if (nExhaust !== undefined && Number.isFinite(nExhaust)) {
    const flow = (nExhaust * input.volumeM3) / 3600;
    push("airChanges", "По кратности (вытяжка)", flow, "exhaust", [
      {
        formula: "L = n · V / 3600",
        substitution: `${formatRu(nExhaust, 2)} · ${formatRu(input.volumeM3, 1)} / 3600`,
        result: formatRu(flow * 3600, 1),
        unit: "м³/ч",
      },
    ]);
  }

  // 2. По санитарной норме на человека.
  if (input.normPerPersonM3h !== undefined && input.people > 0) {
    const flow = (input.normPerPersonM3h * input.people) / 3600;
    push("perPerson", "По санитарной норме на человека", flow, "both", [
      {
        formula: "L = n_чел · L_уд / 3600",
        substitution: `${formatRu(input.people, 0)} чел · ${formatRu(input.normPerPersonM3h, 1)} м³/ч·чел / 3600`,
        result: formatRu(flow * 3600, 1),
        unit: "м³/ч",
      },
    ]);
  }

  // 3. По удельной норме на м².
  if (input.normPerAreaM3h !== undefined && input.areaM2 > 0) {
    const flow = (input.normPerAreaM3h * input.areaM2) / 3600;
    push("perArea", "По удельной норме на площадь", flow, "both", [
      {
        formula: "L = A · L_уд.пл / 3600",
        substitution: `${formatRu(input.areaM2, 1)} м² · ${formatRu(input.normPerAreaM3h, 2)} м³/ч·м² / 3600`,
        result: formatRu(flow * 3600, 1),
        unit: "м³/ч",
      },
    ]);
  }

  // 4. По явным теплоизбыткам.
  if (input.qSensibleW !== undefined && input.qSensibleW > 0) {
    const tEx = input.tExhaustC;
    const tSup = input.tSupplyC;
    if (tEx === undefined || tSup === undefined) {
      warnings.push({ code: "MISSING_T", message: "Для расчёта по явным теплоизбыткам не заданы температуры притока/вытяжки." });
    } else {
      const flow = flowFromSensibleHeat(input.qSensibleW, rho, cp, tEx, tSup);
      if (flow === null) {
        warnings.push({ code: "BAD_DT", message: "Температура вытяжки не выше температуры притока — расчёт по явным теплоизбыткам невозможен." });
      } else {
        push("sensibleHeat", "По явным теплоизбыткам", flow, "supply", [
          {
            formula: "L = Q_явн / (ρ · c · (t_ух − t_пр))",
            substitution: `${formatRu(input.qSensibleW, 1)} / (${formatRu(rho, 3)} · ${formatRu(cp, 3)}·1000 · (${formatRu(tEx, 1)} − ${formatRu(tSup, 1)}))`,
            result: formatRu(flow * 3600, 1),
            unit: "м³/ч",
          },
        ]);
      }
    }
  }

  // 5. По полным теплоизбыткам.
  if (input.qTotalW !== undefined && input.qTotalW > 0) {
    if (input.hExhaustKJkg === undefined || input.hSupplyKJkg === undefined) {
      warnings.push({ code: "MISSING_H", message: "Для расчёта по полным теплоизбыткам не заданы энтальпии притока/вытяжки." });
    } else {
      const flow = flowFromTotalHeat(input.qTotalW, rho, input.hExhaustKJkg, input.hSupplyKJkg);
      if (flow === null) {
        warnings.push({ code: "BAD_DH", message: "Энтальпия вытяжки не выше энтальпии притока — расчёт по полным теплоизбыткам невозможен." });
      } else {
        push("totalHeat", "По полным теплоизбыткам", flow, "supply", [
          {
            formula: "L = Q_полн / (ρ · (h_ух − h_пр))",
            substitution: `${formatRu(input.qTotalW, 1)} / (${formatRu(rho, 3)} · (${formatRu(input.hExhaustKJkg, 2)} − ${formatRu(input.hSupplyKJkg, 2)})·1000)`,
            result: formatRu(flow * 3600, 1),
            unit: "м³/ч",
          },
        ]);
      }
    }
  }

  // 6. По влагоизбыткам.
  if (input.moistureKgS !== undefined && input.moistureKgS > 0) {
    if (input.dExhaustKgKg === undefined || input.dSupplyKgKg === undefined) {
      warnings.push({ code: "MISSING_D", message: "Для расчёта по влагоизбыткам не заданы влагосодержания притока/вытяжки." });
    } else {
      const flow = flowFromMoisture(input.moistureKgS, rho, input.dExhaustKgKg, input.dSupplyKgKg);
      if (flow === null) {
        warnings.push({ code: "BAD_DD", message: "Влагосодержание вытяжки не выше влагосодержания притока — расчёт по влаге невозможен." });
      } else {
        push("moisture", "По влагоизбыткам", flow, "supply", [
          {
            formula: "L = W / (ρ · (d_ух − d_пр))",
            substitution: `${formatRu(input.moistureKgS, 6)} / (${formatRu(rho, 3)} · (${formatRu(input.dExhaustKgKg, 5)} − ${formatRu(input.dSupplyKgKg, 5)}))`,
            result: formatRu(flow * 3600, 1),
            unit: "м³/ч",
          },
        ]);
      }
    }
  }

  // 7. По вредным веществам.
  if (input.harmfulKgS !== undefined && input.harmfulKgS > 0) {
    if (input.pdkKgM3 === undefined) {
      warnings.push({ code: "MISSING_PDK", message: "Для расчёта по вредным веществам не задана ПДК." });
    } else {
      const background = input.backgroundKgM3 ?? 0;
      const flow = flowFromHarmful(input.harmfulKgS, input.pdkKgM3, background);
      if (flow === null) {
        warnings.push({ code: "BAD_PDK", message: "Фоновая концентрация не ниже ПДК — расчёт по вредным веществам невозможен." });
      } else {
        push("harmful", "По вредным веществам", flow, "exhaust", [
          {
            formula: "L = M / (ПДК − C_пр)",
            substitution: `${formatRu(input.harmfulKgS, 8)} / (${formatRu(input.pdkKgM3, 8)} − ${formatRu(background, 8)})`,
            result: formatRu(flow * 3600, 1),
            unit: "м³/ч",
          },
        ]);
      }
    }
  }

  if (bases.length === 0) {
    return failure("NO_BASIS", "Не задано ни одного обоснования воздухообмена.", "м³/с", []);
  }

  // Выбор максимума: приток и вытяжка — по своим обоснованиям.
  // Если обоснований для потока нет, поток принимается нулевым с предупреждением.
  const supplyBases = bases.filter((b) => b.appliesTo !== "exhaust");
  const exhaustBases = bases.filter((b) => b.appliesTo !== "supply");
  const pickMax = (list: BasisResult[]): BasisResult | null =>
    list.length === 0 ? null : list.reduce((a, b) => (b.flowM3s > a.flowM3s ? b : a));

  const maxSupply = pickMax(supplyBases);
  const maxExhaust = pickMax(exhaustBases);
  if (!maxSupply) {
    warnings.push({ code: "NO_SUPPLY_BASIS", message: "Не задано обоснование притока — принят нулевой приток." });
  }
  if (!maxExhaust) {
    warnings.push({ code: "NO_EXHAUST_BASIS", message: "Не задано обоснование вытяжки — вытяжка принята по притоку." });
  }

  const ownExhaustM3s = maxExhaust?.flowM3s ?? 0;
  const supplyM3s = maxSupply?.flowM3s ?? 0;
  const heatDriven =
    maxSupply !== null &&
    (maxSupply.kind === "sensibleHeat" || maxSupply.kind === "totalHeat" || maxSupply.kind === "moisture");
  // Если приток определён тепло- или влагоизбытками, этот воздух должен быть удалён:
  // вытяжка принимается не меньше притока.
  const exhaustM3s = heatDriven ? Math.max(ownExhaustM3s, supplyM3s) : ownExhaustM3s;
  const balanced = exhaustM3s > ownExhaustM3s;
  const chosenBasis = maxSupply?.kind ?? maxExhaust?.kind ?? null;
  const exhaustTitle = balanced ? (maxSupply?.title ?? null) : (maxExhaust?.title ?? null);
  const explanation =
    `Расчётный приток ${formatRu(supplyM3s * 3600, 1)} м³/ч принят по обоснованию «${maxSupply?.title ?? "не задано"}»; ` +
    `вытяжка ${formatRu(exhaustM3s * 3600, 1)} м³/ч — по «${exhaustTitle ?? "не задано"}»${balanced ? " (принята по притоку из условия удаления тепло- и влагоизбытков)" : ""}. ` +
    `Дисбаланс ${formatRu((supplyM3s - exhaustM3s) * 3600, 1)} м³/ч.`;

  const result: AirExchangeResult = {
    supplyM3s,
    exhaustM3s,
    supplyM3h: supplyM3s * 3600,
    exhaustM3h: exhaustM3s * 3600,
    bases,
    supplyBasis: maxSupply?.kind ?? null,
    exhaustBasis: maxExhaust?.kind ?? (balanced ? maxSupply?.kind ?? null : null),
    supplyBasisTitle: maxSupply?.title ?? null,
    exhaustBasisTitle: exhaustTitle,
    chosenBasis,
    imbalanceM3h: (supplyM3s - exhaustM3s) * 3600,
    explanation,
  };

  return success(result, "м³/с", [], { warnings });
}
