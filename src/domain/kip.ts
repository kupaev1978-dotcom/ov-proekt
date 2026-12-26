/**
 * Ведомость КИП и автоматики (фаза 11): формируется по сохранённым сетям, подборам
 * и расчётам дымоудаления/подпора. Количество точек ввода/вывода — не чек-лист, а расчёт состава сигналов.
 */

import { parseSavedSelection } from "./equipment";
import { parseHvacSelection } from "./hvacData";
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

export interface KipSchedule {
  rows: KipRow[];
  totals: Record<KipSignal, number> & { total: number };
}

const SIGNAL_LABEL: Record<KipSignal, string> = {
  AI: "аналоговый вход",
  AO: "аналоговый выход",
  DI: "дискретный вход",
  DO: "дискретный выход",
};

export function kipSignalLabel(signal: KipSignal): string {
  return SIGNAL_LABEL[signal];
}

export function buildKipSchedule(data: ProjectData): KipSchedule {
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
    if (!(quantity > 0)) return;
    raw.push({ system, equipment, parameter, device, quantity, signal, note });
  };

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
  }

  // Сохранённые подборы оборудования
  for (const row of data.selections) {
    const eq = parseSavedSelection(row);
    if (eq) {
      if (eq.kind === "fan") {
        add(eq.systemCode, `Вентилятор ${eq.systemCode}`, "Работа/авария", "Блок-контакты пускателя", 2, "DI", "Дублирование по месту");
      } else if (eq.kind === "grille") {
        add(eq.roomLabel, `Решётка ${eq.roomLabel}`, "Положение заслонки", "Привод решётки (при наличии)", 1, "DO");
      }
      continue;
    }
    const hvac = parseHvacSelection(row);
    if (!hvac) continue;
    if (hvac.kind === "chiller") {
      add("ХС", `Чиллер ${hvac.selected.item.model}`, "Пуск/останов", "Дискретный выход контроллера", 1, "DO");
      add("ХС", `Чиллер ${hvac.selected.item.model}`, "Статус/авария", "Реле состояния холодильной машины", 1, "DI");
      add("ХС", `Чиллер ${hvac.selected.item.model}`, "Температура воды подача/обратка", "Датчики температуры воды", 2, "AI");
    } else if (hvac.kind === "fanCoil") {
      add(hvac.roomLabel, `Фанкойл ${hvac.selected.item.model}`, "Управление клапаном", "Привод клапана воды (2-х или 3-х ходовой)", 1, "DO");
      add(hvac.roomLabel, `Фанкойл ${hvac.selected.item.model}`, "Статус/авария", "Блок-контакт вентилятора", 1, "DI");
    } else if (hvac.kind === "vrf" && hvac.selectedOutdoor) {
      add("VRF", `Наружный блок ${hvac.selectedOutdoor.outdoor.model}`, "Статус/авария", "Интерфейс производителя (Modbus/сухой контакт)", 1, "DI");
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
  }

  raw.sort((a, b) => a.system.localeCompare(b.system, "ru") || a.equipment.localeCompare(b.equipment, "ru") || a.signal.localeCompare(b.signal));
  const totals: Record<KipSignal, number> & { total: number } = { AI: 0, AO: 0, DI: 0, DO: 0, total: 0 };
  const rows: KipRow[] = raw.map((r, i) => {
    totals[r.signal] += r.quantity;
    totals.total += r.quantity;
    return { position: i + 1, ...r };
  });
  return { rows, totals };
}
