// One-time migration: data/raw/myfund/operations_all.json (exported via myfund MCP) -> data/*.json
// Re-running overwrites operations with source=myfund but keeps other operations.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readJson, saveOperations, writeJson } from '../src/engine/store';
import type { Config, Instrument, Model, Operation, OpType } from '../src/engine/types';

const raw: any[] = JSON.parse(fs.readFileSync(path.join(DATA, 'raw/myfund/operations_all.json'), 'utf8'));

const PORTFOLIO_IDS: Record<string, string> = { Długoterminowy: 'dlugo', Ofensywny: 'ofens' };

const TYPE_MAP: Record<string, OpType | null> = {
  Wpłata: 'DEPOSIT',
  'Wpłata (Uzgodnienie salda konta)': 'DEPOSIT',
  'Wpłata automatyczna': 'DEPOSIT',
  Wypłata: 'WITHDRAWAL',
  'Wypłata (Uzgodnienie salda konta)': 'WITHDRAWAL',
  'Wypłata automatyczna': 'WITHDRAWAL',
  Kupno: 'BUY',
  Sprzedaż: 'SELL',
  'Wykup obligacji': 'SELL',
  Dywidenda: 'DIVIDEND',
  'Odsetki od obligacji': 'INTEREST',
  Odsetki: 'INTEREST',
  Podatek: 'TAX',
  // dividend receivables: skipped, the dividend itself is booked on pay date
  'Dywidenda w drodze': null,
  'Wypłata dywidendy w drodze': null,
};

const decode = (s: string) => s.replace(/&amp;/g, '&');
const normCash = (s: string) => s.replace(/\s*\[[A-Z]{3}\]$/, '');

// accounts whose full history comes from broker files (XTB export is complete) – myfund rows skipped
const REPLACED_BY_BROKER = new Set(['XTB', 'XTB IKZE']);

function positionAccount(r: any): string {
  const inv = r.investment_account;
  if (String(r.ticker).startsWith('OSP_')) return 'Obligacje skarbowe';
  if (String(r.ticker).startsWith('SUR_')) return 'Złoto fizyczne';
  if (inv && inv !== 'Bez konta') return inv;
  return normCash(r.cash_account);
}

const ops: Operation[] = [];
const seenTickers = new Map<string, { name: string; type: string; currency: string }>();
let n = 0;
for (const r of raw) {
  const type = TYPE_MAP[r.operation_type];
  if (type === undefined) throw new Error('Unknown myfund operation type: ' + r.operation_type);
  if (type === null) continue;
  const portfolio = PORTFOLIO_IDS[r._portfolio];
  const [date, time] = String(r.date).split(' ');
  const isInstrument = !['Przeplyw'].includes(r.instrument_type) && r.ticker !== 'Gotówka';
  const cashAccount = normCash(r.cash_account);
  const op: Operation = {
    id: `mf_${String(++n).padStart(5, '0')}`,
    date,
    ...(time ? { time } : {}),
    portfolio,
    type,
    account: isInstrument ? positionAccount(r) : cashAccount,
    cashAccount,
    cashAmount: r.cash_account_amount,
    cashCurrency: r.cash_account_currency,
    source: 'myfund',
  };
  if (isInstrument) {
    op.ticker = r.ticker;
    if (r.quantity != null) op.quantity = Math.abs(r.quantity);
    if (r.price != null) op.price = r.price;
    op.currency = r.currency;
    if (r.tax) op.tax = r.tax;
    const fee = parseFloat(r.commission_display);
    if (fee) op.fee = fee;
    if (!seenTickers.has(r.ticker) && (type === 'BUY' || type === 'SELL'))
      seenTickers.set(r.ticker, { name: decode(r.name), type: r.instrument_type, currency: r.currency });
  }
  if (r.description && !/automatycz/i.test(r.description)) op.note = r.description.trim();
  if (op.account === op.cashAccount) delete op.cashAccount;
  if (REPLACED_BY_BROKER.has(op.account) || REPLACED_BY_BROKER.has(cashAccount)) continue;
  ops.push(op);
}

