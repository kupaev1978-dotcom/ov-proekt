import { useMemo, useState } from "react";
import { formatRu } from "../core/units";
import { buildEnergyEfficiency } from "../domain/energyEfficiency";
import { normalizeEnergySettings, readEnergySettings, type ProjectEnergySettings } from "../domain/energySettings";
import { buildEnergyEfficiencySheet } from "../domain/projectExport";
import { updateProject, type ProjectData } from "../domain/projectService";
import { writeXlsx } from "../io/xlsxWrite";
import { energyMonthlyChartSvg } from "../report/charts";
import NumberField from "./NumberField";

function downloadBytes(bytes: Uint8Array, fileName: string, mime: string): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function checkClass(ok: boolean | null): string {
  return ok === null ? "check-muted" : ok ? "check-ok" : "check-bad";
}

function checkMark(ok: boolean | null): string {
  return ok === null ? "—" : ok ? "✓" : "✗";
}

export default function EnergyTab({
  data,
  onChanged,
  onOpenReport,
}: {
  data: ProjectData;
  onChanged?: () => Promise<void>;
  onOpenReport?: () => void;
}) {
  const [settings, setSettings] = useState<ProjectEnergySettings>(() => readEnergySettings(data.project));
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [excelMessage, setExcelMessage] = useState<string | null>(null);
  const [excelError, setExcelError] = useState<string | null>(null);
  const assessment = useMemo(() => buildEnergyEfficiency(data, settings), [data, settings]);

  const patch = (part: Partial<ProjectEnergySettings>) => {
    setSettings((prev) => normalizeEnergySettings({ ...prev, ...part }));
  };

  const saveSettings = async (): Promise<boolean> => {
    setSettingsError(null);
    setSettingsMessage(null);
    try {
      const normalized = normalizeEnergySettings(settings);
      await updateProject(data.project.id, { energy: normalized });
      setSettings(normalized);
      setSettingsMessage("Настройки расчёта сохранены в проекте и будут использованы в отчёте и Excel.");
      if (onChanged) await onChanged();
      return true;
    } catch (e) {
      setSettingsError(e instanceof Error ? e.message : String(e));
      return false;
    }
  };

  const goReport = async () => {
    const ok = await saveSettings();
    if (ok && onOpenReport) onOpenReport();
  };

  const saveExcel = async () => {
    setExcelError(null);
    setExcelMessage(null);
    try {
      const normalized = normalizeEnergySettings(settings);
      await updateProject(data.project.id, { energy: normalized });
      const bytes = writeXlsx([buildEnergyEfficiencySheet(data, normalized)]);
      const fileName = "ov-proekt-energoeffektivnost.xlsx";
      downloadBytes(
        bytes,
        fileName,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      setExcelMessage(`Лист Excel с расчётом энергоэффективности сформирован: ${fileName}`);
      if (onChanged) await onChanged();
    } catch (e) {
      setExcelError(e instanceof Error ? e.message : String(e));
    }
  };

  const sfpCheck = assessment.checks.find((c) => c.code === "sfp");
  const annualCheck = assessment.checks.find((c) => c.code === "annualSpecific");
  const recoveryCheck = assessment.checks.find((c) => c.code === "recovery");

  return (
    <>
    <section className="card">
      <h2>Энергоэффективность и годовое энергопотребление</h2>
      <p className="muted small">
        Расчёт удельной мощности вентиляторов (SFP), годового потребления электроэнергии системами вентиляции и
        кондиционирования по климатическим данным и режиму работы, экономии от рекуперации теплоты и сравнение с
        целевыми удельными показателями. Климат: {assessment.climateCity}. Целевые показатели — справочные ориентиры
        и требуют сверки с проектом и действующими нормативами. Режим работы и коэффициенты — в карточке ниже.
      </p>

      <div className="stat-grid energy-stats">
        <div className="stat-card">
          <div className="muted small">Удельная мощность вентиляторов (SFP)</div>
          <div className="stat-value energy-stat-value">{formatRu(assessment.specificFanPowerKwPerM3s, 2)}</div>
          <div className="muted small">
            кВт/(м³/с) · цель ≤ {formatRu(assessment.targets.sfpMaxKwPerM3s, 1)} (требует сверки)
          </div>
          <div className="muted small">{sfpCheck?.ok === null ? "нет данных" : sfpCheck?.ok ? "в пределах цели" : "выше цели"}</div>
        </div>
        <div className="stat-card">
          <div className="muted small">Годовое потребление электроэнергии</div>
          <div className="stat-value energy-stat-value">{formatRu(assessment.annualTotalKwh, 0)}</div>
          <div className="muted small">кВт·ч/год</div>
          <div className="muted small">
            вентиляторы {formatRu(assessment.annualFanKwh, 0)} · нагрев {formatRu(assessment.annualHeatingKwh, 0)} · охлаждение{" "}
            {formatRu(assessment.annualCoolingKwh, 0)}
          </div>
        </div>
        <div className="stat-card">
          <div className="muted small">Экономия от рекуперации теплоты</div>
          <div className="stat-value energy-stat-value">{formatRu(assessment.annualRecoverySavingKwh, 0)}</div>
          <div className="muted small">кВт·ч/год</div>
          <div className="muted small">
            КПД рекуперации {formatRu(assessment.maxRecoveryEfficiency * 100, 0)} % ·{" "}
            {recoveryCheck?.ok === null ? "нет данных" : recoveryCheck?.ok ? "цель выполняется" : "ниже цели"}
          </div>
        </div>
      </div>

      {assessment.missingData.length > 0 && (
        <ul className="issues">
          {assessment.missingData.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}

      <h3>Системы и годовое потребление</h3>
      {assessment.systems.length === 0 ? (
        <p className="muted">Системы вентиляции не заданы — добавьте помещения с расходами или сети воздуховодов.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Система</th>
                <th>Тип</th>
                <th>Расход, м³/ч</th>
                <th>Напор, Па</th>
                <th>SFP, кВт/(м³/с)</th>
                <th>Вентиляторы, кВт·ч/год</th>
                <th>Нагрев, кВт·ч/год</th>
                <th>Охлаждение, кВт·ч/год</th>
                <th>Рекуперация, кВт·ч/год</th>
                <th>Итого, кВт·ч/год</th>
                <th>Проверка</th>
              </tr>
            </thead>
            <tbody>
              {assessment.systems.map((s) => (
                <tr key={`${s.kind}:${s.code}`} className={s.checkOk === false ? "row-error" : ""}>
                  <td>{s.code}</td>
                  <td>{s.kind === "supply" ? "приточная" : "вытяжная"}</td>
                  <td>{formatRu(s.flowM3h, 0)}</td>
                  <td title={s.pressureSource === "default" ? "Напор принят условно — нет сети и подбора" : undefined}>
                    {formatRu(s.pressurePa, 0)}
                    {s.pressureSource === "default" ? " (усл.)" : ""}
                  </td>
                  <td>{formatRu(s.specificFanPowerKwPerM3s, 2)}</td>
                  <td>{formatRu(s.annualFanKwh, 0)}</td>
                  <td>{formatRu(s.annualHeatingKwh, 0)}</td>
                  <td>{formatRu(s.annualCoolingKwh, 0)}</td>
                  <td>{formatRu(s.annualRecoverySavingKwh, 0)}</td>
                  <td>{formatRu(s.annualTotalKwh, 0)}</td>
                  <td className="basis">
                    <span className={s.checkOk === null ? "badge-muted" : s.checkOk ? "ok" : "warn"}>
                      {s.checkOk === null ? "нет данных" : s.checkOk ? "в пределах цели" : "выше цели"}
                    </span>
                    <div className="muted small">{s.checkMessage}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>Потребление по месяцам</h3>
      <div
        className="chart-box energy-chart"
        dangerouslySetInnerHTML={{ __html: energyMonthlyChartSvg(assessment.monthly) }}
      />

      <h3>Проверка целевых показателей</h3>
      <ul className="checks">
        {assessment.checks.map((c) => (
          <li key={c.code} className={checkClass(c.ok)}>
            <span>{checkMark(c.ok)}</span> <strong>{c.title}</strong>: {c.valueText} (цель {c.targetText}) — {c.message}{" "}
            <span className="badge-check">требует сверки</span>
          </li>
        ))}
      </ul>
      {annualCheck && <p className="muted small">{annualCheck.message}</p>}

      <div className="form-row energy-actions">
        <button className="primary" onClick={() => void goReport()} disabled={!onOpenReport}>
          В отчёт
        </button>
        <button className="primary" onClick={() => void saveExcel()}>
          Скачать Excel (.xlsx)
        </button>
      </div>
      {excelMessage && <p className="ok small">{excelMessage}</p>}
      {excelError && <p className="warn small">{excelError}</p>}

      <details className="muted small">
        <summary>Допущения и примечания расчёта</summary>
        <ul className="issues">
          {assessment.assumptions.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      </details>
    </section>

    <section className="card">
      <h2>Режим работы и коэффициенты расчёта</h2>
      <p className="muted small">
        Параметры сохраняются в проекте и используются в расчёте на этом экране, в отчёте и листе Excel.
      </p>
      <div className="form-row">
        <NumberField
          label="Часов работы в сутки"
          value={settings.hoursPerDay}
          onChange={(n) => patch({ hoursPerDay: n })}
          hint="Режим работы систем: часов в сутки"
        />
        <NumberField
          label="Дней работы в неделю"
          value={settings.daysPerWeek}
          onChange={(n) => patch({ daysPerWeek: n })}
          hint="Режим работы систем: дней в неделю"
        />
        <NumberField
          label="Коэффициент загрузки вентиляторов"
          value={settings.fanLoadFactor}
          onChange={(n) => patch({ fanLoadFactor: n })}
          hint="Средняя доля загрузки вентиляторов 0…1"
        />
        <NumberField
          label="COP нагрева"
          value={settings.heatingCop}
          onChange={(n) => patch({ heatingCop: n })}
          hint="1 — электронагрев; 2,5–4 — тепловой насос"
        />
        <NumberField
          label="COP охлаждения"
          value={settings.coolingCop}
          onChange={(n) => patch({ coolingCop: n })}
          hint="Холодильный коэффициент охлаждения"
        />
        <NumberField
          label="t внутреннего воздуха, °C"
          value={settings.indoorTempC}
          onChange={(n) => patch({ indoorTempC: n })}
        />
        <NumberField
          label="t приточного воздуха, °C"
          value={settings.supplyTempC}
          onChange={(n) => patch({ supplyTempC: n })}
        />
        <button onClick={() => void saveSettings()}>Сохранить настройки</button>
      </div>
      {settingsMessage && <p className="ok small">{settingsMessage}</p>}
      {settingsError && <p className="warn small">{settingsError}</p>}
    </section>
    </>
  );
}
