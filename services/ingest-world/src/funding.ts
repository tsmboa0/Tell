// Funding trails: who sent each wallet its SOL / CASH / USDC / USDT, and how old the wallet is on Solana.
// Frugal by design: only queued wallets are checked, and each costs ~6-12 credits
// (one signature page, its first transactions, and the week before its first World trade).

import { CASH_MINT, DFLOW_PROGRAM, GET_TRANSACTION_CONFIG, WORLD_PROGRAM, type RpcTransaction } from "@tell/world-decoder";
import type { Rpc } from "./rpc.js";
import type { Stores } from "./store.js";

const ASSETS: Record<string, string> = {
  [CASH_MINT]: "CASH",
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
};
const MIN_SOL = 0.01;       // ignore dust and rent refunds
const PAGES = 3;            // signature pages to read (3,000 txs); beyond that the wallet is "established"
const HUB_TXS_PER_DAY = 2_000; // a funder busier than this is an exchange or service, never a link
const SERVICE_TYPES = /exchange|centralized|market maker|bridge|defi|swap|aggregator|validator|treasury|system|program|oracle|tools|casino|gambling|payment|custod|scam|hack|exploit|rug/i;

type Sig = { signature: string; blockTime: number | null; err: unknown };

export interface FundingEvent { funder: string; asset: string; amount: number; signature: string; blockTime: number }

/** Pure: inbound funding to `wallet` in one transaction. Exported for tests. */
export function inboundFunding(tx: RpcTransaction, wallet: string): FundingEvent[] {
  const meta = tx.meta;
  if (!meta || meta.err) return [];
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? { pubkey: k, signer: false } : k));
  const signers = keys.filter((k) => k.signer).map((k) => k.pubkey);
  if (signers.includes(wallet)) return [];                      // self-initiated: swaps and own transfers, not funding
  const programs = new Set(tx.transaction.message.instructions.map((i) => i.programId));
  const inner = (meta.innerInstructions ?? []).flatMap((g) => g.instructions.map((i) => i.programId));
  if (programs.has(WORLD_PROGRAM) || programs.has(DFLOW_PROGRAM) || inner.includes(WORLD_PROGRAM)) return []; // trades, redemptions
  const out: FundingEvent[] = [];
  const t = tx.blockTime ?? 0;
  const sig = tx.transaction.signatures[0]!;

  // SOL: the wallet's lamports went up and someone else signed (the fee payer is the sender)
  const wi = keys.findIndex((k) => k.pubkey === wallet);
  const pre = (meta as unknown as { preBalances?: number[] }).preBalances;
  const post = (meta as unknown as { postBalances?: number[] }).postBalances;
  if (wi >= 0 && pre && post) {
    const d = (post[wi]! - pre[wi]!) / 1e9;
    if (d >= MIN_SOL && signers[0]) out.push({ funder: signers[0], asset: "SOL", amount: d, signature: sig, blockTime: t });
  }
  // Tokens: the wallet's CASH/USDC/USDT went up; the sender is the owner whose same-mint balance went down most
  const byIdx = new Map<number, { pre?: { mint: string; owner?: string; amt: bigint; dec: number }; post?: { mint: string; owner?: string; amt: bigint; dec: number } }>();
  for (const b of meta.preTokenBalances ?? []) byIdx.set(b.accountIndex, { ...byIdx.get(b.accountIndex), pre: { mint: b.mint, owner: b.owner, amt: BigInt(b.uiTokenAmount.amount), dec: b.uiTokenAmount.decimals } });
  for (const b of meta.postTokenBalances ?? []) byIdx.set(b.accountIndex, { ...byIdx.get(b.accountIndex), post: { mint: b.mint, owner: b.owner, amt: BigInt(b.uiTokenAmount.amount), dec: b.uiTokenAmount.decimals } });
  const deltas = new Map<string, bigint>(); const dec = new Map<string, number>();
  for (const { pre: a, post: b } of byIdx.values()) {
    const r = b ?? a!; if (!ASSETS[r.mint] || !r.owner) continue;
    const k = `${r.owner}|${r.mint}`;
    deltas.set(k, (deltas.get(k) ?? 0n) + (b?.amt ?? 0n) - (a?.amt ?? 0n));
    dec.set(r.mint, r.dec);
  }
  for (const [k, d] of deltas) {
    const [owner, mint] = k.split("|") as [string, string];
    if (owner !== wallet || d <= 0n) continue;
    const sender = [...deltas.entries()].filter(([k2, d2]) => k2.endsWith(`|${mint}`) && d2 < 0n && !k2.startsWith(`${wallet}|`))
      .sort((a, b) => (a[1] < b[1] ? -1 : 1))[0];
    const funder = sender ? sender[0].split("|")[0]! : signers[0];
    if (funder) out.push({ funder, asset: ASSETS[mint]!, amount: Number(d) / 10 ** (dec.get(mint) ?? 6), signature: sig, blockTime: t });
  }
  return out;
}

