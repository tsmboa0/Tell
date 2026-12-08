// Liquidation cascade risk (ml/cascade): the chance the next hour brings a liquidation wave on this perp (5x the
// market's average hour over the past week, and $100k+). Runs the trained gradient-boosted trees here, on features
// computed exactly as in training (ml/cascade/train.py market_frame) from the last 8 days of trades. Tested on held-out
// weeks: the top 5% of 15-minute steps held 77% of the waves.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chRows } from "./db.js";

interface Tree { v: number[]; f: number[]; t: number[]; m: number[]; l: number[]; r: number[]; leaf: number[] }
interface Model {
  version: string; features: string[]; markets: string[]; baseline: number;
  cuts: { elevated: number; high: number };
  check: { base_rate: number; wave_rate_elevated: number; wave_rate_high: number; waves_caught_top5: number };
  trees: Tree[];
}
const PATH = join(dirname(fileURLToPath(import.meta.url)), "../data/models/cascade-v1-model.json");
let model: Model | null | undefined;
const load = () => (model === undefined ? (model = existsSync(PATH) ? (JSON.parse(readFileSync(PATH, "utf8")) as Model) : null) : model);

const B = 900, WEEK = 7 * 96, FUEL_WINDOW = 48 * 3600;

/** sklearn HistGradientBoosting on raw values: NaN follows missing_go_to_left, otherwise x <= threshold goes left. */
export function predictCascade(m: Model, x: Array<number | null>): number {
  let raw = m.baseline;
  for (const tr of m.trees) {
    let n = 0;
    while (!tr.leaf[n]) { const v = x[tr.f[n]!]; n = v == null || Number.isNaN(v) ? (tr.m[n] ? tr.l[n]! : tr.r[n]!) : v <= tr.t[n]! ? tr.l[n]! : tr.r[n]!; }
    raw += tr.v[n]!;
  }
  return 1 / (1 + Math.exp(-raw));
}

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const std1 = (a: number[]) => { const v = a.filter(Number.isFinite); if (v.length < 8) return NaN; const mu = sum(v) / v.length; return Math.sqrt(sum(v.map((x) => (x - mu) ** 2)) / (v.length - 1)); };
const meanMin = (a: number[], min: number) => (a.length >= min ? sum(a) / a.length : NaN);

