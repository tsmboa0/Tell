// Market anomaly detector (ml/anom): is this market behaving abnormally? Runs the trained Isolation Forest here, on the
// market's latest complete active hour measured against its previous 48 active hours (median and MAD, exactly as in
// training: ml/anom/train.py robust_z). Tested on held-out months: the top 1% of hours saw a 5c+ move within 6 hours
// about 3x as often as usual. It says "something is happening", not which way: there was no directional edge.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chRows } from "./db.js";

interface Tree { l: number[]; r: number[]; f: number[]; t: number[]; n: number[] }
interface Model {
  version: string; features: string[]; window: number; min_hist: number; clip: [number, number]; max_samples: number;
  cuts: { elevated: number; high: number };
  check: { base_rate: number; top5_p_big_move: number; top1_p_big_move: number; rule_top1_p_big_move: number };
  trees: Tree[];
}
const PATH = join(dirname(fileURLToPath(import.meta.url)), "../data/models/anom-v1-model.json");
let model: Model | null | undefined;
const load = () => (model === undefined ? (model = existsSync(PATH) ? (JSON.parse(readFileSync(PATH, "utf8")) as Model) : null) : model);

const EULER = 0.5772156649015329;
const c = (n: number) => (n <= 1 ? 0 : n === 2 ? 1 : 2 * (Math.log(n - 1) + EULER) - (2 * (n - 1)) / n);

/** sklearn IsolationForest: 2^(-mean path length / c(max_samples)); higher = more unusual. */
function score(m: Model, x: number[]): number {
  let sum = 0;
  for (const tr of m.trees) {
    let node = 0, depth = 0;
    while (tr.l[node] !== -1) { node = Math.fround(x[tr.f[node]!]!) <= tr.t[node]! ? tr.l[node]! : tr.r[node]!; depth++; }
    sum += depth + c(tr.n[node]!);
  }
  return Math.pow(2, -(sum / m.trees.length) / c(m.max_samples));
}

const median = (a: number[]) => { if (!a.length) return NaN; const s = [...a].sort((p, q) => p - q); const k = s.length >> 1; return s.length % 2 ? s[k]! : (s[k - 1]! + s[k]!) / 2; };

/** robust z of the last element, mirroring pandas: med_i over x[i-W..i-1], mad_i = median_k(|x[k-1] - med_k|), k in [i-W+1..i]. */
function lastZ(x: number[], W: number, minHist: number): { z: number; med: number } | null {
  const i = x.length - 1;
  const medAt = (k: number) => { const w = x.slice(Math.max(0, k - W), k); return w.length >= minHist ? median(w) : NaN; };
  const devs: number[] = [];
  for (let k = Math.max(1, i - W + 1); k <= i; k++) { const m = medAt(k); if (Number.isFinite(m)) devs.push(Math.abs(x[k - 1]! - m)); }
  const med = medAt(i);
  if (!Number.isFinite(med) || devs.length < minHist) return null;
  return { z: (x[i]! - med) / (1.4826 * median(devs) + 0.25), med };
}

export interface Anomaly {
  model: string; level: "high" | "elevated" | "normal"; score: number; hour: string;
  drivers: string[]; lean: "YES" | "NO" | null;
  tested: { p_big_move_high: number; p_big_move_elevated: number; base_rate: number };
}

