import { calcAirExchange, type AirExchangeResult } from "../core/airExchange";
import { outsideAirPoint } from "../core/climate";
import { airPoint, DEFAULT_PRESSURE_PA, pointFromTRH } from "../core/id";
import type { CalcResult } from "../core/result";
import { formatRu } from "../core/units";
import type { FloorRow, RoomRow } from "../db/db";
import { defaultClimate, type ClimateParams } from "../norms/climate";
import { getPurposeNorm } from "../norms/purposes";
import { calcRoomLoads, type RoomLoadsSummary } from "./loads";
import { roomVolumeM3 } from "./room";

export { roomVolumeM3 };

/**
 * Разность температур внутреннего и приточного воздуха, К.
 * Значение по умолчанию; для подачи в рабочую зону сверить с СП 60.13330.2020.
 */
export const SUPPLY_DELTA_T_K = 5;

export interface RoomAirResult {
  room: RoomRow;
  floor: FloorRow | undefined;
  result: CalcResult<AirExchangeResult>;
  loads: CalcResult<RoomLoadsSummary> | null;
}

/** Расчёт воздухообмена помещения: норматив + тепловлажностные нагрузки. */
export function calcRoomAir(room: RoomRow, climate: ClimateParams = defaultClimate()): CalcResult<AirExchangeResult> {
  const norm = getPurposeNorm(room.purpose);
  const loadsRes = calcRoomLoads(room, climate);
  const loads = loadsRes.ok ? loadsRes.value : null;

  const volume = roomVolumeM3(room);
  const area = Number.isFinite(room.areaM2) ? Math.max(0, room.areaM2) : 0;

  // Для кухонь, санузлов и подобных помещений приток определяется нормативом,
  // а не теплоизбытками (их удаляет вытяжка над источником).
  const useHeatGains = norm.useHeatGains !== false;

  const tWarm = loads?.tInternalWarmC;
  const tSupply = tWarm !== undefined ? tWarm - SUPPLY_DELTA_T_K : undefined;

  let dSupply: number | undefined;
  let dExhaust: number | undefined;
  let hSupply: number | undefined;
  let hExhaust: number | undefined;
  if (loads && tWarm !== undefined) {
    const pB = climate.pressurePa ?? DEFAULT_PRESSURE_PA;
    // Прямоточная схема: наружный воздух тёплого периода охлаждается до t_пр без осушки.
    const outdoor = outsideAirPoint(climate.warm, pB);
    const supply = airPoint(tSupply!, outdoor.dKgKg, pB);
    const indoor = pointFromTRH(tWarm, loads.rhPercent / 100, pB);
    dSupply = outdoor.dKgKg;
    hSupply = supply.hKJkg;
    dExhaust = indoor.dKgKg;
    hExhaust = indoor.hKJkg;
  }

  const harmfulFlowM3h = useHeatGains
    ? (loads?.harmful ?? []).map((h) => h.requiredFlowM3h ?? 0).reduce((a, b) => Math.max(a, b), 0)
    : 0;
  const harmful = harmfulFlowM3h > 0 ? (loads?.harmful ?? []).find((h) => (h.requiredFlowM3h ?? 0) === harmfulFlowM3h) : undefined;

  return calcAirExchange({
    volumeM3: volume,
    people: room.people ?? 0,
    areaM2: area,
    airChangesSupply: norm.airChangesSupply?.value,
    airChangesExhaust: norm.airChangesExhaust?.value,
    normPerPersonM3h: norm.normPerPersonM3h?.value,
    normPerAreaM3h: norm.normPerAreaM3h?.value,
    qSensibleW: useHeatGains ? loads?.gainSensibleW : undefined,
    qTotalW: useHeatGains ? loads?.gainTotalW : undefined,
    moistureKgS: useHeatGains ? loads?.moistureKgS : undefined,
    tExhaustC: tWarm,
    tSupplyC: tSupply,
    hExhaustKJkg: hExhaust,
    hSupplyKJkg: hSupply,
    dExhaustKgKg: dExhaust,
    dSupplyKgKg: dSupply,
    harmfulKgS: harmful ? harmful.emissionMgPerH / 1e6 / 3600 : undefined,
    pdkKgM3: harmful ? harmful.pdkMgM3 / 1e6 : undefined,
    backgroundKgM3: harmful ? harmful.backgroundMgM3 / 1e6 : undefined,
  });
}

