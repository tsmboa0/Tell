// Backtest: replay history with as-of features, record every signal the engine would have fired, grade it against the
// real outcome, and compare with the baseline (all buys in the same markets). A signal only adds information if its
// edge (win rate minus average price paid) beats the baseline's.
//
// Left out on purpose (would leak the future): current skill scores and funding-trail skill. Those run live only.

import { createHash } from "node:crypto";
import type { ClickHouseClient } from "@clickhouse/client";
import type pg from "pg";
import { candidates, freshStart, loadContext, MIN_USD, toFeatures } from "./features.js";
import { isFreshLargeBet, scoreTrade, type Venue } from "./score.js";

const SCORE_FLOOR = 35;   // record candidates from here up, so score bands can be compared

/** Retry a step through transient ClickHouse errors (memory pressure, timeouts, restarts) so an overnight run survives. */
async function retry<T>(what: string, fn: () => Promise<T>, log: (s: string) => void): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await fn(); }
    catch (e) {
      const err = e as { code?: string; type?: string; message?: string; name?: string };
      const transient = ["241", "252", "159", "209", "210", "202"].includes(String(err.code ?? "")) || err.name === "TypeError"
        || /MEMORY_LIMIT_EXCEEDED|TOO_MANY_PARTS|TIMEOUT|ECONNREFUSED|ECONNRESET|socket hang up/i.test(`${err.type ?? ""} ${err.message ?? ""}`);
      if (!transient || attempt >= 20) throw e;
      const wait = Math.min(120_000, 5000 * attempt);
      log(`backtest: ${what} failed (${(err.message ?? "").slice(0, 80)}); retry ${attempt} in ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/**
 * part = [i, n] runs only buckets where bucket % n == i (parallel workers on one run id); runId lets them share it.
 */
export async function runBacktest(ch: ClickHouseClient, db: pg.Pool, venues: Venue[], buckets: number, log: (s: string) => void, includeCrypto = false,
  opts: { runId?: string; part?: [number, number] } = {}): Promise<string> {
  const runId = opts.runId ?? `bt-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  const [pi, pn] = opts.part ?? [0, 1];
  await ch.command({ query: "SYSTEM RELOAD DICTIONARY markets_dict" });
  for (const venue of venues) {
    const start = await freshStart(ch, db, venue);
    if (!start) { log(`backtest: no ${venue} data`); continue; }
    let recorded = 0;
    for (let k = 0; k < buckets; k++) {
      if (k % pn !== pi) continue;
      const rows = await retry(`bucket ${k + 1} candidates`, () => candidates(ch, venue, start, Math.floor(Date.now() / 1000), k, buckets, includeCrypto), log);
      const ctx = await retry(`bucket ${k + 1} context`, () => loadContext(db, ch, venue, rows, false), log);
      const out: object[] = [];
      for (const r of rows) {
        const f = toFeatures(r, ctx, start);
        const s = scoreTrade(f);
        const resolved = r.resolved_outcome === "YES" || r.resolved_outcome === "NO" ? 1 : 0;
        const won = resolved ? (r.resolved_outcome === r.direction ? 1 : 0) : null;
        const base = { run_id: runId, venue, trade_id: r.trade_id, fired_at: r.t, market_id: r.market_id, category: f.category,
          wallet: r.wallet, direction: r.direction, price: r.price, notional_usd: r.usd, resolved, won,
          reasons: JSON.stringify(Object.fromEntries(s.reasons.map((x) => [x.key, x.points]))) };
        if (s.score >= SCORE_FLOOR) out.push({ ...base, type: "unusual_flow", score: s.score });
        if (isFreshLargeBet(f)) out.push({ ...base, type: "fresh_wallet_large_bet", score: s.score });
      }
      if (out.length) await retry(`bucket ${k + 1} insert`, () => ch.insert({ table: "signal_backtest", values: out, format: "JSONEachRow" }), log);
      recorded += out.length;
      log(`backtest: ${venue} bucket ${k + 1}/${buckets}: ${rows.length.toLocaleString()} candidates, ${out.length.toLocaleString()} signals`);
    }
    log(`backtest: ${venue} done, ${recorded.toLocaleString()} signals recorded`);
  }
  return runId;
}

/** Summary table: by venue, type and score band, against the baseline of all buys >= the venue minimum. */
export async function summary(ch: ClickHouseClient, runId: string): Promise<string> {
  const q = async (query: string) => (await (await ch.query({ query, query_params: { run: runId }, format: "JSONEachRow" })).json()) as Array<Record<string, string | number>>;
  const signals = await q(`
    SELECT venue, type, if(category = 'crypto', 'crypto', 'events') AS markets,
           multiIf(type != 'unusual_flow', 'all', score >= 70, '70+', score >= 60, '60-69', score >= 50, '50-59', score >= 45, '45-49', '35-44') AS band,
           count() AS signals, countIf(resolved = 1) AS graded,
           round(avgIf(won, resolved = 1), 3) AS win_rate, round(avgIf(price, resolved = 1), 3) AS avg_price,
           round(avgIf(won, resolved = 1) - avgIf(price, resolved = 1), 3) AS edge,
           round(sumIf(notional_usd * (won / price - 1), resolved = 1) / nullIf(sumIf(notional_usd, resolved = 1), 0), 3) AS roi_per_dollar
    FROM signal_backtest WHERE run_id = {run:String}
    GROUP BY venue, type, markets, band ORDER BY venue, type, markets, band DESC`);
  const fmt = (rows: Array<Record<string, string | number>>) => {
    if (!rows.length) return "(none)";
    const cols = Object.keys(rows[0]!);
    const w = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c] ?? "").length)));
    return [cols.map((c, i) => c.padEnd(w[i]!)).join("  "), ...rows.map((r) => cols.map((c, i) => String(r[c] ?? "").padEnd(w[i]!)).join("  "))].join("\n");
  };
  return `signals (run ${runId}):\n${fmt(signals)}`;
}

/** Baseline: every resolved buy above the venue minimum, same grading. */
export async function baseline(ch: ClickHouseClient): Promise<string> {
  const rows: string[] = [];
  for (const [venue, table, wallet] of [["world", "world_fills", "taker"], ["polymarket", "poly_trades", "wallet"]] as const) {
    void wallet;
    const extra = venue === "world" ? "AND reverted = 0" : "";
    const rs = await ch.query({ query: `
      SELECT count() AS buys, round(avg(won), 3) AS win_rate, round(avg(p), 3) AS avg_price, round(avg(won) - avg(p), 3) AS edge
      FROM (SELECT toFloat64(price) AS p,
                   toUInt8(dictGet('markets_dict', 'resolved_outcome', tuple(market_id)) = toString(outcome_side)) AS won
            FROM ${table} FINAL
            WHERE side = 'BUY' AND outcome_side IN ('YES', 'NO') ${extra} AND toFloat64(notional_usd) >= ${MIN_USD[venue]}
              AND dictGet('markets_dict', 'resolved_outcome', tuple(market_id)) IN ('YES', 'NO'))`, format: "JSONEachRow" });
    const r = ((await rs.json()) as Array<Record<string, string>>)[0]!;
    rows.push(`${venue.padEnd(11)} buys=${r.buys}  win_rate=${r.win_rate}  avg_price=${r.avg_price}  edge=${r.edge}`);
  }
  return `baseline (all resolved buys >= venue minimum):\n${rows.join("\n")}`;
}

export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
