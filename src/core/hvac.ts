/**
 * Подбор оборудования кондиционирования и холодоснабжения (фаза 8):
 * сплит-системы и мультисплиты, VRF/VRV, чиллеры, фанкойлы, прецизионные кондиционеры,
 * воздушно-тепловые завесы. Чистые функции без React/DOM/БД.
 */

import type { ChillerItem, CurtainItem, FanCoilItem, SplitItem, VrfItem } from "../catalog/schema";
import type { CatalogRef } from "./catalogRef";
import type { CalcStep } from "./result";
import { formatRu } from "./units";

export interface SplitCandidate extends SplitItem {
  catalogName?: string;
  catalogRef?: CatalogRef;
}
export interface VrfCandidate extends VrfItem {
  catalogName?: string;
  catalogRef?: CatalogRef;
}
export interface ChillerCandidate extends ChillerItem {
  catalogName?: string;
  catalogRef?: CatalogRef;
}
export interface FanCoilCandidate extends FanCoilItem {
  catalogName?: string;
  catalogRef?: CatalogRef;
}
export interface CurtainCandidate extends CurtainItem {
  catalogName?: string;
  catalogRef?: CatalogRef;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function marginRatio(percent: number | undefined, fallback: number): number {
  const p = percent !== undefined && Number.isFinite(percent) ? percent : fallback;
  return 1 + Math.max(0, p) / 100;
}

function checkTempRange(
  issues: string[],
  label: string,
  tC: number | undefined,
  minC: number | undefined,
  maxC: number | undefined,
  required = true,
): void {
  if (tC === undefined || !Number.isFinite(tC)) return;
  if (maxC !== undefined && tC > maxC + 1e-6) {
    issues.push(`${label}: расчётная температура ${formatRu(tC, 1)} °C выше максимальной ${formatRu(maxC, 1)} °C`);
  } else if (minC !== undefined && tC < minC - 1e-6) {
    issues.push(`${label}: расчётная температура ${formatRu(tC, 1)} °C ниже минимальной ${formatRu(minC, 1)} °C`);
  } else if (required && minC === undefined && maxC === undefined) {
    // диапазон не задан каталогом — не считаем ошибкой
  }
}

// --- Сплит-системы, мультисплиты, прецизионные кондиционеры -------------------

export interface SplitSelectionInput {
  requiredCoolingKw: number;
  requiredHeatingKw?: number;
  requireHeating?: boolean;
  /** Тип внутреннего блока ("" — любой). */
  indoorType?: string;
  maxNoiseDba?: number;
  pipeLengthM?: number;
  heightDiffM?: number;
  /** Расчётная температура наружного воздуха тёплого периода, °C. */
  outdoorTempCoolingC?: number;
  /** Расчётная температура наружного воздуха холодного периода, °C. */
  outdoorTempHeatingC?: number;
  roomAreaM2?: number;
  marginPercent?: number;
  /** Мультисплит: подбор на группу помещений. */
  multiSplit?: boolean;
  roomsCount?: number;
}

export interface SplitCandidateResult {
  item: SplitCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  requiredCoolingKw: number;
  requiredHeatingKw: number;
  coolingMarginPercent: number | null;
  heatingMarginPercent: number | null;
  steps: CalcStep[];
}

export function evaluateSplit(item: SplitCandidate, input: SplitSelectionInput): SplitCandidateResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const steps: CalcStep[] = [];
  const marginFactor = marginRatio(input.marginPercent, 7);
  const reqCool = Math.max(0, input.requiredCoolingKw) * marginFactor;
  const requireHeating = input.requireHeating === true;
  const reqHeat = requireHeating ? Math.max(0, input.requiredHeatingKw ?? 0) * marginFactor : 0;

  const coolingMarginPercent =
    input.requiredCoolingKw > 0 ? ((item.coolingKw - input.requiredCoolingKw) / input.requiredCoolingKw) * 100 : null;
  const heatingMarginPercent =
    requireHeating && (input.requiredHeatingKw ?? 0) > 0
      ? ((item.heatingKw - (input.requiredHeatingKw ?? 0)) / (input.requiredHeatingKw ?? 1)) * 100
      : null;

