import Dexie, { type Table } from "dexie";
import type { ClimateParams } from "../norms/climate";
import type { EnvelopeKind, Orientation } from "../core/heatLoss";
import type { AirScheme, HumidificationMode, RecoveryMode } from "../core/airHandling";
import type { DuctSectionData } from "../core/ductNetwork";
import type { CatalogKind, CatalogRecord } from "../catalog/schema";
import type { ProjectDocForm } from "../domain/docForm";
import type { SavedAct } from "../domain/acts";
import type { ProjectElectricalSettings } from "../domain/electricalSettings";
import type { ProjectEnergySettings } from "../domain/energySettings";
import type { ProjectBcfSettings } from "../domain/bcfSettings";
import type { ProjectJournalTracking } from "../domain/journalTracking";
import type { ReportSectionId } from "../domain/reportSections";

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
  /** Шаблон, по которому создан проект (для пометки о демонстрационных данных). */
  templateId?: string;
  /** Пометка о демонстрационном характере данных шаблона. */
  templateNotice?: string;
  /** Настройки расчёта электрических нагрузок (коэффициент одновременности и др.). */
  electrical?: ProjectElectricalSettings;
  /** Настройки расчёта энергоэффективности и годового энергопотребления. */
  energy?: ProjectEnergySettings;
  /** Автор и сохранённые пользователем комментарии для экспорта замечаний BCF. */
  bcf?: ProjectBcfSettings;
  /** Статусы, ответственные и сроки замечаний журнала проверок. */
  journal?: ProjectJournalTracking;
  /** Выбранные разделы отчёта; отсутствие поля означает все разделы. */
  reportSections?: ReportSectionId[];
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

/** Точка разметки на плане этажа в пикселях исходного изображения. */
export interface PlanPoint {
  x: number;
  y: number;
}

/** Положение помещения на подложке плана: прямоугольник (две противоположные точки) или контур. */
export interface RoomPlanPlacement {
  kind: "rect" | "polygon";
  points: PlanPoint[];
}

/** Вид оборудования, размещаемого на плане этажа. */
export type PlanEquipmentKind = "grille" | "diffuser" | "valve" | "equipment";

/** Размещённое на плане оборудование с привязкой к системе и помещению. */
export interface PlanEquipmentItem {
  id: string;
  kind: PlanEquipmentKind;
  /** Код системы (например, П1, В1). */
  systemCode: string;
  /** Помещение, к которому относится позиция. */
  roomId?: string;
  /** Марка, модель или подпись позиции. */
  label?: string;
  /** Координаты в пикселях исходного изображения плана. */
  x: number;
  y: number;
}

export interface FloorRow {
  id: string;
  buildingId: string;
  number: number;
  name?: string;
  /** Импортированный план этажа (data URL изображения PNG/JPG). */
  planImage?: string;
  /** Размеры исходного изображения плана, px (для привязки разметки). */
  planWidthPx?: number;
  planHeightPx?: number;
  /** Масштаб подложки: пикселей изображения на 1 м. */
  planPxPerM?: number;
  /** Оборудование, размещённое на плане этажа. */
  planEquipment?: PlanEquipmentItem[];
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
  /** Разметка помещения на подложке плана этажа (пиксели исходного изображения). */
  planPlacement?: RoomPlanPlacement;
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
  kind: "fan" | "ahu" | "grille" | "heater" | "cooler" | "split" | "precision" | "multisplit" | "vrf" | "chiller" | "fanCoil" | "curtain";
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
    // Версия 4: подложка плана этажа (размеры изображения и масштаб) и разметка
    // помещений на плане (room.planPlacement). Поля неиндексируемые, поэтому
    // схема хранилищ сохраняется, а миграция проверяет и очищает некорректную разметку.
    this.version(4)
      .stores({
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
      })
      .upgrade(async (tx) => {
        await tx
          .table("rooms")
          .toCollection()
          .modify((room: RoomRow) => {
            const placement = room.planPlacement;
            if (!placement) return;
            const points = Array.isArray(placement.points) ? placement.points : [];
            const minPoints = placement.kind === "polygon" ? 3 : 2;
            const validKind = placement.kind === "rect" || placement.kind === "polygon";
            const validPoints =
              points.length >= minPoints &&
              points.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
            if (!validKind || !validPoints) delete room.planPlacement;
          });
      });
    // Версия 5: оборудование на плане этажа (floor.planEquipment) с привязкой
    // к системе и помещению; миграция очищает некорректные записи.
    this.version(5)
      .stores({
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
      })
      .upgrade(async (tx) => {
        await tx
          .table("floors")
          .toCollection()
          .modify((floor: FloorRow) => {
            if (!floor.planEquipment) return;
            const items = Array.isArray(floor.planEquipment) ? floor.planEquipment : [];
            const kinds = new Set<PlanEquipmentKind>(["grille", "diffuser", "valve", "equipment"]);
            const valid = items.filter(
              (item) =>
                item &&
                kinds.has(item.kind) &&
                typeof item.id === "string" &&
                item.id !== "" &&
                typeof item.systemCode === "string" &&
                Number.isFinite(item.x) &&
                Number.isFinite(item.y),
            );
            if (valid.length > 0) floor.planEquipment = valid;
            else delete floor.planEquipment;
          });
      });
  }
}

export const db = new OvDatabase();
