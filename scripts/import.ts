// CLI import: npm run import -- <file> --portfolio dlugo --account "XTB" [--broker xtb] [--commit]
import fs from 'node:fs';
import path from 'node:path';
import { detectBroker, parseImport, resolveAccount, type Broker } from '../src/importers';
import { loadState, newId, saveBrokerPrices, saveOperations } from '../src/engine/store';

const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf('--' + n);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find((a) => !a.startsWith('--') && fs.existsSync(a));
if (!file) throw new Error('Podaj ścieżkę pliku');
const buf = fs.readFileSync(file);
const broker = (opt('broker') as Broker) ?? detectBroker(file, buf);
if (!broker) throw new Error('Nie rozpoznano brokera, użyj --broker xtb|mbank|revolut');
const state = loadState();
let account = opt('account');
let portfolio = opt('portfolio') ?? 'dlugo';
if (!account) {
  const probe = parseImport(broker, buf, { portfolio, account: '?', instruments: state.instruments }, path.basename(file), []);
  const acc = resolveAccount(state.config, broker, probe.detectedAccount, opt('portfolio'));
  if (acc) {
    account = acc.name;
    portfolio = opt('portfolio') ?? acc.portfolio;
  }
}
const cashAccount = state.config.accounts.find((a) => a.portfolio === portfolio && a.name === account)?.cashAccount;
const res = parseImport(broker, buf, { portfolio, account: account ?? '?', cashAccount, instruments: state.instruments }, path.basename(file), state.operations);
const fresh = res.rows.filter((r) => !r.duplicateOf);
console.log(`${broker}, konto ${account} (nr ${res.detectedAccount}): ${res.rows.length} operacji, nowych ${fresh.length}, duplikatów ${res.rows.length - fresh.length}`);
for (const r of fresh) console.log('  NEW', r.op.date, r.op.type, r.op.ticker ?? '', r.op.quantity ?? '', r.op.cashAmount, r.op.cashCurrency, r.op.note ?? '');
for (const w of res.warnings) console.log('  ! ' + w);
if (res.unknownSymbols.length) console.log('  ! nieznane symbole: ' + res.unknownSymbols.join(', '));
if (args.includes('--commit')) {
  if (!account) throw new Error('Brak konta (--account)');
  if (res.unknownSymbols.length) throw new Error('Najpierw dodaj nieznane walory do data/instruments.json (aliases)');
  // re-run duplicate detection with the resolved account
  const again = parseImport(broker, buf, { portfolio, account, cashAccount, instruments: state.instruments }, path.basename(file), state.operations);
  const add = again.rows.filter((r) => !r.duplicateOf).map((r) => ({ id: newId(broker), ...r.op }));
  saveOperations([...state.operations, ...add]);
  if (again.quotes?.length) saveBrokerPrices(again.quotes);
  console.log(`Zapisano ${add.length} operacji${again.quotes?.length ? `, kursy XTB: ${again.quotes.length}` : ''}.`);
}
