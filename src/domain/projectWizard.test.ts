import { describe, it, expect } from "vitest";
import { defaultClimate, findClimate } from "../norms/climate";
import { PROJECT_TEMPLATES, getProjectTemplate, templateRoomCount, templateSystems } from "./projectTemplates";
import {
  buildProjectWizardSteps,
  buildWizardPreview,
  draftFromTemplate,
  nextWizardKey,
  resolveWizardClimate,
  WIZARD_STEPS,
} from "./projectWizard";
import { makeTestProjectData } from "./testFixture";

describe("шаблоны проектов и мастер первого проекта", () => {
  it("содержит четыре шаблона с этажами, помещениями, нагрузками и типовыми системами", () => {
    expect(PROJECT_TEMPLATES.map((t) => t.id)).toEqual(["residential", "office", "parking", "mgn"]);
    for (const template of PROJECT_TEMPLATES) {
      expect(template.title.length).toBeGreaterThan(0);
      expect(template.description.length).toBeGreaterThan(0);
      expect(template.notice.toLowerCase()).toContain("демонстрац");
      expect(template.notice.toLowerCase()).toContain("проверк");
      expect(template.floors.length).toBeGreaterThan(0);
      expect(templateRoomCount(template)).toBeGreaterThan(0);
      expect(templateSystems(template).length).toBeGreaterThanOrEqual(2);
      for (const floor of template.floors) {
        expect(floor.rooms.length).toBeGreaterThan(0);
        for (const room of floor.rooms) {
          expect(room.areaM2).toBeGreaterThan(0);
          expect(room.heightM).toBeGreaterThan(0);
          expect(room.loads).toBeDefined();
          expect(room.supplySystem).toBeTruthy();
          expect(room.exhaustSystem).toBeTruthy();
        }
      }
      expect(getProjectTemplate(template.id)?.title).toBe(template.title);
    }
  });

  it("мастер из шаблона считает воздухообмен, системы и нагрузки без ошибок", () => {
    expect(WIZARD_STEPS.map((s) => s.id)).toEqual(["object", "city", "structure", "systems", "calc"]);
    for (const template of PROJECT_TEMPLATES) {
      const draft = draftFromTemplate(template);
      const preview = buildWizardPreview(draft, { city: template.city });
      expect(preview.rooms).toHaveLength(templateRoomCount(template));
      expect(preview.floors).toHaveLength(template.floors.length);
      expect(preview.loadsRoomCount).toBe(preview.rooms.length);
      expect(preview.climate.city).toBe(template.city);
      expect(preview.climateMatched).toBe(true);
      expect(preview.summary.errorCount).toBe(0);
      expect(preview.summary.totalSupplyM3h).toBeGreaterThan(0);
      expect(preview.summary.totalExhaustM3h).toBeGreaterThan(0);
      expect(preview.summary.systems.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("черновик шаблона копируется глубоко и редактируется независимо от шаблона", () => {
    const template = getProjectTemplate("office")!;
    const draft = draftFromTemplate(template);
    const room = draft.floors[0]!.rooms[0]!;
    const originalArea = template.floors[0]!.rooms[0]!.areaM2;
    const originalEquip = template.floors[0]!.rooms[0]!.loads?.equipmentW;
    room.areaM2 = 999;
    if (room.loads) room.loads.equipmentW = 12345;
    expect(template.floors[0]!.rooms[0]!.areaM2).toBe(originalArea);
    expect(template.floors[0]!.rooms[0]!.loads?.equipmentW).toBe(originalEquip);

    draft.floors[0]!.rooms.push({
      key: nextWizardKey("room"),
      number: "199",
      name: "Новое помещение",
      purpose: "office",
      areaM2: 20,
      heightM: 3,
      supplySystem: "П9",
      exhaustSystem: "В9",
    });
    const preview = buildWizardPreview(draft, { city: "Москва" });
    expect(preview.rooms).toHaveLength(templateRoomCount(template) + 1);
    expect(preview.summary.systems.some((s) => s.code === "П9" && s.kind === "supply")).toBe(true);
    expect(preview.summary.systems.some((s) => s.code === "В9" && s.kind === "exhaust")).toBe(true);
  });

  it("климат мастера: известный город из справочника, неизвестный — с пометкой и параметрами по умолчанию", () => {
    const spb = findClimate("Санкт-Петербург");
    if (spb) expect(resolveWizardClimate(" Санкт-Петербург ").city).toBe(spb.city);
    const unknown = resolveWizardClimate("Урюпинск");
    expect(unknown.city).toBe("Урюпинск");
    expect(unknown.warm.tC).toBe(defaultClimate().warm.tC);
    const existing = { ...defaultClimate(), city: "Урюпинск", warm: { ...defaultClimate().warm, tC: 21.5 } };
    expect(resolveWizardClimate("Урюпинск", existing).warm.tC).toBe(21.5);
  });

  it("шаги мастера на дашборде отмечают выполнение по данным проекта", () => {
    const base = makeTestProjectData();
    const stepsEmpty = buildProjectWizardSteps({
      ...base,
      rooms: [],
      summary: { ...base.summary, systems: [], totalSupplyM3h: 0, totalExhaustM3h: 0, errorCount: 0 },
    });
    expect(stepsEmpty.find((s) => s.id === "structure")?.done).toBe(false);
    expect(stepsEmpty.find((s) => s.id === "systems")?.done).toBe(false);
    expect(stepsEmpty.find((s) => s.id === "calc")?.done).toBe(false);

    const template = getProjectTemplate("residential")!;
    const preview = buildWizardPreview(draftFromTemplate(template), { city: template.city });
    const stepsDone = buildProjectWizardSteps({
      ...base,
      project: { ...base.project, name: "Жилой дом", city: template.city },
      floors: preview.floors,
      rooms: preview.rooms,
      summary: preview.summary,
    });
    expect(stepsDone.every((s) => s.done)).toBe(true);
  });
});
