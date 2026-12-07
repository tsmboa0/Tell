// Reconciliation: links on-chain market accounts to canonical market ids and applies resolutions.
// Needed because backfills see resolutions and price posts before (or without) the market's mints.
//
// 1. Learn feed id -> asset from markets where both the on-chain account and the asset are known.
// 2. Every price post (account, feed, window) then maps to updown:<ASSET>:<start>:<end>; link the account.
// 3. Apply stored resolutions to markets that now have an on-chain id.

import { decodeTransaction, GET_TRANSACTION_CONFIG, type RpcTransaction } from "@tell/world-decoder";
import type { Registry } from "./registry.js";
import type { Rpc } from "./rpc.js";
import type { Stores } from "./store.js";

export interface ReconcileResult { feeds: Record<string, string>; linked: number; resolved: number }

export async function reconcile(stores: Stores): Promise<ReconcileResult> {
  // 1. feed -> asset by majority vote over known (account, asset) pairs
  const { rows: known } = await stores.pg.query<{ onchain_id: string; asset: string }>(
    "SELECT onchain_id, settlement_spec->>'asset' AS asset FROM markets WHERE onchain_id IS NOT NULL AND settlement_spec IS NOT NULL",
  );
  const assetOf = new Map(known.map((r) => [r.onchain_id, r.asset]));
  const rs = await stores.ch.query({
    query: `SELECT market_onchain, feed_id, toUnixTimestamp64Milli(window_start) AS s, toUnixTimestamp64Milli(window_end) AS e
            FROM world_price_posts FINAL GROUP BY market_onchain, feed_id, s, e`,
    format: "JSONEachRow",
  });
  const posts = (await rs.json()) as Array<{ market_onchain: string; feed_id: string; s: string; e: string }>;

  const votes = new Map<string, Map<string, number>>();
  for (const p of posts) {
    const a = assetOf.get(p.market_onchain);
    if (!a) continue;
    const v = votes.get(p.feed_id) ?? new Map<string, number>();
    v.set(a, (v.get(a) ?? 0) + 1);
    votes.set(p.feed_id, v);
  }
  const feeds: Record<string, string> = {};
  for (const [feed, v] of votes) {
    const [best, n] = [...v.entries()].sort((x, y) => y[1] - x[1])[0]!;
    const total = [...v.values()].reduce((s, x) => s + x, 0);
    if (n >= 3 && n / total >= 0.9) feeds[feed] = best;   // only trust clear majorities
  }

  // 2. link accounts for up/down markets that lack one
  const ids: string[] = []; const accounts: string[] = [];
  for (const p of posts) {
    const asset = feeds[p.feed_id];
    if (!asset || assetOf.has(p.market_onchain)) continue;
    const iso = (ms: string) => new Date(Number(ms)).toISOString().replace(".000Z", "Z");
    ids.push(`updown:${asset}:${iso(p.s)}:${iso(p.e)}`);
    accounts.push(p.market_onchain);
  }
  let linked = 0;
  if (ids.length) {
    // Create the market from the price post if its mints were never seen (no trades in our window),
    // otherwise attach the on-chain account to the existing row.
    const specs = ids.map((id) => {
      const [, asset, start, end] = id.match(/^updown:([^:]+):(.+Z):(.+Z)$/)!;
      return { asset: asset!, start: start!, end: end! };
    });
    const r = await stores.pg.query(
      `INSERT INTO markets (id, venue, question, category, ends_at, status, series, settlement_spec, settlement_source, meta_source, onchain_id)
       SELECT x.id, 'world',
              x.asset || ' up or down, ' || to_char(x.s, 'YYYY-MM-DD HH24:MI') || '–' || to_char(x.e, 'HH24:MI') || ' UTC?',
              'crypto', x.e, 'open',
              x.asset || ' ' || CASE WHEN extract(epoch FROM x.e - x.s) >= 3600 THEN (extract(epoch FROM x.e - x.s) / 3600)::int || 'h'
                                    ELSE (extract(epoch FROM x.e - x.s) / 60)::int || 'm' END || ' up/down',
              jsonb_build_object('kind', 'price_up_down', 'asset', x.asset, 'quote', 'USD', 'comparison', 'close_gte_open',
                                 'start', x.start_iso, 'end', x.end_iso),
              'chainlink-feed:' || x.asset, 'price_post', x.acct
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS u(id, acct, asset, start_iso, end_iso),
            LATERAL (SELECT u.id, u.acct, u.asset, u.start_iso, u.end_iso,
                            (u.start_iso)::timestamptz AT TIME ZONE 'UTC' AS s, (u.end_iso)::timestamptz AT TIME ZONE 'UTC' AS e) x
       ON CONFLICT (id) DO UPDATE SET onchain_id = EXCLUDED.onchain_id, updated_at = now()
       WHERE markets.onchain_id IS NULL`,
      [ids, accounts, specs.map((s) => s.asset), specs.map((s) => s.start), specs.map((s) => s.end)],
    );
    linked = r.rowCount ?? 0;
  }

  // 3. resolutions -> markets
  const r = await stores.pg.query(
    `UPDATE markets m SET status = 'resolved',
       resolved_outcome = CASE r.outcome_bps WHEN 10000 THEN 'YES' WHEN 0 THEN 'NO' ELSE 'BPS:' || r.outcome_bps END,
       resolved_tx = r.signature, resolves_at = r.resolved_at, updated_at = now()
     FROM market_resolutions r
     WHERE m.onchain_id = r.onchain_id AND m.status <> 'resolved'`,
  );
  return { feeds, linked, resolved: r.rowCount ?? 0 };
}

