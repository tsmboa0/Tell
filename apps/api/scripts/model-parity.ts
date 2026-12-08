// Checks the TypeScript model runners against scikit-learn's own outputs:
//  1. Isolation Forest scoring (the algorithm port) on a reference forest fit by sklearn (ml: iso-parity.json)
//  2. the cascade model's trees on the last training row of each market (cascade-v1-parity.json)
// Usage: npx tsx apps/api/scripts/model-parity.ts <iso-parity.json> <cascade-v1-parity.json>
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { predictCascade } from "../src/cascade.js";

const [isoPath, casPath] = process.argv.slice(2);
const EULER = 0.5772156649015329;
const c = (n: number) => (n <= 1 ? 0 : n === 2 ? 1 : 2 * (Math.log(n - 1) + EULER) - (2 * (n - 1)) / n);
const iso = JSON.parse(readFileSync(isoPath!, "utf8"));
let worst = 0;
iso.q.forEach((x: number[], k: number) => {
  let sum = 0;
  for (const tr of iso.trees) { let node = 0, d = 0; while (tr.l[node] !== -1) { node = Math.fround(x[tr.f[node]]!) <= tr.t[node] ? tr.l[node] : tr.r[node]; d++; } sum += d + c(tr.n[node]); }
  const s = Math.pow(2, -(sum / iso.trees.length) / c(iso.max_samples));
  worst = Math.max(worst, Math.abs(s - iso.s[k]));
});
console.log(`isolation forest: max |ts - sklearn| = ${worst.toExponential(2)} over ${iso.q.length} points`);
const model = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../data/models/cascade-v1-model.json"), "utf8"));
const rows = JSON.parse(readFileSync(casPath!, "utf8")) as Array<{ market: string; x: Array<number | null>; p: number }>;
let w2 = 0;
for (const r of rows) w2 = Math.max(w2, Math.abs(predictCascade(model, r.x) - r.p));
console.log(`cascade trees: max |ts - sklearn| = ${w2.toExponential(2)} over ${rows.length} markets`);
