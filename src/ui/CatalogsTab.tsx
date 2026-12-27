import { useCallback, useEffect, useState } from "react";
import {
  CATALOG_KINDS,
  CATALOG_KIND_LABELS,
  COIL_KIND_LABELS,
  COIL_MEDIUM_LABELS,
  CURTAIN_MOUNTING_LABELS,
  CURTAIN_TYPE_LABELS,
  FAN_EXECUTION_LABELS,
  FAN_TYPE_LABELS,
  GRILLE_TYPE_LABELS,
  INDOOR_UNIT_TYPE_LABELS,
  VALVE_TYPE_LABELS,
  VRF_COMPONENT_LABELS,
  type CatalogItem,
  type CatalogKind,
  type CatalogRecord,
} from "../catalog/schema";
import {
  catalogTemplateCsv,
  catalogToCsv,
  catalogToJson,
  parseCatalogCsv,
  parseCatalogJson,
  parseCatalogXlsx,
} from "../catalog/io";
import { formatRu } from "../core/units";
import { catalogVerificationLabel, type CatalogVerificationStatus } from "../core/catalogRef";
import { deleteCatalog, isBuiltinCatalog, loadCatalogs, saveCatalog } from "../domain/catalogService";
import { computeVirtualWindow } from "./virtual";

interface ImportPassportForm {
  manufacturer: string;
  sourceUrl: string;
  revision: string;
  date: string;
  verifiedAt: string;
  status: CatalogVerificationStatus;
  demo: boolean;
}

const EMPTY_IMPORT_PASSPORT: ImportPassportForm = {
  manufacturer: "",
  sourceUrl: "",
  revision: "",
  date: "",
  verifiedAt: "",
  status: "needs_check",
  demo: false,
};

function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const NO_DATA = "нет данных";

function optRu(v: number | undefined | null, digits: number, unit = ""): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return NO_DATA;
  return `${formatRu(v, digits)}${unit ? ` ${unit}` : ""}`;
}

