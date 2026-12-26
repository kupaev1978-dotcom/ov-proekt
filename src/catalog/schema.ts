/**
 * Схема каталогов оборудования (фаза 5).
 * Все поля — данные; значения из демонстрационного каталога помечаются demo: true.
 */

export type CatalogKind = "fans" | "ahus" | "grilles" | "valves" | "filters" | "silencers";

export const CATALOG_KIND_LABELS: Record<CatalogKind, string> = {
  fans: "Вентиляторы",
  ahus: "Центральные установки",
  grilles: "Решётки и диффузоры",
  valves: "Клапаны и арматура",
  filters: "Фильтры",
  silencers: "Шумоглушители",
};

export const CATALOG_KINDS: CatalogKind[] = ["fans", "ahus", "grilles", "valves", "filters", "silencers"];

export interface CatalogBaseItem {
  id: string;
  brand: string;
  model: string;
  name: string;
  /** Источник данных позиции (каталог/сайт/документ). */
  source: string;
  /** Дата/версия данных. */
  date: string;
  /** Демонстрационная позиция (не каталог производителя). */
  demo?: boolean;
  priceRub?: number;
  notes?: string;
}

// --- Вентиляторы -------------------------------------------------------------

export interface FanCurvePoint {
  qM3h: number;
  pPa: number;
  /** КПД в долях (0…1), если известен. */
  efficiency?: number;
}

export type FanType = "radial" | "axial" | "duct" | "roof" | "smoke";
export type FanExecution = "normal" | "explosion" | "smokeF400" | "smokeF600";

export const FAN_TYPE_LABELS: Record<FanType, string> = {
  radial: "Радиальный",
  axial: "Осевой",
  duct: "Канальный",
  roof: "Крышный",
  smoke: "Дымоудаления",
};

export const FAN_EXECUTION_LABELS: Record<FanExecution, string> = {
  normal: "Обычное",
  explosion: "Взрывозащищённое",
  smokeF400: "Дымоудаление F400",
  smokeF600: "Дымоудаление F600",
};

export interface FanItem extends CatalogBaseItem {
  kind: "fan";
  fanType: FanType;
  execution: FanExecution;
  flowMinM3h?: number;
  flowMaxM3h: number;
  pressureMaxPa: number;
  efficiencyPeak: number;
  rpm: number;
  motorPowerKw: number;
  voltageV?: number;
  currentA?: number;
  noiseDba: number;
  maxTempC: number;
  curve: FanCurvePoint[];
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  massKg?: number;
}

// --- Центральные установки ---------------------------------------------------

export type AhuSectionKind = "valve" | "filter" | "heater" | "cooler" | "humidifier" | "recovery" | "fan" | "silencer";

export const AHU_SECTION_LABELS: Record<AhuSectionKind, string> = {
  valve: "Клапан приточный",
  filter: "Фильтр",
  heater: "Калорифер",
  cooler: "Охладитель",
  humidifier: "Увлажнитель",
  recovery: "Рекуператор",
  fan: "Вентиляторный блок",
  silencer: "Шумоглушитель",
};

export interface AhuSectionSpec {
  kind: AhuSectionKind;
  label: string;
  pressureAtRatedPa: number;
  note?: string;
}

export interface AhuItem extends CatalogBaseItem {
  kind: "ahu";
  ratedFlowM3h: number;
  flowMinM3h: number;
  flowMaxM3h: number;
  maxPressurePa: number;
  faceAreaM2: number;
  maxSectionVelocityMs: number;
  sections: AhuSectionSpec[];
  widthMm?: number;
  heightMm?: number;
  lengthMm?: number;
  massKg?: number;
  fanPowerKw?: number;
  heatingPowerKw?: number;
  coolingPowerKw?: number;
  recoveryEfficiency?: number;
}

// --- Решётки и диффузоры -----------------------------------------------------

export type GrilleType = "supplyGrille" | "exhaustGrille" | "ceilingDiffuser" | "slotDiffuser";

export const GRILLE_TYPE_LABELS: Record<GrilleType, string> = {
  supplyGrille: "Решётка приточная",
  exhaustGrille: "Решётка вытяжная",
  ceilingDiffuser: "Диффузор потолочный",
  slotDiffuser: "Диффузор щелевой",
};

export interface GrilleItem extends CatalogBaseItem {
  kind: "grille";
  grilleType: GrilleType;
  widthMm: number;
  heightMm: number;
  freeAreaM2: number;
  ratedFlowM3h: number;
  pressureDropPa: number;
  maxVelocityMs: number;
  noiseDba: number;
  throwM?: number;
  material?: string;
}

// --- Клапаны и арматура ------------------------------------------------------

export type ValveType = "airDamper" | "checkValve" | "fireDamper" | "smokeDamper" | "balancingValve";

export const VALVE_TYPE_LABELS: Record<ValveType, string> = {
  airDamper: "Клапан воздушный",
  checkValve: "Клапан обратный",
  fireDamper: "Клапан противопожарный",
  smokeDamper: "Клапан дымовой",
  balancingValve: "Клапан балансировочный",
};

export interface ValveItem extends CatalogBaseItem {
  kind: "valve";
  valveType: ValveType;
  diameterMm?: number;
  widthMm?: number;
  heightMm?: number;
  fireResistanceClass?: string;
  pressureDropPa?: number;
  maxVelocityMs?: number;
  actuator?: string;
  voltageV?: number;
}

// --- Фильтры -----------------------------------------------------------------

export interface FilterItem extends CatalogBaseItem {
  kind: "filter";
  filterClass: string;
  widthMm: number;
  heightMm: number;
  depthMm?: number;
  faceAreaM2: number;
  ratedFlowM3h: number;
  initialPressurePa: number;
  finalPressurePa: number;
  dustCapacityG?: number;
  maxVelocityMs?: number;
}

// --- Шумоглушители -----------------------------------------------------------

export interface SilencerItem extends CatalogBaseItem {
  kind: "silencer";
  shape: "round" | "rect";
  diameterMm?: number;
  widthMm?: number;
  heightMm?: number;
  lengthMm: number;
  ratedFlowM3h: number;
  pressureDropPa: number;
  noiseReductionDba?: number;
  maxVelocityMs?: number;
}

export type CatalogItem = FanItem | AhuItem | GrilleItem | ValveItem | FilterItem | SilencerItem;

export type CatalogItemFor<K extends CatalogKind> = K extends "fans"
  ? FanItem
  : K extends "ahus"
    ? AhuItem
    : K extends "grilles"
      ? GrilleItem
      : K extends "valves"
        ? ValveItem
        : K extends "filters"
          ? FilterItem
          : SilencerItem;

export function itemKindOf(kind: CatalogKind): CatalogItem["kind"] {
  switch (kind) {
    case "fans":
      return "fan";
    case "ahus":
      return "ahu";
    case "grilles":
      return "grille";
    case "valves":
      return "valve";
    case "filters":
      return "filter";
    case "silencers":
      return "silencer";
  }
}

/** Каталог оборудования (демонстрационный или импортированный пользователем). */
export interface CatalogRecord {
  id: string;
  name: string;
  kind: CatalogKind;
  source: string;
  date: string;
  version?: string;
  demo?: boolean;
  items: CatalogItem[];
  createdAt: string;
  updatedAt: string;
}
