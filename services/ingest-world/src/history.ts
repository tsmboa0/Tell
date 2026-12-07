// Full-history ingestion, in two cheap steps:
//   1. list:    page getSignaturesForAddress back to the program's first transaction (about 1 credit per 1,000)
//   2. process: fetch each transaction once, OLDEST FIRST, so market creations are seen before their trades
//               and market ids come from the chain (no per-mint lookups: historical mints are all closed).

import { config } from "./config.js";
import type { Pipeline } from "./pipeline.js";
import type { Rpc } from "./rpc.js";
import { getCursor, insertRows, setCursor, type Stores } from "./store.js";

type SigInfo = { signature: string; slot: number; blockTime: number | null; err: unknown };

export async function listHistory(rpc: Rpc, stores: Stores, log: (s: string) => void): Promise<void> {
  let before = (await getCursor(stores.ch, "world:list_oldest")) ?? undefined;
  let listed = 0;
  for (;;) {
    const opts: Record<string, unknown> = { limit: 1000 };
    if (before) opts.before = before;
    const sigs = await rpc.call<SigInfo[]>("getSignaturesForAddress", [config.worldProgram, opts]);
    if (!sigs.length) break;
    await insertRows(stores.ch, "world_signatures", sigs.map((s) => ({
      signature: s.signature, slot: s.slot, block_time: s.blockTime ?? 0, failed: s.err ? 1 : 0,
    })));
    before = sigs[sigs.length - 1]!.signature;
    await setCursor(stores.ch, "world:list_oldest", before);
    listed += sigs.length;
    if (listed % 50_000 < 1000) {
      const t = sigs[sigs.length - 1]!.blockTime;
      log(`list: ${listed.toLocaleString()} signatures, back to ${t ? new Date(t * 1000).toISOString().slice(0, 16) : "?"} (credits ${rpc.totalCredits})`);
    }
    if (sigs.length < 1000) break;
  }
  log(`list: done, ${listed.toLocaleString()} new signatures listed (credits ${rpc.totalCredits})`);
}

/** Summary of what the full fetch would cost: one getTransaction credit per successful transaction not yet ingested. */
export async function historyEstimate(stores: Stores): Promise<string> {
  const rs = await stores.ch.query({
    query: `
      WITH (SELECT min(slot) FROM world_fills) AS ingested_from
      SELECT
        min(block_time) AS first_tx, max(block_time) AS last_tx,
        count() AS total_sigs, countIf(failed = 1) AS failed_sigs,
        countIf(failed = 0 AND (ingested_from = 0 OR slot < ingested_from)) AS to_fetch_sigs
      FROM world_signatures FINAL`,
    format: "JSONEachRow",
  });
  const r = ((await rs.json()) as Array<Record<string, string | number>>)[0]!;
  const perDay = await stores.ch.query({
    query: `SELECT toDate(block_time) d, countIf(failed = 0) n FROM world_signatures FINAL GROUP BY d ORDER BY d`,
    format: "JSONEachRow",
  });
  const days = (await perDay.json()) as Array<{ d: string; n: string }>;
  const hours = Number(r.to_fetch_sigs) / (config.maxRps * 0.9) / 3600;
  return [
    `history: ${Number(r.total_sigs).toLocaleString()} signatures from ${r.first_tx} to ${r.last_tx} (${Number(r.failed_sigs).toLocaleString()} failed, skipped)`,
    `history: ${Number(r.to_fetch_sigs).toLocaleString()} transactions to fetch ≈ ${Number(r.to_fetch_sigs).toLocaleString()} credits, about ${hours.toFixed(1)} h at ${config.maxRps} req/s`,
    `history: per day ${days.map((x) => `${x.d.slice(5)}:${Math.round(Number(x.n) / 1000)}k`).join(" ")}`,
  ].join("\n");
}

/**
 * Fetch and process listed signatures oldest-first, in ordered batches, for one named segment:
 *   recent: from N days ago up to where the earlier backfill/live data begins
 *   older:  from the program's first transaction up to where "recent" starts
 * A segment's start, stop and progress are saved in ingest_cursors the first time it runs and reused on every
 * restart, so an interrupted run resumes exactly where it stopped and segments never overlap or leave gaps.
 */
export interface HistoryOptions {
  segment: "recent" | "older";
  days?: number;           // recent: how far back to start (first run only)
  creditCap?: number;      // stop once this run has used this many credits
  rpc?: Rpc;               // needed for the credit cap
  batchSize?: number;
}

