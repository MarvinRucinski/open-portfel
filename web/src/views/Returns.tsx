import { useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { api, cls, colorFor, pct, pln, PALETTE } from '../api';
import { idxOf, PERIODS, periodStart, usePortfolio } from './usePortfolio';
import { benchColor as themeBenchColor, C, S, timeBase } from '../chart';

type Freq = 'day' | 'week' | 'month' | 'year';
const FREQS: [Freq, string][] = [
  ['day', 'Dzień'],
  ['week', 'Tydzień'],
  ['month', 'Miesiąc'],
  ['year', 'Rok'],
];

const DEFAULT_BENCH = ['acwi', 'sp500', 'cpi', 'const8'];
const PORT_COLOR = C.portfolio;
/** "S&P 500 (iShares SXR8, w PLN)" -> "S&P 500" */
const shortName = (n: string) => n.split(' (')[0];

export function Returns({ id }: { id: string }) {
  const { data, error } = usePortfolio(id);
  const [bench, setBench] = useState<any>(null);
  const [period, setPeriod] = useState<string>('all');
  const [freq, setFreq] = useState<Freq>(() => (localStorage.getItem('returnsFreq') as Freq) ?? 'day');
  const [from, setFrom] = useState<string>('');
  const [selected, setSelected] = useState<string[]>(() => JSON.parse(localStorage.getItem('bench') ?? 'null') ?? DEFAULT_BENCH);
  const [stats, setStats] = useState<any>(null);
  const chartRef = useRef<ReactECharts>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const saveTimer = useRef<Record<string, number>>({});
  /** editable benchmark % (constant rate, inflation + margin): saved 600 ms after typing stops */
  const setBenchValue = (bid: string, raw: string) => {
    setDrafts((d) => ({ ...d, [bid]: raw }));
    clearTimeout(saveTimer.current[bid]);
    const v = parseFloat(raw.replace(',', '.'));
    if (!isFinite(v)) return;
    saveTimer.current[bid] = window.setTimeout(async () => {
      await api(`/api/benchmarks/${bid}`, { method: 'PUT', json: { value: v } });
      setBench(await api('/api/benchmarks'));
      if (data) api(`/api/stats/${id}?from=${start}`).then(setStats);
    }, 600);
  };

  useEffect(() => {
    api('/api/benchmarks').then(setBench);
  }, []);
  useEffect(() => localStorage.setItem('bench', JSON.stringify(selected)), [selected]);
  useEffect(() => localStorage.setItem('returnsFreq', freq), [freq]);

  const start = useMemo(() => (data ? (period === 'custom' && from ? from : periodStart(data.days, period)) : ''), [data, period, from]);
  useEffect(() => {
    if (!data) return;
    api(`/api/stats/${id}?from=${start}`).then(setStats);
  }, [data, start, id]);

  if (error) return <div className="error">{error}</div>;
  if (!data || !bench) return <div className="muted">Ładuję…</div>;

  const days: string[] = data.days;
  let i0 = start <= days[0] ? 0 : idxOf(days, start);
  // skip days before the portfolio had any value
  while (i0 < days.length - 1 && data.value[i0] === 0) i0++;
  const xs = days.slice(i0);
  const base = data.twr[i0];
  const portSeries = xs.map((_, k) => ((data.twr[i0 + k] / base - 1) * 100));

  const bIdx = (d: string) => bench.days.indexOf(d);
  // stable colour per benchmark, the same in the chart, the picker and the table
  const benchColor = (bid: string) => themeBenchColor(bench.defs, bid);
  const benchLines = selected
    .map((bid) => {
      const def = bench.defs.find((d: any) => d.id === bid);
      const s: (number | null)[] = bench.series[bid];
      if (!def || !s) return null;
      const j0 = bIdx(xs[0]);
      let b0: number | null = null;
      const vals = xs.map((d) => {
        const v = s[bIdx(d)];
        if (v == null) return null;
        if (b0 == null) b0 = v;
        return (v / b0 - 1) * 100;
      });
      return { id: bid, name: def.name, vals, startsLate: s[j0] == null, color: benchColor(bid) };
    })
    .filter(Boolean) as { id: string; name: string; vals: (number | null)[]; startsLate: boolean; color: string }[];


  // chart points: last day of each week / month / year (first and last day always kept)
  const keep = xs.map((d, k) => {
    if (freq === 'day' || k === 0 || k === xs.length - 1) return true;
    const next = xs[k + 1];
    if (freq === 'month') return next.slice(0, 7) !== d.slice(0, 7);
    if (freq === 'year') return next.slice(0, 4) !== d.slice(0, 4);
    return new Date(d + 'T00:00:00Z').getUTCDay() === 0 || Date.parse(next) - Date.parse(d) > 6 * 864e5;
  });
  const pick = <T,>(a: T[]) => a.filter((_, k) => keep[k]);
  const sparse = freq === 'year'; // dots only for yearly points
  const px = pick(xs);
  const portPts = pick(portSeries);
  const benchPts = benchLines.map((b) => ({ ...b, pts: pick(b.vals) }));
  const r0 = xs[0],
    r1 = xs[xs.length - 1];
  const years = (Date.parse(r1) - Date.parse(r0)) / (365 * 864e5);
  const lastIn = (a: (number | null)[]) => {
    for (let k = a.length - 1; k >= 0; k--) if (a[k] != null) return a[k];
    return null;
  };
  const ann = (cum: number | null) => (cum == null || years < 1 ? null : (Math.pow(1 + cum / 100, 1 / years) - 1) * 100);

  const portName = `${data.name} (TWR)`;
  const option = {
    ...timeBase({ days: px, y: 'pct', legend: false }),
    series: [
      { id: 'port', name: portName, ...S.portfolio, data: portPts.map((v) => +v.toFixed(3)), showSymbol: sparse },
      ...benchPts.map((b) => ({ id: b.id, name: shortName(b.name), ...S.bench, data: b.pts.map((v) => (v == null ? null : +v.toFixed(3))), showSymbol: sparse, color: b.color })),
    ],
  };
  const highlight = (name: string, on: boolean) => chartRef.current?.getEchartsInstance().dispatchAction({ type: on ? 'highlight' : 'downplay', seriesName: name });

  const toggle = (bid: string) => setSelected((s) => (s.includes(bid) ? s.filter((x) => x !== bid) : [...s, bid]));

  return (
    <div>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <div className="seg">
            {PERIODS.map(([pid, label]) => (
              <button key={pid} className={period === pid ? 'active' : ''} onClick={() => setPeriod(pid)}>
                {label}
              </button>
            ))}
          </div>
          <span className="muted">od</span>
          <input type="date" value={period === 'custom' ? from : start} onChange={(e) => (setFrom(e.target.value), setPeriod('custom'))} />
          <span className="muted" style={{ marginLeft: 12 }}>co</span>
          <div className="seg">
            {FREQS.map(([f, label]) => (
              <button key={f} className={freq === f ? 'active' : ''} onClick={() => setFreq(f)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="bench-picker">
          <span className="bench-chip on fixed" title={portName} style={{ ['--c' as any]: PORT_COLOR }} onMouseEnter={() => highlight(portName, true)} onMouseLeave={() => highlight(portName, false)}>
            <i />
            {data.name}
          </span>
          {bench.defs.map((d: any) => {
            const on = selected.includes(d.id);
            return (
              <label
                key={d.id}
                className={'bench-chip' + (on ? ' on' : '')}
                title={d.name}
                style={{ ['--c' as any]: benchColor(d.id) }}
                onMouseEnter={() => on && highlight(shortName(d.name), true)}
                onMouseLeave={() => on && highlight(shortName(d.name), false)}
              >
                <input type="checkbox" checked={on} onChange={() => toggle(d.id)} />
                <i />
                {d.editable ? (
                  <>
                    {d.kind === 'const' ? 'Stała stopa' : 'Inflacja +'}
                    <input
                      className="bench-pct"
                      type="text"
                      inputMode="decimal"
                      value={drafts[d.id] ?? String(d.kind === 'const' ? d.rate : d.margin ?? 0).replace('.', ',')}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onChange={(e) => setBenchValue(d.id, e.target.value)}
                      title="Zmień procent"
                    />
                    % p.a.
                  </>
                ) : (
                  shortName(d.name)
                )}
              </label>
            );
          })}
        </div>
        <ReactECharts ref={chartRef} option={option} style={{ height: 420 }} notMerge />
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h3>
            Wynik w okresie {r0} – {r1}
          </h3>
          <table>
            <thead>
              <tr>
                <th></th>
                <th className="r">Stopa</th>
                <th className="r">Rocznie</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <b>{data.name} – TWR</b>
                </td>
                <td className={'r ' + cls(stats?.twr)}>{pct(stats?.twr)}</td>
                <td className="r">{pct(ann(stats?.twr ?? null))}</td>
              </tr>
              <tr>
                <td>
                  <b>{data.name} – MWR</b>
                </td>
                <td className={'r ' + cls(stats?.mwr)}>{pct(stats?.mwr)}</td>
                <td className="r">{pct(stats?.mwrAnnual)}</td>
              </tr>
              {benchPts.map((b) => {
                const v = lastIn(b.pts);
                return (
                  <tr key={b.id}>
                    <td title={b.name}>
                      <span className="dot" style={{ background: b.color }} />
                      {shortName(b.name)}
                      {b.startsLate && <span className="muted"> (dane od później)</span>}
                    </td>
                    <td className={'r ' + cls(v)}>{pct(v)}</td>
                    <td className="r">{pct(ann(v))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {stats && (
            <p className="muted" style={{ marginTop: 10 }}>
              Wartość na początku {pln(stats.startValue)}, wpłaty netto {pln(stats.netFlows)}, wartość na końcu {pln(stats.endValue)}, zysk {pln(stats.profit)}.
            </p>
          )}
        </div>
        <div className="card explain">
          <h3>Jak liczę stopy zwrotu</h3>
          <p>
            <b>TWR (stopa ważona czasem)</b> mierzy, jak pracowały same inwestycje. Każdy dzień daje osobną stopę: (wartość na koniec dnia − wartość dnia
            poprzedniego − wpłaty tego dnia) ÷ (wartość dnia poprzedniego + wpłaty). Dzienne stopy mnożę łańcuchowo. Wpłaty i wypłaty nie zmieniają wyniku, więc TWR da się
            porównać z benchmarkiem.
          </p>
          <p>
            <b>MWR (stopa ważona kapitałem, XIRR)</b> to Twój faktyczny wynik. Szukam jednej rocznej stopy r, przy której wpłaty i wypłaty zdyskontowane na dziś dają
            dokładnie obecną wartość portfela. Duża wpłata tuż przed spadkiem obniża MWR, a TWR zostaje bez zmian.
          </p>
          <p>
            „Stopa” to wynik za cały okres. „Rocznie” to stopa przeliczona na rok (tylko dla okresów od roku wzwyż). Benchmarki to indeksy z dywidendami (ETF-y
            akumulujące) przeliczone na PLN po kursie NBP.
          </p>
          <p className="muted">
            Uwaga: TWR grupy liczy się od pierwszej operacji w którymkolwiek portfelu. Mały portfel na samym początku (np. Ofensywny w 2020) może mocno zawyżyć lub
            zaniżyć TWR „od początku”. MWR nie ma tego problemu.
          </p>
        </div>
      </div>
    </div>
  );
}

export { colorFor };
