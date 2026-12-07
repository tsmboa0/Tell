// Shared SQL fragments: one trade shape for both venues, so every endpoint treats World and Polymarket the same way.
// Columns: venue, id, market_id, wallet, side (BUY/SELL), outcome_side (YES/NO/OTHER), outcome, price, implied_yes,
// usd, qty, t (DateTime64), tx

export const WORLD_TRADES = `
  SELECT 'world' AS venue, id, market_id, taker AS wallet, toString(side) AS side, toString(outcome_side) AS outcome_side,
         toString(outcome_label) AS outcome, toFloat64(price) AS price, toFloat64(implied_yes) AS implied_yes,
         toFloat64(notional_usd) AS usd, toFloat64(qty) AS qty, block_time AS t, signature AS tx
  FROM world_fills FINAL WHERE reverted = 0`;

export const POLY_TRADES = `
  SELECT 'polymarket' AS venue, id, market_id, wallet, toString(side) AS side, toString(outcome_side) AS outcome_side,
         toString(outcome) AS outcome, price, implied_yes, notional_usd AS usd, size AS qty, toDateTime64(block_time, 3) AS t, tx_hash AS tx
  FROM poly_trades FINAL WHERE 1`;

export type Venue = "world" | "polymarket";

/**
 * Trades source for one venue or both. `where` is appended inside each branch (so sort-key filters reach the tables).
 * final=false skips FINAL deduplication: use it for scans that can't use the sort key (e.g. by wallet), where FINAL
 * would hold every partition in memory. Rare duplicates (merged away in the background) are acceptable there.
 */
export function trades(venue: Venue | "all", where = "", final = true): string {
  const w = where ? ` AND ${where}` : "";
  const wt = final ? WORLD_TRADES : WORLD_TRADES.replace(" FINAL", "");
  const pt = final ? POLY_TRADES : POLY_TRADES.replace(" FINAL", "");
  if (venue === "world") return `(${wt}${w})`;
  if (venue === "polymarket") return `(${pt}${w})`;
  return `(${wt}${w} UNION ALL ${pt}${w})`;
}

/** One wallet's trades. Polymarket reads the wallet-sorted copy (poly_trades_by_wallet), so this is an index lookup. */
export function walletTrades(venue: Venue, where = ""): string {
  const w = where ? ` AND ${where}` : "";
  if (venue === "world") return `(${WORLD_TRADES.replace(" FINAL", "")} AND taker = {w:String}${w})`;
  return `(SELECT 'polymarket' AS venue, id, market_id, wallet, toString(side) AS side, toString(outcome_side) AS outcome_side,
           toString(outcome) AS outcome, price, implied_yes, notional_usd AS usd, size AS qty, toDateTime64(block_time, 3) AS t, tx_hash AS tx
    FROM poly_trades_by_wallet FINAL WHERE wallet = {w:String}${w})`;
}

export const venueOf = (marketId: string): Venue => (marketId.startsWith("pm:") ? "polymarket" : "world");

/** Short, safe-ish validation of ids taken from URLs. */
export const isId = (s: string) => /^[A-Za-z0-9:_\-.]{3,140}$/.test(s);
export const isAddress = (s: string) => /^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(s);
