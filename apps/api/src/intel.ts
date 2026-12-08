// Market intel: everything the market (event) page needs in one call.
//   GET /intel/market/:id[?focus=<market id>]
// An event groups a Polymarket market with its siblings (same event slug, markets.series); World markets stand alone.
// The Tell Read is a composite of four transparent components per outcome (signals, skilled money, outsized flow,
// fresh money); every component is returned with its evidence so the page can show its working.
// Skilled vs crowd compares the share of each group's open-position VALUE on YES. Comparing the two groups on the same
// measure cancels the cheap-side bias (a dollar buys many more 5¢ shares than 95¢ shares), so only the difference is used.
// Signed-out callers get the header (event, outcomes, read) only: gated sections are not sent at all.
import { marketAnomaly } from "./anomaly.js";
import { Hono } from "hono";
import { currentUser } from "./auth.js";
import { worldCached, worldLinks } from "./world.js";
import { cached, chRows, pgRows, warm } from "./db.js";
import { isId, trades, venueOf, type Venue } from "./sql.js";

export const intel = new Hono();

const FLOOR: Record<Venue, number> = { world: 25, polymarket: 200 };        // thin-market floor for "usual large trade"
const BIG_MIN: Record<Venue, number> = { world: 100, polymarket: 1000 };    // smallest trade that can count as outsized
const TTL = 45;                                                             // seconds a computed page is reused
const iso = (t: unknown) => (t == null ? null : new Date(typeof t === "string" && !t.endsWith("Z") && !t.includes("+") ? `${t.replace(" ", "T")}Z` : (t as string)).toISOString());
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);
const usdText = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x).toLocaleString("en-US")}`);

/** Per-step timings (returned to the preview token only). */
function timer() {
  const ms: Record<string, number> = {};
  const t = async <T>(k: string, p: Promise<T>): Promise<T> => { const a = Date.now(); try { return await p; } finally { ms[k] = Date.now() - a; } };
  return { ms, t };
}

/**
 * Trades with duplicates removed, cheaply: duplicates can only come from the live feed overlapping a history backfill,
 * which is recent, so FINAL (per partition) runs on the last 30 days only and older trades are read as they are.
 */
function dedupTrades(venue: Venue, where: string): string {
  return `(SELECT * FROM ${trades(venue, `${where} AND block_time < now() - INTERVAL 30 DAY`, false)}
           UNION ALL SELECT * FROM ${trades(venue, `${where} AND block_time >= now() - INTERVAL 30 DAY`)})`;
}

/** Polymarket event title from the public Gamma API (cached); null when unavailable. */
async function eventTitle(slug: string): Promise<string | null> {
  return cached(`event-title:${slug}`, 6 * 3600, async () => {
    try {
      const r = await fetch(`https://gamma-api.polymarket.com/events?slug=${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(4000) });
      const j = (await r.json()) as Array<{ title?: string }>;
      return j[0]?.title ?? null;
    } catch { return null; }
  });
}

/** Outcome names from sibling questions: strip the shared prefix and suffix ("Will Anora win Best Picture?" -> "Anora"). */
export function outcomeNames(questions: string[]): string[] {
  if (questions.length < 2) return questions.map(() => "Yes");
  const words = questions.map((q) => q.split(" "));
  let pre = 0; while (words.every((w) => w[pre] !== undefined && w[pre] === words[0]![pre])) pre++;
  let suf = 0; while (words.every((w) => w.length - suf - 1 > pre && w[w.length - 1 - suf] === words[0]![words[0]!.length - 1 - suf])) suf++;
  return words.map((w, i) => { const n = w.slice(pre, w.length - suf).join(" ").replace(/[?]$/, ""); return n || questions[i]!; });
}

interface Component { key: "signals" | "skilled" | "outsized" | "fresh"; label: string; dir: number; strength: number; evidence: string }
export interface Read { score: number; dir: "YES" | "NO" | null; confidence: "high" | "medium" | "low"; components: Component[]; sentence: string }

/** The composite read for one outcome market. Each component is 0-25 and votes YES (+1) or NO (-1). */
export function composeRead(x: {
  skilledShare: number | null; crowdShare: number | null; nSkilled: number; signals: Array<{ score: number; direction: string | null }>;
  bigYes: number; bigNo: number; freshYes: number | null; freshNo: number | null; ref: number; volume90: number; bigMin: number;
}): Read {
  const c: Component[] = [];
  const dirSigs = x.signals.filter((s) => s.direction === "YES" || s.direction === "NO");
  const sigVote = dirSigs.reduce((a, s) => a + (s.direction === "YES" ? 1 : -1) * s.score, 0);
  const sigMax = dirSigs.reduce((a, s) => Math.max(a, s.score), 0);
  c.push({ key: "signals", label: "Signals", dir: sign(sigVote), strength: dirSigs.length ? 25 * sigMax / 100 : 0,
    evidence: dirSigs.length ? `${dirSigs.length} trade signal${dirSigs.length > 1 ? "s" : ""}, strongest ${sigMax}` : "no trade signals in 14 days" });
  const ok = x.skilledShare != null && x.crowdShare != null && x.nSkilled >= 3;
  const gap = ok ? x.skilledShare! - x.crowdShare! : 0;
  c.push({ key: "skilled", label: "Skilled money", dir: ok ? sign(gap) : 0,
    strength: ok ? 25 * Math.min(1, Math.abs(gap) / 0.25) * Math.min(1, x.nSkilled / 8) : 0,
    evidence: ok ? `${x.nSkilled.toLocaleString("en-US")} skilled wallets hold ${Math.round(x.skilledShare! * 100)}% of their money on YES vs ${Math.round(x.crowdShare! * 100)}% for everyone else`
      : `${x.nSkilled} skilled wallets hold it (need 3)` });
  const flow = (yes: number, no: number, label: string, key: Component["key"], what: string): Component => {
    const tot = yes + no; const net = yes - no;
    const scale = Math.max(5 * x.ref, 0.05 * x.volume90, 2 * x.bigMin);   // $5k is a lot in a thin market, noise in a $100M one
    return { key, label, dir: sign(net), strength: tot > 0 ? 25 * (Math.abs(net) / tot) * Math.min(1, tot / scale) : 0,
      evidence: tot > 0 ? `${usdText(tot)} ${what}, ${Math.round((Math.max(yes, no) / tot) * 100)}% ${yes >= no ? "YES" : "NO"}` : `nothing ${what} in 7 days` };
  };
  c.push(flow(x.bigYes, x.bigNo, "Outsized flow", "outsized", "in outsized trades"));
  if (x.freshYes == null || x.freshNo == null) c.push({ key: "fresh", label: "New wallets", dir: 0, strength: 0, evidence: "wallet history still loading" });
  else c.push(flow(x.freshYes, x.freshNo, "New wallets", "fresh", "from new wallets"));
  const vote = c.reduce((a, k) => a + k.dir * k.strength, 0);
  const dir = sign(vote);
  const withDir = c.filter((k) => k.dir === dir && k.strength > 0).reduce((a, k) => a + k.strength, 0);
  const against = c.filter((k) => k.dir === -dir && k.strength > 0).reduce((a, k) => a + k.strength, 0);
  const score = dir === 0 ? 0 : Math.round(clamp(withDir - 0.5 * against, 0, 100));
  const agree = c.filter((k) => k.dir === dir && k.strength >= 8).length;
  const confidence = agree >= 3 ? "high" : agree === 2 ? "medium" : "low";
  const parts = c.filter((k) => k.dir === dir && k.strength >= 4).sort((a, b) => b.strength - a.strength).map((k) => k.evidence);
  return { score, dir: dir > 0 ? "YES" : dir < 0 ? "NO" : null, confidence, components: c.map((k) => ({ ...k, strength: Math.round(k.strength) })),
    sentence: parts.length ? `${parts.slice(0, 3).join("; ")}.` : "No informed flow stands out yet." };
}

