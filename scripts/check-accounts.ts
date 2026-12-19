// Per-account check: assets, cash and total as the app sees them, optionally compared with values read from broker portals.
// Usage: npm run check [-- --expect imports/portal-check-2026-12-19.json] [--offline]
// Expect file (values typed from the portals):
// { "mBank IKE": { "cash": { "PLN": 1000.00 }, "total": 25000.00, "positions": { "ETFBW20TR": 10 } }, ... }
// `positions` keys may be app tickers or broker symbols (aliases). `total` = assets + cash in PLN.
import fs from 'node:fs';
import { computeAll } from '../src/engine/engine';
import { loadState } from '../src/engine/store';

interface Expect {
  cash?: Record<string, number>;
  tolPct?: number; // allowed difference of `total`, default 1% (3% for crypto accounts)
  total?: number;
  positions?: Record<string, number>;
}

const args = process.argv.slice(2);
const expectFile = args.includes('--expect') ? args[args.indexOf('--expect') + 1] : undefined;
const expected: Record<string, Expect> = expectFile ? JSON.parse(fs.readFileSync(expectFile, 'utf8')) : {};
const state = loadState();
const { result } = await computeAll(state, { offline: args.includes('--offline') });
const f = (x: number, d = 2) => x.toLocaleString('pl-PL', { maximumFractionDigits: d, minimumFractionDigits: d });

const TOTAL_TOL_PCT = 1; // market prices differ a bit between portals and Yahoo (crypto: 3%)
let problems = 0;
const bad = (msg: string) => {
  problems++;
  console.log('  ✗ ' + msg);
};

console.log(`Stan na ${result.asOf}`);
for (const p of result.portfolios) {
  if (p.isGroup) continue;
  const accounts = [...new Set([...p.positions.map((x) => x.account), ...p.cash.map((c) => c.account)])];
  for (const acc of accounts) {
    const pos = p.positions.filter((x) => x.account === acc && Math.abs(x.quantity) > 1e-9);
    const cash = p.cash.filter((c) => c.account === acc && Math.abs(c.amount) > 0.005);
    const assets = pos.reduce((s, x) => s + x.value, 0);
    const cashPln = cash.reduce((s, c) => s + c.value, 0);
    const exp = expected[acc];
    console.log(`\n== ${acc} (${p.id}): aktywa ${f(assets)} + gotówka ${f(cashPln)} = ${f(assets + cashPln)} PLN`);
    for (const c of cash) console.log(`  gotówka ${f(c.amount)} ${c.currency}`);
    for (const x of pos.sort((a, b) => b.value - a.value)) console.log(`  ${x.ticker.padEnd(24)} ${f(x.quantity, 6).padStart(16)} szt. ${f(x.value).padStart(12)} PLN`);
    if (!exp) continue;
    for (const [cur, amt] of Object.entries(exp.cash ?? {})) {
      const have = cash.find((c) => c.currency === cur)?.amount ?? 0;
      if (Math.abs(have - amt) > 0.01) bad(`gotówka ${cur}: aplikacja ${f(have)}, portal ${f(amt)} (różnica ${f(have - amt)}) – sprawdź brakujące wpłaty/wypłaty/dywidendy albo uzgodnij saldo`);
      else console.log(`  ✓ gotówka ${cur} zgodna`);
    }
    for (const [sym, qty] of Object.entries(exp.positions ?? {})) {
      const inst = Object.values(state.instruments).find((i) => i.ticker === sym || Object.values(i.aliases ?? {}).some((a) => a?.toUpperCase() === sym.toUpperCase()));
      const have = pos.filter((x) => x.ticker === (inst?.ticker ?? sym)).reduce((s, x) => s + x.quantity, 0);
      if (Math.abs(have - qty) > 1e-6) bad(`${sym}: aplikacja ${f(have, 6)} szt., portal ${f(qty, 6)} szt. – ${have > qty ? 'w aplikacji jest za dużo (brak sprzedaży/opłaty/przelewu wyjściowego?)' : 'w aplikacji brakuje zakupów'}`);
      else console.log(`  ✓ ${sym} ${f(qty, 6)} szt.`);
    }
    if (exp.total != null) {
      const diff = assets + cashPln - exp.total;
      const pct = (diff / (exp.total || 1)) * 100;
      const tol = exp.tolPct ?? (state.config.accounts.find((a) => a.name === acc)?.kind === 'crypto' ? 3 : TOTAL_TOL_PCT);
      if (Math.abs(pct) > tol) bad(`wartość: aplikacja ${f(assets + cashPln)}, portal ${f(exp.total)} (${f(pct, 2)}%) – sprawdź ilości i ceny`);
      else console.log(`  ✓ wartość zgodna (różnica ${f(diff)} PLN, ${f(pct, 2)}% – różnice kursów)`);
    }
  }
}
for (const acc of Object.keys(expected)) if (!result.portfolios.some((p) => p.cash.some((c) => c.account === acc) || p.positions.some((x) => x.account === acc))) bad(`konto „${acc}” z pliku nie istnieje w aplikacji`);
console.log(problems ? `\n${problems} niezgodności` : expectFile ? '\nWszystko zgodne' : '');
process.exitCode = problems ? 1 : 0;
