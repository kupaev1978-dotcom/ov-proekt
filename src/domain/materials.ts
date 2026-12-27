/**
 * Сводная ведомость материалов проекта: собирается из той же спецификации
 * и сетей воздуховодов. Содержит площадь и массу воздуховодов с разбивкой
 * по толщине стали, количество и массу фасонных частей, клапанов, решёток,
 * оборудования и шумоглушителей, а также суммарные показатели по системам.
 * Оценочные массы и позиции из демонстрационного каталога явно помечаются.
 */

import type { DuctSize } from "../core/ductNetwork";
import { formatRu } from "../core/units";
import { DUCT_FITTINGS, ductSteelThicknessMm } from "../norms/ducts";
import type { ProjectData } from "./projectService";
import { calcNetwork } from "./ductNetwork";
import { buildSpecification, type ProjectSpecification, type SpecItem } from "./specification";

const STEEL_DENSITY_KG_M3 = 7850;

/** Условные массы для позиций спецификации, у которых масса не указана в каталоге. */
export const DEFAULT_ESTIMATED_MASS_KG = {
  grille: 2.5,
  valve: 2.5,
  silencer: 15,
} as const;

export type MaterialItemCategory =
  | "Фасонные части"
  | "Клапаны"
  | "Решётки и диффузоры"
  | "Оборудование"
  | "Шумоглушители";

export const MATERIAL_CATEGORY_ORDER: MaterialItemCategory[] = [
  "Фасонные части",
  "Клапаны",
  "Решётки и диффузоры",
  "Оборудование",
  "Шумоглушители",
];

export interface MaterialDuctRow {
  system: string;
  shapeLabel: string;
  sizeLabel: string;
  thicknessMm: number;
  lengthM: number;
  areaM2: number;
  massKg: number;
  massEstimated: true;
}

export interface MaterialThicknessRow {
  thicknessMm: number;
  areaM2: number;
  massKg: number;
  massEstimated: true;
}

export interface MaterialItemRow {
  system: string;
  category: MaterialItemCategory;
  name: string;
  model?: string;
  qty: number;
  unit: string;
  massKg?: number;
  massEstimated: boolean;
  demo: boolean;
  note: string;
}

export interface MaterialSummary {
  ductLengthM: number;
  ductAreaM2: number;
  ductMassKg: number;
  fittingQty: number;
  fittingMassKg: number;
  valveQty: number;
  valveMassKg: number;
  grilleQty: number;
  grilleMassKg: number;
  equipmentQty: number;
  equipmentMassKg: number;
  silencerQty: number;
  silencerMassKg: number;
  totalMassKg: number;
  hasEstimatedMass: boolean;
  hasDemo: boolean;
  hasMissingMass: boolean;
}

export interface MaterialSystemRow extends MaterialSummary {
  system: string;
}

export interface MaterialStatement {
  ducts: MaterialDuctRow[];
  thicknessBreakdown: MaterialThicknessRow[];
  items: MaterialItemRow[];
  systems: MaterialSystemRow[];
  totals: MaterialSummary;
  notes: string[];
  hasEstimatedMass: boolean;
  hasDemo: boolean;
}

function round(value: number, digits: number): number {
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}

function compareSystem(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "—") return 1;
  if (b === "—") return -1;
  return a.localeCompare(b, "ru", { numeric: true });
}

function emptySummary(): MaterialSummary {
  return {
    ductLengthM: 0,
    ductAreaM2: 0,
    ductMassKg: 0,
    fittingQty: 0,
    fittingMassKg: 0,
    valveQty: 0,
    valveMassKg: 0,
    grilleQty: 0,
    grilleMassKg: 0,
    equipmentQty: 0,
    equipmentMassKg: 0,
    silencerQty: 0,
    silencerMassKg: 0,
    totalMassKg: 0,
    hasEstimatedMass: false,
    hasDemo: false,
    hasMissingMass: false,
  };
}