type Split = { sy: number; sn: number; cy: number; cn: number; nsk: number };

/** Value of open positions on YES/NO, skilled (top 25% by track record) vs everyone else, per market. */
async function positionSplit(venue: Venue, ids: string[]): Promise<Map<string, Split>> {
  const out = new Map<string, Split>();
  if (!ids.length) return out;
  if (venue === "polymarket") {
    const r = await chRows<{ market_id: string; sy: number; sn: number; cy: number; cn: number; nsk: number }>(`
      SELECT p.market_id AS market_id,
             sumIf(p.settle_value, p.outcome_side = 'YES' AND ifNull(s.wallet, '') != '') AS sy, sumIf(p.settle_value, p.outcome_side = 'NO' AND ifNull(s.wallet, '') != '') AS sn,
             sumIf(p.settle_value, p.outcome_side = 'YES' AND ifNull(s.wallet, '') = '') AS cy, sumIf(p.settle_value, p.outcome_side = 'NO' AND ifNull(s.wallet, '') = '') AS cn,
             uniqExactIf(p.wallet, ifNull(s.wallet, '') != '') AS nsk
      FROM poly_open_positions AS p
      LEFT JOIN (SELECT wallet, segment FROM skilled_wallets_poly) AS s ON s.wallet = p.wallet AND s.segment = p.segment
      WHERE p.market_id IN {ids:Array(String)} GROUP BY p.market_id`, { ids });
    for (const x of r) out.set(x.market_id, { sy: Number(x.sy), sn: Number(x.sn), cy: Number(x.cy), cn: Number(x.cn), nsk: Number(x.nsk) });
    return out;
  }
  const r = await chRows<{ market_id: string; wallet: string; side: string; v: number }>(`
    SELECT market_id, wallet, toString(outcome_side) AS side, settle_value AS v FROM wallet_positions FINAL
    WHERE market_id IN {ids:Array(String)} AND resolved = 0 AND net_qty > 0`, { ids });
  const skill = await skillOf([...new Set(r.map((x) => x.wallet))]);
  const seen = new Map<string, Set<string>>();
  for (const x of r) {
    const s = out.get(x.market_id) ?? { sy: 0, sn: 0, cy: 0, cn: 0, nsk: 0 }; const sk = (skill.get(x.wallet)?.pct ?? 0) >= 0.75;
    if (sk) { if (x.side === "YES") s.sy += x.v; else s.sn += x.v; const set = seen.get(x.market_id) ?? new Set(); set.add(x.wallet); seen.set(x.market_id, set); s.nsk = set.size; }
    else if (x.side === "YES") s.cy += x.v; else s.cn += x.v;
    out.set(x.market_id, s);
  }
  return out;
}

const share = (y: number, n: number) => (y + n > 0 ? y / (y + n) : null);

