// In-browser verification of a signal against Solana (PLAN.md §16.2). Uses nothing from our server except the data
// being checked: recompute sha256(canonical payload) -> walk the Merkle proof -> fetch the memo transaction from a
// public Solana RPC and check the root is in it.

export const canonical = (o: unknown): string =>
  Array.isArray(o) ? `[${o.map(canonical).join(",")}]`
  : o && typeof o === "object" ? `{${Object.keys(o as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((o as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(o);

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));
const sha = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource));

function cmp(a: Uint8Array, b: Uint8Array) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!; return 0; }

async function parent(a: Uint8Array, b: Uint8Array) {
  const [x, y] = cmp(a, b) <= 0 ? [a, b] : [b, a];
  const c = new Uint8Array(64); c.set(x, 0); c.set(y, 32);
  return sha(c);
}

export interface VerifyStep { label: string; ok: boolean | null; detail: string }

const RPC: Record<string, string> = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com", mainnet: "https://api.mainnet-beta.solana.com" };

export async function verifySignal(input: {
  payload: Record<string, unknown> | null; payload_hash: string; proof: string[]; merkle_root: string; batch_id: number; n_leaves: number; tx_signature: string; cluster: string;
}, onStep: (steps: VerifyStep[]) => void): Promise<boolean> {
  const steps: VerifyStep[] = [];
  const push = (s: VerifyStep) => { steps.push(s); onStep([...steps]); };

  // 1. payload -> hash
  if (input.payload) {
    const h = hex(await sha(new TextEncoder().encode(canonical(input.payload))));
    push({ label: "Payload hashes to the committed leaf", ok: h === input.payload_hash, detail: `sha256 = ${h.slice(0, 16)}…` });
  } else {
    push({ label: "Payload hashes to the committed leaf", ok: null, detail: "payload not stored for this older signal; starting from its hash" });
  }
  // 2. leaf -> root
  let acc = unhex(input.payload_hash);
  for (const sib of input.proof) acc = await parent(acc, unhex(sib));
  const root = hex(acc);
  push({ label: `Merkle proof (${input.proof.length} steps) rebuilds the batch root`, ok: root === input.merkle_root, detail: `root = ${root.slice(0, 16)}…` });
  // 3. root -> chain
  const memo = `tell:v1:batch:${input.batch_id}:root:${root}:n:${input.n_leaves}`;
  try {
    const r = await fetch(RPC[input.cluster] ?? RPC.devnet!, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [input.tx_signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }] }),
    });
    const j = await r.json();
    const logs: string[] = j?.result?.meta?.logMessages ?? [];
    const found = logs.some((l) => l.includes(memo));
    const when = j?.result?.blockTime ? new Date(j.result.blockTime * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "unknown time";
    push({ label: `Root is in the Solana ${input.cluster} memo transaction`, ok: found, detail: found ? `slot ${j.result.slot}, ${when}` : j?.result ? "memo does not match" : "transaction not found on this RPC" });
    return steps.every((s) => s.ok !== false) && found;
  } catch (e) {
    push({ label: `Root is in the Solana ${input.cluster} memo transaction`, ok: false, detail: `could not reach Solana RPC (${(e as Error).message})` });
    return false;
  }
}
