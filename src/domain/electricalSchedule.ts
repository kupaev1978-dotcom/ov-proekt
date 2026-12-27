/**
 * Сведение электрических нагрузок по выбранному оборудованию проекта (фаза 11):
 * вентиляторы, установки, насосы, чиллеры, кондиционеры, электронагреватели и приводы.
 * Формирует ведомость с токами, кабелями, защитными аппаратами и коэффициентом одновременности.
 */

import { calcElectrical, type ElectricalConsumer, type ElectricalResult } from "../core/electrical";
import type { CalcResult } from "../core/result";
import { catalogManufacturer } from "../core/catalogRef";
import type { ProjectRow } from "../db/db";
import {
  ACTUATOR_DEFAULT_POWER_KW,
  normalizeElectricalSettings,
  readElectricalSettings,
  type ProjectElectricalSettings,
} from "./electricalSettings";
import { parseSavedSelection } from "./equipment";
import { parseHvacSelection } from "./hvacData";
import { parseHydraulicsCalc } from "./hydraulicsData";
import { buildKipSchedule, type KipSource } from "./kip";
import { parsePressCalc } from "./pressurizationData";
import { parseSmokeCalc } from "./smokeData";

export type ElectricalLoadCategory =
  | "Вентиляторы"
  | "Центральные установки"
  | "Насосы"
  | "Чиллеры"
  | "Кондиционеры"
  | "Нагреватели"
  | "Приводы"
  | "Дополнительные потребители";

export interface DerivedElectricalConsumer {
  category: ElectricalLoadCategory;
  system: string;
  source: string;
  consumer: ElectricalConsumer;
}

export interface ElectricalScheduleRow {
  position: number;
  category: ElectricalLoadCategory;
  system: string;
  source: string;
  name: string;
  installedKw: number;
  demandKw: number;
  quantity: number;
  demandFactor: number;
  efficiency: number;
  voltageV: number;
  phases: 1 | 3;
  cosPhi: number;
  designCurrentA: number;
  breakerA: number | null;
  cableSectionMm2: number | null;
  cableLengthM: number;
  voltageDropPercent: number | null;
  ok: boolean;
  issues: string[];
}

export interface ElectricalSchedule {
  settings: ProjectElectricalSettings;
  consumers: DerivedElectricalConsumer[];
  result: CalcResult<ElectricalResult>;
  rows: ElectricalScheduleRow[];
  missingData: string[];
  assumptions: string[];
  normatives: string[];
}

export type ElectricalSource = KipSource & {
  project?: Pick<ProjectRow, "electrical">;
};

function motorSupply(powerKw: number, voltageV?: number): { phases: 1 | 3; voltageV: number } {
  if (voltageV === 24 || voltageV === 220 || voltageV === 230) return { phases: 1, voltageV };
  if (voltageV === 380 || voltageV === 400) return { phases: 3, voltageV };
  return powerKw > 4 ? { phases: 3, voltageV: 380 } : { phases: 1, voltageV: 220 };
}

function motorConsumer(
  name: string,
  powerKw: number,
  opts: { demandFactor?: number; cosPhi?: number; voltageV?: number; phases?: 1 | 3 } = {},
): ElectricalConsumer {
  const supply = motorSupply(powerKw, opts.voltageV);
  return {
    name,
    ratedPowerKw: powerKw,
    quantity: 1,
    demandFactor: opts.demandFactor ?? 0.8,
    cosPhi: opts.cosPhi ?? 0.85,
    efficiency: 1,
    voltageV: supply.voltageV,
    phases: opts.phases ?? supply.phases,
  };
}

