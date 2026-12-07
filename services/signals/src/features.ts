// Feature extraction for scoring: the same SQL serves the backtest (all history) and live mode (recent window).
// Everything is computed as of the trade: a market's "usual large trade" uses only the prior 7 days, and wallet age is
// measured from the first trade we ever saw for that wallet on that venue.

import type { ClickHouseClient } from "@clickhouse/client";
import type pg from "pg";
import { P90_FLOOR, type TradeFeatures, type Venue } from "./score.js";

const SOURCES: Record<Venue, string> = {
  world: `SELECT 'world' AS venue, id AS trade_id, market_id, taker AS wallet, toString(outcome_side) AS direction,
                 toString(outcome_label) AS label, toFloat64(price) AS price, toFloat64(notional_usd) AS usd, toDateTime(block_time) AS t
          FROM world_fills FINAL WHERE side = 'BUY' AND reverted = 0 AND outcome_side IN ('YES', 'NO')`,
  polymarket: `SELECT 'polymarket' AS venue, id AS trade_id, market_id, wallet, toString(outcome_side) AS direction,
                      toString(outcome) AS label, price, notional_usd AS usd, block_time AS t
               FROM poly_trades FINAL WHERE side = 'BUY' AND outcome_side IN ('YES', 'NO')`,
};

/** Minimum trade size worth scoring at all. */
export const MIN_USD: Record<Venue, number> = { world: 20, polymarket: 100 };

/**
 * When "first seen on this venue" starts meaning "new wallet": 7 days after our data starts, and only once the venue's
 * history backfill is complete (until then, an old wallet whose past trades aren't downloaded yet would look new).
 * Returns a far-future time while that's not yet true, which makes every venue age "unknown".
 */
export async function freshStart(ch: ClickHouseClient, db: pg.Pool, venue: Venue): Promise<number> {
  if (venue === "polymarket") {
    const { rows } = await db.query<{ n: string }>("SELECT count(*) AS n FROM poly_history_progress WHERE NOT done");
    if (Number(rows[0]?.n ?? 0) > 0) return 4_102_444_800;   // 2100-01-01
  }
  return dataStart(ch, venue);
}

/** First trade time we have per venue: wallets first seen within 7 days of it get "age unknown" (we started late). */
export async function dataStart(ch: ClickHouseClient, venue: Venue): Promise<number> {
  // no FINAL: the earliest timestamp doesn't need deduplication, and FINAL over all of Polymarket is slow
  const table = venue === "world" ? "world_fills" : "poly_trades";
  const rs = await ch.query({ query: `SELECT toUnixTimestamp(min(block_time)) AS s FROM ${table}`, format: "JSONEachRow" });
  return Number(((await rs.json()) as Array<{ s: string }>)[0]?.s ?? 0);
}

interface Row {
  venue: Venue; trade_id: string; market_id: string; wallet: string; direction: "YES" | "NO"; label: string;
  price: number; usd: number; t: number; p90: number | null; first_seen: number | null;
  category: string; resolved_outcome: string; ends_at: number;
}

/**
 * Candidate trades in [from, to): big for their market or from a wallet new in the last 7 days.
 * (Without one of those, the score can't get near a threshold, so the rest is skipped.)
 * bucket/buckets split markets so very long histories fit the server's memory cap.
 */
/**
 * includeCrypto: crypto price markets (World up/down, Polymarket price ladders) are excluded by default. The 2026-12-06
 * backtest showed the insider-style score adds nothing there (no one knows the next 5 minutes of BTC); they belong to
 * the fast-reaction model instead.
 */