function sizePerimeterM(size: DuctSize): number {
  if (size.shape === "round" && size.diameterM && size.diameterM > 0) return Math.PI * size.diameterM;
  if (size.shape === "rect" && size.widthM && size.heightM) return 2 * (size.widthM + size.heightM);
  return 0;
}

function sizeMaxDimM(size: DuctSize): number {
  if (size.shape === "round" && size.diameterM) return size.diameterM;
  if (size.shape === "rect" && size.widthM && size.heightM) return Math.max(size.widthM, size.heightM);
  return 0;
}

function sizeMaxDimMm(size: DuctSize): number {
  return sizeMaxDimM(size) * 1000;
}

function ductMassForArea(areaM2: number, thicknessMm: number): number {
  return areaM2 * (thicknessMm / 1000) * STEEL_DENSITY_KG_M3;
}

function estimateFittingMassKg(size: DuctSize, fittingId: string): number | undefined {
  const perimeterM = sizePerimeterM(size);
  const maxDimM = sizeMaxDimM(size);
  if (!(perimeterM > 0) || !(maxDimM > 0)) return undefined;
  const thicknessMm = ductSteelThicknessMm(sizeMaxDimMm(size));
  const factor = fittingId.startsWith("tee")
    ? 1.6
    : fittingId.startsWith("elbow")
      ? 1.1
      : fittingId === "transition"
        ? 0.8
        : fittingId === "flexConnector"
          ? 0.5
          : 1.0;
  return perimeterM * maxDimM * factor * (thicknessMm / 1000) * STEEL_DENSITY_KG_M3;
}

function estimateValveMassKg(size: DuctSize, fittingId: string): number | undefined {
  if (!(size.areaM2 > 0)) return undefined;
  const base = fittingId === "fireDamper" ? 3.5 : fittingId === "checkValve" ? 1.8 : 1.2;
  return base + size.areaM2 * 15;
}

function estimateGrilleMassKg(size: DuctSize): number | undefined {
  if (!(size.areaM2 > 0)) return undefined;
  return 0.8 + Math.max(0.02, size.areaM2) * 22;
}

function estimateSilencerMassKg(size: DuctSize): number | undefined {
  const perimeterM = sizePerimeterM(size);
  const maxDimM = sizeMaxDimM(size);
  if (!(perimeterM > 0) || !(maxDimM > 0)) return undefined;
  const thicknessMm = ductSteelThicknessMm(sizeMaxDimMm(size));
  // Оболочка длиной 1 м с учётом заполнения и торцов (условный коэффициент 2,2).
  return perimeterM * 1.0 * (thicknessMm / 1000) * STEEL_DENSITY_KG_M3 * 2.2 + 2;
}

function fittingCategory(id: string): MaterialItemCategory {
  if (id === "airValve" || id === "checkValve" || id === "fireDamper") return "Клапаны";
  if (id === "supplyGrille" || id === "exhaustGrille" || id === "diffuser") return "Решётки и диффузоры";
  if (id === "silencer") return "Шумоглушители";
  return "Фасонные части";
}

function specCategory(item: SpecItem): MaterialItemCategory | null {
  if (item.category === "Воздуховоды") return null;
  if (
    item.category === "Кабели и провода" ||
    item.category === "Электрические аппараты и щиты" ||
    item.category === "Датчики и приборы КИП" ||
    item.category === "Контроллеры и шкафы автоматики" ||
    item.category === "Исполнительные механизмы"
  ) {
    return null;
  }
  if (item.category === "Решётки и диффузоры") return "Решётки и диффузоры";
  if (item.category === "Шумоглушители") return "Шумоглушители";
  if (item.category === "Клапаны и арматура") return "Клапаны";
  return "Оборудование";
}

function summaryAddDuct(summary: MaterialSummary, row: MaterialDuctRow): void {
  summary.ductLengthM += row.lengthM;
  summary.ductAreaM2 += row.areaM2;
  summary.ductMassKg += row.massKg;
  summary.hasEstimatedMass = true;
}

