// Entry point.
//   live:                 WebSocket + sweep every 30s, runs until stopped
//   backfill --hours N:   walk back N hours, then exit (resumable)

import { config } from "./config.js";
import { Pipeline } from "./pipeline.js";
import { Registry } from "./registry.js";
import { Funding } from "./funding.js";
import { historyEstimate, listHistory, processHistory } from "./history.js";
import { discoverUnknownMarkets, reconcile } from "./reconcile.js";
import { Rpc } from "./rpc.js";
import { backfill, startLive, sweepOnce } from "./sources.js";
import { insertRows, openStores } from "./store.js";

const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);

async function main() {
  const [mode = "live", ...rest] = process.argv.slice(2);
  const rpc = new Rpc(config.rpcUrl, config.maxRps);
  const stores = openStores();
  const registry = new Registry(rpc, stores.pg, mode !== "history");
  await registry.warm();
  const pipeline = new Pipeline(rpc, stores, registry);
  const started = Date.now();

  // Credit meter: persist usage every minute and project the monthly burn.
  const meter = setInterval(async () => {
    const rows = rpc.drainUsage();
    const ts = new Date().toISOString().slice(0, 19).replace("T", " ");
    await insertRows(stores.ch, "rpc_usage", rows.map((r) => ({ ts, ...r }))).catch(() => {});
    await pipeline.flush().catch((e) => log(`flush failed: ${(e as Error).message}`));
    const s = pipeline.stats;
    const base = `stats fetched=${s.fetched} trades=${s.trades} fills=${s.fills} events=${s.events} newMints=${s.newMints} errors=${s.errors} backlog=${pipeline.backlog}`;
    if (mode === "live") {
      // Live runs at chain speed, so wall-clock burn rate is the real monthly projection.
      const hours = (Date.now() - started) / 3.6e6;
      const perMonth = hours > 0 ? (rpc.totalCredits / hours) * 24 * 30 : 0;
      const pct = (perMonth / config.monthlyCreditBudget) * 100;
      const lag = pipeline.lastBlockTime ? Math.max(0, Date.now() / 1000 - pipeline.lastBlockTime).toFixed(1) : "?";
      log(`${base} lag=${lag}s | credits=${rpc.totalCredits} → ~${Math.round(perMonth).toLocaleString()}/month (${pct.toFixed(0)}% of budget)`);
      if (pct > 70) log("WARNING: projected Helius credit use is above 70% of the monthly budget");
    } else {
      log(`${base} | credits=${rpc.totalCredits} (backfill runs faster than the chain, so no monthly projection)`);
    }
  }, 60_000);

  const runReconcile = async () => {
    try {
      const discovered = await discoverUnknownMarkets(stores, rpc, registry, 100, mode === "live" ? 3 : undefined);
      if (discovered) log(`discover: found ${discovered} long-running markets from their creation transactions`);
      const r = await reconcile(stores);
      if (r.linked || r.resolved) log(`reconcile: linked ${r.linked} market accounts, resolved ${r.resolved} markets (feeds mapped: ${Object.keys(r.feeds).length})`);
    } catch (e) { log(`reconcile failed: ${(e as Error).message}`); }
  };

  const shutdown = async () => {
    clearInterval(meter);
    await pipeline.drain().catch(() => {});
    await stores.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  if (mode === "history:list") {
    await listHistory(rpc, stores, log);
    console.log(await historyEstimate(stores));
    await shutdown();
    return;
  }
  if (mode === "history:estimate") {
    console.log(await historyEstimate(stores));
    await shutdown();
    return;
  }
  if (mode === "history") {
    const flag = (name: string) => { const i = rest.indexOf(name); return i >= 0 ? Number(rest[i + 1]) : undefined; };
    const days = flag("--days");
    const cap = flag("--credit-cap");
    const segment = rest.includes("--older") ? "older" : "recent";
    log(`history: segment ${segment}, oldest-first${days ? `, last ${days} days` : ""}${cap ? `, credit cap ${cap.toLocaleString()}` : ""}`);
    await processHistory(stores, pipeline, log, { segment, days, creditCap: cap, rpc });
    await runReconcile();
    const s = pipeline.stats;
    log(`history done: fetched=${s.fetched} trades=${s.trades} events=${s.events} resolutions=${s.resolutions} errors=${s.errors} credits=${rpc.totalCredits}`);
    await shutdown();
    return;
  }

  if (mode === "funding") {
    // Batch: queue wallets that matter (big trades, top skill) and look up their funding. --min-usd N, --limit N
    const flag = (name: string, d: number) => { const i = rest.indexOf(name); return i >= 0 ? Number(rest[i + 1]) : d; };
    const minUsd = flag("--min-usd", 100), limit = flag("--limit", 500);
    const rs = await stores.ch.query({ query: `SELECT taker AS w FROM world_fills FINAL GROUP BY taker HAVING max(toFloat64(notional_usd)) >= {m:Float64}`,
      query_params: { m: minUsd }, format: "JSONEachRow" });
    const big = ((await rs.json()) as Array<{ w: string }>).map((r) => r.w);
    const { rows: top } = await stores.pg.query<{ address: string }>(
      "SELECT address FROM wallet_scores WHERE category IN ('fast','event') AND skill_pct >= 0.9 AND n_markets >= 10");
    const wallets = [...new Set([...big, ...top.map((t) => t.address)])];
    await stores.pg.query(
      `INSERT INTO funding_queue (address, reason, priority) SELECT a, 'batch', 0 FROM unnest($1::text[]) a
       WHERE NOT EXISTS (SELECT 1 FROM wallet_profile p WHERE p.address = a AND p.funding_checked_at IS NOT NULL)
       ON CONFLICT DO NOTHING`, [wallets]);
    const funding = new Funding(rpc, stores);
    await funding.refreshIdentities(log);
    let done = 0;
    while (done < limit) {
      const n = await funding.processQueue(Math.min(50, limit - done), log);
      if (!n) break;
      done += n;
      log(`funding: ${done} wallets checked (credits ${rpc.totalCredits}, identity calls ${funding.identityCalls})`);
    }
    await funding.classifyFanout(10, 50, log);
    await shutdown();
    return;
  }

  if (mode === "redecode") {
    // Re-fetch and re-decode trades a newer decoder handles better: suspicious prices, huge fees, unknown routes.
    const rs = await stores.ch.query({ query: `SELECT DISTINCT signature FROM world_fills FINAL
      WHERE toFloat64(price) <= 0 OR toFloat64(price) >= 1 OR fee_bps > 1200 OR route IN ('unknown', 'inventory', 'hybrid') OR needs_review = 1`, format: "JSONEachRow" });
    const sigs = ((await rs.json()) as Array<{ signature: string }>).map((r) => r.signature);
    log(`redecode: ${sigs.length} transactions`);
    if (sigs.length) {
      // Drop the old rows first: some become redemptions (no fill) or change market/route.
      for (let i = 0; i < sigs.length; i += 400) {
        const part = sigs.slice(i, i + 400);
        await stores.ch.command({ query: "DELETE FROM world_fills WHERE signature IN {s:Array(String)}", query_params: { s: part } });
        await pipeline.processOrdered(part);
      }
    }
    const s = pipeline.stats;
    log(`redecode done: fetched=${s.fetched} fills=${s.fills} events=${s.events} errors=${s.errors} credits=${rpc.totalCredits}`);
    await shutdown();
    return;
  }

  if (mode === "reconcile") {
    const discovered = await discoverUnknownMarkets(stores, rpc, registry, 2000);
    log(`discover: found ${discovered} long-running markets from their creation transactions (credits so far ${rpc.totalCredits})`);
    for (let i = 0; i < 3; i++) {
      const r = await reconcile(stores);
      log(`reconcile pass ${i + 1}: linked=${r.linked} resolved=${r.resolved} feeds=${JSON.stringify(Object.fromEntries(Object.entries(r.feeds).map(([k, v]) => [k.slice(0, 10), v])))}`);
      if (!r.linked && !r.resolved) break;
    }
    await shutdown();
    return;
  }

  if (mode === "backfill") {
    const i = rest.indexOf("--hours");
    const hours = i >= 0 ? Number(rest[i + 1]) : 6;
    log(`backfill: last ${hours}h`);
    await backfill(rpc, stores, pipeline, Math.floor(Date.now() / 1000 - hours * 3600), log);
    await runReconcile();
    const s = pipeline.stats;
    log(`backfill done: fetched=${s.fetched} trades=${s.trades} fills=${s.fills} events=${s.events} mints=${s.newMints} errors=${s.errors} credits=${rpc.totalCredits}`);
    await shutdown();
    return;
  }

  log(`live: World program ${config.worldProgram}`);
  startLive(rpc, pipeline, log);
  const sweep = async () => {
    try {
      const n = await sweepOnce(rpc, stores, pipeline);
      if (n > 0) log(`sweep: picked up ${n} signatures the live feed had not delivered`);
    } catch (e) { log(`sweep failed: ${(e as Error).message}`); }
  };
  await sweep();
  setInterval(sweep, config.sweepIntervalMs);
  setInterval(runReconcile, 60_000);
  const funding = new Funding(rpc, stores);
  setInterval(() => { funding.processQueue(20, log, 1).catch((e) => log(`funding queue failed: ${(e as Error).message}`)); }, 30_000);
}

main().catch((e) => { console.error(e); process.exit(1); });

// `reconcile` mode: run reconciliation once and exit.