export async function candidates(ch: ClickHouseClient, venue: Venue, from: number, to: number, bucket = 0, buckets = 1, includeCrypto = false): Promise<Row[]> {
  const rs = await ch.query({
    query: `
      WITH src AS (
        SELECT * FROM (${buckets > 1 ? SOURCES[venue].replace(" FINAL", "") : SOURCES[venue]})   -- backtest slices skip FINAL (rare duplicates; FINAL over all history is the memory hog)
        WHERE t >= toDateTime({from:UInt32} - 8 * 86400) AND t < toDateTime({to:UInt32}) AND cityHash64(market_id) % {n:UInt32} = {k:UInt32}
          AND ({crypto:UInt8} = 1 OR dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') != 'crypto')
      ),
      -- "usual large trade": the 90th percentile of the market's trades over the prior 7 full days. Computed per market
      -- per day and merged over the window (t-digest states), so cost scales with market-days, not trades x window.
      daily AS (SELECT market_id, toDate(t) AS d, quantileTDigestState(0.9)(usd) AS st FROM src GROUP BY market_id, d),
      p90d AS (
        SELECT market_id, d, quantileTDigestMerge(0.9)(st) OVER (PARTITION BY market_id ORDER BY d RANGE BETWEEN 7 PRECEDING AND 1 PRECEDING) AS p90
        FROM daily
      ),
      w AS (SELECT src.*, p90d.p90 AS p90 FROM src LEFT JOIN p90d ON p90d.market_id = src.market_id AND p90d.d = toDate(src.t))
      SELECT w.venue AS venue, trade_id, market_id, w.wallet AS wallet, direction, label, price, usd, toUnixTimestamp(w.t) AS ts,
             if(p90 = 0, NULL, p90) AS p90, toUnixTimestamp(fs.first_seen) AS first_seen,
             dictGet('markets_dict', 'category', tuple(market_id)) AS category,
             dictGet('markets_dict', 'resolved_outcome', tuple(market_id)) AS resolved_outcome,
             toUnixTimestamp(dictGet('markets_dict', 'ends_at', tuple(market_id))) AS ends_at
      FROM w LEFT JOIN (SELECT venue, wallet, min(first_seen) AS first_seen FROM wallet_first_trade
                        WHERE venue = {venue:String} AND wallet IN (SELECT wallet FROM w) GROUP BY venue, wallet) AS fs
        ON fs.venue = w.venue AND fs.wallet = w.wallet
      WHERE w.t >= toDateTime({from:UInt32}) AND usd >= {minUsd:Float64}
        AND (usd >= greatest(coalesce(p90, 0), {floor:Float64}) OR dateDiff('second', fs.first_seen, w.t) < 604800)`,
    // FINAL per partition only (rows can't duplicate across months): much faster over the full Polymarket history
    clickhouse_settings: { do_not_merge_across_partitions_select_final: 1, join_use_nulls: 1 },
    query_params: { venue, from, to, n: buckets, k: bucket, minUsd: MIN_USD[venue], floor: P90_FLOOR[venue], crypto: includeCrypto ? 1 : 0 },
    format: "JSONEachRow",
  });
  return ((await rs.json()) as Array<Row & { ts: string }>).map(({ ts, ...r }) => ({ ...r, price: Number(r.price), usd: Number(r.usd), t: Number(ts),
    p90: r.p90 == null ? null : Number(r.p90), first_seen: r.first_seen == null ? null : Number(r.first_seen), ends_at: Number(r.ends_at) }));
}

export interface Context {
  questions: Map<string, string>;
  solanaAge: Map<string, number>;   // World wallet -> first Solana tx (unix), from funding trails
  funding: Map<string, Array<{ at: number; skillPct: number }>>; // live only
  history: Map<string, { t: number[]; usd: number[] }>;          // wallet's buys (ascending), for "out of character"
  skill: Map<string, { pct: number; markets: number; edge: number }>; // live only: event-market skill
}

const HISTORY_DAYS = 30;

/** Each wallet's buys in [from - 30d, to), newest 5,000 per wallet. Heavy wallets deep in a backtest may lack history. */
async function loadHistory(ch: ClickHouseClient, venue: Venue, wallets: string[], from: number, to: number) {
  const out = new Map<string, { t: number[]; usd: number[] }>();
  for (let i = 0; i < wallets.length; i += 800) {
    // Polymarket reads the wallet-sorted copy (an index lookup instead of a full scan per chunk)
    const src = venue === "polymarket"
      ? `SELECT wallet, block_time AS t, notional_usd AS usd FROM poly_trades_by_wallet WHERE side = 'BUY' AND outcome_side IN ('YES', 'NO')`
      : SOURCES[venue];
    const rs = await ch.query({ query: `
      SELECT wallet, groupArray(5000)((toUInt32(t), usd)) AS h FROM (
        SELECT wallet, t, usd FROM (${src})
        WHERE wallet IN {w:Array(String)} AND t >= toDateTime({a:UInt32}) AND t < toDateTime({b:UInt32}) ORDER BY t DESC)
      GROUP BY wallet`,
      query_params: { w: wallets.slice(i, i + 800), a: from - HISTORY_DAYS * 86400, b: to }, format: "JSONEachRow" });
    for (const r of (await rs.json()) as Array<{ wallet: string; h: Array<[number, number]> }>) {
      const h = r.h.map(([t, u]) => [Number(t), Number(u)] as const).sort((a, b) => a[0] - b[0]);
      out.set(r.wallet, { t: h.map((x) => x[0]), usd: h.map((x) => x[1]) });
    }
  }
  return out;
}

