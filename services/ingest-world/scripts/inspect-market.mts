// Usage: tsx --env-file=../../.env scripts/inspect-market.mts <market account> [...]
import { decodeTransaction, GET_TRANSACTION_CONFIG } from "@tell/world-decoder";
const rpc = `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
const call = async (m: string, p: unknown[]) =>
  ((await (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) })).json()) as any).result;
for (const acct of process.argv.slice(2)) {
  const info = await call("getAccountInfo", [acct, { encoding: "base64" }]);
  const sigs: any[] = await call("getSignaturesForAddress", [acct, { limit: 50 }]);
  const t0 = (s: any) => new Date(s.blockTime * 1000).toISOString().slice(0, 16);
  console.log(`\nmarket ${acct.slice(0, 10)} exists=${!!info?.value} bytes=${info?.value ? Buffer.from(info.value.data[0], "base64").length : 0} txs=${sigs.length} first=${sigs.length ? t0(sigs[sigs.length - 1]) : "-"} last=${sigs.length ? t0(sigs[0]) : "-"}`);
  for (const s of sigs.slice(-4)) {
    const t = await call("getTransaction", [s.signature, GET_TRANSACTION_CONFIG]);
    if (!t) continue;
    const r = decodeTransaction(t);
    console.log(`   ${t0(s)} ${r.kind} mints=${r.mintsSeen.length} events=${r.events.map((e) => e.kind).join(",")}`);
  }
}
