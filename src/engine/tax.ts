// PIT-38 tax engine, computed from the operations ledger (data/operations.json).
//
// Unlike pitownik (which parses broker files), here every BUY/SELL/DIVIDEND/TAX/FEE
// is already imported. We replay them per account+ticker with FIFO, derive the tax
// date (settlement day), convert each leg at the NBP rate from the last business day
// before that date (art. 11a PIT), and aggregate per tax year.
//
// Sources kept separate on purpose:
//  - securities (akcje/ETF na kontach zwykłych)  -> PIT-38, art. 17
//  - crypto (waluty wirtualne)                    -> PIT-38, art. 30b (osobne źródło/strata)
//  - dividends (dywidendy + WHT)                  -> zryczałtowany 19%, art. 30a, PIT-38/PIT-ZG
//  - physical gold (rzeczy ruchome)               -> informacyjnie; zwykle PIT-36 / reguła 6 mies.
//  - interest                                     -> informacyjnie (podatek pobiera broker)
//
// Legal references and rounding mirror ~/code/pitownik (MIT).
import { fetchNbp, readSeries } from './market';
import { loadState, readJson, writeJson, type State } from './store';
import type { Account, Instrument, Operation } from './types';

export const TAX_RATE = 0.19;
const SETTINGS_FILE = 'pit38.json';

// ─────────────────────────────────────────────────────────────
// Settings (data/pit38.json, git-ignored like the rest of data/)
// ─────────────────────────────────────────────────────────────

export type SettlementMode = 'auto' | 'T1' | 'T2' | 'trade';
export type DividendMode = 'auto' | 'gross' | 'net';
export type Bucket = 'securities' | 'crypto' | 'gold';

export interface TaxSettings {
  /** how the tax date is derived when an operation has no explicit settleDate */
  settlement: SettlementMode;
  /** account key (`portfolio::account`) -> force include/exclude; missing = default by account kind */
  accountIncluded: Record<string, boolean>;
  /** explicit loss deduction entered by the user: key `${bucket}:${year}` -> PLN */
  lossDeduction: Record<string, number>;
  /** losses from years before the ledger history: bucket -> loss year -> amount PLN */
  lossOpening: { securities: Record<string, number>; crypto: Record<string, number> };
  /** how DIVIDEND cash amounts are booked (auto = gross when a separate WHT op exists) */
  dividendsGross: DividendMode;
}

export const DEFAULT_TAX_SETTINGS: TaxSettings = {
  settlement: 'auto',
  accountIncluded: {},
  lossDeduction: {},
  lossOpening: { securities: {}, crypto: {} },
  dividendsGross: 'auto',
};

export function loadTaxSettings(): TaxSettings {
  const raw = readJson<Partial<TaxSettings>>(SETTINGS_FILE, {});
  return {
    ...DEFAULT_TAX_SETTINGS,
    ...raw,
    accountIncluded: raw.accountIncluded ?? {},
    lossDeduction: raw.lossDeduction ?? {},
    lossOpening: {
      securities: raw.lossOpening?.securities ?? {},
      crypto: raw.lossOpening?.crypto ?? {},
    },
  };
}

export function saveTaxSettings(patch: Partial<TaxSettings>): TaxSettings {
  const next: TaxSettings = { ...loadTaxSettings(), ...patch };
  writeJson(SETTINGS_FILE, next);
  return next;
}

export const accountKey = (portfolio: string, account: string) => `${portfolio}::${account}`;

// ─────────────────────────────────────────────────────────────
// Dates: settlement day (ported from pitownik)
// ─────────────────────────────────────────────────────────────

export function isoOf(d: Date): string {
  return [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, '0'),
    String(d.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

export function subtractDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - n);
  return isoOf(dt);
}

/** Easter Sunday (Gregorian), Meeus/Jones/Butcher. */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Polish public holidays (fixed + Easter/Poniedziałek Wielkanocny/Boże Ciało). */
export function isPolishHoliday(iso: string): boolean {
  const md = iso.slice(5);
  const fixed = new Set([
    '01-01', '01-06', '05-01', '05-03', '08-15',
    '11-01', '11-11', '12-25', '12-26',
  ]);
  if (fixed.has(md)) return true;
  const easter = easterSunday(Number(iso.slice(0, 4)));
  return iso === easter || iso === subtractDays(easter, -1) || iso === subtractDays(easter, -60);
}

/** Add n settlement business days (weekends + PL holidays skipped). */
export function addBusinessDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  let left = n;
  while (left > 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    const dow = dt.getUTCDay();
    const iso2 = isoOf(dt);
    if (dow !== 0 && dow !== 6 && !isPolishHoliday(iso2)) left--;
  }
  return isoOf(dt);
}

/**
 * Tax date of a trade. `marketCurrency` is the instrument/trading currency
 * (auto mode: USD → T+1 USA, otherwise T+2 UE). Crypto and physical gold settle
 * immediately, so their transaction date is used.
 */
