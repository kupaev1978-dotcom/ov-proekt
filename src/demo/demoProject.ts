import type { RoomImportRoom } from "../io/roomImport";

/** Демонстрационный проект: 2 этажа, 10 помещений. */
export const DEMO_ROOMS: { floor1: RoomImportRoom[]; floor2: RoomImportRoom[] } = {
  floor1: [
    { number: "101", name: "Кабинет руководителя", purpose: "office", areaM2: 24, heightM: 3, people: 2, supplySystem: "П1", exhaustSystem: "В1" },
    { number: "102", name: "Рабочий зал", purpose: "office", areaM2: 48, heightM: 3, people: 8, supplySystem: "П1", exhaustSystem: "В1" },
    { number: "103", name: "Переговорная", purpose: "meeting", areaM2: 30, heightM: 3, people: 10, supplySystem: "П1", exhaustSystem: "В1" },
    { number: "104", name: "Коридор", purpose: "corridor", areaM2: 40, heightM: 3, supplySystem: "П1", exhaustSystem: "В1" },
    { number: "105", name: "Санузел", purpose: "bathroom", areaM2: 6, heightM: 3, supplySystem: "П1", exhaustSystem: "В1" },
  ],
  floor2: [
    { number: "201", name: "Кухня офиса", purpose: "kitchen", areaM2: 12, heightM: 3, supplySystem: "П2", exhaustSystem: "В2" },
    { number: "202", name: "Серверная", purpose: "server", areaM2: 18, heightM: 3, supplySystem: "П2", exhaustSystem: "В2" },
    { number: "203", name: "Кабинет №1", purpose: "office", areaM2: 18, heightM: 3, people: 3, supplySystem: "П2", exhaustSystem: "В2" },
    { number: "204", name: "Кабинет №2", purpose: "office", areaM2: 18, heightM: 3, people: 3, supplySystem: "П2", exhaustSystem: "В2" },
    { number: "205", name: "Зона безопасности МГН", purpose: "mgnSafety", areaM2: 15, heightM: 3, people: 4, supplySystem: "П2", exhaustSystem: "В2" },
  ],
};
