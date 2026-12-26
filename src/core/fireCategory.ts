/**
 * Категорирование помещений по пожарной опасности (фаза 11): упрощённая оценка
 * категории В1–В4 и Д по удельной пожарной нагрузке (СП 12.13130.2009).
 * Категории А и Б требуют расчёта избыточного давления взрыва — здесь только признак наличия.
 */

import { type CalcResult, type CalcStep, failure, success } from "./result";
import { formatRu } from "./units";

export type FireCategory = "А" | "Б" | "В1" | "В2" | "В3" | "В4" | "Д";

export interface FireLoadMaterial {
  name: string;
  massKg: number;
  /** Низшая теплота сгорания, МДж/кг. */
  heatOfCombustionMJkg: number;
}

export interface FireCategoryInput {
  roomAreaM2: number;
  materials: FireLoadMaterial[];
  /** Площадь размещения пожарной нагрузки, м² (по умолчанию — площадь помещения). */
  placementAreaM2?: number;
  hasFlammableGases?: boolean;
  hasFlammableLiquids?: boolean;
}

export interface FireCategoryResult {
  totalFireLoadMJ: number;
  roomAreaM2: number;
  placementAreaM2: number;
  specificLoadMJm2: number;
  category: FireCategory;
  categoryBasis: string;
  checks: { code: string; title: string; ok: boolean; message: string }[];
  steps: CalcStep[];
  warnings: string[];
}

export const FIRE_CATEGORY_LABELS: Record<FireCategory, string> = {
  А: "А — повышенная взрывопожароопасность",
  Б: "Б — взрывопожароопасность",
  В1: "В1 — пожароопасность (удельная нагрузка > 2200 МДж/м²)",
  В2: "В2 — пожароопасность (1401–2200 МДж/м²)",
  В3: "В3 — пожароопасность (181–1400 МДж/м²)",
  В4: "В4 — пожароопасность (1–180 МДж/м²)",
  Д: "Д — пониженная пожароопасность",
};

export function classifyBySpecificLoad(specificMJm2: number): FireCategory {
  if (!(specificMJm2 > 0)) return "Д";
  if (specificMJm2 > 2200) return "В1";
  if (specificMJm2 > 1400) return "В2";
  if (specificMJm2 > 180) return "В3";
  return "В4";
}

export function calcFireCategory(input: FireCategoryInput): CalcResult<FireCategoryResult> {
  const unit = "МДж/м²";
  if (!Number.isFinite(input.roomAreaM2) || input.roomAreaM2 <= 0) {
    return failure("BAD_AREA", "Площадь помещения должна быть положительным числом, м².", unit);
  }
  if (!Array.isArray(input.materials)) {
    return failure("BAD_MATERIALS", "Не задан перечень материалов пожарной нагрузки.", unit);
  }
  for (const m of input.materials) {
    if (!Number.isFinite(m.massKg) || m.massKg < 0) {
      return failure("BAD_MATERIAL", `Материал «${m.name}»: масса должна быть неотрицательной, кг.`, unit);
    }
    if (!Number.isFinite(m.heatOfCombustionMJkg) || m.heatOfCombustionMJkg < 0) {
      return failure("BAD_MATERIAL", `Материал «${m.name}»: теплота сгорания должна быть неотрицательной, МДж/кг.`, unit);
    }
  }
  const placementAreaM2 =
    input.placementAreaM2 !== undefined && input.placementAreaM2 > 0 ? input.placementAreaM2 : input.roomAreaM2;
  const totalFireLoadMJ = input.materials.reduce((s, m) => s + m.massKg * m.heatOfCombustionMJkg, 0);
  const specificLoadMJm2 = totalFireLoadMJ / placementAreaM2;

  let category: FireCategory;
  let categoryBasis: string;
  if (input.hasFlammableGases) {
    category = "А";
    categoryBasis = "В помещении обращаются горючие газы / ЛВЖ с температурой вспышки и т.п. — принята категория А условно; требуется расчёт избыточного давления взрыва по СП 12.13130.2009.";
  } else if (input.hasFlammableLiquids) {
    category = "Б";
    categoryBasis = "В помещении обращаются горючие пыли/ЛВЖ — принята категория Б условно; требуется расчёт избыточного давления взрыва по СП 12.13130.2009.";
  } else {
    category = classifyBySpecificLoad(specificLoadMJm2);
    categoryBasis =
      category === "Д"
        ? "Пожарная нагрузка отсутствует или негорючие материалы."
        : `Удельная пожарная нагрузка ${formatRu(specificLoadMJm2, 1)} МДж/м² относится к диапазону категории ${category} (СП 12.13130.2009 с изм. № 1, приложение Б, таблица Б.1).`;
  }

  const steps: CalcStep[] = [
    {
      formula: "Q_пож = Σ m_i · Q_н,i",
      substitution: input.materials.length > 0 ? input.materials.map((m) => `${formatRu(m.massKg, 1)} кг · ${formatRu(m.heatOfCombustionMJkg, 1)} МДж/кг`).join(" + ") : "нагрузка не задана",
      result: formatRu(totalFireLoadMJ, 1),
      unit: "МДж",
    },
    {
      formula: "g = Q_пож / F_разм",
      substitution: `${formatRu(totalFireLoadMJ, 1)} МДж / ${formatRu(placementAreaM2, 1)} м²`,
      result: formatRu(specificLoadMJm2, 1),
      unit: "МДж/м²",
    },
    {
      formula: "Категория В1–В4 по удельной нагрузке: >2200 / 1401–2200 / 181–1400 / 1–180 МДж/м²",
      substitution: `g = ${formatRu(specificLoadMJm2, 1)} МДж/м²`,
      result: category,
      unit: "",
    },
  ];

  const warnings = [
    "Упрощённая оценка категории по удельной пожарной нагрузке (СП 12.13130.2009 с изм. № 1, приложение Б, таблица Б.1); условие п. Б.5 (Q ≥ 0,64·g_т·H²), способ размещения нагрузки (п. Б.2) и категории А/Б (приложение А) требуют полного расчёта.",
  ];
  const checks = [
    {
      code: "PLACEMENT",
      title: "Площадь размещения нагрузки",
      ok: placementAreaM2 > 0,
      message: `Расчётная площадь размещения ${formatRu(placementAreaM2, 1)} м² (площадь помещения ${formatRu(input.roomAreaM2, 1)} м²).`,
    },
    {
      code: "CATEGORY",
      title: "Категория помещения",
      ok: true,
      message: categoryBasis,
    },
  ];

  return success(
    {
      totalFireLoadMJ,
      roomAreaM2: input.roomAreaM2,
      placementAreaM2,
      specificLoadMJm2,
      category,
      categoryBasis,
      checks,
      steps,
      warnings,
    },
    unit,
    steps,
    {
      refs: [
        {
          document: "СП 12.13130.2009",
          edition: "2009, изм. 1",
          clause: "приложение Б, таблица Б.1; п. Б.2",
          status: "verified",
        },
      ],
      warnings: warnings.map((message, i) => ({ code: `FIRE_WARN_${i + 1}`, message })),
    },
  );
}
