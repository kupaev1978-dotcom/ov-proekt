import Dexie, { type Table } from "dexie";
import type { ClimateParams } from "../norms/climate";
import type { EnvelopeKind, Orientation } from "../core/heatLoss";
import type { AirScheme, HumidificationMode, RecoveryMode } from "../core/airHandling";
import type { DuctSectionData } from "../core/ductNetwork";
import type { CatalogKind, CatalogRecord } from "../catalog/schema";
import type { ProjectDocForm } from "../domain/docForm";
import type { SavedAct } from "../domain/acts";

/**
 * Схема данных v1. Пока только структуры и индексы;
 * наполнение — по мере фаз дорожной карты.
 */

/** Настройки обработки приточного воздуха (фаза 3), сохраняются в проекте. */
export interface AirHandlingSettings {
  scheme: AirScheme;
  /** КПД рекуперации 0…1. */
  recoveryEfficiency: number;
  recoveryMode: RecoveryMode;
  /** Доля рециркуляции 0…0.9. */
  recirculationShare: number;
  humidification: HumidificationMode;
}

export interface ProjectRow {
  id: string;
  name: string;
  customer?: string;
  executor?: string;
  city?: string;
  climate?: ClimateParams;
  airHandling?: AirHandlingSettings;
  /** Оформление документации: титул, штамп, подписи, формы спецификации и ВОР. */
  docForm?: ProjectDocForm;
  /** Сохранённые акты сдачи инженерных сетей. */
  acts?: SavedAct[];
  createdAt: string;
  updatedAt: string;
  formatVersion: number;
}

export interface BuildingRow {
  id: string;
  projectId: string;
  name: string;
  floorsCount?: number;
  floorHeightM?: number;
  functionalClass?: string;
  fireResistanceDegree?: string;
  notes?: string;
}

export interface FloorRow {
  id: string;
  buildingId: string;
  number: number;
  name?: string;
  /** Импортированный план этажа (data URL изображения). */
  planImage?: string;
}

export type RoomPurpose =
  | "living"
  | "bedroom"
  | "kitchen"
  | "bathroom"
  | "office"
  | "meeting"
  | "corridor"
  | "trading"
  | "warehouse"
  | "server"
  | "electrical"
  | "classroom"
  | "medical"
  | "hotel"
  | "gym"
  | "production"
  | "canteen"
  | "parking"
  | "technical"
  | "airlock"
  | "mgnSafety"
  | "other";

/** Введённые пользователем данные для расчёта тепловлажностных нагрузок помещения. */
export interface EnvelopeElementRow {
  kind: EnvelopeKind;
  name: string;
  areaM2: number;
  resistanceM2KW: number;
  correction?: number;
  addition?: number;
  /** Ориентация — для остекления, если солнечные поступления не заданы отдельно. */
  orientation?: Orientation;
}

export interface HarmfulSourceRow {
  name: string;
  /** Выделение вредного вещества, мг/ч. */
  emissionMgPerH: number;
  /** ПДК рабочей зоны, мг/м³. */
  pdkMgM3: number;
  /** Фоновая концентрация в приточном воздухе, мг/м³. */
  backgroundMgM3?: number;
}

export interface RoomLoads {
  envelope?: EnvelopeElementRow[];
  infiltrationAirChanges?: number;
  glazingAreaM2?: number;
  glazingOrientation?: Orientation;
  /** Коэффициент затенения 0…1. */
  glazingShading?: number;
  /** Расчётные теплопоступления от оборудования, Вт (переопределяет справочное значение). */
  equipmentW?: number;
  /** Удельные теплопоступления от освещения, Вт/м² (переопределяет справочное значение). */
  lightingWm2?: number;
  /** Прочие влагопоступления, г/ч. */
  moistureGPerH?: number;
  harmful?: HarmfulSourceRow[];
}

export interface RoomRow {
  id: string;
  floorId: string;
  number: string;
  name: string;
  purpose: RoomPurpose;
  areaM2: number;
  heightM: number;
  people?: number;
  notes?: string;
  /** Код системы притока (например, П1). */
  supplySystem?: string;
  /** Код системы вытяжки (например, В1). */
  exhaustSystem?: string;
  /** Ограждения, инфильтрация, теплопоступления и вредности (фаза 2). */
  loads?: RoomLoads;
}