  if (item.multiSplit && !input.multiSplit) {
    issues.push("Позиция является мультисплитом — требует подбора на группу помещений.");
  }
  if (!item.multiSplit && input.multiSplit) {
    issues.push("Позиция не является мультисплитом.");
  }
  if (input.multiSplit) {
    const rooms = Math.max(1, Math.round(input.roomsCount ?? 1));
    if (item.maxIndoorUnits < rooms) {
      issues.push(`Число внутренних блоков ${item.maxIndoorUnits} меньше числа помещений ${rooms}.`);
    }
  }

  if (item.coolingKw + 1e-6 < reqCool) {
    issues.push(
      `Недостаточная холодопроизводительность: ${formatRu(item.coolingKw, 1)} кВт < требуемых ${formatRu(reqCool, 1)} кВт (с запасом ${formatRu((marginFactor - 1) * 100, 0)} %)`,
    );
  }
  if (requireHeating && item.heatingKw + 1e-6 < reqHeat) {
    issues.push(
      `Недостаточная теплопроизводительность: ${formatRu(item.heatingKw, 1)} кВт < требуемых ${formatRu(reqHeat, 1)} кВт`,
    );
  }

  checkTempRange(
    issues,
    "Охлаждение",
    input.outdoorTempCoolingC,
    item.outdoorTempMinCoolingC,
    item.outdoorTempMaxCoolingC,
  );
  if (requireHeating || input.outdoorTempHeatingC !== undefined) {
    checkTempRange(issues, "Обогрев", input.outdoorTempHeatingC, item.outdoorTempMinHeatingC, undefined);
  }

  if (input.pipeLengthM !== undefined && item.maxPipeLengthM !== undefined && input.pipeLengthM > item.maxPipeLengthM + 1e-6) {
    issues.push(`Длина трассы ${formatRu(input.pipeLengthM, 1)} м превышает допустимую ${formatRu(item.maxPipeLengthM, 1)} м.`);
  }
  if (input.heightDiffM !== undefined && item.maxHeightDiffM !== undefined && input.heightDiffM > item.maxHeightDiffM + 1e-6) {
    issues.push(`Перепад высот ${formatRu(input.heightDiffM, 1)} м превышает допустимый ${formatRu(item.maxHeightDiffM, 1)} м.`);
  }
  if (input.maxNoiseDba !== undefined && item.noiseIndoorDba > input.maxNoiseDba + 1e-6) {
    issues.push(`Шум внутреннего блока ${formatRu(item.noiseIndoorDba, 0)} дБА выше допустимого ${formatRu(input.maxNoiseDba, 0)} дБА.`);
  }
  if (input.roomAreaM2 !== undefined && item.maxRoomAreaM2 !== undefined && input.roomAreaM2 > item.maxRoomAreaM2 + 1e-6) {
    issues.push(`Площадь помещения ${formatRu(input.roomAreaM2, 1)} м² больше рекомендуемой ${formatRu(item.maxRoomAreaM2, 1)} м².`);
  }
  if (!requireHeating && input.requiredHeatingKw !== undefined && input.requiredHeatingKw > 0 && item.heatingKw < input.requiredHeatingKw) {
    warnings.push("Теплопроизводительность ниже теплопотерь помещения — обогрев может быть не обеспечен.");
  }
  if (item.indoorUnitType === "precision" && item.multiSplit) {
    warnings.push("Проверить соответствие прецизионного кондиционера требованиям по влажности и резервированию.");
  }

