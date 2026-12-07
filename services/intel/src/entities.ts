// Entities (docs/intel.md, "Entities"). Two kinds of grouping:
//
//   cluster  same owner, high confidence. Joined (union-find) by:
//              co_signer / proceeds_destination   payer and position wallets of one trade (0.99)
//              funded_by                          funded by a personal wallet that seeded only 1-2 wallets (0.85)
//              co_trade                           members of one family trading the same market and side within
//                                                 minutes, in 2+ markets (0.85)
//   family   one person-like funder + every wallet it seeded (3+). Funding alone says "same family", not "same owner".
//   review   a same-owner cluster larger than REVIEW_SIZE: kept and flagged for a human look, never silently dropped.
//
// Services (exchanges, bridges, makers, fee wallets, pools, the operator, casinos) never join anything: they come in
// through `excluded`, built from Helius identity labels, seeded World accounts and behaviour.

import { createHash } from "node:crypto";

export interface Link { a: string; b: string; kind: string; weight: number }
export interface Funding { wallet: string; funder: string; at: number }   // unix seconds

export interface Entity {
  id: string;
  kind: "cluster" | "family" | "review";
  members: string[];
  funder?: string;
  confidence: number;
  stats: Record<string, number | string>;
}

export const OWNER_WEIGHT = 0.8;     // only strong evidence joins owners
export const FAMILY_MIN = 3;         // a funder that seeded this many wallets forms a family
export const REVIEW_SIZE = 200;      // same-owner clusters above this are flagged for review

class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    let p = this.parent.get(x) ?? x;
    if (p === x) { this.parent.set(x, x); return x; }
    p = this.find(p); this.parent.set(x, p); return p;
  }
  union(a: string, b: string) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.parent.set(ra, rb); }
}

const hash6 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 6).toUpperCase();
/** Stable ids: an unchanged cluster or family keeps its id across runs. */
export function entityId(members: string[]): string { return `E-${hash6([...members].sort()[0]!)}`; }
export function familyId(funder: string): string { return `F-${hash6(funder)}`; }

/** Funders that seeded FAMILY_MIN+ wallets -> families. */
export function buildFamilies(funding: Funding[], excluded: Set<string>): Entity[] {
  const byFunder = new Map<string, Funding[]>();
  for (const f of funding) {
    if (excluded.has(f.funder) || excluded.has(f.wallet) || f.funder === f.wallet) continue;
    byFunder.set(f.funder, [...(byFunder.get(f.funder) ?? []), f]);
  }
  const out: Entity[] = [];
  for (const [funder, fs] of byFunder) {
    const seeded = [...new Set(fs.map((f) => f.wallet))];
    if (seeded.length < FAMILY_MIN) continue;
    const times = fs.map((f) => f.at).sort((a, b) => a - b);
    out.push({
      id: familyId(funder), kind: "family", funder, members: [funder, ...seeded], confidence: 0.6,
      stats: { seeded: seeded.length, span_days: +((times[times.length - 1]! - times[0]!) / 86400).toFixed(2),
               first_seed: new Date(times[0]! * 1000).toISOString() },
    });
  }
  return out;
}

/** Same-owner clusters. `smallFanout` = funders that seeded only 1-2 wallets (their funding links count as ownership). */
export function buildClusters(links: Link[], excluded: Set<string>, familyFunders: Set<string>): Entity[] {
  const owner = links.filter((l) => l.weight >= OWNER_WEIGHT && l.a !== l.b && !excluded.has(l.a) && !excluded.has(l.b)
    && !(l.kind === "funded_by" && familyFunders.has(l.b)));   // family funding is family evidence, not ownership
  const uf = new UnionFind();
  for (const l of owner) uf.union(l.a, l.b);
  const groups = new Map<string, { members: Set<string>; minW: number; kinds: Record<string, number> }>();
  for (const l of owner) {
    const r = uf.find(l.a);
    const g = groups.get(r) ?? { members: new Set<string>(), minW: 1, kinds: {} };
    g.members.add(l.a); g.members.add(l.b);
    g.minW = Math.min(g.minW, l.weight);
    g.kinds[l.kind] = (g.kinds[l.kind] ?? 0) + 1;
    groups.set(r, g);
  }
  return [...groups.values()].filter((g) => g.members.size >= 2).map((g) => {
    const members = [...g.members];
    return { id: entityId(members), kind: members.length > REVIEW_SIZE ? "review" : "cluster", members, confidence: g.minW, stats: g.kinds };
  });
}
