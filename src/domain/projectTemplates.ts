/**
 * Шаблоны проектов для мастера первого проекта.
 * Данные шаблонов — демонстрационные: площади, нагрузки, расходы и системы
 * являются примером и требуют проверки и замены на проектные.
 */

import { DEMO_ROOMS } from "../demo/demoProject";
import type { RoomImportRoom } from "../io/roomImport";

export type ProjectTemplateId = "residential" | "office" | "parking" | "mgn";

export interface ProjectTemplateFloor {
  number: number;
  name: string;
  rooms: RoomImportRoom[];
}

export interface ProjectTemplate {
  id: ProjectTemplateId;
  title: string;
  description: string;
  /** Явная пометка о демонстрационном характере данных шаблона. */
  notice: string;
  city: string;
  floors: ProjectTemplateFloor[];
}

export const TEMPLATE_DEMO_NOTICE =
  "Демонстрационные данные шаблона: этажи, помещения, нагрузки, расходы и системы — пример, который требует проверки и замены на проектные данные.";

function cloneRoom(room: RoomImportRoom): RoomImportRoom {
  return {
    ...room,
    loads: room.loads ? (JSON.parse(JSON.stringify(room.loads)) as RoomImportRoom["loads"]) : undefined,
  };
}

function cloneRooms(rooms: RoomImportRoom[]): RoomImportRoom[] {
  return rooms.map(cloneRoom);
}

const officeFloors: ProjectTemplateFloor[] = [
  { number: 1, name: "1 этаж", rooms: cloneRooms(DEMO_ROOMS.floor1) },
  { number: 2, name: "2 этаж", rooms: cloneRooms(DEMO_ROOMS.floor2) },
];

const residentialFloors: ProjectTemplateFloor[] = [
  {
    number: 1,
    name: "1 этаж",
    rooms: [
      {
        number: "101",
        name: "Гостиная (квартира 1)",
        purpose: "living",
        areaM2: 28,
        heightM: 3,
        people: 4,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 30, resistanceM2KW: 3.5 },
            { kind: "window", name: "Окно", areaM2: 4, resistanceM2KW: 0.6, orientation: "S" },
          ],
          glazingShading: 0.5,
          equipmentW: 200,
        },
      },
      {
        number: "102",
        name: "Кухня (квартира 1)",
        purpose: "kitchen",
        areaM2: 14,
        heightM: 3,
        people: 2,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 14, resistanceM2KW: 3.5 },
            { kind: "window", name: "Окно", areaM2: 2, resistanceM2KW: 0.6, orientation: "S" },
          ],
          glazingShading: 0.5,
          equipmentW: 1500,
          moistureGPerH: 200,
        },
      },
      {
        number: "103",
        name: "Санузел (квартира 1)",
        purpose: "bathroom",
        areaM2: 5,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 6, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "104",
        name: "Спальня (квартира 1)",
        purpose: "bedroom",
        areaM2: 18,
        heightM: 3,
        people: 2,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 18, resistanceM2KW: 3.5 },
            { kind: "window", name: "Окно", areaM2: 2.5, resistanceM2KW: 0.6, orientation: "E" },
          ],
          glazingShading: 0.5,
          equipmentW: 100,
        },
      },
      {
        number: "105",
        name: "Тамбур / лестничный холл",
        purpose: "airlock",
        areaM2: 12,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 12, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "106",
        name: "Техническое помещение",
        purpose: "technical",
        areaM2: 8,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 8, resistanceM2KW: 3.5 }],
          equipmentW: 300,
        },
      },
    ],
  },
  {
    number: 2,
    name: "2 этаж",
    rooms: [
      {
        number: "201",
        name: "Гостиная (квартира 2)",
        purpose: "living",
        areaM2: 26,
        heightM: 3,
        people: 4,
        supplySystem: "П2",
        exhaustSystem: "В2",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 26, resistanceM2KW: 3.5 },
            { kind: "roof", name: "Покрытие", areaM2: 26, resistanceM2KW: 4.5 },
            { kind: "window", name: "Окно", areaM2: 3.5, resistanceM2KW: 0.6, orientation: "S" },
          ],
          glazingShading: 0.5,
          equipmentW: 200,
        },
      },
      {
        number: "202",
        name: "Кухня (квартира 2)",
        purpose: "kitchen",
        areaM2: 12,
        heightM: 3,
        people: 2,
        supplySystem: "П2",
        exhaustSystem: "В2",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 12, resistanceM2KW: 3.5 },
            { kind: "roof", name: "Покрытие", areaM2: 12, resistanceM2KW: 4.5 },
            { kind: "window", name: "Окно", areaM2: 2, resistanceM2KW: 0.6, orientation: "E" },
          ],
          glazingShading: 0.5,
          equipmentW: 1500,
          moistureGPerH: 200,
        },
      },
      {
        number: "203",
        name: "Санузел (квартира 2)",
        purpose: "bathroom",
        areaM2: 5,
        heightM: 3,
        supplySystem: "П2",
        exhaustSystem: "В2",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 6, resistanceM2KW: 3.5 },
            { kind: "roof", name: "Покрытие", areaM2: 5, resistanceM2KW: 4.5 },
          ],
        },
      },
      {
        number: "204",
        name: "Спальня (квартира 2)",
        purpose: "bedroom",
        areaM2: 16,
        heightM: 3,
        people: 2,
        supplySystem: "П2",
        exhaustSystem: "В2",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 16, resistanceM2KW: 3.5 },
            { kind: "roof", name: "Покрытие", areaM2: 16, resistanceM2KW: 4.5 },
            { kind: "window", name: "Окно", areaM2: 2, resistanceM2KW: 0.6, orientation: "W" },
          ],
          glazingShading: 0.5,
          equipmentW: 100,
        },
      },
    ],
  },
];

