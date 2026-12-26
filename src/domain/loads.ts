/**
 * Тепловлажностные нагрузки помещения (фаза 2):
 * теплопотери через ограждения и инфильтрацию (холодный период),
 * теплопоступления и влагопоступления (тёплый период),
 * вредные вещества.
 *
 * Связывает чистое ядро (src/core) со справочниками (src/norms)
 * и данными помещения (RoomRow).
 */

import { calcGains } from "../core/heatGain";
import { calcHeatLoss, type EnvelopeElement } from "../core/heatLoss";
import { type CalcResult, type CalcStep, failure, success } from "../core/result";
import { formatRu } from "../core/units";
import type { RoomRow } from "../db/db";
import type { ClimateParams } from "../norms/climate";
import { getPurposeMicroclimate } from "../norms/microclimate";
import { getPeopleGain, sensiblePerPersonAt } from "../norms/people";
import { getSolarData } from "../norms/solar";
import { roomVolumeM3 } from "./room";

export interface HarmfulLoadResult {
  name: string;
  emissionMgPerH: number;
  pdkMgM3: number;
  backgroundMgM3: number;
  /** Требуемый расход по вредному веществу, м³/ч; null — расчёт невозможен. */
  requiredFlowM3h: number | null;
  steps: CalcStep[];
}

export interface RoomLoadsSummary {
  tInternalColdC: number;
  tInternalWarmC: number;
  rhPercent: number;
  tOutsideColdC: number;
  tOutsideWarmC: number;

  // Теплопотери (холодный период)
  transmissionW: number;
  infiltrationW: number;
  heatLossW: number;
  envelopeCount: number;
  infiltrationFlowM3h: number;

  // Теплопоступления (тёплый период)
  peopleSensibleW: number;
  peopleTotalW: number;
  lightingW: number;
  equipmentW: number;
  solarW: number;
  gainSensibleW: number;
  gainTotalW: number;

  // Влага
  moisturePeopleGPerH: number;
  moistureOtherGPerH: number;
  moistureGPerH: number;
  moistureKgS: number;

  harmful: HarmfulLoadResult[];
}

const APPLICABILITY = [
  "Стационарный расчёт для расчётных условий: холодный период — параметры Б, тёплый период — параметры А.",
  "Теплопотери через ограждения — по сопротивлению теплопередаче R; мостики холода учитываются надбавкой β.",
  "Солнечная радиация учитывается только через остекление; поступления через покрытия не учитываются.",
  "Теплопоступления от освещения, оборудования и людей — явные; скрытая теплота учитывается в полной теплоте людей и во влагопоступлениях.",
];

