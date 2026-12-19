import { useState } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { cls, pct, pln } from "../api";

export function Summary({
  data,
  onOpen,
}: {
  data: any;
  onOpen: (id: string) => void;
}) {
  const ports = [...data.portfolios].sort(
    (a: any, b: any) => Number(b.isGroup) - Number(a.isGroup),
  );
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [info, setInfo] = useState<string | null>(null);
  return (
    <div>
      {data.warnings?.length > 0 && (
        <div className="warn">{data.warnings.join(" · ")}</div>
      )}
      {ports.map((p: any) => (
        <div className="card" key={p.id}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h3 style={{ margin: 0 }}>
              {p.name} {p.isGroup && <span className="pill">grupa</span>}
            </h3>
            <button onClick={() => onOpen(p.id)}>Szczegóły →</button>
          </div>
          <div className="kpis">
            <Kpi label="Wartość" value={pln(p.value)} />
            <Kpi label="Wkład netto" value={pln(p.contrib)} />
            <Kpi label="Zysk" value={pln(p.profit)} c={cls(p.profit)} />
            <Kpi label="Gotówka" value={pln(p.cash)} />
            <Kpi label="Dywidendy i odsetki (netto)" value={pln(p.income)} />
          </div>
          {(() => {
            const y1 = p.stats.find((s: any) => s.id === "1y");
            const all = p.stats.find((s: any) => s.id === "all");
            return (
              <div className="kpis">
                {y1 && (
                  <Kpi
                    label="MWR 1 rok"
                    value={pct(y1.mwr)}
                    c={cls(y1.mwr)}
                    sub={
                      y1.mwrReal != null
                        ? `ponad inflację ${pct(y1.mwrReal, 1)}`
                        : undefined
                    }
                  />
                )}
                {all && (
                  <Kpi
                    label="MWR od początku"
                    value={pct(all.mwr)}
                    c={cls(all.mwr)}
                    sub={
                      all.mwrAnnual != null
                        ? `rocznie ${pct(all.mwrAnnual, 1)} · ponad inflację ${pct(all.mwrReal, 1)}`
                        : undefined
                    }
                  />
                )}
              </div>
            );
          })()}
          <div className="row stats-toggle">
            <button
              className="link-btn"
              onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}
            >
              {open[p.id] ? (
                <ChevronDown size={15} />
              ) : (
                <ChevronRight size={15} />
              )}
              {open[p.id] ? "Zwiń stopy zwrotu" : "Wszystkie stopy zwrotu"}
            </button>
            <button
              className="icon-btn"
              title="Co to jest TWR i MWR?"
              onClick={() => setInfo(info === p.id ? null : p.id)}
            >
              <Info size={15} />
            </button>
          </div>
          {info === p.id && <RateInfo />}
          {open[p.id] && (
            <table className="stats">
              <thead>
                <tr>
                  <th></th>
                  {p.stats.map((s: any) => (
                    <th className="r" key={s.id}>
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Stopa TWR</td>
                  {p.stats.map((s: any) => (
                    <td className={"r " + cls(s.twr)} key={s.id}>
                      {pct(s.twr)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Stopa MWR</td>
                  {p.stats.map((s: any) => (
                    <td className={"r " + cls(s.mwr)} key={s.id}>
                      {pct(s.mwr)}
                    </td>
                  ))}
                </tr>
                {(["twrAnnual", "mwrAnnual"] as const).map((k) => (
                  <tr key={k}>
                    <td className="muted">
                      {k === "twrAnnual" ? "TWR rocznie" : "MWR rocznie"}
                    </td>
                    {p.stats.map((s: any) => (
                      <td className="r muted" key={s.id}>
                        {pct(s[k], 1)}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td
                    className="muted"
                    title="Inflacja CPI w Polsce (GUS, r/r), średniorocznie w danym okresie"
                  >
                    Inflacja CPI rocznie
                  </td>
                  {p.stats.map((s: any) => (
                    <td className="r muted" key={s.id}>
                      {pct(s.cpiAnnual, 1)}
                    </td>
                  ))}
                </tr>
                {(["twrReal", "mwrReal"] as const).map((k) => (
                  <tr key={k}>
                    <td title="Roczna stopa ponad inflację: (1 + stopa) / (1 + CPI) − 1">
                      {k === "twrReal"
                        ? "TWR ponad inflację rocznie"
                        : "MWR ponad inflację rocznie"}
                    </td>
                    {p.stats.map((s: any) => (
                      <td className={"r " + cls(s[k])} key={s.id}>
                        {pct(s[k], 1)}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td>Zysk</td>
                  {p.stats.map((s: any) => (
                    <td className={"r " + cls(s.profit)} key={s.id}>
                      {pln(s.profit)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          )}
          {p.warnings?.length > 0 && !p.isGroup && (
            <div className="warn" style={{ marginTop: 12 }}>
              {p.warnings.slice(0, 5).join(" · ")}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function RateInfo() {
  return (
    <div className="rate-info">
      <p>
        <b>TWR</b> (stopa ważona czasem) – wynik samych inwestycji, bez wpływu
        tego, kiedy i ile wpłacałeś. Okres jest dzielony na odcinki między
        wpłatami i wypłatami, a ich stopy są łączone. Do porównań z benchmarkiem
        albo funduszem.
      </p>
      <p>
        <b>MWR</b> (stopa ważona kapitałem, XIRR) – ile faktycznie zarobiły
        Twoje pieniądze. Uwzględnia terminy i wielkość wpłat: duża wpłata przed
        wzrostem podnosi MWR, przed spadkiem – obniża.
      </p>
      <p>
        <b>Rocznie</b> – stopa przeliczona na średnią roczną (tylko dla okresów
        od roku). <b>Ponad inflację</b> – (1 + stopa roczna) / (1 + inflacja
        CPI) − 1; inflacja z odczytów GUS r/r.
      </p>
    </div>
  );
}

export function Kpi({
  label,
  value,
  c = "",
  swatch,
  sub,
}: {
  label: string;
  value: string;
  c?: string;
  swatch?: { color: string; dashed?: boolean };
  sub?: string;
}) {
  return (
    <div className="kpi">
      <div className="label">
        {swatch && (
          <i
            className={"swatch" + (swatch.dashed ? " dashed" : "")}
            style={{ ["--c" as any]: swatch.color }}
          />
        )}
        {label}
      </div>
      <div className={"value " + c}>{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}