export interface SystemTotal {
  code: string;
  kind: "supply" | "exhaust";
  flowM3h: number;
  roomIds: string[];
}

export interface BuildingSummary {
  rooms: RoomAirResult[];
  totalSupplyM3h: number;
  totalExhaustM3h: number;
  imbalanceM3h: number;
  systems: SystemTotal[];
  errorCount: number;
  warningCount: number;
  /** Суммарные теплопотери здания, Вт. */
  totalHeatLossW: number;
  /** Суммарные явные теплоизбытки, Вт. */
  totalGainSensibleW: number;
  /** Суммарные полные теплоизбытки, Вт. */
  totalGainTotalW: number;
  /** Суммарные влагопоступления, кг/с. */
  totalMoistureKgS: number;
}

/** Сводка по зданию: расходы по помещениям, системы, баланс, нагрузки. */
export function summarizeBuilding(
  rooms: RoomRow[],
  floors: FloorRow[],
  climate: ClimateParams = defaultClimate(),
): BuildingSummary {
  const floorById = new Map(floors.map((f) => [f.id, f]));
  const results: RoomAirResult[] = rooms.map((room) => ({
    room,
    floor: floorById.get(room.floorId),
    result: calcRoomAir(room, climate),
    loads: calcRoomLoads(room, climate),
  }));

  let totalSupply = 0;
  let totalExhaust = 0;
  let errorCount = 0;
  let warningCount = 0;
  let totalHeatLossW = 0;
  let totalGainSensibleW = 0;
  let totalGainTotalW = 0;
  let totalMoistureKgS = 0;
  const systemMap = new Map<string, SystemTotal>();

  const addSystem = (code: string, kind: "supply" | "exhaust", flowM3h: number, roomId: string) => {
    const key = `${kind}:${code}`;
    const existing = systemMap.get(key);
    if (existing) {
      existing.flowM3h += flowM3h;
      existing.roomIds.push(roomId);
    } else {
      systemMap.set(key, { code, kind, flowM3h, roomIds: [roomId] });
    }
  };

  for (const { room, result, loads } of results) {
    if (loads?.ok && loads.value) {
      totalHeatLossW += loads.value.heatLossW;
      totalGainSensibleW += loads.value.gainSensibleW;
      totalGainTotalW += loads.value.gainTotalW;
      totalMoistureKgS += loads.value.moistureKgS;
    }
    if (!result.ok || !result.value) {
      errorCount++;
      continue;
    }
    const v = result.value;
    totalSupply += v.supplyM3h;
    totalExhaust += v.exhaustM3h;
    warningCount += result.warnings.length;
    if (v.supplyM3h > 0) {
      addSystem(room.supplySystem?.trim() || "П1", "supply", v.supplyM3h, room.id);
    }
    if (v.exhaustM3h > 0) {
      addSystem(room.exhaustSystem?.trim() || "В1", "exhaust", v.exhaustM3h, room.id);
    }
  }

  const systems = [...systemMap.values()].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "supply" ? -1 : 1;
    return a.code.localeCompare(b.code, "ru");
  });

  return {
    rooms: results,
    totalSupplyM3h: totalSupply,
    totalExhaustM3h: totalExhaust,
    imbalanceM3h: totalSupply - totalExhaust,
    systems,
    errorCount,
    warningCount,
    totalHeatLossW,
    totalGainSensibleW,
    totalGainTotalW,
    totalMoistureKgS,
  };
}

/** Текст пояснения по нагрузкам помещения для интерфейса и отчёта. */
export function roomLoadsText(loads: RoomLoadsSummary | undefined): string {
  if (!loads) return "—";
  return (
    `Теплопотери ${formatRu(loads.heatLossW / 1000, 2)} кВт; ` +
    `теплоизбытки явн. ${formatRu(loads.gainSensibleW / 1000, 2)} кВт / полн. ${formatRu(loads.gainTotalW / 1000, 2)} кВт; ` +
    `влага ${formatRu(loads.moistureGPerH / 1000, 3)} кг/ч`
  );
}
