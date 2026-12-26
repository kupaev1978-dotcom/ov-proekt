import type { RoomImportRoom } from "../io/roomImport";

/**
 * Демонстрационный проект: 2 этажа, 10 помещений.
 * Нагрузки (ограждения, остекление, оборудование) заданы как учебный пример
 * и требуют сверки с реальным проектом.
 */
export const DEMO_ROOMS: { floor1: RoomImportRoom[]; floor2: RoomImportRoom[] } = {
  floor1: [
    {
      number: "101",
      name: "Кабинет руководителя",
      purpose: "office",
      areaM2: 24,
      heightM: 3,
      people: 2,
      supplySystem: "П1",
      exhaustSystem: "В1",
      loads: {
        envelope: [
          { kind: "wall", name: "Наружная стена", areaM2: 28, resistanceM2KW: 3.5 },
          { kind: "window", name: "Окно", areaM2: 3, resistanceM2KW: 0.6, orientation: "S" },
        ],
        glazingShading: 0.6,
        equipmentW: 400,
      },
    },
    {
      number: "102",
      name: "Рабочий зал",
      purpose: "office",
      areaM2: 48,
      heightM: 3,
      people: 8,
      supplySystem: "П1",
      exhaustSystem: "В1",
      loads: {
        envelope: [
          { kind: "wall", name: "Наружная стена", areaM2: 42, resistanceM2KW: 3.5 },
          { kind: "window", name: "Окно", areaM2: 6, resistanceM2KW: 0.6, orientation: "S" },
        ],
        glazingShading: 0.5,
        equipmentW: 800,
      },
    },
    {
      number: "103",
      name: "Переговорная",
      purpose: "meeting",
      areaM2: 30,
      heightM: 3,
      people: 10,
      supplySystem: "П1",
      exhaustSystem: "В1",
      loads: {
        envelope: [
          { kind: "wall", name: "Наружная стена", areaM2: 30, resistanceM2KW: 3.5 },
          { kind: "window", name: "Окно", areaM2: 4, resistanceM2KW: 0.6, orientation: "SW" },
        ],
        glazingShading: 0.5,
        equipmentW: 400,
      },
    },
    {
      number: "104",
      name: "Коридор",
      purpose: "corridor",
      areaM2: 40,
      heightM: 3,
      supplySystem: "П1",
      exhaustSystem: "В1",
      loads: {
        envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 20, resistanceM2KW: 3.5 }],
      },
    },
    {
      number: "105",
      name: "Санузел",
      purpose: "bathroom",
      areaM2: 6,
      heightM: 3,
      supplySystem: "П1",
      exhaustSystem: "В1",
      loads: {
        envelope: [{ kind: "wall", name: "Наружная стена", areaM2: 8, resistanceM2KW: 3.5 }],
      },
    },
  ],
  floor2: [
    {
      number: "201",
      name: "Кухня офиса",
      purpose: "kitchen",
      areaM2: 12,
      heightM: 3,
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
        moistureGPerH: 250,
      },
    },
    {
      number: "202",
      name: "Серверная",
      purpose: "server",
      areaM2: 18,
      heightM: 3,
      supplySystem: "П2",
      exhaustSystem: "В2",
      loads: {
        envelope: [
          { kind: "wall", name: "Наружная стена", areaM2: 12, resistanceM2KW: 3.5 },
          { kind: "roof", name: "Покрытие", areaM2: 18, resistanceM2KW: 4.5 },
        ],
        infiltrationAirChanges: 0.3,
        equipmentW: 3600,
      },
    },
    {
      number: "203",
      name: "Кабинет №1",
      purpose: "office",
      areaM2: 18,
      heightM: 3,
      people: 3,
      supplySystem: "П2",
      exhaustSystem: "В2",
      loads: {
        envelope: [
          { kind: "wall", name: "Наружная стена", areaM2: 16, resistanceM2KW: 3.5 },
          { kind: "roof", name: "Покрытие", areaM2: 18, resistanceM2KW: 4.5 },
          { kind: "window", name: "Окно", areaM2: 2, resistanceM2KW: 0.6, orientation: "E" },
        ],
        glazingShading: 0.5,
        equipmentW: 300,
      },
    },
    {
      number: "204",
      name: "Кабинет №2",
      purpose: "office",
      areaM2: 18,
      heightM: 3,
      people: 3,
      supplySystem: "П2",
      exhaustSystem: "В2",
      loads: {
        envelope: [
          { kind: "wall", name: "Наружная стена", areaM2: 16, resistanceM2KW: 3.5 },
          { kind: "roof", name: "Покрытие", areaM2: 18, resistanceM2KW: 4.5 },
          { kind: "window", name: "Окно", areaM2: 2, resistanceM2KW: 0.6, orientation: "W" },
        ],
        glazingShading: 0.5,
        equipmentW: 300,
      },
    },
    {
      number: "205",
      name: "Зона безопасности МГН",
      purpose: "mgnSafety",
      areaM2: 15,
      heightM: 3,
      people: 4,
      supplySystem: "П2",
      exhaustSystem: "В2",
      loads: {
        envelope: [
          { kind: "wall", name: "Наружная стена", areaM2: 14, resistanceM2KW: 3.5 },
          { kind: "roof", name: "Покрытие", areaM2: 15, resistanceM2KW: 4.5 },
          { kind: "window", name: "Окно", areaM2: 1.5, resistanceM2KW: 0.6, orientation: "N" },
        ],
        equipmentW: 150,
      },
    },
  ],
};
