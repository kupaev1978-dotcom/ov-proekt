/**
 * Импорт и экспорт каталогов оборудования (CSV / XLSX / JSON) и шаблоны.
 * Валидация строк с понятными сообщениями на русском.
 */

import { csvEscape, parseCsv } from "../io/csv";
import { parseXlsxRows } from "../io/xlsx";
import { CATALOG_VERIFICATION_LABELS, type CatalogVerificationStatus } from "../core/catalogRef";
import {
  AHU_SECTION_LABELS,
  CATALOG_KINDS,
  COIL_KIND_LABELS,
  COIL_MEDIUM_LABELS,
  CURTAIN_MOUNTING_LABELS,
  CURTAIN_TYPE_LABELS,
  FAN_EXECUTION_LABELS,
  FAN_TYPE_LABELS,
  GRILLE_TYPE_LABELS,
  INDOOR_UNIT_TYPE_LABELS,
  PUMP_TYPE_LABELS,
  VALVE_TYPE_LABELS,
  VRF_COMPONENT_LABELS,
  type AhuItem,
  type AhuSectionKind,
  type AhuSectionSpec,
  type CatalogItem,
  type CatalogKind,
  type CatalogRecord,
  type ChillerItem,
  type CoilItem,
  type CoilKind,
  type CoilMedium,
  type CurtainItem,
  type CurtainMounting,
  type CurtainType,
  type FanCurvePoint,
  type FanExecution,
  type FanItem,
  type FanType,
  type FanCoilItem,
  type FilterItem,
  type GrilleItem,
  type GrilleType,
  type IndoorUnitType,
  type PumpCurvePoint,
  type PumpItem,
  type PumpType,
  type SilencerItem,
  type SplitItem,
  type ValveItem,
  type ValveSettingPoint,
  type ValveType,
  type VrfComponent,
  type VrfItem,
} from "./schema";
import { DEMO_CATALOGS } from "./demo";
import { withCatalogChecksum } from "./checksum";

export interface CatalogMetaInput {
  id?: string;
  name?: string;
  manufacturer?: string;
  source?: string;
  sourceUrl?: string;
  date?: string;
  version?: string;
  documentRevision?: string;
  verifiedAt?: string;
  verificationStatus?: CatalogVerificationStatus;
  demo?: boolean;
}

export interface CatalogImportResult {
  catalog: CatalogRecord | null;
  /** Дополнительные каталоги, если импорт разделён по статусу проверки или признаку «демо». */
  additionalCatalogs?: CatalogRecord[];
  issues: string[];
}

interface ColumnDef {
  key: string;
  label: string;
}

const FAN_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "fanType", label: "Тип" },
  { key: "execution", label: "Исполнение" },
  { key: "flowMaxM3h", label: "Расход макс, м³/ч" },
  { key: "pressureMaxPa", label: "Напор макс, Па" },
  { key: "efficiencyPeak", label: "КПД, %" },
  { key: "rpm", label: "Частота, об/мин" },
  { key: "motorPowerKw", label: "Мощность двигателя, кВт" },
  { key: "voltageV", label: "Напряжение, В" },
  { key: "currentA", label: "Ток, А" },
  { key: "noiseDba", label: "Шум, дБА" },
  { key: "soundPowerByOctaveDb", label: "Октавный спектр Lw, дБ (63…8000)" },
  { key: "maxTempC", label: "Температура макс, °C" },
  { key: "curve", label: "Кривая Q–H (Q:P:КПД)" },
  { key: "widthMm", label: "Ширина, мм" },
  { key: "heightMm", label: "Высота, мм" },
  { key: "depthMm", label: "Глубина, мм" },
  { key: "massKg", label: "Масса, кг" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const AHU_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "ratedFlowM3h", label: "Номинальный расход, м³/ч" },
  { key: "flowMinM3h", label: "Расход мин, м³/ч" },
  { key: "flowMaxM3h", label: "Расход макс, м³/ч" },
  { key: "maxPressurePa", label: "Напор макс, Па" },
  { key: "faceAreaM2", label: "Площадь сечения, м²" },
  { key: "maxSectionVelocityMs", label: "Макс. скорость в сечении, м/с" },
  { key: "sections", label: "Секции (код:Па)" },
  { key: "widthMm", label: "Ширина, мм" },
  { key: "heightMm", label: "Высота, мм" },
  { key: "lengthMm", label: "Длина, мм" },
  { key: "massKg", label: "Масса, кг" },
  { key: "fanPowerKw", label: "Мощность вентилятора, кВт" },
  { key: "heatingPowerKw", label: "Мощность нагрева, кВт" },
  { key: "coolingPowerKw", label: "Мощность охлаждения, кВт" },
  { key: "recoveryEfficiency", label: "КПД рекуперации, %" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const GRILLE_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "grilleType", label: "Тип" },
  { key: "widthMm", label: "Ширина, мм" },
  { key: "heightMm", label: "Высота, мм" },
  { key: "freeAreaM2", label: "Живое сечение, м²" },
  { key: "ratedFlowM3h", label: "Номинальный расход, м³/ч" },
  { key: "pressureDropPa", label: "Сопротивление, Па" },
  { key: "maxVelocityMs", label: "Макс. скорость, м/с" },
  { key: "noiseDba", label: "Шум, дБА" },
  { key: "throwM", label: "Дальнобойность, м" },
  { key: "material", label: "Материал" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const VALVE_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "valveType", label: "Тип" },
  { key: "diameterMm", label: "Диаметр, мм" },
  { key: "widthMm", label: "Ширина, мм" },
  { key: "heightMm", label: "Высота, мм" },
  { key: "fireResistanceClass", label: "Класс огнестойкости" },
  { key: "pressureDropPa", label: "Сопротивление, Па" },
  { key: "kvM3h", label: "Kv, м³/ч" },
  { key: "settingCurve", label: "Kv по настройке (настройка:Kv)" },
  { key: "settingUnit", label: "Ед. настройки" },
  { key: "maxVelocityMs", label: "Макс. скорость, м/с" },
  { key: "actuator", label: "Привод" },
  { key: "voltageV", label: "Напряжение, В" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const FILTER_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "filterClass", label: "Класс фильтрации" },
  { key: "widthMm", label: "Ширина, мм" },
  { key: "heightMm", label: "Высота, мм" },
  { key: "depthMm", label: "Глубина, мм" },
  { key: "faceAreaM2", label: "Площадь, м²" },
  { key: "ratedFlowM3h", label: "Номинальный расход, м³/ч" },
  { key: "initialPressurePa", label: "Начальное сопротивление, Па" },
  { key: "finalPressurePa", label: "Конечное сопротивление, Па" },
  { key: "dustCapacityG", label: "Пылеёмкость, г" },
  { key: "maxVelocityMs", label: "Макс. скорость, м/с" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const SILENCER_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "shape", label: "Форма" },
  { key: "diameterMm", label: "Диаметр, мм" },
  { key: "widthMm", label: "Ширина, мм" },
  { key: "heightMm", label: "Высота, мм" },
  { key: "lengthMm", label: "Длина, мм" },
  { key: "ratedFlowM3h", label: "Номинальный расход, м³/ч" },
  { key: "pressureDropPa", label: "Сопротивление, Па" },
  { key: "noiseReductionDba", label: "Снижение шума, дБА" },
  { key: "insertionLossDb", label: "Снижение по октавам, дБ (63…8000)" },
  { key: "maxVelocityMs", label: "Макс. скорость, м/с" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const COILS_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "coilKind", label: "Вид (нагреватель/охладитель)" },
  { key: "medium", label: "Среда (водяной/электрический)" },
  { key: "ratedAirflowM3h", label: "Номинальный расход воздуха, м³/ч" },
  { key: "airflowMinM3h", label: "Расход воздуха мин, м³/ч" },
  { key: "airflowMaxM3h", label: "Расход воздуха макс, м³/ч" },
  { key: "powerKw", label: "Мощность, кВт" },
  { key: "faceAreaM2", label: "Площадь живого сечения, м²" },
  { key: "maxFaceVelocityMs", label: "Макс. скорость в сечении, м/с" },
  { key: "airPressureDropPa", label: "Сопротивление по воздуху, Па" },
  { key: "waterFlowM3h", label: "Расход теплоносителя, м³/ч" },
  { key: "waterPressureDropKPa", label: "Сопротивление по теплоносителю, кПа" },
  { key: "nominalTempHeadK", label: "Номинальный температурный напор, К" },
  { key: "maxAirTempC", label: "Макс. температура воздуха, °C" },
  { key: "widthMm", label: "Ширина, мм" },
  { key: "heightMm", label: "Высота, мм" },
  { key: "depthMm", label: "Глубина, мм" },
  { key: "massKg", label: "Масса, кг" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const PUMP_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "pumpType", label: "Тип насоса" },
  { key: "flowM3h", label: "Расход номинальный, м³/ч" },
  { key: "headM", label: "Напор номинальный, м" },
  { key: "powerKw", label: "Мощность, кВт" },
  { key: "efficiency", label: "КПД, %" },
  { key: "maxTempC", label: "Температура макс, °C" },
  { key: "npshRequiredM", label: "NPSHr, м" },
  { key: "pumpCurve", label: "Кривая Q–H (Q:H)" },
  { key: "widthMm", label: "Ширина, мм" },
  { key: "heightMm", label: "Высота, мм" },
  { key: "depthMm", label: "Глубина, мм" },
  { key: "massKg", label: "Масса, кг" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const SPLIT_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "indoorUnitType", label: "Тип внутреннего блока" },
  { key: "multiSplit", label: "Мультисплит (да/нет)" },
  { key: "maxIndoorUnits", label: "Макс. внутренних блоков, шт." },
  { key: "coolingKw", label: "Холодопроизводительность, кВт" },
  { key: "heatingKw", label: "Теплопроизводительность, кВт" },
  { key: "powerCoolingKw", label: "Потребление при охлаждении, кВт" },
  { key: "powerHeatingKw", label: "Потребление при обогреве, кВт" },
  { key: "eer", label: "EER" },
  { key: "cop", label: "COP" },
  { key: "airflowM3h", label: "Расход воздуха, м³/ч" },
  { key: "noiseIndoorDba", label: "Шум внутреннего блока, дБА" },
  { key: "noiseOutdoorDba", label: "Шум наружного блока, дБА" },
  { key: "voltageV", label: "Напряжение, В" },
  { key: "refrigerant", label: "Хладагент" },
  { key: "maxPipeLengthM", label: "Макс. длина трассы, м" },
  { key: "maxHeightDiffM", label: "Макс. перепад высот, м" },
  { key: "outdoorTempMinCoolingC", label: "Мин. температура охлаждения, °C" },
  { key: "outdoorTempMaxCoolingC", label: "Макс. температура охлаждения, °C" },
  { key: "outdoorTempMinHeatingC", label: "Мин. температура обогрева, °C" },
  { key: "maxRoomAreaM2", label: "Макс. площадь помещения, м²" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const VRF_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "component", label: "Компонент (внутренний/наружный)" },
  { key: "indoorUnitType", label: "Тип внутреннего блока" },
  { key: "coolingKw", label: "Холодопроизводительность, кВт" },
  { key: "heatingKw", label: "Теплопроизводительность, кВт" },
  { key: "powerCoolingKw", label: "Потребление при охлаждении, кВт" },
  { key: "powerHeatingKw", label: "Потребление при обогреве, кВт" },
  { key: "eer", label: "EER" },
  { key: "cop", label: "COP" },
  { key: "airflowM3h", label: "Расход воздуха, м³/ч" },
  { key: "noiseDba", label: "Шум, дБА" },
  { key: "voltageV", label: "Напряжение, В" },
  { key: "refrigerant", label: "Хладагент" },
  { key: "maxIndoorUnits", label: "Макс. внутренних блоков, шт." },
  { key: "maxPipeLengthM", label: "Макс. длина трассы, м" },
  { key: "maxHeightDiffM", label: "Макс. перепад высот, м" },
  { key: "outdoorTempMinCoolingC", label: "Мин. температура охлаждения, °C" },
  { key: "outdoorTempMaxCoolingC", label: "Макс. температура охлаждения, °C" },
  { key: "outdoorTempMinHeatingC", label: "Мин. температура обогрева, °C" },
  { key: "maxConnectionRatio", label: "Коэффициент подключения" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const CHILLER_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "compressorType", label: "Тип компрессора" },
  { key: "refrigerant", label: "Хладагент" },
  { key: "coolingKw", label: "Холодопроизводительность, кВт" },
  { key: "heatingKw", label: "Теплопроизводительность, кВт" },
  { key: "powerCoolingKw", label: "Потребление при охлаждении, кВт" },
  { key: "powerHeatingKw", label: "Потребление при обогреве, кВт" },
  { key: "eer", label: "EER" },
  { key: "cop", label: "COP" },
  { key: "waterFlowM3h", label: "Расход воды, м³/ч" },
  { key: "waterPressureDropKPa", label: "Сопротивление по воде, кПа" },
  { key: "minOutdoorTempC", label: "Мин. температура наружного воздуха, °C" },
  { key: "maxOutdoorTempC", label: "Макс. температура наружного воздуха, °C" },
  { key: "voltageV", label: "Напряжение, В" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const FANCOIL_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "fcType", label: "Тип фанкойла" },
  { key: "coolingKw", label: "Холодопроизводительность, кВт" },
  { key: "heatingKw", label: "Теплопроизводительность, кВт" },
  { key: "airflowM3h", label: "Расход воздуха, м³/ч" },
  { key: "waterFlowM3h", label: "Расход воды, м³/ч" },
  { key: "waterPressureDropKPa", label: "Сопротивление по воде, кПа" },
  { key: "noiseDba", label: "Шум, дБА" },
  { key: "powerKw", label: "Потребление электроэнергии, кВт" },
  { key: "voltageV", label: "Напряжение, В" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const CURTAIN_COLUMNS: ColumnDef[] = [
  { key: "model", label: "Модель" },
  { key: "brand", label: "Бренд" },
  { key: "name", label: "Наименование" },
  { key: "curtainType", label: "Тип завесы" },
  { key: "mounting", label: "Установка" },
  { key: "maxDoorWidthM", label: "Макс. ширина проёма, м" },
  { key: "maxDoorHeightM", label: "Макс. высота проёма, м" },
  { key: "airflowM3h", label: "Расход воздуха, м³/ч" },
  { key: "heatingKw", label: "Тепловая мощность, кВт" },
  { key: "fanPowerKw", label: "Мощность вентилятора, кВт" },
  { key: "noiseDba", label: "Шум, дБА" },
  { key: "voltageV", label: "Напряжение, В" },
  { key: "priceRub", label: "Цена, ₽" },
  { key: "notes", label: "Примечание" },
  { key: "source", label: "Источник" },
  { key: "date", label: "Дата" },
];

const PASSPORT_COLUMNS: ColumnDef[] = [
  { key: "manufacturer", label: "Производитель" },
  { key: "sourceUrl", label: "Ссылка на источник" },
  { key: "documentRevision", label: "Ревизия документа" },
  { key: "verifiedAt", label: "Дата проверки" },
  { key: "verificationStatus", label: "Статус проверки" },
  { key: "demo", label: "Демо" },
];

export function catalogColumns(kind: CatalogKind): ColumnDef[] {
  let base: ColumnDef[];
  switch (kind) {
    case "fans":
      base = FAN_COLUMNS;
      break;
    case "ahus":
      base = AHU_COLUMNS;
      break;
    case "grilles":
      base = GRILLE_COLUMNS;
      break;
    case "valves":
      base = VALVE_COLUMNS;
      break;
    case "filters":
      base = FILTER_COLUMNS;
      break;
    case "silencers":
      base = SILENCER_COLUMNS;
      break;
    case "coils":
      base = COILS_COLUMNS;
      break;
    case "pumps":
      base = PUMP_COLUMNS;
      break;
    case "splits":
      base = SPLIT_COLUMNS;
      break;
    case "vrf":
      base = VRF_COLUMNS;
      break;
    case "chillers":
      base = CHILLER_COLUMNS;
      break;
    case "fanCoils":
      base = FANCOIL_COLUMNS;
      break;
    case "curtains":
      base = CURTAIN_COLUMNS;
      break;
  }
  return [...base, ...PASSPORT_COLUMNS.filter((p) => !base.some((b) => b.key === p.key))];
}

const HEADER_ALIASES: Record<string, string> = {
  "бренд": "brand",
  "производитель": "manufacturer",
  "ссылка на источник": "sourceUrl",
  "ссылка на официальный источник": "sourceUrl",
  "sourceurl": "sourceUrl",
  "ревизия документа": "documentRevision",
  "ревизия": "documentRevision",
  "дата проверки": "verifiedAt",
  "статус проверки": "verificationStatus",
  "демо": "demo",
  "источник": "source",
  "дата": "date",
};

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/ё/g, "е");
}

