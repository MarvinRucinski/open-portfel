import { useEffect, useState, type ReactNode } from 'react';
import ReactECharts from 'echarts-for-react';
import { X } from 'lucide-react';
import { api, cls, colorFor, num, pct, pln } from '../api';
import { Kpi } from './Summary';
import { C, opMarks, S, timeBase, type OpMark } from '../chart';
import { idxOf } from './usePortfolio';

const TYPE_LABEL: Record<string, string> = { BUY: 'Kupno', SELL: 'Sprzedaż', DIVIDEND: 'Dywidenda', INTEREST: 'Odsetki', TAX: 'Podatek' };

/** "Vanguard … (VHVE.L)" + ticker "LSE_VHVE.L" -> code pill "VHVE" + name without the code. When the name is the code (ETFBM40TR, EDO0336) only the pill stays. */
export function splitInstrumentName(name: string, ticker: string) {
  const m = /^(.*\S)\s*\(([^()]+)\)$/.exec(name);
  const raw = m ? m[2] : ticker.startsWith('SUR_') ? '' : ticker.replace(/^[A-Za-z]+_/, '');
  const code = raw.replace(/\.[A-Z]{1,2}$/, '');
  const rest = m ? m[1] : name;
  return code === rest ? { code, name: '' } : { code, name: rest };
}

function InstrumentName({ name, ticker }: { name: string; ticker: string }) {
  const p = splitInstrumentName(name, ticker);
  return (
    <span className="inst-name">
      {p.code && <span className="ticker-pill">{p.code}</span>}
      {p.name && <span className="inst-text">{p.name}</span>}
    </span>
  );
}

/** Instrument name that opens its value / contribution history. */
export function InstrumentLink({ portfolio, ticker, children }: { portfolio: string; ticker: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="link-btn"
        title="Pokaż historię wartości i wkładu"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        {typeof children === 'string' ? <InstrumentName name={children} ticker={ticker} /> : children}
      </button>
      {open && <InstrumentModal portfolio={portfolio} ticker={ticker} onClose={() => setOpen(false)} />}
    </>
  );
}

