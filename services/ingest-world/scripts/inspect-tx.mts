// Usage: tsx --env-file=../../.env scripts/inspect-tx.mts <signature> [...]
// Prints balance changes per owner, signers, programs and the decoder's reading. Saves raw txs for fixtures.
import { writeFileSync, mkdirSync } from "node:fs";
import { decodeTransaction, GET_TRANSACTION_CONFIG } from "@tell/world-decoder";
const rpc = `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
const call = async (m: string, p: unknown[]) =>
  ((await (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) })).json()) as any).result;
const out: any[] = [];
for (const sig of process.argv.slice(2)) {
  const t = await call("getTransaction", [sig, GET_TRANSACTION_CONFIG]);
  out.push(t);
  const m = t.meta; const idx = new Map<number, any>();
  for (const b of m.preTokenBalances ?? []) idx.set(b.accountIndex, { pre: b });
  for (const b of m.postTokenBalances ?? []) idx.set(b.accountIndex, { ...idx.get(b.accountIndex), post: b });
  console.log(`\n${sig.slice(0, 16)} signers=${t.transaction.message.accountKeys.filter((k: any) => k.signer).map((k: any) => k.pubkey.slice(0, 8)).join(",")}`);
  console.log("  top programs:", t.transaction.message.instructions.map((i: any) => i.programId.slice(0, 8)).join(" "));
  for (const { pre, post } of idx.values()) {
    const b = post ?? pre; const d = BigInt(post?.uiTokenAmount.amount ?? "0") - BigInt(pre?.uiTokenAmount.amount ?? "0");
    if (d) console.log(`  ${String(b.owner).slice(0, 8)} ${b.mint.slice(0, 6)} (${b.programId.slice(0, 6)}) ${Number(d) / 10 ** b.uiTokenAmount.decimals}`);
  }
  const r = decodeTransaction(t);
  for (const f of r.fills) console.log(`  DECODED ${f.side} ${f.route} qty=${f.qty} gross=${f.cashGross} fees=${f.fees} price=${f.price} paidWith=${JSON.stringify(f.paidWith)} payer=${f.payer.slice(0, 8)}`);
  if (r.warnings.length) console.log("  warnings:", r.warnings);
}
mkdirSync("../../fixtures/golden-tx/raw", { recursive: true });
writeFileSync(`../../fixtures/golden-tx/raw/world-edge-${Date.now()}.json`, JSON.stringify(out));