function summaryAddItem(summary: MaterialSummary, row: MaterialItemRow): void {
  const qty = row.qty;
  const mass = row.massKg ?? 0;
  if (row.category === "Фасонные части") {
    summary.fittingQty += qty;
    summary.fittingMassKg += mass;
  } else if (row.category === "Клапаны") {
    summary.valveQty += qty;
    summary.valveMassKg += mass;
  } else if (row.category === "Решётки и диффузоры") {
    summary.grilleQty += qty;
    summary.grilleMassKg += mass;
  } else if (row.category === "Оборудование") {
    summary.equipmentQty += qty;
    summary.equipmentMassKg += mass;
  } else {
    summary.silencerQty += qty;
    summary.silencerMassKg += mass;
  }
  if (row.massEstimated) summary.hasEstimatedMass = true;
  if (row.massKg === undefined) summary.hasMissingMass = true;
  if (row.demo) summary.hasDemo = true;
}

function finalizeSummary(summary: MaterialSummary): MaterialSummary {
  summary.totalMassKg =
    summary.ductMassKg +
    summary.fittingMassKg +
    summary.valveMassKg +
    summary.grilleMassKg +
    summary.equipmentMassKg +
    summary.silencerMassKg;
  summary.ductLengthM = round(summary.ductLengthM, 1);
  summary.ductAreaM2 = round(summary.ductAreaM2, 2);
  summary.ductMassKg = round(summary.ductMassKg, 1);
  summary.fittingMassKg = round(summary.fittingMassKg, 1);
  summary.valveMassKg = round(summary.valveMassKg, 1);
  summary.grilleMassKg = round(summary.grilleMassKg, 1);
  summary.equipmentMassKg = round(summary.equipmentMassKg, 1);
  summary.silencerMassKg = round(summary.silencerMassKg, 1);
  summary.totalMassKg = round(summary.totalMassKg, 1);
  return summary;
}

function addTotals(target: MaterialSummary, source: MaterialSummary): void {
  target.ductLengthM += source.ductLengthM;
  target.ductAreaM2 += source.ductAreaM2;
  target.ductMassKg += source.ductMassKg;
  target.fittingQty += source.fittingQty;
  target.fittingMassKg += source.fittingMassKg;
  target.valveQty += source.valveQty;
  target.valveMassKg += source.valveMassKg;
  target.grilleQty += source.grilleQty;
  target.grilleMassKg += source.grilleMassKg;
  target.equipmentQty += source.equipmentQty;
  target.equipmentMassKg += source.equipmentMassKg;
  target.silencerQty += source.silencerQty;
  target.silencerMassKg += source.silencerMassKg;
  target.totalMassKg += source.totalMassKg;
  target.hasEstimatedMass = target.hasEstimatedMass || source.hasEstimatedMass;
  target.hasDemo = target.hasDemo || source.hasDemo;
  target.hasMissingMass = target.hasMissingMass || source.hasMissingMass;
}

