// Perps ingestion.
//   velocity-history [--from YYYY-MM-DD]   daily archives per market (trades, funding); resumable
//   velocity-live                          poll recent trades and funding every 20s
//   jupiter-history --days N [--cursor K]  crawl Jupiter Perps newest-first back N days (resumable; JUP_RPS, JUP_CONCURRENCY)
//   jupiter-live                           poll new Jupiter Perps transactions
//   phoenix-history                        candles + every trader's fills from Phoenix's API (resumable)
//   phoenix-live                           Phoenix public trade feed; new takers get resolved and backfilled
import { jupiterHistory, jupiterLive } from "./jupiter.js";
import { phoenixHistory, phoenixLive } from "./phoenix.js";
import { velocityHistory, velocityLive } from "./velocity.js";
import { clickhouse, log } from "./store.js";

async function main() {
  const [mode = "velocity-live", ...args] = process.argv.slice(2);
  const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const ch = clickhouse();
  if (mode === "velocity-history") { await velocityHistory(ch, flag("--from")); log("velocity: history complete"); }
  else if (mode === "velocity-live") await velocityLive(ch);
  else if (mode === "jupiter-history") await jupiterHistory(ch, Math.floor(Date.now() / 1000) - Number(flag("--days") ?? 14) * 86400, flag("--cursor"));
  else if (mode === "jupiter-live") await jupiterLive(ch);
  else if (mode === "phoenix-history") await phoenixHistory(ch);
  else if (mode === "phoenix-live") await phoenixLive(ch);
  else throw new Error(`unknown mode ${mode}`);
  await ch.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
