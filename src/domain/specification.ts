/**
 * Сводная спецификация оборудования и ведомость объёмов работ (ВОР) — фаза 9.
 * Формируется из сохранённых подборов, расчётов дымоудаления/подпора и сетей воздуховодов.
 */

import { formatRu } from "../core/units";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import type { ProjectRow } from "../db/db";
import type { ProjectData } from "./projectService";
import { calcNetwork } from "./ductNetwork";
import { ductSteelThicknessMm } from "../norms/ducts";
import { parseSavedSelection } from "./equipment";
import { parseSavedCoilSelection } from "./coilData";
import { parseHvacSelection } from "./hvacData";
import { parseSmokeCalc } from "./smokeData";
import { parsePressCalc } from "./pressurizationData";
import { parseAcousticsCalc } from "./acousticsData";
import { parseHydraulicsCalc } from "./hydraulicsData";
import { buildElectricalSchedule } from "./electricalSchedule";
import { buildKipSchedule } from "./kip";

export interface SpecItem {
  position: number;
  category: string;
  name: string;
  model: string;
  unit: string;
  qty: number;
  /** Суммарная масса позиции, кг (если известна). */
  massKg?: number;
  note: string;
  /** Код системы проекта для сводной ведомости материалов (если известен). */
  system?: string;
  /** Позиция из демонстрационного каталога. */
  demo?: boolean;
  /** Масса оценочная. */
  massEstimated?: boolean;
}

export interface VorItem {
  name: string;
  unit: string;
  qty: number;
  note: string;
}

export interface ProjectSpecification {
  items: SpecItem[];
  vor: VorItem[];
  notes: string[];
}

export type SpecSource = Pick<
  ProjectData,
  "networks" | "selections" | "smokeCalcs" | "pressCalcs" | "acousticsCalcs" | "hydraulicsCalcs"
> & {
  project?: Pick<ProjectRow, "electrical">;
};

const STEEL_DENSITY_KG_M3 = 7850;