// ---------- instruments ----------
const TAGS: Record<string, string> = {
  ETFBW20TR: 'Akcje PL',
  ETFBM40TR: 'Akcje PL',
  ETFBS80TR: 'Akcje PL',
  'LSE_VHVE.L': 'Akcje rynków rozwiniętych',
  'LSE_VDPX.L': 'Akcje rynków rozwiniętych',
  'LSE_VEUR.L': 'Akcje rynków rozwiniętych',
  'LSE_VUSA.L': 'Akcje rynków rozwiniętych',
  'BORSE_EXUS.DE': 'Akcje rynków rozwiniętych',
  'LSE_VFEA.L': 'Akcje rynków wschodzących',
  'BORSE_VFEA.DE': 'Akcje rynków wschodzących',
  WAL_BTC: 'Kryptowaluty',
  SUR_MONETA_ZLOTA_SZT1oz: 'Złoto',
  SUR_MONETA_ZLOTA_AK1: 'Złoto',
  // closed positions (only matter for historical structure) – assumed
  'LSE_DTLA.L': 'Obligacje skarbowe USA',
  'LSE_VDTA.L': 'Obligacje skarbowe USA',
  NASDAQ_AAPL: 'Akcje rynków rozwiniętych',
  NASDAQ_SPCX: 'Akcje rynków rozwiniętych',
  'Euronext_VUSA.AS': 'Akcje rynków rozwiniętych',
  'BORSE_AYEW.DE': 'Akcje rynków rozwiniętych',
  NYSE_NLOP: 'Akcje rynków rozwiniętych',
  NASDAQ_OTLK: 'Akcje rynków rozwiniętych',
  NASDAQ_CABA: 'Akcje rynków rozwiniętych',
  NASDAQ_APLT: 'Akcje rynków rozwiniętych',
  NYSE_UMC: 'Akcje rynków wschodzących',
  WAL_DOT: 'Kryptowaluty',
  WAL_ETH: 'Kryptowaluty',
  WAL_XLM: 'Kryptowaluty',
};

const XTB_ALIAS: Record<string, string> = {
  'BORSE_EXUS.DE': 'EXUS.DE',
  'BORSE_VFEA.DE': 'VFEA.DE',
  ETFBW20TR: 'ETFBW20TR.PL',
  ETFBM40TR: 'ETFBM40TR.PL',
  ETFBS80TR: 'ETFBS80TR.PL',
  NASDAQ_AAPL: 'AAPL.US',
  NASDAQ_SPCX: 'SPCX.US',
};
const MBANK_ALIAS: Record<string, string> = {
  'LSE_VHVE.L': 'VHVE LN ETF',
  'LSE_VDPX.L': 'VDPX LN ETF',
  'LSE_VEUR.L': 'VEUR LN ETF',
  'LSE_VUSA.L': 'VUSA LN ETF',
  'LSE_VFEA.L': 'VFEA LN ETF',
  'LSE_DTLA.L': 'DTLA LN ETF',
  'LSE_VDTA.L': 'VDTA LN ETF',
  ETFBW20TR: 'ETFBW20TR',
};

const prevInstruments = readJson<Record<string, Instrument>>('instruments.json', {});
const instruments: Record<string, Instrument> = { ...prevInstruments };
// currencies of quotes on Yahoo (myfund op currency can be the trade currency, e.g. PLN for crypto)
const QUOTE_CCY: Record<string, string> = { 'LSE_VUSA.L': 'GBP', 'LSE_VEUR.L': 'GBP' };

