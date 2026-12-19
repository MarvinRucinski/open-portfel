// Return metrics.
//
// TWR (time-weighted return): each day r_t = (V_t - V_{t-1} - F_t) / (V_{t-1} + max(F_t, 0)), where
// F_t = net external flow (deposits - withdrawals) on day t; deposits are assumed at the start of the
// day, withdrawals at the end (so "sell everything and withdraw" is not a -100% day). Daily returns are
// chained: TWR = Π(1 + r_t) - 1. Flows do not affect it, so it measures the investments
// themselves and is comparable with benchmarks.
//
// MWR (money-weighted return, XIRR): the single annual rate r that makes
// -V_start - Σ F_t (1+r)^-(t/365) + V_end (1+r)^-(T/365) = 0. It is "your" return: timing and
// size of deposits matter. Shown annualised (p.a.) and as cumulative ((1+r)^(T/365) - 1).
import type { Series } from './engine';

const dnum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;

export function twrIndex(s: Series): number[] {
  const idx = new Array(s.days.length).fill(1);
  for (let i = 1; i < s.days.length; i++) {
    const base = s.value[i - 1] + Math.max(s.flow[i], 0);
    const r = base > 1 ? (s.value[i] - s.value[i - 1] - s.flow[i]) / base : 0;
    idx[i] = idx[i - 1] * (1 + r);
  }
  return idx;
}

/** XIRR; cashflows from investor's perspective (negative = money in). Returns annual rate or null. */
export function xirr(flows: { t: number; a: number }[]): number | null {
  const f = flows.filter((x) => Math.abs(x.a) > 1e-9);
  if (f.length < 2 || !f.some((x) => x.a > 0) || !f.some((x) => x.a < 0)) return null;
  const t0 = f[0].t;
  const npv = (r: number) => f.reduce((s, x) => s + x.a / Math.pow(1 + r, (x.t - t0) / 365), 0);
  let lo = -0.9999,
    hi = 10;
  let flo = npv(lo),
    fhi = npv(hi);
  if (flo * fhi > 0) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-7) return mid;
    if (flo * fm < 0) {
      hi = mid;
      fhi = fm;
    } else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

export interface PeriodStats {
  from: string;
  to: string;
  startValue: number;
  endValue: number;
  netFlows: number;
  income: number;
  profit: number;
  twr: number; // cumulative, %
  twrAnnual: number | null; // % p.a. (only for >= 1 year)
  mwrAnnual: number | null; // % p.a.
  mwr: number | null; // cumulative, %
}

export function periodStats(s: Series, iFrom: number, iTo: number, twr = twrIndex(s)): PeriodStats {
  // Start = end of day iFrom. If the portfolio was empty then, start at its first flow instead.
  let a = iFrom;
  let startValue = s.value[iFrom];
  let firstFlow = iFrom + 1;
  if (iFrom === 0 || Math.abs(startValue) < 0.01) {
    a = iFrom;
    while (a < iTo && s.flow[a] === 0 && s.value[a] === 0) a++;
    startValue = 0;
    firstFlow = a;
  }
  const flows: { t: number; a: number }[] = [];
  if (startValue > 0) flows.push({ t: dnum(s.days[a]), a: -startValue });
  let net = 0,
    income = 0;
  for (let i = firstFlow; i <= iTo; i++) {
    if (s.flow[i]) {
      flows.push({ t: dnum(s.days[i]), a: -s.flow[i] });
      net += s.flow[i];
    }
    income += s.income[i];
  }
  const endValue = s.value[iTo];
  flows.push({ t: dnum(s.days[iTo]), a: endValue });
  const years = (dnum(s.days[iTo]) - dnum(s.days[a])) / 365;
  const twrCum = (twr[iTo] / twr[a] - 1) * 100;
  const irr = xirr(flows.sort((x, y) => x.t - y.t));
  return {
    from: s.days[a],
    to: s.days[iTo],
    startValue,
    endValue,
    netFlows: net,
    income,
    profit: endValue - startValue - net,
    twr: twrCum,
    twrAnnual: years >= 1 ? (Math.pow(1 + twrCum / 100, 1 / years) - 1) * 100 : null,
    mwrAnnual: irr != null && years >= 1 ? irr * 100 : null,
    mwr: irr != null ? (Math.pow(1 + irr, Math.max(years, 0)) - 1) * 100 : null,
  };
}

export function indexOfDate(days: string[], d: string): number {
  let lo = 0,
    hi = days.length - 1,
    ans = 0;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (days[m] <= d) {
      ans = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return ans;
}

/**
 * Polish CPI inflation over [from, to] in % p.a., chained from GUS y/y readings (bonds.json → cpi["YYYY-MM"], e.g. 103.2).
 * Walks back from the latest reading at or before `to` in 12-month steps; a partial year uses that reading pro rata.
 * null when the period is shorter than a year or readings are missing.
 */
export function cpiAnnual(cpi: Record<string, number | null>, from: string, to: string): number | null {
  const ym = (d: string) => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1;
  const key = (m: number) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
  const months = (Date.parse(to) - Date.parse(from)) / (365.25 / 12) / 86400e3;
  if (months < 11.9) return null; // same rule as twrAnnual (≥ 1 year)
  let m = ym(to);
  while (cpi[key(m)] == null && m > ym(to) - 6) m--;
  let left = months;
  let factor = 1;
  while (left > 0.01) {
    const v = cpi[key(m)];
    if (v == null) return null;
    const step = Math.min(12, left);
    factor *= Math.pow(v / 100, step / 12);
    left -= step;
    m -= 12;
  }
  return (Math.pow(factor, 12 / months) - 1) * 100;
}

export function annualStats(s: Series) {
  const twr = twrIndex(s);
  const years = [...new Set(s.days.map((d) => d.slice(0, 4)))];
  return years.map((y) => {
    const iFrom = Math.max(0, indexOfDate(s.days, `${+y - 1}-12-31`));
    const iTo = indexOfDate(s.days, `${y}-12-31`);
    return { year: +y, ...periodStats(s, iFrom, iTo, twr) };
  });
}
