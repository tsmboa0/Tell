import { createClient, type ClickHouseClient } from "@clickhouse/client";
import pg from "pg";
import { buildClusters, buildFamilies, type Entity, type Link } from "./entities.js";
import { scoreAll, type RawScore } from "./skill.js";

export interface Ctx { ch: ClickHouseClient; pg: pg.Pool }

export function openCtx(): Ctx {
  return {
    ch: createClient({
      url: process.env.CLICKHOUSE_URL || "http://localhost:8123",
      username: process.env.CLICKHOUSE_USER || "tell",
      password: process.env.CLICKHOUSE_PASSWORD || "tell",
      database: process.env.CLICKHOUSE_DB || "tell",
    }),
    pg: new pg.Pool({ connectionString: process.env.DATABASE_URL || "postgres://tell:tell@localhost:5432/tell", max: 4 }),
  };
}

/** Run fn inside a transaction on a single pooled connection (BEGIN/COMMIT on the pool itself can land on different connections). */
export async function tx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try { await c.query("BEGIN"); const out = await fn(c); await c.query("COMMIT"); return out; }
  catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; }
  finally { c.release(); }
}

async function rows<T>(ch: ClickHouseClient, query: string, params: Record<string, unknown> = {}): Promise<T[]> {
  const rs = await ch.query({ query, query_params: params, format: "JSONEachRow" });
  return (await rs.json()) as T[];
}

/**
 * ClickHouse's live view of Postgres `markets`. Connection details come from DATABASE_URL; a localhost URL means
 * local Docker, where ClickHouse reaches Postgres by its compose service name. Override with CH_PG_HOST.
 */
export async function ensureDictionary(ctx: Ctx): Promise<void> {
  const u = new URL(process.env.DATABASE_URL || "postgres://tell:tell@localhost:5432/tell");
  const host = process.env.CH_PG_HOST || (["localhost", "127.0.0.1"].includes(u.hostname) ? "postgres" : u.hostname);
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const q = "SELECT id, coalesce(category, '') AS category, status, coalesce(resolved_outcome, '') AS resolved_outcome, " +
    "coalesce(series, '') AS series, coalesce(ends_at, to_timestamp(0)) AS ends_at FROM markets";
  // DROP + CREATE rather than CREATE OR REPLACE: the latter renames files, which fails on some Docker volume mounts.
  await ctx.ch.command({ query: "DROP DICTIONARY IF EXISTS markets_dict" });
  await ctx.ch.command({ query: `
    CREATE DICTIONARY markets_dict (
      id String, category String DEFAULT '', status String DEFAULT '', resolved_outcome String DEFAULT '',
      series String DEFAULT '', ends_at DateTime DEFAULT '1970-01-01 00:00:00'
    ) PRIMARY KEY id
    SOURCE(POSTGRESQL(host '${esc(host)}' port ${Number(u.port || 5432)} user '${esc(decodeURIComponent(u.username))}'
      password '${esc(decodeURIComponent(u.password))}' db '${esc(u.pathname.slice(1))}' query '${esc(q)}'))
    LIFETIME(MIN 60 MAX 120) LAYOUT(COMPLEX_KEY_HASHED_ARRAY())   -- compact: ~3x less memory than COMPLEX_KEY_HASHED` });
}

let dictionaryReady = false;