/** Header: the event, its outcomes with reads, the tiles. Everything a signed-out visitor sees. */
async function buildHeader(id: string, focusQ: string | null) {
  const { ms, t } = timer();
  const [m] = await t("market", pgRows<any>("SELECT id, venue, question, category, status, ends_at, resolved_outcome, series, rules, image, event_image, event_title, outcome_label FROM markets WHERE id = $1", [id]));
  if (!m) return null;
  const venue = venueOf(id);
  let siblings = venue === "polymarket" && m.series
    ? await t("siblings", pgRows<any>("SELECT id, question, status, ends_at, resolved_outcome, image, outcome_label FROM markets WHERE series = $1 LIMIT 400", [m.series]))
    : [{ id: m.id, question: m.question, status: m.status, ends_at: m.ends_at, resolved_outcome: m.resolved_outcome, image: m.image, outcome_label: m.outcome_label }];
  const ids: string[] = siblings.map((s: any) => s.id);
  const worldImg = new Map<string, string>();
  if (venue === "world") for (const r of await pgRows<{ market_id: string; image: string }>(
    `SELECT DISTINCT ON (market_id) market_id, image FROM outcome_mints WHERE market_id = ANY($1) AND image IS NOT NULL ORDER BY market_id, (side = 'YES') DESC`, [ids]))
    worldImg.set(r.market_id, r.image);
  const p90Of = (v: number) => Math.max(v || 0, FLOOR[venue]);

  const [mstats, sigs, split, flowRows, fresh24, title] = await Promise.all([
    t("stats", chRows<any>(`
      SELECT market_id, argMax(implied_yes, t) AS price, argMinIf(implied_yes, t, t >= now() - INTERVAL 24 HOUR) AS p24, sum(usd) AS volume,
             sumIf(usd, t >= now() - INTERVAL 24 HOUR) AS volume_24h, sumIf(usd, t >= now() - INTERVAL 90 DAY) AS volume_90d, count() AS trades, uniq(wallet) AS wallets,
             if(countIf(t >= now() - INTERVAL 90 DAY) >= 20, quantileTDigestIf(0.9)(usd, t >= now() - INTERVAL 90 DAY), quantileTDigest(0.9)(usd)) AS p90, max(t) AS last
      FROM ${dedupTrades(venue, "market_id IN {ids:Array(String)}")} GROUP BY market_id SETTINGS do_not_merge_across_partitions_select_final = 1`, { ids })),
    t("signals", pgRows<any>(`SELECT id, type, fired_at, market_id, wallet, score, direction, price_at_fire, sentence, batch_id, status
                 FROM signals WHERE market_id = ANY($1) AND status <> 'void' ORDER BY fired_at DESC LIMIT 200`, [ids])),
    t("split", positionSplit(venue, ids)),
    // outsized and fresh flow per outcome (7 days), YES-directional (buy YES or sell NO)
    t("flow", chRows<any>(`
      WITH x AS (SELECT market_id, wallet, usd, t, (side = 'BUY') = (outcome_side = 'YES') AS yes_dir
                 FROM ${trades(venue, "market_id IN {ids:Array(String)} AND block_time >= now() - INTERVAL 7 DAY")} WHERE usd >= {big:Float64}),
           f AS (SELECT wallet, min(first_seen) AS fs FROM wallet_first_trade WHERE venue = {v:String} AND wallet IN (SELECT wallet FROM x) GROUP BY wallet)
      SELECT x.market_id AS market_id, x.usd AS usd, x.yes_dir AS yes_dir, dateDiff('second', f.fs, x.t) < 86400 AS fresh
      FROM x LEFT JOIN f ON f.wallet = x.wallet SETTINGS do_not_merge_across_partitions_select_final = 1`, { ids, v: venue, big: BIG_MIN[venue] })),
    t("fresh_ok", freshAvailable(venue)),
    venue === "polymarket" && m.series && siblings.length > 1 && !m.event_title ? t("title", eventTitle(m.series)) : Promise.resolve(null),
  ]);
  const st = new Map(mstats.map((r) => [r.market_id, r]));
  // big events list many tiny sibling markets: keep the 60 with the most trading (and always the one asked for)
  if (siblings.length > 60) {
    const keep = new Set([...mstats].sort((a, b) => Number(b.volume) - Number(a.volume)).slice(0, 60).map((r) => r.market_id as string)); keep.add(id);
    siblings = siblings.filter((x: any) => keep.has(x.id));
  }
  const stripped = outcomeNames(siblings.map((s: any) => s.question ?? s.id));
  const names = siblings.map((s: any, i: number) => (siblings.length > 1 && s.outcome_label) || stripped[i]!);
  const outcomes = siblings.map((s: any, i: number) => {
    const r = st.get(s.id); const sp = split.get(s.id);
    const price = Number(r?.price ?? 0.5); const ref = p90Of(Number(r?.p90 ?? 0));
    const rows = flowRows.filter((f) => f.market_id === s.id);
    const big = rows.filter((f) => f.usd >= Math.max(3 * ref, BIG_MIN[venue]));
    const fr = rows.filter((f) => f.fresh);
    const recentSigs = sigs.filter((g) => g.market_id === s.id && Date.now() - new Date(g.fired_at).getTime() < 14 * 86400_000);
    // smart-vs-crowd signals are derived from the skilled-money gap, which has its own component: don't count it twice
    const tradeSigs = recentSigs.filter((g) => g.type !== "smart_crowd_divergence");
    const skilledShare = sp ? share(sp.sy, sp.sn) : null; const crowdShare = sp ? share(sp.cy, sp.cn) : null;
    const read = composeRead({
      skilledShare, crowdShare, nSkilled: sp?.nsk ?? 0, signals: tradeSigs.map((g) => ({ score: Number(g.score), direction: g.direction })),
      bigYes: big.filter((f) => f.yes_dir).reduce((a, f) => a + f.usd, 0), bigNo: big.filter((f) => !f.yes_dir).reduce((a, f) => a + f.usd, 0),
      freshYes: fresh24 ? fr.filter((f) => f.yes_dir).reduce((a, f) => a + f.usd, 0) : null, freshNo: fresh24 ? fr.filter((f) => !f.yes_dir).reduce((a, f) => a + f.usd, 0) : null, ref,
      volume90: Number(r?.volume_90d ?? 0), bigMin: BIG_MIN[venue],
    });
    return {
      id: s.id as string, name: names[i]!, image: (s.image as string | null) ?? worldImg.get(s.id) ?? null, question: s.question as string | null, status: s.status as string, resolved_outcome: s.resolved_outcome as string | null,
      price, change_24h: r?.p24 != null ? price - Number(r.p24) : null, volume: Number(r?.volume ?? 0), volume_24h: Number(r?.volume_24h ?? 0),
      trades: Number(r?.trades ?? 0), wallets: Number(r?.wallets ?? 0), p90: ref, last_trade: iso(r?.last),
      skilled_share: skilledShare, crowd_share: crowdShare, n_skilled: sp?.nsk ?? 0, skilled_usd: sp ? sp.sy + sp.sn : 0, signals: recentSigs.length, trade_signals: tradeSigs.length, read,
      _split: sp ?? null,
    };
  }).filter((o: any) => o.trades > 0 || o.id === id)
    .sort((a: any, b: any) => (b.status === "open" ? 1 : 0) - (a.status === "open" ? 1 : 0) || b.price - a.price);

  const strong = outcomes.filter((o) => o.read.confidence !== "low" && o.read.score >= 35).sort((a, b) => b.read.score - a.read.score);
  const headline = strong[0] ?? outcomes.find((o) => o.status === "open") ?? outcomes[0]!;   // no strong read: lead with the favourite
  const focus = (focusQ && outcomes.find((o) => o.id === focusQ)) || (siblings.length > 1 ? headline : outcomes.find((o) => o.id === id) ?? headline);
  const total = outcomes.reduce((a, o) => ({ volume: a.volume + o.volume, volume_24h: a.volume_24h + o.volume_24h, trades: a.trades + o.trades }), { volume: 0, volume_24h: 0, trades: 0 });
  const recent = sigs.filter((g) => Date.now() - new Date(g.fired_at).getTime() < 14 * 86400_000);
  const outsized = outcomes.reduce((a, o) => a + flowRows.filter((f) => f.market_id === o.id && f.usd >= Math.max(3 * o.p90, BIG_MIN[venue])).reduce((s, f) => s + f.usd, 0), 0);
  const wl = await t("world", worldLinks(outcomes.map((o) => ({ id: o.id, question: o.question, event: m.event_title ?? title ?? null, outcome: siblings.length > 1 ? o.name : null }))));   // the same question on World
  const header = {
    event: { id: m.series ?? m.id, title: m.event_title ?? title ?? m.question, image: m.event_image ?? m.image ?? worldImg.get(m.id) ?? null, venue, category: m.category, ends_at: iso(siblings.map((s: any) => s.ends_at).filter(Boolean).sort().reverse()[0] ?? m.ends_at),
      status: outcomes.some((o) => o.status === "open") ? "open" : m.status, multi: outcomes.length > 1, ...total },
    outcomes: outcomes.map(({ _split, ...o }) => ({ ...o, world: wl.get(o.id) ?? null })), headline: headline.id, focus: focus.id,
    tiles: { signals_14d: recent.length, outsized_7d: outsized, fresh_7d: fresh24 ? flowRows.filter((f) => f.fresh).reduce((a, f) => a + f.usd, 0) : null,
      skilled_wallets: outcomes.reduce((a, o) => a + o.n_skilled, 0) },
  };
  return { header, ctx: { m, venue, sigs, focus, outcomes }, ms };
}

