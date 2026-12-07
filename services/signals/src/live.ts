// Live signal engine: every 30 seconds score new trades on both venues, write signals with plain-English sentences,
// and queue funding lookups for World wallets behind them (ingest-world drains priority > 0 requests).

import { createHash } from "node:crypto";
import type { ClickHouseClient } from "@clickhouse/client";
import type pg from "pg";
import { candidates, freshStart, loadContext, toFeatures } from "./features.js";
import { freshVerdict, isSmartMoneyMove, isUnusualFlow, scoreTrade, sentence, type SignalType, type TradeFeatures, type Venue } from "./score.js";

/** Live thresholds. Revisit after every backtest (docs/signals.md). */
export const THRESHOLDS = { cluster_check: 35 };   // cluster lookups start here (unusual_flow itself fires at 70+, see score.ts)
const DEDUPE_MINUTES = 30;
const PUBLIC_DELAY_MINUTES = 15;   // free tier sees signals 15 minutes later (PLAN.md §24)

const canonical = (o: unknown): string =>
  Array.isArray(o) ? `[${o.map(canonical).join(",")}]`
  : o && typeof o === "object" ? `{${Object.keys(o as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((o as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(o);

export interface Fired { id: string; type: SignalType; f: TradeFeatures; score: number; sentence: string }

async function writeSignal(db: pg.Pool, type: SignalType, f: TradeFeatures, score: number, reasons: unknown, text: string, entityId: string | null): Promise<Fired | null> {
  const payload = { type, venue: f.venue, market_id: f.marketId, wallet: f.wallet, trade_id: f.tradeId, direction: f.direction,
    price: Number(f.price.toFixed(6)), usd: Number(f.usd.toFixed(2)), fired_at: f.firedAt, score, reasons };
  const payloadHash = createHash("sha256").update(canonical(payload)).digest("hex");
  const id = `S-${payloadHash.slice(0, 10).toUpperCase()}`;
  const r = await db.query(
    `INSERT INTO signals (id, type, fired_at, market_id, wallet, entity_id, venue, score, direction, price_at_fire, reasons, sentence, payload_hash, public_at, payload)
     SELECT $1, $2, to_timestamp($3), $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, to_timestamp($3) + make_interval(mins => $14), $16
     WHERE EXISTS (SELECT 1 FROM markets WHERE id = $4)
       AND NOT EXISTS (SELECT 1 FROM signals WHERE type = $2 AND market_id = $4 AND wallet IS NOT DISTINCT FROM $5::text
                       AND fired_at > to_timestamp($3) - make_interval(mins => $15))
     ON CONFLICT (id) DO NOTHING`,
    [id, type, f.firedAt, f.marketId, f.wallet || null, entityId, f.venue, score, f.direction, f.price, JSON.stringify(reasons), text, payloadHash,
     PUBLIC_DELAY_MINUTES, DEDUPE_MINUTES, canonical(payload)]);
  return r.rowCount ? { id, type, f, score, sentence: text } : null;
}

/** World: other wallets of the same entity buying the same outcome within 6 hours. */
async function clusterCheck(ch: ClickHouseClient, db: pg.Pool, f: TradeFeatures): Promise<{ entity: string; wallets: number; total: number } | null> {
  const { rows } = await db.query<{ entity_id: string; members: string[] }>(
    `SELECT w.entity_id, array_agg(m.address) AS members FROM wallets w JOIN wallets m ON m.entity_id = w.entity_id
     WHERE w.address = $1 AND w.entity_id IS NOT NULL GROUP BY w.entity_id`, [f.wallet]);
  const ent = rows[0];
  if (!ent || ent.members.length < 2) return null;
  const rs = await ch.query({ query: `
    SELECT uniqExact(taker) AS wallets, sum(toFloat64(notional_usd)) AS total FROM world_fills FINAL
    WHERE market_id = {m:String} AND side = 'BUY' AND toString(outcome_side) = {d:String} AND reverted = 0
      AND (taker IN {w:Array(String)} OR payer IN {w:Array(String)})
      AND block_time BETWEEN toDateTime({t:UInt32} - 21600) AND toDateTime({t:UInt32})`,
    query_params: { m: f.marketId, d: f.direction, w: ent.members.slice(0, 500), t: f.firedAt }, format: "JSONEachRow" });
  const r = ((await rs.json()) as Array<{ wallets: string; total: string }>)[0];
  return r && Number(r.wallets) >= 2 ? { entity: ent.entity_id, wallets: Number(r.wallets), total: Number(r.total) } : null;
}

/** Smart vs crowd: skilled wallets' lean disagrees with the price by 15 cents or more. One signal per market per 6h. */
/**
 * Smart money vs the crowd: top-decile wallets hold a clearly different share of their money on YES than everyone else
 * (market_lean compares the share of open-position value on YES, so cheap and expensive sides are treated alike).
 */
async function divergence(db: pg.Pool): Promise<Fired[]> {
  const { rows } = await db.query<{ market_id: string; venue: Venue; question: string | null; lean_yes: number; crowd_yes: number; disagreement: number; n_skilled: number; price_yes: number }>(
    `SELECT l.market_id, m.venue, m.question, l.lean_yes, l.crowd_yes, l.disagreement, l.n_skilled, l.price_yes
     FROM market_lean l JOIN markets m ON m.id = l.market_id
     WHERE abs(l.disagreement) >= 0.15 AND l.n_skilled >= 5 AND l.skilled_exposure_usd >= 2000 AND l.crowd_yes IS NOT NULL
       AND m.status = 'open' AND l.price_yes BETWEEN 0.02 AND 0.98 AND l.segment = 'event'
       -- not backtested yet: decision-driven categories only (sports showed no edge; "other" is weather, tweet counts...)
       AND m.category IN ('politics', 'economics', 'awards') AND (m.ends_at IS NULL OR m.ends_at > now())
       AND l.updated_at > now() - interval '1 hour'
       AND NOT EXISTS (SELECT 1 FROM signals s WHERE s.type = 'smart_crowd_divergence' AND s.market_id = l.market_id AND s.fired_at > now() - interval '7 days')   -- once a week per market, not every refresh
     ORDER BY abs(l.disagreement) * ln(1 + l.n_skilled) DESC LIMIT 5`);   // never a burst: at most 5 per tick, strongest first
  const out: Fired[] = [];
  const now = Math.floor(Date.now() / 1000);
  for (const r of rows) {
    const direction = r.disagreement > 0 ? "YES" : "NO";
    const score = Math.min(100, Math.round(Math.abs(r.disagreement) * 150 + Math.min(r.n_skilled, 20) * 2));
    const reasons = { skilled_yes_share: Number(r.lean_yes.toFixed(3)), crowd_yes_share: Number(r.crowd_yes.toFixed(3)), n_skilled: r.n_skilled, price_yes: Number(r.price_yes.toFixed(3)) };
    const q = r.question ? `"${r.question.replace(/\s+/g, " ").slice(0, 90)}"` : "this market";
    const text = `On ${q}, ${r.n_skilled} top-10% wallets hold ${Math.round(r.lean_yes * 100)}% of their money on YES vs ${Math.round(r.crowd_yes * 100)}% for everyone else (YES at ${Math.round(r.price_yes * 100)}¢).`;
    const f = { venue: r.venue, marketId: r.market_id, wallet: "", tradeId: "", direction, price: direction === "YES" ? r.price_yes : 1 - r.price_yes,
      usd: 0, firedAt: now, question: r.question } as unknown as TradeFeatures;
    const x = await writeSignal(db, "smart_crowd_divergence", f, score, reasons, text, null);
    if (x) out.push(x);
  }
  return out;
}

export const scored: Record<Venue, number> = { world: 0, polymarket: 0 };
const startsAt = new Map<Venue, number>();

export async function liveTick(ch: ClickHouseClient, db: pg.Pool, cursors: Map<Venue, number>, starts: Map<Venue, number>): Promise<Fired[]> {
  const fired: Fired[] = [];
  const now = Math.floor(Date.now() / 1000);
  for (const venue of ["world", "polymarket"] as Venue[]) {
    if (!starts.has(venue) || Date.now() - (startsAt.get(venue) ?? 0) > 600_000) {   // re-check every 10 minutes
      starts.set(venue, await freshStart(ch, db, venue)); startsAt.set(venue, Date.now());
    }
    const from = (cursors.get(venue) ?? now - 600) - 120;   // 2-minute overlap; dedupe makes repeats harmless
    const rows = await candidates(ch, venue, from, now + 1);
    const ctx = await loadContext(db, ch, venue, rows, true);
    scored[venue] += rows.length;
    for (const r of rows) {
      const f = toFeatures(r, ctx, starts.get(venue)!);
      const s = scoreTrade(f);
      if (isUnusualFlow(f, s.score)) {
        const x = await writeSignal(db, "unusual_flow", f, s.score, s.reasons, sentence("unusual_flow", f), null);
        if (x) fired.push(x);
      }
      const fresh = freshVerdict(f);
      if (fresh) {
        const x = await writeSignal(db, "fresh_wallet_large_bet", f, s.score,
          { ...Object.fromEntries(s.reasons.map((y) => [y.key, y.points])), confidence: fresh.confidence, basis: fresh.basis, markers: fresh.markers },
          sentence("fresh_wallet_large_bet", f), null);
        if (x) fired.push(x);
      }
      if (isSmartMoneyMove(f)) {
        const x = await writeSignal(db, "smart_money_move", f, s.score,
          { ...Object.fromEntries(s.reasons.map((y) => [y.key, y.points])), skill_pct: f.walletSkillPct, skill_markets: f.walletSkillMarkets, edge: f.walletEdge },
          sentence("smart_money_move", f), null);
        if (x) fired.push(x);
      }
      if (venue === "world" && s.score >= THRESHOLDS.cluster_check) {
        const c = await clusterCheck(ch, db, f);
        if (c) {
          const text = sentence("cluster_accumulation", f, { wallets: c.wallets, total_usd: c.total, window_hours: 6 });
          const x = await writeSignal(db, "cluster_accumulation", f, s.score, { ...Object.fromEntries(s.reasons.map((y) => [y.key, y.points])), cluster_wallets: c.wallets, cluster_usd: c.total }, text, c.entity);
          if (x) fired.push(x);
        }
      }
    }
    cursors.set(venue, rows.length ? Math.max(...rows.map((r) => r.t)) : (cursors.get(venue) ?? now - 600));
  }
  // World wallets behind fired signals get a funding lookup (priority 1 = drained by the live ingester)
  const worldWallets = [...new Set(fired.filter((x) => x.f.venue === "world").map((x) => x.f.wallet))];
  if (worldWallets.length) await db.query(
    `INSERT INTO funding_queue (address, reason, priority) SELECT a, 'signal', 1 FROM unnest($1::text[]) a
     WHERE NOT EXISTS (SELECT 1 FROM wallet_profile p WHERE p.address = a AND p.funding_checked_at > now() - interval '1 day')
     ON CONFLICT (address) DO UPDATE SET priority = 1`, [worldWallets]);
  fired.push(...await divergence(db));
  return fired;
}
