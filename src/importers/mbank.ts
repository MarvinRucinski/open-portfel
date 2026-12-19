// mBank eMakler "Historia transakcji" CSV (cp1250, ';', Polish number format).
// Contains only trades – deposits/withdrawals/dividends must be added via balance reconciliation
// ("Uzgodnij saldo") or the cash-history report.
import iconv from 'iconv-lite';
import { findTicker, plNumber, type Draft, type ImportContext, type ParseResult } from './common';

export function parseMbank(buf: Buffer, ctx: ImportContext): ParseResult {
  const text = iconv.decode(buf, 'win1250');
  const lines = text.split(/\r?\n/);
  const accIdx = lines.findIndex((l) => l.startsWith('#Nr rachunku mBM'));
  const accountNo = accIdx >= 0 ? lines[accIdx + 1]?.trim() : undefined;
  const hdr = lines.findIndex((l) => l.startsWith('Czas transakcji;'));
  if (hdr < 0) throw new Error('Nie znaleziono nagłówka "Czas transakcji;..." – to nie wygląda na eksport historii transakcji eMakler');
  const ops: Draft[] = [];
  const unknown = new Set<string>();
  const warnings: string[] = [];
  for (const line of lines.slice(hdr + 1)) {
    if (!line.trim()) continue;
    const c = line.split(';');
    if (c.length < 11) continue;
    const [czas, papier, gielda, ks, liczba, kurs, walKurs, prowizja, walProw, wartosc, walWart] = c;
    const m = /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}:\d{2})/.exec(czas.trim());
    if (!m) {
      warnings.push(`Nieczytelna data: ${czas}`);
      continue;
    }
    const date = `${m[3]}-${m[2]}-${m[1]}`;
    let ticker = findTicker(ctx.instruments, 'mbank', papier);
    if (!ticker) {
      unknown.add(papier.trim());
      ticker = `?MBANK:${papier.trim()}`;
    }
    const qty = plNumber(liczba);
    const value = plNumber(wartosc);
    const fee = plNumber(prowizja) || 0;
    if (fee && walProw.trim() !== walWart.trim()) warnings.push(`${date} ${papier}: prowizja w ${walProw}, wartość w ${walWart} – sprawdź kwotę`);
    const buy = ks.trim().toUpperCase() === 'K';
    ops.push({
      date,
      time: m[4],
      portfolio: ctx.portfolio,
      account: ctx.account,
      type: buy ? 'BUY' : 'SELL',
      ticker,
      quantity: qty,
      price: plNumber(kurs),
      currency: walKurs.trim(),
      cashAmount: buy ? -(value + fee) : value - fee,
      cashCurrency: walWart.trim(),
      ...(fee ? { fee } : {}),
      note: `${papier.trim()} ${gielda.trim()}`,
      source: 'mbank',
      extId: `${czas.trim()}|${papier.trim()}|${ks.trim()}|${liczba.trim()}|${kurs.trim()}`,
    });
  }
  return { broker: 'mbank', detectedAccount: accountNo, ops, unknownSymbols: [...unknown], warnings };
}
