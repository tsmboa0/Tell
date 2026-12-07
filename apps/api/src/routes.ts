// Read-only API (PLAN.md §20). Every response is plain JSON; numbers are numbers, times are ISO strings.
import { Hono } from "hono";
import { cached, warm, chRows, pgRows } from "./db.js";
import { worldLinks, worldQuick } from "./world.js";
import { isAddress, isId, trades, venueOf, type Venue, walletTrades } from "./sql.js";

export const api = new Hono();

const intParam = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : def;
};
const venueParam = (v: string | undefined): Venue | "all" => (v === "world" || v === "polymarket" ? v : "all");
const iso = (t: unknown) => (t == null ? null : new Date(typeof t === "string" && !t.endsWith("Z") && !t.includes("+") ? `${t.replace(" ", "T")}Z` : (t as string)).toISOString());

const SIGNAL_COLS = `s.id, s.type, s.fired_at, s.market_id, s.wallet, s.entity_id, s.venue, s.score, s.model_prob, s.direction,
  s.price_at_fire, s.reasons, s.sentence, s.payload_hash, s.batch_id, s.status, s.public_at,
  m.question, m.category, m.status AS market_status, m.resolved_outcome, m.ends_at, m.event_title, m.outcome_label`;

function gradeOf(s: { direction: string | null; resolved_outcome: string | null; price_at_fire: number | null; status?: string }) {
  if (s.status === "void") return null;   // voided signals stay on the ledger but are never graded
  if (!s.direction || (s.resolved_outcome !== "YES" && s.resolved_outcome !== "NO")) return null;
  const won = s.direction === s.resolved_outcome;
  return { won, edge: s.price_at_fire != null ? (won ? 1 : 0) - s.price_at_fire : null };
}

// ---------- status ----------
api.get("/status", (c) => cached("status", 20, async () => {
  const [fresh] = await chRows<{ world_last: string; poly_last: string; world_trades: number; poly_trades: number }>(`
    SELECT (SELECT max(block_time) FROM world_fills) AS world_last, (SELECT max(block_time) FROM poly_trades) AS poly_last,
           (SELECT count() FROM world_fills) AS world_trades, (SELECT count() FROM poly_trades) AS poly_trades`);
  const [counts] = await pgRows<Record<string, number | string | null>>(`
    SELECT (SELECT count(*) FROM markets WHERE venue = 'world') AS world_markets,
           (SELECT count(*) FROM markets WHERE venue = 'polymarket') AS poly_markets,
           (SELECT count(*) FROM signals) AS signals,
           (SELECT count(*) FROM ledger_batches WHERE tx_signature IS NOT NULL) AS ledger_batches,
           (SELECT max(committed_at) FROM ledger_batches) AS ledger_last,
           (SELECT count(DISTINCT address) FROM wallet_scores) AS scored_wallets`);
  return {
    venues: {
      world: { last_trade: iso(fresh!.world_last), trades: Number(fresh!.world_trades), markets: Number(counts!.world_markets) },
      polymarket: { last_trade: iso(fresh!.poly_last), trades: Number(fresh!.poly_trades), markets: Number(counts!.poly_markets) },
    },
    signals: Number(counts!.signals), scored_wallets: Number(counts!.scored_wallets),
    ledger: { cluster: process.env.LEDGER_CLUSTER || "devnet", batches: Number(counts!.ledger_batches), last_commit: iso(counts!.ledger_last) },
    server_time: new Date().toISOString(),
  };
}).then((r) => c.json(r)));