for (const [ticker, info] of seenTickers) {
  if (instruments[ticker]) continue;
  let source: Instrument['source'];
  let type = info.type;
  let currency = QUOTE_CCY[ticker] ?? info.currency;
  if (ticker.startsWith('OSP_')) {
    source = { kind: 'bond', series: ticker.slice(4) };
    type = 'Obligacje skarbowe';
    currency = 'PLN';
  } else if (ticker.startsWith('SUR_')) {
    source = { kind: 'gold', ounces: 1 };
    type = 'Złoto fizyczne';
    currency = 'PLN';
  } else if (ticker.startsWith('WAL_')) {
    source = { kind: 'yahoo', symbol: ticker.slice(4) + '-USD' };
    type = 'Kryptowaluta';
    currency = 'USD';
  } else if (/^(LSE|BORSE|Euronext)_/.test(ticker)) {
    source = { kind: 'yahoo', symbol: ticker.split('_')[1] };
    type = 'ETF zagraniczny';
    if (/\.(DE|AS)$/.test(ticker)) currency = 'EUR';
  } else if (/^(NASDAQ|NYSE)_/.test(ticker)) {
    source = { kind: 'yahoo', symbol: ticker.split('_')[1] };
    type = 'Akcje USA';
    currency = 'USD';
  } else if (/^ETF/.test(ticker)) {
    source = { kind: 'yahoo', symbol: ticker + '.WA' };
    type = 'ETF GPW';
    currency = 'PLN';
  } else throw new Error('No price source rule for ' + ticker);
  const aliases: Instrument['aliases'] = {};
  if (XTB_ALIAS[ticker]) aliases.xtb = XTB_ALIAS[ticker];
  if (MBANK_ALIAS[ticker]) aliases.mbank = MBANK_ALIAS[ticker];
  if (ticker.startsWith('WAL_')) aliases.revolut = ticker.slice(4);
  instruments[ticker] = {
    ticker,
    name: info.name,
    type,
    currency,
    source,
    ...(TAGS[ticker] ? { tag: TAGS[ticker] } : ticker.startsWith('OSP_') ? { tag: 'Obligacje skarbowe PL' } : {}),
    ...(Object.keys(aliases).length ? { aliases } : {}),
  };
}
// APLT is delisted on Yahoo – priced from data/manual-prices.json
if (instruments.NASDAQ_APLT) instruments.NASDAQ_APLT.source = { kind: 'manual' };

// ---------- config ----------
const config: Config = readJson<Config | null>('config.json', null) ?? {
  portfolios: [
    { id: 'dlugo', name: 'Długoterminowy', currency: 'PLN' },
    { id: 'ofens', name: 'Ofensywny', currency: 'PLN' },
  ],
  groups: [{ id: 'razem', name: 'Wszystkie portfele', members: ['dlugo', 'ofens'] }],
  accounts: [
    { portfolio: 'dlugo', name: 'mBank IKE', kind: 'IKE', broker: 'mbank', brokerAccountNo: '00000001' },
    { portfolio: 'dlugo', name: 'XTB', kind: 'regular', broker: 'xtb', brokerAccountNo: '00000002' },
    { portfolio: 'dlugo', name: 'XTB IKZE', kind: 'IKZE', broker: 'xtb', brokerAccountNo: '00000003' },
    { portfolio: 'dlugo', name: 'Obligacje skarbowe', kind: 'bonds', broker: 'pkobp' },
    { portfolio: 'dlugo', name: 'Złoto fizyczne', kind: 'physical' },
    { portfolio: 'dlugo', name: 'Gotówka', kind: 'regular', broker: 'other' },
    { portfolio: 'ofens', name: 'Revolut', kind: 'crypto', broker: 'revolut' },
    { portfolio: 'ofens', name: 'Gotówka', kind: 'regular', broker: 'other' },
  ],
  goldSellSpreadPct: 5,
  cashTag: 'Gotówka',
};

const model: Model = readJson<Model | null>('model.json', null) ?? {
  models: [
    {
      scope: 'razem',
      targets: [
        { tag: 'Akcje PL', target: 5, band: 2 },
        { tag: 'Akcje rynków rozwiniętych', target: 35, band: 5 },
        { tag: 'Akcje rynków wschodzących', target: 10, band: 4 },
        { tag: 'Gotówka', target: 0, band: 0 },
        { tag: 'Kryptowaluty', target: 2, band: 0.5 },
        { tag: 'Obligacje skarbowe PL', target: 23, band: 5 },
        { tag: 'Obligacje skarbowe USA', target: 0, band: 1 },
        { tag: 'Złoto', target: 25, band: 5 },
      ],
    },
  ],
};

const others = readJson<Operation[]>('operations.json', []).filter((o) => o.source !== 'myfund');
saveOperations([...ops, ...others]);
writeJson('instruments.json', instruments);
writeJson('config.json', config);
writeJson('model.json', model);
console.log(`operations: ${ops.length} from myfund (+${others.length} other), instruments: ${Object.keys(instruments).length}`);
