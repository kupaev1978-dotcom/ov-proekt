import { describe, it, expect } from "vitest";
import type { DuctNetworkRow, SelectionRow } from "../db/db";
import { generateNetworkFromSystem } from "./ductNetwork";
import { makeTestProjectData } from "./testFixture";
import type { ProjectData } from "./projectService";
import { buildSpecification } from "./specification";
import { loadTestVorSchemaBundle, loadTestVorSchemaText } from "../io/testVorXsd";
import { resolveVorSchemaVersion } from "../io/vorXsd";
import { md5Text } from "../io/md5";
import { formatXsdIssues, validateXmlAgainstXsd } from "../io/xsd";
import {
  VOR_XML_SCHEMA_INFO,
  buildVorXmlDocument,
  defaultVorXmlInput,
  parseVorPageNumbers,
  prepareVorXmlExport,
  splitFio,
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
    expect(validateVorXmlInput(data, input, { version: "3.01" })).toEqual([]);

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
    const errors = validateVorXmlInput(data, input, { version: "3.01" });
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
    const emptyErrors = validateVorXmlInput(empty, defaultVorXmlInput(empty), { version: "3.01" });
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

describe("схема ВОР 5.01, MD5 и автопереключение версий", () => {
  it("считает MD5 по RFC 1321 и разбивает ФИО", () => {
    expect(md5Text("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5Text("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(md5Text("message digest")).toBe("f96b697d7cb7938d525a2f31aaf161d0");
    expect(splitFio("Иванов Иван Иванович")).toEqual({
      surname: "Иванов",
      name: "Иван",
      patronymic: "Иванович",
    });
    expect(splitFio("  Петров   П.П. ")).toEqual({ surname: "Петров", name: "П.П." });
    expect(splitFio("Иванов")).toBeNull();
    expect(splitFio("   ")).toBeNull();
  });

  it("автоматически выбирает 3.01 до 23.03.2027 и 5.01 с 23.03.2027", () => {
    expect(resolveVorSchemaVersion(new Date(2027, 2, 22, 23, 59, 59))).toBe("3.01");
    expect(resolveVorSchemaVersion(new Date(2027, 2, 23, 0, 0, 0))).toBe("5.01");
    expect(VOR_XML_SCHEMA_INFO.switchDateIso).toBe("2027-03-23");
    expect(VOR_XML_SCHEMA_INFO.version501).toBe("5.01");
    const bundle501 = loadTestVorSchemaBundle("5.01");
    expect(bundle501.texts.length).toBe(5);
    expect(bundle501.texts[0]).toContain('version="5.01"');
    expect(bundle501.texts[0]).toContain("QuantityTakeoff-5_01");
  });

  it("формирует XSD-валидный файл .gge по схеме 5.01", () => {
    const data = makeDemoVorData();
    const spec = buildSpecification(data);
    const beforeSwitch = new Date(2027, 2, 22, 12, 0, 0);
    const afterSwitch = new Date(2027, 2, 23, 12, 0, 0);
    const documentGuid = "12345678-1234-4123-8123-123456789abc";
    const input: VorXmlInput = {
      ...defaultVorXmlInput(data),
      composer: { name: "Иванов Иван Иванович", position: "Инженер-проектировщик" },
      verifier: { name: "Петров П.П.", position: "Главный инженер проекта" },
      baseFileMd5: "900150983cd24fb0d6963f7d28e17f72",
    };
    expect(validateVorXmlInput(data, input, { version: "5.01" })).toEqual([]);

    const before = buildVorXmlDocument(data, input, { now: beforeSwitch });
    expect(before.version).toBe("3.01");
    expect(before.xml).toContain("<Version>3.01</Version>");

    const after = buildVorXmlDocument(data, input, { now: afterSwitch, documentGuid });
    expect(after.version).toBe("5.01");
    expect(after.xml).toContain("<bd:documentGUID>" + documentGuid + "</bd:documentGUID>");
    expect(after.xml).toContain('<qt:quantityTakeoff xmlns:qt="http://qt/QuantityTakeoff.xsd"');
    expect(after.xml).toContain('xmlns:bd="http://types/BaseDocument.xsd"');
    expect(after.xml).toContain('xmlns:dt="http://types/DomainTypes.xsd"');
    expect(after.xml).toContain('xmlns:ct="http://types/CommonTypes.xsd"');
    expect(after.xml).toContain('xmlns:bt="http://types/BaseTypes.xsd"');
    expect(after.xml).toContain('xsi:schemaLocation="http://qt/QuantityTakeoff.xsd QuantityTakeoff-5_01.xsd');
    expect(after.xml).toContain("<ct:name>ОВ-Проект</ct:name>");
    expect(after.xml).toContain("<ct:type>Ведомость объемов работ</ct:type>");
    expect(after.xml).toContain("<ct:version>5.01</ct:version>");
    expect(after.xml).toContain("<bd:accessLevelCode>общедоступная информация</bd:accessLevelCode>");
    expect(after.xml).toContain("<bd:constructionName>ЖК «Тестовый», корпус 1</bd:constructionName>");
    expect(after.xml).toContain("<bd:objectName>ЖК «Тестовый»</bd:objectName>");
    expect(after.xml).toContain("<bd:documentNumber>ОВ-01-2026</bd:documentNumber>");
    expect(after.xml).toMatch(/<bd:reason>[^<]+<\/bd:reason>/);
    expect(after.xml).toContain("<bd:documentDate>2027-03-23</bd:documentDate>");
    expect(after.xml).toMatch(/<bd:exportDateTime>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z<\/bd:exportDateTime>/);
    expect(after.xml).toContain("<ct:surname>Иванов</ct:surname>");
    expect(after.xml).toContain("<ct:name>Иван</ct:name>");
    expect(after.xml).toContain("<ct:patronymic>Иванович</ct:patronymic>");
    expect(after.xml).toContain("<ct:position>Инженер-проектировщик</ct:position>");
    expect(after.xml).toContain("<ct:surname>Петров</ct:surname>");
    expect(after.xml).toContain("<ct:name>П.П.</ct:name>");
    expect(after.xml).toContain("<ct:position>Главный инженер проекта</ct:position>");
    expect(after.xml).toContain("<bd:fileInternalID>1</bd:fileInternalID>");
    expect(after.xml).toContain("<bd:fileName>OV-01-2026-report.pdf</bd:fileName>");
    expect(after.xml).toContain("<bd:fileCheckSum>900150983cd24fb0d6963f7d28e17f72</bd:fileCheckSum>");
    expect(after.xml).toContain('<bd:section sectionNum="1">');
    expect(after.xml).toContain("<dt:sectionName>Ведомость объёмов работ</dt:sectionName>");
    expect(after.xml).toContain('<dt:work num="1" type="работа">');
    expect(after.xml).toContain("<dt:unit>шт</dt:unit>");
    expect(after.xml).toContain("<dt:quantityFormula>");
    expect(after.xml).toContain("<dt:documentationList>");
    expect(after.xml).toContain("<dt:documentReference>");
    expect(after.xml).toContain("<ct:linkPDF>");
    expect(after.xml).toContain("<ct:pageNumbers>1 2</ct:pageNumbers>");
    expect(after.xml).toContain("<ct:pageDescription>");
    expect(after.xml.split("<dt:work ").length - 1).toBe(spec.vor.length);

    const bundle501 = loadTestVorSchemaBundle("5.01");
    const direct = validateVorXmlAgainstXsd(after.xml, bundle501);
    expect(direct.valid).toBe(true);
    expect(direct.issues).toEqual([]);
    expect(direct.schemaVersion).toBe("5.01");

    const outcome = prepareVorXmlExport(data, input, bundle501, { now: afterSwitch, documentGuid });
    expect(outcome.ok).toBe(true);
    expect(outcome.errors).toEqual([]);
    expect(outcome.validation?.valid).toBe(true);
    expect(outcome.validation?.schemaVersion).toBe("5.01");
    expect(outcome.result?.version).toBe("5.01");
  });

  it("проверяет требования 5.01 и отклоняет нарушения XSD", () => {
    const data = makeDemoVorData();
    const baseInput: VorXmlInput = {
      ...defaultVorXmlInput(data),
      composer: { name: "Иванов Иван Иванович", position: "Инженер-проектировщик" },
      verifier: { name: "Петров П.П.", position: "Главный инженер проекта" },
      baseFileMd5: "900150983cd24fb0d6963f7d28e17f72",
    };
    const md5Errors = validateVorXmlInput(data, { ...baseInput, baseFileMd5: "12345" }, { version: "5.01" });
    expect(md5Errors.join("\n")).toContain("MD5");
    const fioErrors = validateVorXmlInput(
      data,
      {
        ...baseInput,
        composer: { name: "Иванов", position: "Инженер" },
        verifier: { name: "Петров", position: "ГИП" },
      },
      { version: "5.01" },
    );
    expect(fioErrors.join("\n")).toContain("не менее двух слов");
    const outcome = prepareVorXmlExport(data, { ...baseInput, baseFileMd5: "" }, loadTestVorSchemaBundle("5.01"));
    expect(outcome.ok).toBe(false);
    expect(outcome.errors.join("\n")).toContain("MD5");

    const bundle501 = loadTestVorSchemaBundle("5.01");
    const xml = buildVorXmlDocument(data, baseInput, {
      now: new Date(2027, 2, 23, 12, 0, 0),
      version: "5.01",
      documentGuid: "12345678-1234-4123-8123-123456789abc",
    }).xml;

    const badChecksum = validateVorXmlAgainstXsd(
      xml.replace("<bd:fileCheckSum>900150983cd24fb0d6963f7d28e17f72</bd:fileCheckSum>", "<bd:fileCheckSum>xyz</bd:fileCheckSum>"),
      bundle501,
    );
    expect(badChecksum.valid).toBe(false);
    expect(formatXsdIssues(badChecksum.issues).join("\n")).toContain("fileCheckSum");

    const missingNum = validateVorXmlAgainstXsd(xml.replace('<dt:work num="1" type="работа">', '<dt:work type="работа">'), bundle501);
    expect(missingNum.valid).toBe(false);
    expect(formatXsdIssues(missingNum.issues).join("\n")).toContain("num");

    const badType = validateVorXmlAgainstXsd(xml.replace('type="работа"', 'type="неизвестно"'), bundle501);
    expect(badType.valid).toBe(false);
    expect(formatXsdIssues(badType.issues).join("\n")).toContain("перечне допустимых");

    const missingDocs = validateVorXmlAgainstXsd(
      xml.replace(/<dt:documentationList>[\s\S]*?<\/dt:documentationList>/, ""),
      bundle501,
    );
    expect(missingDocs.valid).toBe(false);
    expect(formatXsdIssues(missingDocs.issues).join("\n")).toContain("documentationList");
  });
});
