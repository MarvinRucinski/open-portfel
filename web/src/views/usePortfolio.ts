import { useEffect, useState } from 'react';
import { api } from '../api';

export function usePortfolio(id: string) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setData(null);
    api(`/api/portfolio/${id}`).then(setData, (e) => setError(e.message));
  }, [id]);
  return { data, error };
}

/** index of last day <= d */
export function idxOf(days: string[], d: string) {
  let lo = 0,
    hi = days.length - 1,
    ans = 0;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (days[m] <= d) {
      ans = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return ans;
}

export function periodStart(days: string[], id: string): string {
  const last = days[days.length - 1];
  const d = new Date(last + 'T00:00:00Z');
  const m = (n: number) => {
    const x = new Date(d);
    x.setUTCMonth(x.getUTCMonth() - n);
    return x.toISOString().slice(0, 10);
  };
  switch (id) {
    case '1m':
      return m(1);
    case '3m':
      return m(3);
    case 'ytd':
      return `${+last.slice(0, 4) - 1}-12-31`;
    case '1y':
      return m(12);
    case '3y':
      return m(36);
    case '5y':
      return m(60);
    default:
      return days[0];
  }
}

export const PERIODS = [
  ['1m', '1M'],
  ['3m', '3M'],
  ['ytd', 'YTD'],
  ['1y', '1R'],
  ['3y', '3L'],
  ['5y', '5L'],
  ['all', 'Max'],
] as const;
