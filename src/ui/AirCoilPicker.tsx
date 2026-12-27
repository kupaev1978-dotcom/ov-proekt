/**
 * Подбор калориферов и охладителей в разделе «Обработка воздуха»:
 * требования берутся из i-d расчёта по периодам года, проверка — по каталогам,
 * выбранные позиции сохраняются в проекте (selections).
 */

import { useMemo, useState } from "react";
import type { CatalogRecord } from "../catalog/schema";
import { COIL_MEDIUM_LABELS } from "../catalog/schema";
import { selectCoils, type CoilCandidateResult, type CoilKind, type CoilMedium, type CoilSelectionInput } from "../core/coilSelection";
import { catalogManufacturer, catalogSourceText } from "../core/catalogRef";
import { formatRu } from "../core/units";
import { saveSelection } from "../domain/catalogService";
import { AIR_PERIOD_LABELS, type PeriodResults } from "../domain/airTreatment";
import {
  computeCoilRequirements,
  findSavedCoilSelection,
  type CoilRequirement,
  type SavedCoilSelection,
} from "../domain/coilData";
import { coilCandidatesFromCatalogs } from "../domain/equipment";
import type { ProjectData } from "../domain/projectService";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function mediumLabel(medium: CoilMedium): string {
  return COIL_MEDIUM_LABELS[medium].toLowerCase();
}

function coilKindGenitive(kind: CoilKind): string {
  return kind === "heater" ? "нагревателя" : "охладителя";
}

export default function AirCoilPicker({
  data,
  onChanged,
  room,
  results,
  catalogs,
}: {
  data: ProjectData;
  onChanged: () => Promise<void>;
  room: ProjectData["rooms"][number];
  results: PeriodResults;
  catalogs: CatalogRecord[] | null;
}) {
  const requirements = useMemo(() => computeCoilRequirements(room, results), [room, results]);
  const candidates = useMemo(() => coilCandidatesFromCatalogs(catalogs ?? []), [catalogs]);

  return (
    <section className="card">
      <h2>Подбор калориферов и охладителей</h2>
      <p className="muted small">
        Требования определяются по расчётным нагрузкам трёх периодов года и параметрам воздуха из i-d расчёта. По
        каталогам проверяются мощность, расход воздуха, скорость в живом сечении, гидравлическое сопротивление по
        воздуху, расход и сопротивление по теплоносителю. Выбранные позиции сохраняются в проекте и включаются в
        спецификацию, отчёт и Excel.
      </p>
      {catalogs === null ? (
        <p className="muted">Загрузка каталогов…</p>
      ) : (
        <>
          <CoilPickerBlock
            kind="heater"
            requirement={requirements.heating}
            requirements={requirements}
            room={room}
            data={data}
            onChanged={onChanged}
            candidates={candidates}
            saved={findSavedCoilSelection(data.selections, room.id, "heater")}
          />
          <div className="form-section">
            <CoilPickerBlock
              kind="cooler"
              requirement={requirements.cooling}
              requirements={requirements}
              room={room}
              data={data}
              onChanged={onChanged}
              candidates={candidates}
              saved={findSavedCoilSelection(data.selections, room.id, "cooler")}
            />
          </div>
        </>
      )}
    </section>
  );
}

