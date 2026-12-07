// World is Tell's home venue; Polymarket is the data. Every Polymarket market is linked to the same question on World.
//
// Two ways to match, strict first:
//  1. Question text: trigram similarity (top 5 open World markets), then every number/date/month, every proper name and
//     what's being asked must agree ("LeBron wins 2028" never maps to "Vance wins 2028"; "highest-grossing movie" never
//     maps to "biggest opening weekend").
//  2. Event, then outcome, from World's catalog: when the wording differs ("Will the Boston Celtics win the 2027 NBA
//     Finals?" vs World's "NBA Champion" > "BOS Celtics"), match Polymarket's event title to a World event (league,
//     scope and season must agree), then the outcome inside it (same label; a team's nickname plus a compatible city
//     or abbreviation; a person's full name).
//
// Links: World's pages are /event/<EVENT>?market=<MARKET>. They come from World's catalog export
// (data/world-markets.json), joined exactly on our market id (World's marketLedger) or YES mint. A small map of known
// events backs it up; anything else links to World's home ("Find on World").
// Matches for the busiest open Polymarket markets are computed hourly in the background, so pages and search read them
// from memory.
import { readFileSync } from "node:fs";
import { pgRows } from "./db.js";

export interface WorldLink { status: "found" | "self" | "none"; id: string | null; question: string | null; url: string | null; exact: boolean }
export const WORLD_HOME = "https://world.xyz";
const WORLD_EVENTS: Array<{ ticker: string; test: RegExp }> = [
  { ticker: "WXPRESNOM-28D", test: /win the 2028 Democratic presidential nomination/i },
  { ticker: "WXPRESNOM-28R", test: /win the 2028 Republican presidential nomination/i },
  { ticker: "WXPRESWIN-28", test: /win the 2028 US Presidential Election/i },
  { ticker: "WXWTIMAX-26YE", test: /WTI crude oil trade at \$[\d.,]+ or above at any point in 2026/i },
  { ticker: "WXCPIMAX-26YE", test: /CPI inflation exceed [\d.]+% at any point in 2026/i },
  { ticker: "WXBTCYR-26200K", test: /Bitcoin trade above \$200,000 at any point in 2026/i },
  { ticker: "WXTOPGROSS-26YE", test: /be the highest-grossing movie of 2026/i },
];

