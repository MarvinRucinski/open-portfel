export async function api<T = any>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const opts: RequestInit = { ...init };
  if (init?.json !== undefined) {
    opts.body = JSON.stringify(init.json);
    opts.headers = { 'content-type': 'application/json' };
    opts.method = opts.method ?? 'POST';
  }
  const r = await fetch(url, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}

export const pln = (x: number | null | undefined, d = 0) =>
  x == null || !isFinite(x) ? '–' : x.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' zł';
export const num = (x: number | null | undefined, d = 2) =>
  x == null || !isFinite(x) ? '–' : x.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
export const pct = (x: number | null | undefined, d = 2) => (x == null || !isFinite(x) ? '–' : `${x > 0 ? '+' : ''}${num(x, d)}%`);
export const cls = (x: number | null | undefined) => (x == null ? '' : x > 0 ? 'pos' : x < 0 ? 'neg' : '');

// consistent colours per tag / series
const PALETTE = ['#2563eb', '#d97706', '#059669', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569', '#9333ea', '#0d9488'];
const TAG_COLORS: Record<string, string> = {
  Złoto: '#d4a017',
  'Akcje rynków rozwiniętych': '#2563eb',
  'Akcje rynków wschodzących': '#0891b2',
  'Akcje PL': '#dc2626',
  'Obligacje skarbowe PL': '#059669',
  'Obligacje skarbowe USA': '#65a30d',
  Kryptowaluty: '#7c3aed',
  Gotówka: '#94a3b8',
  'Bez tagu': '#e11d48',
};
export function colorFor(name: string, i = 0) {
  return TAG_COLORS[name] ?? PALETTE[i % PALETTE.length];
}
export { PALETTE };
