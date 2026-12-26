import { describe, it, expect } from "vitest";
import { NORM_REGISTRY, findNormDocument, registryCoverage } from "./registry";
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

    const climate = report.groups.find((g) => g.id === "climate")!;
    expect(climate.verified).toBeGreaterThanOrEqual(21);
    expect(climate.items.find((i) => i.name.includes("Москва"))?.status).toBe("verified");
    expect(climate.items.find((i) => i.name.includes("Красноярск"))?.status).toBe("needs_check");
    expect(report.groups.find((g) => g.id === "hydraulics")).toBeDefined();
    const lines = verificationReportLines(report);
    expect(lines[0]).toContain("Верификация нормативных значений");
    expect(lines.join("\n")).toContain("СП 131.13330.2025");
    expect(lines.join("\n")).toContain("2026-12-26");
  });
});
