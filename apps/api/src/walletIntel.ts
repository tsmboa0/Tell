// Wallet intel: everything the wallet page needs in one call.
//   GET /intel/wallet/:address
// Polygon addresses (0x…) are Polymarket proxy wallets; Solana addresses trade World markets and perps (Jupiter,
// Phoenix). Positions are rebuilt from the wallet's own trades (index lookups), settled at the resolved outcome or
// the current price. Signed-out callers get the header (identity and public activity) only.
import { Hono } from "hono";
import { currentUser } from "./auth.js";
import { worldLinks } from "./world.js";
import { cached, chRows, pgRows } from "./db.js";

export const walletIntel = new Hono();

const iso = (t: unknown) => (t == null ? null : new Date(typeof t === "string" && !t.endsWith("Z") && !t.includes("+") ? `${t.replace(" ", "T")}Z` : (t as string)).toISOString());
const isAddr = (s: string) => /^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(s);

interface Pos {
  market_id: string; side: "YES" | "NO"; net: number; bought: number; sold: number; entry: number | null; first: string | null; last: string | null; trades: number;
  status: "open" | "resolved" | "closed"; won: boolean | null; price: number | null; value: number; pnl: number;
  question: string | null; outcome: string | null; event: string | null; image: string | null; category: string | null; ends_at: string | null; series: string | null;
}

/** All prediction-market positions of a wallet, valued now. */
async function positions(addr: string, poly: boolean): Promise<Pos[]> {
  const raw = poly
    ? await chRows<any>(`
        SELECT market_id, toString(outcome_side) AS oside, sumIf(size, side = 'BUY') - sumIf(size, side = 'SELL') AS net,
               sumIf(notional_usd, side = 'BUY') AS bought, sumIf(notional_usd, side = 'SELL') AS sold,
               sumIf(size * price, side = 'BUY') / nullIf(sumIf(size, side = 'BUY'), 0) AS entry, min(block_time) AS first, max(block_time) AS last, count() AS n
        FROM poly_trades_by_wallet FINAL WHERE wallet = {w:String} AND outcome_side IN ('YES', 'NO')
        GROUP BY market_id, outcome_side ORDER BY bought DESC LIMIT 600`, { w: addr })
    : await chRows<any>(`
        SELECT market_id, toString(outcome_side) AS oside, net_qty AS net, buy_paid AS bought, sell_received AS sold, entry_price AS entry,
               first_entry AS first, last_trade AS last, n_trades AS n, resolved, won, settle_value, pnl
        FROM wallet_positions FINAL WHERE wallet = {w:String} AND outcome_side IN ('YES', 'NO') ORDER BY buy_paid DESC LIMIT 600`, { w: addr });
  if (!raw.length) return [];
  const ids = [...new Set(raw.map((r) => r.market_id as string))];
  const meta = new Map((await pgRows<any>(`SELECT id, question, outcome_label, event_title, coalesce(image, event_image) AS image, category, status, resolved_outcome, ends_at, series
    FROM markets WHERE id = ANY($1)`, [ids])).map((m) => [m.id, m]));
  const openIds = ids.filter((i) => { const m = meta.get(i); return !m || (m.status !== "resolved"); });
  const prices = new Map(openIds.length ? (await chRows<{ market_id: string; p: number }>(
    poly ? "SELECT market_id, argMax(implied_yes, block_time) AS p FROM poly_trades WHERE market_id IN {ids:Array(String)} GROUP BY market_id"
      : "SELECT market_id, argMax(toFloat64(implied_yes), block_time) AS p FROM world_fills WHERE market_id IN {ids:Array(String)} GROUP BY market_id", { ids: openIds }))
    .map((r) => [r.market_id, Number(r.p)]) : []);
  return raw.map((r): Pos => {
    const m = meta.get(r.market_id); const side = r.oside as "YES" | "NO"; const net = Math.max(0, Number(r.net)); const bought = Number(r.bought), sold = Number(r.sold);
    const resolved = m?.status === "resolved" && (m.resolved_outcome === "YES" || m.resolved_outcome === "NO");
    const won = resolved ? m.resolved_outcome === side : null;
    const py = prices.get(r.market_id); const price = py == null ? null : side === "YES" ? py : 1 - py;
    const value = resolved ? (won ? net : 0) : net * (price ?? 0);
    const status = resolved ? "resolved" : net < 1 ? "closed" : "open";
    return { market_id: r.market_id, side, net, bought, sold, entry: r.entry == null ? null : Number(r.entry), first: iso(r.first), last: iso(r.last), trades: Number(r.n),
      status, won, price, value, pnl: value + sold - bought, question: m?.question ?? null, outcome: m?.outcome_label ?? null, event: m?.event_title ?? null,
      image: m?.image ?? null, category: m?.category ?? null, ends_at: iso(m?.ends_at), series: m?.series ?? null };
  });
}