function normHeader(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\([^)]*\)/g, " ")
    .split(",")[0]!
    .replace(/\s+/g, " ")
    .trim();
}

function parseNum(v: string | undefined | null): number | null {
  if (v === undefined || v === null) return null;
  const s = String(v).replace(/\s|\u00a0/g, "").replace(",", ".").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function numOut(v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return "";
  return String(Math.round(v * 1000) / 1000).replace(".", ",");
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

// --- Разбор перечислений -------------------------------------------------------

function parseFanType(v: string | undefined): FanType | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("радиал") || s === "radial") return "radial";
  if (s.includes("осев") || s === "axial") return "axial";
  if (s.includes("каналь") || s === "duct") return "duct";
  if (s.includes("крыш") || s === "roof") return "roof";
  if (s.includes("дымоудал") || s === "smoke") return "smoke";
  return null;
}

function parseFanExecution(v: string | undefined): FanExecution | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("f400") || s.includes("smokef400")) return "smokeF400";
  if (s.includes("f600") || s.includes("smokef600")) return "smokeF600";
  if (s.includes("взрыв") || s === "explosion") return "explosion";
  if (s.includes("обыч") || s === "normal") return "normal";
  return null;
}

function parseGrilleType(v: string | undefined): GrilleType | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("приточ") || s === "supplygrille") return "supplyGrille";
  if (s.includes("вытяж") || s === "exhaustgrille") return "exhaustGrille";
  if (s.includes("потолоч") || s === "ceilingdiffuser") return "ceilingDiffuser";
  if (s.includes("щелев") || s === "slotdiffuser") return "slotDiffuser";
  return null;
}

function parseValveType(v: string | undefined): ValveType | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("воздуш") || s === "airdamper") return "airDamper";
  if (s.includes("обратн") || s === "checkvalve") return "checkValve";
  if (s.includes("противопожар") || s === "firedamper") return "fireDamper";
  if (s.includes("дымов") || s === "smokedamper") return "smokeDamper";
  if (s.includes("балансир") || s === "balancingvalve") return "balancingValve";
  if (s.includes("регулир") || s === "controlvalve") return "controlValve";
  return null;
}

function parseSilencerShape(v: string | undefined): "round" | "rect" | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("круг") || s === "round") return "round";
  if (s.includes("прямоуг") || s === "rect") return "rect";
  return null;
}

function parseCoilKind(v: string | undefined): CoilKind | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("нагрев") || s.includes("калорифер") || s === "heater") return "heater";
  if (s.includes("охлад") || s === "cooler") return "cooler";
  return null;
}

function parseCoilMedium(v: string | undefined): CoilMedium | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("электр") || s === "electric") return "electric";
  if (s.includes("вод") || s === "water") return "water";
  return null;
}

