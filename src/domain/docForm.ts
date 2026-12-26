/**
 * Оформление проектной документации (фаза 11): титул, штамп, подписи и формы спецификации/ВОР.
 * Хранится в проекте (ProjectRow.docForm).
 */

import type { ProjectRow } from "../db/db";

export interface DocSignatory {
  role: string;
  name: string;
  /** Должность (используется в XML-выгрузке ВОР: Composer/Verifier). */
  position?: string;
}

export type VorAccessLevel = "общедоступная информация" | "для служебного пользования" | "коммерческая тайна";

export const VOR_ACCESS_LEVELS: VorAccessLevel[] = [
  "общедоступная информация",
  "для служебного пользования",
  "коммерческая тайна",
];

export interface ProjectDocForm {
  organization?: string;
  docCode?: string;
  stage?: string;
  sheet?: string;
  totalSheets?: string;
  objectName?: string;
  specFormName?: string;
  vorFormName?: string;
  /** Реквизиты XML-выгрузки ВОР (схемы QuantityTakeoff-3_01 и QuantityTakeoff-5_01). */
  vorConstructionSite?: string;
  vorReason?: string;
  vorBaseFile?: string;
  vorBaseFileMd5?: string;
  vorBasePages?: string;
  vorAccessLevel?: VorAccessLevel | "";
  /** Пользовательские заголовки колонок спецификации (7 колонок) и ВОР (4 колонки). */
  specHeaders?: string[];
  vorHeaders?: string[];
  signatories?: DocSignatory[];
}

export const DEFAULT_SPEC_HEADERS = ["Поз.", "Наименование", "Марка, модель", "Ед. изм.", "Кол-во", "Масса, кг", "Примечание"];
export const DEFAULT_VOR_HEADERS = ["Наименование работ", "Ед. изм.", "Кол-во", "Примечание"];

export const DEFAULT_SIGNATORIES: DocSignatory[] = [
  { role: "Разработал", name: "" },
  { role: "Проверил", name: "" },
];

export function resolveDocForm(project: Pick<ProjectRow, "name" | "customer" | "executor" | "docForm">): Required<
  Pick<
    ProjectDocForm,
    | "organization"
    | "docCode"
    | "stage"
    | "sheet"
    | "totalSheets"
    | "objectName"
    | "specFormName"
    | "vorFormName"
    | "vorConstructionSite"
    | "vorReason"
    | "vorBaseFile"
    | "vorBaseFileMd5"
    | "vorBasePages"
    | "vorAccessLevel"
    | "specHeaders"
    | "vorHeaders"
    | "signatories"
  >
> {
  const f = project.docForm ?? {};
  return {
    organization: f.organization ?? project.executor ?? "",
    docCode: f.docCode ?? "",
    stage: f.stage ?? "П",
    sheet: f.sheet ?? "1",
    totalSheets: f.totalSheets ?? "",
    objectName: f.objectName ?? project.name,
    specFormName: f.specFormName ?? "Спецификация оборудования",
    vorFormName: f.vorFormName ?? "Ведомость объёмов работ",
    vorConstructionSite: f.vorConstructionSite ?? "",
    vorReason: f.vorReason ?? "",
    vorBaseFile: f.vorBaseFile ?? "",
    vorBaseFileMd5: f.vorBaseFileMd5 ?? "",
    vorBasePages: f.vorBasePages ?? "",
    vorAccessLevel: f.vorAccessLevel ?? "",
    specHeaders:
      f.specHeaders && f.specHeaders.length === DEFAULT_SPEC_HEADERS.length ? f.specHeaders : DEFAULT_SPEC_HEADERS,
    vorHeaders: f.vorHeaders && f.vorHeaders.length === DEFAULT_VOR_HEADERS.length ? f.vorHeaders : DEFAULT_VOR_HEADERS,
    signatories: f.signatories && f.signatories.length > 0 ? f.signatories : DEFAULT_SIGNATORIES,
  };
}
