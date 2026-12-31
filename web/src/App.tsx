import { useEffect, useState } from "react";
import { api } from "./api";
import { Summary } from "./views/Summary";
import { Composition } from "./views/Composition";
import { Returns } from "./views/Returns";
import { ValueContrib } from "./views/ValueContrib";
import { Annual } from "./views/Annual";
import { Structure } from "./views/Structure";
import { Rebalance } from "./views/Rebalance";
import { Tags } from "./views/Tags";
import { Operations } from "./views/Operations";
import { Import } from "./views/Import";
import { Pit38 } from "./views/Pit38";
import {
  ArrowLeftRight,
  BarChart3,
  Landmark,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ChartPie,
  Layers,
  LayoutDashboard,
  LineChart,
  ListOrdered,
  Scale,
  Tags as TagsIcon,
  TrendingUp,
  Upload,
  type LucideIcon,
} from "lucide-react";

// menu sections, in display order
const SECTIONS = [
  { id: "info", label: "Portfel" },
  { id: "rebalance", label: "Rebalancing" },
  { id: "tax", label: "Podatki" },
  { id: "data", label: "Dane i ustawienia" },
] as const;

const VIEWS = [
  {
    id: "summary",
    section: "info",
    icon: LayoutDashboard,
    label: "Podsumowanie",
    perPortfolio: false,
  },
  {
    id: "composition",
    section: "info",
    icon: ChartPie,
    label: "Skład",
    perPortfolio: true,
  },
  {
    id: "returns",
    section: "info",
    icon: TrendingUp,
    label: "Stopa zwrotu i benchmark",
    perPortfolio: true,
  },
  {
    id: "value",
    section: "info",
    icon: LineChart,
    label: "Wartość i wkład",
    perPortfolio: true,
  },
  {
    id: "annual",
    section: "info",
    icon: BarChart3,
    label: "Roczne stopy zwrotu",
    perPortfolio: true,
  },
  {
    id: "structure",
    section: "info",
    icon: Layers,
    label: "Struktura w czasie",
    perPortfolio: true,
  },
  {
    id: "rebalance",
    section: "rebalance",
    icon: Scale,
    label: "Rebalancing",
    perPortfolio: false,
  },
  {
    id: "pit38",
    section: "tax",
    icon: Landmark,
    label: "PIT-38",
    perPortfolio: false,
  },
  {
    id: "tags",
    section: "data",
    icon: TagsIcon,
    label: "Tagi",
    perPortfolio: false,
  },
  {
    id: "operations",
    section: "data",
    icon: ArrowLeftRight,
    label: "Operacje",
    perPortfolio: false,
  },
  {
    id: "import",
    section: "data",
    icon: Upload,
    label: "Import",
    perPortfolio: false,
  },
] as const satisfies readonly {
  id: string;
  section: (typeof SECTIONS)[number]["id"];
  icon: LucideIcon;
  label: string;
  perPortfolio: boolean;
}[];

type ViewId = (typeof VIEWS)[number]["id"];

export function App() {
  const [view, setView] = useState<ViewId>(
    () => (location.hash.slice(1) as ViewId) || "summary",
  );
  const [summary, setSummary] = useState<any>(null);
  // every start opens the combined view of all portfolios
  const [portfolio, setPortfolio] = useState<string>("razem");
  const [untagged, setUntagged] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("navCollapsed") === "1",
  );
  const toggleNav = () =>
    setCollapsed((c) => {
      localStorage.setItem("navCollapsed", c ? "0" : "1");
      return !c;
    });

  const reload = () => setVersion((v) => v + 1);
  useEffect(() => {
    api("/api/summary").then(setSummary, (e) => setError(e.message));
    api("/api/instruments").then((r) =>
      setUntagged(r.instruments.filter((i: any) => i.used && !i.tag).length),
    );
  }, [version]);
  useEffect(() => {
    location.hash = view;
  }, [view]);
  useEffect(() => {
    const on = () => setView((location.hash.slice(1) as ViewId) || "summary");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await api("/api/refresh", { method: "POST" });
      reload();
    } finally {
      setRefreshing(false);
    }
  };

  const current = VIEWS.find((v) => v.id === view)!;
  return (
    <div className={"app" + (collapsed ? " collapsed" : "")}>
      <aside>
        <div className="aside-head">
          <h1>Portfel</h1>
          <button
            className="nav-toggle"
            onClick={toggleNav}
            title={collapsed ? "Rozwiń menu" : "Zwiń menu do ikon"}
            aria-label={collapsed ? "Rozwiń menu" : "Zwiń menu"}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
        </div>
        <nav>
          {SECTIONS.map((sec) => (
            <div className="nav-section" key={sec.id}>
              <div className="nav-section-label">{sec.label}</div>
              {VIEWS.filter((v) => v.section === sec.id).map((v) => (
                <button
                  key={v.id}
                  className={v.id === view ? "active" : ""}
                  onClick={() => setView(v.id)}
                  title={collapsed ? v.label : undefined}
                >
                  <span className="nav-label">
                    <v.icon size={16} strokeWidth={2} aria-hidden />
                    <span className="nav-text">{v.label}</span>
                  </span>
                  {v.id === "tags" && untagged > 0 && (
                    <span className="badge">{untagged}</span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="aside-foot">
          {summary && (
            <div className="muted nav-text">Wycena na {summary.asOf}</div>
          )}
          <button
            onClick={refresh}
            disabled={refreshing}
            title={
              collapsed
                ? `Odśwież ceny${summary ? " (wycena na " + summary.asOf + ")" : ""}`
                : undefined
            }
          >
            {collapsed ? (
              <RefreshCw size={16} className={refreshing ? "spin" : ""} />
            ) : refreshing ? (
              "Pobieram ceny…"
            ) : (
              "Odśwież ceny"
            )}
          </button>
        </div>
      </aside>
      <main>
        <header>
          <h2>{current.label}</h2>
          {current.perPortfolio && summary && (
            <div className="seg">
              {summary.portfolios.map((p: any) => (
                <button
                  key={p.id}
                  className={p.id === portfolio ? "active" : ""}
                  onClick={() => setPortfolio(p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </header>
        {error && <div className="error">{error}</div>}
        {!summary ? (
          <div className="muted">Liczę portfel…</div>
        ) : (
          <div key={version}>
            {view === "summary" && (
              <Summary
                data={summary}
                onOpen={(id) => (setPortfolio(id), setView("returns"))}
              />
            )}
            {view === "composition" && <Composition id={portfolio} />}
            {view === "returns" && <Returns id={portfolio} />}
            {view === "value" && <ValueContrib id={portfolio} />}
            {view === "annual" && <Annual id={portfolio} />}
            {view === "structure" && <Structure id={portfolio} />}
            {view === "rebalance" && <Rebalance onChange={reload} />}
            {view === "pit38" && <Pit38 />}
            {view === "tags" && <Tags onChange={reload} />}
            {view === "operations" && <Operations onChange={reload} />}
            {view === "import" && <Import onChange={reload} />}
          </div>
        )}
      </main>
    </div>
  );
}
