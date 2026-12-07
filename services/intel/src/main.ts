// Intel loop: positions -> skill -> lean, every few minutes.
//   once: run all jobs once and exit      loop: run forever (INTEL_INTERVAL_MS, default 5 min)
import { buildEntitiesJob, computeLean, computeSkill, openCtx, rebuildPositions, type LeanRow } from "./jobs.js";
import { buildPolyInputs, computePolyLean, computePolySkill } from "./poly.js";

const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);

// Polymarket positions + skill are heavy (~70M trades): rebuilt every POLY_INTEL_EVERY_MS (default 6h); its lean rows
// are kept between rebuilds and written with World's every loop.
let polyLean: LeanRow[] = []; let polyAt = 0;
const POLY_EVERY = Number(process.env.POLY_INTEL_EVERY_MS || 6 * 3600_000);

async function runPoly(ctx: ReturnType<typeof openCtx>) {
  if (process.env.POLY_INTEL === "0" || Date.now() - polyAt < POLY_EVERY) return;
  polyAt = Date.now();
  try {
    await buildPolyInputs(ctx);
    const s = await computePolySkill(ctx);
    polyLean = await computePolyLean(ctx);
    log(`poly intel: ${s.wallets.toLocaleString()} wallets scored (${s.scored.toLocaleString()} with a percentile), lean on ${polyLean.length} open markets`);
  } catch (e) { log(`poly intel failed: ${(e as Error).message}`); polyAt = Date.now() - POLY_EVERY + 1800_000; }   // retry in 30 min
}

async function runAll(ctx: ReturnType<typeof openCtx>) {
  const t0 = Date.now();
  const positions = await rebuildPositions(ctx);
  const skill = await computeSkill(ctx);
  await runPoly(ctx);
  const lean = await computeLean(ctx, 0.9, polyLean);
  const ents = await buildEntitiesJob(ctx);
  log(`intel: ${positions.toLocaleString()} positions, ${skill.wallets.toLocaleString()} wallets scored (${skill.scored.toLocaleString()} with a percentile), lean on ${lean} open markets, ${ents.entities} owner clusters (${ents.wallets} wallets, ${ents.review} for review), ${ents.families} families, ${ents.coTrade} co-trading pairs, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

async function main() {
  const mode = process.argv[2] ?? "once";
  const ctx = openCtx();
  if (mode === "once") { await runAll(ctx); await ctx.ch.close(); await ctx.pg.end(); return; }
  const every = Number(process.env.INTEL_INTERVAL_MS || 300_000);
  for (;;) {
    try { await runAll(ctx); } catch (e) { log(`intel failed: ${(e as Error).message}`); }
    await new Promise((r) => setTimeout(r, every));
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