/** Body: the evidence sections for the focused outcome (signed-in only). */
async function buildBody(h: NonNullable<Awaited<ReturnType<typeof buildHeader>>>) {
  const { ms, t } = timer();
  const { m, venue, sigs, focus, outcomes } = h.ctx;
  const evIds = outcomes.map((o) => o.id);
  const [candles, holders, tape, daily] = await Promise.all([
    // hourly price line: context only (the page is about flow, not candles)
    t("price", chRows<any>(`SELECT toStartOfHour(t) AS ts, argMax(implied_yes, t) AS p FROM ${dedupTrades(venue, "market_id = {m:String}")} GROUP BY ts ORDER BY ts SETTINGS do_not_merge_across_partitions_select_final = 1`, { m: focus.id })),
    t("holders", chRows<any>(`
      SELECT wallet, outcome_side, sumIf(qty, side = 'BUY') - sumIf(qty, side = 'SELL') AS net_qty, sumIf(usd, side = 'BUY') AS bought, sumIf(usd, side = 'SELL') AS sold,
             sumIf(usd * price, side = 'BUY') / nullIf(sumIf(usd, side = 'BUY'), 0) AS entry, min(t) AS first, max(t) AS last, count() AS n
      FROM ${dedupTrades(venue, "market_id = {m:String}")} GROUP BY wallet, outcome_side HAVING net_qty > 1
      ORDER BY net_qty * if(outcome_side = 'YES', {p:Float64}, 1 - {p:Float64}) DESC LIMIT 400 SETTINGS do_not_merge_across_partitions_select_final = 1`, { m: focus.id, p: focus.price })),
    t("tape", chRows<any>(`SELECT market_id, wallet, side, outcome_side, price, usd, t FROM ${trades(venue, "market_id IN {ids:Array(String)} AND block_time >= now() - INTERVAL 30 DAY")}
      WHERE usd >= {min:Float64} ORDER BY t DESC LIMIT 60 SETTINGS do_not_merge_across_partitions_select_final = 1`, { ids: evIds, min: Math.max(BIG_MIN[venue] / 2, focus.p90) })),
    t("lines", dailyGroups(venue, focus.id)),
  ]);
  const fresh24 = await freshAvailable(venue);
  const ws = [...new Set([...holders.map((x) => x.wallet), ...tape.map((x) => x.wallet)])];
  const [skill, firsts] = await Promise.all([
    t("skill", skillOf(ws)),
    t("ages", chRows<{ wallet: string; fs: number }>(`SELECT wallet, toUnixTimestamp(min(first_seen)) AS fs FROM wallet_first_trade WHERE venue = {v:String} AND wallet IN {w:Array(String)} GROUP BY wallet`, { v: venue, w: ws })),
  ]);
  const fsOf = new Map(firsts.map((f) => [f.wallet, Number(f.fs)]));
  const sigWallets = new Set(sigs.filter((g) => g.market_id === focus.id && g.wallet).map((g) => g.wallet as string));
  const life0 = candles.length ? new Date(iso(candles[0].ts)!).getTime() : Date.now();
  const lifeSpan = Math.max(1, Date.now() - life0);

  // ---- bubbles: one per wallet, sized by importance ----
  const valued = holders.map((x) => {
    const sidePrice = x.outcome_side === "YES" ? focus.price : 1 - focus.price; const sk = skill.get(x.wallet);
    const value = Number(x.net_qty) * sidePrice; const firstMs = new Date(iso(x.first)!).getTime(); const fs = fsOf.get(x.wallet);
    return { wallet: x.wallet as string, side: x.outcome_side as "YES" | "NO", shares: Number(x.net_qty), value, bought: Number(x.bought), sold: Number(x.sold),
      pnl: value + Number(x.sold) - Number(x.bought), entry: x.entry == null ? null : Number(x.entry), first: iso(x.first), last: iso(x.last), trades: Number(x.n),
      skill_pct: sk?.pct ?? null, skill_markets: sk?.markets ?? null, edge: sk?.edge ?? null,
      age_days: fs ? Math.max(0, (Date.now() / 1000 - fs) / 86400) : null,
      fresh: fresh24 && fs != null && firstMs / 1000 - fs < 86400, early: (firstMs - life0) / lifeSpan < 0.2, signal: sigWallets.has(x.wallet) };
  });
  const maxV = Math.max(1, ...valued.map((v) => v.value));
  const medV = [...valued].map((v) => v.value).sort((a, b) => a - b)[Math.floor(valued.length / 2)] ?? 0;
  const scored = valued.map((v) => {
    const size = Math.sqrt(v.value / maxV);
    const sk = v.skill_pct != null && v.skill_pct >= 0.75 ? (v.skill_pct - 0.75) / 0.25 : 0;
    const importance = clamp(0.5 * size + 0.25 * sk + 0.15 * (v.signal ? 1 : 0) + 0.07 * (v.fresh && v.value >= medV ? 1 : 0) + 0.03 * (v.early ? 1 : 0), 0, 1);
    return { ...v, importance };
  }).sort((a, b) => b.importance - a.importance);
  const { links, groups, funders } = await t("links", linkWallets(scored.slice(0, 120), venue));
  const groupOf = new Map<string, number>(); groups.forEach((g, i) => g.forEach((w) => groupOf.set(w, i)));
  const bubbles = scored.map((b) => ({ ...b, group: groupOf.get(b.wallet) ?? null }));

  // ---- the plain-English caption ----
  const top = bubbles.slice(0, 10); const totalV = bubbles.reduce((a, b) => a + b.value, 0);
  const topV = top.reduce((a, b) => a + b.value, 0); const topNo = top.filter((b) => b.side === "NO").length;
  const caption = bubbles.length
    ? `The 10 most important wallets hold ${Math.round((topV / Math.max(1, totalV)) * 100)}% of the money here; ${topNo >= 6 ? `${topNo} of them are on NO` : topNo <= 4 ? `${10 - topNo} of them are on YES` : "they're split down the middle"}${groups.length ? `, and ${groups.length} linked group${groups.length > 1 ? "s" : ""} stand${groups.length > 1 ? "" : "s"} out` : ""}.`
    : "No open positions yet.";

  // ---- concentration: how much of each side the top 10 hold ----
  const sp = (h.ctx.outcomes.find((o) => o.id === focus.id) as any)?._split as Split | null;
  const sideTotal = { YES: sp ? sp.sy + sp.cy : bubbles.filter((b) => b.side === "YES").reduce((a, b) => a + b.value, 0), NO: sp ? sp.sn + sp.cn : bubbles.filter((b) => b.side === "NO").reduce((a, b) => a + b.value, 0) };
  const conc = (["YES", "NO"] as const).map((side) => {
    const list = bubbles.filter((b) => b.side === side).sort((a, b) => b.value - a.value);
    const top10 = list.slice(0, 10).reduce((a, b) => a + b.value, 0);
    return { side, top10, total: Math.max(top10, sideTotal[side]), holders: list.length };
  });

  // ---- key moments: signals, the biggest skilled entries, the biggest daily move ----
  const moments: Array<{ t: string; kind: string; label: string; side?: string }> = [];
  for (const g of sigs.filter((x) => x.market_id === focus.id).sort((a, b) => Number(b.score) - Number(a.score)).slice(0, 2))
    moments.push({ t: iso(g.fired_at)!, kind: "signal", side: g.direction, label: `Signal ${Number(g.score)}: ${String(g.sentence).replace(/\s+/g, " ").slice(0, 70)}${String(g.sentence).length > 70 ? "…" : ""}` });
  for (const b of bubbles.filter((x) => (x.skill_pct ?? 0) >= 0.9 && x.first).sort((a, b) => b.bought - a.bought).slice(0, 2))
    moments.push({ t: b.first!, kind: "skilled", side: b.side, label: `Top-${Math.max(1, Math.round((1 - b.skill_pct!) * 100))}% wallet bought ${usdText(b.bought)} ${b.side}${b.entry != null ? ` at ${Math.round(b.entry * 100)}¢` : ""}` });
  const days = new Map<string, { o: number; c: number }>();
  for (const k of candles) { const d = iso(k.ts)!.slice(0, 10); const v = days.get(d); if (!v) days.set(d, { o: Number(k.p), c: Number(k.p) }); else v.c = Number(k.p); }
  let best: { d: string; mv: number } | null = null;
  for (const [d, v] of days) { const mv = v.c - v.o; if (!best || Math.abs(mv) > Math.abs(best.mv)) best = { d, mv }; }
  if (best && Math.abs(best.mv) >= 0.02) moments.push({ t: `${best.d}T12:00:00.000Z`, kind: "move", label: `${best.mv > 0 ? "+" : "−"}${Math.round(Math.abs(best.mv) * 100)}¢ in a day` });
  moments.sort((a, b) => a.t.localeCompare(b.t));

  // ---- models on this market: result here + how each model is validated (backtest numbers are real; unvalidated says so) ----
  const evSigs = sigs.filter((g) => evIds.includes(g.market_id));
  const fo = outcomes.find((o) => o.id === focus.id)!;
  const gap = fo.skilled_share != null && fo.crowd_share != null ? Math.round((fo.skilled_share - fo.crowd_share) * 100) : null;
  const scoredWallets = await t("scored", cached(`scored-wallets:${venue}`, 3600, async () => {
    const [r] = await pgRows<{ n: number }>(`SELECT count(*) AS n FROM wallet_scores WHERE category = 'event' AND skill_pct IS NOT NULL AND address ${venue === "polymarket" ? "LIKE" : "NOT LIKE"} '0x%'`);
    return Number(r?.n ?? 0);
  }));
  const models = [
    { code: "uf_rules", name: "Unusual-flow rules", version: "v1", status: "live",
      result: `${evSigs.filter((g) => g.type === "unusual_flow").length}`, result_label: "hits on this event",
      validation: { kind: "backtest", label: "edge per $1 at fire price", value: 0.085, display: "+8.5¢", detail: "50.7% win vs 42.2¢ paid · n=574 · ROI +9.2%" } },
    { code: "fresh", name: "Fresh-wallet profile", version: "v1", status: "live",
      result: `${evSigs.filter((g) => g.type === "fresh_wallet_large_bet").length}`, result_label: "wallets flagged",
      validation: { kind: "backtest", label: "edge on $100k+ first stakes", value: 0.116, display: "+11.6¢", detail: "n=272 non-sports · ROI +13%" } },
    { code: "skill", name: "Skilled-wallet scoring", version: "v1", status: "live",
      result: fo.n_skilled.toLocaleString("en-US"), result_label: "skilled positions here",
      validation: { kind: "coverage", label: "wallets with a scored record", value: null, display: scoredWallets.toLocaleString("en-US"), detail: "5+ resolved markets each, shrunk toward zero for luck" } },
    { code: "lean", name: "Smart money vs crowd", version: "v1", status: "live",
      result: gap == null ? "–" : `${gap >= 0 ? "+" : "−"}${Math.abs(gap)} pts`, result_label: gap == null ? "no lean yet" : "more YES than the crowd",
      validation: { kind: "none", label: "not backtested yet", value: null, display: "–", detail: "fires at most 5 per minute, once a week per market" } },
    { code: "link", name: "Wallet-link model", version: "v0", status: "training",
      result: `${groups.length}`, result_label: `linked group${groups.length === 1 ? "" : "s"} among top holders`,
      validation: { kind: "none", label: "rules live, model training", value: null, display: "–", detail: "funding families + same-side entries within 10 min" } },
    { code: "uf_ml", name: "Informed-flow classifier", version: "v0", status: "training",
      result: "–", result_label: "not used in the read yet",
      validation: { kind: "none", label: "v0 doesn't beat the price yet", value: null, display: "1.04M", detail: "graded trades · out-of-sample log loss 0.612 vs price 0.607 · not used" } },
    { code: "est", name: "Tell estimate", version: "–", status: "building",
      result: "–", result_label: "calibrated fair value",
      validation: { kind: "none", label: "not built yet", value: null, display: "–", detail: "price + skilled lean + flow" } },
  ];

  const nameOf = new Map(outcomes.map((o) => [o.id, o.name]));
  const resolvedSigs = sigs.filter((g) => outcomes.find((o) => o.id === g.market_id)?.resolved_outcome);
  const body = {
    bubbles: { caption, nodes: bubbles.slice(0, 400), links, funders },
    lines: daily,
    price: candles.map((k) => ({ t: iso(k.ts), p: Number(k.p) })),
    moments, concentration: conc, models,
    signals: sigs.slice(0, 40).map((g) => ({ id: g.id, type: g.type, fired_at: iso(g.fired_at), market_id: g.market_id, outcome: nameOf.get(g.market_id) ?? null, wallet: g.wallet,
      score: Number(g.score), direction: g.direction, price_at_fire: g.price_at_fire, sentence: g.sentence, batch_id: g.batch_id,
      grade: gradeOf(g.direction, outcomes.find((o) => o.id === g.market_id)?.resolved_outcome ?? null, g.price_at_fire) })),
    skilled: bubbles.filter((x) => (x.skill_pct ?? 0) >= 0.75).sort((a, b) => b.value - a.value).slice(0, 40),
    tape: tape.map((x) => ({ market_id: x.market_id, outcome: nameOf.get(x.market_id) ?? null, wallet: x.wallet, side: x.side, outcome_side: x.outcome_side, price: Number(x.price),
      usd: Number(x.usd), t: iso(x.t), skill_pct: skill.get(x.wallet)?.pct ?? null })),
    resolution: {
      status: h.header.event.status, ends_at: h.header.event.ends_at, winner: outcomes.find((o) => o.resolved_outcome === "YES")?.name ?? (outcomes.length === 1 ? outcomes[0]!.resolved_outcome : null),
      graded: resolvedSigs.length, right: resolvedSigs.filter((g) => g.direction === outcomes.find((o) => o.id === g.market_id)?.resolved_outcome).length,
      pending: sigs.length - resolvedSigs.length,
    },
    rules: m.rules ?? null,
  };
  return { body, ms };
}

