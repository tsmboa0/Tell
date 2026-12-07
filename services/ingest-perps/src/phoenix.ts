// Phoenix Perps (Ellipsis Labs; program EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih) via its public API https://perp-api.phoenix.trade
// The program runs ~14M tx/day (mostly market-maker quoting), so crawling it over RPC is not viable. Instead:
//   live     public websocket "trades" channel per market (taker = trader account PDA); new takers are resolved to their
//            owning wallet (bytes 56..88 of the trader account, 1 RPC credit, cached) and get their history backfilled.
//   history  one getProgramAccounts call lists every trader account with its owner; each owner's full fill history comes
//            from /trader/{wallet}/trades-history (free). Market-level OHLCV comes from /candles.
// perp_trades holds taker flow: history fills are aggregated per (market, slot, slotIndex) so they share ids with live rows.
import type { ClickHouseClient } from "@clickhouse/client";
import bs58 from "bs58";
import { fetchRetry, insert, log, sleep } from "./store.js";

export const PROGRAM = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
const API = "https://perp-api.phoenix.trade";
const WS = "wss://perp-api.phoenix.trade/v1/ws";
const VENUE = "phoenix";
const TRADER_ACCOUNT_SIZE = 5360;
const OWNER_OFFSET = 56;
const RPC = () => `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
const market = (symbol: string) => `${symbol}-PERP`;
const num = (s: unknown) => { const n = Number(s); return Number.isFinite(n) ? n : 0; };

async function api<T>(path: string): Promise<T | null> {
  const r = await fetchRetry(`${API}${path}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`phoenix ${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

let credits = 0, calls = 0;
async function rpc<T>(method: string, params: unknown[], cost = 1): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(RPC(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as { result?: T; error?: { message: string } };
      if (j.error) throw new Error(j.error.message);
      calls++; credits += cost; return j.result as T;
    } catch (e) { if (attempt >= 10) throw e; await sleep(Math.min(30_000, 500 * 2 ** attempt)); }
  }
}
async function flushUsage(ch: ClickHouseClient) {
  if (!calls) return;
  await insert(ch, "rpc_usage", [{ ts: Math.floor(Date.now() / 1000), method: "phoenix", calls, credits }]); calls = 0; credits = 0;
}

export async function markets(): Promise<string[]> {
  const m = (await api<Array<{ symbol: string; marketStatus: string }>>("/exchange/markets")) ?? [];
  return m.filter((x) => x.marketStatus === "active").map((x) => x.symbol);
}

// ---------- owners ----------
async function loadOwners(ch: ClickHouseClient): Promise<Map<string, string>> {
  const rs = await ch.query({ query: "SELECT account, wallet FROM perp_accounts FINAL WHERE venue = 'phoenix'", format: "JSONEachRow" });
  return new Map(((await rs.json()) as Array<{ account: string; wallet: string }>).map((r) => [r.account, r.wallet]));
}

async function resolveOwner(account: string): Promise<string | null> {
  const v = await rpc<{ value: { owner: string; data: [string, string] } | null }>("getAccountInfo", [account, { encoding: "base64", dataSlice: { offset: OWNER_OFFSET, length: 32 } }]);
  if (!v.value || v.value.owner !== PROGRAM) return null;
  return bs58.encode(Buffer.from(v.value.data[0], "base64"));
}

/** Every trader account and its owner, in one call. */
async function allTraderAccounts(): Promise<Array<{ account: string; wallet: string }>> {
  const res = await rpc<Array<{ pubkey: string; account: { data: [string, string] } }>>("getProgramAccounts",
    [PROGRAM, { encoding: "base64", dataSlice: { offset: OWNER_OFFSET, length: 32 }, filters: [{ dataSize: TRADER_ACCOUNT_SIZE }] }], 10);
  return res.map((r) => ({ account: r.pubkey, wallet: bs58.encode(Buffer.from(r.account.data[0], "base64")) }));
}

// ---------- per-wallet history ----------
interface Fill {
  marketSymbol: string; signature: string | null; timestamp: string; slot: number; slotIndex: number; baseLotsDelta: string;
  virtualQuoteLotsDelta: string; price: string; realizedPnl: string; fees: string; liquidity: "maker" | "taker"; tradeType: string;
}

/** Aggregate a wallet's taker fills (and liquidations) into one row per (market, slot, slotIndex). */
export function historyRows(fills: Fill[], account: string, wallet: string): object[] {
  const groups = new Map<string, Fill[]>();
  for (const f of fills) {
    if (f.liquidity !== "taker" && f.tradeType !== "liquidation") continue;
    const k = `${f.marketSymbol}:${f.slot}:${f.slotIndex}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(f);
  }
  return [...groups.entries()].map(([k, fs]) => {
    // the fill price is f.price. Not virtualQuoteLotsDelta / baseLotsDelta: on a fill that reduces a position the
    // "virtual quote" is the position's cost basis, so that ratio gives the entry price, not what the fill traded at.
    const f0 = fs[0]!; const baseD = fs.reduce((s, f) => s + num(f.baseLotsDelta), 0);
    const base = Math.abs(baseD); const w = fs.reduce((s, f) => s + Math.abs(num(f.baseLotsDelta)), 0);
    const px = w ? fs.reduce((s, f) => s + Math.abs(num(f.baseLotsDelta)) * num(f.price), 0) / w : num(f0.price); const quote = base * px;
    return {
      venue: VENUE, market: market(f0.marketSymbol), block_time: Math.floor(Date.parse(f0.timestamp) / 1000), id: `${VENUE}:${k.split(":").slice(1).join(":")}:${f0.marketSymbol}`,
      tx: f0.signature ?? "", slot: f0.slot, kind: fs.some((f) => f.tradeType === "liquidation") ? "liquidation" : "fill", side: baseD >= 0 ? "long" : "short",
      account, wallet, base, notional_usd: quote, price: px,
      fee_usd: fs.reduce((s, f) => s + num(f.fees), 0), pnl_usd: fs.reduce((s, f) => s + num(f.realizedPnl), 0),
    };
  });
}