function parseIndoorUnitType(v: string | undefined): IndoorUnitType | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("настен") || s === "wall") return "wall";
  if (s.includes("каналь") || s === "duct") return "duct";
  if (s.includes("кассет") || s === "cassette") return "cassette";
  if (s.includes("напольн") || s.includes("потолоч") || s === "floorceiling") return "floorCeiling";
  if (s.includes("прецизион") || s === "precision") return "precision";
  return null;
}

function parseVrfComponent(v: string | undefined): VrfComponent | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("внутрен") || s === "indoor") return "indoor";
  if (s.includes("наружн") || s === "outdoor") return "outdoor";
  return null;
}

function parseCurtainType(v: string | undefined): CurtainType | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("электр") || s === "electric") return "electric";
  if (s.includes("водян") || s === "water") return "water";
  return null;
}

function parseMounting(v: string | undefined): CurtainMounting | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("горизонт") || s === "horizontal") return "horizontal";
  if (s.includes("вертикал") || s === "vertical") return "vertical";
  return null;
}

function parseBool(v: string | undefined): boolean {
  const s = norm(v ?? "");
  return s === "да" || s === "true" || s === "1" || s === "yes";
}

function parseBoolOpt(v: string | undefined): boolean | undefined {
  const s = norm(v ?? "");
  if (!s) return undefined;
  if (s === "да" || s === "true" || s === "1" || s === "yes") return true;
  if (s === "нет" || s === "false" || s === "0" || s === "no") return false;
  return undefined;
}

function parseVerificationStatus(v: string | undefined): CatalogVerificationStatus | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s === "needs_check" || s === "unverified" || s.includes("сверк") || s.includes("не провер") || s === "нет" || s === "false" || s === "0") {
    return "needs_check";
  }
  if (s === "verified" || s.includes("провер") || s === "да" || s === "true" || s === "1") return "verified";
  return null;
}

function parseCurve(v: string): FanCurvePoint[] {
  const points: FanCurvePoint[] = [];
  for (const part of v.split(";")) {
    const chunk = part.trim();
    if (!chunk) continue;
    const pieces = chunk.split(":").map((x) => x.trim());
    const q = parseNum(pieces[0]);
    const p = parseNum(pieces[1]);
    if (q === null || p === null || q < 0 || p < 0) continue;
    const eta = pieces.length > 2 ? parseNum(pieces[2]) : null;
    const point: FanCurvePoint = { qM3h: q, pPa: p };
    if (eta !== null && eta > 0) point.efficiency = Math.min(1, eta > 1 ? eta / 100 : eta);
    points.push(point);
  }
  return points.sort((a, b) => a.qM3h - b.qM3h);
}

function serializeCurve(curve: FanCurvePoint[]): string {
  return curve
    .map((p) => `${numOut(p.qM3h)}:${numOut(p.pPa)}${p.efficiency !== undefined ? `:${numOut(p.efficiency * 100)}` : ""}`)
    .join("; ");
}

function serializeNumberList(values: number[] | undefined): string {
  if (!values || values.length === 0) return "";
  return values.map((v) => numOut(v)).join(";");
}

function parseNumberList(text: string | undefined, expected?: number): number[] | undefined {
  if (!text) return undefined;
  const out = text
    .split(/[;|]/)
    .map((part) => parseNum(part))
    .filter((v): v is number => v !== null && v >= 0);
  if (out.length === 0) return undefined;
  if (expected !== undefined && out.length !== expected) return undefined;
  return out;
}

function serializePumpCurve(curve: PumpCurvePoint[]): string {
  return curve.map((p) => `${numOut(p.qM3h)}:${numOut(p.hM)}`).join("; ");
}

function parsePumpCurve(text: string | undefined): PumpCurvePoint[] {
  const points: PumpCurvePoint[] = [];
  if (!text) return points;
  for (const part of text.split(";")) {
    const chunk = part.trim();
    if (!chunk) continue;
    const pieces = chunk.split(":").map((x) => x.trim());
    const q = parseNum(pieces[0]);
    const h = parseNum(pieces[1]);
    if (q === null || h === null || q < 0 || h < 0) continue;
    points.push({ qM3h: q, hM: h });
  }
  return points.sort((a, b) => a.qM3h - b.qM3h);
}

function serializeValveSettingCurve(curve: ValveSettingPoint[]): string {
  return curve.map((p) => `${numOut(p.setting)}:${numOut(p.kvM3h)}`).join("; ");
}

function parseValveSettingCurve(text: string | undefined): ValveSettingPoint[] | undefined {
  const points: ValveSettingPoint[] = [];
  if (!text) return undefined;
  for (const part of text.split(";")) {
    const chunk = part.trim();
    if (!chunk) continue;
    const pieces = chunk.split(":").map((x) => x.trim());
    const setting = parseNum(pieces[0]);
    const kv = parseNum(pieces[1]);
    if (setting === null || kv === null || setting < 0 || kv < 0) continue;
    points.push({ setting, kvM3h: kv });
  }
  if (points.length === 0) return undefined;
  points.sort((a, b) => a.setting - b.setting);
  return points;
}

function parsePumpType(v: string | undefined): PumpType | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (s.includes("циркуляц") || s === "circulation") return "circulation";
  if (s.includes("в линию") || s === "in-line" || s.includes("inline")) return "in-line";
  if (s.includes("консоль") || s === "console") return "console";
  return null;
}

function serializeSections(sections: AhuSectionSpec[]): string {
  return sections.map((s) => `${s.kind}:${numOut(s.pressureAtRatedPa)}`).join("; ");
}

function parseSections(v: string): AhuSectionSpec[] {
  const out: AhuSectionSpec[] = [];
  for (const part of v.split(";")) {
    const chunk = part.trim();
    if (!chunk) continue;
    const pieces = chunk.split(":").map((x) => x.trim());
    const kind = pieces[0] as AhuSectionKind;
    if (!(kind in AHU_SECTION_LABELS)) continue;
    const pressure = parseNum(pieces[1]);
    if (pressure !== null && pressure < 0) continue;
    out.push({
      kind,
      label: AHU_SECTION_LABELS[kind],
      pressureAtRatedPa: pressure !== null ? pressure : undefined,
    });
  }
  return out;
}

// --- Запись позиции в строку CSV ----------------------------------------------