export class Funding {
  private hubCache = new Map<string, boolean>();
  constructor(private readonly rpc: Rpc, private readonly stores: Stores) {}

  /**
   * Is this funder an exchange / service (never links wallets) rather than a person?
   *   1. known_addresses (seeded World accounts, earlier verdicts)
   *   2. Helius Wallet Identity label (exchanges, market makers, bridges, DeFi, ...)
   *   3. behaviour: thousands of transactions a day
   * A person-like funder that seeded many wallets is NOT a hub: it becomes a funding family (classifyFanout).
   */
  async isHub(address: string): Promise<boolean> {
    const hit = this.hubCache.get(address);
    if (hit !== undefined) return hit;
    const { rows } = await this.stores.pg.query<{ role: string }>("SELECT role FROM known_addresses WHERE address = $1", [address]);
    if (rows[0]) { const hub = rows[0].role === "hub" || rows[0].role === "service"; this.hubCache.set(address, hub); return hub; }

    const ident = (await this.identify([address]))[address];
    if (ident && SERVICE_TYPES.test(`${ident.type} ${ident.category}`)) {
      await this.saveRole(address, "service", ident.name, ident.category, "helius-identity");
      this.hubCache.set(address, true);
      return true;
    }
    const sigs = await this.rpc.call<Sig[]>("getSignaturesForAddress", [address, { limit: 1000 }]);
    let hub = false; let perDay = 0;
    if (sigs.length === 1000) {
      const span = ((sigs[0]!.blockTime ?? 0) - (sigs[999]!.blockTime ?? 0)) / 86400;
      perDay = 1000 / Math.max(span, 1e-6);
      hub = perDay > HUB_TXS_PER_DAY;
    }
    await this.saveRole(address, hub ? "hub" : "wallet", ident?.name ?? (hub ? "high-activity account (exchange or service)" : null),
      ident?.category ?? null, "learned", { txs_per_day: Math.round(perDay) });
    this.hubCache.set(address, hub);
    return hub;
  }

  private async saveRole(address: string, role: string, name: string | null, category: string | null, source: string, behaviour?: object) {
    await this.stores.pg.query(
      `INSERT INTO known_addresses (address, role, name, category, source, behaviour, identity_checked_at) VALUES ($1,$2,$3,$4,$5,$6,now())
       ON CONFLICT (address) DO UPDATE SET role = CASE WHEN known_addresses.source = 'seed' THEN known_addresses.role ELSE EXCLUDED.role END,
         name = COALESCE(EXCLUDED.name, known_addresses.name), category = COALESCE(EXCLUDED.category, known_addresses.category),
         behaviour = COALESCE(known_addresses.behaviour, '{}'::jsonb) || COALESCE(EXCLUDED.behaviour, '{}'::jsonb),
         identity_checked_at = now(), seen_count = known_addresses.seen_count + 1, last_seen = now()`,
      [address, role, name, category, source, behaviour ? JSON.stringify(behaviour) : null],
    );
  }

