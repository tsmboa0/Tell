// Polymarket intel: skill -> smart-money lean. Polymarket has ~72M trades and ~1.3M wallets, so unlike World
// (rebuilt every few minutes in jobs.ts) this runs every few hours, and is built for a small memory AND disk budget
// on a shared server:
//   - trades are read from poly_trades_by_wallet (sorted by wallet) in 256 wallet-prefix chunks
//   - per chunk: resolved positions are aggregated on the fly straight into per-wallet skill totals (poly_skill_raw);
//     only OPEN positions are stored (poly_open_positions), because lean needs them
//   - skill (shrunk edge) and percentiles are computed inside ClickHouse (percent_rank, ties share the lower rank,
//     same as skill.ts percentiles); Node only copies the results to Postgres in batches
//   - lean is aggregated inside ClickHouse against skilled_wallets_poly; only per-market totals reach Node
import type { ClickHouseClient } from "@clickhouse/client";
import type { Ctx, LeanRow } from "./jobs.js";
import { MIN_MARKETS_FOR_PCT, SHRINK_K } from "./skill.js";

const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
const SETTINGS = { optimize_aggregation_in_order: 1, max_threads: 2, max_bytes_before_external_group_by: "200000000",
  max_bytes_before_external_sort: "200000000", max_block_size: "16384" } as const;

async function rows<T>(ch: ClickHouseClient, query: string, params: Record<string, unknown> = {}): Promise<T[]> {
  const rs = await ch.query({ query, query_params: params, format: "JSONEachRow", clickhouse_settings: SETTINGS });
  return (await rs.json()) as T[];
}
const run = (ch: ClickHouseClient, query: string, params: Record<string, unknown> = {}) => ch.command({ query, query_params: params, clickhouse_settings: SETTINGS });

const HEX = "0123456789abcdef";
/** Wallet-prefix ranges [lo, hi): 16 ("0x0".."0xf") or 256 ("0x00".."0xff"); Polymarket wallets are lowercase hex. */
function ranges(depth: 1 | 2): Array<[string, string]> {
  const ps = depth === 1 ? [...HEX].map((a) => `0x${a}`) : [...HEX].flatMap((a) => [...HEX].map((b) => `0x${a}${b}`));
  return ps.map((lo, i) => [lo, ps[i + 1] ?? "0y"]);
}

/** Positions per wallet x market x side for one wallet range (a subquery; never stored in full). */
const POSITIONS = `
  SELECT f.wallet AS wallet, f.market_id AS market_id, f.outcome_side AS oside,
         dictGetOrDefault('markets_dict', 'category', tuple(f.market_id), 'other') AS cat,
         if(cat = 'crypto' AND dictGetOrDefault('markets_dict', 'series', tuple(f.market_id), '') LIKE '%up-or-down%', 'fast', 'event') AS seg,
         sumIf(f.size, f.side = 'BUY') AS bq, sumIf(f.size, f.side = 'SELL') AS sq, bq - sq AS nq,
         sumIf(f.size * f.price, f.side = 'BUY') AS bc, sumIf(f.notional_usd, f.side = 'BUY') AS bp, sumIf(f.notional_usd, f.side = 'SELL') AS sr,
         if(bq > 0, bc / bq, 0) AS ep, min(f.block_time) AS t0, max(f.block_time) AS t1, toUInt32(count()) AS n,
         toUInt8(dictGetOrDefault('markets_dict', 'status', tuple(f.market_id), '') = 'resolved') AS res,
         if(res = 1, toNullable(toUInt8(dictGetOrDefault('markets_dict', 'resolved_outcome', tuple(f.market_id), '') = toString(oside))), NULL) AS won
  FROM poly_trades_by_wallet AS f FINAL
  WHERE f.wallet >= {lo:String} AND f.wallet < {hi:String} AND f.outcome_side IN ('YES', 'NO')
  GROUP BY f.wallet, f.market_id, f.outcome_side`;