/** A short subject for a market: "Will Ulf Kristersson be the next PM?" -> "Ulf Kristersson". */
export function subject(q: string | null): string {
  if (!q) return "";
  const t = q.replace(/\?$/, "").replace(/^(will|who will|what will|which|when will|how many|is|does|did|has|can)\s+(the\s+)?/i, "").trim();
  const words = t.split(/\s+/).filter((w) => !/^(be|win|the|a|an|of|in|on|by|to|at|for|and|or|next|than|more|less|above|below|reach|hit|there)$/i.test(w));
  return words.slice(0, 2).join(" ") || t;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]! : 0; };

/** Trading style from the wallet's own positions: entry prices, sizes, focus, churn. Short, factual labels. */
function styleOf(ps: Pos[]) {
  const bought = ps.filter((p) => p.bought > 0);
  const vol = bought.reduce((a, p) => a + p.bought, 0) || 1;
  const avgEntry = bought.reduce((a, p) => a + (p.entry ?? 0) * p.bought, 0) / vol;
  const med = median(bought.map((p) => p.bought));
  const byCat = new Map<string, number>(); for (const p of bought) byCat.set(p.category ?? "other", (byCat.get(p.category ?? "other") ?? 0) + p.bought);
  const topCat = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
  const tradesPerMarket = ps.reduce((a, p) => a + p.trades, 0) / Math.max(1, ps.length);
  const labels: string[] = [];
  if (avgEntry >= 0.85) labels.push("Near-certainty buyer"); else if (avgEntry >= 0.7) labels.push("Favourite buyer"); else if (avgEntry <= 0.25) labels.push("Long-shot hunter");
  if (med >= 10_000) labels.push("Whale"); else if (med >= 1_000) labels.push("Large stakes");
  if (topCat && topCat[1] / vol >= 0.6 && ps.length >= 5) labels.push(`${topCat[0][0]!.toUpperCase()}${topCat[0].slice(1)} specialist`);
  if (tradesPerMarket >= 25) labels.push("Active trader");
  if (!labels.length) labels.push("Generalist");
  return { labels: labels.slice(0, 3), avg_entry: avgEntry, median_stake: med, top_category: topCat ? { name: topCat[0], share: topCat[1] / vol } : null, trades_per_market: tradesPerMarket };
}

walletIntel.get("/intel/wallet/:address", async (c) => {
  const raw = c.req.param("address");
  if (!isAddr(raw)) return c.json({ error: "bad address" }, 400);
  const poly = raw.startsWith("0x"); const addr = poly ? raw.toLowerCase() : raw;
  const token = process.env.INTEL_PREVIEW_TOKEN;
  const ops = !!(token && token.length >= 24 && c.req.query("preview") === token);
  const [user, data] = await Promise.all([currentUser(c), cached(`wallet-intel:${addr}`, 60, () => build(addr, poly))]);
  if (!user && !ops) return c.json({ ...data.header, signed_in: false, locked: true });
  return c.json({ ...data.header, ...data.body, signed_in: !!user, locked: false });
});

