import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addBusinessDays, computePit38, roundPln, roundUpGrosze,
  type TaxSettings,
} from './tax';
import type { State } from './store';

test('PIT-38: dates, FIFO, FX, fees, dividends, losses, scope', () => {
// ── date rules ──
assert.equal(addBusinessDays('2025-12-31', 1), '2026-01-02', 'T+1 skips Nowy Rok');
assert.equal(addBusinessDays('2025-12-31', 2), '2026-01-05', 'T+2 skips holiday+weekend');
assert.equal(roundPln(12.5), 13);
assert.equal(roundPln(-12.5), -13);
assert.equal(roundUpGrosze(33.33 * 0.19), 6.34);

const fx = (cur: string | undefined) => ({ rate: cur === 'USD' ? 4 : cur === 'EUR' ? 4.5 : 1, date: 'x' });
const stubFx = fx;

const settings: TaxSettings = {
  settlement: 'auto', accountIncluded: {}, lossDeduction: {},
  lossOpening: { securities: {}, crypto: {} }, dividendsGross: 'auto',
};

let n = 0;
const op = (o: any) => ({ id: `o${n++}`, portfolio: 'dlugo', source: 'manual', ...o });

const accounts = [
  { portfolio: 'dlugo', name: 'XTB', kind: 'regular', broker: 'xtb' },
  { portfolio: 'dlugo', name: 'mBank IKE', kind: 'IKE', broker: 'mbank' },
  { portfolio: 'ofens', name: 'Krypto', kind: 'crypto', broker: 'revolut' },
  { portfolio: 'dlugo', name: 'Zloto', kind: 'physical' },
];
const instruments: any = {
  AAA: { ticker: 'AAA', name: 'AAA', type: 'ETF', currency: 'USD', source: { kind: 'yahoo', symbol: 'AAA.US' } },
  BBB: { ticker: 'BBB', name: 'BBB', type: 'ETF PL', currency: 'PLN', source: { kind: 'yahoo', symbol: 'BBB.WA' } },
  CCC: { ticker: 'CCC', name: 'CCC', type: 'ETF', currency: 'USD', source: { kind: 'yahoo', symbol: 'CCC.US' } },
  LOSS1: { ticker: 'LOSS1', name: 'L1', type: 'ETF', currency: 'PLN', source: { kind: 'manual' } },
  GAIN2: { ticker: 'GAIN2', name: 'G2', type: 'ETF', currency: 'PLN', source: { kind: 'manual' } },
  GAIN3: { ticker: 'GAIN3', name: 'G3', type: 'ETF', currency: 'PLN', source: { kind: 'manual' } },
  GAIN4: { ticker: 'GAIN4', name: 'G4', type: 'ETF', currency: 'PLN', source: { kind: 'manual' } },
  BTC: { ticker: 'BTC', name: 'Bitcoin', type: 'Kryptowaluta', currency: 'USD', source: { kind: 'yahoo', symbol: 'BTC-USD' } },
  GOLD: { ticker: 'GOLD', name: 'Gold', type: 'Złoto fizyczne', currency: 'PLN', source: { kind: 'gold', ounces: 1 } },
  IKEETF: { ticker: 'IKEETF', name: 'IKE', type: 'ETF', currency: 'PLN', source: { kind: 'manual' } },
};

const operations: any[] = [
  // 1) USD FIFO + year boundary: buy Jun, sell 31 Dec 2025 -> settles 2 Jan 2026
  op({ date: '2025-06-02', type: 'BUY', account: 'XTB', ticker: 'AAA', quantity: 10, price: 100, currency: 'USD', cashCurrency: 'USD', cashAmount: -1000 }),
  op({ date: '2025-12-31', type: 'SELL', account: 'XTB', ticker: 'AAA', quantity: 10, price: 130, currency: 'USD', cashCurrency: 'USD', cashAmount: 1300 }),

  // 2) PLN mbank-style fees included: gain 190
  op({ date: '2025-03-01', type: 'BUY', account: 'XTB', ticker: 'BBB', quantity: 100, price: 10, currency: 'PLN', cashCurrency: 'PLN', cashAmount: -1005, fee: 5 }),
  op({ date: '2025-04-01', type: 'SELL', account: 'XTB', ticker: 'BBB', quantity: 100, price: 12, currency: 'PLN', cashCurrency: 'PLN', cashAmount: 1195, fee: 5 }),

  // 3) XTB separate FEE ops: gain 16 USD -> 64 PLN
  op({ date: '2025-05-01', type: 'BUY', account: 'XTB', ticker: 'CCC', quantity: 10, price: 10, currency: 'USD', cashCurrency: 'USD', cashAmount: -100 }),
  op({ date: '2025-05-01', type: 'FEE', account: 'XTB', ticker: 'CCC', cashCurrency: 'USD', cashAmount: -2 }),
  op({ date: '2025-06-01', type: 'SELL', account: 'XTB', ticker: 'CCC', quantity: 10, price: 12, currency: 'USD', cashCurrency: 'USD', cashAmount: 120 }),
  op({ date: '2025-06-01', type: 'FEE', account: 'XTB', ticker: 'CCC', cashCurrency: 'USD', cashAmount: -2 }),

  // 4) dividend 100 USD + WHT 15
  op({ date: '2025-05-15', type: 'DIVIDEND', account: 'XTB', ticker: 'AAA', cashCurrency: 'USD', cashAmount: 100 }),
  op({ date: '2025-05-15', type: 'TAX', account: 'XTB', ticker: 'AAA', cashCurrency: 'USD', cashAmount: -15 }),

  // 5) loss schedule: 2024 loss 1000; gains 2025/26/27 of 1000 each
  op({ date: '2024-03-01', type: 'BUY', account: 'XTB', ticker: 'LOSS1', quantity: 10, price: 100, currency: 'PLN', cashCurrency: 'PLN', cashAmount: -1000 }),
  op({ date: '2024-09-01', type: 'SELL', account: 'XTB', ticker: 'LOSS1', quantity: 10, price: 0, currency: 'PLN', cashCurrency: 'PLN', cashAmount: 0 }),
  op({ date: '2025-03-01', type: 'BUY', account: 'XTB', ticker: 'GAIN2', quantity: 10, price: 100, currency: 'PLN', cashCurrency: 'PLN', cashAmount: -1000 }),
  op({ date: '2025-09-01', type: 'SELL', account: 'XTB', ticker: 'GAIN2', quantity: 10, price: 200, currency: 'PLN', cashCurrency: 'PLN', cashAmount: 2000 }),
  op({ date: '2026-03-01', type: 'BUY', account: 'XTB', ticker: 'GAIN3', quantity: 10, price: 100, currency: 'PLN', cashCurrency: 'PLN', cashAmount: -1000 }),
  op({ date: '2026-09-01', type: 'SELL', account: 'XTB', ticker: 'GAIN3', quantity: 10, price: 200, currency: 'PLN', cashCurrency: 'PLN', cashAmount: 2000 }),
  op({ date: '2027-03-01', type: 'BUY', account: 'XTB', ticker: 'GAIN4', quantity: 10, price: 100, currency: 'PLN', cashCurrency: 'PLN', cashAmount: -1000 }),
  op({ date: '2027-09-01', type: 'SELL', account: 'XTB', ticker: 'GAIN4', quantity: 10, price: 200, currency: 'PLN', cashCurrency: 'PLN', cashAmount: 2000 }),

  // 6) crypto
  op({ date: '2025-02-01', type: 'BUY', account: 'Krypto', ticker: 'BTC', quantity: 1, price: 100, currency: 'USD', cashCurrency: 'USD', cashAmount: -100 }),
  op({ date: '2025-07-01', type: 'SELL', account: 'Krypto', ticker: 'BTC', quantity: 1, price: 150, currency: 'USD', cashCurrency: 'USD', cashAmount: 150 }),

  // 7) gold short + long term
  op({ date: '2025-01-15', type: 'BUY', account: 'Zloto', ticker: 'GOLD', quantity: 1, price: 5000, currency: 'PLN', cashCurrency: 'PLN', cashAmount: -5000 }),
  op({ date: '2025-03-10', type: 'SELL', account: 'Zloto', ticker: 'GOLD', quantity: 1, price: 5400, currency: 'PLN', cashCurrency: 'PLN', cashAmount: 5400 }),
  op({ date: '2024-01-10', type: 'BUY', account: 'Zloto', ticker: 'GOLD', quantity: 1, price: 4000, currency: 'PLN', cashCurrency: 'PLN', cashAmount: -4000 }),
  op({ date: '2025-02-01', type: 'SELL', account: 'Zloto', ticker: 'GOLD', quantity: 1, price: 4600, currency: 'PLN', cashCurrency: 'PLN', cashAmount: 4600 }),

  // 8) IKE trade must be excluded
  op({ date: '2025-05-01', type: 'BUY', account: 'mBank IKE', ticker: 'IKEETF', quantity: 10, price: 10, currency: 'PLN', cashCurrency: 'PLN', cashAmount: -100 }),
  op({ date: '2025-06-01', type: 'SELL', account: 'mBank IKE', ticker: 'IKEETF', quantity: 10, price: 20, currency: 'PLN', cashCurrency: 'PLN', cashAmount: 200 }),
];

const state = { config: { accounts, portfolios: [{ id: 'dlugo', name: 'D' }, { id: 'ofens', name: 'O' }], groups: [] }, instruments, operations, model: { models: [] } } as unknown as State;

const rep = computePit38(state, settings, stubFx as any);

// 1) year boundary: AAA sale settles 2026
const y2026 = rep.reports[2026];
assert.ok(y2026, 'report 2026 exists');
const aaa = y2026.securities.matches.find((m) => m.ticker === 'AAA');
assert.ok(aaa, 'AAA match in 2026');
assert.equal(aaa.sellTaxDate, '2026-01-02');
assert.equal(aaa.revenuePln, 5200);
assert.equal(aaa.costPln, 4000);
assert.equal(aaa.gainPln, 1200);
assert.ok(y2026.securities.matches.find((m) => m.ticker === 'GAIN3'), 'GAIN3 also settles in 2026');
assert.ok(!rep.reports[2025].securities.matches.find((m) => m.ticker === 'AAA'), 'AAA not in 2025');

// 2) fees included
const bbb = rep.reports[2025].securities.matches.find((m) => m.ticker === 'BBB')!;
assert.equal(bbb.revenuePln, 1200);
assert.equal(bbb.costPln, 1010);
assert.equal(bbb.gainPln, 190);

// 3) separate fees
const ccc = rep.reports[2025].securities.matches.find((m) => m.ticker === 'CCC')!;
assert.equal(ccc.revenuePln, 480); // 120*4
assert.equal(ccc.costPln, 416); // (100+2+2)*4
assert.equal(ccc.gainPln, 64);

// 4) dividends
const d2025 = rep.reports[2025].dividends;
assert.equal(d2025.grossPln, 400);
assert.equal(d2025.whtPln, 60);
assert.equal(d2025.due, 76);
assert.equal(d2025.topUp, 16);

// 5) loss schedule (2025 income also contains BBB 190 + CCC 64; 2026 contains AAA 1200)
assert.equal(rep.reports[2024].securities.loss, 1000);
assert.equal(rep.reports[2025].securities.incomeR, 1254);
assert.equal(rep.reports[2025].securities.suggestedDeduction, 500);
assert.equal(rep.reports[2025].securities.base, 754);
assert.equal(rep.reports[2025].securities.tax, 143);
assert.equal(rep.reports[2026].securities.incomeR, 2200);
assert.equal(rep.reports[2026].securities.suggestedDeduction, 500);
assert.equal(rep.reports[2026].securities.base, 1700);
assert.equal(rep.reports[2026].securities.tax, 323);
assert.equal(rep.reports[2027].securities.suggestedDeduction, 0);
assert.equal(rep.reports[2027].securities.tax, 190);

// 6) crypto separate
const crypto2025 = rep.reports[2025].crypto;
assert.equal(crypto2025.matches.length, 1);
assert.equal(crypto2025.matches[0].gainPln, 200); // 50 USD *4
assert.equal(crypto2025.tax, 38);
assert.ok(!rep.reports[2025].securities.matches.find((m) => m.ticker === 'BTC'));

// 7) gold
const gold2025 = rep.reports[2025].gold;
assert.equal(gold2025.rows.length, 2);
const short = gold2025.rows.find((g) => g.buyDate === '2025-01-15')!;
const long = gold2025.rows.find((g) => g.buyDate === '2024-01-10')!;
assert.equal(short.shortTerm, true);
assert.equal(long.shortTerm, false);
assert.equal(gold2025.taxableGainPln, 400); // 5400-5000

// 8) IKE excluded
assert.ok(!rep.reports[2025].securities.matches.find((m) => m.ticker === 'IKEETF'));
assert.ok(rep.warnings.some((w) => w.includes('mBank IKE')), 'IKE exclusion warning');
});