// ---------- pulse ----------
api.get("/pulse", (c) => cached("pulse", 30, async () => {
  const since = "now() - INTERVAL 24 HOUR";
  const [venueStats, hourly, categories, movers, tape, signals, divergence, heat] = await Promise.all([
    chRows<{ venue: string; volume: number; trades: number; wallets: number; markets: number }>(`
      SELECT venue, sum(usd) AS volume, count() AS trades, uniq(wallet) AS wallets, uniq(market_id) AS markets
      FROM ${trades("all", `block_time >= ${since}`)} GROUP BY venue`),
    chRows<{ venue: string; h: string; volume: number; trades: number }>(`
      SELECT venue, toStartOfHour(t) AS h, sum(usd) AS volume, count() AS trades
      FROM ${trades("all", "block_time >= now() - INTERVAL 48 HOUR")} GROUP BY venue, h ORDER BY h`),
    chRows<{ venue: string; category: string; volume: number; trades: number }>(`
      SELECT venue, dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') AS category, sum(usd) AS volume, count() AS trades
      FROM ${trades("all", `block_time >= ${since}`)} GROUP BY venue, category ORDER BY volume DESC`),
    // biggest 24h price moves among markets with real volume (YES-implied price, first vs last trade in the window)
    chRows<{ market_id: string; venue: string; p_open: number; p_now: number; volume: number; trades: number }>(`
      SELECT market_id, any(venue) AS venue, argMin(implied_yes, t) AS p_open, argMax(implied_yes, t) AS p_now, sum(usd) AS volume, count() AS trades
      FROM ${trades("all", `block_time >= ${since}`)}
      WHERE dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') != 'crypto'
      GROUP BY market_id HAVING volume >= 2000 AND trades >= 10 AND p_now BETWEEN 0.03 AND 0.97   -- live repricing, not settlement
      ORDER BY abs(p_now - p_open) DESC LIMIT 12`),
    // large-trade tape: trades at least 5x their market's median over the window, newest first
    chRows<Record<string, unknown>>(`
      WITH x AS (SELECT * FROM ${trades("all", "block_time >= now() - INTERVAL 6 HOUR")}),
           med AS (SELECT market_id, quantile(0.5)(usd) AS m FROM x GROUP BY market_id)
      SELECT x.venue AS venue, x.id AS id, x.market_id AS market_id, x.wallet AS wallet, x.side AS side, x.outcome_side AS outcome_side,
             x.outcome AS outcome, x.price AS price, x.usd AS usd, x.t AS t, x.usd / greatest(med.m, 1) AS x_median
      FROM x JOIN med USING market_id
      WHERE x.usd >= greatest(5 * med.m, if(x.venue = 'world', 100, 1000))
      ORDER BY x.t DESC LIMIT 40`),
    pgRows(`SELECT ${SIGNAL_COLS} FROM signals s LEFT JOIN markets m ON m.id = s.market_id ORDER BY s.fired_at DESC LIMIT 30`),
    pgRows(`SELECT l.*, m.question, m.venue, m.category FROM market_lean l JOIN markets m ON m.id = l.market_id
            WHERE m.status = 'open' AND l.n_skilled >= 3 AND abs(l.disagreement) >= 0.1 AND l.segment = 'event'
              AND coalesce(m.category, 'other') <> 'crypto' AND (m.ends_at IS NULL OR m.ends_at > now())
            ORDER BY abs(l.disagreement) * ln(1 + l.n_skilled) DESC LIMIT 10`),
    // treemap: top markets by 24h volume, with price change and how much of the volume came in large trades
    chRows<{ market_id: string; venue: string; category: string; volume: number; trades: number; p_open: number; p_now: number; big_share: number }>(`
      WITH x AS (SELECT * FROM ${trades("all", `block_time >= ${since}`)}),
           med AS (SELECT market_id, quantile(0.5)(usd) AS m FROM x GROUP BY market_id)
      SELECT market_id, any(venue) AS venue, dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') AS category,
             sum(usd) AS volume, count() AS trades, argMin(implied_yes, t) AS p_open, argMax(implied_yes, t) AS p_now,
             sumIf(usd, usd >= 5 * med.m) / sum(usd) AS big_share
      FROM x JOIN med USING market_id GROUP BY market_id ORDER BY volume DESC LIMIT 80`),
  ]);
  const ids = [...new Set([...movers.map((m) => m.market_id), ...tape.map((t) => t.market_id as string), ...heat.map((h) => h.market_id)])];
  const q = ids.length ? await pgRows<{ id: string; question: string; category: string }>("SELECT id, question, category FROM markets WHERE id = ANY($1)", [ids]) : [];
  const qm = new Map(q.map((r) => [r.id, r]));
  return {
    venues: Object.fromEntries(venueStats.map((v) => [v.venue, { volume_24h: v.volume, trades_24h: Number(v.trades), wallets_24h: Number(v.wallets), markets_24h: Number(v.markets) }])),
    hourly: hourly.map((h) => ({ venue: h.venue, hour: iso(h.h), volume: h.volume, trades: Number(h.trades) })),
    categories: categories.map((r) => ({ ...r, trades: Number(r.trades) })),
    movers: movers.map((m) => ({ ...m, trades: Number(m.trades), change: m.p_now - m.p_open, question: qm.get(m.market_id)?.question ?? null, category: qm.get(m.market_id)?.category ?? null })),
    tape: await (async () => { const wl = await worldLinks(tape.map((t) => ({ id: t.market_id as string, question: qm.get(t.market_id as string)?.question ?? null })));
      return tape.map((t) => ({ ...t, t: iso(t.t), question: qm.get(t.market_id as string)?.question ?? null, world: wl.get(t.market_id as string) ?? null })); })(),
    signals: await (async () => { const wl = await worldLinks(signals.map((s: any) => ({ id: s.market_id, question: s.question ?? null, event: s.event_title ?? null, outcome: s.outcome_label ?? null }))); return signals.map((s: any) => ({ ...s, grade: gradeOf(s), world: wl.get(s.market_id) ?? null })); })(),
    divergence,
    heat: heat.map((h) => ({ ...h, trades: Number(h.trades), change: h.p_now - h.p_open, question: qm.get(h.market_id)?.question ?? null })),
  };
}).then((r) => c.json(r)));

// ---------- flows (The Current) ----------
const TIERS = ["top", "skilled", "fresh", "crowd"] as const;
type Tier = (typeof TIERS)[number];

/** Data start per venue: "fresh" is only meaningful once we've watched a venue for 7+ days. */
// A venue's "fresh" tier switches on only once its history backfill is complete (else old wallets look new).
const venueStarts = () => cached("venue-starts", 600, async () => {
  const m = new Map((await chRows<{ venue: string; s: number }>(
    "SELECT venue, toUnixTimestamp(min(first_seen)) AS s FROM wallet_first_trade GROUP BY venue")).map((r) => [r.venue, Number(r.s)]));
  const [p] = await pgRows<{ n: number }>("SELECT count(*) AS n FROM poly_history_progress WHERE NOT done");
  if (Number(p?.n ?? 0) > 0) m.set("polymarket", Date.now() / 1000);   // not yet: treat as "just started watching"
  return m;
});

