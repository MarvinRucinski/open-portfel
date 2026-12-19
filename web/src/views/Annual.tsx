import ReactECharts from 'echarts-for-react';
import { cls, pct, pln } from '../api';
import { idxOf, usePortfolio } from './usePortfolio';
import { barBase, C, fmtPct, timeBase } from '../chart';

export function Annual({ id }: { id: string }) {
  const { data, error } = usePortfolio(id);
  if (error) return <div className="error">{error}</div>;
  if (!data) return <div className="muted">Ładuję…</div>;
  const rows = data.annual.filter((y: any) => y.endValue > 0 || y.netFlows !== 0);
  const option = {
    ...barBase({ categories: rows.map((y: any) => String(y.year)) }),
    series: [
      { name: 'TWR', type: 'bar', data: rows.map((y: any) => +y.twr.toFixed(2)), color: C.portfolio, barGap: '15%', itemStyle: { borderRadius: [3, 3, 0, 0] }, label: { show: true, position: 'top', formatter: (p: any) => p.value.toFixed(1) + '%' } },
      { name: 'MWR', type: 'bar', data: rows.map((y: any) => (y.mwr == null ? null : +y.mwr.toFixed(2))), color: C.mwr, itemStyle: { borderRadius: [3, 3, 0, 0] } },
    ],
  };

  // rolling 12-month TWR: for every day, the return over the year that ended that day
  const days: string[] = data.days;
  const twr: number[] = data.twr;
  const first = data.value.findIndex((v: number) => v > 0);
  const yearAgo = (d: string) => String(+d.slice(0, 4) - 1) + d.slice(4);
  const rDays: string[] = [];
  const rolling: number[] = [];
  for (let i = 0; i < days.length; i++) {
    const from = yearAgo(days[i]);
    if (first < 0 || from < days[first]) continue;
    const j = idxOf(days, from);
    rDays.push(days[i]);
    rolling.push(+((twr[i] / twr[j] - 1) * 100).toFixed(2));
  }
  const lastR = rolling[rolling.length - 1];
  const lineBase = timeBase({ days: rDays, y: 'pct', legend: false });
  const lineOption = {
    ...lineBase,
    series: [
      {
        name: 'Stopa z ostatnich 12 mies. (TWR)',
        type: 'line',
        showSymbol: false,
        data: rolling,
        color: C.portfolio,
        lineStyle: { width: 2 },
        z: 3,
        markLine: { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: C.axis, type: 'solid' }, data: [{ yAxis: 0 }] },
      },
      // green / red fill above / below zero
      { type: 'line', silent: true, showSymbol: false, data: rolling.map((v) => Math.max(v, 0)), lineStyle: { width: 0 }, areaStyle: { color: C.profit, opacity: 0.15 }, tooltip: { show: false } },
      { type: 'line', silent: true, showSymbol: false, data: rolling.map((v) => Math.min(v, 0)), lineStyle: { width: 0 }, areaStyle: { color: C.loss, opacity: 0.15 }, tooltip: { show: false } },
    ],
  };

  return (
    <div>
      <div className="card">
        <h3>Stopa zwrotu w każdym roku kalendarzowym</h3>
        <ReactECharts option={option} style={{ height: 380 }} notMerge />
      </div>
      <div className="card">
        <h3>Stopa zwrotu z ostatnich 12 miesięcy – w każdym dniu</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Każdy punkt to TWR za rok kończący się tego dnia (np. 2026-03-15 = od 2025-03-15 do 2026-03-15). Zielone pole = zysk w tym roku, czerwone = strata.
          {lastR != null && <> Dziś: <b className={cls(lastR)}>{fmtPct(lastR)}</b>.</>}
        </p>
        {rDays.length ? <ReactECharts option={lineOption} style={{ height: 340 }} notMerge /> : <div className="muted">Za krótka historia (mniej niż rok).</div>}
      </div>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Rok</th>
              <th className="r">TWR</th>
              <th className="r">MWR</th>
              <th className="r">Wartość na koniec</th>
              <th className="r">Wpłaty netto</th>
              <th className="r">Dywidendy i odsetki</th>
              <th className="r">Zysk</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((y: any) => (
              <tr key={y.year}>
                <td>{y.year}</td>
                <td className={'r ' + cls(y.twr)}>{pct(y.twr)}</td>
                <td className={'r ' + cls(y.mwr)}>{pct(y.mwr)}</td>
                <td className="r">{pln(y.endValue)}</td>
                <td className="r">{pln(y.netFlows)}</td>
                <td className="r">{pln(y.income)}</td>
                <td className={'r ' + cls(y.profit)}>{pln(y.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