export function buildElectricalSchedule(
  data: ElectricalSource,
  settingsOverride?: ProjectElectricalSettings,
): ElectricalSchedule {
  const settings = settingsOverride ? normalizeElectricalSettings(settingsOverride) : readElectricalSettings(data.project);
  const consumers: DerivedElectricalConsumer[] = [];
  const missingData: string[] = [];

  const addConsumer = (category: ElectricalLoadCategory, system: string, source: string, consumer: ElectricalConsumer) => {
    if (!(consumer.ratedPowerKw > 0) || !(consumer.quantity > 0)) return;
    consumers.push({ category, system: system.trim() || "—", source, consumer });
  };

  for (const row of data.selections) {
    const eq = parseSavedSelection(row);
    if (eq) {
      if (eq.kind === "fan") {
        const f = eq.selected.fan;
        const powerKw = Number.isFinite(f.motorPowerKw) ? f.motorPowerKw : 0;
        if (powerKw > 0) {
          addConsumer(
            "Вентиляторы",
            eq.systemCode,
            `${f.model} (${catalogManufacturer(f)})`,
            motorConsumer(`Вентилятор ${eq.systemCode} — ${f.model}`, powerKw, {
              demandFactor: 0.8,
              voltageV: f.voltageV,
            }),
          );
        } else {
          missingData.push(`Вентилятор ${eq.systemCode} (${f.model}): мощность двигателя не указана в каталоге — нагрузка не учтена.`);
        }
      } else if (eq.kind === "ahu") {
        const a = eq.selected.ahu;
        const sys = eq.systemCode;
        if (a.fanPowerKw !== undefined && a.fanPowerKw > 0) {
          addConsumer(
            "Центральные установки",
            sys,
            `${a.model} (${catalogManufacturer(a)})`,
            motorConsumer(`Установка ${sys} — вентилятор (${a.model})`, a.fanPowerKw, { demandFactor: 0.8 }),
          );
        } else {
          missingData.push(`Установка ${sys} (${a.model}): мощность вентилятора не указана в каталоге — нагрузка не учтена.`);
        }
        const electricHeater = a.sections.some((s) => s.kind === "heater" && /электр/i.test(s.label));
        if (electricHeater && a.heatingPowerKw !== undefined && a.heatingPowerKw > 0) {
          addConsumer(
            "Нагреватели",
            sys,
            `${a.model} (электронагреватель)`,
            motorConsumer(`Электронагреватель установки ${sys} (${a.model})`, a.heatingPowerKw, {
              demandFactor: 1,
              cosPhi: 1,
            }),
          );
        }
      }
      continue;
    }

    const hvac = parseHvacSelection(row);
    if (!hvac) continue;
    if (hvac.kind === "split" || hvac.kind === "precision" || hvac.kind === "multisplit") {
      const it = hvac.selected.item;
      const power = Math.max(it.powerCoolingKw, it.powerHeatingKw ?? 0);
      if (power > 0) {
        addConsumer(
          "Кондиционеры",
          hvac.targetLabel || "КВ",
          `${it.model} (${catalogManufacturer(it)})`,
          motorConsumer(`Кондиционер ${hvac.targetLabel || "КВ"} — ${it.model}`, power, {
            demandFactor: 0.8,
            voltageV: it.voltageV,
          }),
        );
      } else {
        missingData.push(`Кондиционер ${hvac.targetLabel || "КВ"} (${it.model}): электрическая мощность не указана.`);
      }
    } else if (hvac.kind === "vrf") {
      const out = hvac.selectedOutdoor?.outdoor;
      if (out) {
        const power = out.powerCoolingKw ?? out.powerHeatingKw ?? out.coolingKw / 3.2;
        addConsumer(
          "Кондиционеры",
          "VRF",
          `${out.model} (${catalogManufacturer(out)})`,
          motorConsumer(`Наружный блок VRF — ${out.model}`, power, {
            demandFactor: 0.8,
            voltageV: out.voltageV,
          }),
        );
      }
    } else if (hvac.kind === "chiller") {
      const it = hvac.selected.item;
      const power = Math.max(it.powerCoolingKw, it.powerHeatingKw ?? 0);
      addConsumer(
        "Чиллеры",
        "ХС",
        `${it.model} (${catalogManufacturer(it)})`,
        motorConsumer(`Чиллер ${it.model}`, power, {
          demandFactor: 0.8,
          voltageV: it.voltageV,
        }),
      );
    } else if (hvac.kind === "fanCoil") {
      const it = hvac.selected.item;
      if (it.powerKw !== undefined && it.powerKw > 0) {
        addConsumer(
          "Кондиционеры",
          hvac.roomLabel || "ФК",
          `${it.model} (${catalogManufacturer(it)})`,
          motorConsumer(`Фанкойл ${hvac.roomLabel || "ФК"} — ${it.model}`, it.powerKw, {
            demandFactor: 0.8,
            voltageV: it.voltageV,
          }),
        );
      } else {
        missingData.push(`Фанкойл ${hvac.roomLabel || "ФК"} (${it.model}): электропотребление не указано в каталоге.`);
      }
    } else if (hvac.kind === "curtain") {
      const it = hvac.selected.item;
      const sys = hvac.openingLabel || "ЗВ";
      if (it.curtainType === "electric" && it.heatingKw > 0) {
        addConsumer(
          "Нагреватели",
          sys,
          `${it.model} (электронагреватель завесы)`,
          motorConsumer(`Электронагреватель завесы ${sys} (${it.model})`, it.heatingKw, {
            demandFactor: 1,
            cosPhi: 1,
            voltageV: it.voltageV,
          }),
        );
      }
      if (it.fanPowerKw !== undefined && it.fanPowerKw > 0) {
        addConsumer(
          "Вентиляторы",
          sys,
          `${it.model} (вентилятор завесы)`,
          motorConsumer(`Вентилятор завесы ${sys} (${it.model})`, it.fanPowerKw, {
            demandFactor: 0.8,
            voltageV: it.voltageV,
          }),
        );
      } else {
        missingData.push(`Завеса ${sys} (${it.model}): мощность вентилятора не указана в каталоге.`);
      }
    }
  }

  for (const row of data.smokeCalcs) {
    const parsed = parseSmokeCalc(row);
    const f = parsed?.selectedFan?.fan;
    if (!parsed || !f) continue;
    const sys = parsed.input.systemCode || "ДУ";
    addConsumer(
      "Вентиляторы",
      sys,
      `${f.model} (${catalogManufacturer(f)})`,
      motorConsumer(`Вентилятор дымоудаления ${sys} (${f.model})`, f.motorPowerKw, {
        demandFactor: 1,
        voltageV: f.voltageV,
      }),
    );
  }

  for (const row of data.pressCalcs) {
    const parsed = parsePressCalc(row);
    const f = parsed?.selectedFan?.fan;
    if (!parsed || !f) continue;
    const sys = parsed.input.systemCode || "ПД";
    addConsumer(
      "Вентиляторы",
      sys,
      `${f.model} (${catalogManufacturer(f)})`,
      motorConsumer(`Вентилятор подпора ${sys} (${f.model})`, f.motorPowerKw, {
        demandFactor: 1,
        voltageV: f.voltageV,
      }),
    );
  }

  for (const row of data.hydraulicsCalcs) {
    const parsed = parseHydraulicsCalc(row);
    const pump = parsed?.selectedPump;
    if (!parsed || !pump) continue;
    const sys = parsed.input.systemCode || "ХС";
    addConsumer(
      "Насосы",
      sys,
      `${pump.item.model} (${catalogManufacturer(pump.item)})`,
      motorConsumer(`Насос ${sys} — ${pump.item.model}`, pump.item.powerKw, { demandFactor: 0.8 }),
    );
  }

  const kip = buildKipSchedule(data);
  const actuatorCount = kip.devices
    .filter((d) => d.kind === "actuator")
    .reduce((sum, d) => sum + d.quantity, 0);
  if (actuatorCount > 0) {
    addConsumer(
      "Приводы",
      "А",
      "Ведомость КИП и автоматики",
      {
        name: "Электроприводы клапанов и заслонок",
        ratedPowerKw: ACTUATOR_DEFAULT_POWER_KW,
        quantity: actuatorCount,
        demandFactor: 0.5,
        cosPhi: 0.8,
        efficiency: 1,
        phases: 1,
        voltageV: 220,
      },
    );
  }

  for (const c of settings.extraConsumers ?? []) {
    addConsumer("Дополнительные потребители", "Доп.", "Дополнительный потребитель", c);
  }

  const result = calcElectrical({
    consumers: consumers.map((c) => c.consumer),
    cableLengthM: settings.cableLengthM,
    maxVoltageDropPercent: settings.maxVoltageDropPercent,
    simultaneityFactor: settings.simultaneityFactor,
  });

  const rows: ElectricalScheduleRow[] = [];
  if (result.ok && result.value) {
    result.value.consumers.forEach((r, i) => {
      const derived = consumers[i];
      if (!derived) return;
      rows.push({
        position: i + 1,
        category: derived.category,
        system: derived.system,
        source: derived.source,
        name: r.name,
        installedKw: r.installedKw,
        demandKw: r.demandKw,
        quantity: r.quantity,
        demandFactor: r.demandFactor,
        efficiency: r.efficiency,
        voltageV: r.voltageV,
        phases: r.phases,
        cosPhi: r.cosPhi,
        designCurrentA: r.designCurrentA,
        breakerA: r.breakerA,
        cableSectionMm2: r.cableSectionMm2,
        cableLengthM: r.cableLengthM,
        voltageDropPercent: r.voltageDropPercent,
        ok: r.ok,
        issues: r.issues,
      });
    });
  }

  const assumptions = [
    "Электрические нагрузки сведены по сохранённому подобранному оборудованию проекта; при отсутствии мощности в каталоге нагрузка не учитывается и выводится замечание.",
    `Коэффициент одновременности принят ${settings.simultaneityFactor.toLocaleString("ru-RU", { maximumFractionDigits: 2 })} (по умолчанию 0,9) — принятое допущение, уточняется по заданию и схеме электроснабжения.`,
    "Коэффициенты спроса и cosφ по умолчанию: 0,8 и 0,85 для электродвигателей и компрессоров; 1,0 и 1,0 для электронагревателей; для дымоудаления и подпора k_с = 1 (пожарный режим). Уточнить по паспортам и проекту ЭОМ.",
    "Мощность электроприводов при отсутствии каталога принята 0,05 кВт на привод (однофазная нагрузка 220 В, k_с = 0,5) — принятое допущение, уточнить по паспортам приводов.",
    "Электронагреватели учитываются для электрических воздушно-тепловых завес и секций нагрева с признаком «электро»; водяные калориферы и тепловая мощность в электрическую не переводятся. Для VRF при отсутствии мощности принята оценка Q_хол/3,2.",
    "Токи рассчитаны по формулам I = P_расч/(√3·U·cosφ) и I = P_расч/(U·cosφ); кабели и автоматы подобраны по справочным таблицам без поправочных коэффициентов на способ прокладки и температуру — требуют сверки по ПУЭ и СП 256.1325800.2016.",
    ...missingData.map((m) => `Нет данных: ${m}`),
  ];

  const normatives = [
    "СП 256.1325800.2016 «Электроустановки жилых и общественных зданий. Правила проектирования и монтажа» — справочная ссылка для нагрузок и внутренних сетей (требует сверки).",
    "ПУЭ, 7-е изд. — допустимые токи кабелей и защита электрических сетей (справочные таблицы, требуют сверки).",
  ];

  return { settings, consumers, result, rows, missingData, assumptions, normatives };
}