api.get("/flows", async (c) => {
  const hours = intParam(c.req.query("hours"), 1, 1, 24);
  const venue = venueParam(c.req.query("venue"));
  const events = c.req.query("crypto") !== "1";
  return c.json(await cached(`flows:${hours}:${venue}:${events}`, 20, async () => {
    const raw = await chRows<{ venue: string; market_id: string; wallet: string; outcome_side: "YES" | "NO"; usd_sum: number; usd_recent: number; n: number; fs: number }>(`
      WITH x AS (
        SELECT venue, market_id, wallet, outcome_side, usd, t FROM ${trades(venue, `block_time >= now() - INTERVAL ${hours} HOUR`)}
        WHERE side = 'BUY' AND outcome_side IN ('YES', 'NO')
          ${events ? "AND dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') != 'crypto'" : ""}
      )
      SELECT x.venue AS venue, market_id, x.wallet AS wallet, outcome_side, sum(x.usd) AS usd_sum,
             sumIf(x.usd, x.t >= now() - INTERVAL 5 MINUTE) AS usd_recent, count() AS n, any(toUnixTimestamp(f.fs)) AS fs
      FROM x LEFT JOIN (SELECT venue, wallet, min(first_seen) AS fs FROM wallet_first_trade
                        WHERE wallet IN (SELECT wallet FROM x) GROUP BY venue, wallet) AS f ON f.venue = x.venue AND f.wallet = x.wallet
      GROUP BY venue, market_id, wallet, outcome_side`);
    const rows = raw.map((r) => ({ ...r, usd: r.usd_sum }));
    const starts = await venueStarts();
    const now = Date.now() / 1000;
    const skill = await skillOf(rows.map((r) => r.wallet));
    const tierOf = (r: (typeof rows)[number]): Tier => {
      const pct = skill.get(r.wallet);
      if (pct != null && pct >= 0.9) return "top";
      if (pct != null && pct >= 0.75) return "skilled";
      const start = starts.get(r.venue) ?? now;
      if (now - start > 7 * 86400 && r.fs && now - Number(r.fs) < 48 * 3600) return "fresh";
      return "crowd";
    };
    // aggregate: market totals, then tier x market x side links for the top markets
    const byMarket = new Map<string, number>();
    for (const r of rows) byMarket.set(r.market_id, (byMarket.get(r.market_id) ?? 0) + r.usd);
    const top = [...byMarket.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id]) => id);
    const topSet = new Set(top);
    const links = new Map<string, { tier: Tier; market: string; side: "YES" | "NO"; usd: number; usd_recent: number; wallets: Set<string>; trades: number }>();
    const tierTotals: Record<Tier, { usd: number; wallets: Set<string> }> = { top: { usd: 0, wallets: new Set() }, skilled: { usd: 0, wallets: new Set() }, fresh: { usd: 0, wallets: new Set() }, crowd: { usd: 0, wallets: new Set() } };
    for (const r of rows) {
      const tier = tierOf(r);
      const market = topSet.has(r.market_id) ? r.market_id : "other";
      const k = `${tier}|${market}|${r.outcome_side}`;
      const l = links.get(k) ?? { tier, market, side: r.outcome_side, usd: 0, usd_recent: 0, wallets: new Set<string>(), trades: 0 };
      l.usd += r.usd; l.usd_recent += r.usd_recent; l.wallets.add(r.wallet); l.trades += Number(r.n);
      links.set(k, l);
      tierTotals[tier].usd += r.usd; tierTotals[tier].wallets.add(r.wallet);
    }
    const meta = top.length ? await pgRows<{ id: string; question: string; category: string; venue: string }>("SELECT id, question, category, venue FROM markets WHERE id = ANY($1)", [top]) : [];
    const mm = new Map(meta.map((m) => [m.id, m]));
    const flagged = top.length ? new Set((await pgRows<{ market_id: string }>(
      `SELECT DISTINCT market_id FROM signals WHERE market_id = ANY($1) AND fired_at > now() - make_interval(hours => $2)`, [top, hours])).map((r) => r.market_id)) : new Set<string>();
    return {
      hours, events_only: events,
      fresh_available: Object.fromEntries([...starts.entries()].map(([v, s]) => [v, now - s > 7 * 86400])),
      tiers: TIERS.map((t) => ({ id: t, usd: tierTotals[t].usd, wallets: tierTotals[t].wallets.size })),
      markets: [...top.map((id) => ({ id, usd: byMarket.get(id)!, question: mm.get(id)?.question ?? id, category: mm.get(id)?.category ?? null,
        venue: mm.get(id)?.venue ?? venueOf(id), flagged: flagged.has(id) })),
        ...(byMarket.size > top.length ? [{ id: "other", usd: [...byMarket.entries()].filter(([id]) => !topSet.has(id)).reduce((a, [, v]) => a + v, 0),
          question: `${byMarket.size - top.length} other markets`, category: null, venue: null, flagged: false }] : [])],
      links: [...links.values()].map((l) => ({ ...l, wallets: l.wallets.size })),
    };
  }));
});

// ---------- signals ----------
api.get("/signals", async (c) => {
  const venue = venueParam(c.req.query("venue"));
  const type = c.req.query("type");
  const minScore = intParam(c.req.query("min_score"), 0, 0, 100);
  const limit = intParam(c.req.query("limit"), 50, 1, 200);
  const before = c.req.query("before");
  const where = ["s.score >= $1"]; const params: unknown[] = [minScore];
  if (venue !== "all") { params.push(venue); where.push(`s.venue = $${params.length}`); }
  if (type) { params.push(type); where.push(`s.type = $${params.length}`); }
  if (before && !Number.isNaN(Date.parse(before))) { params.push(before); where.push(`s.fired_at < $${params.length}`); }
  const market = c.req.query("market"); if (market && isId(market)) { params.push(market); where.push(`s.market_id = $${params.length}`); }
  const wallet = c.req.query("wallet"); if (wallet && isAddress(wallet)) { params.push(wallet); where.push(`s.wallet = $${params.length}`); }
  if (c.req.query("graded") === "1") where.push("m.resolved_outcome IN ('YES', 'NO') AND s.direction IS NOT NULL AND s.status <> 'void'");   // resolved calls only
  params.push(limit);
  const rows = await pgRows(`SELECT ${SIGNAL_COLS} FROM signals s LEFT JOIN markets m ON m.id = s.market_id
    WHERE ${where.join(" AND ")} ORDER BY s.fired_at DESC LIMIT $${params.length}`, params);
  const wl = await worldLinks(rows.map((s: any) => ({ id: s.market_id, question: s.question ?? null, event: s.event_title ?? null, outcome: s.outcome_label ?? null })));   // where to act on it: World
  return c.json({ signals: rows.map((s: any) => ({ ...s, grade: gradeOf(s), world: wl.get(s.market_id) ?? null })) });
});

