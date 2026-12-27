/**
 * Ведомость КИП и автоматики (фаза 11): формируется по сохранённым сетям, подборам
 * и расчётам дымоудаления, подпора и гидравлики. Кроме сигналов ввода/вывода
 * формируются перечни датчиков, контроллеров, исполнительных механизмов и блокировок.
 */

import { parseSavedSelection } from "./equipment";
import { parseHvacSelection } from "./hvacData";
import { parseHydraulicsCalc } from "./hydraulicsData";
import { parsePressCalc } from "./pressurizationData";
import type { ProjectData } from "./projectService";
import { parseSmokeCalc } from "./smokeData";

export type KipSignal = "AI" | "AO" | "DI" | "DO";

export interface KipRow {
  position: number;
  system: string;
  equipment: string;
  parameter: string;
  device: string;
  quantity: number;
  signal: KipSignal;
  note: string;
}

export type KipDeviceKind = "sensor" | "controller" | "actuator";

export interface KipDevice {
  position: number;
  system: string;
  kind: KipDeviceKind;
  name: string;
  device: string;
  quantity: number;
  note: string;
}

export interface KipInterlock {
  position: number;
  system: string;
  name: string;
  condition: string;
  action: string;
  normative: string;
  note: string;
}

export interface KipSchedule {
  rows: KipRow[];
  totals: Record<KipSignal, number> & { total: number };
  devices: KipDevice[];
  interlocks: KipInterlock[];
  deviceTotals: Record<KipDeviceKind, number> & { total: number };
}

const SIGNAL_LABEL: Record<KipSignal, string> = {
  AI: "аналоговый вход",
  AO: "аналоговый выход",
  DI: "дискретный вход",
  DO: "дискретный выход",
};

const DEVICE_KIND_LABEL: Record<KipDeviceKind, string> = {
  sensor: "Датчик / прибор",
  controller: "Контроллер / шкаф автоматики",
  actuator: "Исполнительный механизм",
};

const FIRE_AUTOMATION_REF =
  "СП 484.1311500.2020 (с изм. № 1); СП 486.1311500.2020 (с изм. № 1); СП 7.13130.2013 (с изм. № 1–3), пп. 7.20–7.22";
const AUTOMATION_REF = "СП 484.1311500.2020 (с изм. № 1); проект автоматики — требует сверки";

export function kipSignalLabel(signal: KipSignal): string {
  return SIGNAL_LABEL[signal];
}

export function kipDeviceKindLabel(kind: KipDeviceKind): string {
  return DEVICE_KIND_LABEL[kind];
}

export type KipSource = Pick<
  ProjectData,
  "networks" | "selections" | "smokeCalcs" | "pressCalcs" | "hydraulicsCalcs"
>;

