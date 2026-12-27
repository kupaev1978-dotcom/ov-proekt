/**
 * Схема каталогов оборудования (фаза 5).
 * Все поля — данные; значения из демонстрационного каталога помечаются demo: true.
 * Для реальных каталогов обязателен паспорт источника: производитель, ссылка на
 * официальный источник, ревизия/дата документа, дата и статус проверки.
 */

import type { CatalogVerificationStatus } from "../core/catalogRef";

export type { CatalogVerificationStatus };

export type CatalogKind =
  | "fans"
  | "ahus"
  | "grilles"
  | "valves"
  | "filters"
  | "silencers"
  | "coils"
  | "pumps"
  | "splits"
  | "vrf"
  | "chillers"
  | "fanCoils"
  | "curtains";

export const CATALOG_KIND_LABELS: Record<CatalogKind, string> = {
  fans: "Вентиляторы",
  ahus: "Центральные установки",
  grilles: "Решётки и диффузоры",
  valves: "Клапаны и арматура",
  filters: "Фильтры",
  silencers: "Шумоглушители",
  coils: "Калориферы и охладители",
  pumps: "Насосы",
  splits: "Кондиционеры (сплит, мультисплит, прецизионные)",
  vrf: "VRF/VRV — блоки",
  chillers: "Чиллеры",
  fanCoils: "Фанкойлы",
  curtains: "Воздушно-тепловые завесы",
};

export const CATALOG_KINDS: CatalogKind[] = [
  "fans",
  "ahus",
  "grilles",
  "valves",
  "filters",
  "silencers",
  "coils",
  "pumps",
  "splits",
  "vrf",
  "chillers",
  "fanCoils",
  "curtains",
];

export interface CatalogBaseItem {
  id: string;
  brand: string;
  model: string;
  name: string;
  /** Производитель позиции (если не задан — используется brand). */
  manufacturer?: string;
  /** Источник данных позиции (каталог/сайт/документ). */
  source: string;
  /** Ссылка на официальный источник (каталог, сайт или документ производителя). */
  sourceUrl?: string;
  /** Ревизия документа-источника. */
  documentRevision?: string;
  /** Дата/версия данных (дата документа). */
  date: string;
  /** Дата проверки позиции. */
  verifiedAt?: string;
  /** Статус проверки позиции. */
  verificationStatus?: CatalogVerificationStatus;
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
  /** Паспортные октавные уровни звуковой мощности 63…8000 Гц, дБ (если есть). */
  soundPowerByOctaveDb?: number[];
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
  /** Потери давления при номинальном расходе, Па; undefined — «нет данных». */
  pressureAtRatedPa?: number;
  note?: string;
}

