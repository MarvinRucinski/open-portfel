// Portfolio engine: replays operations day by day, values holdings in PLN,
// produces value / contribution / TWR series, positions and tag structure.
import { bondUnitValue, bondsData, couponsBetween } from './bonds';
import { align, fetchNbp, fetchYahoo, manualPrices, readSeries } from './market';
import { brokerPrices, type BrokerPrice, type State } from './store';
import type { Instrument, Operation, PricePoint } from './types';

export interface Position {
  portfolio: string;
  account: string;
  ticker: string;
  name: string;
  type: string;
  tag: string | null;
  currency: string;
  riskCurrency: string; // currency exposure: gold is priced in USD even though we value it in PLN
  quantity: number;
  price: number | null; // instrument currency
  priceDate: string | null;
  priceSource?: string; // e.g. "XTB 2026-12-18 18:36" when a broker report price is used
  value: number; // PLN
  valueAfterSpread?: number; // physical gold: realistic sale value
  cost: number; // PLN, average cost of remaining quantity
  profit: number;
  returnPct: number | null;
}

export interface CashBalance {
  portfolio: string;
  account: string;
  currency: string;
  amount: number;
  value: number; // PLN
}

export interface Series {
  days: string[];
  value: number[]; // PLN, end of day
  flow: number[]; // net external flow that day (PLN)
  contrib: number[]; // cumulative net contributions
  income: number[]; // dividends + interest (net) that day, PLN
  tagValues: Record<string, number[]>; // tag -> value per day
}

/** Daily history of one instrument in a portfolio (all accounts summed). */
export interface InstrumentSeries {
  value: number[]; // PLN, end of day
  contrib: number[]; // cumulative net cash put in: buys − sells (PLN)
  income: number[]; // cumulative dividends/interest booked with this ticker (PLN)
  qty: number[];
}

export interface PortfolioResult {
  id: string;
  name: string;
  isGroup: boolean;
  series: Series;
  instruments: Record<string, InstrumentSeries>;
  positions: Position[];
  cash: CashBalance[];
  warnings: string[];
}

export interface EngineResult {
  asOf: string;
  portfolios: PortfolioResult[];
  warnings: string[];
}

const UNTAGGED = 'Bez tagu';

function today() {
  return new Date().toISOString().slice(0, 10);
}

function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(from + 'T00:00:00Z');
  const end = new Date(to + 'T00:00:00Z');
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export interface MarketData {
  prices: Record<string, (number | undefined)[]>; // ticker -> instrument-currency price aligned to days
  priceDates: Record<string, string | null>; // last quote date
  /** broker report prices (XTB "Open Positions"): used from day `d` on, only for accounts of `broker` */
  overrides: Record<string, BrokerPrice & { d: string; label: string }>;
  fx: Record<string, (number | undefined)[]>; // currency -> PLN rate aligned to days
  goldPln: (number | undefined)[]; // PLN per troy ounce
}

