import { describe, expect, it } from "vitest";
import { categoryFrom, parseSettlement, questionFrom, seriesOf, sideFromLabel, updownId } from "../src/registry.js";

describe("registry parsing", () => {
  it("maps outcome labels to sides", () => {
    expect(sideFromLabel("BTC Up")).toBe("YES");
    expect(sideFromLabel("BTC Down")).toBe("NO");
    expect(sideFromLabel("Real Madrid (Yes)")).toBe("YES");
    expect(sideFromLabel("Real Madrid (No)")).toBe("NO");
    expect(sideFromLabel("Draw")).toBe("OTHER");
    expect(sideFromLabel(null)).toBe("OTHER");
  });

  it("parses the 15-minute crypto rule into a settlement spec", () => {
    const d = "BTC/USD closes at or above its open between 2026-12-06 09:00:00 UTC and 2026-12-06 09:15:00 UTC.";
    const spec = parseSettlement(d)!;
    expect(spec).toEqual({
      kind: "price_up_down", asset: "BTC", quote: "USD", comparison: "close_gte_open",
      start: "2026-12-06T09:00:00Z", end: "2026-12-06T09:15:00Z",
    });
    expect(seriesOf(spec)).toBe("BTC 15m up/down");
    expect(questionFrom(spec, d, "BTC Up")).toBe("BTC up or down, 2026-12-06 09:00–09:15 UTC?");
  });

  it("returns null for rules it does not understand", () => {
    expect(parseSettlement("Real Madrid wins the match against Barcelona.")).toBeNull();
    expect(questionFrom(null, "Real Madrid wins the match. Extra time counts.", "Real Madrid (Yes)")).toBe("Real Madrid wins the match.");
  });

  it("extracts readable questions from World's yes/no rule text", () => {
    expect(questionFrom(null, 'Resolves YES if the answer to "Will NYG Giants win?" is yes; otherwise NO.', null)).toBe("Will NYG Giants win?");
    expect(questionFrom(null, "Resolves YES if Lando Norris wins Abu Dhabi Grand Prix 2026; otherwise NO.", null))
      .toBe("Lando Norris wins Abu Dhabi Grand Prix 2026");
  });

  it("gives both outcomes of an up/down market the same stable id", () => {
    const up = parseSettlement("BTC/USD closes at or above its open between 2026-12-06 09:00:00 UTC and 2026-12-06 09:05:00 UTC.")!;
    expect(updownId(up)).toBe("updown:BTC:2026-12-06T09:00:00Z:2026-12-06T09:05:00Z");
    expect(categoryFrom(null, "Will Tottenham Hotspur win?")).toBe("sports");
  });
});
