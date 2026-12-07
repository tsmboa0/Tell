// Usage: tsx --env-file=../../.env scripts/probe-funding.mts <wallet> [...]
// Shows each wallet's earliest transactions and every inbound token/SOL movement in them.
const rpc = `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
let credits = 0;
const call = async (m: string, p: unknown[]) => { credits++;
  return ((await (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) })).json()) as any).result; };
const short = (s: string) => s.slice(0, 8);
for (const w of process.argv.slice(2)) {
  const sigs: any[] = await call("getSignaturesForAddress", [w, { limit: 1000 }]);
  const oldest = sigs.slice(-4).reverse();
  console.log(`\nwallet ${short(w)} txs=${sigs.length}${sigs.length === 1000 ? "+" : ""} first=${oldest[0] ? new Date(oldest[0].blockTime * 1000).toISOString().slice(0, 16) : "-"}`);
  for (const s of oldest) {
    const t = await call("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }]);
    if (!t) continue;
    const keys = t.transaction.message.accountKeys.map((k: any) => k.pubkey);
    const progs = [...new Set(t.transaction.message.instructions.map((i: any) => i.programId.slice(0, 6)))].join(",");
    const sol = keys.indexOf(w) >= 0 ? (t.meta.postBalances[keys.indexOf(w)] - t.meta.preBalances[keys.indexOf(w)]) / 1e9 : 0;
    const idx = new Map<number, any>();
    for (const b of t.meta.preTokenBalances ?? []) idx.set(b.accountIndex, { pre: b });
    for (const b of t.meta.postTokenBalances ?? []) idx.set(b.accountIndex, { ...idx.get(b.accountIndex), post: b });
    const moves: string[] = [];
    for (const { pre, post } of idx.values()) {
      const b = post ?? pre; const d = Number(BigInt(post?.uiTokenAmount.amount ?? "0") - BigInt(pre?.uiTokenAmount.amount ?? "0")) / 10 ** b.uiTokenAmount.decimals;
      if (d) moves.push(`${short(b.owner ?? "?")}:${b.mint.slice(0, 5)}:${d.toFixed(2)}`);
    }
    const signer = t.transaction.message.accountKeys.find((k: any) => k.signer)?.pubkey ?? "";
    console.log(`  ${new Date(t.blockTime * 1000).toISOString().slice(5, 16)} signer=${short(signer)}${signer === w ? "(self)" : ""} progs=${progs} sol=${sol.toFixed(4)} | ${moves.join(" ")}`);
  }
}
console.log(`\ncredits ≈ ${credits}`);
