/**
 * Октавный расчёт вентиляционного шума и подбор шумоглушителей (фаза 10).
 * Чистые функции без React, DOM и БД. Предельные уровни сверены с СП 51.13330.2011
 * (с изм. № 1–4), таблица 1; естественное затухание в прямых металлических
 * воздуховодах — по СП 271.1325800.2016, таблица 7.1. Универсальные формы
 * спектра вентилятора и распределения снижения глушителя по октавам СП 271
 * не задаёт — они остаются справочными допущениями (уточнять по паспортам).
 */

import { type CalcResult, type CalcStep, type NormativeRef, failure, success } from "./result";
import type { CatalogItemMeta, CatalogRef } from "./catalogRef";
import { formatRu } from "./units";
import { calcRoomAcoustics, type RoomAcousticsResult, type RoomFinishRow } from "./roomAcoustics";
import {
  ACOUSTICS_SOURCE,
  A_WEIGHTING_DB,
  DUCT_ATTENUATION_CLASSES,
  FAN_SPECTRUM_SHAPE_DB,
  HVAC_NOISE_CORRECTION_DB,
  OCTAVE_BAND_COUNT,
  OCTAVE_BANDS_HZ,
  SILENCER_SPECTRUM_SHAPE,
  TONAL_NOISE_CORRECTION_DB,
  getNoisePreset,
  type NoisePresetId,
} from "../norms/acoustics";

export interface AcousticInput {
  systemCode: string;
  name: string;
  /** Уровень звуковой мощности вентилятора по каталогу, дБА. */
  sourceDba: number;
  /** Паспортные октавные уровни звуковой мощности вентилятора 63…8000 Гц, дБ (если есть). */
  sourceOctavePowerDb?: number[];
  /** Поправка на число одинаковых источников/режим, дБ (например, 10·lg N). */
  sourceCorrectionDb?: number;
  /** Длина тракта от вентилятора до расчётного выпуска, м. */
  ductLengthM: number;
  /** Эквивалентный диаметр воздуховода для оценки естественного затухания, мм. */
  ductEquivalentDiameterMm: number;
  /** Расстояние от выпуска до расчётной точки, м. */
  receiverDistanceM: number;
  /** Количество однотипных выпусков. */
  terminalCount: number;
  /** Количество одинаковых глушителей последовательно. */
  silencerCount: number;
  /** Паспортное снижение шума глушителя, дБА. */
  silencerReductionDba: number;
  /** Паспортное вносимое снижение по октавам 63…8000 Гц, дБ (если есть). */
  silencerInsertionLossDb?: number[];
  /** Дополнительное затухание в сети (отводы, решётки и пр.), дБ по октавам. */
  extraAttenuationDb?: number[];
  /** Объём помещения, м³ — для учёта отражённого звука (факультативно). */
  roomVolumeM3?: number;
  /** Площадь ограждающих поверхностей помещения, м² (если не задана — оценивается по объёму). */
  roomSurfaceM2?: number;
  /** Средний коэффициент звукопоглощения помещения 0…1 (по умолчанию 0,2 — справочно). */
  meanAbsorption?: number;
  /** Пресет предельного уровня шума по СП 51.13330.2011. */
  presetId: NoisePresetId;
  /** Поправка −5 дБ для оборудования систем вентиляции (примечание 3). */
  applyHvacCorrection: boolean;
  /** Поправка −5 дБ на тональный/импульсный шум (примечание 4). */
  tonalCorrection?: boolean;
  /** Пользовательские пределы (переопределяют пресет), дБ. */
  customDbaLimit?: number;
  customOctaveLimitsDb?: number[];
  /** Расчётное помещение (привязка отделки и проверки). */
  roomId?: string;
  roomLabel?: string;
  /** Отделка помещения по поверхностям: площади и коэффициенты звукопоглощения по октавам. */
  roomFinishes?: RoomFinishRow[];
  /** Сеть воздуховодов для распространения шума до выпусков (снимок участков). */
  networkId?: string;
  networkLabel?: string;
  networkSections?: AcousticNetworkSection[];
  /** Дополнительные источники шума, суммируемые с основным. */
  extraSources?: AcousticExtraSource[];
}

/** Дополнительный источник шума (например, оборудование в сети/помещении). */
export interface AcousticExtraSource {
  id: string;
  label: string;
  /** Уровень звука, дБА. */
  sourceDba: number;
  /** Паспортные октавные уровни звуковой мощности 63…8000 Гц, дБ (если есть). */
  octavePowerDb?: number[];
}

export type AcousticTerminalKind = "grille" | "diffuser" | "equipment" | "outlet";

/** Участок сети для распространения октавных уровней шума до выпусков. */
export interface AcousticNetworkSection {
  id: string;
  name: string;
  parentId: string | null;
  lengthM: number;
  /** Эквивалентный диаметр для затухания по таблице 7.1 СП 271, мм. */
  equivalentDiameterMm: number;
  roomId?: string;
  roomLabel?: string;
  terminalKind?: AcousticTerminalKind;
  terminalLabel?: string;
  /** Дополнительное затухание на участке (например, глушитель), дБ по полосам. */
  extraAttenuationDb?: number[];
}

export interface NetworkNoiseTerminalResult {
  sectionId: string;
  name: string;
  kind: AcousticTerminalKind;
  terminalLabel: string;
  roomId?: string;
  roomLabel?: string;
  pathSectionIds: string[];
  /** Затухание в воздуховодах по пути к выпуску, дБ по полосам. */
  pathDuctAttenuationDb: number[];
  /** Полное затухание по пути (воздуховоды + доп. затухание участков), дБ. */
  pathAttenuationDb: number[];
  /** Октавные уровни звуковой мощности на выпуске, дБ. */
  terminalPowerDb: number[];
  terminalDba: number;
  /** Октавные уровни звукового давления в расчётной точке от этого выпуска, дБ. */
  receiverLpDb: number[];
  receiverDba: number;
  limitDb: number[];
  limitDba: number;
  marginDb: number[];
  marginDba: number;
  inTargetRoom: boolean;
}

export interface NetworkNoiseResult {
  terminals: NetworkNoiseTerminalResult[];
  includedTerminalIds: string[];
  targetRoomId?: string;
  targetRoomMatched: boolean;
  sourceCount: number;
  /** Суммарные октавные уровни звуковой мощности включённых выпусков, дБ. */
  summedPowerDb: number[];
  /** Суммарные октавные уровни звукового давления в расчётной точке, дБ. */
  summedLpDb: number[];
  summedDba: number;
  limitDb: number[];
  limitDba: number;
  marginDb: number[];
  marginDba: number;
  requiredReductionDb: number;
  requiredReductionDba: number;
  warnings: string[];
  steps: CalcStep[];
}