/**
 * Smart money vs the crowd over time: each day, the share of each group's cumulative net money (cost basis) on YES.
 * "Skilled" = wallets in today's top 25% (a hindsight label: it shows how today's skilled wallets got positioned).
 */
async function dailyGroups(venue: Venue, marketId: string): Promise<Array<{ d: string; skilled: number | null; crowd: number | null; price: number | null }>> {
  let rows: Array<{ d: string; sk: number; y: number; n: number; p: number }>;
  const flows = `sumIf(usd, outcome_side = 'YES' AND side = 'BUY') - sumIf(usd, outcome_side = 'YES' AND side = 'SELL') AS y,
                 sumIf(usd, outcome_side = 'NO' AND side = 'BUY') - sumIf(usd, outcome_side = 'NO' AND side = 'SELL') AS n, argMax(implied_yes, t) AS p`;
  if (venue === "polymarket") {
    rows = await chRows(`
      SELECT toString(toDate(x.t)) AS d, toUInt8(ifNull(s.wallet, '') != '') AS sk, ${flows}
      FROM ${dedupTrades(venue, "market_id = {m:String}")} AS x
      LEFT JOIN (SELECT DISTINCT wallet FROM skilled_wallets_poly) AS s ON s.wallet = x.wallet
      GROUP BY d, sk ORDER BY d SETTINGS do_not_merge_across_partitions_select_final = 1`, { m: marketId });
  } else {
    // only this market's traders, then the skilled ones among them: the full skilled list (tens of thousands) is too big
    // to send to ClickHouse as one parameter
    const traders = (await chRows<{ w: string }>(`SELECT DISTINCT wallet AS w FROM ${trades(venue, "market_id = {m:String}")}`, { m: marketId })).map((r) => r.w);
    const skilled = traders.length ? (await pgRows<{ address: string }>("SELECT DISTINCT address FROM wallet_scores WHERE address = ANY($1) AND category IN ('event', 'fast') AND skill_pct >= 0.75", [traders])).map((r) => r.address) : [];
    rows = await chRows(`
      SELECT toString(toDate(t)) AS d, toUInt8(wallet IN {sk:Array(String)}) AS sk, ${flows}
      FROM ${dedupTrades(venue, "market_id = {m:String}")} GROUP BY d, sk ORDER BY d SETTINGS do_not_merge_across_partitions_select_final = 1`, { m: marketId, sk: skilled });
  }
  // cumulative net money per group per day; a group's line starts once it holds 5% of what it holds today (min $500),
  // so a handful of early trades can't draw misleading spikes
  const days = [...new Set(rows.map((r) => r.d))].sort();
  const cum = { s: { y: 0, n: 0 }, c: { y: 0, n: 0 } };
  const snaps: Array<{ d: string; s: { y: number; n: number }; c: { y: number; n: number }; p: number | null }> = [];
  for (const d of days) {
    let p: number | null = null;
    for (const r of rows) if (r.d === d) { const g = Number(r.sk) ? cum.s : cum.c; g.y += Number(r.y); g.n += Number(r.n); p = Number(r.p); }
    snaps.push({ d, s: { ...cum.s }, c: { ...cum.c }, p });
  }
  const held = (g: { y: number; n: number }) => Math.max(0, g.y) + Math.max(0, g.n);
  const minS = Math.max(500, 0.05 * held(cum.s)), minC = Math.max(500, 0.05 * held(cum.c));
  const sh = (g: { y: number; n: number }, min: number) => (held(g) >= min ? Math.max(0, g.y) / held(g) : null);
  const out = snaps.map((x) => ({ d: x.d, skilled: sh(x.s, minS), crowd: sh(x.c, minC), price: x.p }));
  return out;
}