/** Построить сводную ведомость материалов из спецификации и сетей воздуховодов. */
export function buildMaterialStatement(
  data: ProjectData,
  spec: ProjectSpecification = buildSpecification(data),
): MaterialStatement {
  const ducts: MaterialDuctRow[] = [];
  const items: MaterialItemRow[] = [];
  const specItems: MaterialItemRow[] = [];
  const systemsMap = new Map<string, MaterialSummary>();
  const ensureSystem = (system: string): MaterialSummary => {
    const key = system.trim() || "—";
    let summary = systemsMap.get(key);
    if (!summary) {
      summary = emptySummary();
      systemsMap.set(key, summary);
    }
    return summary;
  };

  // Воздуховоды и элементы сетей — из рассчитанных сетей воздуховодов.
  for (const network of data.networks) {
    if (network.sections.length === 0) continue;
    const system = network.systemCode?.trim() || "—";
    const systemSummary = ensureSystem(system);
    const net = calcNetwork(network);
    const ductAgg = new Map<
      string,
      { shapeLabel: string; sizeLabel: string; thicknessMm: number; lengthM: number; areaM2: number; massKg: number }
    >();

    for (const r of net.sections) {
      const size = r.size;
      const perimeterM = sizePerimeterM(size);
      if (!(perimeterM > 0)) continue;
      const lengthM = Math.max(0, r.section.lengthM);
      if (lengthM > 0) {
        const areaM2 = perimeterM * lengthM;
        const thicknessMm = ductSteelThicknessMm(sizeMaxDimMm(size));
        const massKg = ductMassForArea(areaM2, thicknessMm);
        const shapeLabel = size.shape === "round" ? "круглый" : "прямоугольный";
        const key = `${shapeLabel}|${r.sizeLabel}|${thicknessMm}`;
        const agg = ductAgg.get(key) ?? {
          shapeLabel,
          sizeLabel: r.sizeLabel,
          thicknessMm,
          lengthM: 0,
          areaM2: 0,
          massKg: 0,
        };
        agg.lengthM += lengthM;
        agg.areaM2 += areaM2;
        agg.massKg += massKg;
        ductAgg.set(key, agg);
      }

      for (const f of r.section.fittings) {
        if (!Number.isFinite(f.count) || f.count <= 0) continue;
        const def = DUCT_FITTINGS.find((x) => x.id === f.id);
        const category = fittingCategory(f.id);
        let unitMass: number | undefined;
        let massNote: string;
        if (category === "Клапаны") {
          unitMass = estimateValveMassKg(size, f.id);
          massNote = "оценка по сечению участка";
        } else if (category === "Решётки и диффузоры") {
          unitMass = estimateGrilleMassKg(size);
          massNote = "оценка по сечению участка";
        } else if (category === "Шумоглушители") {
          unitMass = estimateSilencerMassKg(size);
          massNote = "оценка по сечению участка (условная длина 1 м)";
        } else {
          unitMass = estimateFittingMassKg(size, f.id);
          massNote = "оценка по эквивалентной площади листа";
        }
        const row: MaterialItemRow = {
          system,
          category,
          name: def?.label ?? f.id,
          model: r.sizeLabel,
          qty: f.count,
          unit: "шт.",
          massKg: unitMass !== undefined ? round(unitMass * f.count, 1) : undefined,
          massEstimated: unitMass !== undefined,
          demo: false,
          note: `Сеть ${system} · ${massNote}`,
        };
        items.push(row);
        summaryAddItem(systemSummary, row);
      }
    }

    for (const d of ductAgg.values()) {
      const row: MaterialDuctRow = {
        system,
        shapeLabel: d.shapeLabel,
        sizeLabel: d.sizeLabel,
        thicknessMm: d.thicknessMm,
        lengthM: round(d.lengthM, 1),
        areaM2: round(d.areaM2, 2),
        massKg: round(d.massKg, 1),
        massEstimated: true,
      };
      ducts.push(row);
    }
  }

  for (const row of ducts) {
    summaryAddDuct(ensureSystem(row.system), row);
  }

  // Оборудование, решётки, клапаны и шумоглушители — из спецификации.
  for (const it of spec.items) {
    const category = specCategory(it);
    if (!category) continue;
    const system = it.system?.trim() || "—";
    const demo = it.demo ?? it.note.toLowerCase().includes("демо");
    let massKg = it.massKg;
    let massEstimated = Boolean(it.massEstimated);
    let note = it.note;
    if (massKg === undefined && category === "Решётки и диффузоры") {
      massKg = it.qty * DEFAULT_ESTIMATED_MASS_KG.grille;
      massEstimated = true;
      note = `${note} · масса оценочная: ${formatRu(DEFAULT_ESTIMATED_MASS_KG.grille, 1)} кг/шт.`;
    } else if (massKg === undefined && category === "Клапаны") {
      massKg = it.qty * DEFAULT_ESTIMATED_MASS_KG.valve;
      massEstimated = true;
      note = `${note} · масса оценочная: ${formatRu(DEFAULT_ESTIMATED_MASS_KG.valve, 1)} кг/шт.`;
    } else if (massKg === undefined && category === "Шумоглушители") {
      massKg = it.qty * DEFAULT_ESTIMATED_MASS_KG.silencer;
      massEstimated = true;
      note = `${note} · масса оценочная: ${formatRu(DEFAULT_ESTIMATED_MASS_KG.silencer, 1)} кг/шт.`;
    } else if (massKg === undefined) {
      note = `${note} · масса в каталоге не указана`;
    } else if (massEstimated) {
      note = `${note} · масса оценочная`;
    }
    specItems.push({
      system,
      category,
      name: it.name,
      model: it.model,
      qty: it.qty,
      unit: it.unit,
      massKg: massKg !== undefined ? round(massKg, 1) : undefined,
      massEstimated,
      demo,
      note,
    });
  }

  // Разбивка воздуховодов по толщине стали.
  const thicknessMap = new Map<number, { areaM2: number; massKg: number }>();
  for (const row of ducts) {
    const agg = thicknessMap.get(row.thicknessMm) ?? { areaM2: 0, massKg: 0 };
    agg.areaM2 += row.areaM2;
    agg.massKg += row.massKg;
    thicknessMap.set(row.thicknessMm, agg);
  }
  const thicknessBreakdown: MaterialThicknessRow[] = [...thicknessMap.entries()]
    .map(([thicknessMm, agg]) => ({
      thicknessMm,
      areaM2: round(agg.areaM2, 2),
      massKg: round(agg.massKg, 1),
      massEstimated: true as const,
    }))
    .sort((a, b) => a.thicknessMm - b.thicknessMm);

  // Добавляем позиции спецификации в сводки по системам и общий список позиций.
  for (const row of specItems) {
    summaryAddItem(ensureSystem(row.system), row);
    items.push(row);
  }

  const systemOrder = [...systemsMap.keys()].sort(compareSystem);
  const systems: MaterialSystemRow[] = systemOrder.map((system) => ({
    system,
    ...finalizeSummary(systemsMap.get(system) ?? emptySummary()),
  }));
  const totals = emptySummary();
  for (const row of systems) addTotals(totals, row);
  finalizeSummary(totals);

  items.sort((a, b) => {
    const ca = MATERIAL_CATEGORY_ORDER.indexOf(a.category);
    const cb = MATERIAL_CATEGORY_ORDER.indexOf(b.category);
    if (ca !== cb) return ca - cb;
    if (a.system !== b.system) return compareSystem(a.system, b.system);
    return a.name.localeCompare(b.name, "ru") || (a.model ?? "").localeCompare(b.model ?? "", "ru", { numeric: true });
  });
  ducts.sort(
    (a, b) =>
      compareSystem(a.system, b.system) ||
      a.thicknessMm - b.thicknessMm ||
      a.sizeLabel.localeCompare(b.sizeLabel, "ru", { numeric: true }),
  );

  const notes = [
    "Сводная ведомость материалов сформирована из спецификации оборудования и сетей воздуховодов текущего проекта.",
    "Масса воздуховодов — оценка по площади поверхности, толщине стали по сортаменту и плотности 7850 кг/м³; масса фасонных частей, клапанов, решёток и шумоглушителей при отсутствии массы в каталоге — оценка по размерам сечения и типовым коэффициентам (помечена «оценка»).",
    "Позиции из демонстрационного каталога помечены «демо»: их характеристики и массы синтетические и требуют сверки.",
    "Позиции оборудования без массы в каталоге в итоговую массу не включены и помечены «нет данных».",
  ];
  const finalItems = items.map((it) => ({ ...it }));
  return {
    ducts,
    thicknessBreakdown,
    items: finalItems,
    systems,
    totals,
    notes,
    hasEstimatedMass: totals.hasEstimatedMass,
    hasDemo: totals.hasDemo,
  };
}