api.get("/signals/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^S-[A-Z0-9]{6,20}$/.test(id)) return c.json({ error: "bad id" }, 400);
  const [s] = await pgRows<any>(`SELECT ${SIGNAL_COLS}, s.payload, m.venue AS market_venue, m.rules
    FROM signals s LEFT JOIN markets m ON m.id = s.market_id WHERE s.id = $1`, [id]);
  if (!s) return c.json({ error: "not found" }, 404);
  const [proof] = await pgRows<any>(`SELECT p.leaf_index, p.proof, b.id AS batch_id, b.cluster, b.merkle_root, b.n_leaves, b.tx_signature, b.slot,
      b.committed_at, b.window_start, b.window_end FROM ledger_proofs p JOIN ledger_batches b ON b.id = p.batch_id WHERE p.signal_id = $1`, [id]);
  const fired = Math.floor(new Date(s.fired_at).getTime() / 1000);
  const venue = venueOf(s.market_id);
  // price path around the signal: 24h before to 24h after (or now), 5-minute buckets
  const path = await chRows<{ ts: string; p: number; volume: number }>(`
    SELECT toStartOfFiveMinutes(t) AS ts, argMax(implied_yes, t) AS p, sum(usd) AS volume
    FROM ${trades(venue, "market_id = {m:String} AND block_time BETWEEN toDateTime({a:UInt32}) AND toDateTime({b:UInt32})")}
    GROUP BY ts ORDER BY ts`, { m: s.market_id, a: fired - 86400, b: fired + 86400 });
  const wallet = s.wallet ? await walletSummary(s.wallet, venue) : null;
  const related = await pgRows(`SELECT ${SIGNAL_COLS} FROM signals s LEFT JOIN markets m ON m.id = s.market_id
    WHERE s.market_id = $1 AND s.id <> $2 ORDER BY s.fired_at DESC LIMIT 10`, [s.market_id, id]);
  return c.json({
    signal: { ...s, grade: gradeOf(s), world: (await worldLinks([{ id: s.market_id, question: s.question ?? null }])).get(s.market_id) ?? null },
    ledger: proof ? { ...proof, explorer: `https://explorer.solana.com/tx/${proof.tx_signature}?cluster=${proof.cluster}` } : null,
    price_path: path.map((p) => ({ ts: iso(p.ts), p: p.p, volume: p.volume })),
    wallet, related: related.map((r: any) => ({ ...r, grade: gradeOf(r) })),
  });
});

// ---------- markets ----------
api.get("/markets", async (c) => {
  const venue = venueParam(c.req.query("venue"));
  const status = c.req.query("status") ?? "open";
  const category = c.req.query("category");
  const search = c.req.query("q")?.slice(0, 80);
  const limit = intParam(c.req.query("limit"), 50, 1, 200);
  const key = `markets:${venue}:${status}:${category}:${search}:${limit}`;
  return c.json(await cached(key, 30, async () => {
    // status and category filter in ClickHouse through the markets dictionary; text search narrows ids in Postgres first
    let ids: string[] | null = null;
    if (search) {
      const params: unknown[] = [`%${search}%`];
      let where = "question ILIKE $1";
      if (venue !== "all") { params.push(venue); where += ` AND venue = $${params.length}`; }
      ids = (await pgRows<{ id: string }>(`SELECT id FROM markets WHERE ${where} ORDER BY (status = 'open') DESC, updated_at DESC LIMIT 300`, params)).map((r) => r.id);
      if (!ids.length) return { markets: [] };
    }
    const filters = ["block_time >= now() - INTERVAL 7 DAY"];
    if (ids) filters.push("market_id IN {ids:Array(String)}");
    if (status !== "any") filters.push("dictGetOrDefault('markets_dict', 'status', tuple(market_id), '') = {status:String}");
    if (category) filters.push("dictGetOrDefault('markets_dict', 'category', tuple(market_id), '') = {category:String}");
    const stats = await chRows<{ market_id: string; venue: string; volume: number; trades: number; wallets: number; p_now: number; p_24h: number; last: string }>(`
      SELECT market_id, any(venue) AS venue, sumIf(usd, t >= now() - INTERVAL 24 HOUR) AS volume, countIf(t >= now() - INTERVAL 24 HOUR) AS trades,
             uniqIf(wallet, t >= now() - INTERVAL 24 HOUR) AS wallets, argMax(implied_yes, t) AS p_now,
             argMinIf(implied_yes, t, t >= now() - INTERVAL 24 HOUR) AS p_24h, max(t) AS last
      FROM ${trades(venue, filters.join(" AND "))}
      GROUP BY market_id ORDER BY volume DESC, last DESC LIMIT {limit:UInt32}`, { ids: ids ?? [], limit, status, category: category ?? "" });
    const meta = stats.length ? await pgRows<any>(`SELECT m.id, m.question, m.category, m.status, m.ends_at, m.resolved_outcome, l.lean_yes, l.n_skilled, l.disagreement
      FROM markets m LEFT JOIN market_lean l ON l.market_id = m.id WHERE m.id = ANY($1)`, [stats.map((s) => s.market_id)]) : [];
    const mm = new Map(meta.map((m) => [m.id, m]));
    return { markets: stats.filter((s) => mm.has(s.market_id)).map((s) => ({ ...mm.get(s.market_id), venue: s.venue, volume_24h: s.volume,
      trades_24h: Number(s.trades), wallets_24h: Number(s.wallets), price: s.p_now, change_24h: s.p_24h ? s.p_now - s.p_24h : null, last_trade: iso(s.last),
      world: worldQuick(s.market_id as string, (mm.get(s.market_id) as any)?.question ?? null) })) };
  }));
});