/**
 * Links between the most important wallets: same entity (our clustering), funding (Solana funding trails; an unknown
 * wallet that funded 2+ of them becomes a small branch bubble), or entering the same side within 10 minutes (weak).
 * Groups are the connected components; each gets its own colour on the map.
 */
async function linkWallets(top: Array<{ wallet: string; side: string; value: number; first: string | null }>, venue: Venue) {
  const ws = top.map((x) => x.wallet); const inSet = new Set(ws);
  const [ents, funds] = await Promise.all([
    ws.length ? pgRows<{ address: string; entity_id: string }>("SELECT address, entity_id FROM entity_members WHERE address = ANY($1)", [ws]) : [],
    ws.length && venue === "world" ? pgRows<{ wallet: string; funder: string; funder_name: string | null }>(
      "SELECT f.wallet, f.funder, k.name AS funder_name FROM wallet_funding f LEFT JOIN known_addresses k ON k.address = f.funder WHERE f.wallet = ANY($1)", [ws]) : [],
  ]);
  const links: Array<{ source: string; target: string; reason: string }> = [];
  const funders: string[] = [];
  const byEntity = new Map<string, string[]>();
  for (const e of ents) byEntity.set(e.entity_id, [...(byEntity.get(e.entity_id) ?? []), e.address]);
  for (const [, mem] of byEntity) for (let i = 1; i < mem.length; i++) links.push({ source: mem[0]!, target: mem[i]!, reason: "same entity" });
  const byFunder = new Map<string, Array<{ wallet: string; name: string | null }>>();
  for (const f of funds) if (f.funder !== f.wallet) byFunder.set(f.funder, [...(byFunder.get(f.funder) ?? []), { wallet: f.wallet, name: f.funder_name }]);
  for (const [funder, fw] of byFunder) {
    if (inSet.has(funder)) { for (const f of fw) links.push({ source: funder, target: f.wallet, reason: "funded" }); continue; }
    if (fw.length < 2 || fw[0]!.name) continue;   // a shared exchange hot wallet says nothing; an unknown shared funder does
    funders.push(funder);
    for (const f of fw) links.push({ source: funder, target: f.wallet, reason: "funded" });
  }
  const t0 = top.slice(0, 60).filter((x) => x.first).map((x) => ({ w: x.wallet, side: x.side, at: new Date(x.first!).getTime() }));
  for (let i = 0; i < t0.length; i++) for (let j = i + 1; j < t0.length; j++)
    if (t0[i]!.side === t0[j]!.side && Math.abs(t0[i]!.at - t0[j]!.at) <= 10 * 60_000) links.push({ source: t0[i]!.w, target: t0[j]!.w, reason: "entered within 10 min" });
  // connected components over wallets in the set (funders join their wallets)
  const parent = new Map<string, string>();
  const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  for (const l of links) parent.set(find(l.source), find(l.target));
  const comp = new Map<string, string[]>();
  for (const w of ws) if (links.some((l) => l.source === w || l.target === w)) comp.set(find(w), [...(comp.get(find(w)) ?? []), w]);
  const groups = [...comp.values()].filter((g) => g.length >= 2).sort((a, b) => b.length - a.length).slice(0, 8);
  return { links, groups, funders };
}