const parkingFloors: ProjectTemplateFloor[] = [
  {
    number: 1,
    name: "Паркинг (-1 этаж)",
    rooms: [
      {
        number: "001",
        name: "Зона хранения автомобилей",
        purpose: "parking",
        areaM2: 480,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 160, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "002",
        name: "Рампа въезда",
        purpose: "parking",
        areaM2: 60,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 30, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "003",
        name: "Тамбур-шлюз",
        purpose: "airlock",
        areaM2: 12,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 12, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "004",
        name: "Электрощитовая",
        purpose: "electrical",
        areaM2: 10,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 8, resistanceM2KW: 3.5 }],
          equipmentW: 500,
        },
      },
      {
        number: "005",
        name: "Насосная",
        purpose: "technical",
        areaM2: 14,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 10, resistanceM2KW: 3.5 }],
          equipmentW: 800,
        },
      },
      {
        number: "006",
        name: "Помещение хранения инвентаря",
        purpose: "warehouse",
        areaM2: 6,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 6, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "007",
        name: "Офис парковки",
        purpose: "office",
        areaM2: 16,
        heightM: 3,
        people: 2,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 12, resistanceM2KW: 3.5 },
            { kind: "window", name: "Окно", areaM2: 2, resistanceM2KW: 0.6, orientation: "S" },
          ],
          glazingShading: 0.5,
          equipmentW: 300,
        },
      },
    ],
  },
];

const mgnFloors: ProjectTemplateFloor[] = [
  {
    number: 1,
    name: "1 этаж · зона МГН",
    rooms: [
      {
        number: "101",
        name: "Зона безопасности МГН",
        purpose: "mgnSafety",
        areaM2: 20,
        heightM: 3,
        people: 6,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 18, resistanceM2KW: 3.5 },
            { kind: "window", name: "Окно", areaM2: 2, resistanceM2KW: 0.6, orientation: "S" },
          ],
          glazingShading: 0.5,
          equipmentW: 100,
        },
      },
      {
        number: "102",
        name: "Вестибюль МГН",
        purpose: "corridor",
        areaM2: 30,
        heightM: 3,
        people: 2,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 22, resistanceM2KW: 3.5 },
            { kind: "window", name: "Окно", areaM2: 4, resistanceM2KW: 0.6, orientation: "S" },
          ],
          glazingShading: 0.5,
        },
      },
      {
        number: "103",
        name: "Тамбур входной",
        purpose: "airlock",
        areaM2: 8,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 8, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "104",
        name: "Санузел для МГН",
        purpose: "bathroom",
        areaM2: 6,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 6, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "105",
        name: "Комната сопровождения МГН",
        purpose: "medical",
        areaM2: 14,
        heightM: 3,
        people: 2,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [
            { kind: "wall", name: "Наружная стена", areaM2: 12, resistanceM2KW: 3.5 },
            { kind: "window", name: "Окно", areaM2: 2, resistanceM2KW: 0.6, orientation: "S" },
          ],
          glazingShading: 0.5,
          equipmentW: 200,
        },
      },
      {
        number: "106",
        name: "Коридор МГН",
        purpose: "corridor",
        areaM2: 24,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 16, resistanceM2KW: 3.5 }],
        },
      },
      {
        number: "107",
        name: "Лестничная клетка",
        purpose: "airlock",
        areaM2: 14,
        heightM: 3,
        supplySystem: "П1",
        exhaustSystem: "В1",
        loads: {
          envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 14, resistanceM2KW: 3.5 }],
        },
      },
    ],
  },
];

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: "residential",
    title: "Жилой дом",
    description: "Двухэтажный жилой дом: квартиры с гостиными, кухнями, спальнями и санузлами, тамбур и техпомещение.",
    notice: TEMPLATE_DEMO_NOTICE,
    city: "Москва",
    floors: residentialFloors,
  },
  {
    id: "office",
    title: "Офис",
    description: "Двухэтажное офисное здание: кабинеты, рабочий зал, переговорная, коридор, санузел, кухня и серверная.",
    notice: TEMPLATE_DEMO_NOTICE,
    city: "Москва",
    floors: officeFloors,
  },
  {
    id: "parking",
    title: "Паркинг",
    description: "Подземный паркинг: зона хранения автомобилей, рампа, тамбур-шлюз, электрощитовая, насосная и офис.",
    notice: TEMPLATE_DEMO_NOTICE,
    city: "Москва",
    floors: parkingFloors,
  },
  {
    id: "mgn",
    title: "Зона МГН",
    description: "Зона МГН: зона безопасности, вестибюль и коридоры, тамбур, санузел и комната сопровождения.",
    notice: TEMPLATE_DEMO_NOTICE,
    city: "Москва",
    floors: mgnFloors,
  },
];

export function getProjectTemplate(id: string | undefined): ProjectTemplate | undefined {
  return PROJECT_TEMPLATES.find((t) => t.id === id);
}

export function templateRoomCount(template: ProjectTemplate): number {
  return template.floors.reduce((sum, f) => sum + f.rooms.length, 0);
}

/** Типовые коды систем шаблона (из назначений помещений). */
export function templateSystems(template: ProjectTemplate): { code: string; kind: "supply" | "exhaust" }[] {
  const seen = new Map<string, "supply" | "exhaust">();
  for (const floor of template.floors) {
    for (const room of floor.rooms) {
      if (room.supplySystem) seen.set(`supply:${room.supplySystem}`, "supply");
      if (room.exhaustSystem) seen.set(`exhaust:${room.exhaustSystem}`, "exhaust");
    }
  }
  return [...seen.entries()].map(([key, kind]) => ({ code: key.slice(key.indexOf(":") + 1), kind }));
}
