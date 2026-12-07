// World (prediCt) instructions identified from mainnet data (docs/world-onchain.md, "Operator instructions").
// No public IDL: discriminators and layouts were reverse-engineered and cross-checked against outcomes.

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("invalid base58");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const c of s) { if (c === "1") bytes.unshift(0); else break; }
  return Uint8Array.from(bytes);
}

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u64 = (b: Uint8Array, o: number) => Buffer.from(b.subarray(o, o + 8)).readBigUInt64LE(0);

export const DISC = {
  /** determine_outcome(u16 bps): accounts [operator, market, config, program]. 10000 = YES/Up, 0 = NO/Down. */
  determineOutcome: "1871166631956d52",
  /** post window prices: accounts [operator, market, config, program]; data: 32-byte feed id, window, optional open/close. */
  postPrices: "aab62bef614ee1ba",
  /** closes market accounts (11 accounts, followed by token CloseAccount calls). */
  closeMarket: "589af8ba300e7bf4",
} as const;

export type WorldIx =
  | { kind: "determine_outcome"; market: string; operator: string; outcomeBps: number }
  | { kind: "post_prices"; market: string; operator: string; feedId: string; windowStart: number; windowEnd: number; openRaw: string | null; closeRaw: string | null }
  | { kind: "close_market"; operator: string; accounts: string[] };

/** Parse one prediCt instruction (top-level or inner). Returns null for instructions we don't decode yet. */
export function parseWorldIx(data: string | undefined, accounts: string[] | undefined): WorldIx | null {
  if (!data || !accounts) return null;
  let d: Uint8Array;
  try { d = base58Decode(data); } catch { return null; }
  if (d.length < 8) return null;
  const disc = hex(d.subarray(0, 8));
  const r = d.subarray(8);

  if (disc === DISC.determineOutcome && r.length >= 2 && accounts.length >= 2) {
    return { kind: "determine_outcome", operator: accounts[0]!, market: accounts[1]!, outcomeBps: u16(r, 0) };
  }
  if (disc === DISC.postPrices && r.length >= 68 && accounts.length >= 2) {
    // layout: [0..2) header, [2..34) feed id (starts 0x0002, looks like a Chainlink Data Streams id),
    //         [34..42) window start ms, [42..50) window end ms, [50] Option<u64> open, [59] Option<u64> close
    const opt = (o: number) => (r.length >= o + 9 && r[o] === 1 ? u64(r, o + 1).toString() : null);
    return {
      kind: "post_prices", operator: accounts[0]!, market: accounts[1]!, feedId: hex(r.subarray(2, 34)),
      windowStart: Number(u64(r, 34)), windowEnd: Number(u64(r, 42)), openRaw: opt(50), closeRaw: opt(59),
    };
  }
  if (disc === DISC.closeMarket) return { kind: "close_market", operator: accounts[0]!, accounts };
  return null;
}
