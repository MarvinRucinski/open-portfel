import { useEffect, useState } from "react";
import { api, colorFor, pln } from "../api";

export function Tags({ onChange }: { onChange: () => void }) {
  const [list, setList] = useState<any[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [held, setHeld] = useState<Record<string, number>>({});
  const [onlyUntagged, setOnlyUntagged] = useState(false);
  const [onlyHeld, setOnlyHeld] = useState(true);
  const [q, setQ] = useState("");
  const [newTag, setNewTag] = useState("");

  const load = () =>
    api("/api/instruments").then((r) => {
      setList(r.instruments);
      setTags(r.tags);
    });
  useEffect(() => {
    load();
    api("/api/summary").then(async (s) => {
      const v: Record<string, number> = {};
      for (const p of s.portfolios.filter((p: any) => !p.isGroup)) {
        const d = await api(`/api/portfolio/${p.id}`);
        for (const pos of d.positions)
          v[pos.ticker] = (v[pos.ticker] ?? 0) + pos.value;
      }
      setHeld(v);
    });
  }, []);

  const setTag = async (ticker: string, tag: string) => {
    await api(`/api/instruments/${encodeURIComponent(ticker)}`, {
      method: "PUT",
      json: { tag },
    });
    await load();
    onChange();
  };

  const untaggedHeld = list.filter((i) => held[i.ticker] && !i.tag);
  const untaggedAll = list.filter((i) => i.used && !i.tag);
  const shown = list
    .filter((i) => i.used)
    .filter((i) => !onlyUntagged || !i.tag)
    .filter((i) => !onlyHeld || held[i.ticker])
    .filter(
      (i) =>
        !q || (i.ticker + " " + i.name).toLowerCase().includes(q.toLowerCase()),
    )
    .sort(
      (a, b) =>
        (held[b.ticker] ?? 0) - (held[a.ticker] ?? 0) ||
        a.ticker.localeCompare(b.ticker),
    );
  const allTags = [...new Set([...tags, ...(newTag ? [newTag] : [])])].sort();

  return (
    <div>
      {untaggedAll.length > 0 ? (
        <div className="warn">
          Bez tagu: <b>{untaggedAll.length}</b> walorów ({untaggedHeld.length} w
          obecnym składzie): {untaggedAll.map((i) => i.ticker).join(", ")}
        </div>
      ) : (
        <div className="card muted">Wszystkie walory mają tag.</div>
      )}
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <input
            placeholder="Szukaj…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <label className="row">
            <input
              type="checkbox"
              checked={onlyUntagged}
              onChange={(e) => setOnlyUntagged(e.target.checked)}
            />{" "}
            tylko bez tagu
          </label>
          <label className="row">
            <input
              type="checkbox"
              checked={onlyHeld}
              onChange={(e) => setOnlyHeld(e.target.checked)}
            />{" "}
            tylko w obecnym składzie
          </label>
          <span style={{ marginLeft: "auto" }} className="row">
            <input
              placeholder="Nowy tag…"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
            />
            <span className="muted">pojawi się na liście</span>
          </span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Walor</th>
              <th>Typ</th>
              <th className="r">Wartość teraz</th>
              <th>Tag</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.ticker}>
                <td>
                  <div>{i.name}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {i.ticker}
                  </div>
                </td>
                <td>{i.type}</td>
                <td className="r">
                  {held[i.ticker] ? (
                    pln(held[i.ticker])
                  ) : (
                    <span className="muted">sprzedany</span>
                  )}
                </td>
                <td>
                  <div className="tag-pick">
                    <span
                      className="dot"
                      style={{
                        background: i.tag ? colorFor(i.tag) : "#e11d48",
                      }}
                    />
                    <select
                      value={i.tag ?? ""}
                      onChange={(e) => setTag(i.ticker, e.target.value)}
                      style={!i.tag ? { borderColor: "#e11d48" } : {}}
                    >
                      <option value="">— bez tagu —</option>
                      {allTags.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
