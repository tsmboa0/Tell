import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { decodeTransaction } from "../src/index.js";
import type { RpcTransaction } from "../src/index.js";

const fixture = fileURLToPath(new URL("../../../fixtures/golden-tx/raw/world-sample-2026-12-06.json", import.meta.url));
const txs = JSON.parse(readFileSync(fixture, "utf8")) as RpcTransaction[];
const bySig = (prefix: string) => {
  const t = txs.find((x) => x.transaction.signatures[0]!.startsWith(prefix));
  if (!t) throw new Error(`fixture ${prefix} not found`);
  return decodeTransaction(t);
};
const num = (s: string) => Number(s);

describe("world decoder: hand-checked trades (docs/world-onchain.md)", () => {
  it("mint route buy: eYm9pL3h, 3.6718 BTC Up at 0.25", () => {
    const r = bySig("eYm9pL3h");
    expect(r.kind).toBe("trade");
    expect(r.fills).toHaveLength(1);
    const f = r.fills[0]!;
    expect(f.side).toBe("BUY");
    expect(f.route).toBe("mint");
    expect(f.makerProgram).toBe("mint-maker");
    expect(num(f.qty)).toBeCloseTo(3.6718, 3);
    expect(num(f.cashGross)).toBeCloseTo(1.0005, 3);
    expect(num(f.fees)).toBeCloseTo(0.0825, 3);
    expect(num(f.price)).toBeCloseTo(0.25, 3);
    expect(num(f.effectivePrice)).toBeCloseTo(0.2725, 3);
    expect(f.oppositeMint).not.toBeNull();
    expect(f.payer).not.toBe(f.taker);
    expect(r.links).toHaveLength(1);
  });

  it("mint route buy: 3tb6zuXz, 189.8424 at 0.119", () => {
    const f = bySig("3tb6zuXz").fills[0]!;
    expect(f.route).toBe("mint");
    expect(num(f.qty)).toBeCloseTo(189.8424, 3);
    expect(num(f.fees)).toBeCloseTo(2.424, 2);
    expect(num(f.price)).toBeCloseTo(0.119, 3);
  });

  it("inventory route buy from JanusFI: 4e7FMTxp, 2.2179 at 0.4209", () => {
    const f = bySig("4e7FMTxp").fills[0]!;
    expect(f.route).toBe("inventory");
    expect(f.makerProgram).toBe("janus");
    expect(num(f.qty)).toBeCloseTo(2.2179, 3);
    expect(num(f.fees)).toBeCloseTo(0.0669, 3);
    expect(num(f.price)).toBeCloseTo(0.4209, 3);
    expect(num(f.effectivePrice)).toBeCloseTo(0.4511, 3);
  });
});

describe("world decoder: whole sample", () => {
  const results = txs.map(decodeTransaction);

  it("decodes every sampled transaction without throwing", () => {
    expect(results).toHaveLength(txs.length);
  });

  it("prices every trade between 0 and 1 and balances complete sets", () => {
    for (const r of results) for (const f of r.fills) {
      expect(num(f.price)).toBeGreaterThan(0);
      expect(num(f.price)).toBeLessThan(1);
      if (f.side === "BUY") expect(num(f.effectivePrice)).toBeGreaterThanOrEqual(num(f.price) - 1e-9);
      else expect(num(f.effectivePrice)).toBeLessThanOrEqual(num(f.price) + 1e-9);
    }
  });

  it("summary", () => {
    const kinds: Record<string, number> = {};
    const routes: Record<string, number> = {};
    for (const r of results) {
      kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
      for (const f of r.fills) routes[f.route] = (routes[f.route] ?? 0) + 1;
    }
    const warnings = results.flatMap((r) => r.warnings.map((w) => `${r.signature.slice(0, 8)}: ${w}`));
    console.log("kinds", kinds, "routes", routes, "warnings", warnings.length, warnings.slice(0, 8));
    expect(routes.unknown ?? 0).toBe(0);
  });
});