// ---------- text helpers ----------
const MONTHS = /\b(january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b|\bmay\s+\d/g;
const GENERIC = new Set(["will", "the", "a", "an", "yes", "no", "us", "usa", "u.s"]);
const norm = (w: string) => w.toLowerCase().replace(/[’']s$/, "").replace(/[.’'"“”(),:;?!]/g, "");
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Numbers, dates and months: two questions about different deadlines or thresholds are different markets. */
function keys(q: string): string { return [...(q.toLowerCase().match(/\d+(?:[.,]\d+)?/g) ?? []), ...(q.toLowerCase().match(MONTHS) ?? []).map((m) => m.slice(0, 3))].sort().join("|"); }
/** Proper names: capitalised words after the first word, normalised ("J.D." -> "jd"). */
function names(q: string): string {
  const ws = fold(q).split(/\s+/).slice(1).filter((w) => /^[A-Z]/.test(w)).map(norm).filter((w) => w && !GENERIC.has(w));
  return [...new Set(ws)].sort().join("|");
}
const FILLER = new Set(["will", "the", "a", "an", "of", "in", "on", "at", "by", "to", "be", "for", "and", "or", "is", "are", "any", "point", "this", "that", "than", "with", "before", "after", "end"]);
const SYNONYM: Record<string, string> = {
  top: "highest", greatest: "highest", largest: "biggest", exceed: "above", over: "above",
  championship: "champion", champions: "champion", finals: "champion", winner: "champion", cup: "champion",
  decrease: "cut", decreases: "cut", cuts: "cut", reduce: "cut", increase: "hike", increases: "hike", raise: "hike", unchanged: "hold",
  f: "formula", epl: "premier", stanley: "nhl", superbowl: "nfl",
};
/** What is being asked, without names, numbers or filler: "highest grossing movie" vs "biggest opening weekend". */
function topic(q: string): Set<string> {
  const nm = new Set(names(q).split("|"));
  return new Set(fold(q).split(/\s+/).map((w, i) => (i > 0 && /^[A-Z]/.test(w) ? "" : norm(w))).flatMap((w) => w.split("-"))
    .filter((w) => w && !nm.has(w) && !FILLER.has(w) && !/^\d/.test(w)).map((w) => SYNONYM[w] ?? w));
}
function sameTopic(a: string, b: string): boolean {
  const x = topic(a), y = topic(b); if (!x.size && !y.size) return true;
  const inter = [...x].filter((w) => y.has(w)).length; return inter / (x.size + y.size - inter) >= 0.6;
}
/** Words for event/outcome matching: folded, lower-case, synonyms applied, "50+" -> "50". */
function words(s: string): string[] {
  return (fold(s).toLowerCase().replace(/(\d)\+/g, "$1").match(/\d+(?:\.\d+)?%?|[a-z]+/g) ?? [])
    .map((w) => SYNONYM[w] ?? w).filter((w) => !FILLER.has(w) && w !== "who" && w !== "what" && w !== "win");
}
/** Years named, with seasons expanded: "2026-27" -> 2026 and 2027. */
function years(s: string): Set<string> {
  const out = new Set<string>();
  for (const m of s.matchAll(/\b(20\d\d)(?:\s*[-–/]\s*(\d\d))?\b/g)) { out.add(m[1]!); if (m[2]) out.add(`20${m[2]}`); }
  return out;
}

// ---------- World's catalog ----------
interface CatMarket { ticker: string; label: string; ledger: string | null; tok: string[] }
interface CatEvent { ticker: string; title: string; tok: Set<string>; years: Set<string>; markets: CatMarket[] }
const byKey = new Map<string, { market: string; event: string }>();
const EVENTS: CatEvent[] = [];
(() => {
  try {
    const d = JSON.parse(readFileSync(new URL("../data/world-markets.json", import.meta.url), "utf8")) as {
      events?: Array<{ ticker: string; title: string; subtitle?: string; markets?: Array<{ ticker: string; title: string; accounts?: Record<string, { marketLedger?: string; yesMint?: string }> }> }>;
    };
    for (const e of d.events ?? []) {
      const markets: CatMarket[] = [];
      for (const m of e.markets ?? []) {
        const a = Object.values(m.accounts ?? {})[0] ?? {};
        if (a.marketLedger) byKey.set(a.marketLedger, { market: m.ticker, event: e.ticker });
        if (a.yesMint) byKey.set(a.yesMint, { market: m.ticker, event: e.ticker });
        markets.push({ ticker: m.ticker, label: m.title, ledger: a.marketLedger ?? null, tok: words(m.title) });
      }
      const text = `${e.title} ${e.subtitle ?? ""}`;
      EVENTS.push({ ticker: e.ticker, title: e.title, tok: new Set(words(text)), years: years(text), markets });
    }
  } catch (e) { console.warn(`world catalog not loaded: ${(e as Error).message}`); }
})();

/** The World page for a World market: its exact outcome (catalog), a known event (map), or World's home. */
export function worldUrl(m: { id: string; yesMint?: string | null; question: string | null }): { url: string; exact: boolean } {
  const hit = byKey.get(m.id) ?? (m.yesMint ? byKey.get(m.yesMint) : undefined);
  if (hit) return { url: `${WORLD_HOME}/event/${hit.event}?market=${hit.market}`, exact: true };
  const e = m.question ? WORLD_EVENTS.find((x) => x.test.test(m.question!)) : undefined;
  return e ? { url: `${WORLD_HOME}/event/${e.ticker}`, exact: true } : { url: WORLD_HOME, exact: false };
}
const active = (id: string, yesMint: string | null) => byKey.has(id) || (!!yesMint && byKey.has(yesMint));
export const worldCatalogSize = () => byKey.size;

// ---------- event, then outcome ----------
const SCOPE = ["eastern", "western", "conference", "division", "mvp", "rookie", "goalscorer", "assists", "coach", "player", "drivers", "constructors"];
const eventMemo = new Map<string, CatEvent | null>();
/** The World event that is the same question as a Polymarket event: same league/subject, same scope, same season. */
function matchEvent(title: string): CatEvent | null {
  if (eventMemo.has(title)) return eventMemo.get(title)!;
  const t = new Set(words(title)); const y = years(title);
  let best: CatEvent | null = null, bestScore = 0;
  for (const e of EVENTS) {
    if (SCOPE.some((w) => t.has(w) !== e.tok.has(w))) continue;               // "Eastern Conference Champion" is not "Champion"
    if (y.size && e.years.size && ![...y].some((v) => e.years.has(v))) continue;  // a different season
    const tw = [...t].filter((w) => !/^\d/.test(w)); if (!tw.length) continue;
    const score = tw.filter((w) => e.tok.has(w)).length / tw.length;
    if (score > bestScore) { best = e; bestScore = score; }
  }
  const res = best && bestScore >= 0.75 ? best : null;
  eventMemo.set(title, res); return res;
}
const PLACEHOLDER = /^(team|player|candidate|option|other)\s+[a-z0-9]{1,2}$/i;
/** The outcome inside a World event that is the same as a Polymarket outcome. */
function matchOutcome(e: CatEvent, outcome: string): CatMarket | null {
  if (PLACEHOLDER.test(outcome.trim())) return null;
  const o = words(outcome); if (!o.length) return null;
  const exact = e.markets.find((m) => m.tok.join(" ") === o.join(" ")); if (exact) return exact;
  // a person or label named in full inside a longer World label ("Does Alexander Albon win … ?")
  if (o.length >= 2) { const inside = e.markets.filter((m) => o.every((w) => m.tok.includes(w))); if (inside.length === 1) return inside[0]!; }
  // a team: same nickname (last word) and a compatible city or abbreviation ("Boston Celtics" ~ "BOS Celtics", "Golden State Warriors" ~ "GS Warriors")
  const nick = o[o.length - 1]!; const rest = o.slice(0, -1);
  const fits = e.markets.filter((m) => m.tok[m.tok.length - 1] === nick).filter((m) => {
    const head = m.tok.slice(0, -1); if (!head.length || !rest.length) return true;
    const ab = head.join(""), initials = rest.map((w) => w[0]).join("");
    return head.every((w) => rest.includes(w)) || rest[0]!.startsWith(ab) || initials === ab || rest.join("").startsWith(ab);
  });
  return fits.length === 1 ? fits[0]! : null;
}

// ---------- the links ----------
const memo = new Map<string, { at: number; link: WorldLink }>();
const NONE: WorldLink = { status: "none", id: null, question: null, url: null, exact: false };
const TTL = 3 * 3600_000;
/** A link already worked out (background or a recent page), without doing any matching. */
export const worldCached = (id: string): WorldLink | undefined => { const h = memo.get(id); return h && Date.now() - h.at < TTL ? h.link : undefined; };
/** Without any matching: a World market's own link, or a Polymarket market's link if already worked out. For long lists. */
export const worldQuick = (id: string, question: string | null): WorldLink | null =>
  id.startsWith("pm:") ? worldCached(id) ?? null : { status: "self", id, question, ...worldUrl({ id, question }) };

/** World links for many markets at once (cached). World markets link to themselves. */
export async function worldLinks(items: Array<{ id: string; question: string | null; event?: string | null; outcome?: string | null }>): Promise<Map<string, WorldLink>> {
  const out = new Map<string, WorldLink>(); const todo: Array<{ id: string; q: string; event?: string | null; outcome?: string | null }> = [];
  for (const it of items) {
    if (!it.id.startsWith("pm:")) { out.set(it.id, { status: "self", id: it.id, question: it.question, ...worldUrl({ id: it.id, question: it.question }) }); continue; }
    const hit = worldCached(it.id);
    if (hit) out.set(it.id, hit);
    else if (it.question) todo.push({ id: it.id, q: it.question, event: it.event, outcome: it.outcome });
    else out.set(it.id, NONE);
  }
  if (todo.length) {
    const rows = await pgRows<{ pid: string; wid: string; wq: string; wm: string | null; sim: number }>(`
      SELECT p.id AS pid, w.id AS wid, w.question AS wq, w.yes_mint AS wm, w.sim
      FROM unnest($1::text[], $2::text[]) AS p(id, q)
      CROSS JOIN LATERAL (SELECT id, question, yes_mint, similarity(question, p.q) AS sim FROM markets
                          WHERE venue = 'world' AND status = 'open' AND question % p.q ORDER BY sim DESC LIMIT 5) w`,
      [todo.map((t) => t.id), todo.map((t) => t.q)]).catch(() => []);
    const byId = new Map<string, typeof rows>();
    for (const r of rows) (byId.get(r.pid) ?? byId.set(r.pid, []).get(r.pid)!).push(r);
    for (const t of todo) {
      const k = keys(t.q), n = names(t.q);
      const ok = (byId.get(t.id) ?? []).filter((r) => r.sim >= 0.5 && keys(r.wq) === k && names(r.wq) === n && sameTopic(t.q, r.wq));
      const best = ok.find((r) => active(r.wid, r.wm)) ?? ok[0];   // a market World lists today beats a stale copy
      let link: WorldLink = best ? { status: "found", id: best.wid, question: best.wq, ...worldUrl({ id: best.wid, yesMint: best.wm, question: best.wq }) } : NONE;
      if (link.status === "none" && t.event && t.outcome) {                         // different wording: event, then outcome
        const ev = matchEvent(t.event); const m = ev ? matchOutcome(ev, t.outcome) : null;
        if (ev && m) link = { status: "found", id: m.ledger, question: `${ev.title}: ${m.label}`, url: `${WORLD_HOME}/event/${ev.ticker}?market=${m.ticker}`, exact: true };
      }
      memo.set(t.id, { at: Date.now(), link }); out.set(t.id, link);
    }
    if (memo.size > 60_000) memo.clear();
  }
  return out;
}

/** Work out links for the busiest open Polymarket markets, so pages and search never wait on matching. Run hourly. */
export async function warmWorldLinks(limit = 6000): Promise<{ checked: number; found: number; ms: number }> {
  const t0 = Date.now();
  const rows = await pgRows<{ id: string; question: string | null; event_title: string | null; outcome_label: string | null }>(`
    SELECT m.id, m.question, m.event_title, m.outcome_label FROM markets m JOIN poly_history_progress p ON p.condition_id = m.onchain_id
    WHERE m.venue = 'polymarket' AND m.status = 'open' ORDER BY p.volume_usd DESC NULLS LAST LIMIT $1`, [limit]);
  for (const r of rows) memo.delete(r.id);   // recompute: World lists new markets, old ones close
  let found = 0;
  for (let i = 0; i < rows.length; i += 250) {
    const res = await worldLinks(rows.slice(i, i + 250).map((r) => ({ id: r.id, question: r.question, event: r.event_title, outcome: r.outcome_label })));
    for (const l of res.values()) if (l.status === "found") found++;
  }
  return { checked: rows.length, found, ms: Date.now() - t0 };
}