/** Download (or read cached) all market data needed. */
export async function loadMarket(state: State, days: string[], opts: { offline?: boolean } = {}): Promise<{ market: MarketData; warnings: string[] }> {
  const warnings: string[] = [];
  const currencies = new Set<string>(['USD', 'EUR', 'GBP']);
  for (const o of state.operations) currencies.add(o.cashCurrency);
  for (const i of Object.values(state.instruments)) currencies.add(i.currency);
  currencies.delete('PLN');

  const get = async (fn: () => Promise<PricePoint[]>, fallback: () => PricePoint[], label: string) => {
    if (opts.offline) return fallback();
    try {
      return await fn();
    } catch (e: any) {
      warnings.push(`${label}: ${e.message} (używam cache)`);
      return fallback();
    }
  };

  const fx: MarketData['fx'] = { PLN: days.map(() => 1) };
  for (const c of currencies) {
    const s = await get(() => fetchNbp(c), () => readSeries('nbp', c), `Kurs ${c}`);
    if (!s.length) warnings.push(`Brak kursu ${c}`);
    fx[c] = align(s, days);
  }

  const gold = await get(() => fetchYahoo('GC=F'), () => readSeries('yahoo', 'GC=F'), 'Złoto GC=F');
  const goldUsd = align(gold, days);
  const goldPln = goldUsd.map((g, i) => (g != null && fx.USD[i] != null ? g * fx.USD[i]! : undefined));

  const manual = manualPrices();
  const broker = brokerPrices();
  const validMs = (state.config.brokerPriceValidHours ?? 72) * 3600e3;
  const prices: MarketData['prices'] = {};
  const priceDates: MarketData['priceDates'] = {};
  const overrides: MarketData['overrides'] = {};
  const used = new Set(state.operations.map((o) => o.ticker).filter(Boolean) as string[]);
  for (const t of used) {
    const ins = state.instruments[t];
    if (!ins) {
      warnings.push(`Nieznany walor ${t} – dodaj go w data/instruments.json`);
      continue;
    }
    if (ins.source.kind === 'yahoo') {
      const src = ins.source;
      let s = await get(() => fetchYahoo(src.symbol), () => readSeries('yahoo', src.symbol), `Ceny ${t}`);
      if (src.divisor) s = s.map((p) => ({ d: p.d, c: p.c / src.divisor! }));
      // a fresh broker report price (e.g. XTB sell price) wins for that broker's accounts until it expires or Yahoo has a newer day
      const bp = broker[t];
      if (bp && Date.now() - Date.parse(bp.at) < validMs) {
        const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).format(new Date(bp.at));
        const d = local.slice(0, 10);
        const last = s[s.length - 1];
        if (!last || last.d <= d) overrides[t] = { ...bp, d, label: `${bp.source} ${local}` };
      }
      if (!s.length) warnings.push(`Brak cen dla ${t}`);
      prices[t] = align(s, days);
      priceDates[t] = s.length ? s[s.length - 1].d : null;
    } else if (ins.source.kind === 'manual') {
      const s = manual[t] ?? [];
      prices[t] = align(s, days);
      priceDates[t] = s.length ? s[s.length - 1].d : null;
    } else if (ins.source.kind === 'gold') {
      const oz = ins.source.ounces;
      prices[t] = goldPln.map((g) => (g != null ? g * oz : undefined));
      priceDates[t] = gold.length ? gold[gold.length - 1].d : null;
    }
  }
  return { market: { prices, priceDates, overrides, fx, goldPln }, warnings };
}

interface Holding {
  portfolio: string;
  account: string;
  ticker: string;
  qty: number;
  cost: number; // PLN
  lots: { date: string; qty: number }[]; // bonds only
  lastCoupon: string; // bonds: date of last booked coupon
}

/** Virtual coupon operations for monthly-coupon bonds after the last booked coupon. */
export function bondCouponOps(state: State, asOf: string): Operation[] {
  const data = bondsData();
  const out: Operation[] = [];
  const ops = state.operations;
  const byTicker = new Map<string, Operation[]>();
  for (const o of ops) {
    if (!o.ticker || state.instruments[o.ticker]?.source.kind !== 'bond') continue;
    const k = `${o.portfolio}|${o.ticker}`;
    if (!byTicker.has(k)) byTicker.set(k, []);
    byTicker.get(k)!.push(o);
  }
  for (const [, list] of byTicker) {
    const ins = state.instruments[list[0].ticker!];
    if (ins.source.kind !== 'bond') continue;
    const series = ins.source.series;
    const lastBooked = list.filter((o) => o.type === 'INTEREST').reduce((m, o) => (o.date > m ? o.date : m), '');
    // lots (FIFO) to know quantities on each coupon date
    const lots: { date: string; qty: number }[] = [];
    const events = list.filter((o) => o.type === 'BUY' || o.type === 'SELL').sort((a, b) => a.date.localeCompare(b.date));
    const lotsAt = (d: string) => {
      lots.length = 0;
      for (const e of events) {
        if (e.date >= d) break; // sold on coupon day -> still receives? keep simple: holdings before the day
        if (e.type === 'BUY') lots.push({ date: e.date, qty: e.quantity ?? 0 });
        else {
          let q = e.quantity ?? 0;
          while (q > 0 && lots.length) {
            const take = Math.min(q, lots[0].qty);
            lots[0].qty -= take;
            q -= take;
            if (lots[0].qty <= 1e-9) lots.shift();
          }
        }
      }
      return lots.map((l) => ({ ...l }));
    };
    const buys = events.filter((e) => e.type === 'BUY');
    const seen = new Set<string>();
    for (const b of buys) {
      for (const c of couponsBetween(series, b.date, lastBooked || b.date, asOf)) {
        const held = lotsAt(c.date).filter((l) => l.date === b.date).reduce((s, l) => s + l.qty, 0);
        const key = `${b.date}|${c.date}`;
        if (held <= 0 || seen.has(key)) continue;
        seen.add(key);
        const gross = Math.round(held * c.gross * 100) / 100;
        const tax = Math.round(gross * data.taxRate * 100) / 100;
        out.push({
          id: `auto_${b.id}_${c.date}`,
          date: c.date,
          portfolio: b.portfolio,
          type: 'INTEREST',
          account: b.account,
          cashAccount: b.cashAccount ?? b.account,
          ticker: b.ticker,
          quantity: held,
          price: c.gross,
          currency: 'PLN',
          cashAmount: Math.round((gross - tax) * 100) / 100,
          cashCurrency: 'PLN',
          tax,
          note: 'Odsetki naliczone automatycznie (wzór)',
          source: 'manual',
        });
      }
    }
  }
  return out;
}