export interface SystemRow {
  id: string;
  buildingId: string;
  code: string;
  kind: "supply" | "exhaust" | "supplyExhaust" | "smoke" | "pressurization" | "emergency";
  name?: string;
}

export interface CalculationRow {
  id: string;
  projectId: string;
  kind: string;
  inputJson: string;
  inputHash?: string;
  resultJson?: string;
  engineVersion: string;
  createdAt: string;
}

export interface RevisionRow {
  id: string;
  projectId: string;
  number: number;
  inputHash: string;
  snapshotJson: string;
  createdAt: string;
  comment?: string;
}

export interface SettingRow {
  key: string;
  valueJson: string;
}

/** Сеть воздуховодов системы (фаза 4): топология и настройки расчёта. */
export interface DuctNetworkRow {
  id: string;
  projectId: string;
  systemCode: string;
  systemKind: "supply" | "exhaust";
  sections: DuctSectionData[];
  /** Потери в оборудовании установки (фильтр, калорифер, шумоглушитель), Па. */
  equipmentLossPa?: number;
  /** Запас напора, %. */
  reservePercent?: number;
  /** Допустимая невязка ветвей, %. */
  maxMismatchPercent?: number;
  updatedAt: string;
}

/** Пользовательский каталог оборудования (фаза 5). Демо-каталоги в БД не хранятся. */
export interface CatalogRow {
  id: string;
  name: string;
  kind: CatalogKind;
  manufacturer?: string;
  source: string;
  sourceUrl?: string;
  date: string;
  version?: string;
  verifiedAt?: string;
  verificationStatus?: CatalogRecord["verificationStatus"];
  checksum?: string;
  demo?: boolean;
  items: CatalogRecord["items"];
  createdAt: string;
  updatedAt: string;
}

/** Сохранённый подбор оборудования (фаза 5). payloadJson — сериализованный результат подбора. */
export interface SelectionRow {
  id: string;
  projectId: string;
  kind: "fan" | "ahu" | "grille" | "split" | "precision" | "multisplit" | "vrf" | "chiller" | "fanCoil" | "curtain";
  systemCode?: string;
  roomId?: string;
  createdAt: string;
  payloadJson: string;
}

export class OvDatabase extends Dexie {
  projects!: Table<ProjectRow, string>;
  buildings!: Table<BuildingRow, string>;
  floors!: Table<FloorRow, string>;
  rooms!: Table<RoomRow, string>;
  systems!: Table<SystemRow, string>;
  networks!: Table<DuctNetworkRow, string>;
  catalogs!: Table<CatalogRow, string>;
  selections!: Table<SelectionRow, string>;
  calculations!: Table<CalculationRow, string>;
  revisions!: Table<RevisionRow, string>;
  settings!: Table<SettingRow, string>;

  constructor() {
    super("ov-proekt");
    this.version(1).stores({
      projects: "id, name, updatedAt",
      buildings: "id, projectId",
      floors: "id, buildingId, number",
      rooms: "id, floorId, purpose",
      systems: "id, buildingId, kind",
      calculations: "id, projectId, kind, createdAt",
      revisions: "id, projectId, number",
      settings: "key",
    });
    this.version(2).stores({
      projects: "id, name, updatedAt",
      buildings: "id, projectId",
      floors: "id, buildingId, number",
      rooms: "id, floorId, purpose",
      systems: "id, buildingId, kind",
      networks: "id, projectId, systemCode",
      calculations: "id, projectId, kind, createdAt",
      revisions: "id, projectId, number",
      settings: "key",
    });
    this.version(3).stores({
      projects: "id, name, updatedAt",
      buildings: "id, projectId",
      floors: "id, buildingId, number",
      rooms: "id, floorId, purpose",
      systems: "id, buildingId, kind",
      networks: "id, projectId, systemCode",
      catalogs: "id, kind",
      selections: "id, projectId, kind",
      calculations: "id, projectId, kind, createdAt",
      revisions: "id, projectId, number",
      settings: "key",
    });
  }
}

export const db = new OvDatabase();
