import type { NormativeValue } from "../core/normative";
import type { RoomPurpose } from "../db/db";

/**
 * Минимальный справочник назначений помещений (фаза 1).
 * ВСЕ значения имеют статус "needs_check": они носят справочный характер
 * и подлежат сверке с актуальной редакцией СП 60.13330.2020 / СанПиН.
 * Это явно выводится в интерфейсе и в разделе допущений отчёта.
 */

export interface PurposeNorm {
  code: RoomPurpose;
  label: string;
  /** Кратность притока, 1/ч. */
  airChangesSupply?: NormativeValue<number>;
  /** Кратность вытяжки, 1/ч. */
  airChangesExhaust?: NormativeValue<number>;
  /** Санитарная норма на человека, м³/(ч·чел). */
  normPerPersonM3h?: NormativeValue<number>;
  /** Удельная норма на площадь, м³/(ч·м²). */
  normPerAreaM3h?: NormativeValue<number>;
  /**
   * Учитывать ли теплоизбытки и влагопоступления как обоснование приточного
   * воздухообмена. Для помещений с вытяжкой над источниками (кухня, санузел)
   * и помещений без притока — false. По умолчанию true.
   */
  useHeatGains?: boolean;
}

const SOURCE =
  "СП 60.13330.2020 (с изм. 1–3), п. 7.4.1: расход воздуха определяется расчётом по приложению Д, определение по кратности не допускается, кроме обоснованных случаев; значения кратностей в справочнике — демонстрационные допущения и требуют сверки";
const DATE = "2026-12-26";

function nv(value: number, unit: string): NormativeValue<number> {
  return {
    value,
    unit,
    document: "СП 60.13330.2020 (с изм. 1–3)",
    edition: "2020, изм. 1–3",
    clause: "п. 7.4.1 (расчёт по прил. Д); кратность — допущение",
    status: "needs_check",
    source: SOURCE,
    date: DATE,
    comment: "Кратность или удельная норма принята для демонстрации сценария; СП 60 не устанавливает табличного значения для данного назначения — требуется сверка с проектом и приложением Д.",
  };
}