/** 1. Rebuild wallet x market x outcome positions from every fill. */
export async function rebuildPositions(ctx: Ctx): Promise<number> {
  if (!dictionaryReady) { await ensureDictionary(ctx); dictionaryReady = true; }
  await ctx.ch.command({ query: "SYSTEM RELOAD DICTIONARY markets_dict" });
  await ctx.ch.command({ query: "TRUNCATE TABLE wallet_positions" });
  await ctx.ch.command({
    query: `
      INSERT INTO wallet_positions
        (wallet, market_id, outcome_mint, outcome_side, category, segment, buys_qty, sells_qty, net_qty, buy_cost, buy_paid,
         sell_received, fees, entry_price, first_entry, last_trade, n_trades, resolved, won, settle_value, pnl)
      WITH last AS (
        SELECT market_id, argMax(toFloat64(implied_yes), block_time) AS p_yes
        FROM world_fills FINAL WHERE reverted = 0 GROUP BY market_id
      )
      SELECT
        f.taker AS wallet, f.market_id, f.outcome_mint, any(f.outcome_side) AS oside,
        dictGet('markets_dict', 'category', tuple(f.market_id)) AS cat,
        if(cat = 'crypto' AND dictGet('markets_dict', 'series', tuple(f.market_id)) LIKE '%up/down', 'fast', 'event') AS seg,
        sumIf(toFloat64(f.qty), f.side = 'BUY') AS bq,
        sumIf(toFloat64(f.qty), f.side = 'SELL') AS sq,
        bq - sq AS nq,
        sumIf(toFloat64(f.qty) * toFloat64(f.price), f.side = 'BUY') AS bc,
        sumIf(toFloat64(f.notional_usd), f.side = 'BUY') AS bp,
        sumIf(toFloat64(f.notional_usd), f.side = 'SELL') AS sr,
        sum(toFloat64(f.fee_usd)) AS fe,
        if(bq > 0, bc / bq, 0) AS ep,
        min(f.block_time), max(f.block_time), toUInt32(count()),
        toUInt8(dictGet('markets_dict', 'status', tuple(f.market_id)) = 'resolved') AS res,
        if(res = 1, toNullable(toUInt8(dictGet('markets_dict', 'resolved_outcome', tuple(f.market_id)) = toString(oside))), NULL) AS w,
        if(res = 1, if(w = 1, greatest(nq, 0), 0), greatest(nq, 0) * if(oside = 'YES', any(last.p_yes), 1 - any(last.p_yes))) AS sv,
        sv + sr - bp
      FROM world_fills AS f FINAL
      LEFT JOIN last ON last.market_id = f.market_id
      WHERE f.reverted = 0 AND f.outcome_side IN ('YES', 'NO')
      GROUP BY f.taker, f.market_id, f.outcome_mint`,
  });
  const [r] = await rows<{ n: string }>(ctx.ch, "SELECT count() AS n FROM wallet_positions");
  return Number(r?.n ?? 0);
}

/** 2. Skill per wallet per segment (fast/event), per category, and overall; write to Postgres. */
export async function computeSkill(ctx: Ctx): Promise<{ wallets: number; scored: number }> {
  // Only complete positions: a wallet can't have sold more than we saw it buy (else it bought before our history).
  const raw = await rows<{ wallet: string; score_key: string; n_markets: string; n_trades: string; volume: string; pnl: string; edge: number | null; brier: number | null }>(ctx.ch, `
    SELECT wallet,
           multiIf(grouping(segment) = 0, segment, grouping(category) = 0, concat('cat:', category), 'all') AS score_key,
           uniqExact(market_id) AS n_markets, sum(n_trades) AS n_trades, sum(buy_paid) AS volume, sum(pnl) AS pnl,
           sumIf(buy_cost * (won - entry_price), buys_qty > 0) / nullIf(sumIf(buy_cost, buys_qty > 0), 0) AS edge,
           avgIf(pow(entry_price - won, 2), buys_qty > 0) AS brier
    FROM wallet_positions FINAL
    WHERE resolved = 1 AND buys_qty > 0 AND sells_qty <= buys_qty * 1.0001
    GROUP BY GROUPING SETS ((wallet, segment), (wallet, category), (wallet))`);
  const scored = scoreAll(raw.map((r): RawScore => ({
    wallet: r.wallet, category: r.score_key, n_markets: Number(r.n_markets), n_trades: Number(r.n_trades),
    volume: Number(r.volume), pnl: Number(r.pnl), edge: r.edge == null ? null : Number(r.edge), brier: r.brier == null ? null : Number(r.brier),
  })));
  const chunk = 5000;
  for (let i = 0; i < scored.length; i += chunk) {
    const part = scored.slice(i, i + chunk);
    await ctx.pg.query(
      `INSERT INTO wallet_scores (address, category, n_markets, n_trades, volume_usd, pnl_usd, roi, edge, skill, skill_pct, calibration_brier, updated_at)
       SELECT * , now() FROM unnest($1::text[], $2::text[], $3::int[], $4::int[], $5::numeric[], $6::numeric[], $7::real[], $8::real[], $9::real[], $10::real[], $11::real[])
       ON CONFLICT (address, category) DO UPDATE SET n_markets = EXCLUDED.n_markets, n_trades = EXCLUDED.n_trades,
         volume_usd = EXCLUDED.volume_usd, pnl_usd = EXCLUDED.pnl_usd, roi = EXCLUDED.roi, edge = EXCLUDED.edge,
         skill = EXCLUDED.skill, skill_pct = EXCLUDED.skill_pct, calibration_brier = EXCLUDED.calibration_brier, updated_at = now()`,
      [part.map((s) => s.wallet), part.map((s) => s.category), part.map((s) => s.n_markets), part.map((s) => s.n_trades),
       part.map((s) => s.volume), part.map((s) => s.pnl), part.map((s) => s.roi), part.map((s) => s.edge),
       part.map((s) => s.skill), part.map((s) => s.skill_pct), part.map((s) => s.brier)],
    );
  }
  return { wallets: new Set(scored.map((s) => s.wallet)).size, scored: scored.filter((s) => s.skill_pct != null).length };
}

