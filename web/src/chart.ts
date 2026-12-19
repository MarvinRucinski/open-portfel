// One visual language for every chart: the same meaning always has the same colour and line style.
import { PALETTE } from './api';

export const C = {
  value: '#2563eb', // wartość (portfela / waloru) – niebieska linia z wypełnieniem
  contrib: '#eab308', // wkład netto – żółta ciągła linia schodkowa
  profit: '#059669', // zysk – zielony
  loss: '#dc2626', // strata – czerwony
  income: '#d97706', // dywidendy / odsetki – bursztynowy
  portfolio: '#111827', // stopa zwrotu portfela (TWR) – gruba czarna linia
  price: '#7c3aed', // kurs waloru – fioletowa linia (to nie wartość pozycji)
  mwr: '#94a3b8', // MWR – jasny szary
  buy: '#16a34a',
  sell: '#dc2626',
  axis: '#9ca3af',
  grid: '#eef2f7',
  text: '#4b5563',
};

/** Ready-made series styles. */
export const S = {
  value: { type: 'line', showSymbol: false, color: C.value, lineStyle: { width: 2 }, areaStyle: { color: C.value, opacity: 0.1 } },
  contrib: { type: 'line', step: 'end', showSymbol: false, color: C.contrib, lineStyle: { width: 2 } },
  profit: { type: 'line', showSymbol: false, color: C.profit, lineStyle: { width: 1.2, type: 'dotted' } },
  income: { type: 'line', showSymbol: false, color: C.income, lineStyle: { width: 1.2 } },
  portfolio: { type: 'line', color: C.portfolio, lineStyle: { width: 3 } },
  price: { type: 'line', showSymbol: false, color: C.price, lineStyle: { width: 1.5 } },
  bench: { type: 'line', connectNulls: true, lineStyle: { width: 1.5 } },
} as const;

export interface OpMark {
  date: string;
  y: number;
  qty?: number;
  price?: number;
  cur?: string;
  account?: string;
}
/** Buy / sell markers: big dots with a white ring. */
export function opMarks(kind: 'BUY' | 'SELL', marks: OpMark[]) {
  const color = kind === 'BUY' ? C.buy : C.sell;
  const name = kind === 'BUY' ? 'Kupno' : 'Sprzedaż';
  return {
    name,
    type: 'scatter',
    z: 10,
    symbol: 'circle',
    symbolSize: 12,
    color,
    itemStyle: { borderColor: '#fff', borderWidth: 2, shadowBlur: 3, shadowColor: 'rgba(0,0,0,0.25)' },
    data: marks.map((m) => ({ value: [m.date, m.y], m })),
    tooltip: {
      trigger: 'item',
      formatter: (p: any) => {
        const m: OpMark = p.data.m;
        const q = m.qty != null ? `${m.qty.toLocaleString('pl-PL', { maximumFractionDigits: 8 })} szt.` : '';
        const px = m.price != null ? ` po ${m.price.toLocaleString('pl-PL', { maximumFractionDigits: 4 })} ${m.cur ?? ''}` : '';
        return `<b style="color:${color}">● ${name}</b> ${m.date}<br/>${q}${px}${m.account ? '<br/>' + m.account : ''}`;
      },
    },
  };
}

/** Stable colour of a benchmark: by its position in the benchmark list (same in every view). */
export const benchColor = (defs: { id: string }[], id: string) => PALETTE[Math.max(0, defs.findIndex((d) => d.id === id)) % PALETTE.length];

export const fmtPln = (v: number | null) => (v == null ? '–' : Math.round(v).toLocaleString('pl-PL') + ' zł');
export const fmtPct = (v: number | null, d = 2) => (v == null ? '–' : v.toFixed(d).replace('.', ',') + '%');
export const axisPln = (v: number) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('pl-PL') + ' tys.' : v.toLocaleString('pl-PL'));
export const axisPct = (v: number) => v + '%';

const axisCommon = {
  axisLine: { lineStyle: { color: C.axis } },
  axisTick: { show: false },
  axisLabel: { color: C.text, fontSize: 11 },
};

/** Base option for charts over time (category x axis with dates, zoom slider). */
export function timeBase(o: { days: string[]; y: 'pln' | 'pct' | 'num'; tooltip?: (v: number | null) => string; legend?: boolean; zoom?: boolean; yExtra?: object }) {
  const zoom = o.zoom ?? true;
  return {
    textStyle: { fontFamily: 'inherit' },
    animationDuration: 300,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: C.axis, type: 'dashed' } },
      valueFormatter: o.tooltip ?? (o.y === 'pln' ? fmtPln : o.y === 'num' ? (v: number | null) => (v == null ? '–' : v.toLocaleString('pl-PL', { maximumFractionDigits: 2 })) : (v: number | null) => fmtPct(v)),
    },
    legend: o.legend === false ? undefined : { top: 0, icon: 'roundRect', itemWidth: 14, itemHeight: 4, textStyle: { color: C.text } },
    grid: { left: 12, right: 16, top: o.legend === false ? 12 : 36, bottom: zoom ? 58 : 24, containLabel: true },
    xAxis: { type: 'category', data: o.days, boundaryGap: false, ...axisCommon },
    yAxis: {
      type: 'value',
      ...axisCommon,
      axisLine: { show: false },
      splitLine: { lineStyle: { color: C.grid } },
      axisLabel: { ...axisCommon.axisLabel, formatter: o.y === 'pln' ? axisPln : o.y === 'num' ? (v: number) => v.toLocaleString('pl-PL') : axisPct },
      ...o.yExtra,
    },
    dataZoom: zoom
      ? [
          { type: 'inside' },
          { type: 'slider', height: 18, bottom: 8, borderColor: C.grid, fillerColor: 'rgba(37,99,235,0.08)', handleStyle: { color: '#fff', borderColor: C.axis }, dataBackground: { lineStyle: { color: C.axis }, areaStyle: { color: C.grid } } },
        ]
      : undefined,
  };
}

/** Base option for bar charts by category (years). */
export function barBase(o: { categories: string[] }) {
  return {
    textStyle: { fontFamily: 'inherit' },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number | null) => fmtPct(v) },
    legend: { top: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 8, textStyle: { color: C.text } },
    grid: { left: 12, right: 16, top: 36, bottom: 12, containLabel: true },
    xAxis: { type: 'category', data: o.categories, ...axisCommon },
    yAxis: { type: 'value', ...axisCommon, axisLine: { show: false }, splitLine: { lineStyle: { color: C.grid } }, axisLabel: { ...axisCommon.axisLabel, formatter: axisPct } },
  };
}