export function buildSpecification(data: SpecSource): ProjectSpecification {
  const items: SpecItem[] = [];
  type Agg = {
    category: string;
    name: string;
    model: string;
    unit: string;
    qty: number;
    massKg?: number;
    note: string;
    system?: string;
    demo?: boolean;
    massEstimated?: boolean;
  };
  const map = new Map<string, Agg>();

  const addItem = (
    category: string,
    name: string,
    model: string,
    unit: string,
    qty: number,
    note: string,
    unitMassKg?: number,
    totalMassKg?: number,
    meta?: { system?: string; demo?: boolean; massEstimated?: boolean },
  ) => {
    if (!(qty > 0)) return;
    const key = `${category}|${name}|${model}|${unit}|${note}`;
    const existing = map.get(key);
    const mass = totalMassKg !== undefined ? totalMassKg : unitMassKg !== undefined ? unitMassKg * qty : undefined;
    const system = meta?.system?.trim() || undefined;
    const demo = meta?.demo ?? note.toLowerCase().includes("демо");
    if (existing) {
      existing.qty += qty;
      if (mass !== undefined) existing.massKg = (existing.massKg ?? 0) + mass;
      if (!existing.system && system) existing.system = system;
      if (demo) existing.demo = true;
      if (meta?.massEstimated) existing.massEstimated = true;
    } else {
      map.set(key, {
        category,
        name,
        model,
        unit,
        qty,
        massKg: mass,
        note,
        system,
        demo,
        massEstimated: meta?.massEstimated,
      });
    }
  };

  // Оборудование из подборов (фазы 4–5)
  for (const row of data.selections) {
    const coil = parseSavedCoilSelection(row);
    if (coil) {
      const item = coil.selected.item;
      const category = coil.kind === "heater" ? "Калориферы и нагреватели" : "Охладители";
      const name =
        coil.kind === "heater"
          ? item.medium === "electric"
            ? "Нагреватель электрический"
            : "Калорифер водяной"
          : item.medium === "electric"
            ? "Охладитель электрический"
            : "Охладитель водяной";
      const details = [
        `требуемая мощность ${formatRu(coil.input.requiredPowerKw, 2)} кВт`,
        `мощность каталога ${formatRu(item.powerKw, 2)} кВт`,
        coil.selected.faceVelocityMs !== null ? `v = ${formatRu(coil.selected.faceVelocityMs, 2)} м/с` : "",
        coil.selected.airPressureDropPa !== null ? `Δp возд. ${formatRu(coil.selected.airPressureDropPa, 1)} Па` : "",
        item.medium === "water" && coil.selected.requiredWaterFlowM3h !== null
          ? `теплоноситель ${formatRu(coil.selected.requiredWaterFlowM3h, 3)} м³/ч`
          : "",
        coil.selected.waterPressureDropKPa !== null ? `Δp теплоносителя ${formatRu(coil.selected.waterPressureDropKPa, 1)} кПа` : "",
      ].filter(Boolean);
      addItem(
        category,
        name,
        `${item.model} (${catalogManufacturer(item)})`,
        "шт.",
        1,
        `${catalogSourceText(item)} / ${coil.roomLabel}${details.length > 0 ? ` · ${details.join("; ")}` : ""}`,
        item.massKg,
        undefined,
        { system: row.systemCode },
      );
      continue;
    }
    if (row.kind === "fan" || row.kind === "ahu" || row.kind === "grille") {
      const parsed = parseSavedSelection(row);
      if (!parsed) continue;
      if (parsed.kind === "fan") {
        const f = parsed.selected.fan;
        addItem("Вентиляторы", "Вентилятор", `${f.model} (${catalogManufacturer(f)})`, "шт.", 1, catalogSourceText(f), f.massKg, undefined, {
          system: parsed.systemCode,
        });
      } else if (parsed.kind === "ahu") {
        const a = parsed.selected.ahu;
        const noData = [
          a.ratedFlowM3h === undefined ? "номинальный расход" : null,
          a.maxPressurePa === undefined ? "максимальный напор" : null,
          a.faceAreaM2 === undefined ? "площадь сечения" : null,
          parsed.selected.estimatedPressurePa === null ? "потери секций" : null,
        ].filter(Boolean);
        addItem(
          "Центральные установки",
          "Установка вентиляционная",
          `${a.model} (${catalogManufacturer(a)})`,
          "шт.",
          1,
          `${catalogSourceText(a)}${noData.length > 0 ? ` · нет данных: ${noData.join(", ")}` : ""}`,
          a.massKg,
          undefined,
          { system: parsed.systemCode },
        );
      } else {
        const g = parsed.selected.grille;
        addItem(
          "Решётки и диффузоры",
          "Решётка / диффузор",
          `${g.model} (${catalogManufacturer(g)})`,
          "шт.",
          parsed.selected.count,
          catalogSourceText(g),
          undefined,
          undefined,
          { system: row.systemCode },
        );
      }
      continue;
    }
    // Оборудование кондиционирования (фаза 8)
    const hvac = parseHvacSelection(row);
    if (!hvac) continue;
    if (hvac.kind === "split" || hvac.kind === "precision" || hvac.kind === "multisplit") {
      const it = hvac.selected.item;
      addItem(
        "Кондиционеры",
        it.indoorUnitType === "precision" ? "Кондиционер прецизионный" : it.multiSplit ? "Мультисплит-система" : "Кондиционер (сплит-система)",
        `${it.model} (${catalogManufacturer(it)})`,
        "шт.",
        1,
        catalogSourceText(it),
        it.massKg,
      );
    } else if (hvac.kind === "vrf") {
      for (const a of hvac.assignments) {
        if (!a.indoor) continue;
        addItem(
          "VRF/VRV (внутренние блоки)",
          "Внутренний блок VRF",
          `${a.indoor.model} (${catalogManufacturer(a.indoor)})`,
          "шт.",
          1,
          catalogSourceText(a.indoor),
          a.indoor.massKg,
        );
      }
      if (hvac.selectedOutdoor) {
        const o = hvac.selectedOutdoor.outdoor;
        addItem(
          "VRF/VRV (наружные блоки)",
          "Наружный блок VRF",
          `${o.model} (${catalogManufacturer(o)})`,
          "шт.",
          1,
          catalogSourceText(o),
          o.massKg,
        );
      }
    } else if (hvac.kind === "chiller") {
      const it = hvac.selected.item;
      addItem("Чиллеры", "Чиллер", `${it.model} (${catalogManufacturer(it)})`, "шт.", 1, catalogSourceText(it), it.massKg);
    } else if (hvac.kind === "fanCoil") {
      const it = hvac.selected.item;
      addItem("Фанкойлы", "Фанкойл", `${it.model} (${catalogManufacturer(it)})`, "шт.", 1, catalogSourceText(it), it.massKg);
    } else if (hvac.kind === "curtain") {
      const it = hvac.selected.item;
      addItem("Воздушно-тепловые завесы", "Завеса воздушно-тепловая", `${it.model} (${catalogManufacturer(it)})`, "шт.", 1, catalogSourceText(it));
    }
  }

  // Вентиляторы дымоудаления и подпора
  for (const row of data.smokeCalcs) {
    const parsed = parseSmokeCalc(row);
    if (!parsed?.selectedFan) continue;
    const f = parsed.selectedFan.fan;
    addItem(
      "Вентиляторы дымоудаления",
      "Вентилятор дымоудаления",
      `${f.model} (${catalogManufacturer(f)})`,
      "шт.",
      1,
      `${catalogSourceText(f)} / система ${parsed.input.systemCode || "ДУ"}`,
      f.massKg,
      undefined,
      { system: parsed.input.systemCode || "ДУ" },
    );
  }
  for (const row of data.pressCalcs) {
    const parsed = parsePressCalc(row);
    if (!parsed?.selectedFan) continue;
    const f = parsed.selectedFan.fan;
    addItem(
      "Вентиляторы подпора",
      "Вентилятор подпора",
      `${f.model} (${catalogManufacturer(f)})`,
      "шт.",
      1,
      `${catalogSourceText(f)} / система ${parsed.input.systemCode || "ПД"}`,
      f.massKg,
      undefined,
      { system: parsed.input.systemCode || "ПД" },
    );
  }

  // Шумоглушители из акустических расчётов
  for (const row of data.acousticsCalcs) {
    const parsed = parseAcousticsCalc(row);
    const sel = parsed?.selectedSilencer;
    if (!parsed || !sel) continue;
    const s = sel.item;
    const count = Math.max(1, Math.round(parsed.input.silencerCount));
    addItem(
      "Шумоглушители",
      "Шумоглушитель",
      `${s.model} (${catalogManufacturer(s)})`,
      "шт.",
      count,
      `${catalogSourceText(s)} / система ${parsed.input.systemCode || "СП"} · Δp ${formatRu(sel.pressureDropPa, 0)} Па`,
      undefined,
      undefined,
      { system: parsed.input.systemCode || "СП" },
    );
  }

  // Насосы и арматура из гидравлических расчётов
  for (const row of data.hydraulicsCalcs) {
    const parsed = parseHydraulicsCalc(row);
    if (!parsed) continue;
    const pump = parsed.selectedPump;
    if (pump) {
      const p = pump.item;
      addItem(
        "Насосы",
        parsed.input.mode === "heating" ? "Насос циркуляционный (теплоснабжение)" : "Насос циркуляционный (холодоснабжение)",
        `${p.model} (${catalogManufacturer(p)})`,
        "шт.",
        1,
        `${catalogSourceText(p)} / система ${parsed.input.systemCode || "ХС"} · ${formatRu(p.flowM3h, 1)} м³/ч, ${formatRu(p.headM, 1)} м, ${formatRu(p.powerKw, 2)} кВт`,
        p.massKg,
        undefined,
        { system: parsed.input.systemCode || "ХС" },
      );
    }
    for (const branch of parsed.result.branches ?? []) {
      for (const valveResult of [branch.controlValve, branch.balancingValve]) {
        if (!valveResult) continue;
        const valve = valveResult.valve;
        const settingText =
          valveResult.setting !== null
            ? ` · настройка ${formatRu(valveResult.setting, 2)} ${valveResult.settingUnit}`
            : "";
        addItem(
          "Клапаны и арматура",
          valve.valveType === "balancingValve" ? "Клапан балансировочный" : "Клапан регулирующий",
          `${valve.model} (${catalogManufacturer(valve)})`,
          "шт.",
          1,
          `${catalogSourceText(valve)} / система ${parsed.input.systemCode || "ХС"} · ${branch.name}${settingText}`,
          undefined,
          undefined,
          { system: parsed.input.systemCode || "ХС" },
        );
      }
    }
  }

  // Электрические нагрузки: кабели и защитные аппараты по ведомости расчёта
  const electrical = buildElectricalSchedule(data);
  if (electrical.result.ok && electrical.result.value) {
    const ev = electrical.result.value;
    const sectionText = (s: number) => formatRu(s, s % 1 === 0 ? 0 : 1);
    for (const row of electrical.rows) {
      if (row.cableSectionMm2 !== null && row.cableLengthM > 0) {
        const cores = row.phases === 3 ? "5" : "3";
        addItem(
          "Кабели и провода",
          "Кабель силовой медный",
          `${cores}×${sectionText(row.cableSectionMm2)} мм²`,
          "м",
          row.cableLengthM,
          `${row.name}; I = ${formatRu(row.designCurrentA, 2)} А; сечение по справочной таблице — требует сверки`,
        );
      }
      if (row.breakerA !== null) {
        addItem(
          "Электрические аппараты и щиты",
          "Автоматический выключатель",
          `${row.phases === 3 ? "3P" : "1P"} ${row.breakerA} А`,
          "шт.",
          1,
          `${row.name}; защита линии; характеристика и селективность — по проекту ЭОМ`,
        );
      }
    }
    if (ev.feederBreakerA !== null) {
      addItem(
        "Электрические аппараты и щиты",
        "Автоматический выключатель вводной",
        `3P ${ev.feederBreakerA} А`,
        "шт.",
        1,
        `Групповая нагрузка; k_одн = ${formatRu(ev.simultaneityFactor, 2)}; проверить селективность`,
      );
    }
    if (ev.feederCableSectionMm2 !== null && electrical.settings.cableLengthM > 0) {
      addItem(
        "Кабели и провода",
        "Кабель силовой медный (питающий)",
        `5×${sectionText(ev.feederCableSectionMm2)} мм²`,
        "м",
        electrical.settings.cableLengthM,
        `Питающий кабель группы; I = ${formatRu(ev.totalCurrentA, 1)} А; k_одн = ${formatRu(ev.simultaneityFactor, 2)}; длину уточнить по трассе`,
      );
    }
  }

  // Автоматика: датчики, контроллеры и исполнительные механизмы
  const kip = buildKipSchedule(data);
  for (const d of kip.devices) {
    const category =
      d.kind === "sensor"
        ? "Датчики и приборы КИП"
        : d.kind === "controller"
          ? "Контроллеры и шкафы автоматики"
          : "Исполнительные механизмы";
    addItem(category, d.name, d.device, "шт.", d.quantity, `${d.system}${d.note ? `; ${d.note}` : ""}; по ведомости КИП и автоматики`);
  }

  // Воздуховоды из сетей
  const ducts = new Map<string, { shapeLabel: string; sizeLabel: string; bundle: string; lengthM: number; areaM2: number; maxDimensionMm: number }>();
  for (const network of data.networks) {
    if (network.sections.length === 0) continue;
    const net = calcNetwork(network);
    for (const r of net.sections) {
      const s = r.size;
      let perimeterM = 0;
      if (s.shape === "round" && s.diameterM) perimeterM = Math.PI * s.diameterM;
      else if (s.shape === "rect" && s.widthM && s.heightM) perimeterM = 2 * (s.widthM + s.heightM);
      if (perimeterM <= 0) continue;
      const area = perimeterM * Math.max(0, r.section.lengthM);
      const key = `${s.shape}|${r.sizeLabel}`;
      const existing = ducts.get(key) ?? {
        shapeLabel: s.shape === "round" ? "круглый" : "прямоугольный",
        sizeLabel: r.sizeLabel,
        bundle: "",
        lengthM: 0,
        areaM2: 0,
        maxDimensionMm: 0,
      };
      existing.lengthM += Math.max(0, r.section.lengthM);
      existing.areaM2 += area;
      const dimMm =
        s.shape === "round"
          ? (s.diameterM ?? 0) * 1000
          : Math.max(s.widthM ?? 0, s.heightM ?? 0) * 1000;
      existing.maxDimensionMm = Math.max(existing.maxDimensionMm, dimMm);
      ducts.set(key, existing);
    }
  }
  for (const d of [...ducts.values()].sort((a, b) => a.shapeLabel.localeCompare(b.shapeLabel, "ru") || a.sizeLabel.localeCompare(b.sizeLabel, "ru", { numeric: true }))) {
    const thicknessMm = ductSteelThicknessMm(d.maxDimensionMm);
    const massKg = d.areaM2 * (thicknessMm / 1000) * STEEL_DENSITY_KG_M3;
    addItem(
      "Воздуховоды",
      `Воздуховод ${d.shapeLabel} ${d.sizeLabel}`,
      d.sizeLabel,
      "м²",
      Math.round(d.areaM2 * 100) / 100,
      `Σ длина ${formatRu(d.lengthM, 1)} м; масса ≈ ${formatRu(massKg, 1)} кг (сталь ${formatRu(thicknessMm, 1)} мм — справочно)`,
      undefined,
      massKg,
      { massEstimated: true },
    );
  }

  // Нумерация и сортировка по категориям
  const categoryOrder = [
    "Вентиляторы",
    "Вентиляторы дымоудаления",
    "Вентиляторы подпора",
    "Калориферы и нагреватели",
    "Охладители",
    "Центральные установки",
    "Кондиционеры",
    "VRF/VRV (наружные блоки)",
    "VRF/VRV (внутренние блоки)",
    "Чиллеры",
    "Фанкойлы",
    "Воздушно-тепловые завесы",
    "Решётки и диффузоры",
    "Шумоглушители",
    "Насосы",
    "Клапаны и арматура",
    "Кабели и провода",
    "Электрические аппараты и щиты",
    "Датчики и приборы КИП",
    "Контроллеры и шкафы автоматики",
    "Исполнительные механизмы",
    "Воздуховоды",
  ];
  const sorted = [...map.values()].sort((a, b) => {
    const ca = categoryOrder.indexOf(a.category);
    const cb = categoryOrder.indexOf(b.category);
    if (ca !== cb) return (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb);
    return a.name.localeCompare(b.name, "ru") || a.model.localeCompare(b.model, "ru", { numeric: true });
  });
  sorted.forEach((a, i) => {
    items.push({
      position: i + 1,
      category: a.category,
      name: a.name,
      model: a.model,
      unit: a.unit,
      qty: Math.round(a.qty * 100) / 100,
      massKg: a.massKg !== undefined ? Math.round(a.massKg * 10) / 10 : undefined,
      note: a.note,
      system: a.system,
      demo: a.demo,
      massEstimated: a.massEstimated,
    });
  });

  // ВОР
  const vorMap = new Map<string, VorItem>();
  const addVor = (name: string, unit: string, qty: number, note: string) => {
    if (!(qty > 0)) return;
    const key = `${name}|${unit}|${note}`;
    const existing = vorMap.get(key);
    if (existing) existing.qty += qty;
    else vorMap.set(key, { name, unit, qty, note });
  };
  for (const item of items) {
    if (item.category === "Воздуховоды") {
      addVor(`Устройство воздуховодов (${item.name.replace("Воздуховод ", "")})`, "м²", item.qty, "включая монтаж и крепление");
    } else {
      addVor(`Монтаж: ${item.name}`, item.unit, item.qty, item.model);
    }
  }
  const vor = [...vorMap.values()]
    .map((v) => ({ ...v, qty: Math.round(v.qty * 100) / 100 }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));

  const notes = [
    "Спецификация сформирована по сохранённым подборам оборудования, расчётам дымоудаления и подпора, а также по сетям воздуховодов проекта.",
    "Кабели, автоматические выключатели, датчики, контроллеры и исполнительные механизмы включены по ведомостям электроснабжения и КИП/автоматики; сечения кабелей и номиналы аппаратов — по справочным таблицам и требуют сверки с проектом ЭОМ.",
    "Масса воздуховодов — оценка по толщине стали 0,7 мм и плотности 7850 кг/м³; уточнить по проекту и сортаменту.",
    "Для каждой позиции указаны производитель, модель и паспорт источника (каталог, ссылка, ревизия и дата документа, статус и дата проверки). Позиции из демонстрационного каталога помечены «демо»; проверенные и непроверенные позиции не смешиваются.",
    "ВОР включает укрупнённые работы по монтажу; пусконаладка и прочие разделы — по заданию.",
  ];

  return { items, vor, notes };
}