export interface NetworkNoiseInput {
  sections: AcousticNetworkSection[];
  /** Октавные уровни звуковой мощности на входе сети (после общих элементов), дБ. */
  sourcePowerDb: number[];
  /** Затухание от выпуска до расчётной точки по полосам, дБ (положительное). */
  receiverAttenuationDb: number[];
  limitDb: number[];
  limitDba: number;
  targetRoomId?: string;
  sourceCount?: number;
}

export interface AcousticCheck {
  code: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface AcousticResult {
  bandsHz: number[];
  /** Октавные уровни звуковой мощности источника, дБ. */
  sourcePowerDb: number[];
  ductAttenuationDb: number[];
  silencerAttenuationDb: number[];
  extraAttenuationDb: number[];
  /** Октавные уровни звуковой мощности на выпуске, дБ. */
  terminalPowerDb: number[];
  /** Оценка октавных уровней звукового давления в расчётной точке, дБ. */
  estimatedLpDb: number[];
  sourceDba: number;
  terminalDba: number;
  estimatedDba: number;
  limitDba: number;
  limitDb: number[];
  /** Запас по октавам (предел минус расчёт), дБ. */
  marginDb: number[];
  marginDba: number;
  /** Требуемое дополнительное снижение: максимум дефицита по октавам и по L_A, дБ. */
  requiredReductionDb: number;
  requiredReductionDba: number;
  presetLabel: string;
  /** Модель распространения звука: свободное поле или помещение с отражениями. */
  spreadingModel: "free-field" | "room";
  /** Постоянная помещения R = S·α/(1−α), м² (при учёте отражений); при отделке — на 500 Гц. */
  roomConstantM2: number | null;
  /** Постоянная помещения по октавным полосам (при расчёте по отделке), м². */
  roomConstantByBandM2: number[] | null;
  roomSurfaceM2Used: number | null;
  meanAbsorptionUsed: number | null;
  /** Акустика помещения по отделке: A и T по полосам (если задана отделка). */
  roomAcoustics: RoomAcousticsResult | null;
  /** Распространение шума по сети до выпусков (если задана сеть). */
  network: NetworkNoiseResult | null;
  usedCatalogSpectrum: boolean;
  checks: AcousticCheck[];
  steps: CalcStep[];
  warnings: string[];
}

const RHO = 1.2;

function isOctaveArray(value: number[] | undefined): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === OCTAVE_BAND_COUNT &&
    value.every((v) => Number.isFinite(v))
  );
}

function energySumBands(arrays: number[][]): number[] {
  return OCTAVE_BANDS_HZ.map((_f, i) => {
    let sum = 0;
    for (const arr of arrays) {
      const level = arr[i];
      if (level === undefined || !Number.isFinite(level)) continue;
      sum += Math.pow(10, level / 10);
    }
    return 10 * Math.log10(Math.max(sum, 1e-12));
  });
}

/** Октавные уровни звуковой мощности вентилятора по паспортному L_A, дБ. */
export function fanOctavePowerFromDba(dba: number): number[] {
  const raw = FAN_SPECTRUM_SHAPE_DB.map((offset, i) => offset + (A_WEIGHTING_DB[i] ?? 0));
  const sum = raw.reduce((s, v) => s + Math.pow(10, v / 10), 0);
  const total = 10 * Math.log10(Math.max(sum, 1e-12));
  return FAN_SPECTRUM_SHAPE_DB.map((offset) => dba + offset - total);
}

/** Суммарный уровень звука L_A по октавным уровням звукового давления, дБА. */
export function aWeightedLevelDb(octaveLevels: number[]): number {
  let sum = 0;
  for (let i = 0; i < OCTAVE_BAND_COUNT; i++) {
    const level = octaveLevels[i];
    if (level === undefined || !Number.isFinite(level)) continue;
    sum += Math.pow(10, (level + (A_WEIGHTING_DB[i] ?? 0)) / 10);
  }
  return 10 * Math.log10(Math.max(sum, 1e-12));
}

/** Естественное затухание в прямом металлическом воздуховоде, дБ/м (СП 271.1325800.2016, таблица 7.1, круглое сечение). */
export function ductAttenuationPerM(equivalentDiameterMm: number, bandIndex: number): number {
  const cls = DUCT_ATTENUATION_CLASSES.find((c) => equivalentDiameterMm <= c.maxMm) ?? DUCT_ATTENUATION_CLASSES[DUCT_ATTENUATION_CLASSES.length - 1]!;
  return cls.values[bandIndex] ?? 0;
}

/** Справочное октавное снижение шумоглушителя по паспортному снижению в дБА. */
export function silencerOctaveAttenuation(reductionDba: number, count: number): number[] {
  const n = Math.max(0, count);
  const d = Math.max(0, reductionDba);
  return SILENCER_SPECTRUM_SHAPE.map((shape) => d * shape * n);
}

function acousticRefs(): NormativeRef[] {
  return [
    {
      document: "СП 51.13330.2011",
      edition: "2011, с изменениями № 1–4",
      clause: "таблица 1, примечания 3–4",
      status: "verified",
    },
    {
      document: "СП 271.1325800.2016",
      edition: "2016",
      clause: "таблица 5.1; п. 7.2.1, таблица 7.1",
      status: "verified",
    },
  ];
}

/**
 * Распространение октавных уровней звуковой мощности по сети воздуховодов
 * до выпусков (решёток, диффузоров, оборудования) с затуханием по участкам
 * и суммированием уровней выпусков в расчётной точке.
 */
