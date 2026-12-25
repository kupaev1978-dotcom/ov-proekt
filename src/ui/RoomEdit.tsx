import { useState } from "react";
import type { RoomRow } from "../db/db";
import { PURPOSES } from "./purposes";

export interface RoomEditProps {
  room: RoomRow;
  onSave: (patch: Partial<RoomRow>) => void;
  onCancel: () => void;
}

export default function RoomEdit({ room, onSave, onCancel }: RoomEditProps) {
  const [number, setNumber] = useState(room.number);
  const [name, setName] = useState(room.name);
  const [purpose, setPurpose] = useState<string>(room.purpose);
  const [area, setArea] = useState(String(room.areaM2));
  const [height, setHeight] = useState(String(room.heightM));
  const [people, setPeople] = useState(room.people !== undefined ? String(room.people) : "");

  const parse = (s: string): number | null => {
    const n = Number(s.replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  };

  const handleSave = () => {
    const a = parse(area);
    const h = parse(height);
    if (a === null || a <= 0) return;
    onSave({
      number: number.trim() || room.number,
      name: name.trim() || room.name,
      purpose: purpose as RoomRow["purpose"],
      areaM2: a,
      heightM: h !== null && h > 0 ? h : 3,
      people: people.trim() === "" ? undefined : Math.max(0, Math.round(parse(people) ?? 0)),
    });
  };

  return (
    <div className="modal-overlay">
      <div className="modal">
        <h3>Редактировать помещение</h3>
        <div className="form-col">
          <label>№<input value={number} onChange={(e) => setNumber(e.target.value)} /></label>
          <label>Название<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>Назначение
            <select value={purpose} onChange={(e) => setPurpose(e.target.value)}>
              {PURPOSES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}
            </select>
          </label>
          <label>Площадь, м²<input value={area} onChange={(e) => setArea(e.target.value)} inputMode="decimal" /></label>
          <label>Высота, м<input value={height} onChange={(e) => setHeight(e.target.value)} inputMode="decimal" /></label>
          <label>Число людей<input value={people} onChange={(e) => setPeople(e.target.value)} inputMode="numeric" /></label>
        </div>
        <div className="modal-actions">
          <button onClick={onCancel}>Отмена</button>
          <button className="primary" onClick={handleSave}>Сохранить</button>
        </div>
      </div>
    </div>
  );
}