async function build(addr: string, poly: boolean) {
  const [ps, scores, ents, sigs, perps, funding, profile, styled] = await Promise.all([
    positions(addr, poly),
    pgRows<{ category: string; n_markets: number; n_trades: number; volume_usd: number; pnl_usd: number; roi: number | null; edge: number | null; skill: number | null; skill_pct: number | null }>(
      "SELECT category, n_markets, n_trades, volume_usd, pnl_usd, roi, edge, skill, skill_pct FROM wallet_scores WHERE address = $1", [addr]),
    pgRows<any>(`SELECT e.id, e.kind, e.display_name, e.confidence, (SELECT count(*) FROM entity_members m2 WHERE m2.entity_id = e.id) AS size
                 FROM entity_members em JOIN entities e ON e.id = em.entity_id WHERE em.address = $1 LIMIT 3`, [addr]),
    pgRows<any>(`SELECT s.id, s.type, s.fired_at, s.market_id, s.score, s.direction, s.price_at_fire, s.sentence, s.batch_id, m.question, m.resolved_outcome
                 FROM signals s LEFT JOIN markets m ON m.id = s.market_id WHERE s.wallet = $1 AND s.status <> 'void' ORDER BY s.fired_at DESC LIMIT 30`, [addr]),
    poly ? Promise.resolve([] as any[]) : chRows<any>(`
      SELECT venue, market, count() AS trades, sum(notional_usd) AS volume, sum(ifNull(pnl_usd, 0)) AS pnl, countIf(kind = 'liquidation') AS liqs,
             max(block_time) AS last, sumIf(notional_usd, side = 'long') AS long_usd, sumIf(notional_usd, side = 'short') AS short_usd
      FROM perp_trades WHERE wallet = {w:String} GROUP BY venue, market ORDER BY volume DESC LIMIT 20`, { w: addr }),
    poly ? Promise.resolve([] as any[]) : pgRows<any>(`
      SELECT 'in' AS dir, f.funder AS other, f.asset, f.amount, f.block_time, coalesce(k.name, k.label) AS name, k.category FROM wallet_funding f LEFT JOIN known_addresses k ON k.address = f.funder WHERE f.wallet = $1
      UNION ALL
      SELECT 'out', f.wallet, f.asset, f.amount, f.block_time, NULL, NULL FROM wallet_funding f WHERE f.funder = $1
      ORDER BY block_time DESC LIMIT 30`, [addr]),
    poly ? Promise.resolve([] as any[]) : pgRows<any>("SELECT first_tx_at, tx_count_est, established FROM wallet_profile WHERE address = $1", [addr]),
    // the trader-style model (ml/style): Polymarket wallets with 20+ trades
    poly ? pgRows<{ style: string }>("SELECT style FROM wallet_style WHERE wallet = $1", [addr]).catch(() => []) : Promise.resolve([] as Array<{ style: string }>),
  ]);
  const all = scores.find((s) => s.category === "all"); const ev = scores.find((s) => s.category === "event");
  const resolved = ps.filter((p) => p.status === "resolved" && p.bought > 0);
  const open = ps.filter((p) => p.status === "open" && p.value >= 1).sort((a, b) => b.value - a.value);
  const realized = ps.filter((p) => p.status !== "open").reduce((a, p) => a + p.pnl, 0);
  const unrealized = open.reduce((a, p) => a + p.pnl, 0);
  const wins = resolved.filter((p) => p.won).length;
  const firstT = ps.map((p) => p.first).filter(Boolean).sort()[0] ?? null; const lastT = ps.map((p) => p.last).filter(Boolean).sort().reverse()[0] ?? null;
  const volume = ps.reduce((a, p) => a + p.bought + p.sold, 0);
  const trades = ps.reduce((a, p) => a + p.trades, 0);
  const perpVolume = perps.reduce((a: number, p: any) => a + Number(p.volume), 0);
  const label = ents.find((e) => e.display_name)?.display_name ?? null;

  const header = {
    address: addr, chain: poly ? "Polygon" : "Solana", venues: poly ? ["polymarket"] : ["world", ...(perps.length ? ["perps"] : [])],
    label, entity: ents[0] ? { id: ents[0].id, kind: ents[0].kind, size: Number(ents[0].size) } : null,
    activity: { markets: ps.length, trades, volume, first: firstT, last: lastT, open: open.length, perp_volume: perpVolume, perp_markets: perps.length },
  };

  // ---- track record: cumulative realized PnL by resolution date; win rate by entry price vs what the price implied ----
  const byDay = new Map<string, number>();
  for (const p of ps.filter((x) => x.status !== "open")) { const d = (p.status === "resolved" ? p.ends_at : p.last)?.slice(0, 10); if (d) byDay.set(d, (byDay.get(d) ?? 0) + p.pnl); }
  let acc = 0; const pnl_series = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, v]) => ({ d, pnl: (acc += v) }));
  const calibration = Array.from({ length: 10 }, (_, i) => {
    const b = resolved.filter((p) => p.entry != null && p.entry >= i / 10 && p.entry < (i + 1) / 10);
    return { lo: i / 10, hi: (i + 1) / 10, n: b.length, win_rate: b.length ? b.filter((p) => p.won).length / b.length : null,
      avg_entry: b.length ? b.reduce((a, p) => a + (p.entry ?? 0), 0) / b.length : null };
  });
  const categories = scores.filter((s) => s.category.startsWith("cat:") && Number(s.n_markets) > 0).map((s) => ({ name: s.category.slice(4), markets: Number(s.n_markets),
    skill_pct: s.skill_pct == null ? null : Number(s.skill_pct), edge: s.edge == null ? null : Number(s.edge), pnl: Number(s.pnl_usd ?? 0), volume: Number(s.volume_usd ?? 0) }))
    .sort((a, b) => b.volume - a.volume);
  const style = { ...styleOf(ps), model: styled[0]?.style ?? null };   // model label first, the rule labels as detail
  const skill_pct = ev?.skill_pct ?? all?.skill_pct ?? null;
  const edge = ev?.edge ?? all?.edge ?? null;
  const read = {
    skill_pct: skill_pct == null ? null : Number(skill_pct), scored_markets: Number(ev?.n_markets ?? all?.n_markets ?? 0), edge: edge == null ? null : Number(edge),
    win_rate: resolved.length ? wins / resolved.length : null, resolved: resolved.length, style,
    sentence: skill_pct == null
      ? (resolved.length < 5 ? `Only ${resolved.length} resolved market${resolved.length === 1 ? "" : "s"} so far: too few to judge skill.` : "No skill score yet.")
      : `${Number(skill_pct) >= 0.9 ? "A top" : "A"}-${Math.max(1, Math.round((1 - Number(skill_pct)) * 100))}% trader over ${Number(ev?.n_markets ?? all?.n_markets ?? 0)} resolved markets, `
        + `${edge != null ? `${Number(edge) >= 0 ? "+" : "−"}${Math.abs(Math.round(Number(edge) * 100))}¢ average edge` : "edge unknown"}; ${style.labels.join(", ").toLowerCase()}.`,
  };

  // ---- flow map: open positions on the right, the biggest finished ones on the left ----
  const finished = ps.filter((p) => p.status !== "open" && p.bought > 0).sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl)).slice(0, 24);
  const maxV = Math.max(1, ...open.slice(0, 40).map((p) => p.value), ...finished.map((p) => p.bought));
  // open positions can still be traded: where, on World
  const wl = await worldLinks(open.slice(0, 60).map((p) => ({ id: p.market_id, question: p.question, event: p.event, outcome: p.outcome })));
  const node = (p: Pos, place: "right" | "left") => ({ id: `${p.market_id}:${p.side}`, market_id: p.market_id, label: p.outcome ?? subject(p.question) ?? p.market_id, tip: p.outcome ? `${p.outcome} · ${p.event ?? ""}` : p.question ?? "",
    side: p.side, value: place === "right" ? p.value : p.bought, importance: Math.sqrt((place === "right" ? p.value : p.bought) / maxV), trades: p.trades, image: p.image, place,
    ring: p.status === "resolved" ? (p.won ? "good" : "bad") : null, pnl: p.pnl, entry: p.entry, price: p.price, status: p.status, question: p.question, outcome: p.outcome, event: p.event, world: p.status === "open" ? wl.get(p.market_id) ?? null : null });

  const body = {
    pnl: { realized, unrealized, total: realized + unrealized, scored: all?.pnl_usd == null ? null : Number(all.pnl_usd) },
    read, map: { nodes: [...open.slice(0, 40).map((p) => node(p, "right")), ...finished.map((p) => node(p, "left"))] },
    pnl_series, calibration, categories,
    positions: open.slice(0, 60).map((p) => ({ ...p, world: wl.get(p.market_id) ?? null })),
    history: finished.slice(0, 40),
    signals: sigs.map((s) => ({ id: s.id, type: s.type, fired_at: iso(s.fired_at), market_id: s.market_id, question: s.question, score: Number(s.score), direction: s.direction,
      price_at_fire: s.price_at_fire, sentence: s.sentence, batch_id: s.batch_id,
      grade: s.direction && (s.resolved_outcome === "YES" || s.resolved_outcome === "NO") ? { won: s.direction === s.resolved_outcome, edge: (s.direction === s.resolved_outcome ? 1 : 0) - Number(s.price_at_fire ?? 0) } : null })),
    perps: perps.map((p: any) => ({ venue: p.venue, market: p.market, trades: Number(p.trades), volume: Number(p.volume), pnl: Number(p.pnl), liquidations: Number(p.liqs), last: iso(p.last),
      long_usd: Number(p.long_usd), short_usd: Number(p.short_usd) })),
    funding: funding.map((f: any) => ({ dir: f.dir, other: f.other, asset: f.asset, amount: Number(f.amount), at: iso(f.block_time), name: f.name, category: f.category })),
    profile: profile[0] ? { first_tx_at: iso(profile[0].first_tx_at), tx_count_est: profile[0].tx_count_est, established: profile[0].established } : null,
    entities: ents.map((e) => ({ id: e.id, kind: e.kind, name: e.display_name, size: Number(e.size), confidence: e.confidence })),
  };
  return { header, body };
}

