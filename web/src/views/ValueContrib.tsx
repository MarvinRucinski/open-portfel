import ReactECharts from 'echarts-for-react';
import { cls, pln } from '../api';
import { C, S, timeBase } from '../chart';
import { Kpi } from './Summary';
import { usePortfolio } from './usePortfolio';

export function ValueContrib({ id }: { id: string }) {
  const { data, error } = usePortfolio(id);
  if (error) return <div className="error">{error}</div>;
  if (!data) return <div className="muted">Ładuję…</div>;
  let i0 = 0;
  while (i0 < data.days.length - 1 && data.value[i0] === 0 && data.contrib[i0] === 0) i0++;
  const days = data.days.slice(i0);
  const value = data.value.slice(i0);
  const contrib = data.contrib.slice(i0);
  const last = value.length - 1;
  const option = {
    ...timeBase({ days, y: 'pln' }),
    series: [
      { name: 'Wartość', ...S.value, data: value },
      { name: 'Wkład netto (wpłaty − wypłaty)', ...S.contrib, data: contrib },
      { name: 'Zysk', ...S.profit, data: value.map((v: number, k: number) => Math.round((v - contrib[k]) * 100) / 100) },
    ],
  };
  return (
    <div className="card">
      <div className="kpis">
        <Kpi label="Wartość" value={pln(value[last])} swatch={{ color: C.value }} />
        <Kpi label="Wkład netto" value={pln(contrib[last])} swatch={{ color: C.contrib }} />
        <Kpi label="Zysk" value={pln(value[last] - contrib[last])} c={cls(value[last] - contrib[last])} swatch={{ color: C.profit, dashed: true }} />
      </div>
      <ReactECharts option={option} style={{ height: 480 }} notMerge />
    </div>
  );
}