async function scalar(stores: Stores, query: string, params: Record<string, unknown> = {}): Promise<number> {
  const r = await stores.ch.query({ query, query_params: params, format: "JSONEachRow" });
  const row = ((await r.json()) as Array<{ s: string | number | null }>)[0];
  return Number(row?.s ?? 0);
}

export async function processHistory(stores: Stores, pipeline: Pipeline, log: (s: string) => void, opts: HistoryOptions): Promise<void> {
  const batchSize = opts.batchSize ?? 400;
  const key = (k: string) => `world:history:${opts.segment}:${k}`;
  let startSlot = Number((await getCursor(stores.ch, key("start"))) ?? NaN);
  let stopAt = Number((await getCursor(stores.ch, key("stop"))) ?? NaN);

  if (Number.isNaN(startSlot) || Number.isNaN(stopAt)) {
    if (opts.segment === "recent") {
      if (!opts.days) throw new Error("the recent segment needs --days on its first run");
      const since = Math.floor(Date.now() / 1000 - opts.days * 86400);
      startSlot = Math.max(0, (await scalar(stores, "SELECT min(slot) AS s FROM world_signatures WHERE block_time >= toDateTime({t:UInt32})", { t: since })) - 1);
      stopAt = (await scalar(stores, "SELECT min(slot) AS s FROM world_fills")) || Number.MAX_SAFE_INTEGER;
    } else {
      const recentStart = Number((await getCursor(stores.ch, "world:history:recent:start")) ?? NaN);
      if (Number.isNaN(recentStart)) throw new Error("run the recent segment first; the older segment stops where it starts");
      startSlot = 0;
      stopAt = recentStart + 1; // the recent segment covers slots > recentStart
    }
    await setCursor(stores.ch, key("start"), String(startSlot));
    await setCursor(stores.ch, key("stop"), String(stopAt));
  }
  const fromSlot = Number((await getCursor(stores.ch, key("slot"))) ?? startSlot);
  const total = await scalar(stores, "SELECT count() AS s FROM world_signatures FINAL WHERE failed = 0 AND slot > {a:UInt64} AND slot < {b:UInt64}", { a: startSlot, b: stopAt });
  const left = await scalar(stores, "SELECT count() AS s FROM world_signatures FINAL WHERE failed = 0 AND slot > {a:UInt64} AND slot < {b:UInt64}", { a: fromSlot, b: stopAt });
  log(`history[${opts.segment}]: slots ${startSlot.toLocaleString()}–${stopAt.toLocaleString()}, ${left.toLocaleString()} of ${total.toLocaleString()} transactions left`);
  const creditsAtStart = opts.rpc?.totalCredits ?? 0;
  let cursor = fromSlot;
  let done = 0;
  const started = Date.now();
  for (;;) {
    const rs = await stores.ch.query({
      query: `SELECT signature, slot FROM world_signatures FINAL
              WHERE failed = 0 AND slot > {cursor:UInt64} AND slot < {stop:UInt64}
              ORDER BY slot, signature LIMIT {n:UInt32}`,
      query_params: { cursor, stop: stopAt, n: batchSize }, format: "JSONEachRow",
    });
    const rows = (await rs.json()) as Array<{ signature: string; slot: string }>;
    if (!rows.length) break;
    // Never split a slot across batches, so the cursor stays exact.
    const lastSlot = Number(rows[rows.length - 1]!.slot);
    const batch = rows.length === batchSize ? rows.filter((r) => Number(r.slot) < lastSlot) : rows;
    const use = batch.length ? batch : rows;
    await pipeline.processOrdered(use.map((r) => r.signature));
    cursor = Number(use[use.length - 1]!.slot);
    await setCursor(stores.ch, key("slot"), String(cursor));
    done += use.length;
    if (opts.creditCap && opts.rpc && opts.rpc.totalCredits - creditsAtStart >= opts.creditCap) {
      log(`history: credit cap of ${opts.creditCap.toLocaleString()} reached; stopping (resume later from slot ${cursor.toLocaleString()})`);
      break;
    }
    if (done % 10_000 < use.length) {
      const rate = done / ((Date.now() - started) / 1000);
      const remaining = left - done;
      log(`history[${opts.segment}]: ${done.toLocaleString()} processed (${rate.toFixed(1)}/s), ${remaining.toLocaleString()} left, ~${(remaining / Math.max(rate, 0.1) / 3600).toFixed(1)}h to go`);
    }
  }
  await pipeline.flush();
  log(`history: done, ${done.toLocaleString()} transactions processed`);
}