function InstrumentModal({ portfolio, ticker, onClose }: { portfolio: string; ticker: string; onClose: () => void }) {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/api/instrument/${portfolio}/${encodeURIComponent(ticker)}`).then(setD, (e) => setError(e.message));
  }, [portfolio, ticker]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label="Zamknij">
          <X size={18} />
        </button>
        {error && <div className="error">{error}</div>}
        {!d && !error && <div className="muted">Ładuję…</div>}
        {d && <InstrumentBody d={d} />}
      </div>
    </div>
  );
}

function InstrumentBody({ d }: { d: any }) {
  const [tab, setTab] = useState<'value' | 'price'>(() => (localStorage.getItem('instrumentTab') as 'price') ?? 'value');
  useEffect(() => localStorage.setItem('instrumentTab', tab), [tab]);
  const [range, setRange] = useState<string>(() => localStorage.getItem('instrumentRange') ?? 'max');
  useEffect(() => localStorage.setItem('instrumentRange', range), [range]);
  const last = d.days.length - 1;
  const value = d.value[last];
  const contrib = d.contrib[last];
  const income = d.income[last];
  const profit = value + income - contrib;
  const color = colorFor(d.tag ?? 'Bez tagu');
  const hasIncome = d.income.some((x: number) => x !== 0);
  const marks = (type: string): OpMark[] =>
    d.ops
      .filter((o: any) => o.type === type && o.date >= d.days[0])
      .map((o: any) => {
        const i = idxOf(d.days, o.date);
        return { date: d.days[i], y: d.value[i], qty: o.quantity, price: o.price, cur: o.currency, account: o.account };
      });

  const option = {
    ...timeBase({ days: d.days, y: 'pln' }),
    series: [
      { name: 'Wartość', ...S.value, data: d.value },
      { name: 'Wkład netto (kupna − sprzedaże)', ...S.contrib, data: d.contrib },
      { name: 'Zysk', ...S.profit, data: d.value.map((v: number, i: number) => Math.round((v + d.income[i] - d.contrib[i]) * 100) / 100) },
      ...(hasIncome ? [{ name: 'Dywidendy (narastająco)', ...S.income, data: d.income }] : []),
      opMarks('BUY', marks('BUY')),
      opMarks('SELL', marks('SELL')),
    ],
  };

  const cur = d.priceCurrency ?? '';
  const priceMarks = (type: string): OpMark[] =>
    d.ops
      .filter((o: any) => o.type === type && o.date >= d.priceDays[0])
      .map((o: any) => {
        const i = idxOf(d.priceDays, o.date);
        // trade in another currency (e.g. BTC bought for PLN): put the dot on the quote of that day
        const same = o.price != null && (!o.currency || o.currency === cur);
        return { date: d.priceDays[i], y: same ? o.price : d.price[i], qty: o.quantity, price: o.price, cur: o.currency ?? cur, account: o.account };
      })
      .filter((m: OpMark) => m.y != null);
  const firstOp = d.ops.find((o: any) => o.type === 'BUY')?.date ?? d.days[0];
  const lastDay: string = d.priceDays[d.priceDays.length - 1];
  const yearsBack = (n: number) => String(+lastDay.slice(0, 4) - n) + lastDay.slice(4);
  const rangeFrom: Record<string, string> = { own: firstOp, '1y': yearsBack(1), '3y': yearsBack(3), '5y': yearsBack(5), max: d.priceDays[0] };
  const iFrom = Math.max(0, idxOf(d.priceDays, rangeFrom[range] ?? d.priceDays[0]) - (range === 'own' ? 5 : 0));
  const shown = d.price.slice(iFrom).filter((x: number | null) => x != null) as number[];
  const firstPrice = shown[0];
  const lastPrice = shown[shown.length - 1];
  const pBase = timeBase({ days: d.priceDays, y: 'num', tooltip: (v) => (v == null ? '–' : `${num(v)} ${cur}`), yExtra: { scale: true } });
  const priceOption = {
    ...pBase,
    dataZoom: pBase.dataZoom?.map((z) => ({ ...z, startValue: iFrom, endValue: d.priceDays.length - 1 })),
    series: [{ name: `Kurs (${cur})`, ...S.price, data: d.price, connectNulls: true }, opMarks('BUY', priceMarks('BUY')), opMarks('SELL', priceMarks('SELL'))],
  };
  const RANGES: [string, string][] = [
    ['own', 'Od zakupu'],
    ['1y', '1 rok'],
    ['3y', '3 lata'],
    ['5y', '5 lat'],
    ['max', 'Cała historia'],
  ];

  return (
    <>
      <h3 style={{ marginRight: 30 }}>
        <span className="dot" style={{ background: color }} />
        {d.name}
      </h3>
      <p className="muted" style={{ marginTop: 0 }}>
        {d.ticker} · {d.tag ?? 'bez tagu'} · portfel {d.portfolio} · od {d.days[0]}
      </p>
      <div className="kpis">
        <Kpi label="Wartość" value={pln(value)} swatch={{ color: C.value }} />
        <Kpi label="Wkład netto (kupna − sprzedaże)" value={pln(contrib)} swatch={{ color: C.contrib }} />
        {hasIncome && <Kpi label="Dywidendy / odsetki" value={pln(income)} swatch={{ color: C.income }} />}
        <Kpi label="Zysk" value={pln(profit)} c={cls(profit)} swatch={{ color: C.profit, dashed: true }} />
        <Kpi label="Ilość" value={num(d.qty[last], d.qty[last] % 1 ? 6 : 0)} />
      </div>
      <div className="seg" style={{ margin: '4px 0 6px' }}>
        <button className={tab === 'value' ? 'active' : ''} onClick={() => setTab('value')}>
          Wartość i wkład
        </button>
        <button className={tab === 'price' ? 'active' : ''} onClick={() => setTab('price')}>
          Kurs
        </button>
      </div>
      {tab === 'value' ? (
        <>
          <ReactECharts key="value" option={option} style={{ height: 360 }} notMerge />
          <p className="muted" style={{ margin: '4px 0 12px' }}>
            Wkład netto = ile gotówki poszło w walor (kupna) minus ile wróciło (sprzedaże). Zysk = wartość + dywidendy − wkład netto
            {contrib > 0 && value > 0 ? ` (${pct((profit / contrib) * 100)})` : ''}.
          </p>
        </>
      ) : (
        <>
          <div className="seg small" style={{ marginBottom: 4 }}>
            {RANGES.map(([k, label]) => (
              <button key={k} className={range === k ? 'active' : ''} onClick={() => setRange(k)}>
                {label}
              </button>
            ))}
          </div>
          <ReactECharts key={'price' + range} option={priceOption} style={{ height: 360 }} notMerge />
          <p className="muted" style={{ margin: '4px 0 12px' }}>
            Kurs za 1 szt. w walucie notowania ({cur}), od {d.priceDays[iFrom]}: {num(firstPrice)} → {num(lastPrice)} {cur}
            {firstPrice && lastPrice != null ? ` (${pct((lastPrice / firstPrice - 1) * 100)})` : ''}. Zielone kropki = Twoje kupna, czerwone = sprzedaże (po cenie z transakcji). Notowania dostępne od {d.priceDays[0]}.
            {d.ticker.startsWith('OSP_') ? ' Obligacje nie mają notowań – to wartość 1 obligacji z naliczonymi odsetkami.' : ''}
          </p>
        </>
      )}
      <h3>Operacje ({d.ops.length})</h3>
      <div className="modal-ops">
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Typ</th>
              <th>Konto</th>
              <th className="r">Ilość</th>
              <th className="r">Kurs</th>
              <th className="r">Kwota</th>
            </tr>
          </thead>
          <tbody>
            {[...d.ops].reverse().map((o: any, i: number) => (
              <tr key={i}>
                <td>{o.date}</td>
                <td>{TYPE_LABEL[o.type] ?? o.type}</td>
                <td>{o.account}</td>
                <td className="r">{o.quantity == null ? '' : num(o.quantity, o.quantity % 1 ? 6 : 0)}</td>
                <td className="r">{o.price == null ? '' : `${num(o.price)} ${o.currency ?? ''}`}</td>
                <td className={'r ' + cls(o.cashAmount)}>
                  {num(o.cashAmount)} {o.cashCurrency}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
