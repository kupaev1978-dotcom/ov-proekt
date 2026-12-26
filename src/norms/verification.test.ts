import { describe, it, expect } from "vitest";
import { NORM_REGISTRY, findNormDocument, registryCoverage } from "./registry";
import { CLIMATE_CITIES, CLIMATE_REGIONS } from "./climate";
import { buildVerificationReport, VERIFICATION_BENCHMARKS, verificationPercent, verificationReportLines } from "./verification";

describe("реестр нормативов и отчёт о верификации", () => {
  it("реестр не содержит дублей и каждая запись заполнена", () => {
    const ids = NORM_REGISTRY.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of NORM_REGISTRY) {
      expect(d.title.length).toBeGreaterThan(3);
      expect(d.scope.length).toBeGreaterThan(3);
      if (d.status === "verified") {
        expect(d.verifiedScope).toBeTruthy();
        expect(d.source).toBeTruthy();
        expect(d.verifiedAt).toBeTruthy();
      }
    }
    expect(findNormDocument("SP 51.13330.2011")?.status).toBe("verified");
    for (const id of [
      "SP 7.13130.2013",
      "SP 271.1325800.2016",
      "SP 59.13330.2020",
      "SP 1.13130.2020",
      "SP 113.13330.2023",
      "SP 12.13130.2009",
      "SP 484.1311500.2020",
      "SP 486.1311500.2020",
      "SP 52.13330.2016",
      "GOST R 53300-2009",
      "GOST R 53302-2009",
      "GOST 12.1.004-91",
      "MD 137-13",
      "MCHS 1140-2022",
      "GOST R 57327-2016",
    ]) {
      const doc = findNormDocument(id);
      expect(doc?.status).toBe("verified");
      expect(doc?.edition.length).toBeGreaterThan(3);
    }
    expect(findNormDocument("SP 7.13130.2013")?.edition).toContain("№ 1–3");
    expect(findNormDocument("SP 59.13330.2020")?.edition).toContain("№ 1–4");
    expect(findNormDocument("SP 1.13130.2020")?.edition).toContain("№ 1–3");
    expect(findNormDocument("SP 113.13330.2023")?.edition).toContain("№ 1–4");
    expect(findNormDocument("SP 12.13130.2009")?.edition).toContain("№ 1");
    expect(findNormDocument("MD 137-13")?.verifiedScope).toContain("формулы (3)");
    expect(findNormDocument("MCHS 1140-2022")?.verifiedScope).toContain("таблица П2.5");
    expect(findNormDocument("GOST R 57327-2016")?.verifiedScope).toContain("п. 5.8");
    expect(findNormDocument("SP 271.1325800.2016")?.verifiedScope).toContain("таблица 7.1");
    expect(findNormDocument("SP 1.13130.2020")?.verifiedScope).toContain("9.2.5");
    expect(findNormDocument("SP 131.13330.2025")?.status).toBe("verified");
    expect(findNormDocument("SP 50.13330.2024")?.status).toBe("verified");
    expect(findNormDocument("SP 131.13330.2020")?.replacedBy).toBe("SP 131.13330.2025");
    expect(findNormDocument("SP 50.13330.2012")?.replacedBy).toBe("SP 50.13330.2024");
    expect(findNormDocument("SP 124.13330.2012")).toBeDefined();
    expect(findNormDocument("SP 84.13330.2016")).toBeUndefined();
    const cov = registryCoverage();
    expect(cov.total).toBe(NORM_REGISTRY.length);
    expect(cov.verified + cov.needsCheck).toBe(cov.total);
  });

  it("отчёт о верификации собирает все группы и помечает проверенные значения", () => {
    const report = buildVerificationReport();
    expect(report.groups.length).toBeGreaterThanOrEqual(11);
    expect(report.summary.total).toBeGreaterThan(100);
    expect(report.summary.verified).toBeGreaterThan(0);
    expect(report.summary.verified + report.summary.needsCheck).toBe(report.summary.total);
    expect(report.benchmarks).toHaveLength(VERIFICATION_BENCHMARKS.length);
    expect(report.benchmarks.length).toBeGreaterThanOrEqual(10);

    const ids = report.groups.flatMap((g) => g.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of report.groups) {
      expect(g.verified + g.needsCheck).toBe(g.items.length);
      for (const item of g.items) {
        expect(item.document.length).toBeGreaterThan(2);
        expect(item.source.length).toBeGreaterThan(2);
        expect(item.date.length).toBeGreaterThan(3);
        if (item.status === "verified") {
          expect(item.source.length).toBeGreaterThan(10);
          expect(item.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
      }
    }
    expect(verificationPercent(report)).toBeGreaterThanOrEqual(0);
    expect(verificationPercent(report)).toBeLessThanOrEqual(100);

    const acoustics = report.groups.find((g) => g.id === "acoustics")!;
    expect(acoustics.verified).toBeGreaterThan(0);
    const office = acoustics.items.find((i) => i.name.includes("Офисы"));
    expect(office?.status).toBe("verified");
    expect(office?.valueSummary).toContain("50 дБА");
    expect(acoustics.items.find((i) => i.name.includes("таблица 5.1 СП 271"))?.status).toBe("verified");
    const attenuation = acoustics.items.find((i) => i.name.includes("Естественное затухание"));
    expect(attenuation?.status).toBe("verified");
    expect(attenuation?.valueSummary).toContain("0,3");
    expect(acoustics.items.find((i) => i.name.includes("Форма октавного спектра вентилятора"))?.status).toBe("needs_check");
    expect(acoustics.items.find((i) => i.name.includes("Распределение снижения шумоглушителя"))?.status).toBe("needs_check");

    const smoke = report.groups.find((g) => g.id === "smoke")!;
    expect(smoke.verified).toBeGreaterThanOrEqual(8);
    expect(smoke.items.find((i) => i.name.includes("Площадь помещения на одно дымоприёмное устройство"))?.status).toBe("verified");
    expect(smoke.items.find((i) => i.name.includes("Отрицательный дисбаланс"))?.valueSummary).toContain("30 %");
    expect(smoke.items.find((i) => i.name.includes("Отрицательный дисбаланс"))?.valueSummary).toContain("150 Па");
    expect(smoke.items.find((i) => i.name.includes("Исполнения вентиляторов"))?.status).toBe("verified");
    expect(smoke.items.find((i) => i.name.includes("Мощность тепловыделения очага пожара"))?.status).toBe("verified");
    expect(smoke.items.find((i) => i.name.includes("Конвективная колонка"))?.status).toBe("verified");
    expect(smoke.items.find((i) => i.name.includes("Коридорная формула"))?.status).toBe("verified");
    expect(smoke.items.find((i) => i.name.includes("Параметры пожарной нагрузки"))?.valueSummary).toContain("13,8");
    expect(smoke.items.find((i) => i.name.includes("Температура дымового слоя — упрощённый"))?.status).toBe("needs_check");
    expect(smoke.items.find((i) => i.name.includes("Сопротивление дымогазопроницанию"))?.status).toBe("verified");

    const press = report.groups.find((g) => g.id === "pressurization")!;
    expect(press.verified).toBeGreaterThanOrEqual(5);
    expect(press.items.find((i) => i.name.includes("Нормативный диапазон"))?.status).toBe("verified");
    expect(press.items.find((i) => i.name.includes("Нормативный диапазон"))?.valueSummary).toContain("20…150 Па");
    expect(press.items.find((i) => i.name.includes("Минимальная скорость"))?.status).toBe("verified");
    expect(press.items.find((i) => i.name.includes("Предельное усилие открывания двери для МГН"))?.status).toBe("verified");
    const fireDoor = press.items.find((i) => i.name.includes("металлической противопожарной двери"));
    expect(fireDoor?.status).toBe("verified");
    expect(fireDoor?.valueSummary).toContain("100 Н");
    const ordinaryDoor = press.items.find((i) => i.name.includes("обычные двери"));
    expect(ordinaryDoor?.status).toBe("needs_check");
    expect(ordinaryDoor?.valueSummary).toContain("100 Н");
    const mgnArea = press.items.find((i) => i.name.includes("Зона безопасности МГН — площадь по проекциям"));
    expect(mgnArea?.status).toBe("verified");
    expect(mgnArea?.valueSummary).toContain("0,96");
    expect(press.items.find((i) => i.name.includes("Пожаробезопасные зоны"))?.status).toBe("verified");
    expect(press.items.find((i) => i.name.includes("Компенсирующая подача"))?.status).toBe("verified");

    const fire = report.groups.find((g) => g.id === "fireSpecial")!;
    expect(fire).toBeDefined();
    expect(fire.verified).toBeGreaterThanOrEqual(8);
    expect(fire.items.find((i) => i.name.includes("Категория помещения"))?.status).toBe("verified");
    expect(fire.items.find((i) => i.name.includes("Стоянки автомобилей — вентиляция"))?.status).toBe("verified");
    expect(fire.items.find((i) => i.name.includes("ГОСТ") || i.name.includes("Приёмо-сдаточные"))?.status).toBe("verified");

    const climate = report.groups.find((g) => g.id === "climate")!;
    expect(climate.items).toHaveLength(551);
    expect(climate.verified).toBeGreaterThanOrEqual(546);
    expect(climate.items.find((i) => i.name.includes("Москва"))?.status).toBe("verified");
    expect(climate.items.find((i) => i.name.includes("Красноярск"))?.status).toBe("verified");
    expect(climate.items.find((i) => i.name.includes("Мариуполь"))?.status).toBe("needs_check");
    expect(climate.items.find((i) => i.name.includes("Биробиджан"))?.status).toBe("needs_check");
    expect(report.groups.find((g) => g.id === "hydraulics")).toBeDefined();
    const lines = verificationReportLines(report);
    expect(lines[0]).toContain("Верификация нормативных значений");
    expect(lines.join("\n")).toContain("СП 131.13330.2025");
    expect(lines.join("\n")).toContain("2026-12-26");
    expect(lines.join("\n")).toContain("проверено: 551 позиций");
    expect(lines.join("\n")).toContain("требуют сверки: Мариуполь");
  });

  it("справочник климата содержит 551 пункт таблиц 5.1 и 6.1 СП 131.13330.2025", () => {
    expect(CLIMATE_CITIES).toHaveLength(551);
    expect(new Set(CLIMATE_CITIES.map((c) => c.city)).size).toBe(551);
    expect(CLIMATE_REGIONS.length).toBeGreaterThan(50);
    for (const c of CLIMATE_CITIES) {
      expect(c.region).toBeTruthy();
      expect(Number.isFinite(c.cold.tC)).toBe(true);
      expect(Number.isFinite(c.cold.hKJkg)).toBe(true);
      expect(Number.isFinite(c.warm.tC)).toBe(true);
      expect(Number.isFinite(c.warm.hKJkg)).toBe(true);
      expect(Number.isFinite(c.pressurePa)).toBe(true);
      expect(c.cold.windMs).toBeGreaterThanOrEqual(1);
      expect(c.warm.windMs).toBeGreaterThanOrEqual(1);
    }
    const needsCheck = CLIMATE_CITIES.filter((c) => c.status === "needs_check")
      .map((c) => c.city)
      .sort();
    expect(needsCheck).toEqual(["Аскания-Нова", "Биробиджан", "Запорожье", "Мариуполь", "Облучье"].sort());
    for (const c of CLIMATE_CITIES.filter((x) => x.status === "needs_check")) {
      expect(c.comment).toBeTruthy();
    }
    const moscow = CLIMATE_CITIES.find((c) => c.city === "Москва")!;
    expect(moscow.cold.tC).toBe(-23);
    expect(moscow.warm.tC).toBe(23);
    expect(moscow.pressurePa).toBe(99700);
    expect(moscow.status).toBe("verified");
    expect(CLIMATE_CITIES.find((c) => c.city === "Сургут")!.cold.windMs).toBe(4.5);
    expect(CLIMATE_CITIES.find((c) => c.city === "Якутск")!.warm.windMs).toBe(2.5);
    expect(CLIMATE_CITIES.find((c) => c.city === "Красноярск")!.status).toBe("verified");
    expect(CLIMATE_CITIES.find((c) => c.city === "Октябрьское (ХМАО — Югра)")).toBeDefined();
    expect(CLIMATE_CITIES.find((c) => c.city === "Октябрьское (Челябинская область)")).toBeDefined();
  });
});
