// Polymarket ingestion.
//   markets  --months N --min-volume USD   sync resolved/closed markets of the last N months over a volume floor
//   open-markets --min-volume USD          sync markets still trading (with their event slug) and queue their history
//   history  [--concurrency N] [--min-trade USD] [--min-volume USD] [--categories a,b]
//                                          fetch taker trades of synced markets (resumable per market). Markets outside the
//                                          selection are marked skipped, so the run stays within the disk budget.
//   live                                   poll the global trade feed every 3s; register new markets; pick up resolutions
//   estimate                               how many markets / how much volume the selection holds
import { createClient } from "@clickhouse/client";
import pg from "pg";
import { eventsKeyset, latestTrades, marketsByCondition, requests, tradesPage, type GammaEvent } from "./api.js";
import { marketRow, tradeRow, type MarketRow } from "./model.js";

const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
const ch = createClient({
  url: process.env.CLICKHOUSE_URL || "http://localhost:8123", username: process.env.CLICKHOUSE_USER || "tell",
  password: process.env.CLICKHOUSE_PASSWORD || "tell", database: process.env.CLICKHOUSE_DB || "tell",
});
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL || "postgres://tell:tell@localhost:5432/tell", max: 6 });
const flag = (args: string[], name: string, d: number) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : d; };

async function upsertMarkets(rows: MarketRow[]): Promise<void> {
  if (!rows.length) return;
  await db.query(
    `INSERT INTO markets (id, venue, question, rules, category, ends_at, status, resolved_outcome, yes_mint, no_mint, series, onchain_id, meta_source,
                          image, event_image, event_title, outcome_label)
     SELECT x.id, 'polymarket', x.q, x.r, x.c, x.e::timestamptz, x.s, x.ro, x.y, x.n, x.se, x.o, 'gamma', x.im, x.ei, x.et, x.ol
     FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[],
                 $12::text[], $13::text[], $14::text[], $15::text[])
       AS x(id, q, r, c, e, s, ro, y, n, se, o, im, ei, et, ol)
     ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, resolved_outcome = COALESCE(EXCLUDED.resolved_outcome, markets.resolved_outcome),
       category = COALESCE(markets.category, EXCLUDED.category), ends_at = COALESCE(EXCLUDED.ends_at, markets.ends_at),
       series = COALESCE(markets.series, EXCLUDED.series), image = COALESCE(EXCLUDED.image, markets.image),
       event_image = COALESCE(EXCLUDED.event_image, markets.event_image), event_title = COALESCE(EXCLUDED.event_title, markets.event_title),
       outcome_label = COALESCE(EXCLUDED.outcome_label, markets.outcome_label), updated_at = now()`,
    [rows.map((r) => r.id), rows.map((r) => r.question), rows.map((r) => r.rules), rows.map((r) => r.category), rows.map((r) => r.ends_at),
     rows.map((r) => r.status), rows.map((r) => r.resolved_outcome), rows.map((r) => r.yes_token), rows.map((r) => r.no_token),
     rows.map((r) => r.series), rows.map((r) => r.onchain_id), rows.map((r) => r.image), rows.map((r) => r.event_image),
     rows.map((r) => r.event_title), rows.map((r) => r.outcome_label)],
  );
}

/**
 * Sync markets with volume >= min and queue them for history: closed markets of the last N months, or (open = true)
 * every market still trading, so the markets people search have their full trade history, not just what live saw.
 */
async function syncMarkets(months: number, minVolume: number, open = false): Promise<void> {
  const since = new Date(Date.now() - months * 30 * 86400_000).toISOString();
  let events = 0, kept = 0, volume = 0;
  for await (const page of eventsKeyset(open ? { closed: "false" } : { closed: "true", end_date_min: since })) {
    const rows: MarketRow[] = [];
    for (const ev of page as GammaEvent[]) {
      events++;
      for (const m of ev.markets ?? []) {
        if (!m.conditionId || Number(m.volumeNum ?? 0) < minVolume) continue;
        rows.push(marketRow(m, ev));
      }
    }
    await upsertMarkets(rows);
    if (rows.length) await db.query(
      `INSERT INTO poly_history_progress (condition_id, volume_usd) SELECT * FROM unnest($1::text[], $2::numeric[]) ON CONFLICT DO NOTHING`,
      [rows.map((r) => r.onchain_id), rows.map((r) => r.volume)]);
    kept += rows.length; volume += rows.reduce((s, r) => s + r.volume, 0);
    if (events % 2000 < page.length) log(`markets: ${events.toLocaleString()} events scanned, ${kept.toLocaleString()} markets kept ($${Math.round(volume / 1e6).toLocaleString()}M volume)`);
  }
  log(`markets: done. ${events.toLocaleString()} events, ${kept.toLocaleString()} markets with volume >= $${minVolume.toLocaleString()} ($${Math.round(volume / 1e6).toLocaleString()}M), ${requests} requests`);
}

