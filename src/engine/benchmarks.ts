// Benchmarks as PLN index series aligned to engine days. Definitions: data/benchmarks.json
import { cpiFor, nbpRefOn, bondsData } from './bonds';
import { align, fetchYahooTR, readSeries } from './market';
import type { MarketData } from './engine';
import { readJson, writeJson } from './store';

export type BenchmarkDef =
  | { id: string; name: string; kind: 'yahoo'; symbol: string; currency: string; divisor?: number }
  | { id: string; name: string; kind: 'cpi'; margin?: number; editable?: boolean }
  | { id: string; name: string; kind: 'const'; rate: number; editable?: boolean }
  | { id: string; name: string; kind: 'nbp'; spread?: number }
  | { id: string; name: string; kind: 'mix'; parts: { id: string; weight: number }[] };

const pctLabel = (x: number) => String(x).replace('.', ',');

/** Editable benchmarks (`editable: true`) have their % set in the UI; their name follows the value. */
export function editableValue(b: BenchmarkDef): number | undefined {
  if (!('editable' in b) || !b.editable) return undefined;
  return b.kind === 'const' ? b.rate : b.kind === 'cpi' ? b.margin ?? 0 : undefined;
}

export function benchmarkDefs(): BenchmarkDef[] {
  return readJson<BenchmarkDef[]>('benchmarks.json', []).map((b) => {
    const v = editableValue(b);
    if (v == null) return b;
    return { ...b, name: b.kind === 'const' ? `Stała stopa ${pctLabel(v)}% p.a.` : `Inflacja + ${pctLabel(v)}% p.a.` };
  });
}

export function setBenchmarkValue(id: string, value: number) {
  const defs = readJson<BenchmarkDef[]>('benchmarks.json', []);
  const b = defs.find((d) => d.id === id);
  if (!b || editableValue(b) == null) throw new Error('Tego benchmarku nie da się edytować');
  if (b.kind === 'const') b.rate = value;
  else if (b.kind === 'cpi') b.margin = value;
  writeJson('benchmarks.json', defs);
}

const dnum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;

export async function benchmarkSeries(days: string[], market: MarketData, offline = false) {
  const defs = benchmarkDefs();
  const out: Record<string, (number | null)[]> = {};
  const warnings: string[] = [];
  const data = bondsData();
  for (const b of defs.filter((d) => d.kind !== 'mix')) {
    if (b.kind === 'yahoo') {
      let s;
      try {
        s = offline ? readSeries('yahoo', b.symbol + '__tr') : await fetchYahooTR(b.symbol);
      } catch (e: any) {
        warnings.push(`Benchmark ${b.name}: ${e.message}`);
        s = readSeries('yahoo', b.symbol + '__tr');
      }
      const first = s[0]?.d;
      const px = align(s, days, false);
      const fx = market.fx[b.currency] ?? days.map(() => 1);
      out[b.id] = days.map((d, i) => (first && d >= first && px[i] != null && fx[i] != null ? (px[i]! / (b.divisor ?? 1)) * fx[i]! : null));
    } else if (b.kind === 'const') {
      out[b.id] = days.map((d) => Math.pow(1 + b.rate / 100, (dnum(d) - dnum(days[0])) / 365));
    } else if (b.kind === 'cpi') {
      // monthly price level from y/y CPI: each month grows by (yoy)^(1/12); daily interpolation
      let level = 1;
      out[b.id] = days.map((d, i) => {
        if (i > 0) {
          const yoy = cpiFor(d.slice(0, 7), data).value / 100;
          const daysInMonth = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate();
          level *= Math.pow(yoy, 1 / 12 / daysInMonth) * Math.pow(1 + (b.margin ?? 0) / 100, 1 / 365);
        }
        return level;
      });
    } else if (b.kind === 'nbp') {
      let level = 1;
      out[b.id] = days.map((d, i) => {
        if (i > 0) level *= 1 + Math.max(0, nbpRefOn(d, data) - (b.spread ?? 0)) / 100 / 365;
        return level;
      });
    }
  }
  for (const b of defs) {
    if (b.kind !== 'mix') continue;
    // daily-rebalanced mix of daily returns
    let level = 1;
    out[b.id] = days.map((_, i) => {
      if (i > 0) {
        let r = 0;
        for (const p of b.parts) {
          const s = out[p.id];
          const a = s?.[i - 1],
            c = s?.[i];
          if (a != null && c != null && a > 0) r += p.weight * (c / a - 1);
        }
        level *= 1 + r;
      }
      return level;
    });
  }
  return { defs, series: out, warnings };
}
