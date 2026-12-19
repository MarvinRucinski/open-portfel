// Market data: Yahoo Finance (instruments, benchmarks, gold), NBP (FX).
// Everything is cached in /cache as JSON; refreshMarketData() updates stale files.
import fs from 'node:fs';
import path from 'node:path';
import type { PricePoint } from './types';
import { ROOT, readJson } from './store';

const CACHE = path.join(ROOT, 'cache');
const UA = 'Mozilla/5.0 (portfel-local)';
const HISTORY_FROM = '2019-01-01';

function cacheFile(kind: string, key: string) {
  return path.join(CACHE, kind, key.replace(/[^A-Za-z0-9._=-]/g, '_') + '.json');
}

export function readSeries(kind: string, key: string): PricePoint[] {
  const f = cacheFile(kind, key);
  if (!fs.existsSync(f)) return [];
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

function writeSeries(kind: string, key: string, s: PricePoint[]) {
  const f = cacheFile(kind, key);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(s));
}

function isFresh(kind: string, key: string, maxAgeH: number) {
  const f = cacheFile(kind, key);
  return fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < maxAgeH * 3600e3;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

// 1 h: during a session Yahoo returns today's candle with the current (≈15 min delayed) price
export function fetchYahoo(symbol: string, maxAgeH = 1): Promise<PricePoint[]> {
  return fetchYahooRange(symbol, 'yahoo', HISTORY_FROM, maxAgeH);
}

/** Full quote history (from listing), for instrument price charts only. Cached separately in cache/yahoo-max. */
export async function fetchYahooMax(symbol: string, maxAgeH = 24): Promise<PricePoint[]> {
  try {
    return await fetchYahooRange(symbol, 'yahoo-max', '1970-01-02', maxAgeH);
  } catch {
    const old = readSeries('yahoo-max', symbol);
    return old.length ? old : readSeries('yahoo', symbol);
  }
}

async function fetchYahooRange(symbol: string, kind: string, from: string, maxAgeH: number): Promise<PricePoint[]> {
  if (isFresh(kind, symbol, maxAgeH)) return readSeries(kind, symbol);
  const p1 = Math.floor(new Date(from).getTime() / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d&events=split`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Yahoo ${symbol}: HTTP ${res.status}`);
  const j: any = await res.json();
  const r = j?.chart?.result?.[0];
  if (!r) throw new Error(`Yahoo ${symbol}: ${j?.chart?.error?.description ?? 'no data'}`);
  const ts: number[] = r.timestamp ?? [];
  // adjclose would include dividends; we use close (dividends are booked as operations)
  const close: (number | null)[] = r.indicators?.quote?.[0]?.close ?? [];
  const gmtoff: number = r.meta?.gmtoffset ?? 0;
  const out: PricePoint[] = [];
  ts.forEach((t, i) => {
    const c = close[i];
    if (c == null || !isFinite(c)) return;
    const d = iso(new Date((t + gmtoff) * 1000));
    if (out.length && out[out.length - 1].d === d) out[out.length - 1].c = c;
    else out.push({ d, c });
  });
  // the day's candle often has close = null (e.g. XETRA after the session); meta holds the last real price
  const mp: number | undefined = r.meta?.regularMarketPrice;
  const mt: number | undefined = r.meta?.regularMarketTime;
  if (mp && isFinite(mp) && mt) {
    const d = iso(new Date((mt + gmtoff) * 1000));
    const last = out[out.length - 1];
    if (!last || d > last.d) out.push({ d, c: mp });
    else if (d === last.d) last.c = mp;
  }
  writeSeries(kind, symbol, out);
  return out;
}

/** Total-return variant (adjclose) – used for benchmarks only. */
export async function fetchYahooTR(symbol: string, maxAgeH = 6): Promise<PricePoint[]> {
  const key = symbol + '__tr';
  if (isFresh('yahoo', key, maxAgeH)) return readSeries('yahoo', key);
  const p1 = Math.floor(new Date(HISTORY_FROM).getTime() / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d&events=div,split`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Yahoo ${symbol}: HTTP ${res.status}`);
  const j: any = await res.json();
  const r = j?.chart?.result?.[0];
  if (!r) throw new Error(`Yahoo ${symbol}: ${j?.chart?.error?.description ?? 'no data'}`);
  const ts: number[] = r.timestamp ?? [];
  const adj: (number | null)[] = r.indicators?.adjclose?.[0]?.adjclose ?? r.indicators?.quote?.[0]?.close ?? [];
  const gmtoff: number = r.meta?.gmtoffset ?? 0;
  const out: PricePoint[] = [];
  ts.forEach((t, i) => {
    const c = adj[i];
    if (c == null || !isFinite(c)) return;
    const d = iso(new Date((t + gmtoff) * 1000));
    if (out.length && out[out.length - 1].d === d) out[out.length - 1].c = c;
    else out.push({ d, c });
  });
  writeSeries('yahoo', key, out);
  return out;
}

/** NBP table A mid rates, PLN per 1 unit of currency. */
export async function fetchNbp(cur: string, maxAgeH = 6): Promise<PricePoint[]> {
  if (cur === 'PLN') return [];
  if (isFresh('nbp', cur, maxAgeH)) return readSeries('nbp', cur);
  const out: PricePoint[] = [];
  const end = new Date();
  for (let y = new Date(HISTORY_FROM).getFullYear(); y <= end.getFullYear(); y++) {
    const from = `${y}-01-01`;
    const to = y === end.getFullYear() ? iso(end) : `${y}-12-31`;
    const url = `https://api.nbp.pl/api/exchangerates/rates/a/${cur.toLowerCase()}/${from}/${to}/?format=json`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`NBP ${cur} ${y}: HTTP ${res.status}`);
    const j: any = await res.json();
    for (const r of j.rates) out.push({ d: r.effectiveDate, c: r.mid });
  }
  writeSeries('nbp', cur, out);
  return out;
}

export function manualPrices(): Record<string, PricePoint[]> {
  return readJson('manual-prices.json', {});
}

/** Last value with date <= d (series sorted ascending). */
export function valueAt(s: PricePoint[], d: string): number | undefined {
  let lo = 0,
    hi = s.length - 1,
    ans = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (s[m].d <= d) {
      ans = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return ans >= 0 ? s[ans].c : undefined;
}

/** Forward-filled array aligned to `days`. Before first quote: first known value (or undefined). */
export function align(s: PricePoint[], days: string[], backfill = true): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(days.length);
  let j = 0;
  let last: number | undefined = backfill && s.length ? s[0].c : undefined;
  for (let i = 0; i < days.length; i++) {
    while (j < s.length && s[j].d <= days[i]) last = s[j++].c;
    out[i] = last;
  }
  return out;
}