// ---------------------------------------------------------------------------------------------
// On-demand discovery: a resolution (or price post) names a market account we have never seen,
// usually a long-running market created weeks ago and not traded inside our window. Its first
// transaction is the market creation, which names both outcome mints; their metadata URIs still
// answer after the mints are closed. About 3 credits per market.


const attempted = new Set<string>();

/** recentHours: only resolutions from the last N hours (live mode); history processes older ones itself. */
export async function discoverUnknownMarkets(stores: Stores, rpc: Rpc, registry: Registry, limit = 200, recentHours?: number): Promise<number> {
  const { rows } = await stores.pg.query<{ onchain_id: string }>(
    `SELECT r.onchain_id FROM market_resolutions r
     LEFT JOIN markets m ON m.onchain_id = r.onchain_id
     WHERE m.id IS NULL AND ($2::int IS NULL OR r.resolved_at > now() - make_interval(hours => $2::int))
     ORDER BY r.resolved_at DESC LIMIT $1`,
    [limit * 2, recentHours ?? null],
  );
  let found = 0;
  for (const { onchain_id: account } of rows) {
    if (attempted.has(account)) continue;
    attempted.add(account);
    if (attempted.size > 200_000) attempted.clear();
    try {
      // Walk to the oldest signature (markets have few transactions; one page is almost always enough).
      let before: string | undefined;
      let oldest: string | null = null;
      for (let page = 0; page < 5; page++) {
        const opts: Record<string, unknown> = { limit: 1000 };
        if (before) opts.before = before;
        const sigs = await rpc.call<Array<{ signature: string }>>("getSignaturesForAddress", [account, opts]);
        if (!sigs.length) break;
        oldest = sigs[sigs.length - 1]!.signature;
        if (sigs.length < 1000) break;
        before = oldest;
      }
      if (!oldest) continue;
      const tx = await rpc.call<RpcTransaction | null>("getTransaction", [oldest, GET_TRANSACTION_CONFIG]);
      if (!tx) continue;
      const r = decodeTransaction(tx);
      const mints = Object.entries(r.mintAuthorities).filter(([, a]) => a === account).map(([m]) => m);
      for (const m of mints) {
        await registry.learnAuthority(m, account);
        await registry.resolve(m);
      }
      if (mints.length) found++;
      if (--limit <= 0) break;
    } catch (e) {
      console.warn(`discover ${account.slice(0, 10)}…: ${(e as Error).message}`);
    }
  }
  return found;
}