export function buildKipSchedule(data: KipSource): KipSchedule {
  interface RawRow {
    system: string;
    equipment: string;
    parameter: string;
    device: string;
    quantity: number;
    signal: KipSignal;
    note: string;
  }
  const raw: RawRow[] = [];
  const add = (system: string, equipment: string, parameter: string, device: string, quantity: number, signal: KipSignal, note = "") => {
    if (!(quantity > 0) || !system.trim()) return;
    raw.push({ system, equipment, parameter, device, quantity, signal, note });
  };

  type RawDevice = Omit<KipDevice, "position">;
  const deviceMap = new Map<string, RawDevice>();
  const addDevice = (
    system: string,
    kind: KipDeviceKind,
    name: string,
    device: string,
    quantity = 1,
    note = "",
  ) => {
    if (!(quantity > 0) || !system.trim()) return;
    const key = `${system}|${kind}|${name}|${device}|${note}`;
    const existing = deviceMap.get(key);
    if (existing) existing.quantity += quantity;
    else deviceMap.set(key, { system, kind, name, device, quantity, note });
  };

  type RawInterlock = Omit<KipInterlock, "position">;
  const interlockMap = new Map<string, RawInterlock>();
  const addInterlock = (
    system: string,
    name: string,
    condition: string,
    action: string,
    normative: string,
    note = "",
  ) => {
    if (!system.trim()) return;
    const key = `${system}|${name}|${condition}`;
    if (!interlockMap.has(key)) interlockMap.set(key, { system, name, condition, action, normative, note });
  };

  const networkCodes = new Set(data.networks.map((n) => n.systemCode));

  // Сети: вентилятор, фильтр, клапан, датчики
  for (const network of data.networks) {
    const sys = network.systemCode;
    const kind = network.systemKind === "supply" ? "приточная" : "вытяжная";
    add(sys, `Вентилятор ${sys}`, "Пуск/останов", "Дискретный выход контроллера / пускатель", 1, "DO", kind);
    add(sys, `Вентилятор ${sys}`, "Работа", "Реле контроля тока / блок-контакт", 1, "DI");
    add(sys, `Вентилятор ${sys}`, "Авария", "Тепловое реле / частотный преобразователь", 1, "DI");
    add(sys, `Фильтр ${sys}`, "Засорение фильтра", "Дифференциальный прессостат", 1, "DI", "Сигнал на щит автоматики");
    add(sys, `Клапан ${sys}`, "Открыть/закрыть", "Электропривод воздушного клапана", 1, "DO");
    add(sys, `Клапан ${sys}`, "Положение", "Концевые выключатели привода", 1, "DI");
    if (network.systemKind === "supply") {
      add(sys, `Воздуховод ${sys}`, "Температура приточного воздуха", "Канальный датчик температуры", 1, "AI");
      add(sys, `Воздуховод ${sys}`, "Давление в воздуховоде", "Дифференциальный датчик давления", 1, "AI", "Проверка работы вентилятора");
    }

    addDevice(sys, "controller", `Шкаф автоматики ${sys}`, "Программируемый контроллер / шкаф управления", 1, kind);
    addDevice(sys, "sensor", `Датчик засорения фильтра ${sys}`, "Дифференциальный прессостат", 1, "");
    addDevice(sys, "actuator", `Привод воздушного клапана ${sys}`, "Электропривод воздушного клапана", 1, "24 В / 220 В — по каталогу");
    if (network.systemKind === "supply") {
      addDevice(sys, "sensor", `Датчик температуры приточного воздуха ${sys}`, "Канальный датчик температуры", 1, "");
      addDevice(sys, "sensor", `Датчик давления в воздуховоде ${sys}`, "Дифференциальный датчик давления", 1, "");
    }

    addInterlock(
      sys,
      `Блокировка вентилятора и клапана ${sys}`,
      `Команда пуска/останова вентилятора ${sys}`,
      "Открыть воздушный клапан, проконтролировать конечный выключатель; при неисправности клапана пуск вентилятора заблокировать; после останова клапан закрыть",
      AUTOMATION_REF,
      "Требует сверки с алгоритмом проекта автоматики",
    );
    addInterlock(
      sys,
      `Отключение общеобменной вентиляции при пожаре ${sys}`,
      "Сигнал «Пожар» от АПС",
      `Отключить вентилятор ${sys} и закрыть воздушный клапан; для систем дымоудаления и подпора сохранить работу`,
      FIRE_AUTOMATION_REF,
      "Проверить по проекту АПС и алгоритмам ППЗ",
    );
    addInterlock(
      sys,
      `Сигнализация засорения фильтра ${sys}`,
      "Срабатывание дифференциального прессостата",
      "Выдать сигнал «Засорение фильтра» на щит автоматики; при блокировке — остановить вентилятор",
      AUTOMATION_REF,
      "",
    );
  }

  // Сохранённые подборы оборудования
  for (const row of data.selections) {
    const eq = parseSavedSelection(row);
    if (eq) {
      if (eq.kind === "fan") {
        add(eq.systemCode, `Вентилятор ${eq.systemCode}`, "Работа/авария", "Блок-контакты пускателя", 2, "DI", "Дублирование по месту");
        if (!networkCodes.has(eq.systemCode)) {
          addDevice(eq.systemCode, "controller", `Шкаф управления вентилятором ${eq.systemCode}`, "Пускатель / шкаф управления", 1, "");
        }
      } else if (eq.kind === "ahu") {
        const sys = eq.systemCode;
        if (!networkCodes.has(sys)) {
          addDevice(sys, "controller", `Шкаф автоматики установки ${sys}`, "Программируемый контроллер / шкаф управления", 1, "Центральная установка");
          addDevice(sys, "actuator", `Привод воздушного клапана установки ${sys}`, "Электропривод воздушного клапана", 1, "");
          add(sys, `Установка ${sys}`, "Пуск/останов вентилятора", "Дискретный выход контроллера / пускатель", 1, "DO");
          add(sys, `Установка ${sys}`, "Работа", "Реле контроля тока / блок-контакт", 1, "DI");
          add(sys, `Установка ${sys}`, "Авария", "Тепловое реле / частотный преобразователь", 1, "DI");
          add(sys, `Клапан установки ${sys}`, "Открыть/закрыть", "Электропривод воздушного клапана", 1, "DO");
          add(sys, `Клапан установки ${sys}`, "Положение", "Концевые выключатели привода", 1, "DI");
          add(sys, `Установка ${sys}`, "Температура приточного воздуха", "Канальный датчик температуры", 1, "AI");
          add(sys, `Фильтр установки ${sys}`, "Засорение фильтра", "Дифференциальный прессостат", 1, "DI");
          if (eq.selected.ahu.sections.some((s) => s.kind === "filter")) {
            addDevice(sys, "sensor", `Датчик засорения фильтра установки ${sys}`, "Дифференциальный прессостат", 1, "");
          }
          addDevice(sys, "sensor", `Датчик температуры приточного воздуха ${sys}`, "Канальный датчик температуры", 1, "");
        }
        addInterlock(
          sys,
          `Блокировка установки ${sys}`,
          "Команда пуска/останова установки",
          "Открыть клапан, проконтролировать положение; затем пустить вентилятор; при аварии вентилятора или неисправности клапана — останов и сигнал оператору",
          AUTOMATION_REF,
          "Алгоритм уточнить по проекту автоматики",
        );
      } else if (eq.kind === "grille") {
        add(eq.roomLabel, `Решётка ${eq.roomLabel}`, "Положение заслонки", "Привод решётки (при наличии)", 1, "DO");
        addDevice(eq.roomLabel, "actuator", `Привод заслонки решётки ${eq.roomLabel}`, "Электропривод заслонки", 1, "При наличии в проекте");
      }
      continue;
    }
    const hvac = parseHvacSelection(row);
    if (!hvac) continue;
    if (hvac.kind === "split" || hvac.kind === "precision" || hvac.kind === "multisplit") {
      const sys = hvac.targetLabel || "КВ";
      add(sys, `Кондиционер ${hvac.selected.item.model}`, "Пуск/останов", "Дискретный выход / ИК-интерфейс", 1, "DO", "Штатный контроллер");
      add(sys, `Кондиционер ${hvac.selected.item.model}`, "Статус/авария", "Сухой контакт / интерфейс производителя", 1, "DI");
      addDevice(sys, "controller", `Контроллер кондиционера ${sys}`, "Штатный контроллер / интерфейс производителя", 1, "");
    } else if (hvac.kind === "chiller") {
      const sys = "ХС";
      add(sys, `Чиллер ${hvac.selected.item.model}`, "Пуск/останов", "Дискретный выход контроллера", 1, "DO");
      add(sys, `Чиллер ${hvac.selected.item.model}`, "Статус/авария", "Реле состояния холодильной машины", 1, "DI");
      add(sys, `Чиллер ${hvac.selected.item.model}`, "Температура воды подача/обратка", "Датчики температуры воды", 2, "AI");
      addDevice(sys, "controller", "Шкаф автоматики холодоснабжения", "Программируемый контроллер / шкаф управления", 1, "");
      addDevice(sys, "sensor", "Датчик температуры воды подача/обратка", "Датчик температуры воды", 2, "");
      addInterlock(
        sys,
        "Блокировка чиллера с насосом",
        "Команда пуска чиллера",
        "Включить насос контура и проконтролировать проток; при отсутствии протока чиллер не включать; останов чиллера выполнять до останова насоса",
        AUTOMATION_REF,
        "Уточнить по паспорту чиллера и проекту автоматики",
      );
    } else if (hvac.kind === "fanCoil") {
      const sys = hvac.roomLabel || "ФК";
      add(sys, `Фанкойл ${hvac.selected.item.model}`, "Управление клапаном", "Привод клапана воды (2-х или 3-х ходовой)", 1, "DO");
      add(sys, `Фанкойл ${hvac.selected.item.model}`, "Статус/авария", "Блок-контакт вентилятора", 1, "DI");
      add(sys, `Фанкойл ${hvac.selected.item.model}`, "Температура помещения", "Датчик температуры помещения / термостат", 1, "AI");
      addDevice(sys, "controller", `Контроллер фанкойла ${sys}`, "Термостат / контроллер фанкойла", 1, "");
      addDevice(sys, "actuator", `Привод клапана воды фанкойла ${sys}`, "Привод клапана воды (2-х или 3-х ходовой)", 1, "");
      addDevice(sys, "sensor", `Датчик температуры помещения ${sys}`, "Датчик температуры помещения / термостат", 1, "");
    } else if (hvac.kind === "vrf" && hvac.selectedOutdoor) {
      add("VRF", `Наружный блок ${hvac.selectedOutdoor.outdoor.model}`, "Статус/авария", "Интерфейс производителя (Modbus/сухой контакт)", 1, "DI");
      addDevice("VRF", "controller", "Интерфейс/контроллер VRF", "Интерфейс производителя (Modbus/сухой контакт)", 1, "");
    } else if (hvac.kind === "curtain") {
      const sys = hvac.openingLabel || "ЗВ";
      add(sys, `Завеса ${hvac.selected.item.model}`, "Пуск/останов", "Дискретный выход / шкаф управления", 1, "DO");
      add(sys, `Завеса ${hvac.selected.item.model}`, "Статус/авария", "Блок-контакт шкафа управления", 1, "DI");
      addDevice(sys, "controller", `Шкаф управления завесой ${sys}`, "Шкаф управления / контроллер", 1, "");
    }
  }

  // Дымоудаление
  for (const row of data.smokeCalcs) {
    const parsed = parseSmokeCalc(row);
    if (!parsed) continue;
    const sys = parsed.input.systemCode || "ДУ";
    add(sys, `Вентилятор дымоудаления ${sys}`, "Пуск от АПС", "Дискретный выход / шкаф управления", 1, "DO", "Пожарный режим, I категория");
    add(sys, `Вентилятор дымоудаления ${sys}`, "Работа", "Блок-контакт шкафа управления", 1, "DI");
    add(sys, `Вентилятор дымоудаления ${sys}`, "Авария", "Реле аварии шкафа управления", 1, "DI");
    add(sys, `Клапан дымоудаления ${sys}`, "Открытие/положение", "Привод дымового клапана, конечные выключатели", 1, "DI");
    add(sys, `Шахта дымоудаления ${sys}`, "Температура/перепад давления", "Датчик по проекту", 1, "AI", "При необходимости по заданию");
    addDevice(sys, "controller", `Шкаф управления дымоудалением ${sys}`, "Шкаф управления противодымной вентиляцией", 1, "Пожарный режим");
    addDevice(sys, "actuator", `Привод дымового клапана ${sys}`, "Электропривод дымового клапана", 1, "С возвратной пружиной / по каталогу");
    addDevice(sys, "sensor", `Датчик температуры/перепада давления ${sys}`, "Датчик по проекту", 1, "При необходимости по заданию");
    addInterlock(
      sys,
      `Пуск дымоудаления при пожаре ${sys}`,
      "Сигнал «Пожар» от АПС / команда пожарного поста",
      `Включить вентилятор дымоудаления ${sys}, открыть дымовые клапаны, обеспечить компенсирующий приток; контролировать работу и аварийный сигнал`,
      FIRE_AUTOMATION_REF,
      "Требует сверки с проектом АПС и алгоритмами ППЗ",
    );
  }

  // Подпор воздуха
  for (const row of data.pressCalcs) {
    const parsed = parsePressCalc(row);
    if (!parsed) continue;
    const sys = parsed.input.systemCode || "ПД";
    add(sys, `Вентилятор подпора ${sys}`, "Пуск от АПС", "Дискретный выход / шкаф управления", 1, "DO", "Пожарный режим");
    add(sys, `Вентилятор подпора ${sys}`, "Работа/авария", "Блок-контакт шкафа управления", 2, "DI");
    add(sys, `Датчик перепада давления ${sys}`, "Перепад давления", "Дифференциальный датчик давления", 1, "AI", "Контроль уставки 20…150 Па");
    add(sys, `Клапан избытка давления ${sys}`, "Положение", "Концевой выключатель КИД", 1, "DI");
    addDevice(sys, "controller", `Шкаф управления подпором ${sys}`, "Шкаф управления противодымной вентиляцией", 1, "Пожарный режим");
    addDevice(sys, "sensor", `Датчик перепада давления ${sys}`, "Дифференциальный датчик давления", 1, "Контроль уставки 20…150 Па");
    addDevice(sys, "actuator", `Привод клапана избытка давления ${sys}`, "Привод клапана избытка давления (КИД)", 1, "По проекту");
    addInterlock(
      sys,
      `Пуск подпора при пожаре ${sys}`,
      "Сигнал «Пожар» от АПС / команда пожарного поста",
      `Включить вентилятор подпора ${sys}, проконтролировать перепад давления 20…150 Па и положение КИД; при отклонении — аварийный сигнал`,
      FIRE_AUTOMATION_REF,
      "Требует сверки с проектом АПС и алгоритмами ППЗ",
    );
  }

  // Насосы из гидравлических расчётов
  for (const row of data.hydraulicsCalcs) {
    const parsed = parseHydraulicsCalc(row);
    const pump = parsed?.selectedPump;
    if (!parsed || !pump) continue;
    const sys = parsed.input.systemCode || "ХС";
    add(sys, `Насос ${pump.item.model}`, "Пуск/останов", "Дискретный выход контроллера", 1, "DO");
    add(sys, `Насос ${pump.item.model}`, "Статус/авария", "Реле состояния / блок-контакт", 1, "DI");
    add(sys, `Насос ${pump.item.model}`, "Давление / проток", "Датчик давления / реле протока", 1, "AI");
    addDevice(sys, "controller", `Шкаф управления насосом ${sys}`, "Шкаф управления / контроллер", 1, "");
    addDevice(sys, "sensor", `Датчик давления/протока ${sys}`, "Датчик давления / реле протока", 1, "");
    addInterlock(
      sys,
      `Блокировка насоса ${sys}`,
      "Команда пуска/останова насоса или чиллера",
      "Обеспечить пуск насоса до включения чиллера и останов после его останова; при отсутствии протока или давления — аварийный сигнал и останов",
      AUTOMATION_REF,
      "Уточнить по паспорту насоса и проекту автоматики",
    );
  }

  raw.sort((a, b) => a.system.localeCompare(b.system, "ru") || a.equipment.localeCompare(b.equipment, "ru") || a.signal.localeCompare(b.signal));
  const totals: Record<KipSignal, number> & { total: number } = { AI: 0, AO: 0, DI: 0, DO: 0, total: 0 };
  const rows: KipRow[] = raw.map((r, i) => {
    totals[r.signal] += r.quantity;
    totals.total += r.quantity;
    return { position: i + 1, ...r };
  });

  const kindOrder: Record<KipDeviceKind, number> = { controller: 0, sensor: 1, actuator: 2 };
  const devices: KipDevice[] = [...deviceMap.values()]
    .sort(
      (a, b) =>
        a.system.localeCompare(b.system, "ru") ||
        kindOrder[a.kind] - kindOrder[b.kind] ||
        a.name.localeCompare(b.name, "ru"),
    )
    .map((d, i) => ({ position: i + 1, ...d }));
  const deviceTotals: Record<KipDeviceKind, number> & { total: number } = { sensor: 0, controller: 0, actuator: 0, total: 0 };
  for (const d of devices) {
    deviceTotals[d.kind] += d.quantity;
    deviceTotals.total += d.quantity;
  }

  const interlocks: KipInterlock[] = [...interlockMap.values()]
    .sort((a, b) => a.system.localeCompare(b.system, "ru") || a.name.localeCompare(b.name, "ru"))
    .map((it, i) => ({ position: i + 1, ...it }));

  return { rows, totals, devices, interlocks, deviceTotals };
}