export function itemToRecord(_kind: CatalogKind, item: CatalogItem, catalog?: CatalogRecord): Record<string, string> {
  const demo = item.demo ?? catalog?.demo ?? false;
  const verificationStatus = item.verificationStatus ?? catalog?.verificationStatus;
  const base: Record<string, string> = {
    model: item.model,
    brand: item.brand,
    manufacturer: item.manufacturer ?? catalog?.manufacturer ?? item.brand,
    name: item.name,
    priceRub: numOut(item.priceRub),
    notes: item.notes ?? "",
    source: item.source || catalog?.source || "",
    sourceUrl: item.sourceUrl ?? catalog?.sourceUrl ?? "",
    documentRevision: item.documentRevision ?? catalog?.version ?? "",
    date: item.date || catalog?.date || "",
    verifiedAt: item.verifiedAt ?? catalog?.verifiedAt ?? "",
    verificationStatus: verificationStatus ? CATALOG_VERIFICATION_LABELS[verificationStatus] : "",
    demo: demo ? "да" : "нет",
  };
  switch (item.kind) {
    case "fan":
      return {
        ...base,
        fanType: FAN_TYPE_LABELS[item.fanType],
        execution: FAN_EXECUTION_LABELS[item.execution],
        flowMaxM3h: numOut(item.flowMaxM3h),
        pressureMaxPa: numOut(item.pressureMaxPa),
        efficiencyPeak: numOut(item.efficiencyPeak * 100),
        rpm: numOut(item.rpm),
        motorPowerKw: numOut(item.motorPowerKw),
        voltageV: numOut(item.voltageV),
        currentA: numOut(item.currentA),
        noiseDba: numOut(item.noiseDba),
        soundPowerByOctaveDb: serializeNumberList(item.soundPowerByOctaveDb),
        maxTempC: numOut(item.maxTempC),
        curve: serializeCurve(item.curve),
        widthMm: numOut(item.widthMm),
        heightMm: numOut(item.heightMm),
        depthMm: numOut(item.depthMm),
        massKg: numOut(item.massKg),
      };
    case "ahu":
      return {
        ...base,
        ratedFlowM3h: numOut(item.ratedFlowM3h),
        flowMinM3h: numOut(item.flowMinM3h),
        flowMaxM3h: numOut(item.flowMaxM3h),
        maxPressurePa: numOut(item.maxPressurePa),
        faceAreaM2: numOut(item.faceAreaM2),
        maxSectionVelocityMs: numOut(item.maxSectionVelocityMs),
        sections: serializeSections(item.sections),
        widthMm: numOut(item.widthMm),
        heightMm: numOut(item.heightMm),
        lengthMm: numOut(item.lengthMm),
        massKg: numOut(item.massKg),
        fanPowerKw: numOut(item.fanPowerKw),
        heatingPowerKw: numOut(item.heatingPowerKw),
        coolingPowerKw: numOut(item.coolingPowerKw),
        recoveryEfficiency: numOut(item.recoveryEfficiency !== undefined ? item.recoveryEfficiency * 100 : undefined),
      };
    case "grille":
      return {
        ...base,
        grilleType: GRILLE_TYPE_LABELS[item.grilleType],
        widthMm: numOut(item.widthMm),
        heightMm: numOut(item.heightMm),
        freeAreaM2: numOut(item.freeAreaM2),
        ratedFlowM3h: numOut(item.ratedFlowM3h),
        pressureDropPa: numOut(item.pressureDropPa),
        maxVelocityMs: numOut(item.maxVelocityMs),
        noiseDba: numOut(item.noiseDba),
        throwM: numOut(item.throwM),
        material: item.material ?? "",
      };
    case "valve":
      return {
        ...base,
        valveType: VALVE_TYPE_LABELS[item.valveType],
        diameterMm: numOut(item.diameterMm),
        widthMm: numOut(item.widthMm),
        heightMm: numOut(item.heightMm),
        fireResistanceClass: item.fireResistanceClass ?? "",
        pressureDropPa: numOut(item.pressureDropPa),
        kvM3h: numOut(item.kvM3h),
        settingCurve: serializeValveSettingCurve(item.settingCurve ?? []),
        settingUnit: item.settingUnit ?? "",
        maxVelocityMs: numOut(item.maxVelocityMs),
        actuator: item.actuator ?? "",
        voltageV: numOut(item.voltageV),
      };
    case "filter":
      return {
        ...base,
        filterClass: item.filterClass,
        widthMm: numOut(item.widthMm),
        heightMm: numOut(item.heightMm),
        depthMm: numOut(item.depthMm),
        faceAreaM2: numOut(item.faceAreaM2),
        ratedFlowM3h: numOut(item.ratedFlowM3h),
        initialPressurePa: numOut(item.initialPressurePa),
        finalPressurePa: numOut(item.finalPressurePa),
        dustCapacityG: numOut(item.dustCapacityG),
        maxVelocityMs: numOut(item.maxVelocityMs),
      };
    case "silencer":
      return {
        ...base,
        shape: item.shape === "round" ? "Круглый" : item.shape === "rect" ? "Прямоугольный" : "",
        diameterMm: numOut(item.diameterMm),
        widthMm: numOut(item.widthMm),
        heightMm: numOut(item.heightMm),
        lengthMm: numOut(item.lengthMm),
        ratedFlowM3h: numOut(item.ratedFlowM3h),
        pressureDropPa: numOut(item.pressureDropPa),
        noiseReductionDba: numOut(item.noiseReductionDba),
        insertionLossDb: serializeNumberList(item.insertionLossDb),
        maxVelocityMs: numOut(item.maxVelocityMs),
      };
    case "coil":
      return {
        ...base,
        coilKind: COIL_KIND_LABELS[item.coilKind],
        medium: COIL_MEDIUM_LABELS[item.medium],
        ratedAirflowM3h: numOut(item.ratedAirflowM3h),
        airflowMinM3h: numOut(item.airflowMinM3h),
        airflowMaxM3h: numOut(item.airflowMaxM3h),
        powerKw: numOut(item.powerKw),
        faceAreaM2: numOut(item.faceAreaM2),
        maxFaceVelocityMs: numOut(item.maxFaceVelocityMs),
        airPressureDropPa: numOut(item.airPressureDropPa),
        waterFlowM3h: numOut(item.waterFlowM3h),
        waterPressureDropKPa: numOut(item.waterPressureDropKPa),
        nominalTempHeadK: numOut(item.nominalTempHeadK),
        maxAirTempC: numOut(item.maxAirTempC),
        widthMm: numOut(item.widthMm),
        heightMm: numOut(item.heightMm),
        depthMm: numOut(item.depthMm),
        massKg: numOut(item.massKg),
      };
    case "pump":
      return {
        ...base,
        pumpType: PUMP_TYPE_LABELS[item.pumpType],
        flowM3h: numOut(item.flowM3h),
        headM: numOut(item.headM),
        powerKw: numOut(item.powerKw),
        efficiency: numOut(item.efficiency * 100),
        maxTempC: numOut(item.maxTempC),
        npshRequiredM: numOut(item.npshRequiredM),
        pumpCurve: serializePumpCurve(item.curve),
        widthMm: numOut(item.widthMm),
        heightMm: numOut(item.heightMm),
        depthMm: numOut(item.depthMm),
        massKg: numOut(item.massKg),
      };
    case "split":
      return {
        ...base,
        indoorUnitType: INDOOR_UNIT_TYPE_LABELS[item.indoorUnitType],
        multiSplit: item.multiSplit ? "да" : "нет",
        maxIndoorUnits: numOut(item.maxIndoorUnits),
        coolingKw: numOut(item.coolingKw),
        heatingKw: numOut(item.heatingKw),
        powerCoolingKw: numOut(item.powerCoolingKw),
        powerHeatingKw: numOut(item.powerHeatingKw),
        eer: numOut(item.eer),
        cop: numOut(item.cop),
        airflowM3h: numOut(item.airflowM3h),
        noiseIndoorDba: numOut(item.noiseIndoorDba),
        noiseOutdoorDba: numOut(item.noiseOutdoorDba),
        voltageV: numOut(item.voltageV),
        refrigerant: item.refrigerant ?? "",
        maxPipeLengthM: numOut(item.maxPipeLengthM),
        maxHeightDiffM: numOut(item.maxHeightDiffM),
        outdoorTempMinCoolingC: numOut(item.outdoorTempMinCoolingC),
        outdoorTempMaxCoolingC: numOut(item.outdoorTempMaxCoolingC),
        outdoorTempMinHeatingC: numOut(item.outdoorTempMinHeatingC),
        maxRoomAreaM2: numOut(item.maxRoomAreaM2),
      };
    case "vrf":
      return {
        ...base,
        component: VRF_COMPONENT_LABELS[item.component],
        indoorUnitType: item.indoorUnitType ? INDOOR_UNIT_TYPE_LABELS[item.indoorUnitType] : "",
        coolingKw: numOut(item.coolingKw),
        heatingKw: numOut(item.heatingKw),
        powerCoolingKw: numOut(item.powerCoolingKw),
        powerHeatingKw: numOut(item.powerHeatingKw),
        eer: numOut(item.eer),
        cop: numOut(item.cop),
        airflowM3h: numOut(item.airflowM3h),
        noiseDba: numOut(item.noiseDba),
        voltageV: numOut(item.voltageV),
        refrigerant: item.refrigerant ?? "",
        maxIndoorUnits: numOut(item.maxIndoorUnits),
        maxPipeLengthM: numOut(item.maxPipeLengthM),
        maxHeightDiffM: numOut(item.maxHeightDiffM),
        outdoorTempMinCoolingC: numOut(item.outdoorTempMinCoolingC),
        outdoorTempMaxCoolingC: numOut(item.outdoorTempMaxCoolingC),
        outdoorTempMinHeatingC: numOut(item.outdoorTempMinHeatingC),
        maxConnectionRatio: numOut(item.maxConnectionRatio),
      };
    case "chiller":
      return {
        ...base,
        compressorType: item.compressorType ?? "",
        refrigerant: item.refrigerant ?? "",
        coolingKw: numOut(item.coolingKw),
        heatingKw: numOut(item.heatingKw),
        powerCoolingKw: numOut(item.powerCoolingKw),
        powerHeatingKw: numOut(item.powerHeatingKw),
        eer: numOut(item.eer),
        cop: numOut(item.cop),
        waterFlowM3h: numOut(item.waterFlowM3h),
        waterPressureDropKPa: numOut(item.waterPressureDropKPa),
        minOutdoorTempC: numOut(item.minOutdoorTempC),
        maxOutdoorTempC: numOut(item.maxOutdoorTempC),
        voltageV: numOut(item.voltageV),
      };
    case "fanCoil":
      return {
        ...base,
        fcType: INDOOR_UNIT_TYPE_LABELS[item.fcType],
        coolingKw: numOut(item.coolingKw),
        heatingKw: numOut(item.heatingKw),
        airflowM3h: numOut(item.airflowM3h),
        waterFlowM3h: numOut(item.waterFlowM3h),
        waterPressureDropKPa: numOut(item.waterPressureDropKPa),
        noiseDba: numOut(item.noiseDba),
        powerKw: numOut(item.powerKw),
        voltageV: numOut(item.voltageV),
      };
    case "curtain":
      return {
        ...base,
        curtainType: CURTAIN_TYPE_LABELS[item.curtainType],
        mounting: CURTAIN_MOUNTING_LABELS[item.mounting],
        maxDoorWidthM: numOut(item.maxDoorWidthM),
        maxDoorHeightM: numOut(item.maxDoorHeightM),
        airflowM3h: numOut(item.airflowM3h),
        heatingKw: numOut(item.heatingKw),
        fanPowerKw: numOut(item.fanPowerKw),
        noiseDba: numOut(item.noiseDba),
        voltageV: numOut(item.voltageV),
      };
  }
  return base;
}

// --- Построение позиций из записи ---------------------------------------------

interface BuildDefaults {
  manufacturer: string;
  source: string;
  sourceUrl?: string;
  documentRevision?: string;
  date: string;
  verifiedAt?: string;
  verificationStatus: CatalogVerificationStatus;
  demo: boolean;
}

function commonFromRecord(rec: Record<string, string>, defaults: BuildDefaults) {
  const model = (rec.model ?? "").trim();
  const manufacturer = (rec.manufacturer ?? "").trim() || (rec.brand ?? "").trim() || defaults.manufacturer;
  return {
    model,
    brand: (rec.brand ?? "").trim() || manufacturer || "—",
    manufacturer: manufacturer || "—",
    name: (rec.name ?? "").trim() || model,
    source: (rec.source ?? "").trim() || defaults.source,
    sourceUrl: (rec.sourceUrl ?? "").trim() || defaults.sourceUrl,
    documentRevision: (rec.documentRevision ?? "").trim() || defaults.documentRevision,
    date: (rec.date ?? "").trim() || defaults.date,
    verifiedAt: (rec.verifiedAt ?? "").trim() || defaults.verifiedAt,
    verificationStatus: parseVerificationStatus(rec.verificationStatus) ?? defaults.verificationStatus,
    demo: parseBoolOpt(rec.demo) ?? defaults.demo,
    priceRub: parseNum(rec.priceRub) ?? undefined,
    notes: (rec.notes ?? "").trim() || undefined,
  };
}

function buildFanFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): FanItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const curve = parseCurve(rec.curve ?? "");
  if (curve.length < 2) {
    issues.push(`${label} (${common.model}): кривая Q–H должна содержать не менее двух точек «Q:P[:КПД]» — строка пропущена.`);
    return null;
  }
  const motor = parseNum(rec.motorPowerKw);
  if (motor === null || motor <= 0) {
    issues.push(`${label} (${common.model}): не указана мощность двигателя — строка пропущена.`);
    return null;
  }
  const fanType = parseFanType(rec.fanType) ?? "radial";
  if ((rec.fanType ?? "").trim() && !parseFanType(rec.fanType)) {
    issues.push(`${label} (${common.model}): неизвестный тип «${rec.fanType}» — принят радиальный.`);
  }
  const execution = parseFanExecution(rec.execution) ?? "normal";
  if ((rec.execution ?? "").trim() && !parseFanExecution(rec.execution)) {
    issues.push(`${label} (${common.model}): неизвестное исполнение «${rec.execution}» — принято обычное.`);
  }
  const etaPct = parseNum(rec.efficiencyPeak);
  const etaCurve = Math.max(0, ...curve.map((p) => p.efficiency ?? 0));
  const efficiencyPeak = etaPct !== null && etaPct > 0 ? Math.min(1, etaPct / 100) : etaCurve > 0 ? etaCurve : 0.6;
  const qs = curve.map((p) => p.qM3h);
  const ps = curve.map((p) => p.pPa);
  const positiveQs = qs.filter((q) => q > 0);

  return {
    id: newId(),
    kind: "fan",
    ...common,
    fanType,
    execution,
    flowMinM3h: positiveQs.length > 0 ? Math.min(...positiveQs) : undefined,
    flowMaxM3h: Math.max(...qs),
    pressureMaxPa: Math.max(...ps),
    efficiencyPeak,
    rpm: parseNum(rec.rpm) ?? 1450,
    motorPowerKw: motor,
    voltageV: parseNum(rec.voltageV) ?? undefined,
    currentA: parseNum(rec.currentA) ?? undefined,
    noiseDba: parseNum(rec.noiseDba) ?? 75,
    soundPowerByOctaveDb: parseNumberList(rec.soundPowerByOctaveDb, 8),
    maxTempC: parseNum(rec.maxTempC) ?? 60,
    curve,
    widthMm: parseNum(rec.widthMm) ?? undefined,
    heightMm: parseNum(rec.heightMm) ?? undefined,
    depthMm: parseNum(rec.depthMm) ?? undefined,
    massKg: parseNum(rec.massKg) ?? undefined,
  };
}

function buildAhuFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): AhuItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const ratedFlowRaw = parseNum(rec.ratedFlowM3h);
  const ratedFlow = ratedFlowRaw !== null && ratedFlowRaw > 0 ? ratedFlowRaw : null;
  const flowMin = parseNum(rec.flowMinM3h);
  const flowMax = parseNum(rec.flowMaxM3h);
  if ((ratedFlow === null && (flowMin === null || flowMax === null)) || (flowMin !== null && flowMax !== null && flowMax < flowMin)) {
    issues.push(`${label} (${common.model}): нужны диапазон расхода (мин/макс) или номинальный расход — строка пропущена.`);
    return null;
  }
  const resolvedMin = flowMin ?? (ratedFlow !== null ? Math.round(ratedFlow * 0.5) : (flowMax as number));
  const resolvedMax = flowMax ?? (ratedFlow !== null ? Math.round(ratedFlow * 1.25) : (flowMin as number));
  const maxPressure = parseNum(rec.maxPressurePa);
  const faceArea = parseNum(rec.faceAreaM2);
  const sections = parseSections(rec.sections ?? "");
  if (sections.length === 0) {
    issues.push(`${label} (${common.model}): не заданы секции (формат «filter:150; heater:90; …») — строка пропущена.`);
    return null;
  }
  const recoveryPct = parseNum(rec.recoveryEfficiency);
  return {
    id: newId(),
    kind: "ahu",
    ...common,
    ratedFlowM3h: ratedFlow ?? undefined,
    flowMinM3h: resolvedMin,
    flowMaxM3h: resolvedMax,
    maxPressurePa: maxPressure !== null && maxPressure > 0 ? maxPressure : undefined,
    faceAreaM2: faceArea !== null && faceArea > 0 ? faceArea : undefined,
    maxSectionVelocityMs: parseNum(rec.maxSectionVelocityMs) ?? undefined,
    sections,
    widthMm: parseNum(rec.widthMm) ?? undefined,
    heightMm: parseNum(rec.heightMm) ?? undefined,
    lengthMm: parseNum(rec.lengthMm) ?? undefined,
    massKg: parseNum(rec.massKg) ?? undefined,
    fanPowerKw: parseNum(rec.fanPowerKw) ?? undefined,
    heatingPowerKw: parseNum(rec.heatingPowerKw) ?? undefined,
    coolingPowerKw: parseNum(rec.coolingPowerKw) ?? undefined,
    recoveryEfficiency: recoveryPct !== null ? Math.min(1, recoveryPct / 100) : undefined,
  };
}

function buildGrilleFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): GrilleItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const freeArea = parseNum(rec.freeAreaM2);
  const ratedFlow = parseNum(rec.ratedFlowM3h);
  const pressureDrop = parseNum(rec.pressureDropPa);
  const maxVelocity = parseNum(rec.maxVelocityMs);
  const noise = parseNum(rec.noiseDba);
  const width = parseNum(rec.widthMm);
  const height = parseNum(rec.heightMm);
  if (
    freeArea === null || freeArea <= 0 ||
    ratedFlow === null || ratedFlow <= 0 ||
    pressureDrop === null || pressureDrop < 0 ||
    maxVelocity === null || maxVelocity <= 0 ||
    noise === null || noise < 0 ||
    width === null || width <= 0 ||
    height === null || height <= 0
  ) {
    issues.push(`${label} (${common.model}): нужны размеры, живое сечение, номинальный расход, сопротивление, скорость и шум — строка пропущена.`);
    return null;
  }
  const grilleType = parseGrilleType(rec.grilleType) ?? "supplyGrille";
  if ((rec.grilleType ?? "").trim() && !parseGrilleType(rec.grilleType)) {
    issues.push(`${label} (${common.model}): неизвестный тип «${rec.grilleType}» — принята решётка приточная.`);
  }
  return {
    id: newId(),
    kind: "grille",
    ...common,
    grilleType,
    widthMm: width,
    heightMm: height,
    freeAreaM2: freeArea,
    ratedFlowM3h: ratedFlow,
    pressureDropPa: pressureDrop,
    maxVelocityMs: maxVelocity,
    noiseDba: noise,
    throwM: parseNum(rec.throwM) ?? undefined,
    material: (rec.material ?? "").trim() || undefined,
  };
}

function buildValveFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): ValveItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const valveType = parseValveType(rec.valveType);
  if (!valveType) {
    issues.push(`${label} (${common.model}): не указан или неизвестен тип клапана — строка пропущена.`);
    return null;
  }
  return {
    id: newId(),
    kind: "valve",
    ...common,
    valveType,
    diameterMm: parseNum(rec.diameterMm) ?? undefined,
    widthMm: parseNum(rec.widthMm) ?? undefined,
    heightMm: parseNum(rec.heightMm) ?? undefined,
    fireResistanceClass: (rec.fireResistanceClass ?? "").trim() || undefined,
    pressureDropPa: parseNum(rec.pressureDropPa) ?? undefined,
    kvM3h: parseNum(rec.kvM3h) ?? undefined,
    settingCurve: parseValveSettingCurve(rec.settingCurve),
    settingUnit: (rec.settingUnit ?? "").trim() || undefined,
    maxVelocityMs: parseNum(rec.maxVelocityMs) ?? undefined,
    actuator: (rec.actuator ?? "").trim() || undefined,
    voltageV: parseNum(rec.voltageV) ?? undefined,
  };
}

function buildFilterFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): FilterItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const width = parseNum(rec.widthMm);
  const height = parseNum(rec.heightMm);
  const filterClass = (rec.filterClass ?? "").trim();
  if (!filterClass) {
    issues.push(`${label} (${common.model}): не указан класс фильтрации — строка пропущена.`);
    return null;
  }
  let faceArea = parseNum(rec.faceAreaM2);
  if (faceArea !== null && faceArea <= 0) faceArea = null;
  if (faceArea === null && width !== null && height !== null && width > 0 && height > 0) {
    faceArea = (width / 1000) * (height / 1000);
  }
  const ratedFlow = parseNum(rec.ratedFlowM3h);
  const initial = parseNum(rec.initialPressurePa);
  const final = parseNum(rec.finalPressurePa);
  return {
    id: newId(),
    kind: "filter",
    ...common,
    filterClass,
    widthMm: width !== null && width > 0 ? width : undefined,
    heightMm: height !== null && height > 0 ? height : undefined,
    depthMm: parseNum(rec.depthMm) ?? undefined,
    faceAreaM2: faceArea !== null && faceArea > 0 ? faceArea : undefined,
    ratedFlowM3h: ratedFlow !== null && ratedFlow > 0 ? ratedFlow : undefined,
    initialPressurePa: initial !== null && initial >= 0 ? initial : undefined,
    finalPressurePa: final !== null && final >= 0 ? final : undefined,
    dustCapacityG: parseNum(rec.dustCapacityG) ?? undefined,
    maxVelocityMs: parseNum(rec.maxVelocityMs) ?? undefined,
  };
}

function buildSilencerFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): SilencerItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const shape = parseSilencerShape(rec.shape) ?? undefined;
  if ((rec.shape ?? "").trim() && !shape) {
    issues.push(`${label} (${common.model}): неизвестная форма «${rec.shape}» — принята «нет данных».`);
  }
  const length = parseNum(rec.lengthMm);
  if (length === null || length <= 0) {
    issues.push(`${label} (${common.model}): нужна длина — строка пропущена.`);
    return null;
  }
  const ratedFlow = parseNum(rec.ratedFlowM3h);
  const pressureDrop = parseNum(rec.pressureDropPa);
  return {
    id: newId(),
    kind: "silencer",
    ...common,
    shape,
    diameterMm: parseNum(rec.diameterMm) ?? undefined,
    widthMm: parseNum(rec.widthMm) ?? undefined,
    heightMm: parseNum(rec.heightMm) ?? undefined,
    lengthMm: length,
    ratedFlowM3h: ratedFlow !== null && ratedFlow > 0 ? ratedFlow : undefined,
    pressureDropPa: pressureDrop !== null && pressureDrop >= 0 ? pressureDrop : undefined,
    noiseReductionDba: parseNum(rec.noiseReductionDba) ?? undefined,
    insertionLossDb: parseNumberList(rec.insertionLossDb, 8),
    maxVelocityMs: parseNum(rec.maxVelocityMs) ?? undefined,
  };
}

function buildCoilFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): CoilItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const coilKind = parseCoilKind(rec.coilKind);
  if (!coilKind) {
    issues.push(`${label} (${common.model}): не указан или неизвестен вид (нагреватель/охладитель) — строка пропущена.`);
    return null;
  }
  const medium = parseCoilMedium(rec.medium);
  if (!medium) {
    issues.push(`${label} (${common.model}): не указана или неизвестна среда (водяной/электрический) — строка пропущена.`);
    return null;
  }
  const rated = parseNum(rec.ratedAirflowM3h);
  const power = parseNum(rec.powerKw);
  const faceArea = parseNum(rec.faceAreaM2);
  const maxVelocity = parseNum(rec.maxFaceVelocityMs);
  const airDp = parseNum(rec.airPressureDropPa);
  if (
    rated === null || rated <= 0 ||
    power === null || power <= 0 ||
    faceArea === null || faceArea <= 0 ||
    maxVelocity === null || maxVelocity <= 0 ||
    airDp === null || airDp < 0
  ) {
    issues.push(`${label} (${common.model}): нужны номинальный расход воздуха, мощность, площадь живого сечения, допустимая скорость и сопротивление по воздуху — строка пропущена.`);
    return null;
  }
  const flowMinRaw = parseNum(rec.airflowMinM3h);
  const flowMaxRaw = parseNum(rec.airflowMaxM3h);
  const flowMin = flowMinRaw !== null && flowMinRaw >= 0 ? flowMinRaw : Math.round(rated * 0.5);
  const flowMax = flowMaxRaw !== null && flowMaxRaw > 0 ? flowMaxRaw : Math.round(rated * 1.25);
  if (flowMax < flowMin) {
    issues.push(`${label} (${common.model}): максимальный расход воздуха меньше минимального — строка пропущена.`);
    return null;
  }
  const waterFlow = parseNum(rec.waterFlowM3h);
  const waterDp = parseNum(rec.waterPressureDropKPa);
  return {
    id: newId(),
    kind: "coil",
    ...common,
    coilKind,
    medium,
    ratedAirflowM3h: rated,
    airflowMinM3h: flowMin,
    airflowMaxM3h: flowMax,
    powerKw: power,
    faceAreaM2: faceArea,
    maxFaceVelocityMs: maxVelocity,
    airPressureDropPa: airDp,
    waterFlowM3h: waterFlow !== null && waterFlow > 0 ? waterFlow : undefined,
    waterPressureDropKPa: waterDp !== null && waterDp >= 0 ? waterDp : undefined,
    nominalTempHeadK: parseNum(rec.nominalTempHeadK) ?? undefined,
    maxAirTempC: parseNum(rec.maxAirTempC) ?? undefined,
    widthMm: parseNum(rec.widthMm) ?? undefined,
    heightMm: parseNum(rec.heightMm) ?? undefined,
    depthMm: parseNum(rec.depthMm) ?? undefined,
    massKg: parseNum(rec.massKg) ?? undefined,
  };
}

function buildPumpFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): PumpItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const flow = parseNum(rec.flowM3h);
  const head = parseNum(rec.headM);
  const power = parseNum(rec.powerKw);
  if (flow === null || flow <= 0 || head === null || head <= 0 || power === null || power <= 0) {
    issues.push(`${label} (${common.model}): нужны номинальные расход, напор и мощность — строка пропущена.`);
    return null;
  }
  const curve = parsePumpCurve(rec.pumpCurve);
  const useCurve =
    curve.length >= 2
      ? curve
      : [
          { qM3h: 0, hM: head * 1.2 },
          { qM3h: flow * 0.5, hM: head * 1.12 },
          { qM3h: flow, hM: head },
          { qM3h: flow * 1.3, hM: head * 0.75 },
        ];
  const etaRaw = parseNum(rec.efficiency);
  const efficiency = etaRaw !== null && etaRaw > 0 ? Math.min(1, etaRaw > 1 ? etaRaw / 100 : etaRaw) : 0.55;
  const pumpType = parsePumpType(rec.pumpType) ?? "circulation";
  return {
    id: newId(),
    kind: "pump",
    ...common,
    pumpType,
    flowM3h: flow,
    headM: head,
    powerKw: power,
    efficiency,
    maxTempC: parseNum(rec.maxTempC) ?? undefined,
    npshRequiredM: (() => {
      const npsh = parseNum(rec.npshRequiredM);
      return npsh !== null && npsh >= 0 ? npsh : undefined;
    })(),
    curve: useCurve,
    massKg: parseNum(rec.massKg) ?? undefined,
    widthMm: parseNum(rec.widthMm) ?? undefined,
    heightMm: parseNum(rec.heightMm) ?? undefined,
    depthMm: parseNum(rec.depthMm) ?? undefined,
  };
}

function buildSplitFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): SplitItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const coolingKw = parseNum(rec.coolingKw);
  const powerCoolingKw = parseNum(rec.powerCoolingKw);
  if (coolingKw === null || coolingKw <= 0 || powerCoolingKw === null || powerCoolingKw <= 0) {
    issues.push(`${label} (${common.model}): нужны холодопроизводительность и потребление при охлаждении — строка пропущена.`);
    return null;
  }
  const indoorUnitType = parseIndoorUnitType(rec.indoorUnitType) ?? "wall";
  if ((rec.indoorUnitType ?? "").trim() && !parseIndoorUnitType(rec.indoorUnitType)) {
    issues.push(`${label} (${common.model}): неизвестный тип внутреннего блока «${rec.indoorUnitType}» — принят настенный.`);
  }
  const multiSplit = parseBool(rec.multiSplit);
  const heatingKw = parseNum(rec.heatingKw) ?? 0;
  const airflowM3h = parseNum(rec.airflowM3h) ?? 0;
  return {
    id: newId(),
    kind: "split",
    ...common,
    indoorUnitType,
    multiSplit,
    maxIndoorUnits: parseNum(rec.maxIndoorUnits) ?? (multiSplit ? 4 : 1),
    coolingKw,
    heatingKw,
    powerCoolingKw,
    powerHeatingKw: parseNum(rec.powerHeatingKw) ?? undefined,
    eer: parseNum(rec.eer) ?? undefined,
    cop: parseNum(rec.cop) ?? undefined,
    airflowM3h,
    noiseIndoorDba: parseNum(rec.noiseIndoorDba) ?? 40,
    noiseOutdoorDba: parseNum(rec.noiseOutdoorDba) ?? undefined,
    voltageV: parseNum(rec.voltageV) ?? undefined,
    refrigerant: (rec.refrigerant ?? "").trim() || undefined,
    maxPipeLengthM: parseNum(rec.maxPipeLengthM) ?? undefined,
    maxHeightDiffM: parseNum(rec.maxHeightDiffM) ?? undefined,
    outdoorTempMinCoolingC: parseNum(rec.outdoorTempMinCoolingC) ?? undefined,
    outdoorTempMaxCoolingC: parseNum(rec.outdoorTempMaxCoolingC) ?? undefined,
    outdoorTempMinHeatingC: parseNum(rec.outdoorTempMinHeatingC) ?? undefined,
    maxRoomAreaM2: parseNum(rec.maxRoomAreaM2) ?? undefined,
  };
}

function buildVrfFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): VrfItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const component = parseVrfComponent(rec.component);
  if (!component) {
    issues.push(`${label} (${common.model}): не указан компонент (внутренний/наружный блок) — строка пропущена.`);
    return null;
  }
  const coolingKw = parseNum(rec.coolingKw);
  if (coolingKw === null || coolingKw <= 0) {
    issues.push(`${label} (${common.model}): не указана холодопроизводительность — строка пропущена.`);
    return null;
  }
  const indoorUnitType = component === "indoor" ? parseIndoorUnitType(rec.indoorUnitType) ?? "wall" : undefined;
  return {
    id: newId(),
    kind: "vrf",
    ...common,
    component,
    indoorUnitType,
    coolingKw,
    heatingKw: parseNum(rec.heatingKw) ?? 0,
    powerCoolingKw: parseNum(rec.powerCoolingKw) ?? undefined,
    powerHeatingKw: parseNum(rec.powerHeatingKw) ?? undefined,
    eer: parseNum(rec.eer) ?? undefined,
    cop: parseNum(rec.cop) ?? undefined,
    airflowM3h: parseNum(rec.airflowM3h) ?? undefined,
    noiseDba: parseNum(rec.noiseDba) ?? undefined,
    voltageV: parseNum(rec.voltageV) ?? undefined,
    refrigerant: (rec.refrigerant ?? "").trim() || undefined,
    maxIndoorUnits: parseNum(rec.maxIndoorUnits) ?? undefined,
    maxPipeLengthM: parseNum(rec.maxPipeLengthM) ?? undefined,
    maxHeightDiffM: parseNum(rec.maxHeightDiffM) ?? undefined,
    outdoorTempMinCoolingC: parseNum(rec.outdoorTempMinCoolingC) ?? undefined,
    outdoorTempMaxCoolingC: parseNum(rec.outdoorTempMaxCoolingC) ?? undefined,
    outdoorTempMinHeatingC: parseNum(rec.outdoorTempMinHeatingC) ?? undefined,
    maxConnectionRatio: parseNum(rec.maxConnectionRatio) ?? undefined,
  };
}

function buildChillerFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): ChillerItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const coolingKw = parseNum(rec.coolingKw);
  const powerCoolingKw = parseNum(rec.powerCoolingKw);
  if (coolingKw === null || coolingKw <= 0 || powerCoolingKw === null || powerCoolingKw <= 0) {
    issues.push(`${label} (${common.model}): нужны холодопроизводительность и потребление при охлаждении — строка пропущена.`);
    return null;
  }
  return {
    id: newId(),
    kind: "chiller",
    ...common,
    compressorType: (rec.compressorType ?? "").trim() || undefined,
    refrigerant: (rec.refrigerant ?? "").trim() || undefined,
    coolingKw,
    heatingKw: parseNum(rec.heatingKw) ?? undefined,
    powerCoolingKw,
    powerHeatingKw: parseNum(rec.powerHeatingKw) ?? undefined,
    eer: parseNum(rec.eer) ?? undefined,
    cop: parseNum(rec.cop) ?? undefined,
    waterFlowM3h: parseNum(rec.waterFlowM3h) ?? undefined,
    waterPressureDropKPa: parseNum(rec.waterPressureDropKPa) ?? undefined,
    minOutdoorTempC: parseNum(rec.minOutdoorTempC) ?? undefined,
    maxOutdoorTempC: parseNum(rec.maxOutdoorTempC) ?? undefined,
    voltageV: parseNum(rec.voltageV) ?? undefined,
  };
}

function buildFanCoilFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): FanCoilItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const fcTypeRaw = parseIndoorUnitType(rec.fcType);
  if (!fcTypeRaw || fcTypeRaw === "precision") {
    issues.push(`${label} (${common.model}): не указан или неизвестен тип фанкойла (настенный, канальный, кассетный, напольно-потолочный) — строка пропущена.`);
    return null;
  }
  const coolingKw = parseNum(rec.coolingKw);
  const heatingKw = parseNum(rec.heatingKw);
  const airflowM3h = parseNum(rec.airflowM3h);
  const waterFlowM3h = parseNum(rec.waterFlowM3h);
  const pressure = parseNum(rec.waterPressureDropKPa);
  if (
    coolingKw === null || coolingKw <= 0 ||
    heatingKw === null ||
    airflowM3h === null || airflowM3h <= 0 ||
    waterFlowM3h === null || waterFlowM3h <= 0 ||
    pressure === null || pressure < 0
  ) {
    issues.push(`${label} (${common.model}): нужны холодо- и теплопроизводительность, расход воздуха, расход воды и сопротивление по воде — строка пропущена.`);
    return null;
  }
  return {
    id: newId(),
    kind: "fanCoil",
    ...common,
    fcType: fcTypeRaw,
    coolingKw,
    heatingKw,
    airflowM3h,
    waterFlowM3h,
    waterPressureDropKPa: pressure,
    noiseDba: parseNum(rec.noiseDba) ?? 40,
    powerKw: parseNum(rec.powerKw) ?? undefined,
    voltageV: parseNum(rec.voltageV) ?? undefined,
  };
}

function buildCurtainFromRecord(rec: Record<string, string>, defaults: BuildDefaults, label: string, issues: string[]): CurtainItem | null {
  const common = commonFromRecord(rec, defaults);
  if (!common.model) {
    issues.push(`${label}: не указана модель — строка пропущена.`);
    return null;
  }
  const curtainType = parseCurtainType(rec.curtainType);
  const mounting = parseMounting(rec.mounting) ?? "horizontal";
  const maxDoorWidthM = parseNum(rec.maxDoorWidthM);
  const maxDoorHeightM = parseNum(rec.maxDoorHeightM);
  const airflowM3h = parseNum(rec.airflowM3h);
  const heatingKw = parseNum(rec.heatingKw);
  if (
    !curtainType ||
    maxDoorWidthM === null || maxDoorWidthM <= 0 ||
    maxDoorHeightM === null || maxDoorHeightM <= 0 ||
    airflowM3h === null || airflowM3h <= 0 ||
    heatingKw === null || heatingKw <= 0
  ) {
    issues.push(`${label} (${common.model}): нужны тип завесы, размеры проёма, расход воздуха и тепловая мощность — строка пропущена.`);
    return null;
  }
  return {
    id: newId(),
    kind: "curtain",
    ...common,
    curtainType,
    mounting,
    maxDoorWidthM,
    maxDoorHeightM,
    airflowM3h,
    heatingKw,
    fanPowerKw: parseNum(rec.fanPowerKw) ?? undefined,
    noiseDba: parseNum(rec.noiseDba) ?? undefined,
    voltageV: parseNum(rec.voltageV) ?? undefined,
  };
}

function buildItemFromRecord(
  kind: CatalogKind,
  rec: Record<string, string>,
  defaults: BuildDefaults,
  label: string,
  issues: string[],
): CatalogItem | null {
  switch (kind) {
    case "fans":
      return buildFanFromRecord(rec, defaults, label, issues);
    case "ahus":
      return buildAhuFromRecord(rec, defaults, label, issues);
    case "grilles":
      return buildGrilleFromRecord(rec, defaults, label, issues);
    case "valves":
      return buildValveFromRecord(rec, defaults, label, issues);
    case "filters":
      return buildFilterFromRecord(rec, defaults, label, issues);
    case "silencers":
      return buildSilencerFromRecord(rec, defaults, label, issues);
    case "coils":
      return buildCoilFromRecord(rec, defaults, label, issues);
    case "pumps":
      return buildPumpFromRecord(rec, defaults, label, issues);
    case "splits":
      return buildSplitFromRecord(rec, defaults, label, issues);
    case "vrf":
      return buildVrfFromRecord(rec, defaults, label, issues);
    case "chillers":
      return buildChillerFromRecord(rec, defaults, label, issues);
    case "fanCoils":
      return buildFanCoilFromRecord(rec, defaults, label, issues);
    case "curtains":
      return buildCurtainFromRecord(rec, defaults, label, issues);
  }
}

// --- Импорт CSV / XLSX ---------------------------------------------------------

function defaultsFromMeta(meta: CatalogMetaInput): BuildDefaults {
  return {
    manufacturer: meta.manufacturer?.trim() || "—",
    source: meta.source?.trim() || "Импортированный каталог",
    sourceUrl: meta.sourceUrl?.trim() || undefined,
    documentRevision: meta.documentRevision?.trim() || meta.version?.trim() || undefined,
    date: meta.date?.trim() || today(),
    verifiedAt: meta.verifiedAt?.trim() || undefined,
    verificationStatus: meta.verificationStatus ?? "needs_check",
    demo: meta.demo ?? false,
  };
}

/**
 * Собирает каталоги из позиций, разделяя проверенные, непроверенные и демонстрационные
 * позиции по разным каталогам (в одном каталоге не смешиваются).
 */
function buildCatalogsFromItems(
  kind: CatalogKind,
  meta: CatalogMetaInput,
  items: CatalogItem[],
  issues: string[],
): { catalog: CatalogRecord | null; additionalCatalogs: CatalogRecord[] } {
  for (const item of items) {
    if (item.verificationStatus === "verified" && !item.verifiedAt) {
      issues.push(`Позиция «${item.model}»: статус «проверено» без даты проверки — проверьте паспорт источника.`);
    }
  }
  type Group = { demo: boolean; verificationStatus: CatalogVerificationStatus; items: CatalogItem[] };
  const groups: Group[] = [];
  for (const item of items) {
    const demo = item.demo ?? false;
    const verificationStatus = item.verificationStatus ?? meta.verificationStatus ?? "needs_check";
    let g = groups.find((x) => x.demo === demo && x.verificationStatus === verificationStatus);
    if (!g) {
      g = { demo, verificationStatus, items: [] };
      groups.push(g);
    }
    g.items.push({ ...item, demo, verificationStatus });
  }
  const baseName = meta.name?.trim() || "Импортированный каталог";
  const split = groups.length > 1;
  const now = new Date().toISOString();
  const catalogs = groups.map((g, index) => {
    const first = g.items[0]!;
    const name = split
      ? `${baseName} — ${g.verificationStatus === "verified" ? "проверенные" : "требует сверки"}${g.demo ? " (демо)" : ""}`
      : baseName;
    const record: CatalogRecord = {
      id: meta.id && index === 0 ? meta.id : newId(),
      name,
      kind,
      manufacturer: meta.manufacturer?.trim() || first.manufacturer || first.brand || "—",
      source: meta.source?.trim() || first.source || "Импортированный каталог",
      sourceUrl: meta.sourceUrl?.trim() || first.sourceUrl || undefined,
      date: meta.date?.trim() || first.date || today(),
      version: meta.version?.trim() || meta.documentRevision?.trim() || first.documentRevision || undefined,
      verifiedAt: meta.verifiedAt?.trim() || first.verifiedAt || undefined,
      verificationStatus: g.verificationStatus,
      demo: g.demo,
      items: g.items,
      createdAt: now,
      updatedAt: now,
    };
    return withCatalogChecksum(record);
  });
  return { catalog: catalogs[0] ?? null, additionalCatalogs: catalogs.slice(1) };
}

