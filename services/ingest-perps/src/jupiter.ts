// Jupiter Perps (program PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu), decoded from its own Anchor events.
// Events are emitted with emit_cpi (a self-invocation whose data = EVENT_IX_TAG + discriminator + borsh fields), and
// some older paths log "Program data:". We decode the position events directly from the IDL layout (idl/jupiter-perps.json):
//   Increase/InstantIncrease -> increase, Decrease/InstantDecrease -> decrease (with realised PnL), LiquidateFull -> liquidation
// History: crawl the program's signatures newest-first (resumable "before" cursor) and fetch successful transactions.
// Live: poll signatures newer than the last seen one.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ClickHouseClient } from "@clickhouse/client";
import bs58 from "bs58";
import { getCursor, insert, log, setCursor, sleep } from "./store.js";

export const PROGRAM = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
const VENUE = "jupiter";
const RPC = () => `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;

// position asset mint -> market (matched by prefix: Jupiter's custodies are SOL, ETH (Wormhole), BTC (Wormhole wBTC / cbBTC))
const MARKET_PREFIXES: Array<[string, string]> = [["So1111111111", "SOL-PERP"], ["7vfCXTUXx5WJ", "ETH-PERP"], ["3NZ9JMVBmGAq", "BTC-PERP"], ["cbbtcf3aa214", "BTC-PERP"]];
const marketOf = (mint: string) => MARKET_PREFIXES.find(([p]) => mint.startsWith(p))?.[1] ?? `${mint.slice(0, 6)}-PERP`;

// ---------- borsh reading ----------
class Reader {
  o = 0;
  constructor(private b: Buffer) {}
  u8() { return this.b.readUInt8(this.o++); }
  bool() { return this.u8() !== 0; }
  u64() { const v = this.b.readBigUInt64LE(this.o); this.o += 8; return Number(v); }
  i64() { const v = this.b.readBigInt64LE(this.o); this.o += 8; return Number(v); }
  pk() { const v = bs58.encode(this.b.subarray(this.o, this.o + 32)); this.o += 32; return v; }
  opt<T>(f: () => T): T | null { return this.u8() ? f() : null; }
}

type Field = [string, "pk" | "u8" | "bool" | "u64" | "i64" | "opt_u64" | "opt_pk"];
// field order and types exactly as in the IDL (only the events we use)
const EVENTS: Record<string, Field[]> = {
  IncreasePositionEvent: [["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"], ["positionSizeUsd", "u64"],
    ["positionMint", "pk"], ["positionRequestKey", "pk"], ["positionRequestMint", "pk"], ["positionRequestChange", "u8"], ["positionRequestType", "u8"],
    ["positionRequestCollateralDelta", "u64"], ["owner", "pk"], ["pool", "pk"], ["sizeUsdDelta", "u64"], ["collateralUsdDelta", "u64"], ["collateralTokenDelta", "u64"],
    ["price", "u64"], ["priceSlippage", "opt_u64"], ["feeToken", "u64"], ["feeUsd", "u64"], ["openTime", "i64"], ["referral", "opt_pk"], ["positionFeeUsd", "u64"],
    ["fundingFeeUsd", "u64"], ["priceImpactFeeUsd", "u64"]],
  DecreasePositionEvent: [["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"], ["positionSizeUsd", "u64"],
    ["positionMint", "pk"], ["positionRequestKey", "pk"], ["positionRequestMint", "pk"], ["positionRequestChange", "u8"], ["positionRequestType", "u8"],
    ["hasProfit", "bool"], ["pnlDelta", "u64"], ["owner", "pk"], ["pool", "pk"], ["sizeUsdDelta", "u64"], ["transferAmountUsd", "u64"], ["transferToken", "opt_u64"],
    ["price", "u64"], ["priceSlippage", "opt_u64"], ["feeUsd", "u64"], ["openTime", "i64"], ["referral", "opt_pk"], ["positionFeeUsd", "u64"], ["fundingFeeUsd", "u64"],
    ["priceImpactFeeUsd", "u64"], ["originalPositionCollateralUsd", "u64"], ["positionCollateralUsd", "u64"], ["positionOpenTime", "i64"], ["positionPrice", "u64"]],
  LiquidateFullPositionEvent: [["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"], ["positionCollateralMint", "pk"],
    ["positionMint", "pk"], ["positionSizeUsd", "u64"], ["hasProfit", "bool"], ["pnlDelta", "u64"], ["owner", "pk"], ["pool", "pk"], ["transferAmountUsd", "u64"],
    ["transferToken", "u64"], ["price", "u64"], ["feeUsd", "u64"], ["liquidationFeeUsd", "u64"], ["openTime", "i64"], ["positionFeeUsd", "u64"], ["fundingFeeUsd", "u64"],
    ["priceImpactFeeUsd", "u64"], ["originalPositionCollateralUsd", "u64"], ["positionCollateralUsd", "u64"], ["positionOpenTime", "i64"], ["positionPrice", "u64"]],
  InstantIncreasePositionEvent: [["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"], ["positionSizeUsd", "u64"],
    ["positionMint", "pk"], ["owner", "pk"], ["pool", "pk"], ["sizeUsdDelta", "u64"], ["collateralUsdDelta", "u64"], ["collateralTokenDelta", "u64"], ["price", "u64"],
    ["priceSlippage", "u64"], ["feeToken", "u64"], ["feeUsd", "u64"], ["openTime", "i64"], ["referral", "opt_pk"], ["positionFeeUsd", "u64"], ["fundingFeeUsd", "u64"],
    ["priceImpactFeeUsd", "u64"]],
  InstantDecreasePositionEvent: [["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"], ["positionSizeUsd", "u64"],
    ["positionMint", "pk"], ["desiredMint", "pk"], ["hasProfit", "bool"], ["pnlDelta", "u64"], ["owner", "pk"], ["pool", "pk"], ["sizeUsdDelta", "u64"],
    ["transferAmountUsd", "u64"], ["transferToken", "u64"], ["price", "u64"], ["priceSlippage", "u64"], ["feeUsd", "u64"], ["openTime", "i64"], ["referral", "opt_pk"],
    ["positionFeeUsd", "u64"], ["fundingFeeUsd", "u64"], ["originalPositionCollateralUsd", "u64"], ["positionCollateralUsd", "u64"], ["priceImpactFeeUsd", "u64"],
    ["positionOpenTime", "i64"], ["positionPrice", "u64"], ["positionRequest", "opt_pk"]],
};
const disc = (name: string) => createHash("sha256").update(`event:${name}`).digest().subarray(0, 8).toString("hex");
const BY_DISC = new Map(Object.keys(EVENTS).map((n) => [disc(n), n]));
const EVENT_IX_TAG = Buffer.from("e445a52e51cb9a1d", "hex");   // sha256("anchor:event")[..8], little-endian as Anchor writes it

export function decodeEvent(data: Buffer): { name: string; f: Record<string, number | string | boolean | null> } | null {
  const name = BY_DISC.get(data.subarray(0, 8).toString("hex")); if (!name) return null;
  const r = new Reader(data.subarray(8)); const f: Record<string, number | string | boolean | null> = {};
  try {
    for (const [k, t] of EVENTS[name]!) f[k] = t === "pk" ? r.pk() : t === "u8" ? r.u8() : t === "bool" ? r.bool() : t === "u64" ? r.u64() : t === "i64" ? r.i64() : t === "opt_u64" ? r.opt(() => r.u64()) : r.opt(() => r.pk());
  } catch { return null; }
  return { name, f };
}

/** All position events in a transaction (emit_cpi inner instructions + "Program data:" logs). */
export function eventsInTx(tx: any): Array<{ name: string; f: Record<string, any> }> {
  if (!tx?.transaction) return [];
  const out: Array<{ name: string; f: Record<string, any> }> = [];
  const keys: string[] = [...(tx.transaction.message.accountKeys ?? []), ...(tx.meta?.loadedAddresses?.writable ?? []), ...(tx.meta?.loadedAddresses?.readonly ?? [])];
  const pidx = keys.indexOf(PROGRAM);
  for (const inner of tx.meta?.innerInstructions ?? []) {
    for (const ix of inner.instructions ?? []) {
      if (ix.programIdIndex !== pidx || !ix.data) continue;
      const raw = Buffer.from(bs58.decode(ix.data));
      if (raw.length > 16 && raw.subarray(0, 8).equals(EVENT_IX_TAG)) { const e = decodeEvent(raw.subarray(8)); if (e) out.push(e); }
    }
  }
  for (const l of tx.meta?.logMessages ?? []) {
    if (!l.startsWith("Program data: ")) continue;
    const e = decodeEvent(Buffer.from(l.slice(14), "base64")); if (e) out.push(e);
  }
  return out;
}

const usd = (x: number) => x / 1e6;

export function rowsFromTx(tx: any, sig: string): object[] {
  const t = tx.blockTime ?? 0;   // seconds (DateTime64 JSON input is in seconds)
  return eventsInTx(tx).filter((e) => e.name.startsWith("Liquidate") || Number(e.f.sizeUsdDelta) > 0).map((e, i) => {   // skip collateral-only adjustments
    const f = e.f; const price = usd(Number(f.price)); const isDec = e.name.includes("Decrease") || e.name.startsWith("Liquidate");
    const size = e.name.startsWith("Liquidate") ? usd(Number(f.positionSizeUsd)) : usd(Number(f.sizeUsdDelta));
    const pnl = isDec ? (f.hasProfit ? 1 : -1) * usd(Number(f.pnlDelta)) : null;
    // leverage at open only: a fresh increase (size delta = whole position) puts in all its collateral at once
    const fresh = !isDec && Number(f.sizeUsdDelta) === Number(f.positionSizeUsd);
    const collat = fresh ? usd(Number(f.collateralUsdDelta)) : 0;
    return {
      venue: VENUE, market: marketOf(String(f.positionMint)), block_time: t,
      id: `${VENUE}:${sig}:${i}`, tx: sig, slot: tx.slot ?? 0,
      kind: e.name.startsWith("Liquidate") ? "liquidation" : isDec ? "decrease" : "increase",
      side: Number(f.positionSide) === 2 ? "short" : "long", account: String(f.positionKey), wallet: String(f.owner),
      base: price ? size / price : 0, notional_usd: size, price, fee_usd: usd(Number(f.feeUsd ?? 0)),
      leverage: collat > 0 ? Math.min(1000, usd(Number(f.positionSizeUsd)) / collat) : 0, pnl_usd: pnl,
    };
  });
}

// ---------- RPC with a shared request budget ----------
let tokens = 0, lastRefill = Date.now();
// request rate: JUP_RPS, overridable at runtime by a file (JUP_RPS_FILE, re-read every 30s) so a running crawl can be sped up
let rpsCache = { v: Number(process.env.JUP_RPS || 20), at: 0 };
const rps = () => {
  const file = process.env.JUP_RPS_FILE;
  if (file && Date.now() - rpsCache.at > 30_000) {
    rpsCache.at = Date.now();
    try { const v = Number(readFileSync(file, "utf8").trim()); if (v > 0 && v <= 48) rpsCache.v = v; } catch { /* no file: keep JUP_RPS */ }
  }
  return rpsCache.v;
};
async function take() {
  for (;;) {
    const now = Date.now(); tokens = Math.min(rps(), tokens + ((now - lastRefill) / 1000) * rps()); lastRefill = now;
    if (tokens >= 1) { tokens -= 1; return; }
    await sleep(Math.ceil(((1 - tokens) / rps()) * 1000));
  }
}
let credits = 0, calls = 0;
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await take();
    try {
      const r = await fetch(RPC(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as { result?: T; error?: { message: string } };
      if (j.error) throw new Error(j.error.message);
      calls++; credits += method === "getSignaturesForAddress" ? 10 : 1;
      return j.result as T;
    } catch (e) {
      if (attempt >= 12) throw e;
      await sleep(Math.min(30_000, 500 * 2 ** attempt));
    }
  }
}
async function flushUsage(ch: ClickHouseClient) {
  if (!calls) return;
  await insert(ch, "rpc_usage", [{ ts: Math.floor(Date.now() / 1000), method: "jupiter-perps", calls, credits }]); calls = 0; credits = 0;
}

type Sig = { signature: string; slot: number; err: unknown; blockTime: number | null };

async function fetchTxs(sigs: Sig[], concurrency: number): Promise<Array<[string, any]>> {
  const ok = sigs.filter((s) => s.err == null); const out: Array<[string, any]> = []; let i = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (i < ok.length) {
      const s = ok[i++]!;
      const tx = await rpc<any>("getTransaction", [s.signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
      if (tx) out.push([s.signature, tx]);
    }
  }));
  return out;
}

/** Crawl history newest-first until `untilTs` (unix seconds); resumable. */
export async function jupiterHistory(ch: ClickHouseClient, untilTs: number, cursorKey = "jupiter:history:before"): Promise<void> {
  let before = await getCursor(ch, cursorKey);
  log(`jupiter: history ${before ? `resuming before ${before.slice(0, 12)}…` : "from now"}, back to ${new Date(untilTs * 1000).toISOString().slice(0, 10)}, ${rps()} req/s`);
  let rows = 0, txs = 0; const t0 = Date.now(); let lastLog = 0;
  for (;;) {
    const sigs = await rpc<Sig[]>("getSignaturesForAddress", [PROGRAM, { limit: 1000, ...(before ? { before } : {}) }]);
    if (!sigs.length) break;
    const got = await fetchTxs(sigs, Number(process.env.JUP_CONCURRENCY || 12));
    const batch = got.flatMap(([sig, tx]) => rowsFromTx(tx, sig));
    await insert(ch, "perp_trades", batch);
    rows += batch.length; txs += got.length; before = sigs[sigs.length - 1]!.signature;
    await setCursor(ch, cursorKey, before);
    const oldest = sigs[sigs.length - 1]!.blockTime ?? 0;
    if (Date.now() - lastLog > 60_000) {
      lastLog = Date.now(); await flushUsage(ch);
      log(`jupiter: ${txs.toLocaleString()} tx, ${rows.toLocaleString()} position events, at ${new Date(oldest * 1000).toISOString().slice(0, 16)} (${(txs / ((Date.now() - t0) / 1000)).toFixed(1)} tx/s)`);
    }
    if (oldest && oldest < untilTs) break;
  }
  await flushUsage(ch);
  log(`jupiter: history reached ${new Date(untilTs * 1000).toISOString().slice(0, 10)}: ${txs.toLocaleString()} tx, ${rows.toLocaleString()} position events`);
}

/** Live: every 4s, fetch signatures newer than the last seen one. */
export async function jupiterLive(ch: ClickHouseClient): Promise<never> {
  let until = await getCursor(ch, "jupiter:live:last");
  let n = 0;
  for (;;) {
    try {
      const fresh: Sig[] = []; let before: string | undefined;
      for (;;) {   // page back to the last seen signature (or one page on first start)
        const sigs = await rpc<Sig[]>("getSignaturesForAddress", [PROGRAM, { limit: 1000, ...(before ? { before } : {}), ...(until ? { until } : {}) }]);
        fresh.push(...sigs); if (sigs.length < 1000 || !until) break; before = sigs[sigs.length - 1]!.signature;
      }
      if (fresh.length) {
        const got = await fetchTxs(fresh, 6);
        await insert(ch, "perp_trades", got.flatMap(([sig, tx]) => rowsFromTx(tx, sig)));
        until = fresh[0]!.signature; await setCursor(ch, "jupiter:live:last", until);
      }
      if (n++ % 75 === 0) { await flushUsage(ch); log(`jupiter live: ${fresh.length} new tx this poll`); }
    } catch (e) { log(`jupiter live: ${(e as Error).message}`); }
    await sleep(4000);
  }
}
