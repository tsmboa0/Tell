import { describe, expect, it } from "vitest";
import { parseList } from "../src/api.js";
import { categoryOf, marketRow, resolvedOutcome, tradeRow } from "../src/model.js";

const market = (o: Record<string, unknown>) => ({ id: "1", question: "Will X win?", conditionId: "0xabc", ...o }) as never;

describe("polymarket model", () => {
  it("parses Gamma's JSON-string arrays", () => {
    expect(parseList('["Yes", "No"]')).toEqual(["Yes", "No"]);
    expect(parseList(["a"])).toEqual(["a"]);
    expect(parseList("")).toEqual([]);
  });

  it("derives the winner from final prices", () => {
    expect(resolvedOutcome(market({ closed: true, outcomes: '["Yes","No"]', outcomePrices: '["0","1"]' }))).toBe("NO");
    expect(resolvedOutcome(market({ closed: true, outcomes: '["Yes","No"]', outcomePrices: '["1","0"]' }))).toBe("YES");
    expect(resolvedOutcome(market({ closed: true, outcomes: '["Yes","No"]', outcomePrices: '["0.5","0.5"]' }))).toBeNull(); // not settled
    expect(resolvedOutcome(market({ closed: false, outcomes: '["Yes","No"]', outcomePrices: '["1","0"]' }))).toBeNull();
  });

  it("maps categories from event tags", () => {
    expect(categoryOf({ tags: [{ id: "1", label: "Politics", slug: "politics" }] })).toBe("politics");
    expect(categoryOf({ tags: [{ id: "2", label: "NBA", slug: "nba" }] })).toBe("sports");
    expect(categoryOf({ tags: [] })).toBe("other");
  });

  it("builds market rows with tokens and status", () => {
    const r = marketRow(market({ closed: true, outcomes: '["Yes","No"]', outcomePrices: '["0","1"]', clobTokenIds: '["111","222"]', volumeNum: 5 }));
    expect(r).toMatchObject({ id: "pm:0xabc", status: "resolved", resolved_outcome: "NO", yes_token: "111", no_token: "222" });
  });

  it("orients trades to the YES side", () => {
    const base = { proxy_wallet: "0xABC", side: "BUY" as const, condition_id: "0xabc", size: 100, price: 0.2, timestamp: 1, transaction_hash: "0x1" };
    const yes = tradeRow({ ...base, token_id: "111" }, "111");
    const no = tradeRow({ ...base, token_id: "222" }, "111");
    expect(yes).toMatchObject({ outcome_side: "YES", implied_yes: 0.2, notional_usd: 20, wallet: "0xabc" });
    expect(no.outcome_side).toBe("NO");
    expect(no.implied_yes).toBeCloseTo(0.8, 9);
    expect(yes.id).not.toBe(no.id);
  });
});

describe("category fallback from the question", () => {
  it("recognises untagged sports and esports markets", async () => {
    const { categoryOf } = await import("../src/model.js");
    for (const q of ["Counter-Strike: MOUZ vs Spirit - Map 2 Winner", "NK Varaždin vs. HNK Gorica: O/U 0.5", "Will CA Osasuna win on 2026-12-06?",
      "Spread: Bucks (-2.5)", "Will this match end in a draw?", "Max Verstappen does not win Abu Dhabi Grand Prix 2026", "Dota 2: OG vs 1win - Game 1 Winner"])
      expect(categoryOf({ tags: [] }, { question: q })).toBe("sports");
    expect(categoryOf({ tags: [] }, { question: "Will the Fed cut rates in January?" })).toBe("economics");
    expect(categoryOf({ tags: [] }, { question: "Will aliens land in Ohio?" })).toBe("other");
  });
});