/**
 * 3. Smart-money lean on open markets. Skilled wallets (top decile in the market's segment) and everyone else are compared
 * on the same measure: the share of each group's open-position VALUE that sits on YES. Comparing like with like cancels
 * the cheap-side bias of counting shares. Row: [market, segment, crowd share, skilled share, gap, skilled wallets,
 * skilled value, YES price].
 */
export type LeanRow = [string, string, number | null, number | null, number | null, number, number, number | null];
/** extra: Polymarket lean rows (poly.ts), written in the same transaction so market_lean always holds both venues. */
export async function computeLean(ctx: Ctx, topPct = 0.9, extra: LeanRow[] = []): Promise<number> {
  const { rows: skilled } = await ctx.pg.query<{ address: string; category: string }>(
    "SELECT address, category FROM wallet_scores WHERE category IN ('fast', 'event') AND skill_pct >= $1 AND skill > 0 AND address NOT LIKE '0x%'",
    [topPct],
  );
  const skilledBy = new Set(skilled.map((s) => `${s.category}:${s.address}`));
  const pos = await rows<{ wallet: string; market_id: string; outcome_side: "YES" | "NO"; segment: string; v: number }>(ctx.ch, `
    SELECT wallet, market_id, toString(outcome_side) AS outcome_side, segment, settle_value AS v FROM wallet_positions FINAL WHERE resolved = 0 AND net_qty > 0`);
  const price = new Map((await rows<{ market_id: string; p: number }>(ctx.ch, `
    SELECT market_id, argMax(toFloat64(implied_yes), block_time) AS p FROM world_fills FINAL
    WHERE market_id IN (SELECT DISTINCT market_id FROM wallet_positions FINAL WHERE resolved = 0 AND net_qty > 0)
    GROUP BY market_id`)).map((r) => [r.market_id, Number(r.p)]));
  const by = new Map<string, { segment: string; sy: number; sn: number; cy: number; cn: number; sk: Set<string> }>();
  for (const x of pos) {
    const a = by.get(x.market_id) ?? { segment: x.segment, sy: 0, sn: 0, cy: 0, cn: 0, sk: new Set<string>() };
    const v = Number(x.v) || 0;
    if (skilledBy.has(`${x.segment}:${x.wallet}`)) { a.sk.add(x.wallet); if (x.outcome_side === "YES") a.sy += v; else a.sn += v; }
    else if (x.outcome_side === "YES") a.cy += v; else a.cn += v;
    by.set(x.market_id, a);
  }
  const out: LeanRow[] = [];
  for (const [market, a] of by) {
    if (a.sy + a.sn <= 0) continue;
    const lean = a.sy / (a.sy + a.sn); const crowd = a.cy + a.cn > 0 ? a.cy / (a.cy + a.cn) : null;
    out.push([market, a.segment, crowd, lean, crowd == null ? null : lean - crowd, a.sk.size, a.sy + a.sn, price.get(market) ?? null]);
  }
  out.push(...extra);
  const uniq = [...new Map(out.map((o) => [o[0], o])).values()];   // one row per market
  await tx(ctx.pg, async (c) => {
    await c.query("DELETE FROM market_lean");
    if (uniq.length) await c.query(
      `INSERT INTO market_lean (market_id, segment, crowd_yes, lean_yes, disagreement, n_skilled, skilled_exposure_usd, price_yes)
       SELECT x.* FROM unnest($1::text[], $2::text[], $3::real[], $4::real[], $5::real[], $6::int[], $7::real[], $8::real[])
         AS x(market_id, segment, crowd_yes, lean_yes, disagreement, n_skilled, exposure, price_yes)
       WHERE EXISTS (SELECT 1 FROM markets m WHERE m.id = x.market_id)`,
      [uniq.map((o) => o[0]), uniq.map((o) => o[1]), uniq.map((o) => o[2]), uniq.map((o) => o[3]), uniq.map((o) => o[4]), uniq.map((o) => o[5]), uniq.map((o) => o[6]), uniq.map((o) => o[7])],
    );
  });
  return uniq.length;
}

