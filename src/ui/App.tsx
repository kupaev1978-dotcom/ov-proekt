import { ENGINE_VERSION } from "../core/result";

const modules = [
  { name: "Влажный воздух и i-d процессы", status: "ядро готово", tests: "id.test.ts" },
  { name: "Воздухообмен помещения", status: "ядро готово", tests: "airExchange.test.ts" },
  { name: "Аэродинамика участка", status: "ядро готово", tests: "aerodynamics.test.ts" },
  { name: "Теплопотери и теплопоступления", status: "фаза 2", tests: "—" },
  { name: "Сеть воздуховодов и увязка", status: "фаза 4", tests: "—" },
  { name: "Каталоги и подбор оборудования", status: "фаза 5", tests: "—" },
  { name: "Дымоудаление", status: "фаза 6", tests: "—" },
  { name: "Подпор воздуха и МГН", status: "фаза 7", tests: "—" },
  { name: "Кондиционирование", status: "фаза 8", tests: "—" },
  { name: "Отчётность и обмен", status: "фаза 9", tests: "—" },
];

export default function App() {
  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>ОВ-Проект</h1>
          <p className="subtitle">Рабочее место инженера-проектировщика ОВ</p>
        </div>
        <span className="version">ядро {ENGINE_VERSION}</span>
      </header>

      <main className="app-main">
        <section className="card">
          <h2>Фаза 0. Фундамент</h2>
          <p>
            Каркас приложения, контракт результата расчёта, слой единиц, нормативные значения,
            схема данных и три модуля расчётного ядра с тестами.
          </p>
        </section>

        <section className="card">
          <h2>Модули расчётного ядра</h2>
          <ul className="module-list">
            {modules.map((m) => (
              <li key={m.name}>
                <span className="module-name">{m.name}</span>
                <span className={m.status === "ядро готово" ? "badge done" : "badge planned"}>{m.status}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Дальше</h2>
          <p>
            Фаза 1 — сквозной срез: проект → этаж → помещение → воздухообмен → печатный отчёт
            на демо-проекте. Экраны появятся в следующей фазе.
          </p>
        </section>
      </main>
    </div>
  );
}