describe("world decoder: sells and hybrid (hand-checked)", () => {
  it("inventory sell to the mint-maker: 5NkGMSDf, 10.9287 at 0.531, proceeds to a non-signer destination", () => {
    const f = bySig("5NkGMSDf").fills[0]!;
    expect(f.side).toBe("SELL");
    expect(f.route).toBe("inventory");
    expect(num(f.qty)).toBeCloseTo(10.928722, 5);
    expect(num(f.cashGross)).toBeCloseTo(5.50394, 5);
    expect(num(f.fees)).toBeCloseTo(0.299382, 5);
    expect(num(f.price)).toBeCloseTo(0.531, 3);
    expect(f.payer.startsWith("TtZPS6")).toBe(true);
  });

  it("merge sell: 49d5s5dh, 5.0167 at 0.966", () => {
    const f = bySig("49d5s5dh").fills[0]!;
    expect(f.route).toBe("merge");
    expect(num(f.cashGross)).toBeCloseTo(4.82802, 5);
    expect(num(f.fees)).toBeCloseTo(0.01812, 5);
    expect(num(f.price)).toBeCloseTo(0.9660, 3);
  });

  it("hybrid buy from the tri-maker: 2wLt6th2, 16.3037 at 0.990", () => {
    const f = bySig("2wLt6th2").fills[0]!;
    expect(f.route).toBe("hybrid");
    expect(f.makerProgram).toBe("tri-maker");
    expect(num(f.mintedQty)).toBeCloseTo(12.694588, 5);
    expect(num(f.inventoryQty)).toBeCloseTo(3.609101, 5);
    expect(num(f.fees)).toBeCloseTo(0.017872, 5);
    expect(num(f.price)).toBeCloseTo(0.98995, 4);
  });

  it("buy paid in SOL via an AMM pool: 3evkLcrv", () => {
    const f = bySig("3evkLcrv").fills[0]!;
    expect(f.swapSource).not.toBeNull();
    expect(num(f.cashGross)).toBeCloseTo(1.139876, 5);
    expect(num(f.price)).toBeCloseTo(0.22, 2);
  });
});