export function calcNetworkNoise(input: NetworkNoiseInput): NetworkNoiseResult | null {
  if (!isOctaveArray(input.sourcePowerDb)) return null;
  if (!Array.isArray(input.receiverAttenuationDb) || input.receiverAttenuationDb.length !== OCTAVE_BAND_COUNT) return null;
  if (!Array.isArray(input.limitDb) || input.limitDb.length !== OCTAVE_BAND_COUNT || !Number.isFinite(input.limitDba)) {
    return null;
  }
  const valid = input.sections.filter(
    (s) =>
      s &&
      typeof s.id === "string" &&
      s.id !== "" &&
      typeof s.name === "string" &&
      (s.parentId === null || typeof s.parentId === "string") &&
      Number.isFinite(s.lengthM) &&
      s.lengthM >= 0 &&
      Number.isFinite(s.equivalentDiameterMm) &&
      s.equivalentDiameterMm > 0,
  );
  if (valid.length === 0) return null;
  const byId = new Map(valid.map((s) => [s.id, s]));
  const children = new Map<string, string[]>();
  for (const s of valid) {
    if (s.parentId && byId.has(s.parentId)) {
      const arr = children.get(s.parentId) ?? [];
      arr.push(s.id);
      children.set(s.parentId, arr);
    }
  }
  const isTerminal = (s: AcousticNetworkSection): boolean => s.terminalKind !== undefined || (children.get(s.id)?.length ?? 0) === 0;

  interface Cumulative {
    pathIds: string[];
    duct: number[];
    total: number[];
  }
  const cumulative = new Map<string, Cumulative>();
  const visit = (id: string, pathIds: string[], ductAcc: number[], totalAcc: number[], stack: Set<string>): void => {
    if (stack.has(id)) return;
    const s = byId.get(id);
    if (!s) return;
    const ownDuct = OCTAVE_BANDS_HZ.map((_f, i) => ductAttenuationPerM(s.equivalentDiameterMm, i) * s.lengthM);
    const ownExtra = OCTAVE_BANDS_HZ.map((_f, i) => {
      const v = s.extraAttenuationDb?.[i];
      return v !== undefined && Number.isFinite(v) ? Math.max(0, v) : 0;
    });
    const nextDuct = ductAcc.map((v, i) => v + (ownDuct[i] ?? 0));
    const nextTotal = totalAcc.map((v, i) => v + (ownDuct[i] ?? 0) + (ownExtra[i] ?? 0));
    const nextPath = [...pathIds, id];
    cumulative.set(id, { pathIds: nextPath, duct: nextDuct, total: nextTotal });
    const nextStack = new Set(stack);
    nextStack.add(id);
    for (const child of children.get(id) ?? []) visit(child, nextPath, nextDuct, nextTotal, nextStack);
  };
  const roots = valid.filter((s) => !s.parentId || !byId.has(s.parentId));
  for (const root of roots) visit(root.id, [], new Array<number>(OCTAVE_BAND_COUNT).fill(0), new Array<number>(OCTAVE_BAND_COUNT).fill(0), new Set());
  for (const s of valid) {
    if (!cumulative.has(s.id)) {
      visit(s.id, [], new Array<number>(OCTAVE_BAND_COUNT).fill(0), new Array<number>(OCTAVE_BAND_COUNT).fill(0), new Set());
    }
  }

  const limits = input.limitDb.slice();
  const terminals: NetworkNoiseTerminalResult[] = [];
  for (const s of valid) {
    if (!isTerminal(s)) continue;
    const cum = cumulative.get(s.id);
    if (!cum) continue;
    const terminalPowerDb = input.sourcePowerDb.map((level, i) => level - (cum.total[i] ?? 0));
    const receiverLpDb = terminalPowerDb.map((level, i) => level - (input.receiverAttenuationDb[i] ?? 0));
    const terminalDba = aWeightedLevelDb(terminalPowerDb);
    const receiverDba = aWeightedLevelDb(receiverLpDb);
    const marginDb = receiverLpDb.map((level, i) => (limits[i] ?? 0) - level);
    const marginDba = input.limitDba - receiverDba;
    terminals.push({
      sectionId: s.id,
      name: s.name,
      kind: s.terminalKind ?? "outlet",
      terminalLabel: s.terminalLabel ?? s.name,
      roomId: s.roomId,
      roomLabel: s.roomLabel,
      pathSectionIds: cum.pathIds,
      pathDuctAttenuationDb: cum.duct,
      pathAttenuationDb: cum.total,
      terminalPowerDb,
      terminalDba,
      receiverLpDb,
      receiverDba,
      limitDb: limits,
      limitDba: input.limitDba,
      marginDb,
      marginDba,
      inTargetRoom: false,
    });
  }
  if (terminals.length === 0) return null;

  let included = terminals;
  let targetMatched = false;
  const warnings: string[] = [];
  if (input.targetRoomId) {
    const matching = terminals.filter((t) => t.roomId === input.targetRoomId);
    if (matching.length > 0) {
      included = matching;
      targetMatched = true;
    } else {
      warnings.push("В сети не найдено выпусков для выбранного помещения — суммирование выполнено по всем выпускам.");
    }
  }
  const includedIds = new Set(included.map((t) => t.sectionId));
  for (const t of terminals) t.inTargetRoom = includedIds.has(t.sectionId);

  const summedPowerDb = energySumBands(included.map((t) => t.terminalPowerDb));
  const summedLpDb = energySumBands(included.map((t) => t.receiverLpDb));
  const summedDba = aWeightedLevelDb(summedLpDb);
  const marginDb = summedLpDb.map((level, i) => (limits[i] ?? 0) - level);
  const marginDba = input.limitDba - summedDba;
  const requiredReductionDb = Math.max(0, ...summedLpDb.map((level, i) => level - (limits[i] ?? 0)));
  const requiredReductionDba = Math.max(0, summedDba - input.limitDba);

  const steps: CalcStep[] = [
    {
      formula: "L_w,вып = L_w,ист − ΣΔL_уч",
      substitution: `Участков: ${valid.length}; выпусков: ${terminals.length}; включено в суммирование: ${included.length}`,
      result: `${formatRu(terminals[0]?.terminalDba ?? 0, 1)} … ${formatRu(Math.max(...terminals.map((t) => t.terminalDba)), 1)}`,
      unit: "дБА",
      note: "Затухание по длине участков — по СП 271.1325800.2016, таблица 7.1; на каждом выпуске учтены участки пути от корня сети.",
    },
    {
      formula: "L_Σ = 10·lg Σ 10^(0,1·L_i)",
      substitution: `Суммирование по ${included.length} выпускам${targetMatched ? " выбранного помещения" : ""}`,
      result: `${formatRu(summedDba, 1)} дБА`,
      unit: "дБА",
      note: "Энергетическое суммирование октавных уровней выпусков (источников) в расчётной точке.",
    },
  ];

  warnings.push(
    "Распространение шума по сети: затухание в воздуховодах по длине участков — по СП 271.1325800.2016, таблица 7.1 (круглые металлические воздуховоды; прямоугольные участки приведены к эквивалентному диаметру, теплоизоляция не учитывается); местные сопротивления, ответвления и генерация в решётках не рассчитываются.",
  );
  if (input.sourceCount !== undefined && input.sourceCount > 1) {
    warnings.push(`В расчёте суммировано источников: ${Math.max(1, Math.round(input.sourceCount))}; их октавные уровни мощности суммированы энергетически.`);
  }
  if (input.targetRoomId && targetMatched) {
    // сумма ограничена выпусками выбранного помещения
  }

  return {
    terminals,
    includedTerminalIds: included.map((t) => t.sectionId),
    targetRoomId: input.targetRoomId,
    targetRoomMatched: targetMatched,
    sourceCount: Math.max(1, Math.round(input.sourceCount ?? 1)),
    summedPowerDb,
    summedLpDb,
    summedDba,
    limitDb: limits,
    limitDba: input.limitDba,
    marginDb,
    marginDba,
    requiredReductionDb,
    requiredReductionDba,
    warnings,
    steps,
  };
}