/** Light wallet summary for hover cards: skill, track record, PnL, age. */
intel.get("/intel/wallet-card/:address", async (c) => {
  const address = c.req.param("address");
  if (!/^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(address)) return c.json({ error: "bad address" }, 400);
  const user = await currentUser(c);
  const token = process.env.INTEL_PREVIEW_TOKEN;
  if (!user && !(token && token.length >= 24 && c.req.query("preview") === token)) return c.json({ error: "sign in" }, 401);
  return c.json(await cached(`wallet-card:${address}`, 120, async () => {
    const venue: Venue = address.startsWith("0x") ? "polymarket" : "world";
    const [scores, [first]] = await Promise.all([
      pgRows<{ category: string; n_markets: number; volume_usd: number; pnl_usd: number; roi: number | null; edge: number | null; skill_pct: number | null }>(
        "SELECT category, n_markets, volume_usd, pnl_usd, roi, edge, skill_pct FROM wallet_scores WHERE address = $1", [address]),
      chRows<{ fs: number | null }>("SELECT toUnixTimestamp(min(first_seen)) AS fs FROM wallet_first_trade WHERE venue = {v:String} AND wallet = {w:String}", { v: venue, w: address }),
    ]);
    const all = scores.find((s) => s.category === "all"); const ev = scores.find((s) => s.category === "event");
    const cats = scores.filter((s) => s.category.startsWith("cat:") && s.skill_pct != null).sort((a, b) => (b.skill_pct ?? 0) - (a.skill_pct ?? 0));
    return {
      address, venue, skill_pct: ev?.skill_pct ?? all?.skill_pct ?? null, markets: all?.n_markets ?? null, volume: all?.volume_usd ?? null, pnl: all?.pnl_usd ?? null,
      roi: all?.roi ?? null, edge: ev?.edge ?? all?.edge ?? null, best_category: cats[0] ? { name: cats[0].category.slice(4), skill_pct: cats[0].skill_pct } : null,
      first_seen: first?.fs ? new Date(Number(first.fs) * 1000).toISOString() : null,
    };
  }));
});

intel.get("/intel/market/:id", async (c) => {
  const id = decodeURIComponent(c.req.param("id"));
  if (!isId(id)) return c.json({ error: "bad id" }, 400);
  const focusQ = c.req.query("focus") ?? null;
  if (focusQ && !isId(focusQ)) return c.json({ error: "bad focus" }, 400);
  const token = process.env.INTEL_PREVIEW_TOKEN;   // lets ops check full responses (and timings) without a browser session
  const ops = !!(token && token.length >= 24 && c.req.query("preview") === token);
  const [user, h] = await Promise.all([currentUser(c), warm(`intel-h:${id}:${focusQ ?? ""}`, TTL, () => buildHeader(id, focusQ))]);
  if (!h) return c.json({ error: "not found" }, 404);
  const timing = ops ? { header: h.ms } : undefined;
  if (!user && !ops) {   // signed out: prices and activity only; the read and the leans are the product
    const outcomes = h.header.outcomes.map(({ read: _r, skilled_share: _s, crowd_share: _c, ...o }) => o);
    return c.json({ ...h.header, outcomes, signed_in: false, locked: true });
  }
  const [b, anomaly] = await Promise.all([
    warm(`intel-b:${id}:${h.header.focus}`, TTL, () => buildBody(h)),
    warm(`anom:${h.header.focus}`, 300, () => marketAnomaly(String(h.header.focus)).catch(() => null)),   // the anomaly model (ml/anom)
  ]);
  return c.json({ ...h.header, signed_in: !!user, locked: false, ...b.body, anomaly, ...(timing ? { _timing: { ...timing, body: b.ms } } : {}) });
});

function gradeOf(direction: string | null, outcome: string | null, price: number | null) {
  if (!direction || (outcome !== "YES" && outcome !== "NO")) return null;
  const won = direction === outcome;
  return { won, edge: price != null ? (won ? 1 : 0) - Number(price) : null };
}

/** "Fresh" needs a complete history for the venue (else every old wallet looks new). */
async function freshAvailable(venue: Venue): Promise<boolean> {
  return cached(`fresh-ok:${venue}`, 600, async () => {
    if (venue === "polymarket") { const [p] = await pgRows<{ n: number }>("SELECT count(*) AS n FROM poly_history_progress WHERE NOT done"); return Number(p?.n ?? 0) === 0; }
    const [r] = await chRows<{ s: number }>("SELECT toUnixTimestamp(min(first_seen)) AS s FROM wallet_first_trade WHERE venue = 'world'");
    return Date.now() / 1000 - Number(r?.s ?? Date.now() / 1000) > 7 * 86400;
  });
}

async function skillOf(wallets: string[]): Promise<Map<string, { pct: number; markets: number; edge: number | null }>> {
  if (!wallets.length) return new Map();
  const rows = await pgRows<{ address: string; skill_pct: number; n_markets: number; edge: number | null; category: string }>(
    `SELECT address, skill_pct, n_markets, edge, category FROM wallet_scores WHERE category IN ('event', 'all') AND skill_pct IS NOT NULL AND address = ANY($1)`, [wallets]);
  const out = new Map<string, { pct: number; markets: number; edge: number | null }>();
  for (const r of rows) if (r.category === "event" || !out.has(r.address)) out.set(r.address, { pct: Number(r.skill_pct), markets: Number(r.n_markets), edge: r.edge == null ? null : Number(r.edge) });
  return out;
}

// ---------- search (typeahead) ----------
const SEARCH_TEXT = "(m.question || ' ' || coalesce(m.event_title, '') || ' ' || coalesce(m.outcome_label, ''))";

/** Plural and suffix variants, so "feds", "elections" and "nominees" find "fed", "election", "nominee". */
function stems(w: string): string[] {
  const out: string[] = [];
  if (w.length > 3 && w.endsWith("ies")) out.push(`${w.slice(0, -3)}y`);
  if (w.length > 3 && w.endsWith("es")) out.push(w.slice(0, -2));
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) out.push(w.slice(0, -1));
  if (w.length > 5 && w.endsWith("ing")) out.push(w.slice(0, -3));
  return out;
}
/** Common shorthands people type. */
const ALIASES: Record<string, string[]> = {
  btc: ["bitcoin"], bitcoin: ["btc"], eth: ["ethereum"], ethereum: ["eth"], sol: ["solana"], solana: ["sol"], doge: ["dogecoin"],
  fed: ["fomc", "federal reserve"], fomc: ["fed"], potus: ["president"], gop: ["republican"], dems: ["democrat"], nyc: ["new york"],
  uk: ["united kingdom", "britain"], us: ["united states", "u.s."], usa: ["united states"], ai: ["artificial intelligence"],
};