  steps.push({
    formula: "Q_тр = Q_пом · (1 + запас/100)",
    substitution: `${formatRu(input.requiredCoolingKw, 2)} кВт · ${formatRu(marginFactor, 3)}`,
    result: formatRu(reqCool, 2),
    unit: "кВт",
  });
  steps.push({
    formula: "Запас по холоду = (Q_об − Q_пом) / Q_пом · 100 %",
    substitution: `${formatRu(item.coolingKw, 2)} кВт / ${formatRu(input.requiredCoolingKw, 2)} кВт`,
    result: coolingMarginPercent !== null ? formatRu(coolingMarginPercent, 0) : "—",
    unit: "%",
  });
  if (requireHeating) {
    steps.push({
      formula: "Q_тепл.тр = Q_теплопотерь · (1 + запас/100)",
      substitution: `${formatRu(input.requiredHeatingKw ?? 0, 2)} кВт · ${formatRu(marginFactor, 3)}`,
      result: formatRu(reqHeat, 2),
      unit: "кВт",
    });
  }

  return {
    item,
    ok: issues.length === 0,
    issues,
    warnings,
    requiredCoolingKw: reqCool,
    requiredHeatingKw: reqHeat,
    coolingMarginPercent,
    heatingMarginPercent,
    steps,
  };
}

export function selectSplits(items: SplitCandidate[], input: SplitSelectionInput): SplitCandidateResult[] {
  const filtered = items.filter((item) => {
    if (input.multiSplit ? !item.multiSplit : item.multiSplit) return false;
    if (input.indoorType && item.indoorUnitType !== input.indoorType) return false;
    return true;
  });
  const results = filtered.map((item) => evaluateSplit(item, input));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (Math.abs(a.item.coolingKw - b.item.coolingKw) > 1e-6) return a.item.coolingKw - b.item.coolingKw;
    return (a.item.priceRub ?? 0) - (b.item.priceRub ?? 0);
  });
  return results;
}

// --- VRF/VRV -------------------------------------------------------------------

export interface VrfRoomLoad {
  roomId: string;
  label: string;
  coolingKw: number;
  heatingKw: number;
  areaM2?: number;
}

export interface VrfSelectionInput {
  rooms: VrfRoomLoad[];
  indoorType?: string;
  maxIndoorNoiseDba?: number;
  simultaneity?: number;
  pipeLengthM?: number;
  heightDiffM?: number;
  outdoorTempCoolingC?: number;
  outdoorTempHeatingC?: number;
  marginPercent?: number;
}

export interface VrfIndoorAssignment {
  roomId: string;
  label: string;
  requiredCoolingKw: number;
  requiredHeatingKw: number;
  indoor: VrfCandidate | null;
  ok: boolean;
  issues: string[];
}

export interface VrfOutdoorResult {
  outdoor: VrfCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  roomsCount: number;
  indoorTotalCoolingKw: number;
  indoorTotalHeatingKw: number;
  designCoolingKw: number;
  designHeatingKw: number;
  connectionRatio: number | null;
  coolingMarginPercent: number | null;
  steps: CalcStep[];
}

export interface VrfSelectionResult {
  assignments: VrfIndoorAssignment[];
  outdoorOptions: VrfOutdoorResult[];
  indoorTotalCoolingKw: number;
  indoorTotalHeatingKw: number;
  designCoolingKw: number;
  designHeatingKw: number;
  simultaneity: number;
  allIndoorOk: boolean;
}

