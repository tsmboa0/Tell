// End-to-end check of wallet sign-in against a running server: Solana (ed25519) and EVM (personal_sign) keys sign the
// server's challenge; the session cookie must then return the user from /auth/me, and a reused message must fail.
//   tsx scripts/auth-smoke.ts https://host/tell
import bs58 from "bs58";
import nacl from "tweetnacl";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";

const base = (process.argv[2] ?? "http://127.0.0.1:8790/tell") + "/api/auth";
const call = async (path: string, body?: unknown, cookie?: string) => {
  const r = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() as any, cookie: r.headers.get("set-cookie")?.split(";")[0] };
};

const sol = nacl.sign.keyPair(); const solAddr = bs58.encode(sol.publicKey);
let n = await call("/nonce", { address: solAddr, chain: "solana" });
const solSig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(n.json.message), sol.secretKey));
const s1 = await call("/wallet", { address: solAddr, chain: "solana", message: n.json.message, signature: solSig });
console.log("solana sign-in:", s1.status, s1.json.user?.identities, "cookie:", !!s1.cookie);
const me = await call("/me", undefined, s1.cookie);
console.log("me via cookie:", me.json.user?.id === s1.json.user?.id ? "ok" : "MISMATCH");
const replay = await call("/wallet", { address: solAddr, chain: "solana", message: n.json.message, signature: solSig });
console.log("replayed message rejected:", replay.status, replay.json.error);
const bad = await call("/nonce", { address: solAddr, chain: "solana" });
const forged = await call("/wallet", { address: solAddr, chain: "solana", message: bad.json.message, signature: bs58.encode(nacl.sign.detached(new TextEncoder().encode(bad.json.message), nacl.sign.keyPair().secretKey)) });
console.log("wrong key rejected:", forged.status, forged.json.error);

// link an EVM wallet to the same account (signed in with the Solana session cookie)
const evm = privateKeyToAccount(generatePrivateKey());
n = await call("/nonce", { address: evm.address, chain: "evm" });
const evmSig = await evm.signMessage({ message: n.json.message });
const l = await call("/wallet", { address: evm.address, chain: "evm", message: n.json.message, signature: evmSig }, s1.cookie);
console.log("evm linked to same user:", l.json.user?.id === s1.json.user?.id, l.json.user?.identities?.map((i: any) => i.kind));
const g = await call("/google", { access_token: "x" });
console.log("google without client id:", g.status, g.json.error);
const out = await call("/logout", {}, s1.cookie);
const after = await call("/me", undefined, s1.cookie);
console.log("after logout:", out.status, after.json.user);