function markText(massEstimated: boolean, demo: boolean, missingMass = false): string {
  const parts: string[] = [];
  if (demo) parts.push("демо");
  if (massEstimated) parts.push("оценка");
  if (missingMass) parts.push("нет данных о массе");
  return parts.join(", ");
}

function categoryFlags(statement: MaterialStatement, category: MaterialItemCategory) {
  const rows = statement.items.filter((it) => it.category === category);
  return {
    massEstimated: rows.some((it) => it.massEstimated),
    demo: rows.some((it) => it.demo),
    missingMass: rows.some((it) => it.massKg === undefined),
  };
}

/** Таблица сводных показателей по категориям материалов. */
export function materialSummaryTable(statement: MaterialStatement): (string | number)[][] {
  const rows: (string | number)[][] = [["Категория", "Количество", "Ед. изм.", "Масса, кг", "Отметка"]];
  const t = statement.totals;
  rows.push([
    "Воздуховоды",
    t.ductAreaM2,
    "м²",
    t.ductMassKg,
    t.ductAreaM2 > 0 ? "оценка" : "",
  ]);
  const categories: { category: MaterialItemCategory; qty: number; massKg: number }[] = [
    { category: "Фасонные части", qty: t.fittingQty, massKg: t.fittingMassKg },
    { category: "Клапаны", qty: t.valveQty, massKg: t.valveMassKg },
    { category: "Решётки и диффузоры", qty: t.grilleQty, massKg: t.grilleMassKg },
    { category: "Оборудование", qty: t.equipmentQty, massKg: t.equipmentMassKg },
    { category: "Шумоглушители", qty: t.silencerQty, massKg: t.silencerMassKg },
  ];
  for (const c of categories) {
    const flags = categoryFlags(statement, c.category);
    rows.push([
      c.category,
      c.qty,
      "шт.",
      c.qty > 0 || c.massKg > 0 ? c.massKg : "—",
      markText(flags.massEstimated, flags.demo, flags.missingMass),
    ]);
  }
  rows.push([
    "Итого",
    "",
    "",
    t.totalMassKg,
    markText(t.hasEstimatedMass, t.hasDemo, t.hasMissingMass),
  ]);
  return rows;
}