export function calcSystemAcoustics(input: AcousticInput): CalcResult<AcousticResult> {
  const unit = "дБА";
  const bad = (code: string, message: string) => failure<AcousticResult>(code, message, unit);

  if (!Number.isFinite(input.sourceDba) || input.sourceDba < 0) {
    return bad("BAD_SOURCE", "Уровень звуковой мощности источника должен быть неотрицательным числом, дБА.");
  }
  if (!Number.isFinite(input.ductLengthM) || input.ductLengthM < 0) {
    return bad("BAD_DUCT", "Длина воздуховода должна быть неотрицательным числом, м.");
  }
  if (!Number.isFinite(input.ductEquivalentDiameterMm) || input.ductEquivalentDiameterMm <= 0) {
    return bad("BAD_DUCT", "Эквивалентный диаметр воздуховода должен быть положительным числом, мм.");
  }
  if (!Number.isFinite(input.receiverDistanceM) || input.receiverDistanceM <= 0) {
    return bad("BAD_DISTANCE", "Расстояние до расчётной точки должно быть положительным числом, м.");
  }
  if (!Number.isFinite(input.terminalCount) || input.terminalCount < 1) {
    return bad("BAD_TERMINALS", "Количество выпусков должно быть не меньше 1.");
  }
  if (!Number.isFinite(input.silencerCount) || input.silencerCount < 0) {
    return bad("BAD_SILENCER", "Количество шумоглушителей не может быть отрицательным.");
  }
  if (!Number.isFinite(input.silencerReductionDba) || input.silencerReductionDba < 0) {
    return bad("BAD_SILENCER", "Снижение шума глушителя должно быть неотрицательным числом, дБА.");
  }
  if (input.extraAttenuationDb && input.extraAttenuationDb.length !== OCTAVE_BAND_COUNT) {
    return bad("BAD_EXTRA", "Дополнительное затухание должно быть задано по 8 октавным полосам (63…8000 Гц).");
  }

  const hasFinishes = Array.isArray(input.roomFinishes) && input.roomFinishes.length > 0;
  let roomAcoustics: RoomAcousticsResult | null = null;
  let roomAcousticsWarnings: string[] = [];
  if (hasFinishes) {
    if (!(input.roomVolumeM3 !== undefined && Number.isFinite(input.roomVolumeM3) && input.roomVolumeM3 > 0)) {
      return bad("BAD_ROOM", "Для расчёта акустики помещения по отделке задайте объём помещения, м³.");
    }
    const roomCalc = calcRoomAcoustics({
      roomId: input.roomId,
      roomLabel: input.roomLabel,
      volumeM3: input.roomVolumeM3,
      finishes: input.roomFinishes ?? [],
    });
    if (!roomCalc.ok || !roomCalc.value) {
      return bad("BAD_FINISHES", roomCalc.errors[0]?.message ?? "Проверьте исходные данные отделки помещения.");
    }
    roomAcoustics = roomCalc.value;
    roomAcousticsWarnings = roomCalc.warnings.map((w) => w.message);
  }

  const extraSources: AcousticExtraSource[] = Array.isArray(input.extraSources) ? input.extraSources : [];
  for (const es of extraSources) {
    if (!Number.isFinite(es.sourceDba) || es.sourceDba < 0) {
      return bad("BAD_SOURCE", `Дополнительный источник «${es.label || es.id}»: уровень звука должен быть неотрицательным числом, дБА.`);
    }
    if (es.octavePowerDb !== undefined && !isOctaveArray(es.octavePowerDb)) {
      return bad("BAD_SOURCE", `Дополнительный источник «${es.label || es.id}»: октавный спектр должен содержать ${OCTAVE_BAND_COUNT} чисел.`);
    }
  }

  const sourceCorrection = input.sourceCorrectionDb ?? 0;
  if (!Number.isFinite(sourceCorrection)) {
    return bad("BAD_SOURCE", "Поправка к источнику должна быть числом, дБ.");
  }

  const preset = getNoisePreset(input.presetId);
  const baseLimits =
    input.customOctaveLimitsDb && input.customOctaveLimitsDb.length === OCTAVE_BAND_COUNT && input.customOctaveLimitsDb.every((v) => Number.isFinite(v))
      ? input.customOctaveLimitsDb.slice()
      : preset.octaveLimitsDb.slice();
  let baseDbaLimit = input.customDbaLimit !== undefined && Number.isFinite(input.customDbaLimit) ? input.customDbaLimit : preset.dbaLimit;

  let correctionDb = 0;
  if (input.applyHvacCorrection) correctionDb += HVAC_NOISE_CORRECTION_DB;
  if (input.tonalCorrection) correctionDb += TONAL_NOISE_CORRECTION_DB;
  const limitDb = baseLimits.map((v) => v + correctionDb);
  baseDbaLimit += correctionDb;

  const usedCatalogSpectrum = isOctaveArray(input.sourceOctavePowerDb);
  const primarySourcePowerDb = usedCatalogSpectrum
    ? input.sourceOctavePowerDb!.map((v) => v + sourceCorrection)
    : fanOctavePowerFromDba(input.sourceDba + sourceCorrection);
  const extraPowerArrays: number[][] = [];
  let extraReferenceSpectrumCount = 0;
  for (const es of extraSources) {
    if (isOctaveArray(es.octavePowerDb)) {
      extraPowerArrays.push(es.octavePowerDb.slice());
    } else {
      extraPowerArrays.push(fanOctavePowerFromDba(es.sourceDba));
      extraReferenceSpectrumCount++;
    }
  }
  const allSourcePowerArrays = [primarySourcePowerDb, ...extraPowerArrays];
  const sourcePowerDb = allSourcePowerArrays.length > 1 ? energySumBands(allSourcePowerArrays) : primarySourcePowerDb;
  const sourceDbaUsed = allSourcePowerArrays.length > 1 ? aWeightedLevelDb(sourcePowerDb) : input.sourceDba + sourceCorrection;
  const ductAttenuationDb = OCTAVE_BANDS_HZ.map((_f, i) => ductAttenuationPerM(input.ductEquivalentDiameterMm, i) * input.ductLengthM);
  const silencerAttenuationDb = isOctaveArray(input.silencerInsertionLossDb)
    ? input.silencerInsertionLossDb.map((v) => Math.max(0, v) * Math.max(0, input.silencerCount))
    : silencerOctaveAttenuation(input.silencerReductionDba, input.silencerCount);
  const extraAttenuationDb = Array.from({ length: OCTAVE_BAND_COUNT }, (_v, i) => Math.max(0, input.extraAttenuationDb?.[i] ?? 0));

  // Модель распространения: свободное поле (полусфера, Q = 2) или помещение с отражениями.
  const roomRequested =
    (input.roomVolumeM3 !== undefined && input.roomVolumeM3 > 0) ||
    (input.roomSurfaceM2 !== undefined && input.roomSurfaceM2 > 0);
  let roomConstantM2: number | null = null;
  let roomConstantByBandM2: number[] | null = null;
  let roomSurfaceM2Used: number | null = null;
  let meanAbsorptionUsed: number | null = null;
  let spreadingModel: "free-field" | "room" = "free-field";
  if (roomAcoustics) {
    const surface = roomAcoustics.totalSurfaceM2;
    const byBand = roomAcoustics.meanAbsorption.map((rawAlpha) => {
      let alpha = rawAlpha;
      if (!(alpha > 0.001) || alpha >= 0.99) alpha = 0.2;
      return (surface * alpha) / (1 - alpha);
    });
    roomConstantByBandM2 = byBand;
    roomConstantM2 = byBand[3] ?? null;
    roomSurfaceM2Used = surface;
    meanAbsorptionUsed = roomAcoustics.meanAbsorption[3] ?? roomAcoustics.meanAbsorption[0] ?? 0.2;
    spreadingModel = "room";
  } else if (roomRequested) {
    let surface = input.roomSurfaceM2 !== undefined && input.roomSurfaceM2 > 0 ? input.roomSurfaceM2 : 0;
    if (surface <= 0 && input.roomVolumeM3 !== undefined && input.roomVolumeM3 > 0) {
      surface = 6 * Math.pow(input.roomVolumeM3, 2 / 3); // оценка по кубу, справочно
    }
    let alpha = input.meanAbsorption !== undefined && Number.isFinite(input.meanAbsorption) ? input.meanAbsorption : 0.2;
    if (!(alpha > 0.001) || alpha >= 0.99) alpha = 0.2;
    if (surface > 0) {
      roomConstantM2 = (surface * alpha) / (1 - alpha);
      roomConstantByBandM2 = Array.from({ length: OCTAVE_BAND_COUNT }, () => roomConstantM2 ?? 0);
      roomSurfaceM2Used = surface;
      meanAbsorptionUsed = alpha;
      spreadingModel = "room";
    }
  }
  const r = Math.max(1, input.receiverDistanceM);
  const directFactor = 2 / (4 * Math.PI * r * r);
  const receiverAttenuationDb = OCTAVE_BANDS_HZ.map((_f, i) => {
    const roomR = roomConstantByBandM2?.[i] ?? null;
    const factor = spreadingModel === "room" && roomR ? directFactor + 4 / roomR : directFactor;
    return -10 * Math.log10(Math.max(factor, 1e-12));
  });
  const countCorrectionDb = 10 * Math.log10(Math.max(1, input.terminalCount));
  const legacyTerminalPowerDb = sourcePowerDb.map(
    (level, i) => level - (ductAttenuationDb[i] ?? 0) - (silencerAttenuationDb[i] ?? 0) - (extraAttenuationDb[i] ?? 0),
  );
  const legacyEstimatedLpDb = legacyTerminalPowerDb.map((level, i) => level + countCorrectionDb - (receiverAttenuationDb[i] ?? 0));

  let terminalPowerDb = legacyTerminalPowerDb;
  let estimatedLpDb = legacyEstimatedLpDb;
  let effectiveDuctAttenuationDb = ductAttenuationDb;
  let network: NetworkNoiseResult | null = null;
  let networkFallbackReason: string | null = null;
  if (input.networkSections && input.networkSections.length > 0) {
    const sourceForNetwork = sourcePowerDb.map(
      (level, i) => level - (silencerAttenuationDb[i] ?? 0) - (extraAttenuationDb[i] ?? 0),
    );
    const net = calcNetworkNoise({
      sections: input.networkSections,
      sourcePowerDb: sourceForNetwork,
      receiverAttenuationDb,
      limitDb,
      limitDba: baseDbaLimit,
      targetRoomId: input.roomId,
      sourceCount: allSourcePowerArrays.length,
    });
    if (net && net.includedTerminalIds.length > 0) {
      network = net;
      terminalPowerDb = net.summedPowerDb;
      estimatedLpDb = net.summedLpDb;
      const includedSet = new Set(net.includedTerminalIds);
      const includedTerms = net.terminals.filter((t) => includedSet.has(t.sectionId));
      const loudest = includedTerms.reduce<NetworkNoiseTerminalResult | null>(
        (best, t) => (best === null || t.receiverDba > best.receiverDba ? t : best),
        null,
      );
      if (loudest) effectiveDuctAttenuationDb = loudest.pathDuctAttenuationDb;
    } else {
      networkFallbackReason = "Сеть не содержит выпусков с заданными участками — расчёт выполнен по одиночному тракту.";
    }
  }

  const terminalDba = aWeightedLevelDb(terminalPowerDb);
  const estimatedDba = aWeightedLevelDb(estimatedLpDb);
  const marginDb = estimatedLpDb.map((level, i) => (limitDb[i] ?? 0) - level);
  const marginDba = baseDbaLimit - estimatedDba;
  const requiredReductionDb = Math.max(0, ...estimatedLpDb.map((level, i) => level - (limitDb[i] ?? 0)));
  const requiredReductionDba = Math.max(0, estimatedDba - baseDbaLimit);

  const octavesOk = requiredReductionDb <= 0.05;
  const dbaOk = requiredReductionDba <= 0.05;

  const steps: CalcStep[] = [
    {
      formula: "L_w(окт) = L_A + Δ_спектр − нормировка",
      substitution: `L_A = ${formatRu(sourceDbaUsed, 1)} дБА${extraSources.length > 0 ? ` (источников: ${allSourcePowerArrays.length}, суммирование по мощности)` : ""}; 8 октав 63…8000 Гц`,
      result: `${formatRu(sourcePowerDb[0] ?? 0, 1)} … ${formatRu(sourcePowerDb[OCTAVE_BAND_COUNT - 1] ?? 0, 1)}`,
      unit: "дБ",
      note: usedCatalogSpectrum
        ? "Использованы паспортные октавные уровни звуковой мощности из каталога."
        : "Справочная форма спектра вентилятора (СП 271 не задаёт универсальную форму: таблица 6.1, прил. Б); при наличии паспортных октавных уровней заменить.",
    },
  ];
  if (roomAcoustics) {
    steps.push({
      formula: "A_i = Σ(α_ij · S_j); T_i = 0,161 · V / A_i",
      substitution: `V = ${formatRu(roomAcoustics.volumeM3, 1)} м³; S = ${formatRu(roomAcoustics.totalSurfaceM2, 1)} м²; строк отделки: ${roomAcoustics.finishCount}`,
      result: `A(500) = ${formatRu(roomAcoustics.equivalentAbsorptionAreaM2[3] ?? 0, 2)} м²; T(500) = ${roomAcoustics.reverberationTimeSec[3] !== null ? formatRu(roomAcoustics.reverberationTimeSec[3] ?? 0, 2) : "—"} с`,
      unit: "м²; с",
      note: "Формула Сэбина; коэффициенты звукопоглощения отделки — справочные, требуют сверки.",
    });
  }
  if (network) {
    steps.push({
      formula: "L_w,вып = L_w,ист − ΔL_глуш − ΔL_доп − ΣΔL_уч; L_Σ = 10·lg Σ 10^(0,1·L_i)",
      substitution: `Выпусков в сети: ${network.terminals.length}; включено в расчёт: ${network.includedTerminalIds.length}; источников: ${network.sourceCount}`,
      result: `${formatRu(estimatedLpDb[0] ?? 0, 1)} … ${formatRu(estimatedLpDb[OCTAVE_BAND_COUNT - 1] ?? 0, 1)}; L_A = ${formatRu(estimatedDba, 1)}`,
      unit: "дБ",
    });
  } else {
    steps.push({
      formula: "ΔL_возд = l · ΔL_уд(d_экв)",
      substitution: `l = ${formatRu(input.ductLengthM, 1)} м; d_экв = ${formatRu(input.ductEquivalentDiameterMm, 0)} мм`,
      result: `${formatRu(ductAttenuationDb[0] ?? 0, 1)} … ${formatRu(ductAttenuationDb[OCTAVE_BAND_COUNT - 1] ?? 0, 1)}`,
      unit: "дБ",
    });
  }
  steps.push(
    {
      formula: "ΔL_глуш = ΔL_пасп · k_окт · n",
      substitution: `ΔL_пасп = ${formatRu(input.silencerReductionDba, 1)} дБА; n = ${input.silencerCount}`,
      result: `${formatRu(silencerAttenuationDb[0] ?? 0, 1)} … ${formatRu(silencerAttenuationDb[OCTAVE_BAND_COUNT - 1] ?? 0, 1)}`,
      unit: "дБ",
    },
    {
      formula: network
        ? "L_p = 10·lg Σ 10^((L_w,вып − ΔL_поля)/10)"
        : "L_p = L_w − ΔL_сеть + 10·lg N + 10·lg(Q/(4πr²) + 4/R) [Q = 2]",
      substitution: network
        ? `выпусков включено: ${network.includedTerminalIds.length}; r = ${formatRu(input.receiverDistanceM, 1)} м; ${
            roomAcoustics
              ? `отделка: S = ${formatRu(roomAcoustics.totalSurfaceM2, 1)} м², R(500) = ${formatRu(roomConstantM2 ?? 0, 1)} м², T(500) = ${roomAcoustics.reverberationTimeSec[3] !== null ? formatRu(roomAcoustics.reverberationTimeSec[3] ?? 0, 2) : "—"} с`
              : spreadingModel === "room" && roomConstantM2
                ? `R = ${formatRu(roomConstantM2, 1)} м²`
                : "свободное поле, отражения не учитываются"
          }`
        : `N = ${input.terminalCount}; r = ${formatRu(input.receiverDistanceM, 1)} м; ${
            roomAcoustics
              ? `отделка: S = ${formatRu(roomAcoustics.totalSurfaceM2, 1)} м², R(500) = ${formatRu(roomConstantM2 ?? 0, 1)} м², T(500) = ${roomAcoustics.reverberationTimeSec[3] !== null ? formatRu(roomAcoustics.reverberationTimeSec[3] ?? 0, 2) : "—"} с`
              : spreadingModel === "room" && roomConstantM2
                ? `R = ${formatRu(roomConstantM2, 1)} м² (S = ${formatRu(roomSurfaceM2Used ?? 0, 1)} м², α = ${formatRu(meanAbsorptionUsed ?? 0, 2)})`
                : "свободное поле, отражения не учитываются"
          }`,
      result: `${formatRu(estimatedLpDb[0] ?? 0, 1)} … ${formatRu(estimatedLpDb[OCTAVE_BAND_COUNT - 1] ?? 0, 1)}; L_A = ${formatRu(estimatedDba, 1)}`,
      unit: "дБ",
    },
    {
      formula: "L_A ≤ L_А,доп и L_p(окт) ≤ L_доп(окт)",
      substitution: `L_А,доп = ${formatRu(baseDbaLimit, 0)} дБА (${preset.label}${correctionDb !== 0 ? `, поправка ${formatRu(correctionDb, 0)} дБ` : ""})`,
      result: dbaOk && octavesOk ? "выполняется" : `дефицит ${formatRu(Math.max(requiredReductionDba, requiredReductionDb), 1)} дБ`,
      unit: "",
    },
  );

  const warnings: string[] = [];
  if (!usedCatalogSpectrum) {
    warnings.push("Октавный спектр вентилятора восстановлен по паспортному уровню звука по справочной форме (СП 271 не задаёт универсальную форму: таблица 6.1, прил. Б); при наличии октавных уровней источника расчёт уточнить.");
  }
  if (extraSources.length > 0) {
    warnings.push(
      `Дополнительные источники (${extraSources.length}) суммированы с основным по звуковой мощности (10·lg Σ 10^(0,1·L)); ${extraReferenceSpectrumCount > 0 ? "для источников без паспортного октавного спектра применена справочная форма спектра вентилятора; " : ""}проверьте октавные спектры по паспортам оборудования.`,
    );
  }
  if (network) {
    warnings.push(...network.warnings);
    if (networkFallbackReason) warnings.push(networkFallbackReason);
  } else {
    warnings.push("Естественное затухание в воздуховодах принято по СП 271.1325800.2016, таблица 7.1 (круглые металлические воздуховоды; прямоугольное сечение и теплоизоляция не учитываются). Распределение снижения глушителя по октавам — справочное (прил. В СП 271 даёт таблицы В.1–В.4 для конкретных типоразмеров); уточнить по паспортам.");
    if (networkFallbackReason) warnings.push(networkFallbackReason);
  }
  warnings.push("Учтено только затухание по длине воздуховода/участков, глушителю и дополнительное затухание; шум дросселей, отводов и генерация в решётках не рассчитываются.");
  if (roomAcoustics) {
    warnings.push(
      `Акустика помещения рассчитана по отделке: S = ${formatRu(roomAcoustics.totalSurfaceM2, 1)} м²; A(500) = ${formatRu(roomAcoustics.equivalentAbsorptionAreaM2[3] ?? 0, 2)} м²; T(500) = ${roomAcoustics.reverberationTimeSec[3] !== null ? formatRu(roomAcoustics.reverberationTimeSec[3] ?? 0, 2) : "—"} с; постоянная помещения R учтена по полосам. Коэффициенты звукопоглощения отделки — справочные, требуют сверки с паспортами материалов.`,
    );
    warnings.push(...roomAcousticsWarnings);
  } else if (spreadingModel === "room" && roomConstantM2 !== null) {
    warnings.push(
      `Учтён отражённый звук помещения: R = ${formatRu(roomConstantM2, 1)} м²${input.roomSurfaceM2 === undefined ? " (площадь поверхностей оценена по объёму как 6·V^(2/3))" : ""}; коэффициент звукопоглощения α = ${formatRu(meanAbsorptionUsed ?? 0, 2)} — справочно, уточнить по отделке помещения.`,
    );
  } else {
    warnings.push("Помещение не задано: уровень звука оценён по свободному полю, отражения и звукопоглощение помещения не учитываются.");
  }
  if (input.silencerCount > 0 && input.silencerReductionDba <= 0 && !isOctaveArray(input.silencerInsertionLossDb)) {
    warnings.push("Указано количество глушителей, но снижение шума равно нулю — проверьте паспортное значение.");
  }

  const checks: AcousticCheck[] = [
    {
      code: "dba",
      title: "Уровень звука L_A в расчётной точке",
      ok: dbaOk,
      message: `Расчётный ${formatRu(estimatedDba, 1)} дБА, предел ${formatRu(baseDbaLimit, 0)} дБА, запас ${formatRu(marginDba, 1)} дБ.`,
    },
    {
      code: "octaves",
      title: "Октавные уровни звукового давления",
      ok: octavesOk,
      message: octavesOk
        ? "Все октавные уровни в пределах допустимых."
        : `Требуется дополнительное снижение не менее ${formatRu(requiredReductionDb, 1)} дБ в полосе ${peakBandLabel(estimatedLpDb, limitDb)}.`,
    },
  ];

  const value: AcousticResult = {
    bandsHz: [...OCTAVE_BANDS_HZ],
    sourcePowerDb,
    ductAttenuationDb: effectiveDuctAttenuationDb,
    silencerAttenuationDb,
    extraAttenuationDb,
    terminalPowerDb,
    estimatedLpDb,
    sourceDba: sourceDbaUsed,
    terminalDba,
    estimatedDba,
    limitDba: baseDbaLimit,
    limitDb,
    marginDb,
    marginDba,
    requiredReductionDb,
    requiredReductionDba,
    presetLabel: preset.label,
    spreadingModel,
    roomConstantM2,
    roomConstantByBandM2,
    roomSurfaceM2Used,
    meanAbsorptionUsed,
    roomAcoustics,
    network,
    usedCatalogSpectrum,
    checks,
    steps,
    warnings,
  };

  return success(value, unit, steps, {
    refs: acousticRefs(),
    warnings: warnings.map((message, i) => ({ code: `ACOUSTICS_WARN_${i + 1}`, message })),
    applicability: [ACOUSTICS_SOURCE],
  });
}