api.get("/markets/:id", async (c) => {
  const id = decodeURIComponent(c.req.param("id"));
  if (!isId(id)) return c.json({ error: "bad id" }, 400);
  const [m] = await pgRows<any>(`SELECT m.*, l.lean_yes, l.crowd_yes, l.n_skilled, l.disagreement, l.skilled_exposure_usd, l.updated_at AS lean_updated_at
    FROM markets m LEFT JOIN market_lean l ON l.market_id = m.id WHERE m.id = $1`, [id]);
  if (!m) return c.json({ error: "not found" }, 404);
  const venue = venueOf(id);
  const [stats] = await chRows<any>(`
    SELECT count() AS trades, sum(usd) AS volume, uniq(wallet) AS wallets, min(t) AS first, max(t) AS last, argMax(implied_yes, t) AS price,
           sumIf(usd, t >= now() - INTERVAL 24 HOUR) AS volume_24h, quantileExact(0.9)(usd) AS p90_usd
    FROM ${trades(venue, "market_id = {m:String}")}`, { m: id });
  const signals = await pgRows(`SELECT ${SIGNAL_COLS} FROM signals s LEFT JOIN markets m ON m.id = s.market_id WHERE s.market_id = $1 ORDER BY s.fired_at DESC LIMIT 50`, [id]);
  return c.json({
    market: { ...m, venue },
    stats: stats ? { ...stats, trades: Number(stats.trades), wallets: Number(stats.wallets), first: iso(stats.first), last: iso(stats.last) } : null,
    signals: await (async () => { const wl = await worldLinks(signals.map((s: any) => ({ id: s.market_id, question: s.question ?? null, event: s.event_title ?? null, outcome: s.outcome_label ?? null }))); return signals.map((s: any) => ({ ...s, grade: gradeOf(s), world: wl.get(s.market_id) ?? null })); })(),
  });
});

/** Candles of the YES-implied price with buy-side flow split, auto-sized to the market's life (or ?interval=1m|5m|1h|1d). */
api.get("/markets/:id/candles", async (c) => {
  const id = decodeURIComponent(c.req.param("id"));
  if (!isId(id)) return c.json({ error: "bad id" }, 400);
  const venue = venueOf(id);
  const [span] = await chRows<{ a: number; b: number }>(`SELECT toUnixTimestamp(min(t)) AS a, toUnixTimestamp(max(t)) AS b FROM ${trades(venue, "market_id = {m:String}")}`, { m: id });
  const life = span ? Number(span.b) - Number(span.a) : 0;
  const choice = c.req.query("interval") ?? (life < 6 * 3600 ? "1m" : life < 3 * 86400 ? "5m" : life < 60 * 86400 ? "1h" : "1d");
  const seconds = ({ "1m": 60, "5m": 300, "1h": 3600, "1d": 86400 } as Record<string, number>)[choice] ?? 3600;
  const rows = await chRows<any>(`
    SELECT toStartOfInterval(t, INTERVAL ${seconds} SECOND) AS ts, argMin(implied_yes, t) AS open, max(implied_yes) AS high, min(implied_yes) AS low,
           argMax(implied_yes, t) AS close, sum(usd) AS volume, count() AS trades,
           sumIf(usd, side = 'BUY' AND outcome_side = 'YES') + sumIf(usd, side = 'SELL' AND outcome_side = 'NO') AS yes_flow,
           sumIf(usd, side = 'BUY' AND outcome_side = 'NO') + sumIf(usd, side = 'SELL' AND outcome_side = 'YES') AS no_flow
    FROM ${trades(venue, "market_id = {m:String}")} GROUP BY ts ORDER BY ts`, { m: id });
  return c.json({ interval: choice, candles: rows.map((r) => ({ ...r, ts: iso(r.ts), trades: Number(r.trades) })) });
});

api.get("/markets/:id/trades", async (c) => {
  const id = decodeURIComponent(c.req.param("id"));
  if (!isId(id)) return c.json({ error: "bad id" }, 400);
  const minUsd = Number(c.req.query("min_usd") ?? 0) || 0;
  const limit = intParam(c.req.query("limit"), 100, 1, 500);
  const rows = await chRows<any>(`SELECT * FROM ${trades(venueOf(id), "market_id = {m:String}")} WHERE usd >= {min:Float64} ORDER BY t DESC LIMIT {limit:UInt32}`,
    { m: id, min: minUsd, limit });
  const skill = await skillOf(rows.map((r) => r.wallet));
  return c.json({ trades: rows.map((r) => ({ ...r, t: iso(r.t), skill_pct: skill.get(r.wallet) ?? null })) });
});

/** Who holds what: net positions by wallet and outcome, with skill. */
api.get("/markets/:id/holders", async (c) => {
  const id = decodeURIComponent(c.req.param("id"));
  if (!isId(id)) return c.json({ error: "bad id" }, 400);
  const rows = await chRows<any>(`
    SELECT wallet, outcome_side, any(outcome) AS outcome, sumIf(qty, side = 'BUY') - sumIf(qty, side = 'SELL') AS net_qty,
           sumIf(usd, side = 'BUY') AS bought_usd, sumIf(usd, side = 'SELL') AS sold_usd, count() AS trades,
           sumIf(usd * price, side = 'BUY') / nullIf(sumIf(usd, side = 'BUY'), 0) AS avg_entry, min(t) AS first, max(t) AS last
    FROM ${trades(venueOf(id), "market_id = {m:String}")} GROUP BY wallet, outcome_side HAVING net_qty > 0.5
    ORDER BY net_qty DESC LIMIT 60`, { m: id });
  const skill = await skillOf(rows.map((r) => r.wallet));
  return c.json({ holders: rows.map((r) => ({ ...r, trades: Number(r.trades), first: iso(r.first), last: iso(r.last), skill_pct: skill.get(r.wallet) ?? null })) });
});