export const PURPOSE_NORMS: PurposeNorm[] = [
  {
    code: "living",
    label: "Жилая комната",
    airChangesSupply: nv(1, "1/ч"),
    airChangesExhaust: nv(1, "1/ч"),
    normPerAreaM3h: nv(3, "м³/(ч·м²)"),
  },
  {
    code: "bedroom",
    label: "Спальня",
    airChangesSupply: nv(1, "1/ч"),
    airChangesExhaust: nv(1, "1/ч"),
    normPerPersonM3h: nv(30, "м³/(ч·чел)"),
  },
  {
    code: "kitchen",
    label: "Кухня",
    airChangesSupply: nv(1, "1/ч"),
    airChangesExhaust: nv(6, "1/ч"),
    useHeatGains: false,
  },
  {
    code: "bathroom",
    label: "Санузел",
    airChangesSupply: nv(0, "1/ч"),
    airChangesExhaust: nv(5, "1/ч"),
    useHeatGains: false,
  },
  {
    code: "office",
    label: "Офис",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
    normPerPersonM3h: nv(60, "м³/(ч·чел)"),
    normPerAreaM3h: nv(3, "м³/(ч·м²)"),
  },
  {
    code: "meeting",
    label: "Переговорная",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
    normPerPersonM3h: nv(60, "м³/(ч·чел)"),
  },
  {
    code: "corridor",
    label: "Коридор / холл",
    airChangesSupply: nv(1, "1/ч"),
    airChangesExhaust: nv(1, "1/ч"),
    useHeatGains: false,
  },
  {
    code: "trading",
    label: "Торговый зал",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
    normPerPersonM3h: nv(60, "м³/(ч·чел)"),
    normPerAreaM3h: nv(3, "м³/(ч·м²)"),
  },
  {
    code: "warehouse",
    label: "Склад",
    airChangesSupply: nv(1, "1/ч"),
    airChangesExhaust: nv(1, "1/ч"),
    useHeatGains: false,
  },
  {
    code: "server",
    label: "Серверная",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
  },
  {
    code: "electrical",
    label: "Электрощитовая",
    airChangesSupply: nv(1, "1/ч"),
    airChangesExhaust: nv(2, "1/ч"),
    useHeatGains: false,
  },
  {
    code: "classroom",
    label: "Учебный класс",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
    normPerPersonM3h: nv(30, "м³/(ч·чел)"),
  },
  {
    code: "medical",
    label: "Медицинский кабинет / палата",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
    normPerPersonM3h: nv(60, "м³/(ч·чел)"),
  },
  {
    code: "hotel",
    label: "Гостиничный номер",
    airChangesSupply: nv(1, "1/ч"),
    airChangesExhaust: nv(1, "1/ч"),
    normPerPersonM3h: nv(30, "м³/(ч·чел)"),
  },
  {
    code: "gym",
    label: "Спортзал",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
    normPerPersonM3h: nv(60, "м³/(ч·чел)"),
  },
  {
    code: "production",
    label: "Производственный цех",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
  },
  {
    code: "canteen",
    label: "Столовая",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
    normPerPersonM3h: nv(30, "м³/(ч·чел)"),
  },
  {
    code: "parking",
    label: "Паркинг",
    airChangesSupply: nv(6, "1/ч"),
    airChangesExhaust: nv(6, "1/ч"),
    useHeatGains: false,
  },
  {
    code: "technical",
    label: "Техническое помещение",
    airChangesSupply: nv(2, "1/ч"),
    airChangesExhaust: nv(2, "1/ч"),
    useHeatGains: false,
  },
  {
    code: "airlock",
    label: "Тамбур / шлюз",
    airChangesSupply: nv(2, "1/ч"),
    airChangesExhaust: nv(2, "1/ч"),
    useHeatGains: false,
  },
  {
    code: "mgnSafety",
    label: "Зона безопасности МГН",
    airChangesSupply: nv(3, "1/ч"),
    airChangesExhaust: nv(3, "1/ч"),
    normPerPersonM3h: nv(30, "м³/(ч·чел)"),
  },
  {
    code: "other",
    label: "Прочее",
    airChangesSupply: nv(2, "1/ч"),
    airChangesExhaust: nv(2, "1/ч"),
  },
];

const BY_CODE = new Map<string, PurposeNorm>(PURPOSE_NORMS.map((p) => [p.code, p]));

export function getPurposeNorm(code: RoomPurpose): PurposeNorm {
  return BY_CODE.get(code) ?? BY_CODE.get("other")!;
}

export function purposeLabel(code: RoomPurpose): string {
  return getPurposeNorm(code).label;
}

/** Поиск назначения по коду или русскому названию (для импорта CSV). */
export function findPurpose(input: string): RoomPurpose | null {
  const s = input.trim().toLowerCase();
  if (s === "") return null;
  if (BY_CODE.has(s)) return s as RoomPurpose;
  const byLabel = PURPOSE_NORMS.find((p) => p.label.toLowerCase() === s);
  if (byLabel) return byLabel.code;
  const synonyms: Record<string, RoomPurpose> = {
    кабинет: "office",
    "рабочий кабинет": "office",
    "коридор": "corridor",
    холл: "corridor",
    "санузел": "bathroom",
    "с/у": "bathroom",
    туалет: "bathroom",
    "учебный класс": "classroom",
    класс: "classroom",
    "палата": "medical",
    "медкабинет": "medical",
    "спортзал": "gym",
    "цех": "production",
    "столовая": "canteen",
    "паркинг": "parking",
    "стоянка": "parking",
    "техпомещение": "technical",
    "тамбур": "airlock",
    шлюз: "airlock",
    "зона мгн": "mgnSafety",
    "зона безопасности": "mgnSafety",
    "зона безопасности мгн": "mgnSafety",
    склад: "warehouse",
    серверная: "server",
    электрощитовая: "electrical",
    "торговый зал": "trading",
    переговорная: "meeting",
    офис: "office",
    кухня: "kitchen",
    спальня: "bedroom",
    "жилая комната": "living",
    "гостиничный номер": "hotel",
  };
  return synonyms[s] ?? null;
}