/** 1. Skill totals per wallet and key (resolved positions) + the open positions, chunk by chunk. */
export async function buildPolyInputs(ctx: Ctx): Promise<{ open: number; raw: number }> {
  const t0 = Date.now();
  // last YES price of every unresolved market, once per run (settles open positions at the current price)
  await run(ctx.ch, "TRUNCATE TABLE poly_last_price");
  await run(ctx.ch, `INSERT INTO poly_last_price SELECT market_id, argMax(implied_yes, block_time) FROM poly_trades
    WHERE dictGetOrDefault('markets_dict', 'status', tuple(market_id), '') != 'resolved' GROUP BY market_id`);
  await run(ctx.ch, "TRUNCATE TABLE poly_open_positions");
  await run(ctx.ch, "TRUNCATE TABLE poly_skill_raw");
  const rs = ranges(2).slice(0, Number(process.env.POLY_CHUNK_LIMIT || 256));   // limit: for test runs
  for (let i = 0; i < rs.length; i++) {
    const [lo, hi] = rs[i]!;
    // open positions, settled at the current price (lean and wallet pages)
    await run(ctx.ch, `
      INSERT INTO poly_open_positions
        (wallet, market_id, outcome_mint, outcome_side, category, segment, buys_qty, sells_qty, net_qty, buy_cost, buy_paid,
         sell_received, fees, entry_price, first_entry, last_trade, n_trades, resolved, won, settle_value, pnl)
      SELECT p.wallet, p.market_id, '', p.oside, p.cat, p.seg, p.bq, p.sq, p.nq, p.bc, p.bp, p.sr, 0, p.ep, p.t0, p.t1, p.n, 0, NULL,
             p.nq * if(p.oside = 'YES', l.p, 1 - l.p) AS sv, sv + p.sr - p.bp
      FROM (${POSITIONS}) AS p
      LEFT JOIN (SELECT market_id, p_yes AS p FROM poly_last_price) AS l ON l.market_id = p.market_id
      WHERE p.res = 0 AND p.nq > 1`, { lo, hi });
    // skill totals over complete resolved positions (a wallet can't sell more than we saw it buy)
    await run(ctx.ch, `
      INSERT INTO poly_skill_raw
      SELECT wallet, multiIf(grouping(seg) = 0, seg, grouping(cat) = 0, concat('cat:', cat), 'all') AS key,
             uniqExact(market_id) AS n_markets, sum(n) AS n_trades, sum(bp) AS volume, sum(if(won = 1, greatest(nq, 0), 0) + sr - bp) AS pnl,
             sumIf(bc * (won - ep), bq > 0) / nullIf(sumIf(bc, bq > 0), 0) AS edge, avgIf(pow(ep - won, 2), bq > 0) AS brier
      FROM (${POSITIONS}) WHERE res = 1 AND bq > 0 AND sq <= bq * 1.0001
      GROUP BY GROUPING SETS ((wallet, seg), (wallet, cat), (wallet))
      HAVING n_markets >= ${MIN_MARKETS_FOR_PCT}`, { lo, hi });
    if ((i + 1) % 32 === 0) log(`poly intel: ${i + 1}/${rs.length} wallet chunks`);
  }
  const [c] = await rows<{ open: string; raw: string }>(ctx.ch, "SELECT (SELECT count() FROM poly_open_positions) AS open, (SELECT count() FROM poly_skill_raw) AS raw");
  log(`poly intel: inputs built in ${((Date.now() - t0) / 1000).toFixed(0)}s: ${Number(c!.open).toLocaleString()} open positions, ${Number(c!.raw).toLocaleString()} wallet x key totals`);
  return { open: Number(c!.open), raw: Number(c!.raw) };
}

