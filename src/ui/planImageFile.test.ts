import { describe, it, expect } from "vitest";
import { PLAN_IMAGE_MAX_BYTES, isSupportedPlanImage } from "./planImageFile";

describe("загрузка подложки плана этажа", () => {
  it("принимает только PNG и JPG и ограничивает размер 4 МБ", () => {
    expect(isSupportedPlanImage({ type: "image/png", name: "plan.png" })).toBe(true);
    expect(isSupportedPlanImage({ type: "image/jpeg", name: "plan.jpg" })).toBe(true);
    expect(isSupportedPlanImage({ type: "image/jpeg", name: "plan.jpeg" })).toBe(true);
    expect(isSupportedPlanImage({ type: "", name: "PLAN.JPG" })).toBe(true);
    expect(isSupportedPlanImage({ type: "image/svg+xml", name: "plan.svg" })).toBe(false);
    expect(isSupportedPlanImage({ type: "image/webp", name: "plan.webp" })).toBe(false);
    expect(isSupportedPlanImage({ type: "application/pdf", name: "plan.png" })).toBe(false);
    expect(PLAN_IMAGE_MAX_BYTES).toBe(4 * 1024 * 1024);
  });
});