export function selectVrf(
  indoorItems: VrfCandidate[],
  outdoorItems: VrfCandidate[],
  input: VrfSelectionInput,
): VrfSelectionResult {
  const marginFactor = marginRatio(input.marginPercent, 5);
  const simultaneity = clamp(input.simultaneity ?? 0.9, 0.1, 1);
  const indoors = indoorItems.filter((i) => i.component === "indoor");
  const outdoors = outdoorItems.filter((i) => i.component === "outdoor");

  const assignments: VrfIndoorAssignment[] = [];
  let indoorTotalCoolingKw = 0;
  let indoorTotalHeatingKw = 0;
  let sumLoadCooling = 0;
  let sumLoadHeating = 0;

  for (const room of input.rooms) {
    const reqCool = Math.max(0, room.coolingKw) * marginFactor;
    const reqHeat = Math.max(0, room.heatingKw) * marginFactor;
    sumLoadCooling += Math.max(0, room.coolingKw);
    sumLoadHeating += Math.max(0, room.heatingKw);

    const pool = indoors.filter((i) => !input.indoorType || i.indoorUnitType === input.indoorType);
    const evaluated = pool.map((indoor) => {
      const issues: string[] = [];
      if (indoor.coolingKw + 1e-6 < reqCool) {
        issues.push(`холодопроизводительность ${formatRu(indoor.coolingKw, 1)} кВт < ${formatRu(reqCool, 1)} кВт`);
      }
      if (room.heatingKw > 0 && indoor.heatingKw + 1e-6 < reqHeat) {
        issues.push(`теплопроизводительность ${formatRu(indoor.heatingKw, 1)} кВт < ${formatRu(reqHeat, 1)} кВт`);
      }
      if (input.maxIndoorNoiseDba !== undefined && indoor.noiseDba !== undefined && indoor.noiseDba > input.maxIndoorNoiseDba + 1e-6) {
        issues.push(`шум ${formatRu(indoor.noiseDba, 0)} дБА > ${formatRu(input.maxIndoorNoiseDba, 0)} дБА`);
      }
      return { indoor, issues };
    });
    evaluated.sort((a, b) => {
      if ((a.issues.length === 0) !== (b.issues.length === 0)) return a.issues.length === 0 ? -1 : 1;
      return a.indoor.coolingKw - b.indoor.coolingKw;
    });
    const best = evaluated[0];
    if (!best) {
      assignments.push({
        roomId: room.roomId,
        label: room.label,
        requiredCoolingKw: reqCool,
        requiredHeatingKw: reqHeat,
        indoor: null,
        ok: false,
        issues: ["в каталоге нет внутренних блоков VRF"],
      });
      indoorTotalCoolingKw += Math.max(0, room.coolingKw);
      indoorTotalHeatingKw += Math.max(0, room.heatingKw);
    } else {
      const ok = best.issues.length === 0;
      assignments.push({
        roomId: room.roomId,
        label: room.label,
        requiredCoolingKw: reqCool,
        requiredHeatingKw: reqHeat,
        indoor: best.indoor,
        ok,
        issues: best.issues,
      });
      indoorTotalCoolingKw += best.indoor.coolingKw;
      indoorTotalHeatingKw += best.indoor.heatingKw;
    }
  }

  const designCoolingKw = sumLoadCooling * simultaneity;
  const designHeatingKw = sumLoadHeating * simultaneity;
  const roomsCount = input.rooms.length;
  const allIndoorOk = assignments.length > 0 && assignments.every((a) => a.ok);

  const outdoorOptions: VrfOutdoorResult[] = outdoors.map((outdoor) => {
    const issues: string[] = [];
    const warnings: string[] = [];
    if (!allIndoorOk) issues.push("Не для всех помещений подобраны внутренние блоки.");
    if (outdoor.maxIndoorUnits !== undefined && outdoor.maxIndoorUnits < roomsCount) {
      issues.push(`Число внутренних блоков ${outdoor.maxIndoorUnits} меньше числа помещений ${roomsCount}.`);
    }
    if (outdoor.coolingKw + 1e-6 < designCoolingKw * marginFactor) {
      issues.push(
        `Холодопроизводительность наружного блока ${formatRu(outdoor.coolingKw, 1)} кВт < требуемой ${formatRu(designCoolingKw * marginFactor, 1)} кВт`,
      );
    }
    if (designHeatingKw > 0 && outdoor.heatingKw + 1e-6 < designHeatingKw * marginFactor) {
      issues.push(
        `Теплопроизводительность наружного блока ${formatRu(outdoor.heatingKw, 1)} кВт < требуемой ${formatRu(designHeatingKw * marginFactor, 1)} кВт`,
      );
    }
    const connectionRatio = outdoor.coolingKw > 0 ? indoorTotalCoolingKw / outdoor.coolingKw : null;
    const maxRatio = outdoor.maxConnectionRatio ?? 1.3;
    if (connectionRatio !== null && connectionRatio > maxRatio + 1e-6) {
      issues.push(`Коэффициент подключения ${formatRu(connectionRatio, 2)} превышает допустимый ${formatRu(maxRatio, 2)}`);
    } else if (connectionRatio !== null && connectionRatio < 0.5) {
      warnings.push(`Коэффициент подключения ${formatRu(connectionRatio, 2)} — недогрузка наружного блока.`);
    }
    checkTempRange(issues, "Охлаждение", input.outdoorTempCoolingC, outdoor.outdoorTempMinCoolingC, outdoor.outdoorTempMaxCoolingC);
    if (designHeatingKw > 0 || input.outdoorTempHeatingC !== undefined) {
      checkTempRange(issues, "Обогрев", input.outdoorTempHeatingC, outdoor.outdoorTempMinHeatingC, undefined);
    }
    if (input.pipeLengthM !== undefined && outdoor.maxPipeLengthM !== undefined && input.pipeLengthM > outdoor.maxPipeLengthM + 1e-6) {
      issues.push(`Длина трассы ${formatRu(input.pipeLengthM, 1)} м превышает допустимую ${formatRu(outdoor.maxPipeLengthM, 1)} м.`);
    }
    if (input.heightDiffM !== undefined && outdoor.maxHeightDiffM !== undefined && input.heightDiffM > outdoor.maxHeightDiffM + 1e-6) {
      issues.push(`Перепад высот ${formatRu(input.heightDiffM, 1)} м превышает допустимый ${formatRu(outdoor.maxHeightDiffM, 1)} м.`);
    }
    const marginPercent =
      designCoolingKw > 0 ? ((outdoor.coolingKw - designCoolingKw) / designCoolingKw) * 100 : null;

    const steps: CalcStep[] = [
      {
        formula: "Q_расч = K_одн · ΣQ_пом",
        substitution: `${formatRu(simultaneity, 2)} · ${formatRu(sumLoadCooling, 2)} кВт`,
        result: formatRu(designCoolingKw, 2),
        unit: "кВт",
      },
      {
        formula: "K_подкл = ΣQ_вн.ном / Q_нар.ном",
        substitution: `${formatRu(indoorTotalCoolingKw, 2)} / ${formatRu(outdoor.coolingKw, 2)} кВт`,
        result: connectionRatio !== null ? formatRu(connectionRatio, 2) : "—",
        unit: "—",
      },
      {
        formula: "Запас = (Q_нар − Q_расч) / Q_расч · 100 %",
        substitution: `${formatRu(outdoor.coolingKw, 2)} / ${formatRu(designCoolingKw, 2)} кВт`,
        result: marginPercent !== null ? formatRu(marginPercent, 0) : "—",
        unit: "%",
      },
    ];

    return {
      outdoor,
      ok: issues.length === 0,
      issues,
      warnings,
      roomsCount,
      indoorTotalCoolingKw,
      indoorTotalHeatingKw,
      designCoolingKw,
      designHeatingKw,
      connectionRatio,
      coolingMarginPercent: marginPercent,
      steps,
    };
  });

  outdoorOptions.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (Math.abs(a.outdoor.coolingKw - b.outdoor.coolingKw) > 1e-6) return a.outdoor.coolingKw - b.outdoor.coolingKw;
    return (a.outdoor.priceRub ?? 0) - (b.outdoor.priceRub ?? 0);
  });

  return {
    assignments,
    outdoorOptions,
    indoorTotalCoolingKw,
    indoorTotalHeatingKw,
    designCoolingKw,
    designHeatingKw,
    simultaneity,
    allIndoorOk,
  };
}

