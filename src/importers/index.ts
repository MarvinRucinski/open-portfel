import type { Account, Config, Operation } from '../engine/types';
import { isDuplicate, type ImportContext, type ParseResult } from './common';
import { parseMbank } from './mbank';
import { parseRevolut } from './revolut';
import { parseXtb } from './xtb';

export type Broker = 'xtb' | 'mbank' | 'revolut';

export function detectBroker(fileName: string, buf: Buffer): Broker | undefined {
  if (/\.xlsx$/i.test(fileName)) return 'xtb';
  const head = buf.subarray(0, 4000).toString('latin1');
  if (head.includes('eMAKLER') || head.includes('Czas transakcji;')) return 'mbank';
  if (/\.csv$/i.test(fileName)) return 'revolut';
  return undefined;
}

/** Account for an imported file: by account number found in the file, else the only account of that broker. */
export function resolveAccount(config: Config, broker: Broker, detected?: string, portfolio?: string): Account | undefined {
  const byNo = config.accounts.find((a) => a.brokerAccountNo && a.brokerAccountNo === detected);
  if (byNo) return byNo;
  const same = config.accounts.filter((a) => a.broker === broker && (!portfolio || a.portfolio === portfolio));
  return same.length === 1 ? same[0] : undefined;
}

export interface PreviewRow {
  op: Omit<Operation, 'id'>;
  duplicateOf?: string;
}

export function parseImport(broker: Broker, buf: Buffer, ctx: ImportContext, fileName: string, existing: Operation[]) {
  let res: ParseResult;
  if (broker === 'xtb') res = parseXtb(buf, ctx, fileName);
  else if (broker === 'mbank') res = parseMbank(buf, ctx);
  else res = parseRevolut(buf, ctx);
  const rows: PreviewRow[] = res.ops.map((op) => ({ op, duplicateOf: isDuplicate(op, existing)?.id }));
  // Partial fills: broker files may split one order into several rows while older data (myfund) has one.
  // Unmatched trades of the same day/ticker/side are compared by summed quantity.
  const groups = new Map<string, PreviewRow[]>();
  for (const r of rows) {
    if (r.duplicateOf || !r.op.ticker || (r.op.type !== 'BUY' && r.op.type !== 'SELL')) continue;
    const k = `${r.op.date}|${r.op.ticker}|${r.op.type}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  for (const [k, g] of groups) {
    const [date, ticker, type] = k.split('|');
    const qty = g.reduce((s, r) => s + (r.op.quantity ?? 0), 0);
    const cands = existing.filter(
      (e) => e.portfolio === ctx.portfolio && e.account === ctx.account && e.ticker === ticker && e.type === type && Math.abs(Date.parse(e.date) - Date.parse(date)) <= 864e5,
    );
    const eq = cands.reduce((s, e) => s + (e.quantity ?? 0), 0);
    if (cands.length && Math.abs(eq - qty) < 1e-4) for (const r of g) r.duplicateOf = cands[0].id;
  }
  return { ...res, rows };
}
