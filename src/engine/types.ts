// Core data model. All persisted data lives in /data as JSON (see CLAUDE.md).

export type OpType =
  | 'DEPOSIT' // external money in (counts as contribution)
  | 'WITHDRAWAL' // external money out (counts as contribution, negative)
  | 'BUY'
  | 'SELL'
  | 'DIVIDEND' // net amount credited to cash
  | 'INTEREST' // cash/bond interest, net
  | 'TAX' // negative cash
  | 'FEE' // negative cash
  | 'TRANSFER'; // internal cash move between accounts/currencies (not a contribution)

export interface Operation {
  id: string;
  date: string; // YYYY-MM-DD (data transakcji / księgowania)
  time?: string; // HH:MM, optional
  /** explicit settlement date (dzień rozliczenia = powstania przychodu); when absent the tax engine derives it */
  settleDate?: string;
  portfolio: string; // portfolio id
  type: OpType;
  /** account holding the position (e.g. "mBank IKE", "XTB", "Fizycznie") */
  account: string;
  /** account where cash moves; defaults to `account` */
  cashAccount?: string;
  ticker?: string;
  quantity?: number; // positive for BUY, positive for SELL too (engine uses type)
  price?: number; // per unit, instrument currency
  currency?: string; // instrument currency
  /** signed cash change on cashAccount in cashCurrency (fees and FX included) */
  cashAmount: number;
  cashCurrency: string;
  fee?: number;
  tax?: number;
  note?: string;
  source: 'myfund' | 'xtb' | 'mbank' | 'revolut' | 'manual' | 'reconcile' | 'rule';
  /** broker id for de-duplication of imports */
  extId?: string;
}

export type PriceSource =
  | { kind: 'yahoo'; symbol: string; divisor?: number } // divisor 100 for GBp quotes
  | { kind: 'gold'; ounces: number } // priced from gold spot (USD/oz) x USDPLN
  | { kind: 'bond'; series: string } // retail treasury bond, priced by formula (data/bonds.json)
  | { kind: 'manual' }; // prices in data/manual-prices.json

export interface Instrument {
  ticker: string;
  name: string;
  type: string; // e.g. "ETF zagraniczny", "Obligacje skarbowe", "Złoto", "Kryptowaluta"
  currency: string;
  /** portfolio this instrument always belongs to, whatever account it sits on (e.g. single stocks on XTB → "ofens") */
  portfolio?: string;
  /** currency whose moves drive the value (for "Waluta" grouping); default: gold → USD, else `currency` */
  riskCurrency?: string;
  source: PriceSource;
  tag?: string; // category used for model portfolio / structure
  /** broker-specific identifiers used by importers */
  aliases?: { xtb?: string; mbank?: string; revolut?: string };
}

export interface Portfolio {
  id: string;
  name: string;
  currency: 'PLN';
}

export interface Group {
  id: string;
  name: string;
  members: string[];
}

export interface Account {
  portfolio: string;
  name: string;
  /** cash = bank account with money ready to invest (always listed in Rebalancing, also at 0) */
  kind: 'IKE' | 'IKZE' | 'regular' | 'physical' | 'bonds' | 'crypto' | 'cash';
  broker?: 'mbank' | 'xtb' | 'revolut' | 'pkobp' | 'pekao' | 'other';
  brokerAccountNo?: string;
  /** where the cash side of imported trades is booked (e.g. Revolut crypto bought with money from "Gotówka") */
  cashAccount?: string;
}

export interface Config {
  portfolios: Portfolio[];
  groups: Group[];
  accounts: Account[];
  /** spread used for the secondary "realistic sale" value of physical gold */
  goldSellSpreadPct: number;
  /** how long a price from a broker report (XTB import) beats Yahoo; also ends when Yahoo has a newer day. Default 72 h */
  brokerPriceValidHours?: number;
  cashTag: string; // tag name used for cash
}

export interface TagTarget {
  tag: string;
  target: number; // % of portfolio
  band?: number; // +- percentage points; missing = rule 5/25 (autoBand)
}

export interface ModelPortfolio {
  scope: string; // portfolio or group id
  targets: TagTarget[];
  /** group only: weight % of each member portfolio; tag targets are then derived from the members' models (targets ignored) */
  portfolios?: Record<string, number>;
}

export interface Model {
  models: ModelPortfolio[];
}

export interface PricePoint {
  d: string;
  c: number;
}