// --- Чиллеры -------------------------------------------------------------------

export interface ChillerSelectionInput {
  requiredCoolingKw: number;
  requiredHeatingKw?: number;
  requireHeating?: boolean;
  marginPercent?: number;
  outdoorTempCoolingC?: number;
  outdoorTempHeatingC?: number;
  chilledWaterDeltaTK?: number;
}

export interface ChillerCandidateResult {
  item: ChillerCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  requiredCoolingKw: number;
  requiredHeatingKw: number;
  waterFlowM3h: number;
  coolingMarginPercent: number | null;
  steps: CalcStep[];
}

export function evaluateChiller(item: ChillerCandidate, input: ChillerSelectionInput): ChillerCandidateResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const marginFactor = marginRatio(input.marginPercent, 7);
  const reqCool = Math.max(0, input.requiredCoolingKw) * marginFactor;
  const requireHeating = input.requireHeating === true;
  const reqHeat = requireHeating ? Math.max(0, input.requiredHeatingKw ?? 0) * marginFactor : 0;
  const deltaT = input.chilledWaterDeltaTK && input.chilledWaterDeltaTK > 0 ? input.chilledWaterDeltaTK : 5;
  const waterFlowM3h = (Math.max(0, input.requiredCoolingKw) / (4.186 * deltaT)) * 3.6;

  if (item.coolingKw + 1e-6 < reqCool) {
    issues.push(`Холодопроизводительность ${formatRu(item.coolingKw, 1)} кВт < требуемой ${formatRu(reqCool, 1)} кВт`);
  }
  if (requireHeating) {
    if ((item.heatingKw ?? 0) + 1e-6 < reqHeat) {
      issues.push(`Теплопроизводительность ${formatRu(item.heatingKw ?? 0, 1)} кВт < требуемой ${formatRu(reqHeat, 1)} кВт`);
    }
  }
  checkTempRange(issues, "Охлаждение", input.outdoorTempCoolingC, item.minOutdoorTempC, item.maxOutdoorTempC);
  if (requireHeating || input.outdoorTempHeatingC !== undefined) {
    checkTempRange(issues, "Обогрев", input.outdoorTempHeatingC, item.minOutdoorTempC, undefined);
  }
  if (item.waterFlowM3h !== undefined && item.waterFlowM3h > 0 && waterFlowM3h > item.waterFlowM3h * 1.15) {
    issues.push(`Требуемый расход воды ${formatRu(waterFlowM3h, 2)} м³/ч выше номинального ${formatRu(item.waterFlowM3h, 2)} м³/ч`);
  }
  const coolingMarginPercent =
    input.requiredCoolingKw > 0 ? ((item.coolingKw - input.requiredCoolingKw) / input.requiredCoolingKw) * 100 : null;

  const steps: CalcStep[] = [
    {
      formula: "Q_тр = Q_расч · (1 + запас/100)",
      substitution: `${formatRu(input.requiredCoolingKw, 2)} кВт · ${formatRu(marginFactor, 3)}`,
      result: formatRu(reqCool, 2),
      unit: "кВт",
    },
    {
      formula: "G_воды = Q / (c · ΔT) · 3,6",
      substitution: `${formatRu(input.requiredCoolingKw, 2)} кВт / (4,186 · ${formatRu(deltaT, 0)} К) · 3,6`,
      result: formatRu(waterFlowM3h, 2),
      unit: "м³/ч",
    },
  ];
  if (item.powerCoolingKw > 0) {
    const eer = item.coolingKw / item.powerCoolingKw;
    steps.push({
      formula: "EER = Q_хол / N_эл",
      substitution: `${formatRu(item.coolingKw, 1)} / ${formatRu(item.powerCoolingKw, 1)} кВт`,
      result: formatRu(item.eer ?? eer, 2),
      unit: "—",
    });
    if (eer < 2.0) warnings.push("Низкая энергоэффективность (EER < 2,0) — проверить требования энергоэффективности.");
  }

  return {
    item,
    ok: issues.length === 0,
    issues,
    warnings,
    requiredCoolingKw: reqCool,
    requiredHeatingKw: reqHeat,
    waterFlowM3h,
    coolingMarginPercent,
    steps,
  };
}

