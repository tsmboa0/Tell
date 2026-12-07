import { describe, expect, it } from "vitest";
import { freshVerdict, isFreshLargeBet, isUnusualFlow, outcomeText, scoreTrade, sentence, type TradeFeatures } from "../src/score.js";

const base: TradeFeatures = {
  venue: "polymarket", tradeId: "t1", marketId: "pm:0x1", category: "awards", question: "Will Anora win Best Picture?",
  wallet: "0xabc", direction: "YES", outcomeLabel: "Yes", price: 0.09, usd: 4797, firedAt: 1_800_000_000,
  marketP90Usd: 400, walletAgeHours: 2, hoursToEnd: 70,
};

describe("scoreTrade", () => {
  it("scores the textbook tell high", () => {
    const s = scoreTrade(base);
    expect(s.score).toBeGreaterThanOrEqual(55);           // 85 is the max while news is off
    expect(scoreTrade({ ...base, fundingSkillPct: 0.95, fundedMinutesBefore: 120 }).score).toBeGreaterThanOrEqual(80);
    expect(s.reasons.find((r) => r.key === "fresh")!.points).toBe(20);
    expect(s.reasons.find((r) => r.key === "news")!.points).toBe(0);   // disabled, and says so
  });

  it("scores an ordinary trade low", () => {
    expect(scoreTrade({ ...base, usd: 50, price: 0.6, walletAgeHours: 5000, hoursToEnd: 900, category: "crypto" }).score).toBeLessThan(15);
  });

  it("cheap outcomes count more than expensive ones at the same size", () => {
    expect(scoreTrade({ ...base, price: 0.05 }).score).toBeGreaterThan(scoreTrade({ ...base, price: 0.9 }).score);
  });

  it("never scores known services", () => {
    expect(scoreTrade({ ...base, service: true }).score).toBe(0);
  });

  it("caps at 100 and floors thin markets", () => {
    const s = scoreTrade({ ...base, usd: 1e9, fundingSkillPct: 0.99, fundedMinutesBefore: 10, hoursToEnd: 1 });
    expect(s.score).toBeLessThanOrEqual(100);
    // a $300 trade in a market with a $5 p90 is measured against the $200 floor, not 60x
    const thin = scoreTrade({ ...base, usd: 300, marketP90Usd: 5 });
    expect(thin.reasons.find((r) => r.key === "size")!.value.startsWith("1.5x")).toBe(true);
  });
});

describe("sentences", () => {
  it("says what happened with numbers taken from the trade", () => {
    const s = sentence("unusual_flow", base);
    expect(s).toBe('A 2-hour-old wallet bought $4,797 of YES on "Will Anora win Best Picture?" at 9¢. That\'s 12.0x this market\'s usual large trade, 70h before it resolves.');
  });

  it("reads World up/down markets as Up/Down", () => {
    expect(outcomeText({ direction: "NO", outcomeLabel: "BTC Down", question: "BTC up or down, 2026-12-06 09:00–09:15 UTC?" })).toBe("Down");
  });

  it("flags fresh large bets only when big for the market and in absolute terms", () => {
    expect(isFreshLargeBet(base)).toBe(true);
    expect(isFreshLargeBet({ ...base, usd: 900 })).toBe(false);          // under the $1,000 Polymarket floor
    expect(isFreshLargeBet({ ...base, walletAgeHours: 30 })).toBe(false);
  });
});

