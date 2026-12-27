import type { PlanEquipmentItem, PlanEquipmentKind } from "../db/db";

export const PLAN_EQUIPMENT_KINDS: { id: PlanEquipmentKind; label: string }[] = [
  { id: "grille", label: "Решётка" },
  { id: "diffuser", label: "Диффузор" },
  { id: "valve", label: "Клапан" },
  { id: "equipment", label: "Оборудование" },
];

export function planEquipmentKindLabel(kind: PlanEquipmentKind): string {
  return PLAN_EQUIPMENT_KINDS.find((k) => k.id === kind)?.label ?? "Оборудование";
}

export function isPlanEquipmentKind(value: unknown): value is PlanEquipmentKind {
  return value === "grille" || value === "diffuser" || value === "valve" || value === "equipment";
}

export function isValidPlanEquipment(item: unknown): item is PlanEquipmentItem {
  if (!item || typeof item !== "object") return false;
  const it = item as Partial<PlanEquipmentItem>;
  return (
    typeof it.id === "string" &&
    it.id !== "" &&
    isPlanEquipmentKind(it.kind) &&
    typeof it.systemCode === "string" &&
    it.systemCode.trim() !== "" &&
    Number.isFinite(it.x) &&
    Number.isFinite(it.y)
  );
}
