// Test run of the Polymarket intel inputs on the first N wallet chunks (POLY_CHUNK_LIMIT), with timing.
import { openCtx } from "../src/jobs.js";
import { buildPolyInputs, computePolyLean, computePolySkill } from "../src/poly.js";
const ctx = openCtx();
const t0 = Date.now();
const r = await buildPolyInputs(ctx);
console.log("inputs:", r, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (process.argv.includes("--full")) { console.log("skill:", await computePolySkill(ctx)); console.log("lean rows:", (await computePolyLean(ctx)).length); }
await ctx.ch.close(); await ctx.pg.end();