describe("fresh-wallet rule", () => {
  // an ordinary new user: mid-priced sports bet, nowhere near resolution, not huge
  const plain: TradeFeatures = { ...base, category: "sports", price: 0.55, usd: 8_000, marketP90Usd: 5_000, hoursToEnd: 400 };

  it("always flags a huge first stake, whatever the market", () => {
    expect(freshVerdict({ ...plain, usd: 150_000 })).toMatchObject({ confidence: "high", basis: "stake" });
    expect(freshVerdict({ ...plain, usd: 60_000 })).toMatchObject({ confidence: "medium", basis: "stake" });
    expect(freshVerdict({ ...plain, venue: "world", usd: 5_500 })).toMatchObject({ confidence: "high", basis: "stake" });
  });

  it("ignores an ordinary new user", () => {
    expect(freshVerdict(plain)).toBeNull();
    expect(freshVerdict({ ...plain, category: "politics" })).toBeNull();            // one marker is not a profile
  });

  it("flags smaller bets only with the insider profile (2+ markers), never in sports", () => {
    const v = freshVerdict(base)!;                                                    // awards, 9c, 70h out, 12x the p90
    expect(v.basis).toBe("profile"); expect(v.confidence).toBe("high"); expect(v.markers.length).toBeGreaterThanOrEqual(3);
    expect(freshVerdict({ ...base, category: "sports" })).toBeNull();
  });

  it("never flags services or wallets older than a day", () => {
    expect(freshVerdict({ ...plain, usd: 500_000, service: true })).toBeNull();
    expect(freshVerdict({ ...plain, usd: 500_000, walletAgeHours: 25 })).toBeNull();
  });

  it("says why it fired", () => {
    expect(sentence("fresh_wallet_large_bet", { ...plain, usd: 150_000 })).toContain("an outsized first stake");
    expect(sentence("fresh_wallet_large_bet", base)).toContain("It fits an insider profile: decision-driven market, close to resolution");
  });
});

describe("unusual-flow rule", () => {
  it("fires at 70+ outside sports only", () => {
    expect(isUnusualFlow(base, 72)).toBe(true);
    expect(isUnusualFlow(base, 65)).toBe(false);
    expect(isUnusualFlow({ ...base, category: "sports" }, 90)).toBe(false);
  });
});

describe("established wallets", () => {
  const base = {
    venue: "polymarket" as const, tradeId: "t", marketId: "pm:x", category: "politics", question: "Will X resign?", wallet: "0xabc",
    direction: "YES" as const, outcomeLabel: "Yes", price: 0.12, usd: 20_000, firedAt: 1_800_000_000, marketP90Usd: 2_000,
    walletAgeHours: 24 * 400, hoursToEnd: 30,
  };

  it("an old wallet betting 20x its usual size scores like a tell without being fresh", async () => {
    const { scoreTrade, sentence } = await import("../src/score.js");
    const s = scoreTrade({ ...base, walletMedianUsd: 1_000, walletPriorBuys: 40 });
    expect(s.reasons.find((r) => r.key === "fresh")!.points).toBe(0);
    expect(s.reasons.find((r) => r.key === "character")!.points).toBe(20);
    expect(s.score).toBeGreaterThanOrEqual(50);
    expect(sentence("unusual_flow", { ...base, walletMedianUsd: 1_000, walletPriorBuys: 40 })).toContain("20x its own usual bet");
  });

  it("needs history before judging character", async () => {
    const { scoreTrade } = await import("../src/score.js");
    expect(scoreTrade({ ...base, walletMedianUsd: 100, walletPriorBuys: 3 }).reasons.find((r) => r.key === "character")!.points).toBe(0);
  });

  it("smart-money move needs a proven, profitable wallet and a large trade", async () => {
    const { isSmartMoneyMove, sentence } = await import("../src/score.js");
    const pro = { ...base, walletSkillPct: 0.96, walletSkillMarkets: 42, walletEdge: 0.08 };
    expect(isSmartMoneyMove(pro)).toBe(true);
    expect(isSmartMoneyMove({ ...pro, walletSkillMarkets: 4 })).toBe(false);
    expect(isSmartMoneyMove({ ...pro, usd: 500 })).toBe(false);
    expect(isSmartMoneyMove({ ...pro, category: "crypto" })).toBe(false);
    expect(sentence("smart_money_move", pro)).toBe('A top-4% wallet (42 resolved markets, 8¢ average edge) bought $20k of YES on "Will X resign?" at 12¢, 30h before it resolves.');
  });
});

describe("priorMedian", () => {
  it("uses only buys strictly before the trade, within 30 days, last 50", async () => {
    const { priorMedian } = await import("../src/features.js");
    const day = 86400;
    const h = { t: [0, 10 * day, 20 * day, 31 * day, 40 * day, 41 * day], usd: [999, 10, 20, 30, 40, 5000] };
    expect(priorMedian(h, 41 * day)).toEqual({ median: 30, n: 3 });   // days 20, 31, 40 (days 0 and 10 are >30d old; day 41 is the trade)
    expect(priorMedian(undefined, 1)).toEqual({ median: null, n: 0 });
  });
});