async function backfillWallet(ch: ClickHouseClient, wallet: string, account: string): Promise<number> {
  let cursor: string | null = null; let n = 0;
  for (let page = 0; page < 100; page++) {   // cap: 100 x 500 fills per wallet (bots can have millions)
    const q = new URLSearchParams({ pdaIndex: "0", limit: "500" }); if (cursor) q.set("cursor", cursor);
    const r = await api<{ data: Fill[]; nextCursor?: string | null; hasMore?: boolean }>(`/trader/${wallet}/trades-history?${q}`);
    if (!r || !r.data.length) break;
    const rows = historyRows(r.data, account, wallet); await insert(ch, "perp_trades", rows); n += rows.length;
    if (r.hasMore === false || !r.nextCursor || r.nextCursor === cursor) break;
    cursor = r.nextCursor;
  }
  await insert(ch, "perp_history_progress", [{ venue: VENUE, wallet, done: 1, trades: n }]);
  return n;
}

// ---------- candles ----------
async function candles(ch: ClickHouseClient, symbols: string[], resolution: "1d" | "1h", limit: number) {
  for (const s of symbols) {
    const c = (await api<Array<{ time: number; open: number; high: number; low: number; close: number; volumeQuote: number; tradeCount: number }>>(`/candles?symbol=${s}&timeframe=${resolution}&limit=${limit}`)) ?? [];
    await insert(ch, "perp_candles", c.map((x) => ({ venue: VENUE, market: market(s), resolution, ts: Math.floor(x.time / 1000), open: x.open, high: x.high, low: x.low, close: x.close, volume_usd: x.volumeQuote, trades: x.tradeCount })));
    await sleep(120);
  }
}

/** History: candles for every market, then every trader's fills (resumable per wallet). */
export async function phoenixHistory(ch: ClickHouseClient): Promise<void> {
  const symbols = await markets();
  log(`phoenix: ${symbols.length} markets; candles…`);
  await candles(ch, symbols, "1d", 1000); await candles(ch, symbols, "1h", 1000);
  const accounts = await allTraderAccounts();
  await insert(ch, "perp_accounts", accounts.map((a) => ({ venue: VENUE, ...a })));
  const doneRs = await ch.query({ query: "SELECT wallet FROM perp_history_progress FINAL WHERE venue = 'phoenix' AND done = 1", format: "JSONEachRow" });
  const done = new Set(((await doneRs.json()) as Array<{ wallet: string }>).map((r) => r.wallet));
  const todo = accounts.filter((a) => !done.has(a.wallet));
  log(`phoenix: ${accounts.length.toLocaleString()} trader accounts, ${todo.length.toLocaleString()} wallets to backfill`);
  let i = 0, rows = 0, withTrades = 0; const t0 = Date.now(); let last = 0;
  await Promise.all(Array.from({ length: Number(process.env.PHX_CONCURRENCY || 4) }, async () => {
    while (i < todo.length) {
      const a = todo[i++]!;
      try { const n = await backfillWallet(ch, a.wallet, a.account); rows += n; if (n) withTrades++; }
      catch (e) { log(`phoenix: ${a.wallet.slice(0, 6)}…: ${(e as Error).message}`); }
      if (Date.now() - last > 60_000) { last = Date.now(); await flushUsage(ch); log(`phoenix: ${i.toLocaleString()}/${todo.length.toLocaleString()} wallets, ${withTrades.toLocaleString()} traded, ${rows.toLocaleString()} trades (${(i / ((Date.now() - t0) / 1000)).toFixed(1)}/s)`); }
    }
  }));
  await flushUsage(ch);
  log(`phoenix: history done: ${withTrades.toLocaleString()} wallets with trades, ${rows.toLocaleString()} taker trades`);
}