  /** Helius Wallet Identity (beta, paid plans): labels for known entities, up to 100 per request. */
  async identify(addresses: string[]): Promise<Record<string, { type: string; name: string; category: string }>> {
    const out: Record<string, { type: string; name: string; category: string }> = {};
    for (let i = 0; i < addresses.length; i += 100) {
      try {
        const res = await fetch(`https://api.helius.xyz/v1/wallet/batch-identity?api-key=${process.env.HELIUS_API_KEY}`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ addresses: addresses.slice(i, i + 100) }),
        });
        this.identityCalls++;
        if (!res.ok) continue;
        const arr = (await res.json()) as Array<{ address: string | null; type?: string; name?: string; category?: string }>;
        for (const r of arr) if (r.address && r.type && r.type !== "unknown") out[r.address] = { type: r.type, name: r.name ?? "", category: r.category ?? "" };
      } catch { /* identity is optional: fall back to behaviour */ }
    }
    return out;
  }
  identityCalls = 0;

  /** Re-label learned addresses with Helius identity (exchanges / bridges our behaviour check can miss). */
  async refreshIdentities(log?: (s: string) => void): Promise<number> {
    const { rows } = await this.stores.pg.query<{ address: string }>(
      "SELECT address FROM known_addresses WHERE source = 'learned' AND (category IS NULL) AND role IN ('wallet','fanout','hub')");
    const ids = await this.identify(rows.map((r) => r.address));
    let changed = 0;
    for (const [address, id] of Object.entries(ids)) {
      const service = SERVICE_TYPES.test(`${id.type} ${id.category}`);
      await this.saveRole(address, service ? "service" : "wallet", id.name, id.category, "helius-identity");
      this.hubCache.set(address, service);
      changed++;
    }
    log?.(`identity: ${changed} of ${rows.length} learned addresses labelled by Helius`);
    return changed;
  }

  /**
   * Funders that seeded many wallets: service or person? Samples 25 recent transactions. Many distinct depositors
   * means a service (role 'service'); otherwise a person-like "fan-out" funder (role 'fanout'), which forms a family.
   */
  async classifyFanout(minFunded = 10, limit = 50, log?: (s: string) => void): Promise<number> {
    const { rows } = await this.stores.pg.query<{ funder: string; n: string }>(
      `SELECT f.funder, count(DISTINCT f.wallet) AS n FROM wallet_funding f
       LEFT JOIN known_addresses k ON k.address = f.funder
       WHERE coalesce(k.role, 'wallet') = 'wallet' AND (k.behaviour IS NULL OR NOT k.behaviour ? 'inbound_senders')
       GROUP BY f.funder HAVING count(DISTINCT f.wallet) >= $1 ORDER BY n DESC LIMIT $2`, [minFunded, limit]);
    for (const { funder, n } of rows) {
      const sigs = await this.rpc.call<Sig[]>("getSignaturesForAddress", [funder, { limit: 25 }]);
      const senders = new Set<string>(); const recipients = new Set<string>();
      for (const s of sigs.filter((x) => !x.err)) {
        const tx = await this.rpc.call<RpcTransaction | null>("getTransaction", [s.signature, GET_TRANSACTION_CONFIG]);
        if (!tx) continue;
        for (const e of inboundFunding(tx, funder)) senders.add(e.funder);
        const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
        if (keys[0] === funder) for (const k of keys.slice(1, 3)) recipients.add(k);
      }
      const service = senders.size >= 10;
      await this.saveRole(funder, service ? "service" : "fanout", service ? "many depositors (likely exchange or service)" : null, null, "learned",
        { inbound_senders: senders.size, outbound_recipients: recipients.size, wallets_funded_seen: Number(n) });
      this.hubCache.set(funder, service);
      log?.(`fan-out funder ${funder.slice(0, 8)}…: funded ${n} wallets, ${senders.size} distinct depositors → ${service ? "service" : "person-like (family)"}`);
    }
    return rows.length;
  }

  async lookup(wallet: string): Promise<number> {
    // first World activity (as taker or payer)
    const rs = await this.stores.ch.query({
      query: "SELECT toUnixTimestamp(min(block_time)) AS t FROM world_fills WHERE taker = {w:String} OR payer = {w:String}",
      query_params: { w: wallet }, format: "JSONEachRow",
    });
    const firstWorld = Number(((await rs.json()) as Array<{ t: string }>)[0]?.t ?? 0) || null;

    const sigs: Sig[] = [];
    let before: string | undefined;
    for (let p = 0; p < PAGES; p++) {
      const opts: Record<string, unknown> = { limit: 1000 };
      if (before) opts.before = before;
      const page = await this.rpc.call<Sig[]>("getSignaturesForAddress", [wallet, opts]);
      sigs.push(...page);
      if (page.length < 1000) break;
      before = page[page.length - 1]!.signature;
    }
    const established = sigs.length >= PAGES * 1000;
    const oldest = sigs[sigs.length - 1];

    // which transactions to read: the wallet's first 3 (creation funding) + up to 8 in the week before its first World trade
    const ok = sigs.filter((s) => !s.err);
    const pick = new Set<string>();
    if (!established) ok.slice(-3).forEach((s) => pick.add(s.signature));
    if (firstWorld) ok.filter((s) => (s.blockTime ?? 0) < firstWorld && (s.blockTime ?? 0) >= firstWorld - 7 * 86400)
      .slice(0, 8).forEach((s) => pick.add(s.signature));

    const events: FundingEvent[] = [];
    for (const sig of pick) {
      const tx = await this.rpc.call<RpcTransaction | null>("getTransaction", [sig, GET_TRANSACTION_CONFIG]);
      if (tx) events.push(...inboundFunding(tx, wallet));
    }

    await this.stores.pg.query(
      `INSERT INTO wallet_profile (address, first_tx_at, tx_count_est, established, first_world_at, funding_checked_at)
       VALUES ($1, to_timestamp($2), $3, $4, to_timestamp($5), now())
       ON CONFLICT (address) DO UPDATE SET first_tx_at = EXCLUDED.first_tx_at, tx_count_est = EXCLUDED.tx_count_est,
         established = EXCLUDED.established, first_world_at = EXCLUDED.first_world_at, funding_checked_at = now()`,
      [wallet, established ? null : oldest?.blockTime ?? null, sigs.length, established, firstWorld],
    );
    for (const e of events) {
      const minutes = firstWorld ? (firstWorld - e.blockTime) / 60 : null;
      await this.stores.pg.query(
        `INSERT INTO wallet_funding (wallet, funder, asset, amount, signature, block_time, minutes_before_first_world)
         VALUES ($1,$2,$3,$4,$5,to_timestamp($6),$7) ON CONFLICT DO NOTHING`,
        [wallet, e.funder, e.asset, e.amount, e.signature, e.blockTime, minutes],
      );
      // record funding links from person-like funders only; intel decides owner-merge (1-2 seeded wallets) vs family (3+)
      if (!(await this.isHub(e.funder))) {
        const recent = minutes != null && minutes >= 0 && minutes <= 7 * 24 * 60;
        await this.stores.pg.query(
          `INSERT INTO entity_links (a, b, kind, weight, evidence) VALUES ($1, $2, 'funded_by', $3, $4)
           ON CONFLICT (a, b, kind) DO UPDATE SET weight = GREATEST(entity_links.weight, EXCLUDED.weight)`,
          [wallet, e.funder, recent ? 0.85 : 0.6,
           JSON.stringify({ signature: e.signature, asset: e.asset, amount: e.amount, minutes_before_first_world: minutes })],
        );
      }
    }
    return events.length;
  }

  /** Drain the queue, highest priority first. */
  /** minPriority: live mode only takes urgent requests (signal engine, priority > 0); batch leftovers wait for `funding`. */
  async processQueue(limit = 50, log?: (s: string) => void, minPriority = 0): Promise<number> {
    const { rows } = await this.stores.pg.query<{ address: string }>(
      "SELECT address FROM funding_queue WHERE priority >= $2 ORDER BY priority DESC, queued_at LIMIT $1", [limit, minPriority]);
    let done = 0;
    for (const { address } of rows) {
      try { await this.lookup(address); done++; }
      catch (e) { log?.(`funding ${address.slice(0, 8)}…: ${(e as Error).message}`); }
      await this.stores.pg.query("DELETE FROM funding_queue WHERE address = $1", [address]);
    }
    return done;
  }
}
