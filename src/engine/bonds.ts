// Polish retail treasury bonds (EDO, COI, ROR, DOR...) valued by formula.
// Parameters live in data/bonds.json (series params, CPI y/y, NBP reference rate).
import { readJson } from './store';

export interface BondSeries {
  type: 'EDO' | 'COI' | 'ROR' | 'DOR' | 'TOS' | 'OTS';
  firstRate: number; // % p.a., first interest period
  margin: number; // % added to CPI (EDO/COI) or NBP ref rate (ROR/DOR)
  maturity?: string;
}

export interface BondsData {
  cpiLagMonths: number; // EDO/COI: CPI of month (periodStart - lag) is used
  refLagDays: number; // ROR/DOR: NBP rate valid `refLagDays` before coupon period start
  taxRate: number;
  series: Record<string, BondSeries>;
  cpi: Record<string, number | null>; // "YYYY-MM" -> index (prev year = 100)
  nbpRef: { from: string; rate: number }[];
}

let cache: BondsData | null = null;
export function bondsData(reload = false): BondsData {
  if (!cache || reload)
    cache = readJson<BondsData>('bonds.json', {
      cpiLagMonths: 2,
      refLagDays: 1,
      taxRate: 0.19,
      series: {},
      cpi: {},
      nbpRef: [],
    });
  return cache;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const dnum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;

export function addMonths(d: string, m: number): string {
  const y = +d.slice(0, 4),
    mo = +d.slice(5, 7) - 1 + m,
    day = +d.slice(8, 10);
  const yy = y + Math.floor(mo / 12),
    mm = ((mo % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${yy}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

export function cpiFor(month: string, data = bondsData()): { value: number; estimated: boolean } {
  const v = data.cpi[month];
  if (v != null) return { value: v, estimated: false };
  // not published yet: last known value
  const known = Object.keys(data.cpi)
    .filter((k) => data.cpi[k] != null && k <= month)
    .sort();
  const k = known[known.length - 1];
  return { value: k ? (data.cpi[k] as number) : 100, estimated: true };
}

export function nbpRefOn(d: string, data = bondsData()): number {
  let rate = data.nbpRef[0]?.rate ?? 0;
  for (const r of data.nbpRef) if (r.from <= d) rate = r.rate;
  return rate;
}

/** Interest rate (%) of period starting at `start` (k = period index from 0). */
export function periodRate(s: BondSeries, k: number, start: string, data = bondsData()): number {
  if (k === 0) return s.firstRate;
  if (s.type === 'EDO' || s.type === 'COI') {
    const m = addMonths(start, -data.cpiLagMonths).slice(0, 7);
    return Math.max(0, cpiFor(m, data).value - 100) + s.margin;
  }
  if (s.type === 'ROR' || s.type === 'DOR') {
    const d = new Date(dnum(start) * 864e5 - data.refLagDays * 864e5).toISOString().slice(0, 10);
    return nbpRefOn(d, data) + s.margin;
  }
  return s.firstRate; // fixed-rate (TOS/OTS)
}

const monthlyCoupon = (t: BondSeries['type']) => t === 'ROR' || t === 'DOR';

/** Value of one bond (nominal 100) bought on `buy`, at date `d`, before tax and early-redemption fee. */
export function bondUnitValue(seriesName: string, buy: string, d: string): number | undefined {
  const data = bondsData();
  const s = data.series[seriesName];
  if (!s) return undefined;
  if (d < buy) return 100;
  if (monthlyCoupon(s.type)) {
    // coupon paid monthly – value is nominal plus accrued interest of the running month
    let k = 0,
      start = buy;
    while (addMonths(buy, k + 1) <= d) k++;
    start = addMonths(buy, k);
    const end = addMonths(buy, k + 1);
    const r = periodRate(s, k, start, data) / 100;
    return r2(100 + 100 * (r / 12) * ((dnum(d) - dnum(start)) / (dnum(end) - dnum(start))));
  }
  // yearly capitalisation (EDO, COI-like but COI pays out – treated as capitalised approximation)
  let v = 100,
    k = 0;
  while (addMonths(buy, 12 * (k + 1)) <= d) {
    const start = addMonths(buy, 12 * k);
    v = r2(v * (1 + periodRate(s, k, start, data) / 100));
    k++;
  }
  const start = addMonths(buy, 12 * k),
    end = addMonths(buy, 12 * (k + 1));
  const r = periodRate(s, k, start, data) / 100;
  return r2(v + v * r * ((dnum(d) - dnum(start)) / (dnum(end) - dnum(start))));
}

/** Coupon dates and gross coupon per bond for monthly-coupon bonds, between (after, upTo]. */
export function couponsBetween(seriesName: string, buy: string, after: string, upTo: string) {
  const data = bondsData();
  const s = data.series[seriesName];
  if (!s || !monthlyCoupon(s.type)) return [];
  const out: { date: string; gross: number }[] = [];
  for (let k = 0; ; k++) {
    const pay = addMonths(buy, k + 1);
    if (pay > upTo || (s.maturity && pay > s.maturity)) break;
    if (pay <= after) continue;
    const r = periodRate(s, k, addMonths(buy, k), data) / 100;
    out.push({ date: pay, gross: r2((100 * r) / 12) });
  }
  return out;
}
