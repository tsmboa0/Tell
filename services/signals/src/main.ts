// Signal engine.
//   backtest [--venues world,polymarket] [--buckets N]   replay history, grade, print the summary
//   summary <run_id>                                      reprint a backtest summary
//   live                                                  score new trades every 30 seconds
import { createClient } from "@clickhouse/client";
import pg from "pg";
import { baseline, runBacktest, summary } from "./backtest.js";
import { Ledger } from "./ledger.js";
import { liveTick, scored } from "./live.js";
import type { Venue } from "./score.js";

const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);

async function main() {
  const [mode = "live", ...args] = process.argv.slice(2);
  const ch = createClient({
    url: process.env.CLICKHOUSE_URL || "http://localhost:8123", username: process.env.CLICKHOUSE_USER || "tell",
    password: process.env.CLICKHOUSE_PASSWORD || "tell", database: process.env.CLICKHOUSE_DB || "tell",
    request_timeout: 600_000,
    clickhouse_settings: { send_progress_in_http_headers: 1, http_headers_progress_interval_ms: "110000" },
  });
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL || "postgres://tell:tell@localhost:5432/tell", max: 4 });
  const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

  if (mode === "backtest") {
    const venues = (flag("--venues") ?? "world,polymarket").split(",") as Venue[];
    const part = flag("--part")?.split("/").map(Number) as [number, number] | undefined;   // e.g. --part 0/2
    const runId = await runBacktest(ch, db, venues, Number(flag("--buckets") ?? 8), log, args.includes("--include-crypto"), { runId: flag("--run-id"), part });
    if (!part || args.includes("--summary")) console.log(`\n${await summary(ch, runId)}\n\n${await baseline(ch)}`);
    else log(`backtest: part ${part.join("/")} of run ${runId} finished`);
  } else if (mode === "verify") {
    const r = await new Ledger(db).verify(args[0]!);
    console.log(JSON.stringify(r, null, 2));
  } else if (mode === "summary") {
    console.log(`${await summary(ch, args[0]!)}\n\n${await baseline(ch)}`);
  } else {
    const cursors = new Map<Venue, number>(); const starts = new Map<Venue, number>();
    let ticks = 0; let firedTotal = 0;
    // Signal Ledger: commit new signals every 60 seconds (skipped, with a warning, if no ledger keypair is configured)
    let ledger: Ledger | null = null;
    try { ledger = new Ledger(db); log(`ledger: committing to ${ledger.cluster} from ${ledger.address}`); }
    catch (e) { log(`ledger disabled: ${(e as Error).message}`); }
    if (ledger) setInterval(async () => {
      try { const b = await ledger!.commitPending(); if (b) log(`ledger: batch ${b.batchId} committed ${b.n} signals in ${b.signature}`); }
      catch (e) { log(`ledger commit failed (will retry): ${(e as Error).message}`); }
    }, 60_000);
    for (;;) {
      try {
        const fired = await liveTick(ch, db, cursors, starts);
        const byType: Record<string, number> = {};
        for (const f of fired) byType[f.type] = (byType[f.type] ?? 0) + 1;
        if (fired.length) log(`signals: ${Object.entries(byType).map(([k, v]) => `${k}=${v}`).join(" ")}`);
        for (const f of fired.filter((x) => x.sentence).slice(0, 3)) log(`  ${f.id} [${f.f.venue} ${f.score}] ${f.sentence}`);
        firedTotal += fired.length;
        if (++ticks % 20 === 0) log(`signals: alive, last 10 min scored ${scored.world} World + ${scored.polymarket} Polymarket candidates, ${firedTotal} signals fired`);
        if (ticks % 20 === 0) { scored.world = 0; scored.polymarket = 0; firedTotal = 0; }
      } catch (e) { log(`signals failed: ${(e as Error).message}`); }
      await new Promise((r) => setTimeout(r, 30_000));
    }
  }
  await ch.close(); await db.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