/** Таблица площади и массы воздуховодов с разбивкой по толщине стали. */
export function materialThicknessTable(statement: MaterialStatement): (string | number)[][] {
  const rows: (string | number)[][] = [
    ["Толщина стали, мм", "Площадь воздуховодов, м²", "Масса, кг", "Отметка"],
  ];
  for (const row of statement.thicknessBreakdown) {
    rows.push([row.thicknessMm, row.areaM2, row.massKg, "оценка по сортаменту и плотности 7850 кг/м³"]);
  }
  return rows;
}

function qtyMassText(qty: number, massKg: number, unit = "шт."): string {
  if (!(qty > 0) && !(massKg > 0)) return "—";
  return `${formatRu(qty, 0)} ${unit} / ${formatRu(massKg, 1)} кг`;
}

/** Таблица суммарных показателей по системам. */
export function materialSystemsTable(statement: MaterialStatement): (string | number)[][] {
  const rows: (string | number)[][] = [
    [
      "Система",
      "Воздуховоды (м² / кг)",
      "Фасонные части (шт. / кг)",
      "Клапаны (шт. / кг)",
      "Решётки (шт. / кг)",
      "Оборудование (шт. / кг)",
      "Шумоглушители (шт. / кг)",
      "Итого, кг",
      "Отметка",
    ],
  ];
  const addRow = (row: MaterialSummary & { system?: string }, label: string) => {
    rows.push([
      label,
      row.ductAreaM2 > 0 || row.ductMassKg > 0
        ? `${formatRu(row.ductAreaM2, 2)} м² / ${formatRu(row.ductMassKg, 1)} кг`
        : "—",
      qtyMassText(row.fittingQty, row.fittingMassKg),
      qtyMassText(row.valveQty, row.valveMassKg),
      qtyMassText(row.grilleQty, row.grilleMassKg),
      qtyMassText(row.equipmentQty, row.equipmentMassKg),
      qtyMassText(row.silencerQty, row.silencerMassKg),
      row.totalMassKg,
      markText(row.hasEstimatedMass, row.hasDemo, row.hasMissingMass),
    ]);
  };
  for (const row of statement.systems) addRow(row, row.system);
  addRow(statement.totals, "Итого");
  return rows;
}