export interface AhuItem extends CatalogBaseItem {
  kind: "ahu";
  /** Номинальный расход, м³/ч; undefined — «нет данных». */
  ratedFlowM3h?: number;
  flowMinM3h: number;
  flowMaxM3h: number;
  /** Максимальное давление, Па; undefined — «нет данных». */
  maxPressurePa?: number;
  /** Площадь сечения, м²; undefined — «нет данных». */
  faceAreaM2?: number;
  /** Макс. скорость в сечении, м/с; undefined — «нет данных». */
  maxSectionVelocityMs?: number;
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

export type ValveType = "airDamper" | "checkValve" | "fireDamper" | "smokeDamper" | "balancingValve" | "controlValve";

export const VALVE_TYPE_LABELS: Record<ValveType, string> = {
  airDamper: "Клапан воздушный",
  checkValve: "Клапан обратный",
  fireDamper: "Клапан противопожарный",
  smokeDamper: "Клапан дымовой",
  balancingValve: "Клапан балансировочный",
  controlValve: "Клапан регулирующий",
};

export interface ValveSettingPoint {
  /** Настройка в единицах каталога (обороты, % или ступень). */
  setting: number;
  /** Пропускная способность Kv при этой настройке, м³/ч. */
  kvM3h: number;
}

export interface ValveItem extends CatalogBaseItem {
  kind: "valve";
  valveType: ValveType;
  diameterMm?: number;
  widthMm?: number;
  heightMm?: number;
  fireResistanceClass?: string;
  pressureDropPa?: number;
  /** Пропускная способность Kv (Kvs — максимальная), м³/ч. */
  kvM3h?: number;
  /** Табличная характеристика Kv по настройке (для балансировочных клапанов). */
  settingCurve?: ValveSettingPoint[];
  /** Единица настройки: «оборот», «%», «ступень» и т. п. */
  settingUnit?: string;
  maxVelocityMs?: number;
  actuator?: string;
  voltageV?: number;
}

// --- Фильтры -----------------------------------------------------------------

export interface FilterItem extends CatalogBaseItem {
  kind: "filter";
  filterClass: string;
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  faceAreaM2?: number;
  ratedFlowM3h?: number;
  initialPressurePa?: number;
  finalPressurePa?: number;
  dustCapacityG?: number;
  maxVelocityMs?: number;
}

// --- Шумоглушители -----------------------------------------------------------

export interface SilencerItem extends CatalogBaseItem {
  kind: "silencer";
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
}

// --- Калориферы и охладители ---------------------------------------------------

export type CoilKind = "heater" | "cooler";
export type CoilMedium = "water" | "electric";

export const COIL_KIND_LABELS: Record<CoilKind, string> = {
  heater: "Нагреватель",
  cooler: "Охладитель",
};

export const COIL_MEDIUM_LABELS: Record<CoilMedium, string> = {
  water: "Водяной",
  electric: "Электрический",
};

export interface CoilItem extends CatalogBaseItem {
  kind: "coil";
  coilKind: CoilKind;
  medium: CoilMedium;
  /** Номинальный расход воздуха, м³/ч. */
  ratedAirflowM3h: number;
  /** Рабочий диапазон расхода воздуха, м³/ч. */
  airflowMinM3h: number;
  airflowMaxM3h: number;
  /** Номинальная тепловая/холодная мощность, кВт. */
  powerKw: number;
  /** Площадь живого (фронтального) сечения, м². */
  faceAreaM2: number;
  /** Допустимая скорость воздуха в живом сечении, м/с. */
  maxFaceVelocityMs: number;
  /** Сопротивление по воздуху при номинальном расходе, Па. */
  airPressureDropPa: number;
  /** Номинальный расход теплоносителя/холодоносителя, м³/ч (для водяных аппаратов). */
  waterFlowM3h?: number;
  /** Сопротивление по теплоносителю при номинальном расходе, кПа (для водяных аппаратов). */
  waterPressureDropKPa?: number;
  /** Номинальный температурный напор, К (справочно). */
  nominalTempHeadK?: number;
  /** Максимальная температура воздуха на выходе, °C. */
  maxAirTempC?: number;
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  massKg?: number;
}

// --- Насосы ------------------------------------------------------------------

export type PumpType = "circulation" | "in-line" | "console";

export const PUMP_TYPE_LABELS: Record<PumpType, string> = {
  circulation: "Циркуляционный",
  "in-line": "В линию",
  console: "Консольный",
};

export interface PumpCurvePoint {
  qM3h: number;
  hM: number;
}

export interface PumpItem extends CatalogBaseItem {
  kind: "pump";
  pumpType: PumpType;
  flowM3h: number;
  headM: number;
  powerKw: number;
  efficiency: number;
  maxTempC?: number;
  /** Требуемый кавитационный запас NPSHr, м (по каталогу). */
  npshRequiredM?: number;
  curve: PumpCurvePoint[];
  massKg?: number;
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
}

// --- Кондиционирование и холодоснабжение --------------------------------------

export type IndoorUnitType = "wall" | "duct" | "cassette" | "floorCeiling" | "precision";

export const INDOOR_UNIT_TYPE_LABELS: Record<IndoorUnitType, string> = {
  wall: "Настенный",
  duct: "Канальный",
  cassette: "Кассетный",
  floorCeiling: "Напольно-потолочный",
  precision: "Прецизионный",
};

export interface SplitItem extends CatalogBaseItem {
  kind: "split";
  indoorUnitType: IndoorUnitType;
  /** Мультисплит: один наружный блок на несколько внутренних. */
  multiSplit: boolean;
  maxIndoorUnits: number;
  coolingKw: number;
  heatingKw: number;
  powerCoolingKw: number;
  powerHeatingKw?: number;
  eer?: number;
  cop?: number;
  airflowM3h: number;
  noiseIndoorDba: number;
  noiseOutdoorDba?: number;
  voltageV?: number;
  refrigerant?: string;
  maxPipeLengthM?: number;
  maxHeightDiffM?: number;
  outdoorTempMinCoolingC?: number;
  outdoorTempMaxCoolingC?: number;
  outdoorTempMinHeatingC?: number;
  maxRoomAreaM2?: number;
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  massKg?: number;
}

export type VrfComponent = "indoor" | "outdoor";

export const VRF_COMPONENT_LABELS: Record<VrfComponent, string> = {
  indoor: "Внутренний блок",
  outdoor: "Наружный блок",
};

export interface VrfItem extends CatalogBaseItem {
  kind: "vrf";
  component: VrfComponent;
  indoorUnitType?: IndoorUnitType;
  coolingKw: number;
  heatingKw: number;
  powerCoolingKw?: number;
  powerHeatingKw?: number;
  eer?: number;
  cop?: number;
  airflowM3h?: number;
  noiseDba?: number;
  voltageV?: number;
  refrigerant?: string;
  maxIndoorUnits?: number;
  maxPipeLengthM?: number;
  maxHeightDiffM?: number;
  outdoorTempMinCoolingC?: number;
  outdoorTempMaxCoolingC?: number;
  outdoorTempMinHeatingC?: number;
  maxConnectionRatio?: number;
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  massKg?: number;
}

export interface ChillerItem extends CatalogBaseItem {
  kind: "chiller";
  compressorType?: string;
  refrigerant?: string;
  coolingKw: number;
  heatingKw?: number;
  powerCoolingKw: number;
  powerHeatingKw?: number;
  eer?: number;
  cop?: number;
  waterFlowM3h?: number;
  /** Сопротивление по воде при номинальном расходе, кПа. */
  waterPressureDropKPa?: number;
  minOutdoorTempC?: number;
  maxOutdoorTempC?: number;
  voltageV?: number;
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  massKg?: number;
}

export interface FanCoilItem extends CatalogBaseItem {
  kind: "fanCoil";
  fcType: "wall" | "duct" | "cassette" | "floorCeiling";
  coolingKw: number;
  heatingKw: number;
  airflowM3h: number;
  waterFlowM3h: number;
  waterPressureDropKPa: number;
  noiseDba: number;
  /** Электропотребление (вентилятор), кВт. */
  powerKw?: number;
  voltageV?: number;
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  massKg?: number;
}

export type CurtainType = "electric" | "water";
export type CurtainMounting = "horizontal" | "vertical";

export const CURTAIN_TYPE_LABELS: Record<CurtainType, string> = {
  electric: "Электрическая",
  water: "Водяная",
};

export const CURTAIN_MOUNTING_LABELS: Record<CurtainMounting, string> = {
  horizontal: "Горизонтальная",
  vertical: "Вертикальная",
};

export interface CurtainItem extends CatalogBaseItem {
  kind: "curtain";
  curtainType: CurtainType;
  mounting: CurtainMounting;
  maxDoorWidthM: number;
  maxDoorHeightM: number;
  airflowM3h: number;
  heatingKw: number;
  fanPowerKw?: number;
  noiseDba?: number;
  voltageV?: number;
}

export type CatalogItem = FanItem | AhuItem | GrilleItem | ValveItem | FilterItem | SilencerItem | CoilItem | PumpItem | SplitItem | VrfItem | ChillerItem | FanCoilItem | CurtainItem;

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
          : K extends "silencers"
            ? SilencerItem
            : K extends "coils"
              ? CoilItem
              : K extends "pumps"
                ? PumpItem
                : K extends "splits"
                  ? SplitItem
                  : K extends "vrf"
                    ? VrfItem
                    : K extends "chillers"
                      ? ChillerItem
                      : K extends "fanCoils"
                        ? FanCoilItem
                        : CurtainItem;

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
    case "coils":
      return "coil";
    case "pumps":
      return "pump";
    case "splits":
      return "split";
    case "vrf":
      return "vrf";
    case "chillers":
      return "chiller";
    case "fanCoils":
      return "fanCoil";
    case "curtains":
      return "curtain";
  }
}

/** Каталог оборудования (встроенный демонстрационный, проверенный или импортированный пользователем). */
export interface CatalogRecord {
  id: string;
  name: string;
  kind: CatalogKind;
  /** Производитель каталога (для демонстрационного — «ДЕМО»). */
  manufacturer: string;
  source: string;
  /** Ссылка на официальный источник (каталог, сайт или документ производителя). */
  sourceUrl?: string;
  /** Дата документа (или версии данных). */
  date: string;
  /** Ревизия документа. */
  version?: string;
  /** Дата проверки каталога. */
  verifiedAt?: string;
  /** Статус проверки каталога: проверено / требует сверки. */
  verificationStatus: CatalogVerificationStatus;
  /** Контрольная сумма позиций каталога (связь подборов с версией каталога). */
  checksum?: string;
  /** Демонстрационный каталог (синтетические данные, не каталог производителя). */
  demo: boolean;
  items: CatalogItem[];
  createdAt: string;
  updatedAt: string;
}