function peakBandLabel(levels: number[], limits: number[]): string {
  let best = 0;
  let deficit = -Infinity;
  for (let i = 0; i < levels.length; i++) {
    const d = (levels[i] ?? 0) - (limits[i] ?? 0);
    if (d > deficit) {
      deficit = d;
      best = i;
    }
  }
  return `${OCTAVE_BANDS_HZ[best] ?? 0} Гц`;
}

// --- Подбор шумоглушителей ------------------------------------------------------

export interface SilencerCandidate extends CatalogItemMeta {
  id: string;
  brand: string;
  model: string;
  name: string;
  shape?: "round" | "rect";
  diameterMm?: number;
  widthMm?: number;
  heightMm?: number;
  lengthMm: number;
  ratedFlowM3h?: number;
  pressureDropPa?: number;
  noiseReductionDba?: number;
  /** Паспортное вносимое снижение по октавам 63…8000 Гц, дБ (если есть). */
  insertionLossDb?: number[];
  maxVelocityMs?: number;
  priceRub?: number;
  source: string;
  date: string;
  demo?: boolean;
  catalogName?: string;
  catalogRef?: CatalogRef;
}

export interface SilencerSelectionOptions {
  /** Расход системы, м³/ч — для проверки скорости и номинального расхода. */
  flowM3h: number;
  /** Эквивалентный диаметр воздуховода, мм — для проверки типоразмера. */
  ductEquivalentDiameterMm?: number;
  /** Количество глушителей последовательно (по умолчанию 1). */
  count?: number;
}

