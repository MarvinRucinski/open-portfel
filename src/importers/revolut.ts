// Revolut crypto statement (CSV). Two layouts:
//  A) Revolut X account statement (verified 2026-12): Symbol,Type,Quantity,Price,Value,Fees,Date
//     e.g. BTC,Buy,0.0001,300000.00 PLN,30.00 PLN,0.40 PLN,"1 Jan 2025, 12:00:00" – Date in UTC.
//  B) legacy Revolut app statement: Type,Product,Started Date,Completed Date,Description,Amount,Currency,Fiat amount,... (not verified)
// Crypto is bought with money from outside the portfolio, so every BUY gets a matching DEPOSIT and every
// SELL a matching WITHDRAWAL (same as myfund "Wpłata/Wypłata automatyczna"), booked on ctx.cashAccount when set.
import { findTicker, type Draft, type ImportContext, type ParseResult } from './common';

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '',
    q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === ',' && !q) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** "PLN 1,234.56", "1 234,56 zł", "-€12.30", "12.5" -> { amount, currency } */
function money(s: string): { amount: number; currency?: string } {
  const cur = /\b([A-Z]{3})\b/.exec(s)?.[1] ?? (s.includes('zł') ? 'PLN' : s.includes('€') ? 'EUR' : s.includes('$') ? 'USD' : s.includes('£') ? 'GBP' : undefined);
  let num = s.replace(/[^\d.,-]/g, '');
  if (/,\d{1,2}$/.test(num) && !/\.\d+,/.test(num)) num = num.replace(/\./g, '').replace(',', '.');
  else num = num.replace(/,/g, '');
  return { amount: parseFloat(num), currency: cur };
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

function isoDate(s: string): { date: string; time?: string } {
  // Revolut X: "30 Sept 2025, 19:42:05" (UTC)
  const x = /^(\d{1,2}) ([A-Za-z]+)\.? (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s.trim());
  const mon = x ? MONTHS[x[2].toLowerCase()] : undefined;
  const d = x && mon != null ? new Date(Date.UTC(+x[3], mon, +x[1], +x[4], +x[5], +(x[6] ?? 0))) : new Date(s);
  if (!isNaN(d.getTime())) {
    const p = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    return { date: p.slice(0, 10), time: p.slice(11, 16) };
  }
  const m = /(\d{2})[./](\d{2})[./](\d{4})/.exec(s);
  if (m) return { date: `${m[3]}-${m[2]}-${m[1]}` };
  throw new Error('Nieczytelna data: ' + s);
}

export function parseRevolut(buf: Buffer, ctx: ImportContext): ParseResult {
  const lines = buf.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const H = splitCsv(lines[0]).map((h) => h.toLowerCase());
  const ops: Draft[] = [];
  const unknown = new Set<string>();
  const warnings: string[] = [];
  const tick = (sym: string) => {
    const t = findTicker(ctx.instruments, 'revolut', sym) ?? (ctx.instruments['WAL_' + sym.toUpperCase()] ? 'WAL_' + sym.toUpperCase() : undefined);
    if (!t) unknown.add(sym);
    return t ?? `?REVOLUT:${sym}`;
  };
  const push = (type: 'BUY' | 'SELL', sym: string, qty: number, value: number, cur: string, fee: number, when: string, ext: string) => {
    const { date, time } = isoDate(when);
    const ticker = tick(sym);
    const cash = type === 'BUY' ? -(value + fee) : value - fee;
    const common = { date, time, portfolio: ctx.portfolio, cashCurrency: cur, source: 'revolut' as const };
    const cashAcc = ctx.cashAccount && ctx.cashAccount !== ctx.account ? ctx.cashAccount : undefined;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    ops.push({ ...common, type, account: ctx.account, ...(cashAcc ? { cashAccount: cashAcc } : {}), ticker, quantity: qty, price: qty ? value / qty : undefined, currency: cur, cashAmount: r2(cash), ...(fee ? { fee } : {}), extId: ext });
    ops.push({ ...common, type: type === 'BUY' ? 'DEPOSIT' : 'WITHDRAWAL', account: cashAcc ?? ctx.account, cashAmount: r2(-cash), note: 'Wpłata/wypłata automatyczna (Revolut)', extId: ext + '|cash' });
  };

  if (H.includes('symbol') && H.includes('type') && H.includes('quantity')) {
    const ix = (n: string) => H.indexOf(n);
    for (const l of lines.slice(1)) {
      const c = splitCsv(l);
      const type = c[ix('type')].toLowerCase();
      const sym = c[ix('symbol')];
      const qty = Math.abs(parseFloat(c[ix('quantity')].replace(/,/g, '')));
      const val = money(c[ix('value')] ?? '');
      const fee = ix('fees') >= 0 ? Math.abs(money(c[ix('fees')] || '0').amount || 0) : 0;
      const when = c[ix('date')];
      if (type === 'buy' || type === 'sell') push(type === 'buy' ? 'BUY' : 'SELL', sym, qty, Math.abs(val.amount), val.currency ?? 'PLN', fee, when, l);
      else warnings.push(`Pominięto typ "${c[ix('type')]}" ${sym} ${when} – dodaj ręcznie, jeśli zmienia stan posiadania`);
    }
  } else if (H.includes('started date') && H.includes('currency')) {
    const ix = (n: string) => H.indexOf(n);
    for (const l of lines.slice(1)) {
      const c = splitCsv(l);
      if ((c[ix('state')] ?? '').toUpperCase() !== 'COMPLETED') continue;
      const sym = c[ix('currency')];
      const amt = parseFloat(c[ix('amount')]);
      const fiat = Math.abs(parseFloat(c[ix('fiat amount')]));
      const fee = Math.abs(parseFloat(c[ix('fee')] || '0')) || 0;
      const base = c[ix('base currency')] || 'PLN';
      const t = (c[ix('type')] ?? '').toUpperCase();
      if (t === 'EXCHANGE' && ['BTC', 'ETH', 'DOT', 'XLM', 'SOL', 'ADA'].includes(sym.toUpperCase()) || t === 'EXCHANGE')
        push(amt >= 0 ? 'BUY' : 'SELL', sym, Math.abs(amt), fiat, base, fee, c[ix('completed date')] || c[ix('started date')], l);
      else warnings.push(`Pominięto "${t}" ${sym} ${c[ix('started date')]}`);
    }
  } else {
    throw new Error('Nieznany format pliku Revolut. Nagłówek: ' + lines[0].slice(0, 200));
  }
  if (!H.includes('symbol')) warnings.unshift('Format starej aplikacji Revolut nie był sprawdzony na prawdziwym pliku – przejrzyj podgląd przed zapisem.');
  return { broker: 'revolut', ops, unknownSymbols: [...unknown], warnings };
}
