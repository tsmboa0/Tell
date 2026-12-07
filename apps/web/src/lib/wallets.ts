// Wallet discovery and sign-in by message (no transaction, no fees).
// - Solana: the Wallet Standard (Phantom, Solflare, Backpack, ...), using "standard:connect" + "solana:signMessage"
// - EVM (Polygon, for Polymarket users): EIP-6963 provider discovery (MetaMask, Rabby, ...) with window.ethereum fallback
import { getWallets } from "@wallet-standard/app";
import bs58 from "bs58";

export interface DetectedWallet { id: string; name: string; icon: string; chain: "solana" | "evm"; connect: () => Promise<{ address: string; sign: (msg: string) => Promise<string> }> }

type StdWallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
type Eip1193 = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };

function solanaWallets(): DetectedWallet[] {
  return getWallets().get()
    .filter((w: StdWallet) => w.chains.some((c) => c.startsWith("solana:")) && "standard:connect" in w.features && "solana:signMessage" in w.features)
    .map((w: StdWallet) => ({
      id: `sol:${w.name}`, name: w.name, icon: w.icon, chain: "solana" as const,
      connect: async () => {
        const res = await (w.features["standard:connect"] as { connect: () => Promise<{ accounts: Array<{ address: string; publicKey: Uint8Array }> }> }).connect();
        const account = res.accounts[0] ?? w.accounts[0];
        if (!account) throw new Error("No account was shared by the wallet.");
        return {
          address: account.address,
          sign: async (msg: string) => {
            const [out] = await (w.features["solana:signMessage"] as { signMessage: (...a: Array<{ account: unknown; message: Uint8Array }>) => Promise<Array<{ signature: Uint8Array }>> })
              .signMessage({ account, message: new TextEncoder().encode(msg) });
            return bs58.encode(out!.signature);
          },
        };
      },
    }));
}

const eip6963: Array<{ info: { uuid: string; name: string; icon: string; rdns: string }; provider: Eip1193 }> = [];
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (e) => {
    const d = (e as CustomEvent).detail; if (d && !eip6963.some((x) => x.info.uuid === d.info.uuid)) eip6963.push(d);
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

function evmConnect(provider: Eip1193) {
  return async () => {
    const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
    const address = accounts[0]; if (!address) throw new Error("No account was shared by the wallet.");
    return { address, sign: async (msg: string) => (await provider.request({ method: "personal_sign", params: [msg, address] })) as string };
  };
}

function evmWallets(): DetectedWallet[] {
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  const list: DetectedWallet[] = eip6963
    .filter((x) => !/phantom/i.test(x.info.name))   // Phantom's EVM side duplicates its Solana entry
    .map((x) => ({ id: `evm:${x.info.rdns}`, name: x.info.name, icon: x.info.icon, chain: "evm" as const, connect: evmConnect(x.provider) }));
  const eth = (window as unknown as { ethereum?: Eip1193 & { isMetaMask?: boolean } }).ethereum;
  if (!list.length && eth) list.push({ id: "evm:injected", name: eth.isMetaMask ? "MetaMask" : "Browser wallet", icon: "", chain: "evm", connect: evmConnect(eth) });
  return list;
}

const POPULAR = ["phantom", "solflare", "backpack", "metamask", "okx", "coinbase", "jupiter", "rabby", "trust"];
const rank = (name: string) => { const i = POPULAR.findIndex((p) => name.toLowerCase().includes(p)); return i < 0 ? 99 : i; };

/**
 * One entry per wallet. Multi-chain wallets announce themselves once per chain; we keep Solana (Tell is Solana-first),
 * except MetaMask, whose users are mostly on EVM (Polymarket on Polygon). Popular wallets first, then A-Z.
 */
export function detectWallets(): DetectedWallet[] {
  const byName = new Map<string, DetectedWallet>();
  for (const w of [...solanaWallets(), ...evmWallets()]) {
    const key = w.name.toLowerCase().replace(/\s*wallet$/, "").trim();
    const prev = byName.get(key);
    const preferEvm = key.includes("metamask");
    if (!prev || (preferEvm ? w.chain === "evm" && prev.chain !== "evm" : w.chain === "solana" && prev.chain !== "solana")) byName.set(key, w);
  }
  return [...byName.values()].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

/** Subscribe to wallets registering late (extensions inject after page load). */
export function onWalletsChange(cb: () => void): () => void {
  const off = getWallets().on("register", cb);
  const h = () => cb(); window.addEventListener("eip6963:announceProvider", h);
  return () => { off(); window.removeEventListener("eip6963:announceProvider", h); };
}
