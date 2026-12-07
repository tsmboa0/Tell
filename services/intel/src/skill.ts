// Pure scoring math (PLAN.md §12.2). Kept free of I/O so it is unit-tested directly.

/** Prior strength: how many resolved markets before a wallet's own record dominates. */
export const SHRINK_K: Record<string, number> = { event: 30, fast: 100, all: 30 };
/** Wallets need this many resolved markets in a category to get a percentile. */
export const MIN_MARKETS_FOR_PCT = 5;

export interface RawScore {
  wallet: string;
  category: string;
  n_markets: number;
  n_trades: number;
  volume: number;
  pnl: number;
  edge: number | null;    // stake-weighted (outcome - entry price)
  brier: number | null;
}

export interface Scored extends RawScore {
  roi: number | null;
  skill: number;
  skill_pct: number | null;
}

/** Bayesian shrinkage toward zero: one lucky long shot can't top the board. */
export function shrink(edge: number, n: number, k: number): number {
  return (n / (n + k)) * edge;
}

/** Percentile rank in [0, 1] among peers (ties share the lower rank). */
export function percentiles(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const denom = Math.max(1, sorted.length - 1);
  return values.map((v) => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid]! < v) lo = mid + 1; else hi = mid; }
    return sorted.length === 1 ? 1 : lo / denom;
  });
}

export function scoreAll(rows: RawScore[]): Scored[] {
  const out: Scored[] = rows.map((r) => ({
    ...r,
    roi: r.volume > 0 ? r.pnl / r.volume : null,
    skill: r.edge == null ? 0 : shrink(r.edge, r.n_markets, SHRINK_K[r.category] ?? SHRINK_K.all!),
    skill_pct: null,
  }));
  const byCat = new Map<string, Scored[]>();
  for (const s of out) if (s.n_markets >= MIN_MARKETS_FOR_PCT) byCat.set(s.category, [...(byCat.get(s.category) ?? []), s]);
  for (const group of byCat.values()) {
    const pct = percentiles(group.map((g) => g.skill));
    group.forEach((g, i) => { g.skill_pct = pct[i]!; });
  }
  return out;
}

export interface Exposure { wallet: string; side: "YES" | "NO"; qty: number }

/**
 * Smart-money lean: skill-weighted share of skilled wallets' exposure that sits on YES.
 * Returns null when no skilled wallet holds a position.
 */
export function leanYes(exposures: Exposure[], skillOf: (w: string) => number): number | null {
  let yes = 0, total = 0;
  for (const e of exposures) {
    const w = Math.max(0, skillOf(e.wallet));
    if (w <= 0 || e.qty <= 0) continue;
    total += w * e.qty;
    if (e.side === "YES") yes += w * e.qty;
  }
  return total > 0 ? yes / total : null;
}