/** 4. Entities: families (funding fan-outs), co-trading inside families, same-owner clusters. */
export async function buildEntitiesJob(ctx: Ctx): Promise<{ entities: number; wallets: number; families: number; review: number; coTrade: number }> {
  // services never join anything: Helius-labelled exchanges/bridges/casinos, seeded World accounts, busy hubs
  const { rows: ex } = await ctx.pg.query<{ address: string }>("SELECT address FROM known_addresses WHERE role IN ('service', 'hub')");
  const excluded = new Set(ex.map((r) => r.address));

  const { rows: fund } = await ctx.pg.query<{ wallet: string; funder: string; at: number }>(
    "SELECT wallet, funder, extract(epoch FROM block_time)::float8 AS at FROM wallet_funding");
  const families = buildFamilies(fund.map((f) => ({ ...f, at: Number(f.at) })), excluded);
  const familyFunders = new Set(families.map((f) => f.funder!));

  // co-trading inside each family: same market and side within 10 minutes, in 2+ markets (as taker or payer)
  await ctx.ch.command({ query: "TRUNCATE TABLE family_members" });
  const fm = families.flatMap((f) => f.members.filter((m) => m !== f.funder).map((m) => ({ family: f.id, wallet: m })));
  if (fm.length) await ctx.ch.insert({ table: "family_members", values: fm, format: "JSONEachRow" });
  const pairsRaw = fm.length ? await rows<{ wa: string; wb: string; family: string; markets: string }>(ctx.ch, `
    WITH acts AS (
      SELECT arrayJoin([taker, payer]) AS w, market_id, outcome_side, block_time
      FROM world_fills FINAL WHERE side = 'BUY' AND reverted = 0
        AND (taker IN (SELECT wallet FROM family_members) OR payer IN (SELECT wallet FROM family_members))
    ),
    fa AS (SELECT a.w AS w, f.family AS family, a.market_id AS market_id, a.outcome_side AS outcome_side, a.block_time AS t
           FROM acts a INNER JOIN family_members f ON f.wallet = a.w)
    SELECT x.w AS wa, y.w AS wb, x.family AS family, uniqExact(x.market_id) AS markets
    FROM fa x INNER JOIN fa y ON x.family = y.family AND x.market_id = y.market_id AND x.outcome_side = y.outcome_side
    WHERE x.w < y.w AND abs(dateDiff('second', x.t, y.t)) <= 600
    GROUP BY wa, wb, family HAVING markets >= 2`) : [];
  // a pair can co-trade inside two families: keep one row per (a, b), the one with the most shared markets
  const pairs = [...new Map([...pairsRaw].sort((x, y) => Number(x.markets) - Number(y.markets)).map((p) => [`${p.wa}|${p.wb}`, p])).values()];
  const coTrade: Link[] = pairs.map((p) => ({ a: p.wa, b: p.wb, kind: "co_trade", weight: 0.85 }));
  if (coTrade.length) await ctx.pg.query(
    `INSERT INTO entity_links (a, b, kind, weight, evidence)
     SELECT a, b, 'co_trade', 0.85, jsonb_build_object('shared_markets', m, 'family', f) FROM unnest($1::text[], $2::text[], $3::int[], $4::text[]) AS x(a, b, m, f)
     ON CONFLICT (a, b, kind) DO UPDATE SET evidence = EXCLUDED.evidence`,
    [pairs.map((p) => p.wa), pairs.map((p) => p.wb), pairs.map((p) => Number(p.markets)), pairs.map((p) => p.family)]);
  const coPerFamily = new Map<string, number>();
  for (const p of pairs) coPerFamily.set(p.family, (coPerFamily.get(p.family) ?? 0) + 1);
  for (const f of families) f.stats.co_trading_pairs = coPerFamily.get(f.id) ?? 0;

  const { rows: links } = await ctx.pg.query<Link>("SELECT a, b, kind, weight::float8 AS weight FROM entity_links WHERE weight >= 0.8");
  const clusters = buildClusters([...links, ...coTrade], excluded, familyFunders);
  const all: Entity[] = [...clusters, ...families];

  // ids and wallets must be unique within each statement (ON CONFLICT can't touch a row twice)
  const ents = [...new Map(all.map((e) => [e.id, e])).values()];
  const owned = [...new Map(clusters.flatMap((c) => c.members.map((m) => [m, c.id] as const))).entries()];
  await tx(ctx.pg, async (c) => {
    await c.query("UPDATE wallets SET entity_id = NULL WHERE entity_id IS NOT NULL");
    await c.query("DELETE FROM entities WHERE kind IN ('cluster', 'family', 'review', 'service')");
    if (!ents.length) return;
    await c.query(
      `INSERT INTO entities (id, kind, confidence, size, stats) SELECT * FROM unnest($1::text[], $2::text[], $3::real[], $4::int[], $5::jsonb[])
       ON CONFLICT (id) DO UPDATE SET kind = EXCLUDED.kind, confidence = EXCLUDED.confidence, size = EXCLUDED.size, stats = EXCLUDED.stats, updated_at = now()`,
      [ents.map((e) => e.id), ents.map((e) => e.kind), ents.map((e) => e.confidence), ents.map((e) => e.members.length), ents.map((e) => JSON.stringify(e.stats))]);
    const mem = ents.flatMap((e) => e.members.map((m) => [e.id, m, e.funder === m ? "funder" : "member"] as const));
    for (let i = 0; i < mem.length; i += 20000) {
      const part = mem.slice(i, i + 20000);
      await c.query(`INSERT INTO entity_members (entity_id, address, role) SELECT * FROM unnest($1::text[], $2::text[], $3::text[]) ON CONFLICT DO NOTHING`,
        [part.map((m) => m[0]), part.map((m) => m[1]), part.map((m) => m[2])]);
    }
    if (owned.length) await c.query(
      `INSERT INTO wallets (address, entity_id) SELECT * FROM unnest($1::text[], $2::text[])
       ON CONFLICT (address) DO UPDATE SET entity_id = EXCLUDED.entity_id, updated_at = now()`,
      [owned.map((m) => m[0]), owned.map((m) => m[1])]);
  });
  return {
    entities: clusters.length, wallets: clusters.reduce((s, c) => s + c.members.length, 0),
    families: families.length, review: clusters.filter((c) => c.kind === "review").length, coTrade: coTrade.length,
  };
}
