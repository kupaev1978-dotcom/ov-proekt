/**
 * Проверка комплектности выпуска проекта (фаза 11): обязательные и рекомендуемые разделы,
 * наличие ошибок и незакрытых предупреждений. Результат — список проверок и итоговый статус.
 */

import { parseAcousticsCalc } from "./acousticsData";
import { parseHydraulicsCalc } from "./hydraulicsData";
import type { ProjectData } from "./projectService";
import { buildSpecification } from "./specification";
import { verifyDocumentForm } from "./releaseCheckHelpers";

export interface ReleaseCheckItem {
  id: string;
  title: string;
  status: "ok" | "warn" | "fail";
  message: string;
}

export interface ReleaseCheckResult {
  items: ReleaseCheckItem[];
  okCount: number;
  warnCount: number;
  failCount: number;
  ready: boolean;
}

export function buildReleaseCheck(data: ProjectData): ReleaseCheckResult {
  const items: ReleaseCheckItem[] = [];
  const add = (id: string, title: string, status: "ok" | "warn" | "fail", message: string) => {
    items.push({ id, title, status, message });
  };

  add(
    "rooms",
    "Помещения",
    data.rooms.length > 0 ? "ok" : "fail",
    data.rooms.length > 0 ? `Задано помещений: ${data.rooms.length}.` : "Помещения не заданы.",
  );
  add(
    "air",
    "Воздухообмен",
    data.summary.errorCount === 0 ? (data.summary.warningCount > 0 ? "warn" : "ok") : "fail",
    data.summary.errorCount > 0
      ? `Ошибок расчёта: ${data.summary.errorCount}; предупреждений: ${data.summary.warningCount}.`
      : `Расчёт выполнен; предупреждений: ${data.summary.warningCount}.`,
  );
  const networksWithSections = data.networks.filter((n) => n.sections.length > 0);
  add(
    "networks",
    "Сети воздуховодов",
    networksWithSections.length > 0 ? "ok" : "warn",
    networksWithSections.length > 0 ? `Сетей: ${networksWithSections.length}.` : "Сети воздуховодов не созданы.",
  );
  add(
    "equipment",
    "Подбор оборудования",
    data.selections.length > 0 ? "ok" : "warn",
    data.selections.length > 0 ? `Сохранённых подборов: ${data.selections.length}.` : "Подборы оборудования не сохранены.",
  );
  add(
    "smoke",
    "Дымоудаление",
    data.smokeCalcs.length > 0 ? "ok" : "warn",
    data.smokeCalcs.length > 0 ? `Расчётов: ${data.smokeCalcs.length}.` : "Расчёты дымоудаления не выполнялись.",
  );
  add(
    "press",
    "Подпор воздуха и МГН",
    data.pressCalcs.length > 0 ? "ok" : "warn",
    data.pressCalcs.length > 0 ? `Расчётов: ${data.pressCalcs.length}.` : "Расчёты подпора не выполнялись.",
  );
  add(
    "acoustics",
    "Акустика",
    data.acousticsCalcs.length > 0 ? "ok" : "warn",
    data.acousticsCalcs.length > 0
      ? `Расчётов: ${data.acousticsCalcs.length}; замечаний: ${data.acousticsCalcs.filter((r) => { const p = parseAcousticsCalc(r); return p ? !p.result.checks.every((c) => c.ok) : false; }).length}.`
      : "Акустические расчёты не выполнялись.",
  );
  add(
    "natural",
    "Естественная вентиляция",
    data.naturalCalcs.length > 0 ? "ok" : "warn",
    data.naturalCalcs.length > 0
      ? `Проверок: ${data.naturalCalcs.length}.`
      : "Проверки естественной вентиляции не выполнялись.",
  );
  add(
    "hydraulics",
    "Гидравлика",
    data.hydraulicsCalcs.length > 0 ? "ok" : "warn",
    data.hydraulicsCalcs.length > 0
      ? `Расчётов: ${data.hydraulicsCalcs.length}; с подобранным насосом: ${data.hydraulicsCalcs.filter((r) => parseHydraulicsCalc(r)?.selectedPump).length}.`
      : "Гидравлические расчёты не выполнялись.",
  );
  const spec = buildSpecification(data);
  add(
    "spec",
    "Спецификация и ВОР",
    spec.items.length > 0 ? "ok" : "warn",
    spec.items.length > 0 ? `Позиций спецификации: ${spec.items.length}; строк ВОР: ${spec.vor.length}.` : "Спецификация пуста.",
  );
  const docForm = verifyDocumentForm(data);
  add("docform", "Оформление документации", docForm.status, docForm.message);
  add(
    "norms",
    "Верификация нормативов",
    "warn",
    "Справочные значения имеют статус «требует сверки» — проверьте отчёт о верификации (вкладка «Нормативы») перед выпуском.",
  );

  const okCount = items.filter((i) => i.status === "ok").length;
  const warnCount = items.filter((i) => i.status === "warn").length;
  const failCount = items.filter((i) => i.status === "fail").length;
  return { items, okCount, warnCount, failCount, ready: failCount === 0 };
}