/** Perp markets we index, with their venues and 24h volume (cached). */
const perpMarkets = () => cached("perp-markets", 600, () => chRows<{ market: string; venues: string[]; vol24: number; trades: number }>(`
  SELECT market, groupUniqArray(venue) AS venues, sumIf(notional_usd, block_time >= now() - INTERVAL 1 DAY) AS vol24, count() AS trades
  FROM perp_trades GROUP BY market HAVING trades >= 20 ORDER BY vol24 DESC`));

/**
 * GET /intel/search?q=  grouped suggestions for the search box:
 *   markets  events (siblings grouped by event), ranked open-first then by volume; a query that names an outcome
 *            ("Ossoff") returns that outcome's market id, so the page opens focused on it
 *   perps    perp markets whose symbol matches ("sol", "btc perp", "nvda")
 *   wallets  a pasted Solana or Polygon address, with its track record when we have one
 */
intel.get("/intel/search", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return c.json({ markets: [], perps: [], wallets: [] });
  return c.json(await cached(`search:${q.toLowerCase()}`, 60, async () => {
    const wallets: Array<Record<string, unknown>> = [];
    if (/^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(q)) {
      const addr = q.startsWith("0x") ? q.toLowerCase() : q;
      const [s] = await pgRows<{ skill_pct: number | null; n_markets: number; pnl_usd: number | null }>(
        "SELECT skill_pct, n_markets, pnl_usd FROM wallet_scores WHERE address = $1 AND category IN ('event', 'all') ORDER BY (category = 'event') DESC LIMIT 1", [addr]);
      wallets.push({ address: addr, chain: addr.startsWith("0x") ? "Polygon" : "Solana", venues: addr.startsWith("0x") ? ["polymarket"] : ["world", "perps"],
        skill_pct: s?.skill_pct ?? null, markets: s?.n_markets ?? null, pnl: s?.pnl_usd ?? null });
      return { markets: [], perps: [], wallets };
    }
    const words = q.toLowerCase().replace(/[^\p{L}\p{N}$.\-\s]/gu, " ").split(/\s+/).filter((w) => w.length >= 2).slice(0, 5);
    // perps: "sol", "btc perp", "nvda"
    const sym = q.toUpperCase().replace(/[-_\s]*PERPS?$/, "").replace(/[^A-Z0-9]/g, "");
    const perps = sym.length >= 2 ? (await perpMarkets()).filter((p) => p.market.replace(/-PERP$/, "").startsWith(sym)).slice(0, 4)
      .map((p) => ({ market: p.market, venues: p.venues, vol24: Number(p.vol24), trades: Number(p.trades) })) : [];
    if (!words.length) return { markets: [], perps, wallets };
    // each word matches itself, its stem ("feds" -> "fed", "elections" -> "election") or a common alias ("btc" -> "bitcoin")
    const forms = words.map((w) => [...new Set([w, ...stems(w), ...(ALIASES[w] ?? [])])].map((f) => `%${f}%`));
    const select = `SELECT m.id, m.venue, m.question, m.status, m.series, m.event_title, m.event_image, m.image, m.outcome_label, m.category, m.ends_at,
             coalesce(p.volume_usd, 0)::float8 AS vol
      FROM markets m LEFT JOIN poly_history_progress p ON p.condition_id = m.onchain_id`;
    let hits = await pgRows<any>(`${select} WHERE ${forms.map((_, i) => `${SEARCH_TEXT} ILIKE ANY($${i + 1}::text[])`).join(" AND ")}
      ORDER BY (m.status = 'open') DESC, coalesce(p.volume_usd, 0) DESC LIMIT 200`, forms);
    // nothing? tolerate typos ("ossof", "elecion"): trigram word similarity, served by the same index
    if (!hits.length) hits = await pgRows<any>(`${select} WHERE $1 <% ${SEARCH_TEXT}
      ORDER BY word_similarity($1, ${SEARCH_TEXT}) DESC, (m.status = 'open') DESC, coalesce(p.volume_usd, 0) DESC LIMIT 200`, [words.join(" ")]);
    // group into events; prefer the outcome whose own label matches the query
    const events = new Map<string, { key: string; title: string; image: string | null; venue: string; category: string | null; open: boolean; vol: number; hits: any[] }>();
    for (const h of hits) {
      const key = h.series ?? h.id;
      const ev = events.get(key) ?? { key, title: h.event_title ?? h.question, image: h.event_image ?? h.image, venue: h.venue, category: h.category, open: false, vol: 0, hits: [] as any[] };
      ev.open ||= h.status === "open"; ev.vol += Number(h.vol); ev.hits.push(h); events.set(key, ev);
    }
    // whole-word matches beat substrings ("sol" -> Solana, not "solving"), then open markets, then volume
    const wordHits = (ev: { title: string; hits: any[] }) => {
      const text = `${ev.title} ${ev.hits.map((h) => `${h.question} ${h.outcome_label ?? ""}`).join(" ")}`.toLowerCase();
      const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // a whole word (or its stem or alias: "sol" -> "solana") scores 2, a word that merely starts with it ("solving") 1
      return words.reduce((acc, w) => {
        const full = [w, ...stems(w), ...(ALIASES[w] ?? [])].some((f) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(f)}($|[^\\p{L}\\p{N}])`, "u").test(text));
        return acc + (full ? 2 : new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}`, "u").test(text) ? 1 : 0);
      }, 0);
    };
    const ranked = [...events.values()].map((ev) => ({ ...ev, wh: wordHits(ev) }))
      .sort((a, b) => b.wh - a.wh || Number(b.open) - Number(a.open) || b.vol - a.vol).slice(0, 6);
    const counts = new Map((ranked.filter((e) => e.hits[0].series).length
      ? await pgRows<{ series: string; n: number }>("SELECT series, count(*) AS n FROM markets WHERE series = ANY($1) GROUP BY series", [ranked.filter((e) => e.hits[0].series).map((e) => e.key)]) : [])
      .map((r) => [r.series, Number(r.n)]));
    const markets = ranked.map((ev) => {
      const byLabel = ev.hits.find((h) => h.outcome_label && words.every((w) => `${h.outcome_label}`.toLowerCase().includes(w)));
      const target = byLabel ?? ev.hits.sort((a, b) => Number(b.vol) - Number(a.vol))[0];
      return { id: target.id, focus: byLabel ? byLabel.id : null, title: ev.title, outcome: byLabel?.outcome_label ?? null, image: byLabel?.image ?? ev.image,
        venue: ev.venue, category: ev.category, status: ev.open ? "open" : target.status, outcomes: counts.get(ev.key) ?? 1, volume: ev.vol,
        on_world: ev.venue === "world" || ev.hits.some((h) => worldCached(h.id)?.status === "found") };   // from the hourly background matching
    });
    const tickerFirst = perps.some((p) => p.market.replace(/-PERP$/, "") === sym);
    return { markets, perps, wallets, perps_first: tickerFirst };
  }));
});
