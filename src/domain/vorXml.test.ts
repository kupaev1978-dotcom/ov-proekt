import { describe, it, expect } from "vitest";
import type { DuctNetworkRow, SelectionRow } from "../db/db";
import { generateNetworkFromSystem } from "./ductNetwork";
import { makeTestProjectData } from "./testFixture";
import type { ProjectData } from "./projectService";
import { buildSpecification } from "./specification";
import { loadTestVorSchemaText } from "../io/testVorXsd";
import { formatXsdIssues, validateXmlAgainstXsd } from "../io/xsd";
import {
  VOR_XML_SCHEMA_INFO,
  buildVorXmlDocument,
  defaultVorXmlInput,
  parseVorPageNumbers,
  prepareVorXmlExport,
  validateVorXmlAgainstXsd,
  validateVorXmlInput,
  vorXmlFileName,
  type VorXmlInput,
} from "./vorXml";

function makeDemoVorData(): ProjectData {
  const base = makeTestProjectData();
  const sys = base.summary.systems[0];
  let networks: DuctNetworkRow[] = [];
  if (sys && (sys.kind === "supply" || sys.kind === "exhaust")) {
    const sections = generateNetworkFromSystem(base.summary, sys.code, sys.kind);
    if (sections.length > 0) {
      networks = [
        {
          id: "net1",
          projectId: "p1",
          systemCode: sys.code,
          systemKind: sys.kind,
          sections,
          equipmentLossPa: 150,
          reservePercent: 10,
          maxMismatchPercent: 10,
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ];
    }
  }
  const fanSelection: SelectionRow = {
    id: "sel1",
    projectId: "p1",
    kind: "fan",
    systemCode: sys?.code ?? "П1",
    createdAt: "2026-01-01T00:00:00.000Z",
    payloadJson: JSON.stringify({
      kind: "fan",
      systemCode: sys?.code ?? "П1",
      selected: { ok: true, issues: [], warnings: [], fan: { model: "TEST-FAN", brand: "TestBrand" } },
    }),
  };
  return {
    ...base,
    project: {
      ...base.project,
      name: "Демо-проект ВОР",
      city: "Москва",
      customer: "ООО «Заказчик»",
      executor: "ООО «Проектировщик»",
      docForm: {
        organization: "ООО «Проектировщик»",
        docCode: "ОВ-01-2026",
        objectName: "ЖК «Тестовый»",
        vorFormName: "Ведомость объёмов работ",
        vorConstructionSite: "ЖК «Тестовый», корпус 1",
        vorReason: "Проектная документация. Раздел «Отопление, вентиляция и кондиционирование воздуха»",
        vorBaseFile: "OV-01-2026-report.pdf",
        vorBasePages: "1 2",
        vorAccessLevel: "общедоступная информация",
        signatories: [
          { role: "Разработал", name: "Иванов И.И.", position: "Инженер-проектировщик" },
          { role: "Проверил", name: "Петров П.П.", position: "Главный инженер проекта" },
        ],
      },
    },
    networks,
    selections: [fanSelection],
  };
}

describe("выгрузка ВОР в XML по схеме Минстроя QuantityTakeoff-3_01", () => {
  it("формирует XSD-валидный файл .gge на демо-проекте", () => {
    expect(VOR_XML_SCHEMA_INFO.version).toBe("3.01");
    expect(VOR_XML_SCHEMA_INFO.activeUntil).toBe("23.03.2027");
    const xsd = loadTestVorSchemaText();
    expect(xsd).toContain('version="3.01"');
    expect(xsd).toContain("QuantityTakeoff-3_01");
    expect(parseVorPageNumbers("1 2 10")).toEqual([1, 2, 10]);
    expect(parseVorPageNumbers("1,2")).toBeNull();

    const data = makeDemoVorData();
    const spec = buildSpecification(data);
    expect(spec.vor.length).toBeGreaterThan(0);
    const input = defaultVorXmlInput(data);
    expect(input.organization).toContain("Проектировщик");
    expect(input.constructionSite).toContain("корпус 1");
    expect(input.objectName).toBe("ЖК «Тестовый»");
    expect(input.composer).toEqual({ name: "Иванов И.И.", position: "Инженер-проектировщик" });
    expect(input.verifier).toEqual({ name: "Петров П.П.", position: "Главный инженер проекта" });
    expect(validateVorXmlInput(data, input)).toEqual([]);

    const outcome = prepareVorXmlExport(data, input, xsd, { now: new Date("2026-12-27T10:00:00Z") });
    expect(outcome.ok).toBe(true);
    expect(outcome.errors).toEqual([]);
    expect(outcome.validation?.valid).toBe(true);
    expect(outcome.validation?.schemaVersion).toBe("3.01");
    const built = outcome.result!;
    expect(built.fileName).toBe(vorXmlFileName(data.project.name));
    expect(built.fileName.endsWith("-vor.gge")).toBe(true);
    expect(built.workCount).toBe(spec.vor.length);
    expect(built.sectionCount).toBe(1);
    expect(built.fileCount).toBe(1);

    const xml = built.xml;
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain(
      '<Construction xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="QuantityTakeoff-3_01.xsd">',
    );
    expect(xml).toContain("<Name>ОВ-Проект</Name>");
    expect(xml).toContain("<Type>Ведомость объемов работ</Type>");
    expect(xml).toContain("<Version>3.01</Version>");
    expect(xml).toContain("<AccessLevel>общедоступная информация</AccessLevel>");
    expect(xml).toContain("<ConstructionSite>ЖК «Тестовый», корпус 1</ConstructionSite>");
    expect(xml).toContain("<ObjectName>ЖК «Тестовый»</ObjectName>");
    expect(xml).toContain("<Num>ОВ-01-2026</Num>");
    expect(xml).toMatch(/<Reason>[^<]+<\/Reason>/);
    expect(xml).toMatch(/<Date>\s*<Year>\d{4}<\/Year>\s*<Month>\d+<\/Month>\s*<Day>\d+<\/Day>\s*<\/Date>/);
    expect(xml).toMatch(/<ExportDateTime>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z<\/ExportDateTime>/);
    expect(xml).toContain("<Composer>");
    expect(xml).toContain("<Name>Иванов И.И.</Name>");
    expect(xml).toContain("<Position>Инженер-проектировщик</Position>");
    expect(xml).toContain("<Verifier>");
    expect(xml).toContain("<Name>Петров П.П.</Name>");
    expect(xml).toContain("<Position>Главный инженер проекта</Position>");
    expect(xml).toContain("<Files>");
    expect(xml).toContain("<ID>1</ID>");
    expect(xml).toContain("<FileName>OV-01-2026-report.pdf</FileName>");
    expect(xml).toContain("<Sections>");
    expect(xml).toContain("<Section>");
    expect(xml).toContain("<Works>");
    expect(xml).toContain("<Type>работа</Type>");
    expect(xml).toContain("<Unit>шт</Unit>");
    expect(xml).toContain("<QuantityFormula>");
    expect(xml).toContain("<Links>");
    expect(xml).toContain("<FileID>1</FileID>");
    expect(xml).toContain("<PageNumber>1 2</PageNumber>");
    expect(xml).toContain("<PageDescription>");
    expect(xml.split("<Work>").length - 1).toBe(spec.vor.length);

    const direct = validateVorXmlAgainstXsd(xml, xsd);
    expect(direct.valid).toBe(true);
    expect(direct.issues).toEqual([]);
  });

  it("проверяет обязательные реквизиты и показывает понятные ошибки", () => {
    const data = makeDemoVorData();
    const input: VorXmlInput = {
      ...defaultVorXmlInput(data),
      organization: " ",
      constructionSite: "",
      objectName: "",
      reason: "",
      baseFile: "folder/report",
      pages: "1 два",
      composer: { name: "", position: "" },
      verifier: { name: "Петров П.П.", position: "" },
    };
    const errors = validateVorXmlInput(data, input);
    const text = errors.join("\n");
    expect(text).toContain("организация");
    expect(text).toContain("ConstructionSite");
    expect(text).toContain("ObjectName");
    expect(text).toContain("Reason");
    expect(text).toContain("Файл обоснований");
    expect(text).toContain("PageNumber");
    expect(text).toContain("ФИО составителя");
    expect(text).toContain("должность составителя");
    expect(text).toContain("должность проверяющего");
    expect(errors.length).toBeGreaterThanOrEqual(8);

    const outcome = prepareVorXmlExport(data, input, loadTestVorSchemaText());
    expect(outcome.ok).toBe(false);
    expect(outcome.errors.length).toBeGreaterThan(0);
    expect(outcome.result).toBeUndefined();

    const empty = makeTestProjectData();
    const emptyErrors = validateVorXmlInput(empty, defaultVorXmlInput(empty));
    expect(emptyErrors.join(" ")).toContain("Ведомость объёмов работ пуста");
    expect(() => buildVorXmlDocument(empty, defaultVorXmlInput(empty))).toThrow(/пуста/);
  });

  it("валидатор XSD отклоняет нарушения структуры, типов и значений", () => {
    const xsd = loadTestVorSchemaText();
    const data = makeDemoVorData();
    const input = defaultVorXmlInput(data);
    input.baseFile = "report";
    input.pages = "1";
    const built = buildVorXmlDocument(data, input, { now: new Date("2026-12-27T10:00:00Z") });

    const missingReason = built.xml.replace(/\s*<Reason>[^<]*<\/Reason>/, "");
    const res1 = validateVorXmlAgainstXsd(missingReason, xsd);
    expect(res1.valid).toBe(false);
    expect(formatXsdIssues(res1.issues).join("\n")).toContain("Reason");

    const badQuantity = built.xml.replace(/<Quantity>[^<]*<\/Quantity>/, "<Quantity>abc</Quantity>");
    const res2 = validateVorXmlAgainstXsd(badQuantity, xsd);
    expect(res2.valid).toBe(false);
    const text2 = formatXsdIssues(res2.issues).join("\n");
    expect(text2).toContain("Quantity");
    expect(text2).toContain("десятичное число");

    const badType = built.xml.replace("<Type>работа</Type>", "<Type>неизвестно</Type>");
    const res3 = validateVorXmlAgainstXsd(badType, xsd);
    expect(res3.valid).toBe(false);
    expect(formatXsdIssues(res3.issues).join("\n")).toContain("перечне допустимых");

    const badRootAttr = built.xml.replace(
      'xsi:noNamespaceSchemaLocation="QuantityTakeoff-3_01.xsd"',
      'xsi:noNamespaceSchemaLocation="Other.xsd"',
    );
    const res4 = validateVorXmlAgainstXsd(badRootAttr, xsd);
    expect(res4.valid).toBe(false);
    expect(formatXsdIssues(res4.issues).join("\n")).toContain("noNamespaceSchemaLocation");

    const malformed = validateXmlAgainstXsd("<Construction><Meta></Construction>", xsd);
    expect(malformed.valid).toBe(false);
    expect(malformed.issues[0]?.message ?? "").toContain("Ожидался закрывающий тег");
  });
});