function CoilPickerBlock({
  kind,
  requirement,
  requirements,
  room,
  data,
  onChanged,
  candidates,
  saved,
}: {
  kind: CoilKind;
  requirement: CoilRequirement | null;
  requirements: ReturnType<typeof computeCoilRequirements>;
  room: ProjectData["rooms"][number];
  data: ProjectData;
  onChanged: () => Promise<void>;
  candidates: ReturnType<typeof coilCandidatesFromCatalogs>;
  saved: SavedCoilSelection | null;
}) {
  const [mediumFilter, setMediumFilter] = useState<"" | CoilMedium>("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const input: CoilSelectionInput | null = useMemo(() => {
    if (!requirement) return null;
    return {
      coilKind: kind,
      requiredPowerKw: requirement.requiredPowerKw,
      requiredAirflowM3h: requirement.requiredAirflowM3h,
      requiredWaterFlowM3h: requirement.requiredWaterFlowM3h,
      medium: mediumFilter,
      airInletTC: requirement.airInletTC,
      airOutletTC: requirement.airOutletTC,
      airInletHKJkg: requirement.airInletHKJkg,
      airOutletHKJkg: requirement.airOutletHKJkg,
      governingPeriod: `${AIR_PERIOD_LABELS[requirement.governingPeriod]} — ${requirement.stageTitle}`,
    };
  }, [requirement, kind, mediumFilter]);

  const evaluated = useMemo(() => {
    if (!input) return [];
    return selectCoils(candidates, input);
  }, [candidates, input]);

  const okCount = evaluated.filter((r) => r.ok).length;

  const choose = async (r: CoilCandidateResult) => {
    if (!input) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const payload: SavedCoilSelection = {
        kind,
        roomId: room.id,
        roomLabel: `${room.number} · ${room.name}`,
        medium: r.item.medium,
        input,
        selected: r,
        alternatives: evaluated.filter((x) => x.ok && x.item.id !== r.item.id).slice(0, 5),
        savedAt: new Date().toISOString(),
      };
      await saveSelection({
        id: `${data.project.id}:${kind}:${room.id}`,
        projectId: data.project.id,
        kind,
        roomId: room.id,
        systemCode: room.supplySystem?.trim() || undefined,
        payloadJson: JSON.stringify(payload),
      });
      setMessage(
        `Выбран ${kind === "heater" ? (r.item.medium === "electric" ? "электронагреватель" : "калорифер") : "охладитель"} ${r.item.model}.`,
      );
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const periodLoadsText = requirements.periodLoads
    .map((p) =>
      p.available
        ? `${AIR_PERIOD_LABELS[p.period]} — ${formatRu(kind === "heater" ? p.heatingKw : p.coolingKw, 2)} кВт`
        : `${AIR_PERIOD_LABELS[p.period]} — ошибка расчёта`,
    )
    .join("; ");

  return (
    <div>
      <h3>{kind === "heater" ? "Нагреватель (калорифер)" : "Охладитель"}</h3>
      <p className="muted small">Нагрузки по периодам года: {periodLoadsText}.</p>
      {saved && (
        <p className="ok small">
          Сохранённый подбор для помещения {saved.roomLabel}: {saved.selected.item.model} (
          {catalogManufacturer(saved.selected.item)}, {mediumLabel(saved.medium)}). Требуемая мощность{" "}
          {formatRu(saved.input.requiredPowerKw, 2)} кВт; расход воздуха {formatRu(saved.input.requiredAirflowM3h, 0)} м³/ч;
          скорость в сечении{" "}
          {saved.selected.faceVelocityMs !== null ? `${formatRu(saved.selected.faceVelocityMs, 2)} м/с` : "—"}; Δp по
          воздуху {saved.selected.airPressureDropPa !== null ? `${formatRu(saved.selected.airPressureDropPa, 1)} Па` : "—"}.
        </p>
      )}
      {!requirement || !input ? (
        <p className="muted small">
          По расчёту обработки воздуха {kind === "heater" ? "нагрев" : "охлаждение"} для помещения {room.number} ·{" "}
          {room.name} не требуется (нагрузка 0 кВт по всем периодам).
        </p>
      ) : (
        <>
          <p className="muted small">
            Определяющий период: <strong>{AIR_PERIOD_LABELS[requirement.governingPeriod]}</strong> ({requirement.stageTitle});
            воздух по i-d расчёту: {formatRu(requirement.airInletTC, 1)} °C / {formatRu(requirement.airInletHKJkg, 1)} кДж/кг →{" "}
            {formatRu(requirement.airOutletTC, 1)} °C / {formatRu(requirement.airOutletHKJkg, 1)} кДж/кг.
          </p>
          <p className="small">
            Требуемые параметры: мощность <strong>{formatRu(requirement.requiredPowerKw, 2)} кВт</strong>; расход воздуха{" "}
            <strong>{formatRu(requirement.requiredAirflowM3h, 0)} м³/ч</strong>;{" "}
            {kind === "heater" ? "расход теплоносителя" : "расход холодоносителя"}{" "}
            <strong>{formatRu(requirement.requiredWaterFlowM3h, 3)} м³/ч</strong> (для водяного аппарата; электрическому
            нагревателю теплоноситель не требуется).
          </p>
          <div className="form-row">
            <label>
              Среда (тип аппарата)
              <select value={mediumFilter} onChange={(e) => setMediumFilter(e.target.value as "" | CoilMedium)}>
                <option value="">Любой (водяной и электрический)</option>
                <option value="water">Водяной</option>
                <option value="electric">Электрический</option>
              </select>
            </label>
          </div>
          {evaluated.length === 0 ? (
            <p className="warn small">
              В каталогах нет позиций для {coilKindGenitive(kind)}. Требуемые параметры указаны выше; добавьте каталог
              калориферов и охладителей на вкладке «Каталоги».
            </p>
          ) : (
            <>
              <p className={okCount > 0 ? "ok small" : "warn small"}>
                Проверено позиций: {evaluated.length}, проходят проверки: {okCount}.
                {okCount === 0
                  ? " Подходящих позиций нет — причины и требуемые параметры указаны ниже."
                  : " Список отсортирован по запасу мощности."}
              </p>
              {okCount === 0 && (
                <ul className="checks">
                  {evaluated.slice(0, 8).map((r) => (
                    <li key={r.item.id} className="check-bad">
                      <span>✗</span> <strong>{r.item.model}</strong> ({mediumLabel(r.item.medium)}):{" "}
                      {r.issues.length > 0 ? r.issues.join(" ") : "не проходит проверки каталога."}
                    </li>
                  ))}
                </ul>
              )}
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Модель</th>
                      <th>Среда</th>
                      <th>Мощность, кВт</th>
                      <th>Расход воздуха, м³/ч</th>
                      <th>v в сечении, м/с</th>
                      <th>Δp воздуха, Па</th>
                      <th>Теплоноситель, м³/ч</th>
                      <th>Δp теплоносителя, кПа</th>
                      <th>Статус</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {evaluated.slice(0, 15).map((r) => (
                      <tr key={r.item.id} className={r.ok ? "" : "row-error"}>
                        <td>
                          <strong>{r.item.model}</strong>
                          <div className="muted small">
                            {catalogManufacturer(r.item)} · {r.item.airflowMinM3h}…{r.item.airflowMaxM3h} м³/ч;{" "}
                            {catalogSourceText(r.item)}
                          </div>
                        </td>
                        <td>{COIL_MEDIUM_LABELS[r.item.medium]}</td>
                        <td>
                          {formatRu(r.requiredPowerKw, 2)} / {formatRu(r.item.powerKw, 2)}
                          {r.powerMarginPercent !== null ? (
                            <div className="muted small">запас {formatRu(r.powerMarginPercent, 1)} %</div>
                          ) : null}
                        </td>
                        <td>
                          {formatRu(r.requiredAirflowM3h, 0)}
                          <div className="muted small">
                            {formatRu(r.item.airflowMinM3h, 0)}…{formatRu(r.item.airflowMaxM3h, 0)}
                          </div>
                        </td>
                        <td>{r.faceVelocityMs !== null ? formatRu(r.faceVelocityMs, 2) : "—"}</td>
                        <td>{r.airPressureDropPa !== null ? formatRu(r.airPressureDropPa, 1) : "—"}</td>
                        <td>
                          {r.item.medium === "electric"
                            ? "—"
                            : r.requiredWaterFlowM3h !== null
                              ? formatRu(r.requiredWaterFlowM3h, 3)
                              : "—"}
                        </td>
                        <td>{r.waterPressureDropKPa !== null ? formatRu(r.waterPressureDropKPa, 1) : "—"}</td>
                        <td className={r.ok ? "" : "warn"}>
                          {r.ok ? (
                            "✓ проходит проверки"
                          ) : (
                            <>
                              ✗ {r.issues[0] ?? "не проходит проверки"}
                              {r.issues.length > 1 && <div className="muted small">Ещё: {r.issues.slice(1).join(" ")}</div>}
                            </>
                          )}
                        </td>
                        <td className="actions">
                          <button className="primary" disabled={!r.ok || busy} onClick={() => void choose(r)}>
                            Выбрать
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {evaluated.length > 15 && (
            <p className="muted small">Показаны первые 15 позиций из {evaluated.length}.</p>
          )}
          {message && <p className="ok">{message}</p>}
          {error && <p className="warn">{error}</p>}
        </>
      )}
    </div>
  );
}
