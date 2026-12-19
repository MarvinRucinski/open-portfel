// CLI summary: npm run report [-- --offline]
import { computeAll } from '../src/engine/engine';
import { annualStats, periodStats } from '../src/engine/returns';
import { loadState } from '../src/engine/store';

const offline = process.argv.includes('--offline');
const state = loadState();
const { result } = await computeAll(state, { offline });
const f = (x: number | null | undefined, d = 2) => (x == null ? '–' : x.toLocaleString('pl-PL', { maximumFractionDigits: d, minimumFractionDigits: d }));
for (const p of result.portfolios) {
  const s = p.series;
  const last = s.days.length - 1;
  const all = periodStats(s, 0, last);
  console.log(`\n== ${p.name} (${p.id}) na ${result.asOf}`);
  console.log(`wartość ${f(s.value[last])} | wkład ${f(s.contrib[last])} | zysk ${f(all.profit)} | TWR ${f(all.twr)}% (${f(all.twrAnnual)}% p.a.) | MWR ${f(all.mwr)}% (${f(all.mwrAnnual)}% p.a.)`);
  for (const y of annualStats(s)) console.log(`  ${y.year}: TWR ${f(y.twr)}%  MWR ${f(y.mwr)}%  zysk ${f(y.profit)}`);
  if (!p.isGroup) {
    for (const pos of p.positions.sort((a, b) => b.value - a.value))
      console.log(`  ${pos.ticker.padEnd(26)} ${pos.account.padEnd(18)} ${f(pos.quantity, 4).padStart(12)} ${f(pos.value).padStart(12)} ${(pos.tag ?? '-')}`);
    for (const c of p.cash) console.log(`  [gotówka] ${c.account} ${f(c.amount)} ${c.currency} = ${f(c.value)} PLN`);
    for (const w of p.warnings.slice(0, 15)) console.log('  ! ' + w);
  }
  const tags = Object.entries(s.tagValues).map(([t, a]) => [t, a[last]] as const).filter(([, v]) => Math.abs(v) > 1);
  console.log('  tagi: ' + tags.map(([t, v]) => `${t} ${f(v, 0)} (${f((v / s.value[last]) * 100, 1)}%)`).join(', '));
}
for (const w of result.warnings) console.log('! ' + w);
