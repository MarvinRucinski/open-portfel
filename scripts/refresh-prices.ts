// Re-downloads all market data (Yahoo, NBP) and prints the latest price per instrument.
// Usage: npm run prices
import fs from 'node:fs';
import path from 'node:path';
import { computeAll } from '../src/engine/engine';
import { ROOT, loadState } from '../src/engine/store';

const cacheDir = path.join(ROOT, 'cache');
if (fs.existsSync(cacheDir))
  for (const sub of fs.readdirSync(cacheDir))
    for (const f of fs.readdirSync(path.join(cacheDir, sub))) fs.utimesSync(path.join(cacheDir, sub, f), new Date(0), new Date(0));

const { result } = await computeAll(loadState());
const seen = new Set<string>();
for (const p of result.portfolios)
  for (const pos of p.positions) {
    if (seen.has(pos.ticker)) continue;
    seen.add(pos.ticker);
    console.log(`${pos.priceDate ?? '?'}  ${String(pos.price?.toFixed(2) ?? '–').padStart(10)} ${pos.currency}  ${pos.ticker}`);
  }
for (const w of result.warnings) console.log('UWAGA:', w);