export function selectChillers(items: ChillerCandidate[], input: ChillerSelectionInput): ChillerCandidateResult[] {
  const results = items.map((item) => evaluateChiller(item, input));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (Math.abs(a.item.coolingKw - b.item.coolingKw) > 1e-6) return a.item.coolingKw - b.item.coolingKw;
    return (a.item.priceRub ?? 0) - (b.item.priceRub ?? 0);
  });
  return results;
}

// --- Фанкойлы ------------------------------------------------------------------

export interface FanCoilSelectionInput {
  requiredCoolingKw: number;
  requiredHeatingKw?: number;
  requireHeating?: boolean;
  marginPercent?: number;
  fcType?: string;
  maxNoiseDba?: number;
  waterDeltaTK?: number;
  maxWaterPressureDropKPa?: number;
}

export interface FanCoilCandidateResult {
  item: FanCoilCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  requiredCoolingKw: number;
  requiredHeatingKw: number;
  waterFlowM3h: number;
  pressureDropKPa: number;
  coolingMarginPercent: number | null;
  steps: CalcStep[];
}

export function evaluateFanCoil(item: FanCoilCandidate, input: FanCoilSelectionInput): FanCoilCandidateResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const marginFactor = marginRatio(input.marginPercent, 7);
  const reqCool = Math.max(0, input.requiredCoolingKw) * marginFactor;
  const requireHeating = input.requireHeating === true;
  const reqHeat = requireHeating ? Math.max(0, input.requiredHeatingKw ?? 0) * marginFactor : 0;
  const deltaT = input.waterDeltaTK && input.waterDeltaTK > 0 ? input.waterDeltaTK : 5;
  const waterFlowM3h = (Math.max(0, input.requiredCoolingKw) / (4.186 * deltaT)) * 3.6;
  const ratio = item.waterFlowM3h > 0 ? waterFlowM3h / item.waterFlowM3h : 0;
  const pressureDropKPa = item.waterPressureDropKPa * ratio * ratio;

  if (item.coolingKw + 1e-6 < reqCool) {
    issues.push(`Холодопроизводительность ${formatRu(item.coolingKw, 1)} кВт < требуемой ${formatRu(reqCool, 1)} кВт`);
  }
  if (requireHeating && item.heatingKw + 1e-6 < reqHeat) {
    issues.push(`Теплопроизводительность ${formatRu(item.heatingKw, 1)} кВт < требуемой ${formatRu(reqHeat, 1)} кВт`);
  }
  if (input.maxNoiseDba !== undefined && item.noiseDba > input.maxNoiseDba + 1e-6) {
    issues.push(`Шум ${formatRu(item.noiseDba, 0)} дБА выше допустимого ${formatRu(input.maxNoiseDba, 0)} дБА`);
  }
  if (item.waterFlowM3h > 0 && waterFlowM3h > item.waterFlowM3h * 1.05) {
    issues.push(`Требуемый расход воды ${formatRu(waterFlowM3h, 2)} м³/ч выше номинального ${formatRu(item.waterFlowM3h, 2)} м³/ч`);
  }
  if (input.maxWaterPressureDropKPa !== undefined && pressureDropKPa > input.maxWaterPressureDropKPa + 1e-6) {
    issues.push(`Потери давления воды ${formatRu(pressureDropKPa, 1)} кПа выше допустимых ${formatRu(input.maxWaterPressureDropKPa, 1)} кПа`);
  }
  const coolingMarginPercent =
    input.requiredCoolingKw > 0 ? ((item.coolingKw - input.requiredCoolingKw) / input.requiredCoolingKw) * 100 : null;

  const steps: CalcStep[] = [
    {
      formula: "Q_тр = Q_пом · (1 + запас/100)",
      substitution: `${formatRu(input.requiredCoolingKw, 2)} кВт · ${formatRu(marginFactor, 3)}`,
      result: formatRu(reqCool, 2),
      unit: "кВт",
    },
    {
      formula: "G_воды = Q / (c · ΔT) · 3,6",
      substitution: `${formatRu(input.requiredCoolingKw, 2)} кВт / (4,186 · ${formatRu(deltaT, 0)} К) · 3,6`,
      result: formatRu(waterFlowM3h, 2),
      unit: "м³/ч",
    },
    {
      formula: "Δp = Δp_ном · (G/G_ном)²",
      substitution: `${formatRu(item.waterPressureDropKPa, 1)} кПа · (${formatRu(waterFlowM3h, 2)} / ${formatRu(item.waterFlowM3h, 2)})²`,
      result: formatRu(pressureDropKPa, 1),
      unit: "кПа",
    },
  ];

  return {
    item,
    ok: issues.length === 0,
    issues,
    warnings,
    requiredCoolingKw: reqCool,
    requiredHeatingKw: reqHeat,
    waterFlowM3h,
    pressureDropKPa,
    coolingMarginPercent,
    steps,
  };
}