// ---------- live ----------
interface WsTrade { slot: string; slotIndex: number; timestamp: string; symbol: string; taker: string; side: "bid" | "ask"; quoteLotsFilled: string; feeInQuoteLots: string; baseAmount: number; quoteAmount: number }

export function liveRow(t: WsTrade, wallet: string) {
  const lots = num(t.quoteLotsFilled);
  return {
    venue: VENUE, market: market(t.symbol), block_time: num(t.timestamp), id: `${VENUE}:${t.slot}:${t.slotIndex}:${t.symbol}`, tx: "", slot: num(t.slot),
    kind: "fill", side: t.side === "bid" ? "long" : "short", account: t.taker, wallet, base: t.baseAmount, notional_usd: t.quoteAmount,
    price: t.baseAmount ? t.quoteAmount / t.baseAmount : 0, fee_usd: lots ? (num(t.feeInQuoteLots) * t.quoteAmount) / lots : 0,
  };
}

export async function phoenixLive(ch: ClickHouseClient): Promise<never> {
  const owners = await loadOwners(ch);
  const pending: object[] = []; const queue: string[] = []; const queued = new Set<string>();
  let symbols = await markets(); let seen = 0;
  log(`phoenix live: ${symbols.length} markets, ${owners.size.toLocaleString()} known trader accounts`);

  // new takers: resolve owner, then backfill their history (one at a time; the API is free, the owner lookup is 1 credit)
  void (async () => {
    for (;;) {
      const acct = queue.shift();
      if (!acct) { await sleep(2000); continue; }
      try {
        const wallet = await resolveOwner(acct);
        if (wallet) { owners.set(acct, wallet); await insert(ch, "perp_accounts", [{ venue: VENUE, account: acct, wallet }]); await backfillWallet(ch, wallet, acct); }
      } catch (e) { log(`phoenix live: resolve ${acct.slice(0, 6)}…: ${(e as Error).message}`); }
      await flushUsage(ch);
    }
  })();

  // flush trades every 3s; refresh hourly candles + markets every 30 min
  setInterval(() => { const rows = pending.splice(0); if (rows.length) void insert(ch, "perp_trades", rows).catch((e) => log(`phoenix live insert: ${e.message}`)); }, 3000);
  setInterval(() => { void (async () => { symbols = await markets(); await candles(ch, symbols, "1h", 3); await candles(ch, symbols, "1d", 2); })().catch((e) => log(`phoenix candles: ${e.message}`)); }, 1800_000);
  setInterval(() => { log(`phoenix live: ${seen} trades in the last 10 min, ${queue.length} takers queued`); seen = 0; }, 600_000);

  for (let attempt = 0; ; attempt++) {
    await new Promise<void>((resolve) => {
      const ws = new WebSocket(WS); let lastMsg = Date.now();
      const watchdog = setInterval(() => { if (Date.now() - lastMsg > 180_000) { log("phoenix live: feed silent 3 min; reconnecting"); ws.close(); } }, 30_000);
      ws.onopen = () => { attempt = 0; for (const s of symbols) ws.send(JSON.stringify({ type: "subscribe", subscription: { channel: "trades", symbol: s } })); };
      ws.onmessage = (e) => {
        lastMsg = Date.now();
        const m = JSON.parse(String(e.data)) as { channel?: string; trades?: WsTrade[] };
        if (m.channel !== "trades" || !m.trades) return;
        for (const t of m.trades) {
          const wallet = owners.get(t.taker) ?? "";
          pending.push(liveRow(t, wallet)); seen++;
          if (!wallet && !queued.has(t.taker)) { queued.add(t.taker); queue.push(t.taker); }
        }
      };
      ws.onerror = () => { /* onclose follows */ };
      ws.onclose = () => { clearInterval(watchdog); resolve(); };
    });
    const wait = Math.min(60_000, 2000 * 2 ** Math.min(attempt, 5));
    log(`phoenix live: socket closed; reconnecting in ${wait / 1000}s`); await sleep(wait);
  }
}
