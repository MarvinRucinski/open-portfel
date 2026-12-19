import type { Instrument, Operation } from '../engine/types';

export type Draft = Omit<Operation, 'id'>;

export interface ParseResult {
  broker: string;
  detectedAccount?: string; // account number found in file
  ops: Draft[];
  unknownSymbols: string[]; // broker symbols without a mapped instrument
  warnings: string[];
  /** current prices from the broker's report (XTB "Open Positions"), used instead of Yahoo for a while */
  quotes?: BrokerQuote[];
}

export interface BrokerQuote {
  ticker: string; // our instrument
  price: number; // in the instrument's quote currency (XTB: sell/bid price)
  plnPerUnit?: number; // position value / volume in PLN, i.e. with the broker's own FX rate
  at: string; // ISO time of the report
  broker: string; // Account.broker whose accounts use this price
  source: string; // label, e.g. "XTB"
}

export interface ImportContext {
  portfolio: string;
  account: string;
  /** cash side of trades, when different from `account` (see Account.cashAccount) */
  cashAccount?: string;
  instruments: Record<string, Instrument>;
}

export function findTicker(instruments: Record<string, Instrument>, broker: 'xtb' | 'mbank' | 'revolut', symbol: string): string | undefined {
  const s = symbol.trim().toUpperCase();
  for (const i of Object.values(instruments)) if (i.aliases?.[broker]?.toUpperCase() === s) return i.ticker;
  return undefined;
}

const near = (a?: number, b?: number, tol = 0.011) => Math.abs((a ?? 0) - (b ?? 0)) <= tol;
const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

/** An imported op duplicates an existing one when it has the same extId, or (for older data without extId)
 *  same portfolio/account/type/ticker, date within 1 day (time zones) and the same quantity / cash amount. */
export function isDuplicate(d: Draft, existing: Operation[]): Operation | undefined {
  for (const e of existing) {
    if (d.extId && e.extId && d.source === e.source) {
      if (d.extId === e.extId) return e;
      continue;
    }
    if (e.portfolio !== d.portfolio || e.type !== d.type) continue;
    if ((e.cashAccount ?? e.account) !== (d.cashAccount ?? d.account) && e.account !== d.account) continue;
    if ((e.ticker ?? '') !== (d.ticker ?? '')) continue;
    if (dayDiff(e.date, d.date) > 1) continue;
    if (d.ticker && (d.type === 'BUY' || d.type === 'SELL')) {
      if (near(e.quantity, d.quantity, 1e-4)) return e;
    } else if (near(e.cashAmount, d.cashAmount)) return e;
  }
  return undefined;
}

export function plNumber(s: string): number {
  return parseFloat(s.replace(/\s|\u00a0/g, '').replace(',', '.'));
}
