// JSON file storage in /data. Human- and Claude-editable.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config, Instrument, Model, Operation } from './types';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DATA = path.join(ROOT, 'data');
/** demo data used when a file is missing in data/ (fresh clone) */
export const EXAMPLES = path.join(ROOT, 'examples', 'data');

export function readJson<T>(file: string, fallback: T): T {
  for (const dir of [DATA, EXAMPLES]) {
    const f = path.join(dir, file);
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  }
  return fallback;
}

export function writeJson(file: string, data: unknown) {
  const f = path.join(DATA, file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1) + '\n');
  fs.renameSync(tmp, f);
}

export interface State {
  config: Config;
  instruments: Record<string, Instrument>;
  model: Model;
  operations: Operation[];
}

export function loadState(): State {
  return {
    config: readJson<Config>('config.json', {
      portfolios: [],
      groups: [],
      accounts: [],
      goldSellSpreadPct: 5,
      cashTag: 'Gotówka',
    }),
    instruments: readJson('instruments.json', {}),
    model: readJson('model.json', { models: [] }),
    operations: readJson<Operation[]>('operations.json', []),
  };
}

export interface BrokerPrice {
  price: number; // quote currency
  plnPerUnit?: number; // PLN per unit with the broker's FX rate
  at: string; // ISO time of the broker report
  broker: string; // applies only to accounts of this broker
  source: string;
}

/** Prices from broker reports (data/broker-prices.json), keyed by ticker; the newest report wins. Used only for that broker's accounts. */
export function brokerPrices(): Record<string, BrokerPrice> {
  return readJson('broker-prices.json', {});
}

export function saveBrokerPrices(quotes: ({ ticker: string } & BrokerPrice)[]) {
  const cur = brokerPrices();
  for (const { ticker, ...q } of quotes) if (!cur[ticker] || cur[ticker].at <= q.at) cur[ticker] = q;
  writeJson('broker-prices.json', cur);
}

export function saveOperations(ops: Operation[]) {
  ops.sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')) || a.id.localeCompare(b.id));
  writeJson('operations.json', ops);
}

export function newId(prefix = 'op') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