// ---------------------------------------------------------------------------------------------- portfolio
// The signed-in user's wallets, ready for the wallet page. Polymarket trades from a proxy wallet, not the address
// people sign in with, so EVM sign-ins are mapped to their Polymarket proxy (Polymarket's public profile lookup).
const proxyOf = (eoa: string) => cached(`poly-proxy:${eoa}`, 3600, async () => {
  try {
    const r = await fetch(`https://gamma-api.polymarket.com/public-profile?address=${eoa}`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const p = (await r.json()) as { proxyWallet?: string | null; name?: string | null; pseudonym?: string | null };
    return p.proxyWallet && /^0x[0-9a-fA-F]{40}$/.test(p.proxyWallet) ? { proxy: p.proxyWallet.toLowerCase(), name: p.name || p.pseudonym || null } : null;
  } catch { return null; }
});

walletIntel.get("/me/portfolio", async (c) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: "sign in" }, 401);
  const ids = await pgRows<{ kind: string; subject: string }>("SELECT kind, subject FROM user_identities WHERE user_id = $1 AND kind IN ('solana', 'evm') ORDER BY created_at", [user.id]);
  const wallets = await Promise.all(ids.map(async (i) => {
    if (i.kind === "solana") return { chain: "Solana", address: i.subject, connected: i.subject, via: "direct", name: null };
    const p = await proxyOf(i.subject.toLowerCase());
    return p ? { chain: "Polygon", address: p.proxy, connected: i.subject, via: "polymarket-proxy", name: p.name } : { chain: "Polygon", address: i.subject.toLowerCase(), connected: i.subject, via: "direct", name: null };
  }));
  return c.json({ wallets });
});
