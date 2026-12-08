// Recomputes the cascade model's features from ClickHouse at the exact step of the training data's last row for a few
// markets, and compares them with the values training used (cascade-v1-parity.json). Run on the server.
// Usage: npx tsx --env-file=.env apps/api/scripts/cascade-feature-parity.ts ~/tell/ml/cascade/results/cascade-v1-parity.json
import { readFileSync } from "node:fs";
import { cascadeFeatures } from "../src/cascade.js";

const model = JSON.parse(readFileSync(new URL("../data/models/cascade-v1-model.json", import.meta.url), "utf8"));
const rows = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Array<{ market: string; b: number; x: Array<number | null> }>;
for (const r of rows.filter((x) => ["SOL-PERP", "BTC-PERP", "ETH-PERP", "HYPE-PERP", "ZEC-PERP"].includes(x.market))) {
  const f = await cascadeFeatures(r.market, r.b + 900);
  if (!f) { console.log(r.market, "no features"); continue; }
  const diffs = model.features.map((k: string, i: number) => {
    const a = f.f[k], b = r.x[i];
    const both = a != null && Number.isFinite(a) && b != null;
    return [k, both ? Math.abs((a as number) - (b as number)) : (a == null || !Number.isFinite(a)) === (b == null) ? 0 : Infinity] as const;
  }).filter(([, d]: readonly [string, number]) => d > 1e-6);
  console.log(r.market, diffs.length ? diffs.map(([k, d]: readonly [string, number]) => `${k}:${d.toExponential(1)}`).join(" ") : "all features match");
}
process.exit(0);