/** Polymarket markets only (the model was trained on them). null when there isn't enough recent history to judge. */
export async function marketAnomaly(marketId: string): Promise<Anomaly | null> {
  const m = load();
  if (!m || !marketId.startsWith("pm:")) return null;
  const rows = await chRows<{ h: number; n: number; w: number; vol: number; yes_usd: number; mx: number; p0: number; p1: number }>(`
    SELECT toUnixTimestamp(toStartOfHour(block_time)) AS h, count() AS n, uniqExact(wallet) AS w, sum(notional_usd) AS vol,
           sumIf(notional_usd, (side = 'BUY' AND outcome_side = 'YES') OR (side = 'SELL' AND outcome_side = 'NO')) AS yes_usd,
           max(notional_usd) AS mx, argMin(implied_yes, block_time) AS p0, argMax(implied_yes, block_time) AS p1
    FROM poly_trades
    WHERE market_id = {id:String} AND block_time >= now() - INTERVAL 21 DAY AND block_time < toStartOfHour(now())
    GROUP BY h ORDER BY h`, { id: marketId });
  const hs = rows.map((r) => ({ ...r, n: Number(r.n), w: Number(r.w), vol: Number(r.vol), yes_usd: Number(r.yes_usd), mx: Number(r.mx), p0: Number(r.p0), p1: Number(r.p1) }))
    .filter((r) => r.p1 > 0 && r.p1 < 1);
  if (hs.length < m.min_hist + 2) return null;
  const last = hs[hs.length - 1]!;
  if (Date.now() / 1000 - last.h > 6 * 3600) return null;   // nothing traded in the last few hours: nothing to judge
  const series = {
    z_vol: hs.map((r) => Math.log10(r.vol + 1)), z_n: hs.map((r) => Math.log1p(r.n)), z_w: hs.map((r) => Math.log1p(r.w)),
    z_mx: hs.map((r) => Math.log10(r.mx + 1)), z_dp: hs.map((r) => Math.abs(r.p1 - r.p0)),
  };
  const zs: Record<string, { z: number; med: number }> = {};
  for (const [k, s] of Object.entries(series)) { const r = lastZ(s, m.window, m.min_hist); if (!r) return null; zs[k] = r; }
  const imb = (2 * last.yes_usd - last.vol) / Math.max(last.vol, 1);
  const clip = (v: number) => Math.min(m.clip[1], Math.max(m.clip[0], v));
  const feat: Record<string, number> = { z_vol: clip(zs.z_vol!.z), z_n: clip(zs.z_n!.z), z_w: clip(zs.z_w!.z), z_mx: clip(zs.z_mx!.z), abs_imb: Math.abs(imb), z_dp: clip(zs.z_dp!.z) };
  const s = score(m, m.features.map((f) => feat[f]!));
  const level = s >= m.cuts.high ? "high" : s >= m.cuts.elevated ? "elevated" : "normal";
  // what stands out, in plain words (only things well above the market's normal)
  const times = (logNow: number, logMed: number, base: "10" | "e") => (base === "10" ? 10 ** (logNow - logMed) : Math.exp(logNow - logMed));
  const drivers: Array<[number, string]> = [];
  const fmt = (x: number) => (x >= 10 ? Math.round(x).toString() : x.toFixed(1));
  if (feat.z_vol! > 2) drivers.push([feat.z_vol!, `${fmt(times(series.z_vol.at(-1)!, zs.z_vol!.med, "10"))}× its usual money in an hour`]);
  if (feat.z_mx! > 2) drivers.push([feat.z_mx!, `a single trade ${fmt(times(series.z_mx.at(-1)!, zs.z_mx!.med, "10"))}× its usual biggest`]);
  if (feat.z_w! > 2) drivers.push([feat.z_w!, `${fmt(times(series.z_w.at(-1)!, zs.z_w!.med, "e"))}× the usual number of wallets`]);
  if (feat.z_n! > 2) drivers.push([feat.z_n!, `${fmt(times(series.z_n.at(-1)!, zs.z_n!.med, "e"))}× the usual number of trades`]);
  if (feat.z_dp! > 2) drivers.push([feat.z_dp!, `the price moved ${Math.round(series.z_dp.at(-1)! * 100)}¢ in the hour`]);
  return {
    model: m.version, level, score: s, hour: new Date(last.h * 1000).toISOString(),
    drivers: drivers.sort((a, b) => b[0] - a[0]).slice(0, 2).map((d) => d[1]),
    lean: Math.abs(imb) >= 0.3 ? (imb > 0 ? "YES" : "NO") : null,
    tested: { p_big_move_high: m.check.top1_p_big_move, p_big_move_elevated: m.check.top5_p_big_move, base_rate: m.check.base_rate },
  };
}
