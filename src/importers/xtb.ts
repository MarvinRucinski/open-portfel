// XTB xStation account history export (.xlsx) – sheet "Cash Operations" holds everything:
// deposits/withdrawals, purchases ("OPEN BUY q/total @ price"), sales ("CLOSE BUY ... q/total @ price"),
// dividends, withholding tax, interest on free funds, fees.
import * as XLSX from 'xlsx';
import { findTicker, type BrokerQuote, type Draft, type ImportContext, type ParseResult } from './common';

const warsawDate = (d: Date) => {
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return { date: p.slice(0, 10), time: p.slice(11, 16) };
};

/** "Open Positions" sheet: per-lot rows carry "Current price" (XTB's sell price at report time). */
function openPositionQuotes(wb: XLSX.WorkBook, ctx: ImportContext, fileCurrency: string): BrokerQuote[] {
  const ws = wb.Sheets['Open Positions'];
  if (!ws) return [];
  const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  // report time: the date cell above the summary (Excel serial or Date), in UTC
  const stamp = rows.slice(0, 6).flat().find((c) => c instanceof Date || (typeof c === 'number' && c > 40000 && c < 80000));
  const at = stamp instanceof Date ? stamp : typeof stamp === 'number' ? new Date(Math.round((stamp - 25569) * 86400e3)) : undefined;
  const hdr = rows.findIndex((r) => r.includes('Current price') && r.includes('Ticker'));
  if (!at || hdr < 0) return [];
  const H = rows[hdr].map(String);
  const cT = H.indexOf('Ticker'), cP = H.indexOf('Current price'), cV = H.indexOf('Value'), cQ = H.indexOf('Volume');
  const out = new Map<string, BrokerQuote>();
  for (const r of rows.slice(hdr + 1)) {
    const price = Number(r[cP]);
    const ticker = findTicker(ctx.instruments, 'xtb', String(r[cT] ?? '').trim());
    const value = Number(r[cV]), qty = Number(r[cQ]);
    const plnPerUnit = fileCurrency === 'PLN' && value > 0 && qty > 0 ? value / qty : undefined;
    if (ticker && price > 0 && !out.has(ticker)) out.set(ticker, { ticker, price, plnPerUnit, at: at.toISOString(), broker: 'xtb', source: 'XTB' });
  }
  return [...out.values()];
}

export function parseXtb(buf: Buffer, ctx: ImportContext, fileName = ''): ParseResult {
  // XTB files trigger harmless "Bad uncompressed size" logs in SheetJS – silence them
  const origErr = console.error;
  console.error = () => {};
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buf, { cellDates: true });
  } finally {
    console.error = origErr;
  }
  const ws = wb.Sheets['Cash Operations'];
  if (!ws) throw new Error('Brak arkusza "Cash Operations" – to nie wygląda na eksport XTB');
  const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  const accountNo = String(rows.find((r) => r[0] === 'Account number')?.[1] ?? '');
  const hdrIdx = rows.findIndex((r) => r[0] === 'Type' && r.includes('Amount'));
  if (hdrIdx < 0) throw new Error('Nie znaleziono nagłówka tabeli Cash Operations');
  const H = rows[hdrIdx].map(String);
  const col = (name: string) => H.indexOf(name);
  const cType = col('Type'), cTicker = col('Ticker'), cTime = col('Time'), cAmount = col('Amount'), cId = col('ID'), cComment = col('Comment');
  const cashCurrency = /^(PLN|EUR|USD|GBP)_/.exec(fileName.split('/').pop() ?? '')?.[1] ?? 'PLN';

  const ops: Draft[] = [];
  const unknown = new Set<string>();
  const warnings: string[] = [];
  for (const r of rows.slice(hdrIdx + 1)) {
    const type = String(r[cType] ?? '').trim();
    if (!type || type === 'Total') continue;
    const t = r[cTime] instanceof Date ? r[cTime] : new Date(r[cTime]);
    const { date, time } = warsawDate(t);
    const amount = Number(r[cAmount]);
    const comment = String(r[cComment] ?? '');
    const symbol = String(r[cTicker] ?? '').trim();
    const base: Draft = { date, time, portfolio: ctx.portfolio, account: ctx.account, type: 'DEPOSIT', cashAmount: amount, cashCurrency, source: 'xtb', extId: String(r[cId]) };
    const withTicker = () => {
      if (!symbol) return undefined;
      const ticker = findTicker(ctx.instruments, 'xtb', symbol);
      if (!ticker) unknown.add(symbol);
      return ticker ?? `?XTB:${symbol}`;
    };
    switch (type) {
      case 'Deposit':
        ops.push({ ...base, type: 'DEPOSIT', note: 'Wpłata' });
        break;
      case 'Withdrawal':
        ops.push({ ...base, type: 'WITHDRAWAL', note: 'Wypłata' });
        break;
      case 'IKZE deposit':
      case 'IKE deposit':
      case 'Transfer':
      case 'Subaccount Transfer':
        ops.push({ ...base, type: amount >= 0 ? 'DEPOSIT' : 'WITHDRAWAL', note: `${type}: ${comment}` });
        break;
      case 'Stock purchase':
      case 'Stocks/ETF purchase':
      case 'Stock sale':
      case 'Stocks/ETF sale': {
        const m = /([\d.]+)(?:\/[\d.]+)?\s*@\s*([\d.]+)/.exec(comment);
        if (!m) {
          warnings.push(`Nie rozpoznano ilości/ceny: "${comment}"`);
          continue;
        }
        const ticker = withTicker();
        const ins = ticker ? ctx.instruments[ticker] : undefined;
        ops.push({
          ...base,
          type: /purchase/.test(type) ? 'BUY' : 'SELL',
          ticker,
          quantity: parseFloat(m[1]),
          price: parseFloat(m[2]),
          currency: ins?.currency,
          note: comment,
        });
        break;
      }
      case 'Dividend':
      case 'DIVIDENT':
        ops.push({ ...base, type: 'DIVIDEND', ticker: withTicker(), note: comment });
        break;
      case 'Withholding tax':
      case 'Free funds interest tax':
        ops.push({ ...base, type: 'TAX', ticker: symbol ? withTicker() : undefined, note: comment });
        break;
      case 'Free funds interest':
        ops.push({ ...base, type: 'INTEREST', note: comment });
        break;
      case 'SEC fee':
      case 'Commission':
      case 'Fee':
        ops.push({ ...base, type: 'FEE', ticker: symbol ? withTicker() : undefined, note: comment });
        break;
      default:
        warnings.push(`Nieznany typ operacji XTB "${type}" (${date}, ${amount}) – pominięto`);
    }
  }
  for (const o of ops) if (!o.ticker) delete o.ticker;
  return { broker: 'xtb', detectedAccount: accountNo, ops, unknownSymbols: [...unknown], warnings, quotes: openPositionQuotes(wb, ctx, cashCurrency) };
}
