// Perps intel: the perps market page and the wallet page's Perps tab.
//   GET /intel/perp/:market          (e.g. SOL-PERP)
//   GET /intel/wallet-perps/:address
// Sources: perp_trades (Jupiter position events with leverage and realized PnL; Phoenix and Velocity fills).
// Directional flow: buying = opening/adding a long, closing a short, or a long fill; selling is the mirror.
// Liquidation levels are estimated for Jupiter positions only (the venue that publishes leverage per position):
//   long ≈ entry × (1 − 1/leverage), short ≈ entry × (1 + 1/leverage)  (fees and maintenance margin ignored).
// Trader skill = percentile of realized PnL among traders with 10+ closing trades.
import { cascadeRisk } from "./cascade.js";
import { Hono } from "hono";
import { currentUser } from "./auth.js";
import { cached, chRows, warm } from "./db.js";

export const perpIntel = new Hono();

const iso = (t: unknown) => (t == null ? null : new Date(typeof t === "string" && !t.endsWith("Z") && !t.includes("+") ? `${t.replace(" ", "T")}Z` : (t as string)).toISOString());
const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);
const WHO = "if(wallet != '', wallet, account)";
const BUY = "((kind IN ('increase', 'fill') AND side = 'long') OR (kind = 'decrease' AND side = 'short'))";
const SELL = "((kind IN ('increase', 'fill') AND side = 'short') OR (kind IN ('decrease', 'liquidation') AND side = 'long'))";
const usdText = (x: number) => (Math.abs(x) >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : Math.abs(x) >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x)}`);

type Skill = { pct: number; pnl: number; closes: number; wins: number; liqs: number };
/**
 * Perp trader skill, among traders with 10+ closing trades (cached): the percentile of realized PnL per dollar traded,
 * shrunk toward zero as if every trader also had $500k of break-even volume. Raw PnL would reward size (a whale making
 * $400k on $150M is a thin edge); the shrink keeps a lucky handful of small trades from topping the list.
 */
export const PERP_SKILL_PRIOR_USD = 500_000;
export const perpSkill = () => cached("perp-skill", 1800, async () => {
  const rows = await chRows<{ who: string; pnl: number; closes: number; wins: number; liqs: number; pct: number }>(`
    SELECT who, pnl, closes, wins, liqs, percent_rank() OVER (ORDER BY pnl / (vol + ${PERP_SKILL_PRIOR_USD})) AS pct FROM (
      SELECT ${WHO} AS who, sum(ifNull(pnl_usd, 0)) AS pnl, sum(notional_usd) AS vol, countIf(pnl_usd IS NOT NULL) AS closes, countIf(pnl_usd > 0) AS wins,
             countIf(kind = 'liquidation') AS liqs
      FROM perp_trades GROUP BY who HAVING closes >= 10)`);
  return new Map(rows.map((r) => [r.who, { pct: Number(r.pct), pnl: Number(r.pnl), closes: Number(r.closes), wins: Number(r.wins), liqs: Number(r.liqs) } as Skill]));
});

// Jupiter reuses one position account for every open/close cycle on a market and side, so a "position" is a cycle:
// it starts when the size goes up from zero and ends at a full close or a liquidation.
export interface Cycle {
  account: string; wallet: string | null; market: string; side: "long" | "short"; opened: number; open: number; entry: number | null; exit: number | null;
  leverage: number | null; liq_price: number | null; liq_distance: number | null; risk: "high" | "medium" | "low" | null; pnl: number; upnl: number;
  liquidated: boolean; opened_at: string | null; last_at: string | null; trades: number;
}
function finish(c: Omit<Cycle, "liq_price" | "liq_distance" | "risk" | "upnl">, px: number | null): Cycle {
  const liq = c.leverage && c.entry ? (c.side === "long" ? c.entry * (1 - 1 / c.leverage) : c.entry * (1 + 1 / c.leverage)) : null;
  // already past its liquidation level: it was closed or liquidated in a way we didn't see, so it isn't open
  const breached = !!(liq && px && (c.side === "long" ? px <= liq : px >= liq));
  const open = breached ? 0 : c.open;
  const dist = open > 0 && liq && px ? Math.abs(px - liq) / px : null;
  const upnl = open > 0 && c.entry && px ? open * (c.side === "long" ? px / c.entry - 1 : 1 - px / c.entry) : 0;
  return { ...c, open, liq_price: liq, liq_distance: dist, risk: dist == null ? null : dist < 0.03 ? "high" : dist < 0.08 ? "medium" : "low", upnl };
}

/** Every Jupiter position cycle for one wallet, open and finished (a wallet's events are few enough to walk in code). */
async function walletCycles(addr: string, price: Map<string, number>): Promise<Cycle[]> {
  const rows = await chRows<any>(`
    SELECT account, market, side AS s, kind, block_time AS t, notional_usd AS usd, price AS px, leverage AS lev, pnl_usd AS pnl
    FROM perp_trades WHERE venue = 'jupiter' AND wallet = {w:String} ORDER BY account, block_time, id LIMIT 50000`, { w: addr });
  const out: Cycle[] = []; let cur: any = null; let acct = "";
  const close = () => { if (cur && cur.opened > 0) out.push(finish({ ...cur, open: !cur.liquidated && cur.size > Math.max(1, cur.opened * 0.001) ? cur.size : 0, entry: cur.inUsd ? cur.inPx / cur.inUsd : null, exit: cur.outUsd ? cur.outPx / cur.outUsd : null }, price.get(cur.market) ?? null)); cur = null; };
  for (const r of rows) {
    if (r.account !== acct) { close(); acct = r.account; }
    const usd = Number(r.usd), px = Number(r.px);
    if (r.kind === "increase") {
      if (!cur) cur = { account: r.account, wallet: addr, market: r.market, side: r.s, opened: 0, size: 0, inUsd: 0, inPx: 0, outUsd: 0, outPx: 0, leverage: Number(r.lev) || null, pnl: 0, liquidated: false, opened_at: iso(r.t), last_at: iso(r.t), trades: 0 };
      cur.opened += usd; cur.size += usd; cur.inUsd += usd; cur.inPx += usd * px; if (!cur.leverage && Number(r.lev)) cur.leverage = Number(r.lev);
    } else {
      if (!cur) continue;   // the window started mid-position: skip the orphaned close
      cur.size -= usd; cur.outUsd += usd; cur.outPx += usd * px; cur.pnl += Number(r.pnl ?? 0);
      if (r.kind === "liquidation") cur.liquidated = true;
    }
    cur.trades += 1; cur.last_at = iso(r.t);
    if (cur.liquidated || cur.size <= Math.max(1, cur.opened * 0.001)) close();
  }
  close();
  return out;
}

/** Open Jupiter positions on one market: each account's current cycle (after the last time its size hit zero). */
async function openPositions(market: string, price: number): Promise<Cycle[]> {
  const rows = await chRows<any>(`
    SELECT account, any(owner) AS who, any(pos_side) AS ps, sumIf(usd, kind = 'increase') AS opened, sumIf(usd, kind = 'decrease') AS reduced,
           sumIf(usd * px, kind = 'increase') / nullIf(sumIf(usd, kind = 'increase'), 0) AS entry_px,
           argMinIf(lev, t, kind = 'increase' AND lev > 0) AS lev0, sum(ifNull(pnl, 0)) AS realized, min(t) AS t0, max(t) AS t1, count() AS n
    FROM (
      SELECT *, maxIf(t, run <= 1 OR kind = 'liquidation') OVER (PARTITION BY account) AS last_zero
      FROM (
        SELECT account, wallet AS owner, side AS pos_side, kind, block_time AS t, id, notional_usd AS usd, price AS px, leverage AS lev, pnl_usd AS pnl,
               sum(if(kind = 'increase', notional_usd, -notional_usd)) OVER (PARTITION BY account ORDER BY block_time, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS run
        FROM perp_trades WHERE venue = 'jupiter' AND market = {m:String} AND block_time >= now() - INTERVAL 30 DAY))
    WHERE t > last_zero
    GROUP BY account HAVING opened - reduced > 100`, { m: market });
  return rows.map((r) => finish({
    account: r.account, wallet: r.who || null, market, side: r.ps, opened: Number(r.opened), open: Number(r.opened) - Number(r.reduced),
    entry: r.entry_px == null ? null : Number(r.entry_px), exit: null, leverage: Number(r.lev0) || null, pnl: Number(r.realized), liquidated: false,
    opened_at: iso(r.t0), last_at: iso(r.t1), trades: Number(r.n),
  }, price));
}

async function lastPrices(markets?: string[]): Promise<Map<string, number>> {
  const rows = await chRows<{ market: string; p: number }>(`
    SELECT market, if(countIf(venue = 'jupiter') > 0, argMaxIf(price, block_time, venue = 'jupiter'), argMax(price, block_time)) AS p FROM perp_trades
    WHERE price > 0 AND block_time >= now() - INTERVAL 3 DAY ${markets ? "AND market IN {m:Array(String)}" : ""} GROUP BY market`, markets ? { m: markets } : {});
  return new Map(rows.map((r) => [r.market, Number(r.p)]));
}

// ---------------------------------------------------------------------------------------------- market page
perpIntel.get("/intel/perp/:market", async (c) => {
  const market = c.req.param("market").toUpperCase();
  if (!/^[A-Z0-9]{1,12}-PERP$/.test(market)) return c.json({ error: "bad market" }, 400);
  const token = process.env.INTEL_PREVIEW_TOKEN;
  const ops = !!(token && token.length >= 24 && c.req.query("preview") === token);
  const [user, data, cascade] = await Promise.all([currentUser(c), warm(`perp-intel:${market}`, 60, () => buildMarket(market)),
    warm(`cascade:${market}`, 300, () => cascadeRisk(market).catch(() => null))]);   // the cascade-risk model (ml/cascade)
  if (!data) return c.json({ error: "not found" }, 404);
  if (!user && !ops) return c.json({ ...data.header, signed_in: false, locked: true });
  return c.json({ ...data.header, ...data.body, cascade, signed_in: !!user, locked: false });
});

async function buildMarket(market: string) {
  const [stats] = await chRows<any>(`
    SELECT count() AS n_trades, groupUniqArray(venue) AS venues,
           countIf(block_time >= now() - INTERVAL 1 DAY) AS trades_24h, sumIf(notional_usd, block_time >= now() - INTERVAL 1 DAY) AS vol_24h,
           uniqIf(${WHO}, block_time >= now() - INTERVAL 1 DAY) AS traders_24h, sum(notional_usd) AS volume, min(block_time) AS first,
           sumIf(notional_usd, kind = 'liquidation' AND block_time >= now() - INTERVAL 1 DAY) AS liq_24h,
           sumIf(notional_usd, ${BUY} AND block_time >= now() - INTERVAL 1 DAY) AS buy_24h, sumIf(notional_usd, ${SELL} AND block_time >= now() - INTERVAL 1 DAY) AS sell_24h,
           argMaxIf(price, block_time, price > 0 AND venue = 'jupiter') AS jup_px, argMaxIf(price, block_time, price > 0) AS any_px,
           argMinIf(price, block_time, price > 0 AND venue = 'jupiter' AND block_time >= now() - INTERVAL 1 DAY) AS jup_px_24h,
           argMinIf(price, block_time, price > 0 AND block_time >= now() - INTERVAL 1 DAY) AS any_px_24h
    FROM perp_trades WHERE market = {m:String}`, { m: market });
  if (!stats || !Number(stats.n_trades)) return null;
  const venueVol = await chRows<{ venue: string; vol: number; trades: number }>(`SELECT venue, sum(notional_usd) AS vol, count() AS trades FROM perp_trades WHERE market = {m:String} AND block_time >= now() - INTERVAL 1 DAY GROUP BY venue ORDER BY vol DESC`, { m: market });
  const price = Number(stats.jup_px) || Number(stats.any_px);
  const price24 = Number(stats.jup_px_24h) || Number(stats.any_px_24h);
  const header = {
    market, venues: stats.venues as string[], price, change_24h: price24 ? price / price24 - 1 : null,
    vol_24h: Number(stats.vol_24h), trades_24h: Number(stats.trades_24h), traders_24h: Number(stats.traders_24h), liq_24h: Number(stats.liq_24h),
    buy_24h: Number(stats.buy_24h), sell_24h: Number(stats.sell_24h), volume: Number(stats.volume), trades: Number(stats.n_trades), since: iso(stats.first),
    venue_split: venueVol.map((v) => ({ venue: v.venue, vol: Number(v.vol), trades: Number(v.trades) })),
  };

  const skill = await perpSkill();
  const [traders, daily, hourly, liqs, tape, positions, funding] = await Promise.all([
    // the biggest movers over 7 days: net directional dollars per trader
    chRows<any>(`
      SELECT ${WHO} AS who, sumIf(notional_usd, ${BUY}) AS buy, sumIf(notional_usd, ${SELL}) AS sell, count() AS n, groupUniqArray(venue) AS venues,
             countIf(kind = 'liquidation') AS liqs, min(block_time) AS first, max(block_time) AS last
      FROM perp_trades WHERE market = {m:String} AND block_time >= now() - INTERVAL 7 DAY GROUP BY who
      ORDER BY abs(buy - sell) DESC LIMIT 120`, { m: market }),
    chRows<any>(`
      SELECT toString(toDate(block_time)) AS d, ${WHO} AS who, sumIf(notional_usd, ${BUY}) AS buy, sumIf(notional_usd, ${SELL}) AS sell,
             sumIf(notional_usd, kind = 'liquidation' AND side = 'long') AS liq_long, sumIf(notional_usd, kind = 'liquidation' AND side = 'short') AS liq_short,
             sum(ifNull(pnl_usd, 0)) AS pnl
      FROM perp_trades WHERE market = {m:String} AND block_time >= now() - INTERVAL 45 DAY GROUP BY d, who`, { m: market }),
    chRows<any>(`SELECT toStartOfHour(block_time) AS h, if(countIf(venue = 'jupiter' AND price > 0) > 0, avgIf(price, venue = 'jupiter' AND price > 0), quantileIf(0.5)(price, price > 0)) AS p, sum(notional_usd) AS vol,
                 sumIf(notional_usd, kind = 'liquidation' AND side = 'long') AS liq_long, sumIf(notional_usd, kind = 'liquidation' AND side = 'short') AS liq_short
                 FROM perp_trades WHERE market = {m:String} AND block_time >= now() - INTERVAL 14 DAY GROUP BY h ORDER BY h`, { m: market }),
    chRows<any>(`SELECT block_time, venue, ${WHO} AS who, side, notional_usd, price, ifNull(pnl_usd, 0) AS pnl FROM perp_trades
                 WHERE market = {m:String} AND kind = 'liquidation' ORDER BY block_time DESC LIMIT 40`, { m: market }),
    chRows<any>(`SELECT block_time, venue, ${WHO} AS who, kind, side, notional_usd, price, leverage FROM perp_trades
                 WHERE market = {m:String} AND block_time >= now() - INTERVAL 1 DAY ORDER BY notional_usd DESC LIMIT 40`, { m: market }),
    openPositions(market, price),
    chRows<any>(`SELECT ts, venue, rate, oracle_twap FROM perp_funding WHERE market = {m:String} ORDER BY ts DESC LIMIT 1`, { m: market }),
  ]);

  // ---- trader nodes: biggest 7-day net positioning, with their open Jupiter position and liquidation risk ----
  const openBy = new Map<string, Cycle>();
  for (const p of positions) { const k = p.wallet ?? p.account; if (p.open > 0 && (!openBy.get(k) || openBy.get(k)!.open < p.open)) openBy.set(k, p); }
  const maxNet = Math.max(1, ...traders.map((t) => Math.abs(Number(t.buy) - Number(t.sell))));
  const nodes = traders.map((t) => {
    const net = Number(t.buy) - Number(t.sell); const sk = skill.get(t.who); const pos = openBy.get(t.who) ?? null;
    return { who: t.who as string, side: net >= 0 ? "long" : "short", net, gross: Number(t.buy) + Number(t.sell), trades: Number(t.n), venues: t.venues as string[], liquidations: Number(t.liqs),
      importance: Math.sqrt(Math.abs(net) / maxNet) * (sk && sk.pct >= 0.9 ? 1 : 0.85), skill_pct: sk?.pct ?? null, pnl_all: sk?.pnl ?? null,
      win_rate: sk && sk.closes ? sk.wins / sk.closes : null, closes: sk?.closes ?? 0, fresh: Date.now() - new Date(iso(t.first)!).getTime() < 86400_000 * 2 && !sk,
      position: pos ? { side: pos.side, size: pos.open, entry: pos.entry, leverage: pos.leverage, liq_price: pos.liq_price, liq_distance: pos.liq_distance, risk: pos.risk, upnl: pos.upnl } : null };
  }).sort((a, b) => b.importance - a.importance);

  // ---- skilled vs crowd: share of each group's directional money going long, per day ----
  const isSkilled = (w: string) => (skill.get(w)?.pct ?? 0) >= 0.9;
  const days = [...new Set(daily.map((r) => r.d as string))].sort();
  const perDay = days.map((d) => {
    const acc = { sb: 0, ss: 0, cb: 0, cs: 0, ll: 0, ls: 0 };
    for (const r of daily) if (r.d === d) { if (isSkilled(r.who)) { acc.sb += Number(r.buy); acc.ss += Number(r.sell); } else { acc.cb += Number(r.buy); acc.cs += Number(r.sell); } acc.ll += Number(r.liq_long); acc.ls += Number(r.liq_short); }
    return acc;
  });
  const lines = days.map((d, i) => {
    const w = perDay.slice(Math.max(0, i - 2), i + 1); const sum = (k: keyof (typeof perDay)[number]) => w.reduce((a, x) => a + x[k], 0);
    const sb = sum("sb"), ss = sum("ss"), cb = sum("cb"), cs = sum("cs");
    return { d, skilled: sb + ss >= 10_000 ? sb / (sb + ss) : null, crowd: cb + cs >= 10_000 ? cb / (cb + cs) : null, liq_long: perDay[i]!.ll, liq_short: perDay[i]!.ls };
  });

  // ---- liquidation ladder: estimated liquidation dollars at each price level, ±25% around the price ----
  const ladder: Array<{ lo: number; hi: number; long: number; short: number }> = [];
  if (price > 0) {
    const step = 0.02; for (let k = -12; k < 13; k++) ladder.push({ lo: price * (1 + k * step), hi: price * (1 + (k + 1) * step), long: 0, short: 0 });
    for (const p of positions) {
      if (p.open <= 0 || !p.liq_price) continue;
      const b = ladder.find((x) => p.liq_price! >= x.lo && p.liq_price! < x.hi); if (!b) continue;
      if (p.side === "long") b.long += p.open; else b.short += p.open;
    }
  }
  const near = (side: "long" | "short") => positions.filter((p) => p.open > 0 && p.side === side && p.liq_distance != null && p.liq_distance < 0.05).reduce((a, p) => a + p.open, 0);
  const nearLong = near("long"), nearShort = near("short");

  // ---- post-mortems: the three biggest daily moves in the window ----
  const closes = new Map<string, number>(); for (const h of hourly) closes.set(iso(h.h)!.slice(0, 10), Number(h.p));
  const dayList = [...closes.keys()].sort();
  const moves = dayList.slice(1).map((d, i) => ({ d, prev: dayList[i]!, move: closes.get(d)! / closes.get(dayList[i]!)! - 1 })).filter((m) => Number.isFinite(m.move))
    .sort((a, b) => Math.abs(b.move) - Math.abs(a.move)).slice(0, 3);
  const postmortems = moves.map((m) => {
    const before = daily.filter((r) => r.d === m.prev); const on = daily.filter((r) => r.d === m.d);
    const net = (rs: any[], pick: (w: string) => boolean) => rs.filter((r) => pick(r.who)).reduce((a, r) => a + Number(r.buy) - Number(r.sell), 0);
    const skilledNet = net(before, isSkilled), crowdNet = net(before, (w) => !isSkilled(w));
    const liqL = on.reduce((a, r) => a + Number(r.liq_long), 0), liqS = on.reduce((a, r) => a + Number(r.liq_short), 0);
    const winners = [...on].sort((a, b) => Number(b.pnl) - Number(a.pnl)).filter((r) => Number(r.pnl) > 0).slice(0, 3).map((r) => ({ who: r.who, pnl: Number(r.pnl), skill_pct: skill.get(r.who)?.pct ?? null }));
    const right = sign(skilledNet) === sign(m.move) && Math.abs(skilledNet) > 1000;
    return { day: m.d, move: m.move, skilled_net_before: skilledNet, crowd_net_before: crowdNet, liq_long: liqL, liq_short: liqS, winners,
      sentence: `${m.move >= 0 ? "Up" : "Down"} ${Math.abs(m.move * 100).toFixed(1)}%. The day before, skilled traders were net ${skilledNet >= 0 ? "buying" : "selling"} ${usdText(Math.abs(skilledNet))}`
        + ` (the crowd: net ${crowdNet >= 0 ? "buying" : "selling"} ${usdText(Math.abs(crowdNet))}); ${usdText(m.move < 0 ? liqL : liqS)} of ${m.move < 0 ? "longs" : "shorts"} were liquidated.`
        + (right ? " Skilled money was on the right side." : Math.abs(skilledNet) > 1000 ? " Skilled money was caught on the wrong side." : "") };
  });

  // ---- the Perps Read: skilled positioning, recent flow, liquidation pressure (each 0-25, scaled to 100) ----
  const recent = lines.slice(-7);
  const sk = recent.reduce((a, l) => a + (l.skilled ?? 0), 0) / Math.max(1, recent.filter((l) => l.skilled != null).length);
  const cr = recent.reduce((a, l) => a + (l.crowd ?? 0), 0) / Math.max(1, recent.filter((l) => l.crowd != null).length);
  const hasSk = recent.some((l) => l.skilled != null), hasCr = recent.some((l) => l.crowd != null);
  const flowTot = header.buy_24h + header.sell_24h; const flowNet = header.buy_24h - header.sell_24h;
  const comps = [
    { key: "skilled", label: "Skilled traders", dir: hasSk ? sign(sk - 0.5) : 0, strength: hasSk ? 25 * Math.min(1, Math.abs(sk - 0.5) / 0.25) : 0,
      evidence: hasSk ? `top-10% traders ${Math.round(sk * 100)}% buying over 7 days${hasCr ? ` (everyone else ${Math.round(cr * 100)}%)` : ""}` : "no skilled flow in 7 days" },
    { key: "flow", label: "24h flow", dir: sign(flowNet), strength: flowTot > 0 ? 25 * Math.min(1, Math.abs(flowNet) / flowTot / 0.3) : 0,
      evidence: flowTot > 0 ? `${usdText(Math.abs(flowNet))} net ${flowNet >= 0 ? "buying" : "selling"} of ${usdText(flowTot)}` : "no trades in 24h" },
    { key: "liqs", label: "Liquidation risk", dir: sign(nearShort - nearLong), strength: nearLong + nearShort > 0 ? 25 * Math.min(1, Math.abs(nearShort - nearLong) / (nearLong + nearShort)) * Math.min(1, (nearLong + nearShort) / 250_000) : 0,
      evidence: nearLong + nearShort > 0 ? `${usdText(nearLong)} of longs and ${usdText(nearShort)} of shorts within 5% of liquidation` : "little leverage near the price (Jupiter)" },
  ];
  const vote = comps.reduce((a, k) => a + k.dir * k.strength, 0); const dir = sign(vote);
  const withDir = comps.filter((k) => k.dir === dir).reduce((a, k) => a + k.strength, 0); const against = comps.filter((k) => k.dir === -dir).reduce((a, k) => a + k.strength, 0);
  const score = dir === 0 ? 0 : Math.round(Math.max(0, Math.min(100, ((withDir - 0.5 * against) / 75) * 100)));
  const agree = comps.filter((k) => k.dir === dir && k.strength >= 8).length;
  const read = { score, dir: dir > 0 ? "long" : dir < 0 ? "short" : null, confidence: agree >= 3 ? "high" : agree === 2 ? "medium" : "low", components: comps.map((k) => ({ ...k, strength: Math.round(k.strength) })),
    sentence: comps.filter((k) => k.dir === dir && k.strength >= 4).map((k) => k.evidence).join("; ") || "No side stands out yet." };

  const body = {
    read, nodes: nodes.slice(0, 64), lines,
    price_series: hourly.map((h) => ({ t: iso(h.h), p: Number(h.p), vol: Number(h.vol), liq_long: Number(h.liq_long), liq_short: Number(h.liq_short) })),
    ladder, near_liq: { long: nearLong, short: nearShort }, postmortems,
    liquidations: liqs.map((l) => ({ t: iso(l.block_time), venue: l.venue, who: l.who, side: l.side, usd: Number(l.notional_usd), price: Number(l.price), pnl: Number(l.pnl) })),
    tape: tape.map((x) => ({ t: iso(x.block_time), venue: x.venue, who: x.who, kind: x.kind, side: x.side, usd: Number(x.notional_usd), price: Number(x.price), leverage: Number(x.leverage) || null,
      skill_pct: skill.get(x.who)?.pct ?? null })),
    // Drift-style funding is quoted per unit of base per hour; as a share of the oracle price it becomes an hourly rate
    funding: funding[0] && Number(funding[0].oracle_twap) > 0 ? { venue: funding[0].venue as string, hourly: Number(funding[0].rate) / Number(funding[0].oracle_twap),
      apr: (Number(funding[0].rate) / Number(funding[0].oracle_twap)) * 24 * 365, at: iso(funding[0].ts) } : null,
    // open Jupiter positions closest to their liquidation level
    at_risk: positions.filter((p) => p.open >= 2000 && p.liq_distance != null).sort((a, b) => a.liq_distance! - b.liq_distance!).slice(0, 14)
      .map((p) => { const who = p.wallet ?? p.account; return { who, side: p.side, size: p.open, entry: p.entry, leverage: p.leverage, liq_price: p.liq_price, liq_distance: p.liq_distance, risk: p.risk, upnl: p.upnl, opened_at: p.opened_at, skill_pct: skill.get(who)?.pct ?? null }; }),
    open_interest_est: positions.reduce((a, p) => a + p.open, 0),
  };
  return { header, body };
}

// ---------------------------------------------------------------------------------------------- wallet perps tab
perpIntel.get("/intel/wallet-perps/:address", async (c) => {
  const addr = c.req.param("address");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) return c.json({ error: "perps are on Solana" }, 400);
  const token = process.env.INTEL_PREVIEW_TOKEN;
  const ops = !!(token && token.length >= 24 && c.req.query("preview") === token);
  const user = await currentUser(c);
  if (!user && !ops) return c.json({ error: "sign in" }, 401);
  return c.json(await cached(`wallet-perps:${addr}`, 60, async () => {
    const skill = await perpSkill(); const sk = skill.get(addr) ?? null;
    const markets = (await chRows<{ market: string }>("SELECT DISTINCT market FROM perp_trades WHERE wallet = {w:String}", { w: addr })).map((r) => r.market);
    const prices = await lastPrices(markets.length ? markets : undefined);
    const [positions, perMarket, daily, recent] = await Promise.all([
      walletCycles(addr, prices),
      chRows<any>(`SELECT venue, market, count() AS trades, sum(notional_usd) AS volume, sum(ifNull(pnl_usd, 0)) AS pnl, countIf(pnl_usd > 0) AS wins, countIf(pnl_usd IS NOT NULL) AS closes,
                   countIf(kind = 'liquidation') AS liqs, sumIf(notional_usd, ${BUY}) AS buy, sumIf(notional_usd, ${SELL}) AS sell, max(block_time) AS last
                   FROM perp_trades WHERE wallet = {w:String} GROUP BY venue, market ORDER BY volume DESC`, { w: addr }),
      chRows<any>(`SELECT toString(toDate(block_time)) AS d, sum(ifNull(pnl_usd, 0)) AS pnl FROM perp_trades WHERE wallet = {w:String} GROUP BY d ORDER BY d`, { w: addr }),
      chRows<any>(`SELECT block_time, venue, market, kind, side, notional_usd, price, leverage, pnl_usd FROM perp_trades WHERE wallet = {w:String} ORDER BY block_time DESC LIMIT 60`, { w: addr }),
    ]);
    let acc = 0; const pnl_series = daily.map((r) => ({ d: r.d as string, pnl: (acc += Number(r.pnl)) }));
    const open = positions.filter((p) => p.open > 0).sort((a, b) => b.open - a.open);
    // post-mortems: the biggest finished Jupiter positions, explained
    const finished = positions.filter((p) => p.open === 0 && p.opened > 0 && (p.exit != null || p.liquidated)).sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl)).slice(0, 8).map((p) => {
      const held = p.opened_at && p.last_at ? (new Date(p.last_at).getTime() - new Date(p.opened_at).getTime()) / 3600_000 : null;
      const moved = p.entry && p.exit ? p.exit / p.entry - 1 : null;
      return { ...p, held_hours: held, moved,
        sentence: `${p.side === "long" ? "Long" : "Short"} ${p.market} ${usdText(p.opened)}${p.leverage ? ` at ${p.leverage.toFixed(1)}x` : ""}, entry ${p.entry?.toFixed(2) ?? "–"}`
          + `${p.exit ? `, out at ${p.exit.toFixed(2)}${moved != null ? ` (${moved >= 0 ? "+" : ""}${(moved * 100).toFixed(1)}%)` : ""}` : ""}`
          + `${held != null ? ` after ${held < 48 ? `${Math.max(1, Math.round(held))}h` : `${Math.round(held / 24)}d`}` : ""}`
          + `${p.liquidated ? ": liquidated." : "."} ${p.pnl >= 0 ? "Made" : "Lost"} ${usdText(Math.abs(p.pnl))}.` };
    });
    const volume = perMarket.reduce((a, m) => a + Number(m.volume), 0);
    return {
      address: addr, skill: sk ? { pct: sk.pct, pnl: sk.pnl, closes: sk.closes, win_rate: sk.closes ? sk.wins / sk.closes : null, liquidations: sk.liqs } : null,
      totals: { volume, pnl: perMarket.reduce((a, m) => a + Number(m.pnl), 0), trades: perMarket.reduce((a, m) => a + Number(m.trades), 0), liquidations: perMarket.reduce((a, m) => a + Number(m.liqs), 0),
        open_size: open.reduce((a, p) => a + p.open, 0), upnl: open.reduce((a, p) => a + p.upnl, 0) },
      open, postmortems: finished, pnl_series,
      markets: perMarket.map((m) => ({ venue: m.venue, market: m.market, trades: Number(m.trades), volume: Number(m.volume), pnl: Number(m.pnl), closes: Number(m.closes),
        win_rate: Number(m.closes) ? Number(m.wins) / Number(m.closes) : null, liquidations: Number(m.liqs), net: Number(m.buy) - Number(m.sell), last: iso(m.last), price: prices.get(m.market) ?? null })),
      recent: recent.map((r) => ({ t: iso(r.block_time), venue: r.venue, market: r.market, kind: r.kind, side: r.side, usd: Number(r.notional_usd), price: Number(r.price), leverage: Number(r.leverage) || null, pnl: r.pnl_usd == null ? null : Number(r.pnl_usd) })),
    };
  }));
});

// ---------------------------------------------------------------------------------------------- perps leaderboard
// Traders with 10+ closing trades, ranked by realized PnL (the same basis as perps skill). Public, like the PM board.
perpIntel.get("/leaderboard/perps", async (c) => {
  const venue = ["jupiter", "phoenix", "velocity"].includes(c.req.query("venue") ?? "") ? c.req.query("venue")! : null;
  return c.json(await cached(`perp-board:${venue ?? "all"}`, 600, async () => {
    const skill = await perpSkill();
    const rows = await chRows<any>(`
      SELECT ${WHO} AS who, sum(notional_usd) AS volume, count() AS trades, sum(ifNull(pnl_usd, 0)) AS pnl, countIf(pnl_usd IS NOT NULL) AS closes,
             countIf(pnl_usd > 0) AS wins, countIf(kind = 'liquidation') AS liqs, groupUniqArray(venue) AS venues, topK(1)(market)[1] AS top_market,
             max(block_time) AS last, max(leverage) AS max_lev
      FROM perp_trades ${venue ? "WHERE venue = {v:String}" : ""} GROUP BY who HAVING closes >= 10 ORDER BY pnl DESC LIMIT 100`, venue ? { v: venue } : {});
    return { venue, traders: rows.map((r) => ({
      address: r.who as string, volume: Number(r.volume), trades: Number(r.trades), pnl: Number(r.pnl), closes: Number(r.closes), win_rate: Number(r.closes) ? Number(r.wins) / Number(r.closes) : null,
      liquidations: Number(r.liqs), venues: r.venues as string[], top_market: r.top_market as string, last: iso(r.last), max_leverage: Number(r.max_lev) || null,
      skill_pct: skill.get(r.who)?.pct ?? null, resolvable: !(r.venues.length === 1 && r.venues[0] === "velocity") })) };
  }));
});

// ---------------------------------------------------------------------------------------------- perps markets list
perpIntel.get("/perps/markets", async (c) => c.json(await cached("perp-markets-list", 120, async () => {
  const rows = await chRows<any>(`
    SELECT market, groupUniqArray(venue) AS venues,
           sumIf(notional_usd, block_time >= now() - INTERVAL 1 DAY) AS vol24, countIf(block_time >= now() - INTERVAL 1 DAY) AS trades24,
           uniqIf(${WHO}, block_time >= now() - INTERVAL 1 DAY) AS traders24, sumIf(notional_usd, kind = 'liquidation' AND block_time >= now() - INTERVAL 1 DAY) AS liq24,
           sumIf(notional_usd, ${BUY} AND block_time >= now() - INTERVAL 1 DAY) AS buy24, sumIf(notional_usd, ${SELL} AND block_time >= now() - INTERVAL 1 DAY) AS sell24,
           argMaxIf(price, block_time, price > 0 AND venue = 'jupiter') AS jpx, argMaxIf(price, block_time, price > 0) AS apx,
           argMinIf(price, block_time, price > 0 AND venue = 'jupiter' AND block_time >= now() - INTERVAL 1 DAY) AS jpx24,
           argMinIf(price, block_time, price > 0 AND block_time >= now() - INTERVAL 1 DAY) AS apx24, max(block_time) AS last_at
    FROM perp_trades WHERE block_time >= now() - INTERVAL 7 DAY GROUP BY market ORDER BY vol24 DESC LIMIT 300`);
  return { markets: rows.map((r) => {
    const px = Number(r.jpx) || Number(r.apx); const px24 = Number(r.jpx24) || Number(r.apx24);
    const flow = Number(r.buy24) + Number(r.sell24);
    return { market: r.market as string, venues: r.venues as string[], price: px || null, change_24h: px && px24 ? px / px24 - 1 : null, vol_24h: Number(r.vol24), trades_24h: Number(r.trades24),
      traders_24h: Number(r.traders24), liq_24h: Number(r.liq24), buy_share: flow > 0 ? Number(r.buy24) / flow : null, last: iso(r.last_at) };
  }) };
})));

// ---------------------------------------------------------------------------------------------- perps signals (live rules)
// Rules, not yet committed to Solana (prediction-market signals are); labelled as such in the UI.
//   perp_skilled_open     a top-10% perps trader (PnL per dollar, shrunk) puts $100k+ on a side
//   perp_high_leverage    a $250k+ position at 50x or more
//   perp_liquidation_wave one side of a market liquidated at 5x its usual 15-minute level (and $100k+)
// A trader's entries on one market and side within 6 hours are one signal (with the running total).
// Every signal is graded by the price move in its direction 1h, 4h and 24h later (for a liquidation wave, the
// direction the liquidations push: longs liquidated -> down). The scoreboard grades the last 7 days.
const VEN: Record<string, string> = { jupiter: "Jupiter", phoenix: "Phoenix", velocity: "Velocity" };
const baseOf = (m: string) => m.replace(/-PERP$/, "");
const sizeOf = (usd: number) => (usd >= 1e6 ? `$${(usd / 1e6).toFixed(1)}M` : `$${Math.round(usd / 1e3)}k`);
const HORIZONS = [["h1", 1], ["h4", 4], ["h24", 24]] as const;
type Grade = { h1: number | null; h4: number | null; h24: number | null };
interface PerpSignal {
  id: string; type: string; fired_at: string; market: string; venue: string; venues: string[]; wallet: string | null; side: "long" | "short"; usd: number; entries: number;
  leverage: number | null; price: number | null; skill_pct: number | null; score: number; sentence: string; grade: Grade;
}

async function buildPerpSignals(hours: number): Promise<PerpSignal[]> {
  const skill = await perpSkill();
  const [opens, waves] = await Promise.all([
    chRows<any>(`SELECT block_time, venue, market, ${WHO} AS who, side, notional_usd AS usd, price AS px, leverage AS lev FROM perp_trades
                 WHERE block_time >= now() - INTERVAL ${hours} HOUR AND kind IN ('increase', 'fill') AND notional_usd >= 100000 ORDER BY who, market, side, block_time LIMIT 20000`),
    chRows<any>(`
      WITH bk AS (SELECT market, side, toStartOfFifteenMinutes(block_time) AS t15, sum(notional_usd) AS usd, count() AS n, groupUniqArray(venue) AS venues
                  FROM perp_trades WHERE kind = 'liquidation' AND block_time >= now() - INTERVAL ${Math.max(hours, 336)} HOUR GROUP BY market, side, t15),
           base AS (SELECT market, avg(usd) AS usual FROM bk GROUP BY market)
      SELECT bk.market AS market, bk.side AS side, bk.t15 AS t15, bk.usd AS usd, bk.n AS n, bk.venues AS venues, base.usual AS usual
      FROM bk INNER JOIN base ON base.market = bk.market
      WHERE bk.t15 >= now() - INTERVAL ${hours} HOUR AND bk.usd >= greatest(100000, 5 * base.usual) ORDER BY bk.t15 DESC LIMIT 300`),
  ]);
  // one signal per trader, market and side per 6 hours, carrying the running total
  type Run = { t: number; last: number; venue: string; market: string; who: string; side: "long" | "short"; usd: number; px: number; lev: number; n: number };
  const runs: Run[] = [];
  for (const o of opens) {
    const t = +new Date(iso(o.block_time)!); const r = runs[runs.length - 1];
    if (r && r.who === o.who && r.market === o.market && r.side === o.side && t - r.t < 6 * 3600_000) { r.usd += Number(o.usd); r.lev = Math.max(r.lev, Number(o.lev) || 0); r.n++; r.last = t; continue; }
    runs.push({ t, last: t, venue: o.venue, market: o.market, who: o.who, side: o.side, usd: Number(o.usd), px: Number(o.px), lev: Number(o.lev) || 0, n: 1 });
  }
  const out: PerpSignal[] = [];
  const NO_GRADE: Grade = { h1: null, h4: null, h24: null };
  for (const o of runs) {
    const sk = skill.get(o.who)?.pct ?? null; const lev = o.lev || null;
    const skilled = sk != null && sk >= 0.9; const levered = lev != null && lev >= 50 && o.usd >= 250000;
    if (!skilled && !levered) continue;
    const span = o.n > 1 ? ` across ${o.n} entries over ${Math.max(1, Math.round((o.last - o.t) / 3600_000))}h` : "";
    const sentence = skilled
      ? `A top-${Math.max(1, Math.round((1 - sk!) * 100))}% perps trader went ${o.side} ${sizeOf(o.usd)} of ${baseOf(o.market)}${lev ? ` at up to ${Math.round(lev)}x` : ""} on ${VEN[o.venue] ?? o.venue}${span}.`
      : `A ${sizeOf(o.usd)} ${baseOf(o.market)} ${o.side} at ${Math.round(lev!)}x on ${VEN[o.venue] ?? o.venue}${span}: a ${(100 / lev!).toFixed(1)}% move against it wipes it out.`;
    const score = Math.round(Math.min(99, (skilled ? 58 + (sk! >= 0.97 ? 8 : 0) : 50) + 28 * Math.min(1, Math.log10(o.usd / 1e5) / 1.3) + (levered ? 6 : 0)));
    out.push({ id: `P-${o.market}-${o.who.slice(0, 6)}-${o.t}`, type: skilled ? "perp_skilled_open" : "perp_high_leverage", fired_at: new Date(o.t).toISOString(), market: o.market,
      venue: o.venue, venues: [o.venue], wallet: o.venue === "velocity" ? null : o.who, side: o.side, usd: o.usd, entries: o.n, leverage: lev, price: o.px || null, skill_pct: sk, score, sentence, grade: NO_GRADE });
  }
  for (const w of waves) {
    const usd = Number(w.usd); const x = usd / Math.max(1, Number(w.usual));
    out.push({ id: `P-${w.market}-liq-${w.side}-${+new Date(iso(w.t15)!)}`, type: "perp_liquidation_wave", fired_at: iso(w.t15)!, market: w.market, venue: (w.venues as string[])[0] ?? "jupiter",
      venues: w.venues, wallet: null, side: w.side, usd, entries: Number(w.n), leverage: null, price: null, skill_pct: null,
      score: Math.round(Math.min(99, 52 + 18 * Math.min(1, Math.log10(x / 5) / 1) + 25 * Math.min(1, Math.log10(usd / 1e5) / 1.5))),
      sentence: `${sizeOf(usd)} of ${baseOf(w.market)} ${w.side}s liquidated in 15 minutes, ${Math.round(x)}x the usual (${Number(w.n)} positions).`, grade: NO_GRADE });
  }
  await gradePerpSignals(out);
  out.sort((a, b) => +new Date(b.fired_at) - +new Date(a.fired_at));
  return out;
}

/** The price move in each signal's direction 1h, 4h and 24h after it fired (Jupiter's oracle-priced fills where it trades). */
async function gradePerpSignals(sigs: PerpSignal[]) {
  if (!sigs.length) return;
  const markets = [...new Set(sigs.map((s) => s.market))];
  const from = Math.min(...sigs.map((s) => +new Date(s.fired_at))) - 3600_000;
  const rows = await chRows<{ market: string; t: string; p: number }>(`
    SELECT market, toStartOfFifteenMinutes(block_time) AS t,
           if(countIf(venue = 'jupiter' AND price > 0) > 0, avgIf(price, venue = 'jupiter' AND price > 0), quantileIf(0.5)(price, price > 0)) AS p
    FROM perp_trades WHERE market IN {ms:Array(String)} AND block_time >= toDateTime({from:UInt32}) GROUP BY market, t ORDER BY market, t`,
    { ms: markets, from: Math.floor(from / 1000) });
  const series = new Map<string, Array<[number, number]>>();
  for (const r of rows) if (Number(r.p) > 0) (series.get(r.market) ?? series.set(r.market, []).get(r.market)!).push([+new Date(iso(r.t)!), Number(r.p)]);
  // the last 15-minute price at or before t, if it's within 45 minutes of t
  const at = (m: string, t: number): number | null => {
    const s = series.get(m); if (!s?.length) return null;
    let lo = 0, hi = s.length - 1, best = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (s[mid]![0] <= t) { best = mid; lo = mid + 1; } else hi = mid - 1; }
    return best >= 0 && t - s[best]![0] <= 45 * 60_000 ? s[best]![1] : null;
  };
  const now = Date.now();
  for (const s of sigs) {
    const t = +new Date(s.fired_at); const p0 = at(s.market, t); if (!p0) continue;
    const dir = s.type === "perp_liquidation_wave" ? (s.side === "long" ? -1 : 1) : s.side === "long" ? 1 : -1;
    const g: Grade = { h1: null, h4: null, h24: null };
    for (const [k, h] of HORIZONS) { const t1 = t + h * 3600_000; if (t1 > now) continue; const p1 = at(s.market, t1); if (p1) g[k] = (p1 / p0 - 1) * dir; }
    s.grade = g;
  }
}

/** How the rules did over the last 7 days: per horizon, how many graded, how often right, the average move. */
function scoreboard(sigs: PerpSignal[]) {
  const out: Record<string, { n: number; hit: number | null; avg: number | null }> = {};
  for (const [k] of HORIZONS) {
    const xs = sigs.map((s) => s.grade[k]).filter((v): v is number => v != null);
    out[k] = { n: xs.length, hit: xs.length ? xs.filter((v) => v > 0).length / xs.length : null, avg: xs.length ? xs.reduce((a, v) => a + v, 0) / xs.length : null };
  }
  return out;
}

perpIntel.get("/perps/signals", async (c) => c.json(await cached("perp-signals", 90, async () => {
  const [feed, week] = await Promise.all([buildPerpSignals(48), cached("perp-signals-week", 900, () => buildPerpSignals(24 * 7))]);
  const byType = (t: string) => scoreboard(week.filter((s) => s.type === t));
  return { signals: feed.slice(0, 150), onchain: false,
    scoreboard: { all: scoreboard(week), perp_skilled_open: byType("perp_skilled_open"), perp_high_leverage: byType("perp_high_leverage"), perp_liquidation_wave: byType("perp_liquidation_wave"), days: 7 } };
})));
