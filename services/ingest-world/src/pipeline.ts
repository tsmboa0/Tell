// Signature queue -> getTransaction -> decode -> registry -> ClickHouse / Postgres, in batches.

import { decodeTransaction, GET_TRANSACTION_CONFIG, type DecodeResult, type RpcTransaction } from "@tell/world-decoder";
import { config } from "./config.js";
import type { Registry } from "./registry.js";
import type { Rpc } from "./rpc.js";
import { insertRows, type Stores } from "./store.js";

const iso = (unix: number | null) => new Date((unix ?? Date.now() / 1000) * 1000).toISOString();

/** Bounded set of recently processed signatures, so live + sweep + backfill never double-fetch. */
class SeenSet {
  private set = new Set<string>();
  constructor(private readonly max = 300_000) {}
  has(s: string) { return this.set.has(s); }
  add(s: string) {
    this.set.add(s);
    if (this.set.size > this.max) { const first = this.set.values().next().value; if (first) this.set.delete(first); }
  }
}

export interface PipelineStats { fetched: number; trades: number; fills: number; events: number; resolutions: number; skippedFailed: number; errors: number; newMints: number }

export class Pipeline {
  private queue: string[] = [];
  private seen = new SeenSet();
  private active = 0;
  private fillRows: object[] = [];
  private eventRows: object[] = [];
  private priceRows: object[] = [];
  private resolutions: Array<{ account: string; bps: number; signature: string; operator: string; at: number }> = [];
  private linkRows: Array<{ a: string; b: string; kind: string; signature: string }> = [];
  private wallets = new Map<string, number>(); // address -> latest block time
  private flushing: Promise<void> | null = null;
  stats: PipelineStats = { fetched: 0, trades: 0, fills: 0, events: 0, resolutions: 0, skippedFailed: 0, errors: 0, newMints: 0 };
  lastBlockTime = 0;

  constructor(private readonly rpc: Rpc, private readonly stores: Stores, private readonly registry: Registry) {}

  enqueue(signature: string): boolean {
    if (this.seen.has(signature)) return false;
    this.seen.add(signature);
    this.queue.push(signature);
    this.pump();
    return true;
  }

  get backlog() { return this.queue.length + this.active; }

  private pump(): void {
    while (this.active < config.concurrency && this.queue.length > 0) {
      const sig = this.queue.shift()!;
      this.active++;
      this.processOne(sig)
        .catch((e) => { this.stats.errors++; console.warn(`pipeline: ${sig.slice(0, 12)}… ${(e as Error).message}`); })
        .finally(() => { this.active--; this.pump(); });
    }
  }

  private async processOne(signature: string): Promise<void> {
    const tx = await this.rpc.call<RpcTransaction | null>("getTransaction", [signature, GET_TRANSACTION_CONFIG]);
    this.stats.fetched++;
    if (!tx) return;
    if (tx.blockTime) this.lastBlockTime = Math.max(this.lastBlockTime, tx.blockTime);
    const r = decodeTransaction(tx);
    if (r.kind === "failed") { this.stats.skippedFailed++; return; }
    if (r.warnings.length) console.warn(`decode ${signature.slice(0, 12)}…: ${r.warnings.join("; ")}`);
    await this.collect(r, tx);
    if (this.fillRows.length + this.eventRows.length + this.priceRows.length >= 500) await this.flush();
  }

