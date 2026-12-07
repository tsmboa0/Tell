import { describe, expect, it } from "vitest";
import { leanYes, percentiles, scoreAll, shrink } from "../src/skill.js";

describe("skill", () => {
  it("shrinks small samples toward zero", () => {
    expect(shrink(0.5, 1, 30)).toBeCloseTo(0.5 / 31, 6);   // one lucky hit barely counts
    expect(shrink(0.1, 300, 30)).toBeCloseTo(0.0909, 3);    // a long record mostly stands
  });

  it("ranks a long modest record above one lucky long shot", () => {
    const s = scoreAll([
      { wallet: "lucky", category: "event", n_markets: 1, n_trades: 1, volume: 40, pnl: 960, edge: 0.96, brier: 0.9 },
      { wallet: "steady", category: "event", n_markets: 120, n_trades: 400, volume: 5000, pnl: 600, edge: 0.12, brier: 0.2 },
      ...Array.from({ length: 10 }, (_, i) => ({ wallet: `w${i}`, category: "event", n_markets: 10, n_trades: 10, volume: 100, pnl: 0, edge: 0, brier: 0.25 })),
    ]);
    const by = Object.fromEntries(s.map((x) => [x.wallet, x]));
    expect(by.steady!.skill).toBeGreaterThan(by.lucky!.skill);
    expect(by.lucky!.skill_pct).toBeNull();          // too few markets for a percentile
    expect(by.steady!.skill_pct).toBe(1);
  });

  it("computes percentiles", () => {
    expect(percentiles([3, 1, 2])).toEqual([1, 0, 0.5]);
  });

  it("computes skill-weighted lean", () => {
    const skill = (w: string) => ({ a: 0.2, b: 0.1, c: 0 }[w] ?? 0);
    expect(leanYes([{ wallet: "a", side: "YES", qty: 100 }, { wallet: "b", side: "NO", qty: 100 }], skill)).toBeCloseTo(2 / 3, 6);
    expect(leanYes([{ wallet: "c", side: "YES", qty: 100 }], skill)).toBeNull(); // unskilled wallets don't count
  });
});
