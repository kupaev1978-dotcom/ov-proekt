import { describe, it, expect } from "vitest";
import { buildReleaseCheck } from "./releaseCheck";
import { resolveDocForm } from "./docForm";
import { makeTestProjectData } from "./testFixture";

describe("комплектность выпуска и оформление", () => {
  it("проверка комплектности отмечает отсутствие разделов и не блокирует проект с помещениями", () => {
    const data = makeTestProjectData();
    const check = buildReleaseCheck(data);
    expect(check.items.length).toBeGreaterThanOrEqual(10);
    expect(check.failCount).toBe(0);
    expect(check.ready).toBe(true);
    expect(check.items.find((i) => i.id === "rooms")?.status).toBe("ok");
    expect(check.items.find((i) => i.id === "networks")?.status).toBe("warn");
    expect(check.okCount + check.warnCount + check.failCount).toBe(check.items.length);
  });

  it("оформление документации имеет значения по умолчанию и подхватывает сохранённые поля", () => {
    const data = makeTestProjectData();
    const def = resolveDocForm(data.project);
    expect(def.specHeaders).toHaveLength(7);
    expect(def.vorHeaders).toHaveLength(4);
    expect(def.signatories.length).toBeGreaterThanOrEqual(2);
    const custom = resolveDocForm({
      ...data.project,
      docForm: {
        organization: "ООО Проект",
        docCode: "ОВ-1",
        stage: "Р",
        specFormName: "Форма заказчика",
        specHeaders: ["1", "2", "3", "4", "5", "6", "7"],
      },
    });
    expect(custom.organization).toBe("ООО Проект");
    expect(custom.stage).toBe("Р");
    expect(custom.specFormName).toBe("Форма заказчика");
    expect(custom.specHeaders[0]).toBe("1");
    expect(custom.vorHeaders).toHaveLength(4);
  });
});
