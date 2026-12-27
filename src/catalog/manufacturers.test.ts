import { describe, it, expect } from "vitest";
import { VERIFIED_CATALOGS } from "./verified";
import { catalogSourceText } from "../core/catalogRef";
import {
  fanCandidatesFromCatalogs,
  grilleCandidatesFromCatalogs,
  pumpCandidatesFromCatalogs,
  silencerCandidatesFromCatalogs,
  valveCandidatesFromCatalogs,
} from "../domain/equipment";
import { selectFans, selectGrilles } from "../core/equipmentSelection";
import { selectSilencers } from "../core/acoustics";
import { calcHydraulics, selectPumps } from "../core/hydraulics";
import { defaultHydraulicsInput } from "../domain/hydraulicsData";
import { buildSpecification } from "../domain/specification";
import type { CalculationRow } from "../db/db";
import type { FanItem, FilterItem, GrilleItem, PumpItem, SilencerItem, ValveItem } from "./schema";

function catalogById(id: string) {
  const cat = VERIFIED_CATALOGS.find((c) => c.id === id);
  expect(cat, `каталог ${id}`).toBeDefined();
  return cat!;
}

describe("проверенные каталоги производителей", () => {
  it("содержат каталоги шести видов оборудования с официальными паспортами источников", () => {
    const expected: { id: string; manufacturer: string; domain: string }[] = [
      { id: "moven-fans-vr300-45", manufacturer: "МОВЕН", domain: "moven.ru" },
      { id: "arktos-grilles-amn-adn", manufacturer: "Арктос", domain: "arktoscomfort.ru" },
      { id: "adl-valves-granbalance-kbl", manufacturer: "АДЛ", domain: "adl.ru" },
      { id: "premium-filter-coarse", manufacturer: "Премиум Фильтр", domain: "prm-filter.ru" },
      { id: "premium-filter-fine", manufacturer: "Премиум Фильтр", domain: "prm-filter.ru" },
      { id: "veza-silencers-shum-ak", manufacturer: "ВЕЗА", domain: "veza.ru" },
      { id: "jeelex-pumps-cirkul", manufacturer: "ДЖИЛЕКС", domain: "jeelex.ru" },
    ];
    for (const exp of expected) {
      const cat = catalogById(exp.id);
      expect(cat.manufacturer).toContain(exp.manufacturer);
      expect(cat.sourceUrl).toContain(exp.domain);
      expect(cat.verificationStatus).toBe("verified");
      expect(cat.demo).toBe(false);
      expect(cat.verifiedAt).toBe("2026-12-26");
      expect(cat.version || cat.date).toBeTruthy();
      expect(cat.items.length).toBeGreaterThan(0);
    }
  });

  it("каталог МОВЕН: кривые Q–H, октавные спектры и подбор вентилятора", () => {
    const cat = catalogById("moven-fans-vr300-45");
    expect(cat.items.length).toBe(19);
    const fans = cat.items.filter((i): i is FanItem => i.kind === "fan");
    for (const f of fans) {
      expect(f.curve.length).toBeGreaterThanOrEqual(5);
      for (let i = 1; i < f.curve.length; i++) {
        expect(f.curve[i]!.qM3h).toBeGreaterThan(f.curve[i - 1]!.qM3h);
        expect(f.curve[i]!.pPa).toBeLessThanOrEqual(f.curve[i - 1]!.pPa);
      }
      expect(f.motorPowerKw).toBeGreaterThan(0);
      expect(f.noiseDba).toBeGreaterThan(40);
      expect(f.maxTempC).toBe(80);
      if (f.soundPowerByOctaveDb) expect(f.soundPowerByOctaveDb).toHaveLength(8);
    }
    const base = fans.find((f) => f.id === "moven-vr300-45-2-1330-0-25")!;
    expect(base.soundPowerByOctaveDb).toEqual([71, 71, 75, 77, 84, 70, 67, 60]);
    expect(base.noiseDba).toBe(86);
    expect(base.massKg).toBe(15.8);
    const highSpeed = fans.find((f) => f.id === "moven-vr300-45-4-1430-4")!;
    expect(highSpeed.noiseDba).toBe(96);
    expect(highSpeed.soundPowerByOctaveDb).toBeUndefined();

    const candidates = fanCandidatesFromCatalogs([cat]);
    const results = selectFans(candidates, {
      requiredFlowM3h: 1000,
      requiredPressurePa: 240,
      systemPressurePa: 230,
      minEfficiency: 0.25,
      motorReserve: 1.15,
    });
    const found = results.find((r) => r.fan.id === "moven-vr300-45-2-1330-0-25")!;
    expect(found).toBeDefined();
    expect(found.ok).toBe(true);
    expect(found.fan.manufacturer).toContain("МОВЕН");
    const source = catalogSourceText(found.fan);
    expect(source).toContain("МОВЕН");
    expect(source).toContain("moven.ru");
    expect(source).toContain("проверено");
    expect(source).not.toContain("демо");
  });

  it("каталог ВЕЗА: октавное снижение шумоглушителей и подбор", () => {
    const cat = catalogById("veza-silencers-shum-ak");
    expect(cat.items.length).toBe(31);
    const sil = cat.items.find((i): i is SilencerItem => i.kind === "silencer" && i.id === "veza-shum-ak-050-1185")!;
    expect(sil).toBeDefined();
    expect(sil.diameterMm).toBe(500);
    expect(sil.lengthMm).toBe(1185);
    expect(sil.notes).toContain("49.9 кг");
    expect(sil.insertionLossDb).toEqual([3, 6, 16, 30, 36, 40, 27, 16]);
    expect(sil.noiseReductionDba).toBeGreaterThan(0);
    expect(sil.ratedFlowM3h).toBeUndefined();
    expect(sil.notes).toContain("нет данных");

    const candidates = silencerCandidatesFromCatalogs([cat]);
    expect(candidates.length).toBe(31);
    const results = selectSilencers(
      candidates,
      {
        systemCode: "П1",
        name: "Приточная система П1",
        sourceDba: 80,
        ductLengthM: 10,
        ductEquivalentDiameterMm: 500,
        receiverDistanceM: 2,
        terminalCount: 1,
        silencerCount: 1,
        silencerReductionDba: 0,
        presetId: "office",
        applyHvacCorrection: true,
      },
      { flowM3h: 1500, ductEquivalentDiameterMm: 500, count: 1 },
    );
    const found = results.find((r) => r.item.id === "veza-shum-ak-050-1185")!;
    expect(found).toBeDefined();
    const source = catalogSourceText(found.item);
    expect(source).toContain("ВЕЗА");
    expect(source).toContain("veza.ru");
    expect(source).toContain("проверено");
  });

  it("каталог Арктос: реальные решётки с живым сечением, расходом, сопротивлением и шумом", () => {
    const cat = catalogById("arktos-grilles-amn-adn");
    expect(cat.items.length).toBe(48);
    const amn = cat.items.find((i): i is GrilleItem => i.kind === "grille" && i.id === "arktos-amn-500x200")!;
    expect(amn).toBeDefined();
    expect(amn.freeAreaM2).toBeCloseTo(0.8 * 0.093, 4);
    expect(amn.ratedFlowM3h).toBe(1080);
    expect(amn.pressureDropPa).toBe(9);
    expect(amn.noiseDba).toBe(35);
    expect(amn.material).toContain("Алюминий");
    const adn = cat.items.find((i): i is GrilleItem => i.kind === "grille" && i.id === "arktos-adn-500x200")!;
    expect(adn.grilleType).toBe("exhaustGrille");
    expect(adn.freeAreaM2).toBeCloseTo(0.63 * 0.093, 4);

    const candidates = grilleCandidatesFromCatalogs([cat]);
    const results = selectGrilles(candidates, { flowM3h: 500, grilleType: "supplyGrille", maxVelocityMs: 4 });
    const found = results.find((r) => r.grille.id === "arktos-amn-500x200")!;
    expect(found).toBeDefined();
    expect(found.ok).toBe(true);
    expect(found.grille.manufacturer).toContain("Арктос");
    const source = catalogSourceText(found.grille);
    expect(source).toContain("Арктос");
    expect(source).toContain("arktoscomfort.ru");
    expect(source).toContain("проверено");
  });

  it("каталоги Премиум Фильтр: классы, габариты, расход и сопротивление без выдуманной пылеёмкости", () => {
    const coarse = catalogById("premium-filter-coarse");
    const fine = catalogById("premium-filter-fine");
    expect(coarse.items.length).toBe(40);
    expect(fine.items.length).toBe(100);
    const coarseG4 = coarse.items.find((i): i is FilterItem => i.kind === "filter" && i.id === "premium-filter-66-600-6-g4")!;
    expect(coarseG4).toBeDefined();
    expect(coarseG4.filterClass).toBe("G4");
    expect(coarseG4.widthMm).toBe(592);
    expect(coarseG4.heightMm).toBe(592);
    expect(coarseG4.depthMm).toBe(600);
    expect(coarseG4.ratedFlowM3h).toBe(3400);
    expect(coarseG4.initialPressurePa).toBe(40);
    expect(coarseG4.finalPressurePa).toBe(250);
    expect(coarseG4.maxVelocityMs).toBe(2.7);
    expect(coarseG4.dustCapacityG).toBeUndefined();
    const fineF7 = fine.items.find((i): i is FilterItem => i.kind === "filter" && i.id === "premium-filter-66-600-6-f7")!;
    expect(fineF7).toBeDefined();
    expect(fineF7.filterClass).toBe("F7");
    expect(fineF7.initialPressurePa).toBe(96);
    expect(fineF7.finalPressurePa).toBe(450);
    const fine300 = fine.items.find((i): i is FilterItem => i.kind === "filter" && i.id === "premium-filter-33-300-3-f9")!;
    expect(fine300.initialPressurePa).toBe(161);
    expect(fine300.depthMm).toBe(300);
  });

  it("каталог АДЛ: табличные характеристики Kv балансировочных клапанов, подбор и спецификация", () => {
    const cat = catalogById("adl-valves-granbalance-kbl");
    expect(cat.items.length).toBe(6);
    const valves = valveCandidatesFromCatalogs([cat]);
    expect(valves.length).toBe(6);
    for (const v of valves) {
      expect(v.valveType).toBe("balancingValve");
      expect(v.kvM3h).toBeGreaterThan(0);
      expect(v.settingCurve?.length ?? 0).toBeGreaterThan(20);
      expect(v.settingCurve![v.settingCurve!.length - 1]!.kvM3h).toBeCloseTo(v.kvM3h, 6);
    }
    const dn50 = cat.items.find((i): i is ValveItem => i.kind === "valve" && i.id === "adl-granbalance-kbl-50")!;
    expect(dn50.kvM3h).toBe(28.1);
    expect(dn50.manufacturer).toContain("АДЛ");
    const source = catalogSourceText(valves[0]!);
    expect(source).toContain("АДЛ");
    expect(source).toContain("adl.ru");
    expect(source).toContain("проверено");

    const input = {
      ...defaultHydraulicsInput(),
      branches: [
        { name: "Ветвь 1", loadKw: 50, lengthM: 10, diameterMm: 50, terminalLossKPa: 25, balancingValve: valves.find((v) => v.diameterMm === 50)! },
        { name: "Ветвь 2", loadKw: 50, lengthM: 10, diameterMm: 50, terminalLossKPa: 25 },
      ],
    };
    const calc = calcHydraulics(input, { balancingValves: valves });
    expect(calc.ok).toBe(true);
    const branch = calc.value!.branches.find((b) => b.balancingValve?.valve.id === "adl-granbalance-kbl-50");
    expect(branch).toBeDefined();
    const row: CalculationRow = {
      id: "hyd-1",
      projectId: "p1",
      kind: "hydraulics",
      inputJson: JSON.stringify(input),
      resultJson: JSON.stringify({ result: calc.value!, selectedPump: null, pumpAlternatives: [] }),
      engineVersion: "test",
      createdAt: "",
    };
    const spec = buildSpecification({
      networks: [],
      selections: [],
      smokeCalcs: [],
      pressCalcs: [],
      acousticsCalcs: [],
      hydraulicsCalcs: [row],
    });
    const item = spec.items.find((i) => i.category === "Клапаны и арматура");
    expect(item).toBeDefined();
    expect(item!.model).toContain("Гранбаланс КБЛ DN50");
    expect(item!.model).toContain("АДЛ");
    expect(item!.note).toContain("adl.ru");
    expect(item!.note).toContain("проверено");
  });

  it("каталог ДЖИЛЕКС: кривые Q–H, расчётный КПД, отсутствие NPSHr и подбор насоса", () => {
    const cat = catalogById("jeelex-pumps-cirkul");
    expect(cat.items.length).toBe(24);
    const pumps = cat.items.filter((i): i is PumpItem => i.kind === "pump");
    for (const p of pumps) {
      expect(p.curve.length).toBeGreaterThanOrEqual(5);
      for (let i = 1; i < p.curve.length; i++) {
        expect(p.curve[i]!.qM3h).toBeGreaterThan(p.curve[i - 1]!.qM3h);
        expect(p.curve[i]!.hM).toBeLessThan(p.curve[i - 1]!.hM);
      }
      expect(p.efficiency).toBeGreaterThan(0);
      expect(p.npshRequiredM).toBeUndefined();
      expect(p.powerKw).toBeGreaterThan(0);
      expect(p.maxTempC).toBe(110);
      expect(p.notes).toContain("NPSHr не опубликован");
    }
    const candidates = pumpCandidatesFromCatalogs([cat]);
    const selected = selectPumps(candidates, {
      requiredFlowM3h: 1.2,
      requiredHeadM: 2.5,
      systemHeadM: 2.5,
      motorReserve: 1.15,
      fluidTempC: 70,
      minEfficiency: 0.15,
    });
    const found = selected.find((r) => r.item.id === "jeelex-cirkul-25-80-3")!;
    expect(found).toBeDefined();
    expect(found.ok).toBe(true);
    expect(found.warnings.join(" ")).toContain("NPSHr");
    const source = catalogSourceText(found.item);
    expect(source).toContain("ДЖИЛЕКС");
    expect(source).toContain("jeelex.ru");
    expect(source).toContain("проверено");
  });
});