  private async collect(r: DecodeResult, tx: RpcTransaction): Promise<void> {
    // Market ids named in the transaction itself come first: they survive the mint being closed.
    for (const [mint, authority] of Object.entries(r.mintAuthorities)) await this.registry.learnAuthority(mint, authority);
    // Resolve every mint: mints disappear after settlement, so this is the only chance.
    for (const mint of r.mintsSeen) {
      if (!this.registry.get(mint)) this.stats.newMints++;
      await this.registry.resolve(mint);
    }
    const marketOf = (mint: string | null) => (mint ? this.registry.get(mint)?.marketId ?? `mint:${mint}` : "");

    for (const f of r.fills) {
      const m = this.registry.get(f.outcomeMint);
      const side = m?.side ?? "OTHER";
      const price = Number(f.price);
      const gross = Number(f.cashGross);
      this.fillRows.push({
        id: f.id, signature: f.signature, slot: f.slot, block_time: iso(f.blockTime), leg: f.leg,
        market_id: marketOf(f.outcomeMint), outcome_mint: f.outcomeMint, outcome_label: m?.label ?? "",
        outcome_side: side, side: f.side, taker: f.taker, payer: f.payer, maker: f.maker ?? "",
        maker_program: f.makerProgram ?? "", route: f.route, qty: f.qty, minted_qty: f.mintedQty,
        inventory_qty: f.inventoryQty, price: f.price, effective_price: f.effectivePrice,
        implied_yes: side === "NO" ? (1 - price).toFixed(8) : f.price,
        notional_usd: f.cashGross, fee_usd: f.fees,
        fee_bps: gross > 0 ? Math.round((Number(f.fees) / gross) * 10_000) : 0,
        paid_with_mint: f.paidWith?.mint ?? "", swap_source: f.swapSource ?? "", needs_review: f.needsReview ? 1 : 0,
      });
      for (const w of [f.taker, f.payer]) this.wallets.set(w, Math.max(this.wallets.get(w) ?? 0, f.blockTime ?? 0));
      this.stats.fills++;
    }
    if (r.kind === "trade") this.stats.trades++;

    for (const e of r.events) {
      const mint = e.mint ?? e.newMints?.[0] ?? null;
      const account = e.marketAccount ?? (mint ? this.registry.get(mint)?.authority ?? "" : "");
      const marketId = mint ? marketOf(mint) : (account && this.registry.marketIdForAccount(account)) || "";
      if (e.kind === "post_prices") {
        this.priceRows.push({
          id: e.id, signature: e.signature, block_time: iso(e.blockTime), market_id: marketId, market_onchain: account,
          feed_id: e.feedId, window_start: new Date(e.windowStart!).toISOString(), window_end: new Date(e.windowEnd!).toISOString(),
          open_raw: e.openRaw, close_raw: e.closeRaw, operator: e.wallet ?? "",
        });
      } else if (e.kind !== "close_market") {
        this.eventRows.push({
          id: e.id, signature: e.signature, slot: e.slot, block_time: iso(e.blockTime), market_id: marketId,
          market_onchain: account, kind: e.kind, wallet: e.wallet ?? "", mint: mint ?? "", amount: e.amount,
          outcome_bps: e.outcomeBps ?? null,
        });
      }
      if (e.kind === "determine_outcome") {
        this.resolutions.push({ account, bps: e.outcomeBps!, signature: e.signature, operator: e.wallet ?? "", at: e.blockTime ?? 0 });
        this.stats.resolutions++;
      }
      this.stats.events++;
    }
    for (const l of r.links) this.linkRows.push(l);
    void tx;
  }

  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      const fills = this.fillRows.splice(0); const events = this.eventRows.splice(0);
      const prices = this.priceRows.splice(0); const resolutions = this.resolutions.splice(0);
      const links = this.linkRows.splice(0); const wallets = [...this.wallets.entries()]; this.wallets.clear();
      await insertRows(this.stores.ch, "world_fills", fills);
      await insertRows(this.stores.ch, "world_market_events", events);
      await insertRows(this.stores.ch, "world_price_posts", prices);
      for (const r of resolutions) {
        await this.stores.pg.query(
          `INSERT INTO market_resolutions (onchain_id, outcome_bps, signature, operator, resolved_at)
           VALUES ($1,$2,$3,$4,to_timestamp($5)) ON CONFLICT (onchain_id) DO NOTHING`,
          [r.account, r.bps, r.signature, r.operator, r.at]);
        await this.stores.pg.query(
          `UPDATE markets SET status = 'resolved', resolved_outcome = $2, resolved_tx = $3, resolves_at = to_timestamp($4), updated_at = now()
           WHERE onchain_id = $1 AND status <> 'resolved'`,
          [r.account, r.bps === 10000 ? "YES" : r.bps === 0 ? "NO" : `BPS:${r.bps}`, r.signature, r.at]);
      }
      if (wallets.length) {
        await this.stores.pg.query(
          `INSERT INTO wallets (address, first_seen, last_seen)
           SELECT a, to_timestamp(t), to_timestamp(t) FROM unnest($1::text[], $2::float8[]) AS x(a, t)
           ON CONFLICT (address) DO UPDATE SET first_seen = LEAST(wallets.first_seen, EXCLUDED.first_seen),
             last_seen = GREATEST(wallets.last_seen, EXCLUDED.last_seen), updated_at = now()`,
          [wallets.map(([a]) => a), wallets.map(([, t]) => t)],
        );
      }
      if (links.length) {
        await this.stores.pg.query(
          `INSERT INTO entity_links (a, b, kind, weight, evidence)
           SELECT a, b, k, 0.99, jsonb_build_object('signature', s) FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS x(a, b, k, s)
           ON CONFLICT (a, b, kind) DO NOTHING`,
          [links.map((l) => l.a), links.map((l) => l.b), links.map((l) => l.kind), links.map((l) => l.signature)],
        );
      }
    })().finally(() => { this.flushing = null; });
    return this.flushing;
  }

  /**
   * History mode: fetch a batch concurrently, then decode and collect strictly in slot order,
   * so a market's creation is always processed before its trades.
   */
  async processOrdered(signatures: string[]): Promise<void> {
    const txs: Array<RpcTransaction | null> = new Array(signatures.length).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < signatures.length) {
        const i = next++;
        // Never skip a transaction: if the network or the provider is down, wait and retry until it's back.
        // Only a genuine RPC error for this signature (not a connection problem) is logged and skipped.
        for (let attempt = 0; ; attempt++) {
          try {
            txs[i] = await this.rpc.call<RpcTransaction | null>("getTransaction", [signatures[i], GET_TRANSACTION_CONFIG]);
            this.stats.fetched++;
            break;
          } catch (e) {
            const msg = (e as Error).message;
            const transient = (e as Error).name === "TypeError" || /HTTP (429|5\d\d)|fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|socket|network/i.test(msg);
            if (!transient) { this.stats.errors++; console.warn(`history fetch ${signatures[i]!.slice(0, 12)}…: ${msg}`); break; }
            const wait = Math.min(60_000, 2_000 * 2 ** Math.min(attempt, 5));
            if (attempt % 5 === 0) console.warn(`history: connection problem (${msg}); retrying in ${wait / 1000}s, nothing will be skipped`);
            await new Promise((r) => setTimeout(r, wait));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: config.concurrency }, worker));
    const ordered = txs.filter((t): t is RpcTransaction => !!t).sort((a, b) => a.slot - b.slot);
    const decoded = ordered.map((tx) => ({ tx, r: decodeTransaction(tx) }));

    // Market ids first, in slot order (creations before trades), then resolve every new mint of the batch in
    // parallel. Collecting afterwards hits only the cache, so the strict ordering costs no network time.
    for (const { r } of decoded) {
      for (const [mint, authority] of Object.entries(r.mintAuthorities)) await this.registry.learnAuthority(mint, authority);
    }
    const fresh = [...new Set(decoded.flatMap(({ r }) => r.mintsSeen))].filter((m) => !this.registry.get(m));
    this.stats.newMints += fresh.length;
    let k = 0;
    await Promise.all(Array.from({ length: 16 }, async () => {
      while (k < fresh.length) {
        const m = fresh[k++]!;
        try { await this.registry.resolve(m); } catch (e) { console.warn(`registry ${m.slice(0, 10)}…: ${(e as Error).message}`); }
      }
    }));

    for (const { tx, r } of decoded) {
      this.seen.add(tx.transaction.signatures[0]!);
      if (tx.blockTime) this.lastBlockTime = Math.max(this.lastBlockTime, tx.blockTime);
      if (r.kind === "failed") { this.stats.skippedFailed++; continue; }
      await this.collect(r, tx);
    }
    await this.flush();
  }

  /** Wait until the queue is empty and everything is written. */
  async drain(): Promise<void> {
    while (this.backlog > 0) await new Promise((r) => setTimeout(r, 200));
    await this.flush();
  }
}