function itemSpecs(item: CatalogItem): string {
  switch (item.kind) {
    case "fan":
      return [
        `${FAN_TYPE_LABELS[item.fanType]} · ${FAN_EXECUTION_LABELS[item.execution]}`,
        `${formatRu(item.flowMaxM3h, 0)} м³/ч`,
        `${formatRu(item.pressureMaxPa, 0)} Па`,
        `КПД ${formatRu(item.efficiencyPeak * 100, 0)} %`,
        `${formatRu(item.motorPowerKw, 2)} кВт`,
        `${formatRu(item.rpm, 0)} об/мин`,
        `${formatRu(item.noiseDba, 0)} дБА`,
        `${formatRu(item.maxTempC, 0)} °C`,
        item.massKg ? `${formatRu(item.massKg, 0)} кг` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "ahu":
      return [
        `диапазон расхода ${optRu(item.flowMinM3h, 0)}…${optRu(item.flowMaxM3h, 0, "м³/ч")}`,
        `Lном: ${optRu(item.ratedFlowM3h, 0, "м³/ч")}`,
        `pмакс: ${optRu(item.maxPressurePa, 0, "Па")}`,
        `F: ${optRu(item.faceAreaM2, 3, "м²")}`,
        `v ≤ ${optRu(item.maxSectionVelocityMs, 1, "м/с")}`,
        `секций: ${item.sections.length}`,
        item.recoveryEfficiency !== undefined ? `КПД рекуперации ${formatRu(item.recoveryEfficiency * 100, 0)} %` : "",
        item.massKg ? `${formatRu(item.massKg, 0)} кг` : "",
        item.priceRub !== undefined ? `${formatRu(item.priceRub, 0)} ₽` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "grille":
      return [
        GRILLE_TYPE_LABELS[item.grilleType],
        `${item.widthMm}×${item.heightMm} мм`,
        `Fжив ${formatRu(item.freeAreaM2, 3)} м²`,
        `Lном ${formatRu(item.ratedFlowM3h, 0)} м³/ч`,
        `Δp ${formatRu(item.pressureDropPa, 0)} Па`,
        `v ≤ ${formatRu(item.maxVelocityMs, 1)} м/с`,
        `${formatRu(item.noiseDba, 0)} дБА`,
        item.throwM ? `дальнобойность ${formatRu(item.throwM, 1)} м` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "valve":
      return [
        VALVE_TYPE_LABELS[item.valveType],
        item.diameterMm
          ? `⌀${item.diameterMm} мм`
          : item.widthMm && item.heightMm
            ? `${item.widthMm}×${item.heightMm} мм`
            : "размеры: нет данных",
        item.fireResistanceClass ? `класс ${item.fireResistanceClass}` : "",
        item.kvM3h !== undefined ? `Kvs ${formatRu(item.kvM3h, 2)} м³/ч` : "Kv: нет данных",
        item.settingCurve && item.settingCurve.length >= 2 ? `настройка: ${item.settingCurve.length} точек` : "",
        item.pressureDropPa !== undefined ? `Δp ${formatRu(item.pressureDropPa, 0)} Па` : "Δp: нет данных",
        item.actuator ?? "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "filter": {
      const dims =
        item.widthMm && item.heightMm
          ? `${item.widthMm}×${item.heightMm}${item.depthMm ? `×${item.depthMm}` : ""} мм`
          : "габариты: нет данных";
      return [
        `класс ${item.filterClass}`,
        dims,
        `F ${optRu(item.faceAreaM2, 3, "м²")}`,
        `Lном ${optRu(item.ratedFlowM3h, 0, "м³/ч")}`,
        item.initialPressurePa !== undefined || item.finalPressurePa !== undefined
          ? `Δp ${optRu(item.initialPressurePa, 0)}/${optRu(item.finalPressurePa, 0)} Па`
          : "Δp: нет данных",
        item.dustCapacityG ? `пылеёмкость ${formatRu(item.dustCapacityG, 0)} г` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "silencer":
      return [
        item.shape === "round"
          ? `круглый ⌀${item.diameterMm ?? "—"} мм`
          : item.shape === "rect"
            ? `прямоугольный ${item.widthMm ?? "—"}×${item.heightMm ?? "—"} мм`
            : "форма: нет данных",
        `L ${item.lengthMm} мм`,
        `Lном ${optRu(item.ratedFlowM3h, 0, "м³/ч")}`,
        `Δp ${optRu(item.pressureDropPa, 0, "Па")}`,
        item.noiseReductionDba !== undefined ? `−${formatRu(item.noiseReductionDba, 0)} дБА` : "снижение шума: нет данных",
      ]
        .filter(Boolean)
        .join(" · ");
    case "coil":
      return [
        `${COIL_KIND_LABELS[item.coilKind]} · ${COIL_MEDIUM_LABELS[item.medium]}`,
        `Q ${formatRu(item.powerKw, 2)} кВт`,
        `Lном ${formatRu(item.ratedAirflowM3h, 0)} м³/ч`,
        `диапазон ${formatRu(item.airflowMinM3h, 0)}…${formatRu(item.airflowMaxM3h, 0)} м³/ч`,
        `F ${formatRu(item.faceAreaM2, 3)} м²`,
        `v ≤ ${formatRu(item.maxFaceVelocityMs, 1)} м/с`,
        `Δp возд. ${formatRu(item.airPressureDropPa, 0)} Па`,
        item.medium === "water" && item.waterFlowM3h !== undefined
          ? `теплоноситель ${formatRu(item.waterFlowM3h, 2)} м³/ч`
          : "",
        item.medium === "water" && item.waterPressureDropKPa !== undefined
          ? `Δp т/н ${formatRu(item.waterPressureDropKPa, 1)} кПа`
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "split":
      return [
        `${INDOOR_UNIT_TYPE_LABELS[item.indoorUnitType]}${item.multiSplit ? ` · мультисплит на ${item.maxIndoorUnits}` : ""}`,
        `Q_хол ${formatRu(item.coolingKw, 1)} кВт`,
        `Q_тепл ${formatRu(item.heatingKw, 1)} кВт`,
        `N ${formatRu(item.powerCoolingKw, 2)} кВт`,
        item.eer ? `EER ${formatRu(item.eer, 2)}` : "",
        `L ${formatRu(item.airflowM3h, 0)} м³/ч`,
        `шум ${formatRu(item.noiseIndoorDba, 0)} дБА`,
        item.maxPipeLengthM ? `трасса ≤ ${formatRu(item.maxPipeLengthM, 0)} м` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "vrf":
      return [
        VRF_COMPONENT_LABELS[item.component],
        item.indoorUnitType ? INDOOR_UNIT_TYPE_LABELS[item.indoorUnitType] : "",
        `Q_хол ${formatRu(item.coolingKw, 1)} кВт`,
        `Q_тепл ${formatRu(item.heatingKw, 1)} кВт`,
        item.maxIndoorUnits ? `до ${item.maxIndoorUnits} внутр. блоков` : "",
        item.maxPipeLengthM ? `трасса ≤ ${formatRu(item.maxPipeLengthM, 0)} м` : "",
        item.maxConnectionRatio ? `K_подкл ≤ ${formatRu(item.maxConnectionRatio, 2)}` : "",
        item.noiseDba ? `шум ${formatRu(item.noiseDba, 0)} дБА` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "chiller":
      return [
        item.compressorType ?? "",
        `Q_хол ${formatRu(item.coolingKw, 0)} кВт`,
        item.heatingKw ? `Q_тепл ${formatRu(item.heatingKw, 0)} кВт` : "",
        `N ${formatRu(item.powerCoolingKw, 1)} кВт`,
        item.eer ? `EER ${formatRu(item.eer, 2)}` : "",
        item.waterFlowM3h ? `G_воды ${formatRu(item.waterFlowM3h, 1)} м³/ч` : "",
        item.minOutdoorTempC !== undefined ? `t_н ${formatRu(item.minOutdoorTempC, 0)}…${formatRu(item.maxOutdoorTempC ?? 0, 0)} °C` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "fanCoil":
      return [
        INDOOR_UNIT_TYPE_LABELS[item.fcType],
        `Q_хол ${formatRu(item.coolingKw, 1)} кВт`,
        `Q_тепл ${formatRu(item.heatingKw, 1)} кВт`,
        `L ${formatRu(item.airflowM3h, 0)} м³/ч`,
        `G_воды ${formatRu(item.waterFlowM3h, 2)} м³/ч`,
        `Δp ${formatRu(item.waterPressureDropKPa, 1)} кПа`,
        `шум ${formatRu(item.noiseDba, 0)} дБА`,
      ]
        .filter(Boolean)
        .join(" · ");
    case "pump":
      return [
        `Q ${formatRu(item.flowM3h, 1)} м³/ч`,
        `H ${formatRu(item.headM, 1)} м`,
        `N ${formatRu(item.powerKw, 2)} кВт`,
        `η ${formatRu(item.efficiency * 100, 0)} %`,
        `точек кривой: ${item.curve.length}`,
      ]
        .filter(Boolean)
        .join(" · ");
    case "curtain":
      return [
        CURTAIN_TYPE_LABELS[item.curtainType],
        CURTAIN_MOUNTING_LABELS[item.mounting],
        `проём ≤ ${formatRu(item.maxDoorWidthM, 1)}×${formatRu(item.maxDoorHeightM, 1)} м`,
        `Q_тепл ${formatRu(item.heatingKw, 1)} кВт`,
        `L ${formatRu(item.airflowM3h, 0)} м³/ч`,
        item.noiseDba ? `шум ${formatRu(item.noiseDba, 0)} дБА` : "",
      ]
        .filter(Boolean)
        .join(" · ");
  }
}

export default function CatalogsTab() {
  const [catalogs, setCatalogs] = useState<CatalogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<CatalogKind>("fans");
  const [message, setMessage] = useState<string | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [openCatalogId, setOpenCatalogId] = useState<string | null>(null);
  const [scrollTops, setScrollTops] = useState<Record<string, number>>({});
  const [importPassport, setImportPassport] = useState<ImportPassportForm>(EMPTY_IMPORT_PASSPORT);

  const reload = useCallback(async () => {
    setLoading(true);
    const list = await loadCatalogs();
    setCatalogs(list);
    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    setIssues([]);
    const lower = file.name.toLowerCase();
    const baseName = file.name.replace(/\.(csv|xlsx|json|txt)$/i, "");
    const meta = {
      name: baseName,
      manufacturer: importPassport.manufacturer.trim() || undefined,
      sourceUrl: importPassport.sourceUrl.trim() || undefined,
      version: importPassport.revision.trim() || undefined,
      documentRevision: importPassport.revision.trim() || undefined,
      date: importPassport.date.trim() || undefined,
      verifiedAt: importPassport.verifiedAt.trim() || undefined,
      verificationStatus: importPassport.status,
      demo: importPassport.demo,
    };
    try {
      let result;
      if (lower.endsWith(".json")) {
        const text = await file.text();
        result = parseCatalogJson(text, meta);
      } else if (lower.endsWith(".xlsx")) {
        const buf = await file.arrayBuffer();
        result = await parseCatalogXlsx(kind, buf, meta);
      } else {
        const text = await file.text();
        result = parseCatalogCsv(kind, text, meta);
      }
      setIssues(result.issues);
      const created = [result.catalog, ...(result.additionalCatalogs ?? [])].filter(
        (c): c is CatalogRecord => Boolean(c),
      );
      if (created.length > 0) {
        for (const cat of created) await saveCatalog(cat);
        setMessage(
          created.length === 1
            ? `Импортирован каталог «${created[0]!.name}»: позиций ${created[0]!.items.length} (${CATALOG_KIND_LABELS[created[0]!.kind]}; ${catalogVerificationLabel(created[0]!.verificationStatus)}${created[0]!.demo ? ", демо" : ""}).`
            : `Импорт разделён на отдельные каталоги (${created.length}) — проверенные и требующие сверки не смешиваются: ${created.map((c) => `«${c.name}» — ${c.items.length}`).join("; ")}.`,
        );
        setKind(created[0]!.kind);
        setOpenCatalogId(created[0]!.id);
        await reload();
      }
    } catch (err) {
      setIssues([err instanceof Error ? err.message : String(err)]);
    }
  };

  const removeCatalog = async (id: string, name: string) => {
    if (!window.confirm(`Удалить пользовательский каталог «${name}»?`)) return;
    await deleteCatalog(id);
    setMessage(null);
    setIssues([]);
    await reload();
  };

  const kindCatalogs = catalogs.filter((c) => c.kind === kind);
  const openCatalog = kindCatalogs.find((c) => c.id === openCatalogId) ?? null;

  return (
    <>
      <section className="card">
        <h2>Каталоги оборудования</h2>
        <p className="muted small">
          Встроенные проверенные каталоги и демонстрационные каталоги (пометка «демо», синтетические данные), а также
          загруженные вами каталоги производителей. Данные хранятся локально в браузере; импорт — CSV, XLSX или JSON по
          шаблону. Паспорт источника (производитель, ссылка, ревизия/дата, дата и статус проверки, признак «демо»)
          сохраняется при импорте и экспорте; проверенные и непроверенные позиции при импорте разделяются по разным
          каталогам.
        </p>

        <h3>Паспорт импортируемого каталога</h3>
        <div className="form-row">
          <label>
            Производитель
            <input
              value={importPassport.manufacturer}
              onChange={(e) => setImportPassport((p) => ({ ...p, manufacturer: e.target.value }))}
              placeholder="Например, ООО «Производитель»"
            />
          </label>
          <label>
            Ссылка на официальный источник
            <input
              value={importPassport.sourceUrl}
              onChange={(e) => setImportPassport((p) => ({ ...p, sourceUrl: e.target.value }))}
              placeholder="https://…"
            />
          </label>
          <label>
            Ревизия документа
            <input
              value={importPassport.revision}
              onChange={(e) => setImportPassport((p) => ({ ...p, revision: e.target.value }))}
              placeholder="Например, 2025-01"
            />
          </label>
        </div>
        <div className="form-row">
          <label>
            Дата документа
            <input
              value={importPassport.date}
              onChange={(e) => setImportPassport((p) => ({ ...p, date: e.target.value }))}
              placeholder="ГГГГ-ММ-ДД"
            />
          </label>
          <label>
            Дата проверки
            <input
              value={importPassport.verifiedAt}
              onChange={(e) => setImportPassport((p) => ({ ...p, verifiedAt: e.target.value }))}
              placeholder="ГГГГ-ММ-ДД"
            />
          </label>
          <label>
            Статус проверки
            <select
              value={importPassport.status}
              onChange={(e) => setImportPassport((p) => ({ ...p, status: e.target.value as CatalogVerificationStatus }))}
            >
              <option value="needs_check">требует сверки</option>
              <option value="verified">проверено</option>
            </select>
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={importPassport.demo}
              onChange={(e) => setImportPassport((p) => ({ ...p, demo: e.target.checked }))}
            />
            Демо-каталог
          </label>
        </div>
        <p className="muted small">
          Поля паспорта из колонок CSV/XLSX («Производитель», «Ссылка на источник», «Ревизия документа», «Дата
          проверки», «Статус проверки», «Демо») и из meta JSON имеют приоритет над значениями формы.
        </p>

        <h3>Импорт каталога</h3>
        <div className="form-row">
          <label>
            Вид каталога (для CSV и XLSX)
            <select value={kind} onChange={(e) => { setKind(e.target.value as CatalogKind); setOpenCatalogId(null); }}>
              {CATALOG_KINDS.map((k) => (
                <option key={k} value={k}>
                  {CATALOG_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Файл каталога (.json, .csv, .xlsx)
            <input
              type="file"
              accept=".json,.csv,.xlsx,.txt"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.currentTarget.value = "";
                void onFile(f);
              }}
            />
          </label>
        </div>
        <div className="form-row">
          <button
            onClick={() =>
              downloadText(`shablon-kataloga-${kind}.csv`, catalogTemplateCsv(kind), "text/csv;charset=utf-8")
            }
          >
            Скачать шаблон CSV ({CATALOG_KIND_LABELS[kind].toLowerCase()})
          </button>
        </div>
        <p className="muted small">
          CSV/XLSX: первая строка — заголовки колонок шаблона (включая производителя, ссылку на источник, ревизию,
          дату и статус проверки, признак «демо»). Строки шаблона демонстрационные (колонка «Демо» = «да», статус
          «требует сверки») — при заполнении укажите свои данные и статус проверки. Для вентилятора кривая Q–H задаётся
          в колонке «Кривая Q–H» строкой вида «0:1200:10; 800:900:62; 2000:200:55» (Q м³/ч : напор Па : КПД %). JSON:
          объект вида{" "}
          {"{ kind, meta: { name, manufacturer, source, sourceUrl, date, version, verifiedAt, verificationStatus, demo }, items: [...] }"}.
        </p>
        {message && <p className="ok">{message}</p>}
        {issues.length > 0 && (
          <ul className="issues">
            {issues.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Просмотр каталогов</h2>
        <div className="tabs">
          {CATALOG_KINDS.map((k) => (
            <button
              key={k}
              className={kind === k ? "active" : ""}
              onClick={() => {
                setKind(k);
                setOpenCatalogId(null);
              }}
            >
              {CATALOG_KIND_LABELS[k]}
            </button>
          ))}
        </div>
        {loading ? (
          <p className="muted">Загрузка…</p>
        ) : kindCatalogs.length === 0 ? (
          <p className="muted">В этом виде каталогов пока нет.</p>
        ) : (
          kindCatalogs.map((cat) => {
            const isOpen = openCatalog?.id === cat.id || (!openCatalog && cat === kindCatalogs[0]);
            const scrollTop = scrollTops[cat.id] ?? 0;
            const vwin = computeVirtualWindow({
              count: cat.items.length,
              rowHeight: 72,
              scrollTop,
              viewportHeight: 520,
              overscan: 6,
              maxRows: 80,
            });
            const visibleItems = vwin.virtualized ? cat.items.slice(vwin.start, vwin.end) : cat.items;
            return (
              <div className="catalog-block" key={cat.id}>
                <div className="catalog-head">
                  <div>
                    <strong>{cat.name}</strong>{" "}
                    {cat.demo ? (
                      <span className="badge-demo">демо</span>
                    ) : isBuiltinCatalog(cat.id) ? (
                      <span className="badge-verified">встроенный</span>
                    ) : (
                      <span className="badge-user">пользовательский</span>
                    )}{" "}
                    <span className={cat.verificationStatus === "verified" ? "badge-verified" : "badge-check"}>
                      {catalogVerificationLabel(cat.verificationStatus)}
                    </span>
                    <div className="muted small">
                      Производитель: {cat.manufacturer || "—"} · источник: {cat.source}
                      {cat.sourceUrl ? (
                        <>
                          {" "}·{" "}
                          <a href={cat.sourceUrl} target="_blank" rel="noreferrer">
                            {cat.sourceUrl}
                          </a>
                        </>
                      ) : null}
                    </div>
                    <div className="muted small">
                      Ревизия: {cat.version ?? "—"} · дата документа: {cat.date} · дата проверки: {cat.verifiedAt ?? "—"}
                      {cat.checksum ? ` · к/с ${cat.checksum}` : ""} · позиций: {cat.items.length}
                    </div>
                  </div>
                  <div className="catalog-actions">
                    <button
                      onClick={() => {
                        setOpenCatalogId(isOpen ? null : cat.id);
                      }}
                    >
                      {isOpen ? "Свернуть" : "Показать"}
                    </button>
                    <button
                      onClick={() =>
                        downloadText(`${cat.id}.json`, catalogToJson(cat), "application/json;charset=utf-8")
                      }
                    >
                      JSON
                    </button>
                    <button
                      onClick={() => downloadText(`${cat.id}.csv`, catalogToCsv(cat), "text/csv;charset=utf-8")}
                    >
                      CSV
                    </button>
                    {!isBuiltinCatalog(cat.id) && (
                      <button onClick={() => void removeCatalog(cat.id, cat.name)}>Удалить</button>
                    )}
                  </div>
                </div>
                {isOpen && (
                  <div
                    className="table-wrap"
                    style={vwin.virtualized ? { maxHeight: 560, overflowY: "auto" } : undefined}
                    onScroll={
                      vwin.virtualized
                        ? (e) => setScrollTops((prev) => ({ ...prev, [cat.id]: e.currentTarget.scrollTop }))
                        : undefined
                    }
                  >
                    {vwin.virtualized && (
                      <p className="muted small">
                        Показаны строки {vwin.start + 1}–{vwin.end} из {cat.items.length} (таблица прокручивается).
                      </p>
                    )}
                    <table className={vwin.virtualized ? "table table-virtual-catalog" : "table"}>
                      <thead>
                        <tr>
                          <th>Модель</th>
                          <th>Характеристики</th>
                          <th>Цена, ₽</th>
                        </tr>
                      </thead>
                      <tbody>
                        {vwin.virtualized && vwin.topSpacerHeight > 0 && (
                          <tr aria-hidden="true">
                            <td colSpan={3} style={{ height: vwin.topSpacerHeight, padding: 0, border: "none" }} />
                          </tr>
                        )}
                        {visibleItems.map((item) => (
                          <tr key={item.id}>
                            <td>
                              <strong>{item.model}</strong>
                              <div className="muted small">
                                {item.manufacturer && item.manufacturer !== item.brand
                                  ? `${item.manufacturer} · ${item.brand}`
                                  : item.brand}
                              </div>
                            </td>
                            <td className="basis">
                              <div className="clamp-2">
                                {itemSpecs(item)}
                                {item.notes ? <div className="muted small">{item.notes}</div> : null}
                              </div>
                            </td>
                            <td>{item.priceRub !== undefined ? formatRu(item.priceRub, 0) : NO_DATA}</td>
                          </tr>
                        ))}
                        {vwin.virtualized && vwin.bottomSpacerHeight > 0 && (
                          <tr aria-hidden="true">
                            <td colSpan={3} style={{ height: vwin.bottomSpacerHeight, padding: 0, border: "none" }} />
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </>
  );
}