/** Детализация ведомости материалов по позициям (с пометками «оценка» и «демо»). */
export function materialItemsTable(statement: MaterialStatement): (string | number)[][] {
  const rows: (string | number)[][] = [
    ["Система", "Категория", "Наименование", "Марка / модель", "Кол-во", "Ед. изм.", "Масса, кг", "Отметка", "Примечание"],
  ];
  for (const it of statement.items) {
    rows.push([
      it.system,
      it.category,
      it.name,
      it.model ?? "—",
      round(it.qty, 2),
      it.unit,
      it.massKg !== undefined ? it.massKg : "—",
      markText(it.massEstimated, it.demo, it.massKg === undefined),
      it.note,
    ]);
  }
  return rows;
}

/** Дополнительные примечания к ведомости материалов (оценки и демо-позиции). */
export function materialStatementNotes(statement: MaterialStatement): string[] {
  return [...statement.notes];
}

/** Есть ли в проекте данные для сводной ведомости материалов. */
export function hasMaterialStatementData(statement: MaterialStatement): boolean {
  return statement.ducts.length > 0 || statement.items.length > 0;
}

function rowsToStrings(rows: (string | number)[][]): string[][] {
  return rows.map((row) => row.map((cell) => String(cell)));
}

/** Таблицы ведомости материалов для документа Word (все ячейки — строки). */
export function materialStatementDocTables(
  statement: MaterialStatement,
): { title: string; rows: string[][] }[] {
  const tables: { title: string; rows: string[][] }[] = [
    { title: "Сводные показатели по категориям материалов", rows: rowsToStrings(materialSummaryTable(statement)) },
  ];
  if (statement.thicknessBreakdown.length > 0) {
    tables.push({
      title: "Площадь и масса воздуховодов по толщине стали",
      rows: rowsToStrings(materialThicknessTable(statement)),
    });
  }
  tables.push({ title: "Суммарные показатели по системам", rows: rowsToStrings(materialSystemsTable(statement)) });
  if (statement.items.length > 0) {
    tables.push({ title: "Детализация ведомости материалов по позициям", rows: rowsToStrings(materialItemsTable(statement)) });
  }
  return tables;
}

/** Лист Excel «Ведомость материалов»: сводка, толщины, системы, позиции и примечания. */
export function materialStatementSheetRows(statement: MaterialStatement): (string | number)[][] {
  const rows: (string | number)[][] = [["Сводная ведомость материалов", ""], [], ["Сводные показатели по категориям материалов", ""]];
  rows.push(...materialSummaryTable(statement));
  if (statement.thicknessBreakdown.length > 0) {
    rows.push([], ["Площадь и масса воздуховодов по толщине стали", ""]);
    rows.push(...materialThicknessTable(statement));
  }
  rows.push([], ["Суммарные показатели по системам", ""]);
  rows.push(...materialSystemsTable(statement));
  if (statement.items.length > 0) {
    rows.push([], ["Детализация ведомости материалов по позициям", ""]);
    rows.push(...materialItemsTable(statement));
  }
  rows.push([], ["Примечания", ""]);
  for (const note of statement.notes) rows.push([note, ""]);
  return rows;
}