export function parseCatalogRows(
  kind: CatalogKind,
  rows: string[][],
  meta: CatalogMetaInput = {},
): CatalogImportResult {
  if (!CATALOG_KINDS.includes(kind)) {
    return { catalog: null, issues: [`Неизвестный вид каталога: ${String(kind)}.`] };
  }
  if (rows.length < 2) {
    return { catalog: null, issues: ["Файл пуст: нужна строка заголовка и хотя бы одна строка данных."] };
  }
  const columns = catalogColumns(kind);
  const headerMap = new Map<string, string>();
  for (const col of columns) headerMap.set(normHeader(col.label), col.key);
  for (const [alias, key] of Object.entries(HEADER_ALIASES)) {
    const h = normHeader(alias);
    if (!headerMap.has(h)) headerMap.set(h, key);
  }

  const headerKeys = rows[0]!.map((h) => headerMap.get(normHeader(h)) ?? null);
  if (!headerKeys.includes("model")) {
    return {
      catalog: null,
      issues: ["В заголовке не найдена колонка «Модель». Скачайте шаблон CSV для выбранного вида каталога."],
    };
  }

  const defaults = defaultsFromMeta(meta);
  const issues: string[] = [];
  const items: CatalogItem[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    if (!row.some((c) => c.trim() !== "")) continue;
    const rec: Record<string, string> = {};
    headerKeys.forEach((key, idx) => {
      if (key) rec[key] = (row[idx] ?? "").trim();
    });
    const item = buildItemFromRecord(kind, rec, defaults, `Строка ${r + 1}`, issues);
    if (item) items.push(item);
  }

  if (items.length === 0) {
    issues.push("Не удалось импортировать ни одной позиции.");
    return { catalog: null, issues };
  }

  const built = buildCatalogsFromItems(kind, meta, items, issues);
  return { ...built, issues };
}

export function parseCatalogCsv(kind: CatalogKind, text: string, meta: CatalogMetaInput = {}): CatalogImportResult {
  return parseCatalogRows(kind, parseCsv(text), meta);
}

export async function parseCatalogXlsx(kind: CatalogKind, data: ArrayBuffer, meta: CatalogMetaInput = {}): Promise<CatalogImportResult> {
  const rows = await parseXlsxRows(data);
  return parseCatalogRows(kind, rows, meta);
}

// --- JSON ----------------------------------------------------------------------

function rawValueToString(key: string, value: unknown): string {
  if (value === undefined || value === null) return "";
  if (key === "curve" && Array.isArray(value)) {
    const pts: FanCurvePoint[] = [];
    for (const raw of value) {
      if (!raw || typeof raw !== "object") continue;
      const o = raw as Record<string, unknown>;
      const q = Number(o.qM3h);
      const p = Number(o.pPa);
      if (!Number.isFinite(q) || !Number.isFinite(p)) continue;
      const eta = o.efficiency !== undefined ? Number(o.efficiency) : undefined;
      pts.push({
        qM3h: q,
        pPa: p,
        efficiency: eta !== undefined && Number.isFinite(eta) ? (eta > 1 ? Math.min(1, eta / 100) : eta) : undefined,
      });
    }
    return serializeCurve(pts);
  }
  if (key === "sections" && Array.isArray(value)) {
    const sections: AhuSectionSpec[] = [];
    for (const raw of value) {
      if (!raw || typeof raw !== "object") continue;
      const o = raw as Record<string, unknown>;
      const kind = String(o.kind ?? "") as AhuSectionKind;
      if (!(kind in AHU_SECTION_LABELS)) continue;
      const pressureRaw = o.pressureAtRatedPa;
      const pressure = pressureRaw === undefined || pressureRaw === null || pressureRaw === "" ? undefined : Number(pressureRaw);
      sections.push({
        kind,
        label: AHU_SECTION_LABELS[kind],
        pressureAtRatedPa: pressure !== undefined && Number.isFinite(pressure) ? pressure : undefined,
      });
    }
    return serializeSections(sections);
  }
  if (key === "pumpCurve" && Array.isArray(value)) {
    const pts: PumpCurvePoint[] = [];
    for (const raw of value) {
      if (!raw || typeof raw !== "object") continue;
      const o = raw as Record<string, unknown>;
      const q = Number(o.qM3h);
      const h = Number(o.hM);
      if (Number.isFinite(q) && Number.isFinite(h) && q >= 0 && h >= 0) pts.push({ qM3h: q, hM: h });
    }
    return serializePumpCurve(pts);
  }
  if (key === "settingCurve" && Array.isArray(value)) {
    const pts: ValveSettingPoint[] = [];
    for (const raw of value) {
      if (!raw || typeof raw !== "object") continue;
      const o = raw as Record<string, unknown>;
      const setting = Number(o.setting);
      const kv = Number(o.kvM3h);
      if (Number.isFinite(setting) && Number.isFinite(kv) && setting >= 0 && kv >= 0) pts.push({ setting, kvM3h: kv });
    }
    pts.sort((a, b) => a.setting - b.setting);
    return serializeValveSettingCurve(pts);
  }
  if (key === "sections") {
    // Секции уже обработаны в виде массива выше; сюда попадает только неожиданный формат.
    return typeof value === "string" ? value : "";
  }
  if ((key === "soundPowerByOctaveDb" || key === "insertionLossDb") && Array.isArray(value)) {
    const nums = value.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v >= 0);
    return nums.join(";");
  }
  if (key === "efficiencyPeak" || key === "recoveryEfficiency") {
    const n = Number(value);
    if (Number.isFinite(n)) return String(n <= 1 ? n * 100 : n);
  }
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

export function parseCatalogJson(text: string, fallbackMeta: CatalogMetaInput = {}): CatalogImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { catalog: null, issues: ["Файл не является корректным JSON."] };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { catalog: null, issues: ["Ожидался JSON-объект каталога вида { kind, meta, items }."] };
  }
  const obj = data as Record<string, unknown>;
  const kind = obj.kind as CatalogKind;
  if (!CATALOG_KINDS.includes(kind)) {
    return {
      catalog: null,
      issues: [`Не указан или неизвестен вид каталога (kind). Допустимо: ${CATALOG_KINDS.join(", ")}.`],
    };
  }
  if (!Array.isArray(obj.items)) {
    return { catalog: null, issues: ["В файле нет массива items с позициями оборудования."] };
  }
  const metaObj = (obj.meta && typeof obj.meta === "object" ? obj.meta : {}) as Record<string, unknown>;
  const pickStr = (...values: unknown[]): string | undefined => {
    for (const v of values) {
      if (typeof v === "string" && v.trim() !== "") return v;
    }
    return undefined;
  };
  const statusRaw = pickStr(metaObj.verificationStatus, obj.verificationStatus);
  const meta: CatalogMetaInput = {
    id: pickStr(metaObj.id, obj.id, fallbackMeta.id),
    name: pickStr(metaObj.name, obj.name, fallbackMeta.name),
    manufacturer: pickStr(metaObj.manufacturer, obj.manufacturer, fallbackMeta.manufacturer),
    source: pickStr(metaObj.source, obj.source, fallbackMeta.source),
    sourceUrl: pickStr(metaObj.sourceUrl, obj.sourceUrl, fallbackMeta.sourceUrl),
    date: pickStr(metaObj.date, metaObj.documentDate, obj.date, obj.documentDate, fallbackMeta.date),
    version: pickStr(metaObj.version, metaObj.revision, metaObj.documentRevision, obj.version, fallbackMeta.version, fallbackMeta.documentRevision),
    documentRevision: pickStr(metaObj.documentRevision, metaObj.revision, metaObj.version, fallbackMeta.documentRevision, fallbackMeta.version),
    verifiedAt: pickStr(metaObj.verifiedAt, obj.verifiedAt, fallbackMeta.verifiedAt),
    verificationStatus: parseVerificationStatus(statusRaw) ?? fallbackMeta.verificationStatus,
    demo: typeof metaObj.demo === "boolean" ? metaObj.demo : typeof obj.demo === "boolean" ? obj.demo : fallbackMeta.demo,
  };

  const defaults = defaultsFromMeta(meta);
  const issues: string[] = [];
  const items: CatalogItem[] = [];
  obj.items.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") {
      issues.push(`Позиция ${index + 1}: ожидался объект — пропущена.`);
      return;
    }
    const record: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      const recordKey =
        kind === "pumps" && key === "curve"
          ? "pumpCurve"
          : key === "revision" || key === "version"
            ? "documentRevision"
            : key;
      if (recordKey === "documentRevision" && record.documentRevision !== undefined) continue;
      record[recordKey] = rawValueToString(recordKey, value);
    }
    const item = buildItemFromRecord(kind, record, defaults, `Позиция ${index + 1}`, issues);
    if (item) items.push(item);
  });

  if (items.length === 0) {
    issues.push("Не удалось импортировать ни одной позиции.");
    return { catalog: null, issues };
  }

  const built = buildCatalogsFromItems(kind, meta, items, issues);
  return { ...built, issues };
}

// --- Экспорт -------------------------------------------------------------------

export function catalogToJson(catalog: CatalogRecord): string {
  return JSON.stringify(
    {
      format: "ov-proekt-catalog",
      formatVersion: 2,
      kind: catalog.kind,
      meta: {
        id: catalog.id,
        name: catalog.name,
        manufacturer: catalog.manufacturer,
        source: catalog.source,
        sourceUrl: catalog.sourceUrl,
        date: catalog.date,
        version: catalog.version,
        revision: catalog.version,
        documentDate: catalog.date,
        verifiedAt: catalog.verifiedAt,
        verificationStatus: catalog.verificationStatus,
        demo: catalog.demo,
        checksum: catalog.checksum,
      },
      items: catalog.items,
    },
    null,
    2,
  );
}

export function catalogToCsv(catalog: CatalogRecord): string {
  const columns = catalogColumns(catalog.kind);
  const lines: string[] = [];
  lines.push(columns.map((c) => csvEscape(c.label)).join(";"));
  for (const item of catalog.items) {
    const rec = itemToRecord(catalog.kind, item, catalog);
    lines.push(columns.map((c) => csvEscape(rec[c.key] ?? "")).join(";"));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function catalogTemplateCsv(kind: CatalogKind): string {
  const demo = DEMO_CATALOGS.find((c) => c.kind === kind);
  const sample = demo?.items.slice(0, 2) ?? [];
  const columns = catalogColumns(kind);
  const lines: string[] = [];
  lines.push(columns.map((c) => csvEscape(c.label)).join(";"));
  for (const item of sample) {
    const rec = itemToRecord(kind, item, demo);
    lines.push(columns.map((c) => csvEscape(rec[c.key] ?? "")).join(";"));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