/** 2. Skill and percentiles in ClickHouse, copied to wallet_scores; top-quartile segment scores to skilled_wallets_poly. */
export async function computePolySkill(ctx: Ctx): Promise<{ wallets: number; scored: number }> {
  const t0 = Date.now();
  await run(ctx.ch, "TRUNCATE TABLE poly_skill_scored");
  await run(ctx.ch, `
    INSERT INTO poly_skill_scored
    SELECT wallet, key, n_markets, n_trades, volume, pnl, if(volume > 0, pnl / volume, NULL) AS roi, edge, brier,
           if(edge IS NULL, 0, n_markets / (n_markets + multiIf(key = 'fast', {kf:Float64}, key = 'event', {ke:Float64}, {ka:Float64})) * edge) AS skill,
           percent_rank() OVER (PARTITION BY key ORDER BY skill) AS skill_pct
    FROM poly_skill_raw`, { kf: SHRINK_K.fast, ke: SHRINK_K.event, ka: SHRINK_K.all });
  await run(ctx.ch, "TRUNCATE TABLE skilled_wallets_poly");
  await run(ctx.ch, "INSERT INTO skilled_wallets_poly SELECT wallet, key, skill, skill_pct FROM poly_skill_scored WHERE key IN ('event', 'fast') AND skill_pct >= 0.75 AND skill > 0");
  let n = 0;
  for (const [lo, hi] of ranges(1)) {
    const part = await rows<{ wallet: string; key: string; n_markets: number; n_trades: string; volume: number; pnl: number; roi: number | null; edge: number | null; brier: number | null; skill: number; skill_pct: number }>(
      ctx.ch, "SELECT * FROM poly_skill_scored WHERE wallet >= {lo:String} AND wallet < {hi:String}", { lo, hi });
    for (let i = 0; i < part.length; i += 5000) {
      const b = part.slice(i, i + 5000);
      await ctx.pg.query(
        `INSERT INTO wallet_scores (address, category, n_markets, n_trades, volume_usd, pnl_usd, roi, edge, skill, skill_pct, calibration_brier, updated_at)
         SELECT *, now() FROM unnest($1::text[], $2::text[], $3::int[], $4::int[], $5::numeric[], $6::numeric[], $7::real[], $8::real[], $9::real[], $10::real[], $11::real[])
         ON CONFLICT (address, category) DO UPDATE SET n_markets = EXCLUDED.n_markets, n_trades = EXCLUDED.n_trades, volume_usd = EXCLUDED.volume_usd,
           pnl_usd = EXCLUDED.pnl_usd, roi = EXCLUDED.roi, edge = EXCLUDED.edge, skill = EXCLUDED.skill, skill_pct = EXCLUDED.skill_pct,
           calibration_brier = EXCLUDED.calibration_brier, updated_at = now()`,
        [b.map((s) => s.wallet), b.map((s) => s.key), b.map((s) => Number(s.n_markets)), b.map((s) => Math.min(2_000_000_000, Number(s.n_trades))), b.map((s) => s.volume),
         b.map((s) => s.pnl), b.map((s) => s.roi), b.map((s) => s.edge), b.map((s) => s.skill), b.map((s) => s.skill_pct), b.map((s) => s.brier)]);
    }
    n += part.length;
  }
  const [w] = await rows<{ w: string; s: string }>(ctx.ch, "SELECT uniqExact(wallet) AS w, (SELECT count() FROM skilled_wallets_poly) AS s FROM poly_skill_scored");
  log(`poly intel: ${n.toLocaleString()} scores written in ${((Date.now() - t0) / 1000).toFixed(0)}s; ${Number(w!.s).toLocaleString()} skilled (top 25%) segment scores`);
  return { wallets: Number(w!.w), scored: n };
}

/** 3. Smart-money lean on open Polymarket markets (same measure as jobs.ts computeLean: share of position value on YES). */
export async function computePolyLean(ctx: Ctx, topPct = 0.9): Promise<LeanRow[]> {
  const agg = await rows<{ market_id: string; segment: string; sy: number; sn: number; cy: number; cn: number; nsk: string; price: number | null }>(ctx.ch, `
    SELECT p.market_id AS market_id, any(p.segment) AS segment,
           sumIf(p.settle_value, p.outcome_side = 'YES' AND ifNull(s.wallet, '') != '') AS sy, sumIf(p.settle_value, p.outcome_side = 'NO' AND ifNull(s.wallet, '') != '') AS sn,
           sumIf(p.settle_value, p.outcome_side = 'YES' AND ifNull(s.wallet, '') = '') AS cy, sumIf(p.settle_value, p.outcome_side = 'NO' AND ifNull(s.wallet, '') = '') AS cn,
           uniqExactIf(p.wallet, ifNull(s.wallet, '') != '') AS nsk, any(l.p_yes) AS price
    FROM poly_open_positions AS p
    LEFT JOIN (SELECT wallet, segment FROM skilled_wallets_poly WHERE skill_pct >= {top:Float64}) AS s ON s.wallet = p.wallet AND s.segment = p.segment
    LEFT JOIN poly_last_price AS l ON l.market_id = p.market_id
    GROUP BY p.market_id HAVING sy + sn > 0`, { top: topPct });
  return agg.map((a): LeanRow => {
    const lean = a.sy / (a.sy + a.sn); const crowd = a.cy + a.cn > 0 ? a.cy / (a.cy + a.cn) : null;
    const price = a.price == null || !Number.isFinite(Number(a.price)) ? null : Number(a.price);
    return [a.market_id, a.segment, crowd, lean, crowd == null ? null : lean - crowd, Number(a.nsk), a.sy + a.sn, price];
  });
}