async function yesTokens(conditionIds: string[]): Promise<Map<string, string | null>> {
  const { rows } = await db.query<{ onchain_id: string; yes_mint: string | null }>(
    "SELECT onchain_id, yes_mint FROM markets WHERE venue = 'polymarket' AND onchain_id = ANY($1)", [conditionIds]);
  return new Map(rows.map((r) => [r.onchain_id, r.yes_mint]));
}

const MIN_FREE_GB = Number(process.env.MIN_FREE_DISK_GB || 8);

/** Retry inserts through transient ClickHouse errors (memory pressure, too many parts, restarts) instead of crashing. */
async function insertRetry(fn: () => Promise<unknown>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try { await fn(); return; }
    catch (e) {
      const err = e as { code?: string; type?: string; message?: string; name?: string };
      const transient = ["241", "252", "159", "209", "210", "202"].includes(String(err.code ?? "")) || err.name === "TypeError"
        || /MEMORY_LIMIT_EXCEEDED|TOO_MANY_PARTS|TIMEOUT|ECONNREFUSED|ECONNRESET|socket hang up/i.test(`${err.type ?? ""} ${err.message ?? ""}`);
      if (!transient) throw e;
      const wait = Math.min(60_000, 2000 * attempt);
      if (attempt === 1 || attempt % 10 === 0) log(`history: clickhouse busy, retrying insert in ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}
async function freeDiskGb(): Promise<number> {
  const { statfs } = await import("node:fs/promises");
  const s = await statfs(process.env.HOME || "/");
  return (s.bavail * s.bsize) / 1e9;
}

/** Fetch all trades for queued markets, biggest first. Each market resumes from its saved cursor. */
async function runHistory(concurrency: number, minTrade: number, minVolume: number, categories: string[]): Promise<void> {
  const started = Date.now(); let rowsTotal = 0, marketsDone = 0;
  // selection: skip markets outside the categories or under the volume floor (kept in the table, marked done with -1 rows)
  const skipped = await db.query(
    `UPDATE poly_history_progress p SET done = true, rows = -1, updated_at = now()
     FROM markets m WHERE m.venue = 'polymarket' AND m.onchain_id = p.condition_id AND NOT p.done AND p.rows = 0 AND p.cursor IS NULL
       AND (coalesce(m.category, 'other') <> ALL($1::text[]) OR coalesce(p.volume_usd, 0) < $2)`, [categories, minVolume]);
  log(`history: ${skipped.rowCount} markets outside the selection skipped (categories ${categories.join(",")}, volume >= $${minVolume.toLocaleString()}, trades >= $${minTrade})`);
  const worker = async () => {
    for (;;) {
      const { rows } = await db.query<{ condition_id: string; cursor: string | null }>(
        `UPDATE poly_history_progress SET updated_at = now() WHERE condition_id = (
           SELECT condition_id FROM poly_history_progress WHERE NOT done AND updated_at < now() - interval '10 minutes'
           ORDER BY volume_usd DESC NULLS LAST LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING condition_id, cursor`);
      const job = rows[0]; if (!job) return;
      // shared server: never fill the disk. Pause (and let pm2 leave us stopped) below MIN_FREE_DISK_GB.
      const free = await freeDiskGb();
      if (free < MIN_FREE_GB) {
        await db.query("UPDATE poly_history_progress SET updated_at = now() - interval '1 hour' WHERE condition_id = $1", [job.condition_id]);
        log(`history: paused, only ${free.toFixed(1)} GB free on disk (minimum ${MIN_FREE_GB} GB). Free space, then restart poly-history.`);
        return;
      }
      const yes = (await yesTokens([job.condition_id])).get(job.condition_id) ?? null;
      let cursor = job.cursor; let n = 0;
      for (;;) {
        const page = await tradesPage(job.condition_id, cursor, minTrade);
        // async_insert: ClickHouse buffers pages from all workers into bigger parts (fewer merges, less disk churn);
        // wait_for_async_insert keeps it durable before the cursor moves on
        if (page.data.length) await insertRetry(() => ch.insert({ table: "poly_trades", values: page.data.map((t) => tradeRow(t, yes)), format: "JSONEachRow",
          clickhouse_settings: { async_insert: 1, wait_for_async_insert: 1 } }));
        n += page.data.length; rowsTotal += page.data.length;
        cursor = page.next;
        await db.query("UPDATE poly_history_progress SET cursor = $2, rows = rows + $3, done = $4, updated_at = now() WHERE condition_id = $1",
          [job.condition_id, cursor, page.data.length, !cursor]);
        if (!cursor) break;
      }
      marketsDone++;
      if (marketsDone % 100 === 0) {
        const { rows: left } = await db.query<{ n: string }>("SELECT count(*) AS n FROM poly_history_progress WHERE NOT done");
        log(`history: ${marketsDone} markets, ${rowsTotal.toLocaleString()} trades (${(rowsTotal / ((Date.now() - started) / 1000)).toFixed(0)}/s), ${left[0]!.n} markets left`);
      }
    }
  };
  await db.query("UPDATE poly_history_progress SET updated_at = now() - interval '1 hour' WHERE NOT done"); // release stale locks from a crash
  await Promise.all(Array.from({ length: concurrency }, worker));
  log(`history: done, ${marketsDone} markets, ${rowsTotal.toLocaleString()} trades`);
}

/** Live: poll the global feed, register markets we don't know, refresh resolutions every 5 minutes. */
async function runLive(): Promise<void> {
  const seen = new Set<string>(); let lastResolution = 0;
  const known = new Map<string, string | null>();
  for (;;) {
    try {
      const trades = await latestTrades(1000);
      const fresh = trades.filter((t) => { const k = `${t.transaction_hash}|${t.proxy_wallet}|${t.token_id}|${t.side}|${t.size}|${t.timestamp}`; if (seen.has(k)) return false; seen.add(k); return true; });
      if (seen.size > 200_000) seen.clear();
      const unknown = [...new Set(fresh.map((t) => t.condition_id))].filter((c) => !known.has(c));
      if (unknown.length) {
        const have = await yesTokens(unknown);
        const missing = unknown.filter((c) => !have.has(c));
        if (missing.length) {
          const ms = await marketsByCondition(missing);
          await upsertMarkets(ms.map((m) => marketRow(m)));
          for (const m of ms) have.set(m.conditionId, marketRow(m).yes_token);
        }
        for (const c of unknown) known.set(c, have.get(c) ?? null);
      }
      if (fresh.length) await ch.insert({ table: "poly_trades", values: fresh.map((t) => tradeRow(t, known.get(t.condition_id) ?? null)), format: "JSONEachRow" });
      if (Date.now() - lastResolution > 300_000) {
        lastResolution = Date.now();
        // Only markets we track that are past (or near) their end date and not resolved yet.
        const { rows } = await db.query<{ onchain_id: string }>(
          `SELECT onchain_id FROM markets WHERE venue = 'polymarket' AND status <> 'resolved'
             AND ends_at < now() + interval '1 hour' AND ends_at > now() - interval '30 days'
           ORDER BY ends_at DESC LIMIT 2000`);
        const ms = rows.length ? await marketsByCondition(rows.map((r) => r.onchain_id)) : [];
        await upsertMarkets(ms.map((m) => marketRow(m)));
        const resolved = ms.filter((m) => marketRow(m).status === "resolved").length;
        log(`live: checked ${ms.length} ended markets, ${resolved} resolved; ${seen.size} trades seen this run`);
      }
    } catch (e) { log(`live: ${(e as Error).message}`); }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

async function estimate(): Promise<void> {
  const { rows } = await db.query(`SELECT count(*) markets, count(*) FILTER (WHERE done AND rows >= 0) done, count(*) FILTER (WHERE rows = -1) skipped,
    sum(greatest(rows, 0)) trades, round(sum(volume_usd)/1e6) volume_musd FROM poly_history_progress`);
  console.log(rows[0]);
  const { rows: cats } = await db.query(`SELECT m.category,
      count(*) FILTER (WHERE p.volume_usd >= 100000) AS "vol>=100k", count(*) FILTER (WHERE p.volume_usd >= 250000) AS "vol>=250k",
      count(*) FILTER (WHERE p.volume_usd >= 1000000) AS "vol>=1M", round(sum(p.volume_usd)/1e6) AS volume_musd
    FROM poly_history_progress p JOIN markets m ON m.onchain_id = p.condition_id AND m.venue = 'polymarket' GROUP BY 1 ORDER BY 2 DESC`);
  console.log(cats);
}

async function main() {
  const [mode = "estimate", ...args] = process.argv.slice(2);
  if (mode === "markets") await syncMarkets(flag(args, "--months", 12), flag(args, "--min-volume", 50_000));
  else if (mode === "open-markets") await syncMarkets(0, flag(args, "--min-volume", 50_000), true);
  else if (mode === "history") {
    const ci = args.indexOf("--categories");
    const cats = ci >= 0 ? args[ci + 1]!.split(",") : ["politics", "sports", "economics", "awards", "other"];
    await runHistory(flag(args, "--concurrency", 6), flag(args, "--min-trade", 25), flag(args, "--min-volume", 100_000), cats);
  }
  else if (mode === "live") await runLive();
  else await estimate();
  await ch.close(); await db.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
