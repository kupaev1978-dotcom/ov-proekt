import type { ProjectData } from "./projectService";
import { resolveDocForm } from "./docForm";

export function verifyDocumentForm(data: ProjectData): { status: "ok" | "warn" | "fail"; message: string } {
  const f = resolveDocForm(data.project);
  const missing = [
    !f.organization.trim() ? "организация" : "",
    !f.docCode.trim() ? "шифр проекта" : "",
    !f.stage.trim() ? "стадия" : "",
  ].filter(Boolean);
  return missing.length === 0
    ? { status: "ok", message: "Титул и штамп заполнены (организация, шифр, стадия)." }
    : { status: "warn", message: `В оформлении не заполнено: ${missing.join(", ")} (можно выпустить, но штамп будет неполным).` };
}