describe("world decoder: operator instructions", () => {
  const results = txs.map(decodeTransaction);
  const ev = results.flatMap((r) => r.events);

  it("decodes determine_outcome with 0 / 10000", () => {
    const outs = ev.filter((e) => e.kind === "determine_outcome");
    expect(outs.length).toBeGreaterThan(0);
    for (const e of outs) expect([0, 10000]).toContain(e.outcomeBps);
  });

  it("posted prices agree with the outcome (close >= open -> 10000)", () => {
    const prices = new Map(ev.filter((e) => e.kind === "post_prices" && e.closeRaw).map((e) => [e.marketAccount, e]));
    let checked = 0;
    for (const o of ev.filter((e) => e.kind === "determine_outcome")) {
      const p = prices.get(o.marketAccount);
      if (!p) continue;
      const up = BigInt(p.closeRaw!) >= BigInt(p.openRaw!);
      expect(o.outcomeBps).toBe(up ? 10000 : 0);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(3);
  });
});

describe("world decoder: paid in USDC/USDT via a stablecoin pool (hand-checked)", () => {
  const stable = JSON.parse(readFileSync(fileURLToPath(new URL("../../../fixtures/golden-tx/raw/world-stablecoin-payments-2026-12-06.json", import.meta.url)), "utf8")) as RpcTransaction[];
  const get = (p: string) => decodeTransaction(stable.find((t) => t.transaction.signatures[0]!.startsWith(p))!).fills[0]!;

  it("USDC through a pool, inventory from the mint-maker: 5GdqPC6r", () => {
    const f = get("5GdqPC6r");
    expect(num(f.cashGross)).toBeCloseTo(1.000667, 6);
    expect(num(f.fees)).toBeCloseTo(0.053465, 6);
    expect(num(f.price)).toBeCloseTo(0.947202 / 2.147428, 5);
    expect(f.paidWith?.mint.startsWith("EPjFWd")).toBe(true);
  });

  it("USDC, inventory from the tri-maker: 4RLuedAy", () => {
    const f = get("4RLuedAy");
    expect(num(f.cashGross)).toBeCloseTo(0.499794, 6);
    expect(num(f.price)).toBeCloseTo(0.467634 / 1.126828, 5);
  });

  it("USDT, minted with the tri-maker: 29bS5E1c, maker and user prices sum to $1", () => {
    const f = get("29bS5E1c");
    expect(f.route).toBe("mint");
    expect(num(f.cashGross)).toBeCloseTo(6.00247, 5);
    expect(num(f.fees)).toBeCloseTo(0.458706, 5);
    const userPrice = num(f.price), makerPrice = 12.61615 / 18.159914;
    expect(userPrice + makerPrice).toBeCloseTo(1, 4);
    expect(f.paidWith?.mint.startsWith("Es9vMF")).toBe(true);
    expect(f.payer.startsWith("Dn2sp7f2")).toBe(true);
  });
});

describe("world decoder: sell edge cases (hand-checked)", () => {
  const edge = JSON.parse(readFileSync(fileURLToPath(new URL("../../../fixtures/golden-tx/raw/world-sell-edge-cases-2026-12-06.json", import.meta.url)), "utf8")) as RpcTransaction[];
  const get = (p: string) => decodeTransaction(edge.find((t) => t.transaction.signatures[0]!.startsWith(p))!);

  it("merge sell paid straight to the seller (who also gave up tokens): 479DBw44", () => {
    const f = get("479DBw44").fills[0]!;
    expect(f.route).toBe("merge");
    expect(f.payer.startsWith("GJsPEgv1")).toBe(true);
    expect(num(f.cashGross)).toBeCloseTo(156.789772, 5);
    expect(num(f.fees)).toBeCloseTo(6.238694, 5);
    expect(num(f.price)).toBeCloseTo(0.65211, 4);
  });

  it("redemption routed through DFlow is an event, not a trade: 2JfhzJnS", () => {
    const r = get("2JfhzJnS");
    expect(r.fills).toHaveLength(0);
    expect(r.kind).toBe("redeem");
    expect(r.events[0]!.kind).toBe("redeem");
    expect(num(r.events[0]!.amount)).toBeCloseTo(21.559972, 5);
  });
});

describe("world decoder: several makers fill one order (hand-checked)", () => {
  const mm = JSON.parse(readFileSync(fileURLToPath(new URL("../../../fixtures/golden-tx/raw/world-multi-maker-2026-12-06.json", import.meta.url)), "utf8")) as RpcTransaction[];
  const get = (p: string) => decodeTransaction(mm.find((t) => t.transaction.signatures[0]!.startsWith(p))!);

  it("hybrid with two makers: 4dtyBYMk", () => {
    const r = get("4dtyBYMk"); const f = r.fills[0]!;
    expect(r.warnings).toHaveLength(0);
    expect(f.route).toBe("hybrid");
    expect(num(f.mintedQty) + num(f.inventoryQty)).toBeCloseTo(num(f.qty), 5);
    expect(num(f.fees)).toBeCloseTo(15.865445, 5);
    expect(num(f.price)).toBeCloseTo((150.077076 - 15.865445) / 3673.325121, 6);
  });

  it("hybrid with inventory from two makers: 4VR5j4Su", () => {
    const f = get("4VR5j4Su").fills[0]!;
    expect(num(f.inventoryQty)).toBeCloseTo(361.986551 + 91.62677, 5);
    expect(num(f.fees)).toBeCloseTo(9.238965, 5);
  });

  it("mint split across two makers, paid in SOL: 3t8XXViG", () => {
    const f = get("3t8XXViG").fills[0]!;
    expect(f.route).toBe("mint");
    expect(num(f.cashGross)).toBeCloseTo(199.845587, 5);
    expect(num(f.fees)).toBeCloseTo(20.338016, 5);
    // user price + the two makers' combined price = $1 per pair
    const makers = (1178.040609 + 1234.671489) / 2592.219669;
    expect(num(f.price) + makers).toBeCloseTo(1, 4);
  });
});
