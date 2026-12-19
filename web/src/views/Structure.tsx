import { useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { colorFor } from '../api';
import { usePortfolio } from './usePortfolio';
import { fmtPln, timeBase } from '../chart';

export function Structure({ id }: { id: string }) {
  const { data, error } = usePortfolio(id);
  const [mode, setMode] = useState<'pct' | 'pln'>('pct');
  const [step, setStep] = useState<'week' | 'month'>('month');
  if (error) return <div className="error">{error}</div>;
  if (!data) return <div className="muted">Ładuję…</div>;
  const days: string[] = data.days;
  // sample: last day of each month/week (plus the last day)
  const idx: number[] = [];
  for (let i = 0; i < days.length; i++) {
    const d = new Date(days[i] + 'T00:00:00Z');
    const next = days[i + 1];
    const end = !next || (step === 'month' ? next.slice(0, 7) !== days[i].slice(0, 7) : d.getUTCDay() === 0);
    if (end && data.value[i] > 0) idx.push(i);
  }
  const tags = Object.keys(data.tagValues)
    .filter((t) => idx.some((i) => Math.abs(data.tagValues[t][i]) > 1))
    .sort((a, b) => data.tagValues[b][days.length - 1] - data.tagValues[a][days.length - 1]);
  const total = (i: number) => tags.reduce((s, t) => s + Math.max(0, data.tagValues[t][i]), 0) || 1;
  const base = timeBase({ days: idx.map((i) => days[i]), y: mode === 'pct' ? 'pct' : 'pln', tooltip: mode === 'pct' ? (v) => (v == null ? '–' : v.toFixed(1).replace('.', ',') + '%') : fmtPln, yExtra: mode === 'pct' ? { max: 100 } : {} });
  const option = {
    ...base,
    legend: { ...base.legend, type: 'scroll' },
    series: tags.map((t, k) => ({
      name: t,
      type: 'line',
      stack: 'all',
      areaStyle: { opacity: 0.85 },
      lineStyle: { width: 0.5 },
      showSymbol: false,
      color: colorFor(t, k),
      data: idx.map((i) => {
        const v = Math.max(0, data.tagValues[t][i]);
        return mode === 'pct' ? +((v / total(i)) * 100).toFixed(2) : Math.round(v);
      }),
    })),
  };
  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 8 }}>
        <div className="seg">
          <button className={mode === 'pct' ? 'active' : ''} onClick={() => setMode('pct')}>
            Udział %
          </button>
          <button className={mode === 'pln' ? 'active' : ''} onClick={() => setMode('pln')}>
            Wartość zł
          </button>
        </div>
        <div className="seg">
          <button className={step === 'month' ? 'active' : ''} onClick={() => setStep('month')}>
            Miesięcznie
          </button>
          <button className={step === 'week' ? 'active' : ''} onClick={() => setStep('week')}>
            Tygodniowo
          </button>
        </div>
      </div>
      <ReactECharts option={option} style={{ height: 480 }} notMerge />
    </div>
  );
}
