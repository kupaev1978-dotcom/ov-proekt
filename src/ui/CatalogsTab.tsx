import { useCallback, useEffect, useState } from "react";
import {
  CATALOG_KINDS,
  CATALOG_KIND_LABELS,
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
import { deleteCatalog, loadCatalogs, saveCatalog } from "../domain/catalogService";
import { computeVirtualWindow } from "./virtual";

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
        `Lном ${formatRu(item.ratedFlowM3h, 0)} м³/ч (${formatRu(item.flowMinM3h, 0)}…${formatRu(item.flowMaxM3h, 0)})`,
        `pмакс ${formatRu(item.maxPressurePa, 0)} Па`,
        `F ${formatRu(item.faceAreaM2, 3)} м²`,
        `v ≤ ${formatRu(item.maxSectionVelocityMs, 1)} м/с`,
        `секций: ${item.sections.length}`,
        item.massKg ? `${formatRu(item.massKg, 0)} кг` : "",
        item.priceRub ? `${formatRu(item.priceRub, 0)} ₽` : "",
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
        item.diameterMm ? `⌀${item.diameterMm} мм` : item.widthMm && item.heightMm ? `${item.widthMm}×${item.heightMm} мм` : "",
        item.fireResistanceClass ? `класс ${item.fireResistanceClass}` : "",
        item.pressureDropPa !== undefined ? `Δp ${formatRu(item.pressureDropPa, 0)} Па` : "",
        item.actuator ?? "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "filter":
      return [
        `класс ${item.filterClass}`,
        `${item.widthMm}×${item.heightMm}×${item.depthMm ?? "—"} мм`,
        `F ${formatRu(item.faceAreaM2, 3)} м²`,
        `Lном ${formatRu(item.ratedFlowM3h, 0)} м³/ч`,
        `Δp ${formatRu(item.initialPressurePa, 0)}/${formatRu(item.finalPressurePa, 0)} Па`,
        item.dustCapacityG ? `пылеёмкость ${formatRu(item.dustCapacityG, 0)} г` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "silencer":
      return [
        item.shape === "round" ? `круглый ⌀${item.diameterMm ?? "—"} мм` : `прямоугольный ${item.widthMm ?? "—"}×${item.heightMm ?? "—"} мм`,
        `L ${item.lengthMm} мм`,
        `Lном ${formatRu(item.ratedFlowM3h, 0)} м³/ч`,
        `Δp ${formatRu(item.pressureDropPa, 0)} Па`,
        item.noiseReductionDba ? `−${formatRu(item.noiseReductionDba, 0)} дБА` : "",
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
    const meta = { name: baseName, source: `Импорт из файла ${file.name}` };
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
      if (result.catalog) {
        await saveCatalog(result.catalog);
        setMessage(
          `Импортирован каталог «${result.catalog.name}»: позиций ${result.catalog.items.length} (${CATALOG_KIND_LABELS[result.catalog.kind]}).`,
        );
        setKind(result.catalog.kind);
        setOpenCatalogId(result.catalog.id);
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
          Встроенные демонстрационные каталоги (пометка «демо») и загруженные вами каталоги производителей.
          Данные хранятся локально в браузере; импорт — CSV, XLSX или JSON по шаблону.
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
          CSV/XLSX: первая строка — заголовки колонок шаблона. Для вентилятора кривая Q–H задаётся в колонке
          «Кривая Q–H» строкой вида «0:1200:10; 800:900:62; 2000:200:55» (Q м³/ч : напор Па : КПД %). JSON:
          объект вида {"{ kind, meta: { name, source, date }, items: [...] }"}.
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
                    {cat.demo ? <span className="badge-demo">демо</span> : <span className="badge-user">пользовательский</span>}
                    <div className="muted small">
                      {cat.source} · {cat.date}
                      {cat.version ? ` · v${cat.version}` : ""}
                      {cat.checksum ? ` · ${cat.checksum}` : ""} · позиций: {cat.items.length}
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
                    {!cat.demo && (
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
                              <div className="muted small">{item.brand}</div>
                            </td>
                            <td className="basis">
                              <div className="clamp-2">
                                {itemSpecs(item)}
                                {item.notes ? <div className="muted small">{item.notes}</div> : null}
                              </div>
                            </td>
                            <td>{item.priceRub ? formatRu(item.priceRub, 0) : "—"}</td>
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
