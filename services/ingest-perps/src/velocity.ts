// Velocity (a fork of Drift v2) via its public data API (no key): https://data.velocity.exchange
// History: daily CSV archives per market (trades, funding rates). Live: poll the rolling endpoints.
import type { ClickHouseClient } from "@clickhouse/client";
import { fetchRetry, getCursor, insert, log, setCursor, sleep } from "./store.js";

const API = "https://data.velocity.exchange";
const VENUE = "velocity";

export async function perpMarkets(): Promise<string[]> {
  const r = await fetchRetry(`${API}/stats/markets`);
  const j = (await r.json()) as { markets?: Array<{ symbol: string; marketType: string; status: string }> };
  return (j.markets ?? []).filter((m) => m.marketType === "perp").map((m) => m.symbol);
}

/** Minimal CSV parser for the archive files (quoted fields, no embedded newlines). */
function parseCsv(text: string): Array<Record<string, string>> {
  const lines = text.split("\n").filter((l) => l.length);
  if (lines.length < 2) return [];
  const split = (l: string) => {
    const out: string[] = []; let cur = ""; let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i]!;
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
    }
    out.push(cur); return out;
  };
  const head = split(lines[0]!);
  return lines.slice(1).map((l) => { const v = split(l); return Object.fromEntries(head.map((h, i) => [h, v[i] ?? ""])); });
}

const num = (s: string | number | undefined) => { const n = Number(s); return Number.isFinite(n) ? n : 0; };

/** A trade record -> perp_trades row (taker's view). Liquidations are fills whose action/explanation says so. */
export function tradeRow(t: Record<string, string | number>) {
  const base = num(t.baseAssetAmountFilled), quote = num(t.quoteAssetAmountFilled);
  const liq = /liquidat/i.test(`${t.action} ${t.actionExplanation}`);
  return {
    // block_time in seconds (DateTime64 JSON input is in seconds)
    venue: VENUE, market: String(t.symbol), block_time: Number(t.ts), id: `${VENUE}:${t.txSig}:${t.txSigIndex}:${t.fillRecordId}`,
    tx: String(t.txSig), slot: num(t.slot), kind: liq ? "liquidation" : "fill", side: t.takerOrderDirection === "short" ? "short" : "long",
    account: String(t.taker || t.maker), counterparty: String(t.maker || ""), base, notional_usd: quote, price: base ? quote / base : 0,
    oracle_price: num(t.oraclePrice), fee_usd: num(t.takerFee),
  };
}

export function fundingRow(f: Record<string, string | number>) {
  return {
    venue: VENUE, market: String(f.symbol), ts: Number(f.ts), rate: num(f.fundingRate), rate_long: num(f.fundingRateLong),
    rate_short: num(f.fundingRateShort), oracle_twap: num(f.oraclePriceTwap), mark_twap: num(f.markPriceTwap),
  };
}

const ymd = (d: Date) => [d.getUTCFullYear(), String(d.getUTCMonth() + 1).padStart(2, "0"), String(d.getUTCDate()).padStart(2, "0")];

/** Backfill daily archives per market from `from` up to yesterday; resumable per market (cursor = last finished day). */
export async function velocityHistory(ch: ClickHouseClient, from = "2026-09-01"): Promise<void> {
  const markets = await perpMarkets();
  log(`velocity: ${markets.length} perp markets: ${markets.join(", ")}`);
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  for (const m of markets) {
    const done = await getCursor(ch, `velocity:history:${m}`);
    const d = new Date(`${done ?? from}T00:00:00Z`); if (done) d.setUTCDate(d.getUTCDate() + 1);
    let trades = 0, funding = 0;
    for (; d < today; d.setUTCDate(d.getUTCDate() + 1)) {
      const [y, mo, da] = ymd(d);
      const t = parseCsv(await (await fetchRetry(`${API}/market/${m}/trades/${y}/${mo}/${da}?format=csv`)).text());
      const f = parseCsv(await (await fetchRetry(`${API}/market/${m}/fundingRates/${y}/${mo}/${da}?format=csv`)).text());
      await insert(ch, "perp_trades", t.filter((r) => r.ts && r.txSig).map((r) => tradeRow({ ...r, symbol: r.symbol || m })));
      await insert(ch, "perp_funding", f.filter((r) => r.ts).map((r) => fundingRow({ ...r, symbol: r.symbol || m })));
      trades += t.length; funding += f.length;
      await setCursor(ch, `velocity:history:${m}`, `${y}-${mo}-${da}`);
      await sleep(150);   // polite: ~6 requests/s
    }
    log(`velocity: ${m} history done: ${trades.toLocaleString()} trades, ${funding} funding updates`);
  }
}

/** Live: poll each market's rolling trades and funding every 20s (ReplacingMergeTree dedupes the overlap). */
export async function velocityLive(ch: ClickHouseClient): Promise<never> {
  let markets = await perpMarkets(); let lastMarkets = Date.now(); let n = 0;
  for (;;) {
    try {
      if (Date.now() - lastMarkets > 3600_000) { markets = await perpMarkets(); lastMarkets = Date.now(); }
      let got = 0;
      for (const m of markets) {
        const t = (await (await fetchRetry(`${API}/market/${m}/trades`)).json()) as { records?: Array<Record<string, string | number>> };
        const recs = (t.records ?? []).filter((r) => r.ts && r.txSig).map((r) => ({ ...r, symbol: r.symbol || m }));
        await insert(ch, "perp_trades", recs.map(tradeRow)); got += recs.length;
        if (n % 15 === 0) {   // funding changes hourly; check every ~5 minutes
          const f = (await (await fetchRetry(`${API}/market/${m}/fundingRates`)).json()) as { records?: Array<Record<string, string | number>> };
          await insert(ch, "perp_funding", (f.records ?? []).filter((r) => r.ts).map((r) => fundingRow({ ...r, symbol: r.symbol || m })));
        }
      }
      if (n++ % 30 === 0) log(`velocity live: polled ${markets.length} markets, ${got} recent trades seen`);
    } catch (e) { log(`velocity live: ${(e as Error).message}`); }
    await sleep(20_000);
  }
}
