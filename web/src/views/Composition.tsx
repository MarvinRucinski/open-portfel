import { useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { cls, colorFor, num, pct, pln } from '../api';
import { Kpi } from './Summary';
import { usePortfolio } from './usePortfolio';
import { InstrumentLink } from './Instrument';
import { ArrowDown, ArrowUp, ChevronRight, Wallet } from 'lucide-react';

type GroupBy = 'tag' | 'account' | 'type' | 'currency';
type SortKey = 'name' | 'value' | 'cost' | 'profit' | 'ret';
const GROUP_LABEL: Record<GroupBy, string> = { tag: 'Tag', account: 'Konto', type: 'Typ', currency: 'Waluta' };

export function Composition({ id }: { id: string }) {
  const { data, error } = usePortfolio(id);
  const [by, setBy] = useState<GroupBy>('tag');
  const [open, setOpen] = useState<string[]>([]);
  // null = default: accounts in config order, other groupings by value
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  if (error) return <div className="error">{error}</div>;
  if (!data) return <div className="muted">Ładuję…</div>;

  type Row = { key: string; ticker: string; name: string; account: string; tag: string; type: string; currency: string; riskCurrency: string; quantity: number | null; price: number | null; priceDate: string | null; priceSource?: string; value: number; cost: number | null; profit: number | null; ret: number | null; sale?: number; portfolio: string; isCash?: boolean };
  const rows: Row[] = [
    ...data.positions.map((p: any) => ({
      key: p.portfolio + p.account + p.ticker,
      ticker: p.ticker,
      name: p.name,
      account: p.account,
      tag: p.tag ?? 'Bez tagu',
      type: p.type,
      currency: p.currency,
      riskCurrency: p.riskCurrency ?? p.currency,
      quantity: p.quantity,
      price: p.price,
      priceDate: p.priceDate,
      priceSource: p.priceSource,
      value: p.value,
      cost: p.cost,
      profit: p.profit,
      ret: p.returnPct,
      sale: p.valueAfterSpread,
      portfolio: p.portfolio,
    })),
    ...data.cash.map((c: any) => ({
      key: 'cash' + c.portfolio + c.account + c.currency,
      isCash: true,
      ticker: `Gotówka ${c.currency}`,
      name: `Gotówka ${c.currency}`,
      account: c.account,
      tag: 'Gotówka',
      type: 'Gotówka',
      currency: c.currency,
      riskCurrency: c.currency,
      quantity: c.amount,
      price: null,
      priceDate: null,
      value: c.value,
      cost: null,
      profit: null,
      ret: null,
      portfolio: c.portfolio,
    })),
  ];
  const total = rows.reduce((s, r) => s + r.value, 0);
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = by === 'tag' ? r.tag : by === 'account' ? r.account : by === 'type' ? r.type : r.riskCurrency;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  // accounts in the order of config.json (mBank, XTB, XTB IKZE, Revolut, bonds, gold)
  const accOrder: string[] = (data.accounts ?? []).map((a: any) => a.name);
  const accIdx = (k: string) => (accOrder.includes(k) ? accOrder.indexOf(k) : accOrder.length);
  const ret = (profit: number, cost: number) => (cost ? (profit / cost) * 100 : null);
  const stats = [...groups.entries()].map(([k, list]) => {
    const held = list.filter((r) => !r.isCash);
    const cost = held.reduce((s, r) => s + (r.cost ?? 0), 0);
    const profit = held.reduce((s, r) => s + (r.profit ?? 0), 0);
    return {
      k,
      list,
      value: list.reduce((s, r) => s + r.value, 0),
      cash: list.filter((r) => r.isCash).reduce((s, r) => s + r.value, 0),
      assets: held.reduce((s, r) => s + r.value, 0),
      n: held.length,
      cost,
      profit,
      ret: ret(profit, cost),
    };
  });
  type G = (typeof stats)[number];
  // natural order: accounts as in config.json, everything else by value; colours follow it so they do not jump when sorting
  const natural = [...stats].sort((a, b) => (by === 'account' ? accIdx(a.k) - accIdx(b.k) : 0) || b.value - a.value);
  const colorOf = new Map(natural.map((g, i) => [g.k, colorFor(g.k, i)]));
  const s0 = sort ?? { key: (by === 'account' ? 'name' : 'value') as SortKey, dir: (by === 'account' ? 1 : -1) as 1 | -1 };
  const nameCmp = (a: string, b: string) => (by === 'account' ? accIdx(a) - accIdx(b) : 0) || a.localeCompare(b, 'pl');
  const num0 = (x: number | null) => (x == null ? -Infinity : x);
  const cmpG = (a: G, b: G) => (s0.key === 'name' ? nameCmp(a.k, b.k) : num0(a[s0.key]) - num0(b[s0.key])) * s0.dir;
  const cmpR = (a: Row, b: Row) =>
    Number(!!b.isCash) - Number(!!a.isCash) ||
    (s0.key === 'name' ? a.name.localeCompare(b.name, 'pl') : num0(s0.key === 'value' ? a.value : s0.key === 'cost' ? a.cost : s0.key === 'profit' ? a.profit : a.ret) - num0(s0.key === 'value' ? b.value : s0.key === 'cost' ? b.cost : s0.key === 'profit' ? b.profit : b.ret)) * s0.dir;
  const sorted = [...stats].sort(cmpG).map((g) => ({ ...g, list: [...g.list].sort(cmpR) }));
  const anyOpen = sorted.some((g) => open.includes(g.k));
  const sortBy = (key: SortKey) => setSort(s0.key === key ? { key, dir: s0.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' ? 1 : -1 });
  const Th = ({ k, label, right = true, span }: { k: SortKey; label: string; right?: boolean; span?: number }) => (
    <th className={'sortable' + (right ? ' r' : '') + (s0.key === k ? ' on' : '')} colSpan={span} onClick={() => sortBy(k)} title="Sortuj">
      {label}
      {s0.key === k && (s0.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
    </th>
  );
  const goldSale = rows.reduce((s, r) => s + (r.sale != null ? r.value - r.sale : 0), 0);
  const profit = rows.reduce((s, r) => s + (r.profit ?? 0), 0);
  const toggle = (k: string) => setOpen((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]));
  const allOpen = sorted.every((g) => open.includes(g.k));

  const pie = {
    tooltip: { trigger: 'item', formatter: (p: any) => `${p.name}<br/>${Math.round(p.value).toLocaleString('pl-PL')} zł (${p.percent}%)` },
    legend: { orient: 'vertical', right: 0, top: 'middle', itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11 } },
    series: [
      {
        type: 'pie',
        center: ['28%', '50%'],
        radius: ['50%', '85%'],
        itemStyle: { borderColor: '#fff', borderWidth: 2 },
        label: { show: false },
        data: natural.map((g) => ({ name: g.k, value: Math.round(g.value), itemStyle: { color: colorOf.get(g.k) } })),
      },
    ],
  };

  return (
    <div>
      <div className="grid" style={{ gridTemplateColumns: '1fr 420px' }}>
        <div className="card">
          <div className="kpis">
            <Kpi label="Wartość" value={pln(total)} />
            <Kpi label="Niezrealizowany zysk pozycji" value={pln(profit)} c={cls(profit)} />
            {goldSale > 0 && <Kpi label={`Złoto po spreadzie ${data.goldSellSpreadPct}% (realna sprzedaż)`} value={'−' + pln(goldSale)} />}
          </div>
          <div className="row">
            <span className="muted">Grupuj wg:</span>
            <div className="seg">
              {(
                [
                  ['tag', 'Tag'],
                  ['account', 'Konto'],
                  ['type', 'Typ'],
                  ['currency', 'Waluta'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} className={by === k ? 'active' : ''} onClick={() => setBy(k)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="card">
          <ReactECharts option={pie} style={{ height: 220 }} notMerge />
        </div>
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 4 }}>
          <button className="link-btn" onClick={() => setOpen(allOpen ? [] : sorted.map((g) => g.k))}>
            {allOpen ? 'Zwiń wszystkie' : 'Rozwiń wszystkie'}
          </button>
        </div>
        <table>
          <thead>
            <tr>
              {anyOpen ? (
                <>
                  <Th k="name" label={`${GROUP_LABEL[by]} / walor`} right={false} />
                  <th>Konto</th>
                  <th className="r">Ilość</th>
                  <th className="r">Kurs</th>
                </>
              ) : (
                <Th k="name" label={GROUP_LABEL[by]} right={false} span={4} />
              )}
              <Th k="value" label="Wartość" />
              <Th k="value" label="Udział" />
              <Th k="cost" label="Koszt" />
              <Th k="profit" label="Zysk" />
              <Th k="ret" label="Stopa" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((g) => (
              <Group key={g.k} g={g} color={colorOf.get(g.k)!} total={total} isOpen={open.includes(g.k)} onToggle={() => toggle(g.k)} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  function Group({ g, color, total, isOpen, onToggle }: { g: G; color: string; total: number; isOpen: boolean; onToggle: () => void }) {
    const { k: name, value, cash, assets, cost, profit: gProfit, n, list: rows } = g;
    return (
      <>
        <tr className={'group-row' + (isOpen ? ' open' : '')} onClick={onToggle}>
          <td colSpan={4}>
            <div className="group-head">
              <ChevronRight size={16} className="group-chev" />
              <b>
                <span className="dot" style={{ background: color }} />
                {name}
              </b>
              <span className="group-split">
                {n > 0 && (
                  <span className="chip-assets">
                    {n} {n === 1 ? 'walor' : n < 5 ? 'walory' : 'walorów'}: {pln(assets)}
                  </span>
                )}
                {cash !== 0 && (
                  <span className="chip-cash">
                    <Wallet size={12} aria-hidden /> gotówka: {pln(cash)}
                  </span>
                )}
              </span>
            </div>
          </td>
          <td className="r">
            <b>{pln(value)}</b>
          </td>
          <td className="r">
            <b>{num((value / total) * 100, 1)}%</b>
          </td>
          <td className="r">{cost ? pln(cost) : ''}</td>
          <td className={'r ' + cls(gProfit)}>{cost ? pln(gProfit) : ''}</td>
          <td className={'r ' + cls(gProfit)}>{cost ? pct((gProfit / cost) * 100) : ''}</td>
        </tr>
        {isOpen && rows.map((r) => (
          <tr className={'sub' + (r.isCash ? ' cash-row' : '')} key={r.key}>
            <td title={r.ticker} style={{ minWidth: 220 }}>
              {r.isCash ? (
                <span className="cash-name">
                  <Wallet size={15} aria-hidden />
                  {r.name}
                </span>
              ) : r.quantity != null && r.ticker ? (
                <InstrumentLink portfolio={id} ticker={r.ticker}>
                  {r.name}
                </InstrumentLink>
              ) : (
                r.name
              )}
              {data.isGroup && <div className="row-portfolio">{data.portfolioNames?.[r.portfolio] ?? r.portfolio}</div>}
              {by === 'currency' && r.riskCurrency !== r.currency && (
                <div className="muted" style={{ fontSize: 11 }}>
                  notowane w {r.riskCurrency}, wycena w {r.currency} po kursie {r.riskCurrency}/PLN
                </div>
              )}
            </td>
            <td>{r.account}</td>
            <td className="r">{r.quantity == null ? '' : r.isCash ? `${num(r.quantity, 2)} ${r.currency}` : num(r.quantity, r.quantity % 1 ? 4 : 0)}</td>
            <td className="r" title={r.priceSource ? `kurs sprzedaży z raportu ${r.priceSource} (do kolejnej sesji, potem Yahoo)` : r.priceDate ?? ''}>
              {r.price == null ? '' : `${num(r.price, r.priceSource ? 3 : 2)} ${r.currency}`}
              {r.priceSource && <span className="price-src">{r.priceSource.split(' ')[0]}</span>}
            </td>
            <td className="r" title={r.sale != null ? `po spreadzie: ${pln(r.sale)}` : ''}>
              {pln(r.value)}
              {r.sale != null && <div className="muted" style={{ fontSize: 11 }}>sprzedaż ≈ {pln(r.sale)}</div>}
            </td>
            <td className="r">{num((r.value / total) * 100, 2)}%</td>
            <td className="r">{r.cost == null ? '' : pln(r.cost)}</td>
            <td className={'r ' + cls(r.profit)}>{r.profit == null ? '' : pln(r.profit)}</td>
            <td className={'r ' + cls(r.ret)}>{r.isCash ? '' : pct(r.ret)}</td>
          </tr>
        ))}
      </>
    );
  }
}