/**
 * Operations as the engine sees them: instruments with `portfolio` set are moved to that portfolio.
 * The cash still lives on the original account, so each moved operation gets a pair of synthetic
 * flows: in the target portfolio the money comes in (DEPOSIT) / goes out (WITHDRAWAL), and the source
 * portfolio books the opposite flow – the account balance there stays as the broker shows it.
 */
export function effectiveOperations(state: State): Operation[] {
  const out: Operation[] = [];
  for (const o of state.operations) {
    const target = o.ticker ? state.instruments[o.ticker]?.portfolio : undefined;
    if (!target || target === o.portfolio || o.cashAmount === 0) {
      out.push(target && target !== o.portfolio ? { ...o, portfolio: target } : o);
      continue;
    }
    const flow = (portfolio: string, amount: number): Operation => ({
      id: `${o.id}~${portfolio}`,
      date: o.date,
      time: o.time,
      portfolio,
      type: amount > 0 ? 'DEPOSIT' : 'WITHDRAWAL',
      account: o.cashAccount ?? o.account,
      cashAmount: amount,
      cashCurrency: o.cashCurrency,
      note: `Przeniesienie ${o.ticker} między portfelami`,
      source: 'rule',
    });
    out.push(flow(target, -o.cashAmount), { ...o, portfolio: target }, flow(o.portfolio, o.cashAmount));
  }
  return out;
}