export function specToTable(spec: SpecItem[], headers?: string[]): string[][] {
  const def = ["Поз.", "Наименование", "Марка, модель", "Ед. изм.", "Кол-во", "Масса, кг", "Примечание"];
  const head = headers && headers.length === def.length ? headers : def;
  const rows: string[][] = [head];
  for (const it of spec) {
    rows.push([
      String(it.position),
      it.name,
      it.model,
      it.unit,
      formatRu(it.qty, 2),
      it.massKg !== undefined ? formatRu(it.massKg, 1) : "—",
      it.note,
    ]);
  }
  return rows;
}

export function vorToTable(vor: VorItem[], headers?: string[]): string[][] {
  const def = ["Наименование работ", "Ед. изм.", "Кол-во", "Примечание"];
  const head = headers && headers.length === def.length ? headers : def;
  const rows: string[][] = [head];
  for (const v of vor) {
    rows.push([v.name, v.unit, formatRu(v.qty, 2), v.note]);
  }
  return rows;
}

export function specToSheetRows(spec: SpecItem[], headers?: string[]): (string | number)[][] {
  const def = ["Поз.", "Наименование", "Марка, модель", "Ед. изм.", "Кол-во", "Масса, кг", "Примечание"];
  const rows: (string | number)[][] = [headers && headers.length === def.length ? headers : def];
  for (const it of spec) {
    rows.push([it.position, it.name, it.model, it.unit, it.qty, it.massKg ?? "", it.note]);
  }
  return rows;
}

export function vorToSheetRows(vor: VorItem[], headers?: string[]): (string | number)[][] {
  const def = ["Наименование работ", "Ед. изм.", "Кол-во", "Примечание"];
  const rows: (string | number)[][] = [headers && headers.length === def.length ? headers : def];
  for (const v of vor) rows.push([v.name, v.unit, v.qty, v.note]);
  return rows;
}