export function selectFanCoils(items: FanCoilCandidate[], input: FanCoilSelectionInput): FanCoilCandidateResult[] {
  const filtered = items.filter((item) => !input.fcType || item.fcType === input.fcType);
  const results = filtered.map((item) => evaluateFanCoil(item, input));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (Math.abs(a.item.coolingKw - b.item.coolingKw) > 1e-6) return a.item.coolingKw - b.item.coolingKw;
    return (a.item.priceRub ?? 0) - (b.item.priceRub ?? 0);
  });
  return results;
}

// --- Воздушно-тепловые завесы ---------------------------------------------------

export interface CurtainSelectionInput {
  doorWidthM: number;
  doorHeightM: number;
  curtainType?: string;
  mounting?: string;
  maxNoiseDba?: number;
}

export interface CurtainCandidateResult {
  item: CurtainCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  steps: CalcStep[];
}

export function selectCurtains(items: CurtainCandidate[], input: CurtainSelectionInput): CurtainCandidateResult[] {
  const results = items.map((item) => {
    const issues: string[] = [];
    const warnings: string[] = [];
    if (input.curtainType && item.curtainType !== input.curtainType) {
      issues.push("Тип завесы не соответствует заданному.");
    }
    if (input.mounting && item.mounting !== input.mounting) {
      issues.push("Способ установки не соответствует заданному.");
    }
    if (item.maxDoorWidthM + 1e-6 < input.doorWidthM) {
      issues.push(`Максимальная ширина проёма ${formatRu(item.maxDoorWidthM, 2)} м меньше ${formatRu(input.doorWidthM, 2)} м`);
    }
    if (item.maxDoorHeightM + 1e-6 < input.doorHeightM) {
      issues.push(`Максимальная высота проёма ${formatRu(item.maxDoorHeightM, 2)} м меньше ${formatRu(input.doorHeightM, 2)} м`);
    }
    if (input.maxNoiseDba !== undefined && item.noiseDba !== undefined && item.noiseDba > input.maxNoiseDba + 1e-6) {
      issues.push(`Шум ${formatRu(item.noiseDba, 0)} дБА выше допустимого ${formatRu(input.maxNoiseDba, 0)} дБА`);
    }
    const steps: CalcStep[] = [
      {
        formula: "Проверка геометрии проёма: b_макс ≥ b_дв; h_макс ≥ h_дв",
        substitution: `${formatRu(item.maxDoorWidthM, 2)} / ${formatRu(item.maxDoorHeightM, 2)} м; проём ${formatRu(input.doorWidthM, 2)} / ${formatRu(input.doorHeightM, 2)} м`,
        result: issues.length === 0 ? "проходит" : "не проходит",
        unit: "—",
      },
      {
        formula: "Тепловая мощность завесы (по каталогу)",
        substitution: `${formatRu(item.heatingKw, 1)} кВт; расход воздуха ${formatRu(item.airflowM3h, 0)} м³/ч`,
        result: formatRu(item.heatingKw, 1),
        unit: "кВт",
      },
    ];
    return { item, ok: issues.length === 0, issues, warnings, steps };
  });
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (Math.abs(a.item.maxDoorWidthM - b.item.maxDoorWidthM) > 1e-6) return a.item.maxDoorWidthM - b.item.maxDoorWidthM;
    return (a.item.priceRub ?? 0) - (b.item.priceRub ?? 0);
  });
  return results;
}
