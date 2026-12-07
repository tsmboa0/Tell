import { describe, expect, it } from "vitest";
import { buildClusters, buildFamilies, entityId, familyId, REVIEW_SIZE } from "../src/entities.js";

describe("families", () => {
  it("a personal wallet that seeded many wallets is a family, however many (no cap)", () => {
    const funding = Array.from({ length: 300 }, (_, i) => ({ wallet: `burner${i}`, funder: "boss", at: 1_800_000_000 + i * 600 }));
    const fams = buildFamilies(funding, new Set());
    expect(fams).toHaveLength(1);
    expect(fams[0]!.id).toBe(familyId("boss"));
    expect(fams[0]!.stats.seeded).toBe(300);
    expect(fams[0]!.members).toContain("boss");
  });

  it("exchanges and other services never form a family", () => {
    const funding = Array.from({ length: 50 }, (_, i) => ({ wallet: `user${i}`, funder: "binance", at: 1 }));
    expect(buildFamilies(funding, new Set(["binance"]))).toHaveLength(0);
  });

  it("two seeded wallets are not a family", () => {
    expect(buildFamilies([{ wallet: "a", funder: "f", at: 1 }, { wallet: "b", funder: "f", at: 2 }], new Set())).toHaveLength(0);
  });
});

describe("same-owner clusters", () => {
  it("joins payer/position pairs, small personal funding and co-trading, transitively", () => {
    const c = buildClusters([
      { a: "payer1", b: "pos1", kind: "co_signer", weight: 0.99 },
      { a: "pos1", b: "main", kind: "funded_by", weight: 0.85 },        // main seeded only this wallet: ownership
      { a: "pos1", b: "pos2", kind: "co_trade", weight: 0.85 },
      { a: "x", b: "y", kind: "funded_by", weight: 0.6 },               // weak: ignored
    ], new Set(), new Set());
    expect(c).toHaveLength(1);
    expect(c[0]!.members.sort()).toEqual(["main", "payer1", "pos1", "pos2"]);
  });

  it("family funding alone does not merge owners", () => {
    const c = buildClusters([
      { a: "b1", b: "boss", kind: "funded_by", weight: 0.85 },
      { a: "b2", b: "boss", kind: "funded_by", weight: 0.85 },
    ], new Set(), new Set(["boss"]));
    expect(c).toHaveLength(0);
  });

  it("never joins through services", () => {
    const c = buildClusters([
      { a: "w1", b: "pool", kind: "co_signer", weight: 0.99 },
      { a: "w2", b: "pool", kind: "co_signer", weight: 0.99 },
    ], new Set(["pool"]), new Set());
    expect(c).toHaveLength(0);
  });

  it("flags very large clusters for review instead of dropping them", () => {
    const links = Array.from({ length: REVIEW_SIZE + 5 }, (_, i) => ({ a: `w${i}`, b: `w${i + 1}`, kind: "co_trade", weight: 0.85 }));
    const c = buildClusters(links, new Set(), new Set());
    expect(c).toHaveLength(1);
    expect(c[0]!.kind).toBe("review");
  });

  it("keeps stable ids", () => { expect(entityId(["b", "a"])).toBe(entityId(["a", "b"])); });
});