// ---------- wallets ----------
async function skillOf(wallets: string[]): Promise<Map<string, number>> {
  const ws = [...new Set(wallets)].filter(Boolean);
  if (!ws.length) return new Map();
  const rows = await pgRows<{ address: string; skill_pct: number }>(
    "SELECT address, skill_pct FROM wallet_scores WHERE category = 'all' AND skill_pct IS NOT NULL AND address = ANY($1)", [ws]);
  return new Map(rows.map((r) => [r.address, r.skill_pct]));
}

async function walletSummary(address: string, venue?: Venue) {
  const v: Venue = venue ?? (address.startsWith("0x") ? "polymarket" : "world");
  const [scores, profile, funding, entity, [stats]] = await Promise.all([
    pgRows("SELECT category, n_markets, n_trades, volume_usd, pnl_usd, roi, edge, skill, skill_pct, avg_lead_minutes FROM wallet_scores WHERE address = $1 ORDER BY category", [address]),
    pgRows("SELECT first_tx_at, tx_count_est, established, first_world_at, funding_checked_at FROM wallet_profile WHERE address = $1", [address]),
    pgRows(`SELECT f.funder, f.asset, f.amount, f.block_time, f.minutes_before_first_world, k.name AS funder_name, k.category AS funder_category, k.role AS funder_role
            FROM wallet_funding f LEFT JOIN known_addresses k ON k.address = f.funder WHERE f.wallet = $1 ORDER BY f.block_time LIMIT 20`, [address]),
    pgRows(`SELECT e.id, e.kind, e.display_name, e.size, e.confidence, e.stats, em.role FROM entity_members em JOIN entities e ON e.id = em.entity_id WHERE em.address = $1`, [address]),
    chRows<any>(`SELECT count() AS trades, sum(usd) AS volume, uniq(market_id) AS markets, min(t) AS first, max(t) AS last
                 FROM ${walletTrades(v)}`, { w: address }),
  ]);
  return { address, venue: v, scores, profile: profile[0] ?? null, funding, entities: entity,
    stats: stats ? { trades: Number(stats.trades), volume: stats.volume, markets: Number(stats.markets), first: iso(stats.first), last: iso(stats.last) } : null };
}

api.get("/wallets/:address", async (c) => {
  const address = c.req.param("address");
  if (!isAddress(address)) return c.json({ error: "bad address" }, 400);
  const summary = await walletSummary(address);
  const v = summary.venue;
  const [recent, positions, signals, daily] = await Promise.all([
    chRows<any>(`SELECT * FROM ${walletTrades(v)} ORDER BY t DESC LIMIT 100`, { w: address }),
    v === "world"
      ? chRows<any>(`SELECT market_id, toString(outcome_side) AS outcome_side, category, net_qty, buy_paid, sell_received, entry_price, resolved, won, settle_value, pnl, first_entry, last_trade, n_trades
                     FROM wallet_positions FINAL WHERE wallet = {w:String} ORDER BY last_trade DESC LIMIT 200`, { w: address })
      : chRows<any>(`SELECT market_id, outcome_side, sumIf(qty, side = 'BUY') - sumIf(qty, side = 'SELL') AS net_qty, sumIf(usd, side = 'BUY') AS buy_paid,
                            sumIf(usd, side = 'SELL') AS sell_received, sumIf(usd * price, side = 'BUY') / nullIf(sumIf(usd, side = 'BUY'), 0) AS entry_price,
                            min(t) AS first_entry, max(t) AS last_trade, count() AS n_trades
                     FROM ${walletTrades(v)} GROUP BY market_id, outcome_side ORDER BY last_trade DESC LIMIT 200`, { w: address }),
    pgRows(`SELECT ${SIGNAL_COLS} FROM signals s LEFT JOIN markets m ON m.id = s.market_id WHERE s.wallet = $1 ORDER BY s.fired_at DESC LIMIT 50`, [address]),
    chRows<any>(`SELECT toDate(t) AS d, sumIf(usd, side = 'BUY') AS bought, sumIf(usd, side = 'SELL') AS sold, count() AS trades
                 FROM ${walletTrades(v)} GROUP BY d ORDER BY d`, { w: address }),
  ]);
  const ids = [...new Set([...recent, ...positions].map((r) => r.market_id))];
  const meta = ids.length ? await pgRows<any>("SELECT id, question, category, status, resolved_outcome FROM markets WHERE id = ANY($1)", [ids]) : [];
  const mm = new Map(meta.map((m) => [m.id, m]));
  return c.json({
    ...summary,
    recent: recent.map((r) => ({ ...r, t: iso(r.t), question: mm.get(r.market_id)?.question ?? null })),
    positions: positions.map((p) => {
      const m = mm.get(p.market_id);
      const won = p.won ?? (m?.resolved_outcome ? (m.resolved_outcome === p.outcome_side ? 1 : 0) : null);
      return { ...p, n_trades: Number(p.n_trades), first_entry: iso(p.first_entry), last_trade: iso(p.last_trade), question: m?.question ?? null,
        category: p.category ?? m?.category ?? null, won, resolved: p.resolved ?? (m?.resolved_outcome ? 1 : 0) };
    }),
    signals: await (async () => { const wl = await worldLinks(signals.map((s: any) => ({ id: s.market_id, question: s.question ?? null, event: s.event_title ?? null, outcome: s.outcome_label ?? null }))); return signals.map((s: any) => ({ ...s, grade: gradeOf(s), world: wl.get(s.market_id) ?? null })); })(),
    daily: daily.map((d) => ({ ...d, trades: Number(d.trades) })),
  });
});

