/**
 * Экспорт сравнения ревизий в PDF A4 офлайн: использует ту же вёрстку,
 * шрифт, колонтитулы и нумерацию страниц, что и отчёт по проекту.
 */

import { buildRevisionCompareModel, type RevisionCompareInput } from "../domain/revisionCompare";
import { buildReportModelPdf, type ReportPdfOptions, type ReportPdfStamp } from "./reportPdf";

function compareSlug(projectName: string): string {
  return (
    projectName
      .trim()
      .replace(/[\\/:*?"<>|\s]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "project"
  );
}

export function revisionComparePdfFileName(projectName: string): string {
  return `ov-proekt-${compareSlug(projectName)}-revision-compare.pdf`;
}

export async function buildRevisionComparePdf(
  input: RevisionCompareInput,
  opts: ReportPdfOptions = {},
): Promise<Uint8Array> {
  const model = buildRevisionCompareModel(input);
  const stamp: ReportPdfStamp = {
    organization: input.organization || "ОВ-Проект",
    objectName: input.objectName || input.projectName,
    docCode: input.docCode || "—",
    stage: input.stage || "—",
    sheet: input.sheet || "—",
    totalSheets: input.totalSheets || "—",
  };
  return buildReportModelPdf(model, {
    ...opts,
    headerLeft: "ОВ-Проект · Сравнение ревизий",
    stamp,
  });
}