export function calcRoomLoads(room: RoomRow, climate: ClimateParams): CalcResult<RoomLoadsSummary> {
  const micro = getPurposeMicroclimate(room.purpose);
  const area = Number.isFinite(room.areaM2) ? Math.max(0, room.areaM2) : 0;
  const peopleCount = Number.isFinite(room.people ?? 0) ? Math.max(0, room.people ?? 0) : 0;
  const volume = roomVolumeM3(room);
  const loads = room.loads ?? {};

  // 1. Теплопотери через ограждения и инфильтрацию.
  const envelope: EnvelopeElement[] = (loads.envelope ?? [])
    .filter((e) => Number.isFinite(e.areaM2) && e.areaM2 > 0 && Number.isFinite(e.resistanceM2KW) && e.resistanceM2KW > 0)
    .map((e) => ({
      kind: e.kind,
      areaM2: e.areaM2,
      rM2KW: e.resistanceM2KW,
      correction: e.correction,
      addition: e.addition,
      orientation: e.orientation,
    }));

  const infiltrationPerH = loads.infiltrationAirChanges ?? micro.infiltrationAirChanges;
  const infiltrationFlowM3h = volume * infiltrationPerH;
  const lossRes = calcHeatLoss({
    tInternalC: micro.tColdC,
    tOutsideC: climate.cold.tC,
    elements: envelope,
    infiltrationM3h: infiltrationFlowM3h,
  });
  if (!lossRes.ok || !lossRes.value) {
    return failure("LOSS_ERROR", lossRes.errors[0]?.message ?? "Ошибка расчёта теплопотерь.", "Вт");
  }
  const loss = lossRes.value;

  // 2. Теплопоступления и влагопоступления.
  const peopleData = getPeopleGain(micro.activity);
  const qSensPerPerson = sensiblePerPersonAt(peopleData, micro.tWarmC);
  const shading = loads.glazingShading ?? 1;
  const solar: { areaM2: number; qWm2: number; shading?: number }[] = [];
  if (loads.glazingAreaM2 !== undefined) {
    const glazingArea = Math.max(0, loads.glazingAreaM2);
    if (glazingArea > 0) {
      solar.push({
        areaM2: glazingArea,
        qWm2: getSolarData(loads.glazingOrientation ?? "S").qWm2,
        shading,
      });
    }
  } else {
    // Если площадь остекления не задана отдельно — берём окна из состава ограждений.
    for (const e of loads.envelope ?? []) {
      if (e.kind === "window" && e.areaM2 > 0) {
        solar.push({
          areaM2: e.areaM2,
          qWm2: getSolarData(e.orientation ?? "S").qWm2,
          shading,
        });
      }
    }
  }

  const lightingDensity = loads.lightingWm2 ?? micro.lightingWm2;
  const equipmentPowerW = loads.equipmentW ?? area * micro.equipmentWm2;

  const gainsRes = calcGains({
    people: {
      count: peopleCount,
      qSensiblePerPersonW: qSensPerPerson,
      qTotalPerPersonW: peopleData.totalW,
      moistureGPerH: peopleData.moistureGPerH,
    },
    lighting: { powerW: area * lightingDensity, coef: 1 },
    equipment: { powerW: equipmentPowerW, coef: 1, usage: 1 },
    solar,
    otherMoistureGPerH: loads.moistureGPerH ?? 0,
  });
  if (!gainsRes.ok || !gainsRes.value) {
    return failure("GAIN_ERROR", gainsRes.errors[0]?.message ?? "Ошибка расчёта теплопоступлений.", "Вт");
  }
  const gains = gainsRes.value;

  // 3. Вредные вещества.
  const warnings: { code: string; message: string }[] = [];
  const harmful: HarmfulLoadResult[] = [];
  for (const h of loads.harmful ?? []) {
    const emission = Number.isFinite(h.emissionMgPerH) ? Math.max(0, h.emissionMgPerH) : 0;
    const pdk = Number.isFinite(h.pdkMgM3) ? h.pdkMgM3 : 0;
    const background = Number.isFinite(h.backgroundMgM3 ?? 0) ? Math.max(0, h.backgroundMgM3 ?? 0) : 0;
    const steps: CalcStep[] = [];
    let required: number | null = null;
    if (emission > 0 && pdk > 0 && pdk > background) {
      required = emission / (pdk - background);
      steps.push({
        formula: "L = M / (ПДК − C_ф)",
        substitution: `${formatRu(emission, 2)} / (${formatRu(pdk, 3)} − ${formatRu(background, 3)})`,
        result: formatRu(required, 1),
        unit: "м³/ч",
      });
    } else if (emission > 0) {
      warnings.push({
        code: "HARMFUL_BAD_PDK",
        message: `${h.name || "Вредное вещество"}: ПДК не задана или не выше фона — обоснование по вредности не рассчитано.`,
      });
    }
    harmful.push({
      name: h.name || "Вредное вещество",
      emissionMgPerH: emission,
      pdkMgM3: pdk,
      backgroundMgM3: background,
      requiredFlowM3h: required,
      steps,
    });
  }

  if (envelope.length === 0) {
    warnings.push({
      code: "NO_ENVELOPE",
      message: "Ограждающие конструкции не заданы — теплопотери через ограждения не учтены (только инфильтрация).",
    });
  }

  const steps: CalcStep[] = [
    ...lossRes.steps.map((s) => ({ ...s, note: s.note ?? "Теплопотери" })),
    ...gainsRes.steps.map((s) => ({ ...s, note: s.note ?? "Теплопоступления" })),
    ...harmful.flatMap((h) => h.steps.map((s) => ({ ...s, note: `Вредные вещества: ${h.name}` }))),
  ];

  const summary: RoomLoadsSummary = {
    tInternalColdC: micro.tColdC,
    tInternalWarmC: micro.tWarmC,
    rhPercent: micro.rhPercent,
    tOutsideColdC: climate.cold.tC,
    tOutsideWarmC: climate.warm.tC,
    transmissionW: loss.transmissionW,
    infiltrationW: loss.infiltrationW,
    heatLossW: loss.totalW,
    envelopeCount: envelope.length,
    infiltrationFlowM3h,
    peopleSensibleW: gains.peopleSensibleW,
    peopleTotalW: gains.peopleTotalW,
    lightingW: gains.lightingW,
    equipmentW: gains.equipmentW,
    solarW: gains.solarW,
    gainSensibleW: gains.totalSensibleW,
    gainTotalW: gains.totalFullW,
    moisturePeopleGPerH: peopleCount * peopleData.moistureGPerH,
    moistureOtherGPerH: loads.moistureGPerH ?? 0,
    moistureGPerH: peopleCount * peopleData.moistureGPerH + (loads.moistureGPerH ?? 0),
    moistureKgS: gains.moistureKgS,
    harmful,
  };

  return success(summary, "Вт", steps, { warnings, applicability: APPLICABILITY });
}