api.get("/entities/:id", async (c) => {
  const id = c.req.param("id");
  if (!isId(id)) return c.json({ error: "bad id" }, 400);
  const [e] = await pgRows<any>("SELECT * FROM entities WHERE id = $1", [id]);
  if (!e) return c.json({ error: "not found" }, 404);
  const members = await pgRows<any>("SELECT address, role, joined_at FROM entity_members WHERE entity_id = $1 ORDER BY role DESC, joined_at LIMIT 500", [id]);
  const skill = await skillOf(members.map((m) => m.address));
  const flows = members.length ? await chRows<any>(`
    SELECT wallet, count() AS trades, sum(usd) AS volume, uniq(market_id) AS markets, max(t) AS last
    FROM ${trades("world", "taker IN {w:Array(String)}", false)} GROUP BY wallet`, { w: members.map((m) => m.address) }) : [];
  const fm = new Map(flows.map((f) => [f.wallet, f]));
  return c.json({ entity: e, members: members.map((m) => ({ ...m, skill_pct: skill.get(m.address) ?? null,
    trades: Number(fm.get(m.address)?.trades ?? 0), volume: fm.get(m.address)?.volume ?? 0, markets: Number(fm.get(m.address)?.markets ?? 0), last: iso(fm.get(m.address)?.last) })) });
});

// ---------- leaderboard ----------
api.get("/leaderboard", async (c) => {
  const segment = c.req.query("segment") === "fast" ? "fast" : c.req.query("segment") === "event" ? "event" : "all";
  const limit = intParam(c.req.query("limit"), 50, 1, 200);
  const rows = await pgRows(`SELECT s.address, s.n_markets, s.n_trades, s.volume_usd, s.pnl_usd, s.roi, s.edge, s.skill, s.skill_pct, s.avg_lead_minutes
    FROM wallet_scores s WHERE s.category = $1 AND s.n_markets >= 5 ORDER BY s.skill DESC NULLS LAST LIMIT $2`, [segment, limit]);
  return c.json({ segment, wallets: rows });
});

// ---------- ledger ----------
api.get("/ledger/batches", async (c) => {
  const limit = intParam(c.req.query("limit"), 50, 1, 200);
  const rows = await pgRows<any>(`SELECT id, cluster, window_start, window_end, merkle_root, n_leaves, tx_signature, slot, committed_at
    FROM ledger_batches WHERE tx_signature IS NOT NULL ORDER BY id DESC LIMIT $1`, [limit]);
  return c.json({ batches: rows.map((b) => ({ ...b, explorer: `https://explorer.solana.com/tx/${b.tx_signature}?cluster=${b.cluster}` })) });
});

api.get("/ledger/stats", (c) => cached("ledger-stats", 60, async () => {
  const byType = await pgRows<any>(`
    SELECT s.type, s.venue, count(*) AS fired,
           count(*) FILTER (WHERE m.resolved_outcome IN ('YES', 'NO') AND s.direction IS NOT NULL) AS graded,
           avg(CASE WHEN s.direction = m.resolved_outcome THEN 1.0 ELSE 0.0 END) FILTER (WHERE m.resolved_outcome IN ('YES', 'NO') AND s.direction IS NOT NULL) AS win_rate,
           avg(s.price_at_fire) FILTER (WHERE m.resolved_outcome IN ('YES', 'NO') AND s.direction IS NOT NULL) AS avg_price
    FROM signals s LEFT JOIN markets m ON m.id = s.market_id WHERE s.status <> 'void' GROUP BY 1, 2 ORDER BY 3 DESC`);
  return { by_type: byType.map((r) => ({ ...r, edge: r.win_rate != null && r.avg_price != null ? r.win_rate - r.avg_price : null })) };
}).then((r) => c.json(r)));

// ---------- search ----------
api.get("/search", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return c.json({ results: [] });
  if (isAddress(q)) return c.json({ results: [{ kind: "wallet", id: q, label: q }] });
  if (/^S-[A-Z0-9]{6,20}$/i.test(q)) return c.json({ results: [{ kind: "signal", id: q.toUpperCase(), label: q.toUpperCase() }] });
  const rows = await pgRows<any>(`SELECT id, question, venue, status, category FROM markets WHERE question ILIKE $1
    ORDER BY (status = 'open') DESC, updated_at DESC LIMIT 15`, [`%${q}%`]);
  return c.json({ results: rows.map((r) => ({ kind: "market", id: r.id, label: r.question, venue: r.venue, status: r.status, category: r.category })) });
});

