import { describe, it, expect } from "vitest";
import type { CalculationRow, SelectionRow } from "../db/db";
import { calcPressurization } from "../core/pressurization";
import { calcSmoke } from "../core/smoke";
import { formatRu } from "../core/units";
import { defaultPressInput, parsePressCalc } from "./pressurizationData";
import { defaultSmokeInput, parseSmokeCalc } from "./smokeData";
import { makeArrayBuffer, makeTestProjectData } from "./testFixture";
import type { ProjectData } from "./projectService";
import {
  ACT_FORMS,
  ACT_VERIFICATION_LABELS,
  actDocBlocks,
  actDocxBytes,
  actFieldDisplay,
  actFileName,
  actWorkbookSheets,
  actXlsxBytes,
  buildActValues,
  effectiveTableRows,
  formatActDate,
  getActForm,
  normalizeActValues,
  savedActLabel,
  type ActFormId,
  type SavedAct,
} from "./acts";
import { readZipFiles } from "../io/zip";

function calcRow(id: string, kind: string, input: unknown, payload: Record<string, unknown>): CalculationRow {
  return {
    id,
    projectId: "p1",
    kind,
    inputJson: JSON.stringify(input),
    resultJson: JSON.stringify(payload),
    engineVersion: "0.1.0",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeRichData(): ProjectData {
  const base = makeTestProjectData();
  const smokeInput = defaultSmokeInput("room", "ДУ1");
  const smokeRes = calcSmoke(smokeInput);
  const pressInput = defaultPressInput("stairwell", "ПД1");
  const pressRes = calcPressurization(pressInput);
  const fanSelection: SelectionRow = {
    id: "sel1",
    projectId: "p1",
    kind: "fan",
    systemCode: "П1",
    createdAt: "2026-01-01T00:00:00.000Z",
    payloadJson: JSON.stringify({
      kind: "fan",
      systemCode: "П1",
      selected: { ok: true, issues: [], warnings: [], fan: { model: "TEST-FAN", brand: "TestBrand" } },
    }),
  };
  return {
    ...base,
    project: {
      ...base.project,
      customer: "ООО «Заказчик»",
      executor: "ООО «Проектировщик»",
      docForm: {
        organization: "ООО «Проектировщик»",
        docCode: "ОВ-01-2026",
        objectName: "ЖК «Тестовый»",
      },
    },
    selections: [fanSelection],
    smokeCalcs:
      smokeRes.ok && smokeRes.value
        ? [calcRow("smoke1", "smoke", smokeInput, { result: smokeRes.value, selectedFan: null, fanAlternatives: [] })]
        : [],
    pressCalcs:
      pressRes.ok && pressRes.value
        ? [calcRow("press1", "pressurization", pressInput, { result: pressRes.value, selectedFan: null, fanAlternatives: [] })]
        : [],
  };
}

function makeAct(formId: ActFormId, values: SavedAct["values"], title?: string): SavedAct {
  const form = getActForm(formId)!;
  const iso = "2026-03-15T10:00:00.000Z";
  return {
    id: `act-${formId}`,
    formId,
    title: title ?? form.title,
    createdAt: iso,
    updatedAt: iso,
    values,
  };
}

describe("формы актов сдачи инженерных сетей", () => {
  it("содержит пять форм, все поля и таблицы согласованы", () => {
    expect(ACT_FORMS).toHaveLength(5);
    expect(ACT_FORMS.map((f) => f.id)).toEqual([
      "ventAcceptance",
      "equipmentTest",
      "smokeCheck",
      "mountedEquipment",
      "hiddenWorks",
    ]);
    for (const form of ACT_FORMS) {
      expect(form.title.length).toBeGreaterThan(0);
      expect(form.shortTitle.length).toBeGreaterThan(0);
      expect(form.basis.length).toBeGreaterThan(0);
      expect(form.sourceTitle.length).toBeGreaterThan(0);
      expect(form.verificationNote.length).toBeGreaterThan(0);
      expect(form.notes.length).toBeGreaterThan(0);
      expect(form.fields.length).toBeGreaterThan(0);
      expect(form.commission.roles.length).toBeGreaterThan(0);
      expect(form.commission.columns.length).toBeGreaterThan(0);
      expect(ACT_VERIFICATION_LABELS[form.verification].length).toBeGreaterThan(0);

      const referencedFields = new Set<string>();
      for (const el of form.elements) {
        if (el.kind === "fields") for (const key of el.keys) referencedFields.add(key);
        if (el.kind === "fieldParagraph") referencedFields.add(el.key);
      }
      for (const f of form.fields) {
        expect(referencedFields.has(f.key), `поле ${f.key} не выведено в форме ${form.id}`).toBe(true);
      }
      for (const key of referencedFields) {
        expect(form.fields.some((f) => f.key === key), `неизвестное поле ${key} в форме ${form.id}`).toBe(true);
      }
      for (const t of form.tables) {
        expect(t.columns.length).toBeGreaterThan(0);
        expect(form.elements.filter((el) => el.kind === "table" && el.key === t.key)).toHaveLength(1);
      }
      for (const el of form.elements) {
        if (el.kind === "table") expect(form.tables.some((t) => t.key === el.key)).toBe(true);
      }
      expect(form.elements.filter((el) => el.kind === "commission")).toHaveLength(1);
    }
    expect(getActForm("hiddenWorks")?.verification).toBe("verified");
    for (const id of ["ventAcceptance", "equipmentTest", "smokeCheck", "mountedEquipment"] as ActFormId[]) {
      expect(getActForm(id)?.verification).toBe("needs_check");
    }
  });

  it("заполняет реквизиты из проекта и подставляет оборудование и расчёты", () => {
    const data = makeRichData();
    const now = new Date(2026, 2, 15);

    const hidden = buildActValues(data, "hiddenWorks", { now });
    expect(hidden.fields.objectName).toBe("ЖК «Тестовый»");
    expect(hidden.fields.customer).toContain("Заказчик");
    expect(hidden.fields.designer).toContain("Проектировщик");
    expect(hidden.fields.projectDoc).toContain("ОВ-01-2026");
    expect(hidden.fields.actDate).toBe("2026-03-15");

    const vent = buildActValues(data, "ventAcceptance", { now });
    expect(vent.fields.worksDoc).toContain("ОВ-01-2026");
    expect(vent.fields.systemCode).toBeTruthy();
    const ventEq = vent.tables.equipment ?? [];
    expect(ventEq).toHaveLength(3);
    expect(ventEq.every((r) => r.length === 6)).toBe(true);
    expect(ventEq[0]?.[1]).toBe("Вентилятор");
    expect(ventEq[0]?.[2]).toBe("TEST-FAN");
    expect(ventEq[0]?.[5]).toBe("TestBrand");

    const equipment = buildActValues(data, "equipmentTest", { now });
    const eqRows = equipment.tables.equipment ?? [];
    expect(eqRows.every((r) => r.length === 5)).toBe(true);
    expect(eqRows[0]?.[1]).toBe("Вентилятор");
    expect(eqRows[0]?.[4]).toContain("TEST-FAN");
    const commRows = equipment.tables.commissioning ?? [];
    expect(commRows.every((r) => r.length === 7)).toBe(true);
    expect(commRows[0]?.[1]).toBe(data.summary.systems[0]?.code);
    expect(commRows[0]?.[5]).toBe("±10 %");
    expect(commRows.length).toBeGreaterThanOrEqual(3);

    const smoke = buildActValues(data, "smokeCheck", { now });
    const indicators = smoke.tables.indicators ?? [];
    expect(indicators).toHaveLength(11);
    expect(indicators.every((r) => r.length === 5)).toBe(true);
    expect(indicators[3]?.[3]).toContain("20…150");
    expect(indicators[10]?.[3]).toContain("15 %");
    const exhaust = smoke.tables.exhaust ?? [];
    expect(exhaust.every((r) => r.length === 7)).toBe(true);
    expect(exhaust.length).toBeGreaterThanOrEqual(3);
    const smokeRow = exhaust.find((r) => r[1] === "ДУ1");
    expect(smokeRow).toBeTruthy();
    expect(Number(smokeRow?.[4]?.replace(/\s/g, "").replace(",", "."))).toBeGreaterThan(0);
    const smokeParsed = parseSmokeCalc(data.smokeCalcs[0]!);
    if (smokeParsed) expect(smokeRow?.[4]).toBe(formatRu(smokeParsed.result.volumeFlowM3h, 0));
    const supply = smoke.tables.supply ?? [];
    expect(supply.every((r) => r.length === 9)).toBe(true);
    expect(supply.length).toBeGreaterThanOrEqual(3);
    const pressRow = supply.find((r) => r[1] === "ПД1");
    expect(pressRow).toBeTruthy();
    expect(Number(pressRow?.[4]?.replace(/\s/g, "").replace(",", "."))).toBeGreaterThan(0);
    const pressParsed = parsePressCalc(data.pressCalcs[0]!);
    if (pressParsed) expect(pressRow?.[6]).toBe(formatRu(pressParsed.result.openDoorVelocityMs, 2));

    const mounted = buildActValues(data, "mountedEquipment", { now });
    const mountedRows = mounted.tables.equipment ?? [];
    expect(mountedRows.every((r) => r.length === 11)).toBe(true);
    const fanRow = mountedRows.find((r) => r[4] === "TEST-FAN");
    expect(fanRow).toBeTruthy();
    expect(fanRow?.[1]).toBe("П1");
    expect(fanRow?.[5]).toBe("TestBrand");
    expect(fanRow?.[7]).toBe("1");
  });

  it("новый бланк без данных проекта содержит пустые строки таблиц", () => {
    const data = makeTestProjectData();
    const smoke = buildActValues(data, "smokeCheck", { now: new Date(2026, 0, 10) });
    expect(smoke.tables.indicators).toHaveLength(11);
    expect(smoke.tables.exhaust).toHaveLength(3);
    expect(smoke.tables.supply).toHaveLength(3);
    const mounted = buildActValues(data, "mountedEquipment", { now: new Date(2026, 0, 10) });
    expect(mounted.tables.equipment).toHaveLength(5);
    expect(mounted.tables.equipment?.every((r) => r.every((c) => c === ""))).toBe(true);
    const form = getActForm("mountedEquipment")!;
    expect(effectiveTableRows(form.tables[0]!, []).length).toBe(5);
  });

  it("нормализует сохранённые значения и подставляет пустые поля", () => {
    const form = getActForm("hiddenWorks")!;
    const normalized = normalizeActValues(form, {
      fields: { worksList: "Скрытая прокладка воздуховодов" },
      tables: { unknown: [["x"]] },
      commission: {
        builder: { organization: "", position: "", name: "Иванов И.И.", signature: "" },
      },
    });
    expect(normalized.fields.worksList).toBe("Скрытая прокладка воздуховодов");
    expect(normalized.fields.objectName).toBe("");
    expect(normalized.commission.builder?.name).toBe("Иванов И.И.");
    expect(normalized.commission.customerControl?.name).toBe("");
    expect(normalized.tables).toEqual({});
  });

  it("формирует Word и Excel с реквизитами, таблицами и подписями", async () => {
    const data = makeRichData();
    const now = new Date(2026, 2, 15);
    const hiddenForm = getActForm("hiddenWorks")!;
    const hiddenValues = buildActValues(data, "hiddenWorks", { now });
    hiddenValues.fields.worksList = "Прокладка воздуховодов в шахте";
    hiddenValues.fields.actNumber = "17";
    hiddenValues.commission.builder = {
      organization: "",
      position: "",
      name: "Петров И.И.",
      signature: "подпись",
    };
    const hiddenAct = makeAct("hiddenWorks", hiddenValues);

    expect(formatActDate("2026-03-15")).toBe("15.03.2026");
    expect(formatActDate("15.03.2026")).toBe("15.03.2026");
    expect(actFieldDisplay(hiddenForm.fields.find((f) => f.key === "nextWorks")!, normalizeActValues(hiddenForm, hiddenValues))).toBe(
      "________________",
    );
    expect(savedActLabel(hiddenAct, hiddenForm)).toContain("№ 17");
    expect(actFileName(hiddenAct, hiddenForm, "docx")).toMatch(/^ov-proekt-.*\.docx$/);

    const blocks = actDocBlocks(hiddenAct, hiddenForm);
    expect(blocks.some((b) => b.type === "table")).toBe(true);
    expect(blocks.some((b) => b.type === "title")).toBe(true);

    const docx = actDocxBytes(hiddenAct, hiddenForm);
    const docFiles = await readZipFiles(makeArrayBuffer(docx));
    const docXml = new TextDecoder().decode(docFiles.get("word/document.xml"));
    expect(docXml).toContain("Прокладка воздуховодов в шахте");
    expect(docXml).toContain("Петров И.И.");
    expect(docXml).toContain("Приказ Минстроя России");
    expect(docXml).toContain("<w:tbl>");

    const smokeForm = getActForm("smokeCheck")!;
    const smokeValues = buildActValues(data, "smokeCheck", { now });
    smokeValues.fields.conclusion = "Системы соответствуют требованиям";
    smokeValues.tables.exhaust = [["1", "ДУ1", "Тест", "Дымоудаление", "1000", "950", "5"]];
    const smokeAct = makeAct("smokeCheck", smokeValues);
    const sheets = actWorkbookSheets(smokeAct, smokeForm);
    expect(sheets[0]?.name).toBe("Акт");
    expect(sheets.map((s) => s.name)).toContain("Комиссия");

    const xlsx = actXlsxBytes(smokeAct, smokeForm);
    const xlsxFiles = await readZipFiles(makeArrayBuffer(xlsx));
    const actSheet = new TextDecoder().decode(xlsxFiles.get("xl/worksheets/sheet1.xml"));
    expect(actSheet).toContain("Системы соответствуют требованиям");
    expect(actSheet).toContain("Поле");
    expect(actSheet).toContain("Статус формы");
    const indicatorsSheet = new TextDecoder().decode(xlsxFiles.get("xl/worksheets/sheet2.xml"));
    expect(indicatorsSheet).toContain("Параметр оценки");
    expect(indicatorsSheet).toContain("Допустимое значение");
    const exhaustSheet = new TextDecoder().decode(xlsxFiles.get("xl/worksheets/sheet3.xml"));
    expect(exhaustSheet).toContain("ДУ1");
    expect(exhaustSheet).toContain("Невязка, %");
    const supplySheet = new TextDecoder().decode(xlsxFiles.get("xl/worksheets/sheet4.xml"));
    expect(supplySheet).toContain("Фактическое давление, Па");
    const commissionSheet = new TextDecoder().decode(xlsxFiles.get("xl/worksheets/sheet5.xml"));
    expect(commissionSheet).toContain("Заказчик (застройщик)");
  });
});
