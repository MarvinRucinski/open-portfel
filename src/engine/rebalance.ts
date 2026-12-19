// Rebalancing on tag level.
// Base = value of all tagged assets except cash tag + `cash` (money the user declares as free to invest).
//  full:     every tag moves to target% of base (buys and sells).
//  buy:      only buys, total = cash; money goes to the most underweight tags first
//            (water-filling: bought tags end with the same actual/target ratio).
//  sell:     only sells, total = cash (amount to raise); taken from the most overweight tags first.
import type { Model, TagTarget } from "./types";

/** Tag targets of a model; for a group with portfolio weights: Σ weight × member target. */
export function resolveTargets(model: Model, scope: string): TagTarget[] {
  const m = model.models.find((x) => x.scope === scope);
  if (!m?.portfolios) return m?.targets ?? [];
  const acc = new Map<string, number>();
  for (const [p, w] of Object.entries(m.portfolios))
    for (const t of model.models.find((x) => x.scope === p)?.targets ?? [])
      acc.set(t.tag, (acc.get(t.tag) ?? 0) + (w * t.target) / 100);
  return [...acc].map(([tag, target]) => ({
    tag,
    target: Math.round(target * 100) / 100,
  }));
}

export type RebalanceMode = "full" | "buy" | "sell";

/** Rule 5/25: rebalance when a weight drifts by 5 pp or by 25% of its target, whichever is smaller. */
export const autoBand = (target: number) =>
  Math.round(Math.min(5, 0.25 * target) * 100) / 100;

export interface RebalanceRow {
  tag: string;
  target: number;
  band: number;
  actual: number; // PLN
  actualPct: number; // % of pool before operation (assets + declared cash)
  targetValue: number; // PLN after operation
  delta: number; // + buy / - sell
  afterPct: number;
  status: "below" | "within" | "above";
}

/**
 * `minTrade` (PLN): no buy/sell smaller than this. In buy/sell mode the money of a dropped trade
 * goes to the other tags (the smallest trade is dropped first, then everything is recomputed).
 */
export function rebalance(
  values: Record<string, number>,
  targets: TagTarget[],
  cashTag: string,
  cash: number,
  mode: RebalanceMode,
  minTrade = 0,
) {
  const rows = targets.filter((t) => t.tag !== cashTag);
  // tags with value but no target -> target 0 (shown so nothing is hidden)
  for (const tag of Object.keys(values))
    if (
      tag !== cashTag &&
      !rows.some((r) => r.tag === tag) &&
      Math.abs(values[tag]) > 0.5
    )
      rows.push({ tag, target: 0, band: 0 });
  const sumT = rows.reduce((s, r) => s + r.target, 0) || 1;
  const w = rows.map((r) => r.target / sumT);
  const a = rows.map((r) => values[r.tag] ?? 0);
  const A = a.reduce((s, x) => s + x, 0);
  const skip = new Set<number>(); // tags left out because their trade would be below minTrade
  const solve = () => {
    let delta = rows.map(() => 0);

    if (mode === "full") {
      const T = A + cash;
      delta = a.map((x, i) => (skip.has(i) ? 0 : w[i] * T - x));
    } else if (mode === "buy") {
      // find X such that Σ max(0, w_i X - a_i) = cash
      const need = (X: number) =>
        a.reduce(
          (s, x, i) => s + (skip.has(i) ? 0 : Math.max(0, w[i] * X - x)),
          0,
        );
      let lo = 0,
        hi = (A + cash) * 1000 + 1;
      for (let k = 0; k < 200; k++) {
        const m = (lo + hi) / 2;
        if (need(m) > cash) hi = m;
        else lo = m;
      }
      delta = a.map((x, i) => (skip.has(i) ? 0 : Math.max(0, w[i] * lo - x)));
    } else {
      // sell: Σ max(0, a_i - w_i X) = cash
      const excess = (X: number) =>
        a.reduce(
          (s, x, i) => s + (skip.has(i) ? 0 : Math.max(0, x - w[i] * X)),
          0,
        );
      let lo = 0,
        hi = A * 1000 + 1;
      for (let k = 0; k < 200; k++) {
        const m = (lo + hi) / 2;
        if (excess(m) > cash) lo = m;
        else hi = m;
      }
      delta = a.map((x, i) => (skip.has(i) ? 0 : -Math.max(0, x - w[i] * hi)));
    }
    return delta;
  };
  let delta = solve();
  for (;;) {
    // drop the smallest trade under the threshold, then recompute the rest
    let k = -1;
    for (let i = 0; i < delta.length; i++)
      if (
        Math.abs(delta[i]) >= 0.5 &&
        Math.abs(delta[i]) < minTrade &&
        (k < 0 || Math.abs(delta[i]) < Math.abs(delta[k]))
      )
        k = i;
    if (k < 0) break;
    skip.add(k);
    delta = solve();
  }
  const after = a.map((x, i) => x + delta[i]);
  const totalAfter = after.reduce((s, x) => s + x, 0) || 1;
  // current shares are shown against the pool before the operation (assets + declared free cash),
  // like myfund which counts cash in the portfolio; for "sell" the pool is the assets only
  const pool = mode === "sell" ? A : A + cash;
  const out: RebalanceRow[] = rows.map((r, i) => {
    const band = r.band ?? autoBand(r.target);
    const pct = pool ? (a[i] / pool) * 100 : 0;
    const tgt = w[i] * 100;
    return {
      tag: r.tag,
      target: tgt,
      band,
      actual: a[i],
      actualPct: pct,
      targetValue: after[i],
      delta: Math.round(delta[i] * 100) / 100,
      afterPct: (after[i] / totalAfter) * 100,
      status:
        pct < tgt - band ? "below" : pct > tgt + band ? "above" : "within",
    };
  });
  return { rows: out, base: A, cash, totalAfter };
}