// ---------- home (public landing page) ----------
/** Everything the landing hero needs in one call: real recent trades (the crowd), recent signals (the tells), depth numbers. */
const buildHome = async () => {
  const [recent, signals, [counts], [pgc], topMarkets, polyWallet, solWallet] = await Promise.all([
    chRows<{ venue: string; wallet: string; side: string; outcome_side: string; price: number; usd: number; t: string; market_id: string; fs: number | null }>(`
      WITH x AS (SELECT venue, wallet, side, outcome_side, price, usd, t, market_id FROM ${trades("all", "block_time >= now() - INTERVAL 60 MINUTE")}
                 WHERE outcome_side IN ('YES', 'NO') ORDER BY t DESC LIMIT 1500)
      SELECT x.*, toUnixTimestamp(f.fs) AS fs FROM x
      LEFT JOIN (SELECT venue, wallet, min(first_seen) AS fs FROM wallet_first_trade WHERE wallet IN (SELECT wallet FROM x) GROUP BY venue, wallet) AS f
        ON f.venue = x.venue AND f.wallet = x.wallet`),
    pgRows<any>(`SELECT s.id, s.type, s.fired_at, s.venue, s.score, s.sentence, s.market_id, s.wallet, s.direction, s.price_at_fire, s.batch_id, m.question
                 FROM signals s LEFT JOIN markets m ON m.id = s.market_id WHERE s.status <> 'void' ORDER BY s.fired_at DESC LIMIT 24`),
    chRows<{ wallets: number; world_trades: number; poly_trades: number; tx_decoded: number; perp_trades: number; perp_wallets: number; perp_markets: number }>(`
      SELECT (SELECT uniqExact(venue, wallet) FROM wallet_first_trade) AS wallets, (SELECT count() FROM world_fills) AS world_trades,
             (SELECT count() FROM poly_trades) AS poly_trades, (SELECT count() FROM world_signatures) AS tx_decoded,
             (SELECT count() FROM perp_trades FINAL SETTINGS do_not_merge_across_partitions_select_final = 1) AS perp_trades,
             (SELECT uniq(venue, if(wallet != '', wallet, account)) FROM perp_trades) AS perp_wallets,
             (SELECT uniq(venue, market) FROM perp_trades) AS perp_markets`),
    pgRows<{ markets: number; signals: number; batches: number; scored: number }>(`
      SELECT (SELECT count(*) FROM markets) AS markets, (SELECT count(*) FROM signals WHERE status <> 'void') AS signals,
             (SELECT count(*) FROM ledger_batches WHERE tx_signature IS NOT NULL) AS batches,
             (SELECT count(DISTINCT address) FROM wallet_scores) AS scored`),
    // trending, for the hero search: the most-traded open event markets today, an active Polygon wallet, a skilled Solana wallet
    chRows<{ market_id: string; volume: number }>(`
      SELECT market_id, sum(usd) AS volume FROM ${trades("polymarket", "block_time >= now() - INTERVAL 24 HOUR")}
      WHERE dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') NOT IN ('crypto')
        AND dictGetOrDefault('markets_dict', 'status', tuple(market_id), '') = 'open'
      GROUP BY market_id ORDER BY volume DESC LIMIT 60`),
    chRows<{ wallet: string }>(`SELECT wallet FROM ${trades("polymarket", "block_time >= now() - INTERVAL 6 HOUR")} GROUP BY wallet ORDER BY sum(usd) DESC LIMIT 1`),
    pgRows<{ address: string }>(`SELECT address FROM wallet_scores WHERE category = 'event' AND n_markets >= 5 AND address NOT LIKE '0x%' ORDER BY skill DESC NULLS LAST LIMIT 1`),   // a top Solana (World) wallet
  ]);
  const skill = await skillOf(recent.map((t) => t.wallet));
  // a readable question: skip spreads, totals and "Game N" sub-markets
  const tm = topMarkets.length ? await pgRows<{ id: string; question: string; category: string | null }>("SELECT id, question, category FROM markets WHERE id = ANY($1)", [topMarkets.map((m) => m.market_id)]) : [];
  const meta = new Map(tm.map((m) => [m.id, m]));
  const candidates = topMarkets.map((m) => ({ id: m.market_id, question: meta.get(m.market_id)?.question ?? "", category: meta.get(m.market_id)?.category ?? "other" }))
    .filter((m) => m.question.startsWith("Will ") && m.question.length <= 64 && !/O\/U|Spread|Game \d|Map \d|\d{4}-\d{2}-\d{2}/.test(m.question));
  // prefer questions that read as "intelligence" (politics, economics, awards), then anything readable
  const rank = (c: string) => (["politics", "economics", "awards"].includes(c) ? 0 : c === "other" ? 1 : 2);
  const best = [...candidates].sort((a, b) => rank(a.category) - rank(b.category))[0];
  const readable = best ? { id: best.id, question: best.question } : (topMarkets[0] ? { id: topMarkets[0].market_id, question: meta.get(topMarkets[0].market_id)?.question ?? "" } : null);
  const ids = [...new Set(recent.map((t) => t.market_id))];
  const qs = ids.length ? await pgRows<{ id: string; question: string | null; outcome: string | null }>("SELECT id, question, NULL AS outcome FROM markets WHERE id = ANY($1)", [ids]) : [];
  const qmap = new Map(qs.map((q) => [q.id, (q.question ?? "").replace(/\s+/g, " ").slice(0, 64)]));
  const starts = await venueStarts(); const now = Date.now() / 1000;
  const freshOk = (v: string) => now - (starts.get(v) ?? now) > 7 * 86400;
  return {
    stats: {
      wallets_tracked: Number(counts!.wallets) + Number(counts!.perp_wallets),
      trades_indexed: Number(counts!.world_trades) + Number(counts!.poly_trades) + Number(counts!.perp_trades),
      transactions_scanned: Number(counts!.tx_decoded), markets: Number(pgc!.markets) + Number(counts!.perp_markets), wallets_scored: Number(pgc!.scored),
      signals_on_chain: Number(pgc!.signals), ledger_batches: Number(pgc!.batches), venues_live: 5,
      perp_trades: Number(counts!.perp_trades), perp_wallets: Number(counts!.perp_wallets), perp_markets: Number(counts!.perp_markets),
    },
    // compact rows: the hero draws ~2,000 of them
    trades: recent.map((t) => ({
      v: t.venue === "world" ? "w" : "p", w: t.wallet, s: t.side === "BUY" ? 1 : 0, y: t.outcome_side === "YES" ? 1 : 0,
      p: Math.round(t.price * 1000) / 1000, u: Math.round(t.usd * 100) / 100,
      k: skill.get(t.wallet) ?? null, a: t.fs && freshOk(t.venue) ? Math.round((now - Number(t.fs)) / 3600) : null,
      q: qmap.get(t.market_id) || null,
    })).filter((t) => t.q),
    signals,
    trending: { market: readable, polygon_wallet: polyWallet[0]?.wallet ?? null, solana_wallet: solWallet[0]?.address ?? null },
  };
};
// served from memory, refreshed in the background: the hero's moving tape must never wait on these queries
api.get("/home", async (c) => { c.header("cache-control", "public, max-age=15"); return c.json(await warm("home", 60, buildHome)); });
setTimeout(() => void warm("home", 60, buildHome).catch(() => {}), 2_000);   // build once at boot, so the first visitor doesn't wait