export function runEngine(state: State, market: MarketData, days: string[]): EngineResult {
  const asOf = days[days.length - 1];
  const warnings: string[] = [];
  const allOps = [...effectiveOperations(state), ...bondCouponOps(state, asOf)].sort((a, b) =>
    (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')),
  );
  const results: PortfolioResult[] = [];
  const dayIdx = new Map(days.map((d, i) => [d, i]));
  const cashTag = state.config.cashTag;
  const spread = state.config.goldSellSpreadPct / 100;

  for (const p of state.config.portfolios) {
    const ops = allOps.filter((o) => o.portfolio === p.id);
    const pw: string[] = [];
    const holdings = new Map<string, Holding>();
    const brokerOf = new Map(state.config.accounts.map((a) => [a.name, a.broker]));
    const overrideFor = (h: Holding, d: string) => {
      const o = market.overrides[h.ticker];
      return o && d >= o.d && brokerOf.get(h.account) === o.broker ? o : undefined;
    };
    const cash = new Map<string, { account: string; currency: string; amount: number }>();
    const n = days.length;
    const s: Series = { days, value: new Array(n).fill(0), flow: new Array(n).fill(0), contrib: new Array(n).fill(0), income: new Array(n).fill(0), tagValues: {} };
    const tagArr = (t: string) => (s.tagValues[t] ??= new Array(n).fill(0));
    const inst: Record<string, InstrumentSeries> = {};
    const instRun: Record<string, { contrib: number; income: number }> = {};
    const instOf = (t: string) => {
      instRun[t] ??= { contrib: 0, income: 0 };
      return (inst[t] ??= { value: new Array(n).fill(0), contrib: new Array(n).fill(0), income: new Array(n).fill(0), qty: new Array(n).fill(0) });
    };

    let oi = 0;
    let contrib = 0;
    for (let i = 0; i < n; i++) {
      const d = days[i];
      const fxAt = (c: string) => market.fx[c]?.[i] ?? (pw.push(`Brak kursu ${c} na ${d}`), 1);
      while (oi < ops.length && ops[oi].date <= d) {
        const o = ops[oi++];
        if (!dayIdx.has(o.date)) continue;
        const cashAcc = o.cashAccount ?? o.account;
        const ck = `${cashAcc}|${o.cashCurrency}`;
        const c = cash.get(ck) ?? { account: cashAcc, currency: o.cashCurrency, amount: 0 };
        c.amount += o.cashAmount;
        cash.set(ck, c);
        const plnAmount = o.cashAmount * fxAt(o.cashCurrency);
        if (o.type === 'DEPOSIT' || o.type === 'WITHDRAWAL') {
          s.flow[i] += plnAmount;
          contrib += plnAmount;
        }
        if (o.type === 'DIVIDEND' || o.type === 'INTEREST') s.income[i] += plnAmount;
        if (o.ticker && (o.type === 'DIVIDEND' || o.type === 'INTEREST' || o.type === 'TAX')) {
          instOf(o.ticker);
          instRun[o.ticker].income += plnAmount;
        }
        if ((o.type === 'BUY' || o.type === 'SELL') && o.ticker) {
          instOf(o.ticker);
          instRun[o.ticker].contrib += -plnAmount;
          const hk = `${o.account}|${o.ticker}`;
          const h = holdings.get(hk) ?? { portfolio: p.id, account: o.account, ticker: o.ticker, qty: 0, cost: 0, lots: [], lastCoupon: '' };
          const q = Math.abs(o.quantity ?? 0);
          if (o.type === 'BUY') {
            h.qty += q;
            h.cost += -plnAmount;
            h.lots.push({ date: o.date, qty: q });
          } else {
            if (q > h.qty + 1e-6) pw.push(`${d}: sprzedaż ${q} ${o.ticker} (${o.account}) > posiadane ${h.qty.toFixed(6)}`);
            const frac = h.qty > 0 ? Math.min(1, q / h.qty) : 1;
            h.cost -= h.cost * frac;
            h.qty -= q;
            let left = q;
            while (left > 1e-12 && h.lots.length) {
              const take = Math.min(left, h.lots[0].qty);
              h.lots[0].qty -= take;
              left -= take;
              if (h.lots[0].qty <= 1e-12) h.lots.shift();
            }
            if (Math.abs(h.qty) < 1e-9) {
              h.qty = 0;
              h.cost = 0;
            }
          }
          holdings.set(hk, h);
        }
      }
      contrib = Math.round(contrib * 100) / 100;
      s.contrib[i] = contrib;
      for (const [t, r] of Object.entries(instRun)) {
        inst[t].contrib[i] = r.contrib;
        inst[t].income[i] = r.income;
      }

      // valuation
      let v = 0;
      for (const h of holdings.values()) {
        if (h.qty === 0) continue;
        const ins = state.instruments[h.ticker];
        let val = 0;
        if (ins?.source.kind === 'bond') {
          for (const l of h.lots) val += l.qty * (bondUnitValue(ins.source.series, l.date, d) ?? 100);
        } else {
          const o = overrideFor(h, d);
          const px = market.prices[h.ticker]?.[i];
          if (o) val = h.qty * (o.plnPerUnit ?? o.price * fxAt(ins?.currency ?? 'PLN'));
          else if (px == null) continue;
          else val = h.qty * px * fxAt(ins?.currency ?? 'PLN');
        }
        v += val;
        tagArr(ins?.tag ?? UNTAGGED)[i] += val;
        const is = instOf(h.ticker);
        is.value[i] += val;
        is.qty[i] += h.qty;
      }
      for (const c of cash.values()) {
        if (Math.abs(c.amount) < 0.005) continue;
        const val = c.amount * fxAt(c.currency);
        v += val;
        tagArr(cashTag)[i] += val;
      }
      s.value[i] = v;
    }

    // current positions
    const last = n - 1;
    const positions: Position[] = [];
    for (const h of holdings.values()) {
      if (h.qty === 0) continue;
      const ins = state.instruments[h.ticker];
      let value = 0;
      let price: number | null = null;
      let priceOverride: MarketData['overrides'][string] | undefined;
      if (ins?.source.kind === 'bond') {
        for (const l of h.lots) value += l.qty * (bondUnitValue(ins.source.series, l.date, asOf) ?? 100);
        price = value / h.qty;
      } else {
        const o = overrideFor(h, asOf);
        price = o ? o.price : market.prices[h.ticker]?.[last] ?? null;
        value = o?.plnPerUnit != null ? h.qty * o.plnPerUnit : price != null ? h.qty * price * (market.fx[ins?.currency ?? 'PLN']?.[last] ?? 1) : 0;
        if (o) priceOverride = o;
      }
      const pos: Position = {
        portfolio: p.id,
        account: h.account,
        ticker: h.ticker,
        name: ins?.name ?? h.ticker,
        type: ins?.type ?? '?',
        tag: ins?.tag ?? null,
        currency: ins?.currency ?? 'PLN',
        riskCurrency: ins?.riskCurrency ?? (ins?.source.kind === 'gold' ? 'USD' : ins?.currency ?? 'PLN'),
        quantity: h.qty,
        price,
        priceDate: ins?.source.kind === 'bond' ? asOf : priceOverride?.d ?? market.priceDates[h.ticker] ?? null,
        priceSource: priceOverride?.label,
        value,
        cost: h.cost,
        profit: value - h.cost,
        returnPct: h.cost > 0 ? (value / h.cost - 1) * 100 : null,
      };
      if (ins?.source.kind === 'gold') pos.valueAfterSpread = value * (1 - spread);
      positions.push(pos);
    }
    const cashList: CashBalance[] = [...cash.values()]
      .filter((c) => Math.abs(c.amount) >= 0.005)
      .map((c) => ({ portfolio: p.id, account: c.account, currency: c.currency, amount: c.amount, value: c.amount * (market.fx[c.currency]?.[last] ?? 1) }));
    for (const c of cashList) if (c.amount < -0.01) pw.push(`Ujemne saldo gotówki: ${c.account} ${c.amount.toFixed(2)} ${c.currency}`);

    results.push({ id: p.id, name: p.name, isGroup: false, series: s, instruments: inst, positions, cash: cashList, warnings: [...new Set(pw)] });
  }

  // groups = sum of members
  for (const g of state.config.groups) {
    const members = results.filter((r) => g.members.includes(r.id));
    const n = days.length;
    const s: Series = { days, value: new Array(n).fill(0), flow: new Array(n).fill(0), contrib: new Array(n).fill(0), income: new Array(n).fill(0), tagValues: {} };
    const instruments: Record<string, InstrumentSeries> = {};
    for (const m of members) {
      for (let i = 0; i < n; i++) {
        s.value[i] += m.series.value[i];
        s.flow[i] += m.series.flow[i];
        s.contrib[i] += m.series.contrib[i];
        s.income[i] += m.series.income[i];
      }
      for (const [t, arr] of Object.entries(m.series.tagValues)) {
        const a = (s.tagValues[t] ??= new Array(n).fill(0));
        for (let i = 0; i < n; i++) a[i] += arr[i];
      }
      for (const [t, src] of Object.entries(m.instruments)) {
        const dst = (instruments[t] ??= { value: new Array(n).fill(0), contrib: new Array(n).fill(0), income: new Array(n).fill(0), qty: new Array(n).fill(0) });
        for (const k of ['value', 'contrib', 'income', 'qty'] as const) for (let i = 0; i < n; i++) dst[k][i] += src[k][i];
      }
    }
    results.push({
      id: g.id,
      name: g.name,
      isGroup: true,
      series: s,
      instruments,
      positions: members.flatMap((m) => m.positions),
      cash: members.flatMap((m) => m.cash),
      warnings: members.flatMap((m) => m.warnings),
    });
  }

  return { asOf, portfolios: results, warnings };
}

export async function computeAll(state: State, opts: { offline?: boolean } = {}) {
  const first = state.operations.reduce((m, o) => (o.date < m ? o.date : m), today());
  const days = dayRange(first, today());
  const { market, warnings } = await loadMarket(state, days, opts);
  const res = runEngine(state, market, days);
  res.warnings.push(...warnings);
  return { result: res, market, days };
}