/** Features for the latest complete 15-minute step (or the step ending at asOf, for parity checks). */
export async function cascadeFeatures(market: string, asOf?: number) {
  const end = asOf ?? Math.floor(Date.now() / 1000 / B) * B;   // exclusive: the last complete step is [end - B, end)
  const [bk, opens] = await Promise.all([
    chRows<{ b: number; vol: number; liq: number; liq_long: number; liq_short: number; close: number; hi: number; lo: number }>(`
      SELECT toUnixTimestamp(toStartOfFifteenMinutes(block_time)) AS b, sum(notional_usd) AS vol,
             sumIf(notional_usd, kind = 'liquidation') AS liq, sumIf(notional_usd, kind = 'liquidation' AND side = 'long') AS liq_long,
             sumIf(notional_usd, kind = 'liquidation' AND side = 'short') AS liq_short,
             argMax(price, block_time) AS close, max(price) AS hi, min(price) AS lo
      FROM perp_trades
      WHERE market = {m:String} AND block_time >= toDateTime({end:UInt32}) - INTERVAL 8 DAY AND block_time < toDateTime({end:UInt32})
        AND notional_usd > 0 AND price > 0
      GROUP BY b ORDER BY b`, { m: market, end }),
    chRows<{ t: number; side: string; usd: number; price: number; leverage: number }>(`
      SELECT toUnixTimestamp(block_time) AS t, toString(side) AS side, notional_usd AS usd, price, leverage
      FROM perp_trades
      WHERE market = {m:String} AND kind = 'increase' AND leverage > 1 AND notional_usd > 0 AND price > 0
        AND block_time >= toDateTime({end:UInt32}) - INTERVAL ${FUEL_WINDOW} SECOND AND block_time < toDateTime({end:UInt32})`, { m: market, end }),
  ]);
  if (bk.length < 96) return null;
  // the complete 15-minute grid, as in training: empty steps carry the last price
  const first = Number(bk[0]!.b), lastB = end - B;
  const byB = new Map(bk.map((r) => [Number(r.b), r]));
  const g: Array<{ b: number; vol: number; liq: number; liq_long: number; close: number; hi: number; lo: number }> = [];
  let close = NaN;
  for (let b = first; b <= lastB; b += B) {
    const r = byB.get(b);
    if (r) { close = Number(r.close); g.push({ b, vol: Number(r.vol), liq: Number(r.liq), liq_long: Number(r.liq_long), close, hi: Number(r.hi), lo: Number(r.lo) }); }
    else g.push({ b, vol: 0, liq: 0, liq_long: 0, close, hi: close, lo: close });
  }
  const i = g.length - 1; const at = (k: number) => g[k]!;
  const lc = g.map((r) => Math.log(r.close));
  const r15 = lc.map((v, k) => (k ? v - lc[k - 1]! : NaN));
  const win = (k0: number, k1: number) => g.slice(Math.max(0, k0), k1 + 1);
  const liq1h = sum(win(i - 3, i).map((r) => r.liq)), vol1h = sum(win(i - 3, i).map((r) => r.vol));
  const prevWeek = win(i - WEEK, i - 1);
  const wkHour = meanMin(prevWeek.map((r) => r.liq), 96) * 4, wkVolHour = meanMin(prevWeek.map((r) => r.vol), 96) * 4;
  const p = at(i).close;
  const fuel = { long2: 0, long5: 0, short2: 0, short5: 0 };
  for (const o of opens) {
    const lev = Number(o.leverage), px = Number(o.price), usd = Number(o.usd), long = o.side === "long";
    const liqPx = long ? px * (1 - 1 / lev) : px * (1 + 1 / lev);
    if (long) { const d = (p - liqPx) / p; if (d >= 0 && d <= 0.02) fuel.long2 += usd; if (d >= 0 && d <= 0.05) fuel.long5 += usd; }
    else { const d = (liqPx - p) / p; if (d >= 0 && d <= 0.02) fuel.short2 += usd; if (d >= 0 && d <= 0.05) fuel.short5 += usd; }
  }
  const day = win(i - 95, i); const volDay = (day.length >= 8 ? sum(day.map((r) => r.vol)) : NaN) + 10_000;
  const hiLo = win(i - 3, i);
  const f: Record<string, number> = {
    ret_15m: r15[i]!, ret_1h: i >= 4 ? lc[i]! - lc[i - 4]! : NaN, ret_4h: i >= 16 ? lc[i]! - lc[i - 16]! : NaN,
    rv_4h: std1(r15.slice(Math.max(0, i - 15), i + 1)),
    range_1h: hiLo.length === 4 ? (Math.max(...hiLo.map((r) => r.hi)) - Math.min(...hiLo.map((r) => r.lo))) / p : NaN,
    liq_15m_log: Math.log10(at(i).liq + 1), liq_1h_log: Math.log10(liq1h + 1),
    liq_1h_vs_week: Math.log((liq1h + 1000) / (wkHour + 1000)),
    liq_long_share_1h: sum(win(i - 3, i).map((r) => r.liq_long)) / (liq1h + 1),
    vol_1h_vs_week: Math.log((vol1h + 1000) / (wkVolHour + 1000)),
    fuel_long2: Math.log10(fuel.long2 + 1), fuel_long5: Math.log10(fuel.long5 + 1), fuel_short2: Math.log10(fuel.short2 + 1), fuel_short5: Math.log10(fuel.short5 + 1),
    fuel_long2_vs_day: fuel.long2 / volDay, fuel_long5_vs_day: fuel.long5 / volDay, fuel_short2_vs_day: fuel.short2 / volDay, fuel_short5_vs_day: fuel.short5 / volDay,
    hour: Math.floor(at(i).b / 3600) % 24,
  };
  return { step: at(i).b, price: p, f, fuel, liq1h };
}

export interface CascadeRisk {
  model: string; p: number; vs_normal: number; level: "high" | "elevated" | "normal"; step: string;
  fuel: { longs_within_2pct: number; longs_within_5pct: number; shorts_within_2pct: number; shorts_within_5pct: number };
  liquidated_last_hour: number;
  tested: { wave_rate_high: number; wave_rate_elevated: number; base_rate: number; waves_caught_top5: number };
}

export async function cascadeRisk(market: string): Promise<CascadeRisk | null> {
  const m = load();
  if (!m || !m.markets.includes(market)) return null;
  const r = await cascadeFeatures(market);
  if (!r) return null;
  const x = m.features.map((k) => (Number.isFinite(r.f[k]) ? r.f[k]! : null));
  const p = predictCascade(m, x);
  return {
    model: m.version, p, vs_normal: p / m.check.base_rate, level: p >= m.cuts.high ? "high" : p >= m.cuts.elevated ? "elevated" : "normal",
    step: new Date(r.step * 1000).toISOString(),
    fuel: { longs_within_2pct: r.fuel.long2, longs_within_5pct: r.fuel.long5, shorts_within_2pct: r.fuel.short2, shorts_within_5pct: r.fuel.short5 },
    liquidated_last_hour: r.liq1h,
    tested: { wave_rate_high: m.check.wave_rate_high, wave_rate_elevated: m.check.wave_rate_elevated, base_rate: m.check.base_rate, waves_caught_top5: m.check.waves_caught_top5 },
  };
}