/** Median of the wallet's last 50 buys in the 30 days before t (strictly before: the trade itself never counts). */
export function priorMedian(h: { t: number[]; usd: number[] } | undefined, t: number): { median: number | null; n: number } {
  if (!h) return { median: null, n: 0 };
  let hi = 0; while (hi < h.t.length && h.t[hi]! < t) hi++;
  let lo = hi; while (lo > 0 && h.t[lo - 1]! >= t - HISTORY_DAYS * 86400 && hi - lo < 50) lo--;
  const xs = h.usd.slice(lo, hi).sort((a, b) => a - b);
  if (!xs.length) return { median: null, n: 0 };
  const m = xs.length % 2 ? xs[(xs.length - 1) / 2]! : (xs[xs.length / 2 - 1]! + xs[xs.length / 2]!) / 2;
  return { median: m, n: xs.length };
}

export async function loadContext(db: pg.Pool, ch: ClickHouseClient, venue: Venue, rows: Row[], live: boolean): Promise<Context> {
  const markets = [...new Set(rows.map((r) => r.market_id))];
  const allWallets = [...new Set(rows.map((r) => r.wallet))];
  const ts = rows.map((r) => r.t);
  const history = rows.length ? await loadHistory(ch, venue, allWallets, Math.min(...ts), Math.max(...ts) + 1) : new Map();
  const skill = new Map<string, { pct: number; markets: number; edge: number }>();
  if (live && allWallets.length) {
    const { rows: sk } = await db.query<{ address: string; skill_pct: number; n_markets: number; edge: number }>(
      "SELECT address, skill_pct, n_markets, edge FROM wallet_scores WHERE category = 'event' AND skill_pct IS NOT NULL AND address = ANY($1)", [allWallets]);
    for (const r of sk) skill.set(r.address, { pct: Number(r.skill_pct), markets: Number(r.n_markets), edge: Number(r.edge) });
  }
  const wallets = [...new Set(rows.filter((r) => r.venue === "world").map((r) => r.wallet))];
  const questions = new Map<string, string>();
  for (let i = 0; i < markets.length; i += 5000) {
    const { rows: q } = await db.query<{ id: string; question: string }>("SELECT id, question FROM markets WHERE id = ANY($1)", [markets.slice(i, i + 5000)]);
    for (const r of q) if (r.question) questions.set(r.id, r.question);
  }
  const solanaAge = new Map<string, number>();
  const funding = new Map<string, Array<{ at: number; skillPct: number }>>();
  if (wallets.length) {
    const { rows: p } = await db.query<{ address: string; t: number }>(
      "SELECT address, extract(epoch FROM first_tx_at)::float8 AS t FROM wallet_profile WHERE first_tx_at IS NOT NULL AND address = ANY($1)", [wallets]);
    for (const r of p) solanaAge.set(r.address, Number(r.t));
    if (live) {
      const { rows: f } = await db.query<{ wallet: string; at: number; pct: number }>(
        `SELECT f.wallet, extract(epoch FROM f.block_time)::float8 AS at, max(s.skill_pct) AS pct
         FROM wallet_funding f JOIN wallet_scores s ON s.address = f.funder AND s.category IN ('fast', 'event') AND s.skill_pct IS NOT NULL
         WHERE f.wallet = ANY($1) GROUP BY 1, 2`, [wallets]);
      for (const r of f) funding.set(r.wallet, [...(funding.get(r.wallet) ?? []), { at: Number(r.at), skillPct: Number(r.pct) }]);
    }
  }
  return { questions, solanaAge, funding, history, skill };
}

export function toFeatures(r: Row, ctx: Context, venueStart: number): TradeFeatures {
  // wallet age: Solana age when the funding trail knows it, else first seen on this venue (unknown near our data start)
  const solana = ctx.solanaAge.get(r.wallet);
  const firstSeen = r.first_seen != null && r.first_seen >= venueStart + 7 * 86400 ? r.first_seen : null;
  const ageFrom = solana ?? firstSeen;
  const fund = (ctx.funding.get(r.wallet) ?? []).filter((x) => x.at <= r.t).sort((a, b) => b.at - a.at)[0];
  const base = priorMedian(ctx.history.get(r.wallet), r.t);
  const sk = ctx.skill.get(r.wallet);
  return {
    venue: r.venue, tradeId: r.trade_id, marketId: r.market_id, category: r.category || "other",
    question: ctx.questions.get(r.market_id) ?? null, wallet: r.wallet, direction: r.direction, outcomeLabel: r.label || null,
    price: r.price, usd: r.usd, firedAt: r.t, marketP90Usd: r.p90,
    walletAgeHours: ageFrom != null ? Math.max(0, (r.t - ageFrom) / 3600) : null,
    hoursToEnd: r.ends_at > 0 ? (r.ends_at - r.t) / 3600 : null,
    fundingSkillPct: fund?.skillPct ?? null, fundedMinutesBefore: fund ? (r.t - fund.at) / 60 : null,
    walletMedianUsd: base.median, walletPriorBuys: base.n,
    walletSkillPct: sk?.pct ?? null, walletSkillMarkets: sk?.markets ?? null, walletEdge: sk?.edge ?? null,
  };
}

export type { Row };