export function taxDateFor(
  date: string,
  marketCurrency: string | undefined,
  mode: SettlementMode,
  bucket: Bucket,
  explicit?: string,
): string {
  if (explicit) return explicit;
  if (bucket !== 'securities') return date;
  if (mode === 'trade') return date;
  if (mode === 'T1') return addBusinessDays(date, 1);
  if (mode === 'T2') return addBusinessDays(date, 2);
  return addBusinessDays(date, (marketCurrency ?? '').toUpperCase() === 'USD' ? 1 : 2);
}

// ─────────────────────────────────────────────────────────────
// Rounding (art. 63 Ordynacji podatkowej)
// ─────────────────────────────────────────────────────────────

/** Full zł: halves round up (and away from zero for negatives). */
export function roundPln(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

/** Up to full grosze, always up (art. 63 § 1a: dividends/interest). */
export function roundUpGrosze(x: number): number {
  const v = Math.ceil(x * 100 - 1e-6) / 100;
  return v === 0 ? 0 : v;
}

// ─────────────────────────────────────────────────────────────
// FX: NBP rate from the last business day BEFORE the tax date
// ─────────────────────────────────────────────────────────────

export interface FxRate {
  rate: number;
  date: string | null;
  /** true when the strict previous-day lookup failed and an older rate was used */
  approx?: boolean;
}

export type FxResolver = (currency: string | undefined, date: string) => FxRate;

/** Build a resolver from NBP table-A series (ascending {d,c}). */
export function makeFxResolver(series: Map<string, { d: string; c: number }[]>): FxResolver {
  return (currency, date) => {
    const cur = (currency ?? 'PLN').toUpperCase();
    if (!cur || cur === 'PLN') return { rate: 1, date: null };
    const s = series.get(cur);
    if (!s || !s.length) return { rate: NaN, date: null };
    const lower = subtractDays(date, 7);
    let found: { d: string; c: number } | undefined;
    for (const p of s) {
      if (p.d < date && p.d >= lower) found = p; // ascending → last wins
    }
    if (found) return { rate: found.c, date: found.d };
    let fallback: { d: string; c: number } | undefined;
    for (const p of s) if (p.d < date) fallback = p;
    if (fallback) return { rate: fallback.c, date: fallback.d, approx: true };
    return { rate: NaN, date: null };
  };
}

/** Download (or read cache) NBP series for every currency used by the ledger. */
export async function loadTaxFx(state: State, force = false): Promise<Map<string, { d: string; c: number }[]>> {
  const currencies = new Set<string>();
  for (const o of state.operations) {
    if (o.cashCurrency) currencies.add(o.cashCurrency);
    if (o.currency) currencies.add(o.currency);
  }
  for (const i of Object.values(state.instruments)) currencies.add(i.currency);
  const out = new Map<string, { d: string; c: number }[]>();
  for (const cur of currencies) {
    if (!cur || cur === 'PLN') continue;
    let s: { d: string; c: number }[] = [];
    try {
      s = await fetchNbp(cur, force ? 0 : 6);
    } catch {
      s = readSeries('nbp', cur);
    }
    if (!s.length) s = readSeries('nbp', cur);
    out.set(cur, s);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────
// Report shapes
// ─────────────────────────────────────────────────────────────

export interface FeePart {
  amount: number;
  currency: string;
  date: string;
}

export interface TaxMatch {
  id: string;
  bucket: Bucket;
  account: string;
  portfolio: string;
  ticker: string;
  name: string;
  currency: string;
  quantity: number;
  buyDate: string;
  buyTaxDate: string;
  buyRate?: number;
  buyRateDate?: string | null;
  sellDate: string;
  sellTaxDate: string;
  sellRate?: number;
  sellRateDate?: string | null;
  /** gross sale proceeds in the cash currency */
  revenueLocal: number;
  /** gross purchase cost in the cash currency */
  costLocal: number;
  revenuePln: number;
  costPln: number;
  gainPln: number;
  missingBuy?: boolean;
  warnings: string[];
}

export interface DividendRow {
  id: string;
  date: string;
  taxDate: string;
  account: string;
  ticker?: string;
  name: string;
  currency: string;
  grossLocal: number;
  whtLocal: number;
  grossPln: number;
  whtPln: number;
  rate?: number;
  rateDate?: string | null;
  mode: 'gross' | 'net';
  warnings: string[];
}

export interface GoldRow {
  id: string;
  date: string;
  taxDate: string;
  account: string;
  ticker: string;
  name: string;
  quantity: number;
  buyDate: string;
  sellDate: string;
  revenuePln: number;
  costPln: number;
  gainPln: number;
  /** true when sale happened within 6 months after the purchase month (taxable as movable property) */
  shortTerm: boolean;
  warnings: string[];
}

export interface InterestRow {
  year: number;
  interestPln: number;
  taxPln: number;
}

export interface BucketYear {
  year: number;
  revenuePln: number;
  costPln: number;
  incomeRaw: number;
  revenueR: number;
  costR: number;
  incomeR: number;
  loss: number;
  suggestedDeduction: number;
  deduction: number;
  deductionOverridden: boolean;
  base: number;
  tax: number;
  matches: TaxMatch[];
  warnings: string[];
}

export interface DividendYear {
  year: number;
  grossPln: number;
  whtPln: number;
  base: number;
  due: number;
  topUp: number;
  rows: DividendRow[];
}

export interface GoldYear {
  year: number;
  revenuePln: number;
  costPln: number;
  gainPln: number;
  taxableGainPln: number;
  rows: GoldRow[];
}

export interface PitYearReport {
  year: number;
  securities: BucketYear;
  crypto: BucketYear;
  dividends: DividendYear;
  gold: GoldYear;
  interest: InterestRow;
  totalTax: number;
  warnings: string[];
}

export interface AccountTaxView {
  key: string;
  name: string;
  portfolio: string;
  portfolioName: string;
  kind?: string;
  broker?: string;
  defaultIncluded: boolean;
  included: boolean;
  reason: string;
  trades: number;
}

export interface OpenLot {
  account: string;
  ticker: string;
  name: string;
  quantity: number;
  costPln: number;
  firstBuy: string;
}

export interface Pit38Report {
  settings: TaxSettings;
  accounts: AccountTaxView[];
  years: number[];
  reports: Record<number, PitYearReport>;
  openLots: OpenLot[];
  warnings: string[];
  generatedAt: string;
}

// ─────────────────────────────────────────────────────────────
// Internal normalised trade
// ─────────────────────────────────────────────────────────────

interface NormTrade {
  op: Operation;
  accountKey: string;
  bucket: Bucket;
  ticker: string;
  qty: number;
  date: string;
  taxDate: string;
  marketCcy: string;
  cashCcy: string;
  grossLocal: number;
  feeParts: FeePart[];
  warnings: string[];
}

interface Lot {
  buy: NormTrade;
  qty: number;
  initialQty: number;
  grossPerUnit: number;
}

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

function classifyBucket(op: Operation, ins: Instrument | undefined, account: Account | undefined): Bucket | 'bond' | null {
  if (ins?.source.kind === 'bond' || account?.kind === 'bonds') return 'bond';
  // Physical gold: the dedicated physical account or a gold-spot instrument.
  // (A gold ETF on a regular brokerage account stays a security.)
  if (account?.kind === 'physical' || ins?.source.kind === 'gold') return 'gold';
  // Crypto: the dedicated crypto account, the app's WAL_ convention, or an
  // instrument explicitly typed/tagged as crypto. Name-only matches (e.g. a
  // blockchain ETF) on a regular securities account stay securities.
  const cryptoMeta = `${ins?.type ?? ''} ${ins?.tag ?? ''} ${account?.kind ?? ''}`;
  if (
    account?.kind === 'crypto' ||
    /krypt|crypto|walut\w* wirtualn/i.test(cryptoMeta) ||
    /^WAL_/i.test(op.ticker ?? '')
  ) {
    return 'crypto';
  }
  if (op.type === 'BUY' || op.type === 'SELL') return 'securities';
  return null;
}

// ─────────────────────────────────────────────────────────────
// Main pure computation
// ─────────────────────────────────────────────────────────────

export function computePit38(state: State, settings: TaxSettings, fx: FxResolver): Pit38Report {
  const warnings: string[] = [];
  const instruments = state.instruments;
  const accountMap = new Map<string, Account>();
  for (const a of state.config.accounts) accountMap.set(accountKey(a.portfolio, a.name), a);
  const portfolioName = (id: string) => state.config.portfolios.find((p) => p.id === id)?.name ?? id;

  // accounts that actually carry tax-relevant operations
  const accountStats = new Map<string, { trades: number; portfolio: string; name: string }>();
  const touch = (o: Operation) => {
    const k = accountKey(o.portfolio, o.account);
    const cur = accountStats.get(k) ?? { trades: 0, portfolio: o.portfolio, name: o.account };
    if (o.type === 'BUY' || o.type === 'SELL') cur.trades++;
    accountStats.set(k, cur);
  };
  for (const o of state.operations) if (['BUY', 'SELL', 'DIVIDEND', 'INTEREST', 'TAX', 'FEE'].includes(o.type)) touch(o);

  const accounts: AccountTaxView[] = [...accountStats.entries()].map(([key, st]) => {
    const a = accountMap.get(key);
    const kind = a?.kind;
    const defaultIncluded = kind !== 'IKE' && kind !== 'IKZE' && kind !== 'bonds' && kind !== 'cash';
    const included = settings.accountIncluded[key] ?? defaultIncluded;
    let reason = '';
    if (kind === 'IKE' || kind === 'IKZE') reason = 'Konto IKE/IKZE – dochody zwolnione (domyślnie poza PIT-38)';
    else if (kind === 'bonds') reason = 'Obligacje – odsetki opodatkowane u źródła';
    else if (kind === 'cash') reason = 'Konto gotówkowe – brak instrumentów';
    else if (!a) reason = 'Konto bez definicji w config.json – sprawdź typ';
    return {
      key, name: st.name, portfolio: st.portfolio, portfolioName: portfolioName(st.portfolio),
      kind, broker: a?.broker, defaultIncluded, included, reason, trades: st.trades,
    };
  }).sort((x, y) => x.portfolioName.localeCompare(y.portfolioName) || x.name.localeCompare(y.name));

  const includedKeys = new Set(accounts.filter((a) => a.included).map((a) => a.key));
  const isIncluded = (o: Operation) => includedKeys.has(accountKey(o.portfolio, o.account));

  // ── normalise trades ──────────────────────────────────────
  const trades: NormTrade[] = [];
  const skippedBonds = new Set<string>();
  for (const o of state.operations) {
    if ((o.type !== 'BUY' && o.type !== 'SELL') || !o.ticker || !o.quantity) continue;
    if (!isIncluded(o)) continue;
    const ins = instruments[o.ticker];
    const acc = accountMap.get(accountKey(o.portfolio, o.account));
    const bucket = classifyBucket(o, ins, acc);
    if (bucket === 'bond' || bucket === null) {
      skippedBonds.add(o.ticker);
      continue;
    }
    const qty = Math.abs(o.quantity);
    const ownFee = o.fee ?? 0;
    const feeIncluded = ownFee > 0;
    const cashTotal = Math.abs(o.cashAmount || 0);
    let grossLocal: number;
    let cashCcy = o.cashCurrency;
    if (cashTotal > 0) {
      if (o.type === 'BUY') grossLocal = feeIncluded ? cashTotal - ownFee : cashTotal;
      else grossLocal = feeIncluded ? cashTotal + ownFee : cashTotal;
    } else if (o.price != null && isFinite(o.price) && qty) {
      grossLocal = qty * o.price;
      cashCcy = o.currency ?? cashCcy;
      warnings.push(`${o.date} ${o.ticker}: brak cashAmount – użyto ilość × cena`);
    } else {
      warnings.push(`${o.date} ${o.ticker}: brak kwoty i ceny – pomijam transakcję`);
      continue;
    }
    const marketCcy = o.currency || ins?.currency || cashCcy;
    const taxDate = taxDateFor(o.date, marketCcy, settings.settlement, bucket, o.settleDate);
    const feeParts: FeePart[] = [];
    if (ownFee > 0) feeParts.push({ amount: ownFee, currency: o.cashCurrency, date: o.date });
    const nt: NormTrade = {
      op: o, accountKey: accountKey(o.portfolio, o.account), bucket, ticker: o.ticker,
      qty, date: o.date, taxDate, marketCcy, cashCcy, grossLocal, feeParts, warnings: [],
    };
    // sanity: qty*price vs cash leg when same currency
    if (o.price != null && o.currency && o.currency === o.cashCurrency) {
      const expected = qty * o.price;
      if (expected > 0 && Math.abs(expected - (feeIncluded ? grossLocal : grossLocal)) / expected > 0.02) {
        nt.warnings.push(`kwota z gotówki (${round6(grossLocal)}) odbiega od ilość×cena (${round6(expected)})`);
      }
    }
    trades.push(nt);
  }

  // ── allocate standalone FEE operations (XTB commissions…) ─
  const feeOps = state.operations.filter((o) => o.type === 'FEE' && isIncluded(o));
  const extraFeeByTrade = new Map<string, FeePart[]>();
  const unallocatedFees: Operation[] = [];
  for (const f of feeOps) {
    const amount = Math.abs(f.cashAmount || 0);
    if (!(amount > 0)) continue;
    const feeTicker = f.ticker && !f.ticker.startsWith('?') ? f.ticker : undefined;
    let candidates = trades.filter(
      (t) => t.accountKey === accountKey(f.portfolio, f.account) &&
        (!feeTicker || t.ticker === feeTicker) && t.date === f.date,
    );
    if (!candidates.length) {
      // commission can post a day around the trade – nearest within 3 days
      const near = trades
        .filter((t) => t.accountKey === accountKey(f.portfolio, f.account) && (!feeTicker || t.ticker === feeTicker))
        .map((t) => ({ t, dd: Math.abs(Date.parse(t.date) - Date.parse(f.date)) / 864e5 }))
        .filter((x) => x.dd <= 3)
        .sort((a, b) => a.dd - b.dd);
      if (near.length) candidates = [near[0].t];
    }
    if (!candidates.length) {
      unallocatedFees.push(f);
      continue;
    }
    const part: FeePart = { amount, currency: f.cashCurrency, date: f.date };
    if (candidates.length === 1) {
      const arr = extraFeeByTrade.get(candidates[0].op.id) ?? [];
      arr.push(part);
      extraFeeByTrade.set(candidates[0].op.id, arr);
    } else {
      // several trades same day/ticker – split pro rata gross
      const totalGross = candidates.reduce((s, t) => s + t.grossLocal, 0) || candidates.length;
      for (const t of candidates) {
        const arr = extraFeeByTrade.get(t.op.id) ?? [];
        arr.push({ ...part, amount: (amount * t.grossLocal) / totalGross });
        extraFeeByTrade.set(t.op.id, arr);
      }
    }
  }
  for (const [id, parts] of extraFeeByTrade) {
    const t = trades.find((x) => x.op.id === id);
    if (t) t.feeParts.push(...parts);
  }
  for (const f of unallocatedFees) {
    warnings.push(`Nieprzypisana opłata ${f.date} ${f.account} ${Math.abs(f.cashAmount)} ${f.cashCurrency} – nie ujęto w kosztach (przypisz ją do transakcji)`);
  }

  // ── FIFO matching per account+ticker ────────────────────────
  const groups = new Map<string, NormTrade[]>();
  for (const t of trades) {
    const k = `${t.accountKey}|${t.ticker}`;
    const arr = groups.get(k) ?? [];
    arr.push(t);
    groups.set(k, arr);
  }

  const matches: TaxMatch[] = [];
  const openLots: OpenLot[] = [];

  const feePlnFor = (parts: FeePart[], fraction: number, legTaxDate: string): number => {
    let sum = 0;
    for (const p of parts) {
      const r = fx(p.currency, legTaxDate);
      if (!isFinite(r.rate)) continue;
      sum += p.amount * fraction * r.rate;
    }
    return sum;
  };

  for (const [, list] of groups) {
    list.sort((a, b) => (a.date + (a.op.time ?? '') + a.op.id).localeCompare(b.date + (b.op.time ?? '') + b.op.id));
    const lots: Lot[] = [];
    for (const tr of list) {
      if (tr.op.type === 'BUY') {
        lots.push({ buy: tr, qty: tr.qty, initialQty: tr.qty, grossPerUnit: tr.grossLocal / tr.qty });
        continue;
      }
      // SELL – consume FIFO lots
      let left = tr.qty;
      const sellFeePerUnit = tr.feeParts; // allocated per matched slice below
      while (left > 1e-9 && lots.length) {
        const lot = lots[0];
        const take = Math.min(left, lot.qty);
        const sellFrac = take / tr.qty;
        const buyFrac = take / lot.initialQty;
        const revenueLocal = (tr.grossLocal / tr.qty) * take;
        const costLocal = lot.grossPerUnit * take;
        const sr = fx(tr.cashCcy, tr.taxDate);
        const br = fx(lot.buy.cashCcy, lot.buy.taxDate);
        const revenuePln = isFinite(sr.rate) ? revenueLocal * sr.rate : NaN;
        const costPln =
          (isFinite(br.rate) ? costLocal * br.rate : NaN) +
          feePlnFor(lot.buy.feeParts, buyFrac, lot.buy.taxDate) +
          feePlnFor(sellFeePerUnit, sellFrac, tr.taxDate);
        const w: string[] = [];
        if (!isFinite(sr.rate)) w.push(`Brak kursu NBP ${tr.cashCcy} na ${tr.taxDate} (przychód)`);
        if (!isFinite(br.rate)) w.push(`Brak kursu NBP ${lot.buy.cashCcy} na ${lot.buy.taxDate} (koszt)`);
        if (sr.approx) w.push('Kurs przychodu z wcześniejszego dnia niż 7 dni przed rozliczeniem');
        if (br.approx) w.push('Kurs kosztu z wcześniejszego dnia niż 7 dni przed rozliczeniem');
        if (lot.buy.bucket !== tr.bucket) w.push(`Zmiana klasyfikacji: kupno=${lot.buy.bucket}, sprzedaż=${tr.bucket}`);
        matches.push({
          id: `${tr.op.id}~${lot.buy.op.id}`,
          bucket: tr.bucket,
          account: tr.op.account,
          portfolio: tr.op.portfolio,
          ticker: tr.ticker,
          name: instruments[tr.ticker]?.name ?? tr.ticker,
          currency: tr.cashCcy,
          quantity: round6(take),
          buyDate: lot.buy.date,
          buyTaxDate: lot.buy.taxDate,
          buyRate: isFinite(br.rate) ? br.rate : undefined,
          buyRateDate: br.date,
          sellDate: tr.date,
          sellTaxDate: tr.taxDate,
          sellRate: isFinite(sr.rate) ? sr.rate : undefined,
          sellRateDate: sr.date,
          revenueLocal: round6(revenueLocal),
          costLocal: round6(costLocal),
          revenuePln: round6(revenuePln),
          costPln: round6(costPln),
          gainPln: round6((revenuePln || 0) - (costPln || 0)),
          warnings: w,
        });
        lot.qty -= take;
        left -= take;
        if (lot.qty <= 1e-9) lots.shift();
      }
      if (left > 1e-6) {
        // sale without a matching buy in the ledger
        const sr = fx(tr.cashCcy, tr.taxDate);
        const revenueLocal = (tr.grossLocal / tr.qty) * left;
        const revenuePln = isFinite(sr.rate) ? revenueLocal * sr.rate : NaN;
        matches.push({
          id: `${tr.op.id}~missing`,
          bucket: tr.bucket,
          account: tr.op.account,
          portfolio: tr.op.portfolio,
          ticker: tr.ticker,
          name: instruments[tr.ticker]?.name ?? tr.ticker,
          currency: tr.cashCcy,
          quantity: round6(left),
          buyDate: '', buyTaxDate: '',
          sellDate: tr.date, sellTaxDate: tr.taxDate,
          sellRate: isFinite(sr.rate) ? sr.rate : undefined, sellRateDate: sr.date,
          revenueLocal: round6(revenueLocal), costLocal: 0,
          revenuePln: round6(revenuePln), costPln: 0, gainPln: round6(revenuePln || 0),
          missingBuy: true,
          warnings: ['Brak kupna w księdze dla tej sprzedaży – koszt 0; sprawdź import lub konto'],
        });
        warnings.push(`${tr.date} ${tr.ticker} (${tr.op.account}): sprzedaż bez pokrycia FIFO (${round6(left)} szt.)`);
      }
    }
    // remaining open lots
    for (const lot of lots) {
      if (lot.qty <= 1e-9) continue;
      const br = fx(lot.buy.cashCcy, lot.buy.taxDate);
      const costPln =
        (isFinite(br.rate) ? lot.grossPerUnit * lot.qty * br.rate : 0) +
        feePlnFor(lot.buy.feeParts, lot.qty / lot.initialQty, lot.buy.taxDate);
      openLots.push({
        account: lot.buy.op.account,
        ticker: lot.buy.ticker,
        name: instruments[lot.buy.ticker]?.name ?? lot.buy.ticker,
        quantity: round6(lot.qty),
        costPln: round6(costPln),
        firstBuy: lot.buy.date,
      });
    }
  }

  // ── dividends + withholding tax ─────────────────────────────
  const divOps = state.operations.filter((o) => o.type === 'DIVIDEND' && isIncluded(o));
  const taxOpsAll = state.operations.filter((o) => o.type === 'TAX' && isIncluded(o));
  const interestOps = state.operations.filter((o) => o.type === 'INTEREST' && isIncluded(o));

  const isInterestTax = (o: Operation) => /interest|odset/i.test(o.note ?? '');
  const interestTaxOps = taxOpsAll.filter(isInterestTax);
  const whtPool = taxOpsAll.filter((o) => !isInterestTax(o));
  const usedTax = new Set<string>();

  const dividendRows: DividendRow[] = [];
  for (const d of divOps) {
    const amount = Math.abs(d.cashAmount || 0);
    if (!(amount > 0)) continue;
    // match WHT: same account, same ticker (when known), within 10 days, closest date
    const candidates = whtPool
      .filter((t) => !usedTax.has(t.id))
      .filter((t) => accountKey(t.portfolio, t.account) === accountKey(d.portfolio, d.account))
      .filter((t) => !d.ticker || !t.ticker || t.ticker === d.ticker)
      .map((t) => ({ t, dd: Math.abs(Date.parse(t.date) - Date.parse(d.date)) / 864e5 }))
      .filter((x) => x.dd <= 10)
      .sort((a, b) => a.dd - b.dd);
    const whtOps: Operation[] = [];
    if (candidates.length) {
      // take same-day/all closest (usually exactly one)
      const best = candidates[0].dd;
      for (const c of candidates.filter((x) => x.dd === best)) {
        whtOps.push(c.t);
        usedTax.add(c.t.id);
      }
    }
    const whtLocal = whtOps.reduce((s, t) => s + Math.abs(t.cashAmount || 0), 0);
    const mode: 'gross' | 'net' =
      settings.dividendsGross === 'gross' ? 'gross'
        : settings.dividendsGross === 'net' ? 'net'
          : whtOps.length ? 'gross' : 'net';
    const grossLocal = mode === 'gross' ? amount : amount + whtLocal;
    const rate = fx(d.cashCurrency, d.date);
    const whtPln = whtOps.reduce((s, t) => {
      const r = fx(t.cashCurrency, t.date);
      return s + (isFinite(r.rate) ? Math.abs(t.cashAmount || 0) * r.rate : 0);
    }, 0);
    const w: string[] = [];
    if (!isFinite(rate.rate)) w.push(`Brak kursu NBP ${d.cashCurrency} na ${d.date}`);
    if (mode === 'net' && !whtOps.length) w.push('Brak powiązanego podatku u źródła – dywidenda potraktowana jako kwota netto');
    dividendRows.push({
      id: d.id,
      date: d.date,
      taxDate: d.date,
      account: d.account,
      ticker: d.ticker,
      name: d.ticker ? instruments[d.ticker]?.name ?? d.ticker : (d.note ?? 'Dywidenda'),
      currency: d.cashCurrency,
      grossLocal: round6(grossLocal),
      whtLocal: round6(whtLocal),
      grossPln: round6(isFinite(rate.rate) ? grossLocal * rate.rate : NaN),
      whtPln: round6(whtPln),
      rate: isFinite(rate.rate) ? rate.rate : undefined,
      rateDate: rate.date,
      mode,
      warnings: w,
    });
  }
  for (const t of whtPool) {
    if (!usedTax.has(t.id)) warnings.push(`Podatek bez powiązanej dywidendy: ${t.date} ${t.account} ${Math.abs(t.cashAmount)} ${t.cashCurrency} – sprawdź ręcznie`);
  }

  // ── interest (informational) ───────────────────────────────
  const interestByYear = new Map<number, { interestPln: number; taxPln: number }>();
  const addInterest = (o: Operation, key: 'interestPln' | 'taxPln') => {
    const y = Number(o.date.slice(0, 4));
    const r = fx(o.cashCurrency, o.date);
    const cur = interestByYear.get(y) ?? { interestPln: 0, taxPln: 0 };
    if (isFinite(r.rate)) cur[key] += Math.abs(o.cashAmount || 0) * r.rate;
    interestByYear.set(y, cur);
  };
  interestOps.forEach((o) => addInterest(o, 'interestPln'));
  interestTaxOps.forEach((o) => addInterest(o, 'taxPln'));

  // ── gold rows (6-month movable-property rule) ──────────────
  const goldMatches = matches.filter((m) => m.bucket === 'gold');
  const addMonths = (iso: string, months: number) => {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + months, d));
    return isoOf(dt);
  };
  const goldRows: GoldRow[] = goldMatches.map((m) => {
    // deadline = end of purchase month + 6 months; sale before it = short-term
    const purchaseMonthEnd = (() => {
      const [y, mo] = m.buyDate.split('-').map(Number);
      return isoOf(new Date(Date.UTC(y, mo, 0))); // last day of purchase month
    })();
    const deadline = addMonths(purchaseMonthEnd, 6);
    const shortTerm = !!m.sellDate && m.sellDate <= deadline;
    return {
      id: m.id, date: m.sellDate, taxDate: m.sellTaxDate, account: m.account,
      ticker: m.ticker, name: m.name, quantity: m.quantity,
      buyDate: m.buyDate, sellDate: m.sellDate,
      revenuePln: m.revenuePln, costPln: m.costPln, gainPln: m.gainPln,
      shortTerm, warnings: m.warnings,
    };
  });

  // ── years ──────────────────────────────────────────────────
  const yearSet = new Set<number>();
  for (const m of matches) yearSet.add(Number(m.sellTaxDate.slice(0, 4)));
  for (const d of dividendRows) yearSet.add(Number(d.date.slice(0, 4)));
  for (const y of interestByYear.keys()) yearSet.add(y);
  const currentYear = new Date().getUTCFullYear();
  yearSet.add(currentYear);
  const years = [...yearSet].sort((a, b) => b - a);

  const buildBucket = (bucket: Bucket, year: number): BucketYear => {
    const ms = matches.filter((m) => m.bucket === bucket && Number(m.sellTaxDate.slice(0, 4)) === year);
    const revenuePln = ms.reduce((s, m) => s + (m.revenuePln || 0), 0);
    const costPln = ms.reduce((s, m) => s + (m.costPln || 0), 0);
    const incomeRaw = revenuePln - costPln;
    const revenueR = roundPln(revenuePln);
    const costR = roundPln(costPln);
    const incomeR = roundPln(incomeRaw);
    const loss = incomeR < 0 ? -incomeR : 0;
    const bw: string[] = [];
    for (const m of ms) for (const w of m.warnings) if (!bw.includes(w)) bw.push(w);
    return {
      year, revenuePln, costPln, incomeRaw, revenueR, costR, incomeR, loss,
      suggestedDeduction: 0, deduction: 0, deductionOverridden: false,
      base: 0, tax: 0, matches: ms, warnings: bw,
    };
  };

  // loss carry-forward schedule per bucket (art. 9 ust. 2: max 50% of a loss per year, up to 5 years)
  const applyLossSchedule = (bucket: 'securities' | 'crypto', byYear: Map<number, BucketYear>) => {
    const allYears = [...byYear.keys()].sort((a, b) => a - b);
    interface Vintage { year: number; original: number; remaining: number }
    const vintages: Vintage[] = [];
    for (const [y, amt] of Object.entries(settings.lossOpening[bucket] ?? {})) {
      const n = Number(y);
      if (n && amt > 0) vintages.push({ year: n, original: amt, remaining: amt });
    }
    const allocate = (year: number, amount: number): number => {
      let left = amount;
      let used = 0;
      for (const v of vintages) {
        if (left <= 1e-9) break;
        if (year - v.year < 1 || year - v.year > 5 || v.remaining <= 1e-9) continue;
        const cap = 0.5 * v.original; // at most half of the original loss in one year
        const take = Math.min(left, v.remaining, cap);
        v.remaining -= take;
        left -= take;
        used += take;
      }
      return used;
    };
    for (const y of allYears) {
      const b = byYear.get(y)!;
      if (b.incomeR < 0) {
        vintages.push({ year: y, original: b.loss, remaining: b.loss });
        continue;
      }
      if (b.incomeR <= 0) continue;
      const suggested = roundPln(allocate(y, b.incomeR));
      // allocate() already consumed the suggested amount; if the user overrides, recompute from a clone
      const override = settings.lossDeduction[`${bucket}:${y}`];
      let deduction = suggested;
      let overridden = false;
      if (typeof override === 'number' && isFinite(override) && override >= 0) {
        overridden = true;
        // rebuild vintage state up to this year for the override path is complex; instead cap override at income
        deduction = Math.min(override, b.incomeR);
      }
      b.suggestedDeduction = suggested;
      b.deduction = deduction;
      b.deductionOverridden = overridden;
      b.base = roundPln(b.incomeRaw - deduction);
      b.tax = b.base > 0 ? roundPln(b.base * TAX_RATE) : 0;
      if (overridden && override! > suggested + 1) {
        b.warnings.push(`Wpisane odliczenie ${roundPln(override!)} zł przekracza sugerowane ${suggested} zł wg art. 9 ust. 2 (50% straty rocznie, 5 lat) – zweryfikuj z doradcą.`);
      }
    }
  };

  // Build every year's bucket first so the loss schedule can walk years in order.
  const secMap = new Map<number, BucketYear>();
  const cryMap = new Map<number, BucketYear>();
  for (const y of years) {
    secMap.set(y, buildBucket('securities', y));
    cryMap.set(y, buildBucket('crypto', y));
  }
  applyLossSchedule('securities', secMap);
  applyLossSchedule('crypto', cryMap);

  const reports: Record<number, PitYearReport> = {};
  for (const year of years) {
    const sec = secMap.get(year)!;
    const cry = cryMap.get(year)!;

    const dRows = dividendRows.filter((d) => Number(d.date.slice(0, 4)) === year);
    const grossPln = dRows.reduce((s, d) => s + (d.grossPln || 0), 0);
    const whtPln = dRows.reduce((s, d) => s + (d.whtPln || 0), 0);
    const dBase = roundUpGrosze(grossPln);
    const dDue = roundUpGrosze(dBase * TAX_RATE);
    const div: DividendYear = {
      year, grossPln, whtPln, base: dBase, due: dDue,
      topUp: roundUpGrosze(Math.max(0, dDue - whtPln)),
      rows: dRows,
    };

    const gRows = goldRows.filter((g) => Number(g.sellDate.slice(0, 4)) === year);
    const gold: GoldYear = {
      year,
      revenuePln: gRows.reduce((s, g) => s + (g.revenuePln || 0), 0),
      costPln: gRows.reduce((s, g) => s + (g.costPln || 0), 0),
      gainPln: gRows.reduce((s, g) => s + (g.gainPln || 0), 0),
      taxableGainPln: gRows.filter((g) => g.shortTerm).reduce((s, g) => s + (g.gainPln || 0), 0),
      rows: gRows,
    };

    const interest = interestByYear.get(year) ?? { interestPln: 0, taxPln: 0 };
    const yearWarnings = [...sec.warnings, ...cry.warnings];
    if (gold.rows.some((g) => g.shortTerm)) yearWarnings.push('Złoto fizyczne: sprzedaż przed upływem 6 mies. od końca miesiąca zakupu – przychód z rzeczy ruchomych (zwykle PIT-36, skala), NIE PIT-38.');
    if (div.rows.length) yearWarnings.push('Dywidendy wykazuj w PIT-38 z załącznikiem PIT/ZG; podatek zapłacony za granicą odliczasz do wysokości podatku należnego.');

    reports[year] = {
      year,
      securities: sec,
      crypto: cry,
      dividends: div,
      gold,
      interest: { year, ...interest },
      totalTax: sec.tax + cry.tax + div.topUp,
      warnings: [...new Set(yearWarnings)],
    };
  }

  // global warnings: excluded accounts with trades
  for (const a of accounts) {
    if (!a.included && a.trades > 0) warnings.push(`Konto „${a.name}” (${a.portfolioName}) pominięte w PIT-38: ${a.reason || 'wyłączone ręcznie'} – ${a.trades} transakcji.`);
  }
  if (!matches.length && !dividendRows.length) {
    warnings.push('Brak rozliczonych transakcji sprzedaży/dywidend w księdze operacji. PIT-38 wyliczany jest z operacji – zaimportuj najpierw raporty brokerów w zakładce Import.');
  }

  return {
    settings,
    accounts,
    years,
    reports,
    openLots: openLots.sort((a, b) => a.ticker.localeCompare(b.ticker) || a.account.localeCompare(b.account)),
    warnings: [...new Set(warnings)],
    generatedAt: new Date().toISOString(),
  };
}

/** IO wrapper: load state + NBP and compute. */
export async function getPit38(force = false): Promise<Pit38Report> {
  const state = loadState();
  const settings = loadTaxSettings();
  const series = await loadTaxFx(state, force);
  const fx = makeFxResolver(series);
  return computePit38(state, settings, fx);
}