export interface SilencerCandidateResult {
  item: SilencerCandidate;
  ok: boolean;
  issues: string[];
  warnings: string[];
  velocityMs: number | null;
  velocityOk: boolean;
  flowOk: boolean;
  sizeMatchOk: boolean;
  pressureDropPa: number;
  achievedReductionDba: number;
  estimatedDba: number | null;
  requiredReductionDba: number;
  acoustics: AcousticResult | null;
  steps: CalcStep[];
}

export function silencerFlowAreaM2(item: SilencerCandidate): number | null {
  if (item.shape === "round" && item.diameterMm && item.diameterMm > 0) {
    const d = item.diameterMm / 1000;
    return (Math.PI * d * d) / 4;
  }
  if (item.shape === "rect" && item.widthMm && item.heightMm && item.widthMm > 0 && item.heightMm > 0) {
    return (item.widthMm / 1000) * (item.heightMm / 1000);
  }
  return null;
}

function evaluateSilencer(
  item: SilencerCandidate,
  input: AcousticInput,
  options: SilencerSelectionOptions,
  baseEstimatedDba: number | null,
): SilencerCandidateResult {
  const count = Math.max(1, Math.round(options.count ?? 1));
  const issues: string[] = [];
  const warnings: string[] = [];
  const reduction = item.noiseReductionDba ?? 0;

  const area = silencerFlowAreaM2(item);
  const velocityMs = area && area > 0 && options.flowM3h >= 0 ? options.flowM3h / 3600 / area : null;
  const velocityOk =
    velocityMs === null || item.maxVelocityMs === undefined || item.maxVelocityMs <= 0
      ? true
      : velocityMs <= item.maxVelocityMs + 1e-6;
  const flowOk =
    item.ratedFlowM3h !== undefined && item.ratedFlowM3h > 0
      ? options.flowM3h <= item.ratedFlowM3h * 1.2 + 1e-6
      : true;

  let sizeMatchOk = true;
  if (
    item.shape === "round" &&
    item.diameterMm !== undefined &&
    options.ductEquivalentDiameterMm !== undefined &&
    options.ductEquivalentDiameterMm > 0
  ) {
    const tolerance = Math.max(20, options.ductEquivalentDiameterMm * 0.1);
    sizeMatchOk = Math.abs(item.diameterMm - options.ductEquivalentDiameterMm) <= tolerance;
    if (!sizeMatchOk) {
      warnings.push(
        `Типоразмер глушителя (⌀ ${formatRu(item.diameterMm, 0)} мм) отличается от воздуховода (⌀ ${formatRu(options.ductEquivalentDiameterMm, 0)} мм) — предусмотреть переход.`,
      );
    }
  }

  if (!(reduction > 0)) {
    issues.push("Не задано паспортное снижение шума (дБА).");
  }
  if (velocityMs !== null && !velocityOk) {
    issues.push(
      `Скорость в глушителе ${formatRu(velocityMs, 2)} м/с выше допустимой ${formatRu(item.maxVelocityMs ?? 0, 1)} м/с.`,
    );
  }
  if (!flowOk && item.ratedFlowM3h !== undefined) {
    issues.push(
      `Расход ${formatRu(options.flowM3h, 0)} м³/ч выше номинального ${formatRu(item.ratedFlowM3h, 0)} м³/ч более чем на 20 %.`,
    );
  }

  const calc = calcSystemAcoustics({
    ...input,
    silencerCount: count,
    silencerReductionDba: reduction,
    silencerInsertionLossDb: item.insertionLossDb,
  });
  const acoustics = calc.ok ? calc.value : null;
  if (!calc.ok || !acoustics) {
    issues.push(`Ошибка расчёта: ${calc.errors[0]?.message ?? "не удалось выполнить расчёт"}`);
  } else if (!acoustics.checks.every((c) => c.ok)) {
    issues.push(
      `Не обеспечивает предельные уровни: дефицит ${formatRu(acoustics.requiredReductionDb, 1)} дБ по октавам / ${formatRu(acoustics.requiredReductionDba, 1)} дБА.`,
    );
  }

  const estimatedDba = acoustics ? acoustics.estimatedDba : null;
  const achievedReductionDba =
    baseEstimatedDba !== null && estimatedDba !== null ? Math.max(0, baseEstimatedDba - estimatedDba) : 0;
  const ok = reduction > 0 && acoustics !== null && acoustics.checks.every((c) => c.ok) && velocityOk && flowOk;
  const pressureDropPa = Math.max(0, item.pressureDropPa ?? 0) * count;

  if (acoustics) {
    warnings.push(...acoustics.warnings.filter((w) => !warnings.includes(w)));
  }

  return {
    item,
    ok,
    issues,
    warnings,
    velocityMs,
    velocityOk,
    flowOk,
    sizeMatchOk,
    pressureDropPa,
    achievedReductionDba,
    estimatedDba,
    requiredReductionDba: acoustics?.requiredReductionDba ?? 0,
    acoustics,
    steps: [
      {
        formula: "v = L / (3600 · F_жив)",
        substitution: `L = ${formatRu(options.flowM3h, 0)} м³/ч; F = ${area !== null ? formatRu(area, 4) : "—"} м²`,
        result: velocityMs !== null ? formatRu(velocityMs, 2) : "—",
        unit: "м/с",
      },
      {
        formula: "L_A = L_A(без глушителя) − ΔL_глуш",
        substitution: `ΔL_пасп = ${formatRu(reduction, 1)} дБА; n = ${count}`,
        result: estimatedDba !== null ? formatRu(estimatedDba, 1) : "—",
        unit: "дБА",
      },
    ],
  };
}

/** Подбор шумоглушителей из каталога: проверка акустики, скорости, расхода и типоразмера. */
export function selectSilencers(
  candidates: SilencerCandidate[],
  input: AcousticInput,
  options: SilencerSelectionOptions,
): SilencerCandidateResult[] {
  const baseCalc = calcSystemAcoustics({ ...input, silencerCount: 0, silencerReductionDba: 0 });
  const baseDba = baseCalc.ok && baseCalc.value ? baseCalc.value.estimatedDba : null;
  const results = candidates.map((item) => evaluateSilencer(item, input, options, baseDba));
  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    const ea = a.estimatedDba ?? Number.POSITIVE_INFINITY;
    const eb = b.estimatedDba ?? Number.POSITIVE_INFINITY;
    if (Math.abs(ea - eb) > 1e-6) return ea - eb;
    if (a.pressureDropPa !== b.pressureDropPa) return a.pressureDropPa - b.pressureDropPa;
    return a.item.model.localeCompare(b.item.model, "ru", { numeric: true });
  });
  return results;
}

export const ACOUSTICS_AIR_DENSITY = RHO;
