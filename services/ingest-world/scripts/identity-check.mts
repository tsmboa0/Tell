// Usage: tsx --env-file=../../.env scripts/identity-check.mts < "address role" lines
import { readFileSync } from "node:fs";
const lines = readFileSync(0, "utf8").trim().split("\n").map((l) => l.split(" "));
const res = await fetch(`https://api.helius.xyz/v1/wallet/batch-identity?api-key=${process.env.HELIUS_API_KEY}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ addresses: lines.map((l) => l[0]) }) });
console.log("HTTP", res.status);
const arr = (await res.json()) as any[];
const role = new Map(lines.map((l) => [l[0], l[1]]));
let labelled = 0;
for (const r of Array.isArray(arr) ? arr : []) if (r.address && r.type !== "unknown") { labelled++; console.log(`${r.address.slice(0, 8)} our=${role.get(r.address)} helius=${r.type} | ${r.name} | ${r.category}`); }
console.log(`${labelled} of ${lines.length} labelled`);
if (!Array.isArray(arr)) console.log(JSON.stringify(arr).slice(0, 300));
