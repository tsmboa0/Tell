// Market registry: outcome mint -> market, label, side, rule text, settlement spec.
// Mints are closed after settlement, so each mint is resolved the first time it is seen.
//
// Market ids (stable regardless of the order transactions are processed in):
//   up/down crypto markets  -> updown:<ASSET>:<start ISO>:<end ISO>
//   every other market      -> the on-chain mint authority (= close authority = permanent delegate)
// The on-chain authority is always stored too (outcome_mints.authority, markets.onchain_id).

import { decodeTransaction, GET_TRANSACTION_CONFIG, type RpcTransaction } from "@tell/world-decoder";
import type pg from "pg";
import { config } from "./config.js";
import type { Rpc } from "./rpc.js";

export type Side = "YES" | "NO" | "OTHER";

export interface OutcomeMint {
  mint: string;
  marketId: string | null;
  authority: string | null;
  label: string | null;
  symbol: string | null;
  side: Side;
  decimals: number | null;
  uri: string | null;
  description: string | null;
  image: string | null;
  source: "chain+uri" | "uri_only" | "unresolved";
}

export interface SettlementSpec {
  kind: "price_up_down";
  asset: string;
  quote: string;
  comparison: "close_gte_open" | "close_lt_open";
  start: string;
  end: string;
}

/** "BTC Up" / "Real Madrid (Yes)" -> YES, "BTC Down" / "(No)" -> NO. */
export function sideFromLabel(label: string | null | undefined): Side {
  if (!label) return "OTHER";
  const l = label.trim().toLowerCase();
  if (/\(yes\)$/.test(l) || /\byes$/.test(l) || /\bup$/.test(l)) return "YES";
  if (/\(no\)$/.test(l) || /\bno$/.test(l) || /\bdown$/.test(l)) return "NO";
  return "OTHER";
}

const toIso = (s: string) => `${s.replace(" ", "T")}Z`;

/** Parses "BTC/USD closes at or above its open between 2026-12-06 09:00:00 UTC and 2026-12-06 09:15:00 UTC." */
export function parseSettlement(description: string | null | undefined): SettlementSpec | null {
  if (!description) return null;
  const m = description.match(
    /^(\w+)\/(\w+) closes (at or above|above|below|at or below) its open between (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) UTC and (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) UTC/i,
  );
  if (!m) return null;
  return {
    kind: "price_up_down", asset: m[1]!.toUpperCase(), quote: m[2]!.toUpperCase(),
    comparison: /above/i.test(m[3]!) ? "close_gte_open" : "close_lt_open", start: toIso(m[4]!), end: toIso(m[5]!),
  };
}

export function updownId(spec: SettlementSpec): string {
  return `updown:${spec.asset}:${spec.start}:${spec.end}`;
}

/** Series name for recurring markets, e.g. "BTC 15m up/down". */
export function seriesOf(spec: SettlementSpec | null): string | null {
  if (!spec) return null;
  const mins = Math.round((Date.parse(spec.end) - Date.parse(spec.start)) / 60000);
  const span = mins % 1440 === 0 ? `${mins / 1440}d` : mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
  return `${spec.asset} ${span} up/down`;
}

/** A readable question from the rule text. */
export function questionFrom(spec: SettlementSpec | null, description: string | null, label: string | null): string | null {
  if (spec) {
    const t = (iso: string) => iso.slice(11, 16);
    return `${spec.asset} up or down, ${spec.start.slice(0, 10)} ${t(spec.start)}–${t(spec.end)} UTC?`;
  }
  if (description) {
    const quoted = description.match(/"([^"]+\?)"/);
    if (quoted) return quoted[1]!;
    const m = description.match(/^Resolves YES if (.+?)(?:;\s*otherwise NO\.?|\.)$/i);
    if (m) return m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    return description.split(/(?<=[.?!])\s/)[0] ?? description;
  }
  return label;
}

/** Rough category until the LLM classifier (PLAN.md §12.3) lands. */
export function categoryFrom(spec: SettlementSpec | null, text: string | null): string | null {
  if (spec) return "crypto";
  if (!text) return null;
  if (/\b(win|wins|beat|match|grand prix|championship|cup|league|nfl|nba|mlb|nhl|ufc|super bowl|playoffs?|final)\b/i.test(text)) return "sports";
  if (/\b(election|president|senate|congress|governor|vote|minister|parliament)\b/i.test(text)) return "politics";
  if (/\b(fed|rate|cpi|inflation|gdp|jobs|unemployment)\b/i.test(text)) return "economics";
  if (/\b(oscar|grammy|emmy|award|golden globe)\b/i.test(text)) return "awards";
  return "other";
}

type AccountInfo = {
  value: null | { data: { parsed?: { info?: {
    decimals?: number; mintAuthority?: string | null;
    extensions?: Array<{ extension: string; state?: Record<string, unknown> }>;
  } } } };
};

export class Registry {
  private cache = new Map<string, OutcomeMint>();
  private inflight = new Map<string, Promise<OutcomeMint>>();
  private learned = new Map<string, string>(); // mint -> authority seen in mintTo / initializeMint instructions
  resolvedFromChain = 0;

  /** chainLookup=false (history mode): skip getAccountInfo; historical mints are closed, and ids come from creation txs. */
  constructor(private readonly rpc: Rpc, private readonly db: pg.Pool, private readonly chainLookup = true) {}

  async warm(): Promise<void> {
    const { rows } = await this.db.query("SELECT * FROM outcome_mints");
    for (const r of rows) {
      this.cache.set(r.mint, {
        mint: r.mint, marketId: r.market_id, authority: r.authority, label: r.label, symbol: r.symbol, side: r.side,
        decimals: r.decimals, uri: r.uri, description: r.description, image: r.image, source: r.source,
      });
      if (r.authority && r.market_id) this.byAuthority.set(r.authority, r.market_id);
    }
  }

  get(mint: string): OutcomeMint | undefined { return this.cache.get(mint); }

  private byAuthority = new Map<string, string>(); // on-chain market account -> canonical market id

  /** Canonical market id for an on-chain market account, if any of its mints has been seen. */
  marketIdForAccount(account: string): string | null { return this.byAuthority.get(account) ?? null; }

  /** Record an authority learned from a transaction; fills in markets whose mint closed before we saw it. */
  async learnAuthority(mint: string, authority: string): Promise<void> {
    this.learned.set(mint, authority);
    const rec = this.cache.get(mint);
    if (!rec || rec.authority) return;
    rec.authority = authority;
    if (!rec.marketId || rec.marketId.startsWith("mint:")) rec.marketId = parseSettlement(rec.description) ? rec.marketId : authority;
    await this.save(rec);
  }

  async resolve(mint: string): Promise<OutcomeMint> {
    const hit = this.cache.get(mint);
    if (hit && hit.source !== "unresolved") return hit;
    const pending = this.inflight.get(mint);
    if (pending) return pending;
    const p = this.fetchAndStore(mint).finally(() => this.inflight.delete(mint));
    this.inflight.set(mint, p);
    return p;
  }

  private async fetchAndStore(mint: string): Promise<OutcomeMint> {
    let rec: OutcomeMint = {
      mint, marketId: null, authority: this.learned.get(mint) ?? null, label: null, symbol: null, side: "OTHER",
      decimals: null, uri: `${config.metadataBaseUrl}/${mint}`, description: null, image: null, source: "unresolved",
    };
    if (this.chainLookup) try {
      const acct = await this.rpc.call<AccountInfo>("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
      const info = acct?.value?.data?.parsed?.info;
      if (info) {
        const ext = new Map((info.extensions ?? []).map((e) => [e.extension, e.state ?? {}]));
        const md = ext.get("tokenMetadata") as { name?: string; symbol?: string; uri?: string } | undefined;
        const close = (ext.get("mintCloseAuthority") as { closeAuthority?: string } | undefined)?.closeAuthority;
        rec = { ...rec, authority: info.mintAuthority ?? close ?? rec.authority, label: md?.name ?? null,
          symbol: md?.symbol ?? null, uri: md?.uri ?? rec.uri, decimals: info.decimals ?? null, source: "chain+uri" };
        this.resolvedFromChain++;
      }
    } catch (e) {
      console.warn(`registry: getAccountInfo failed for ${mint}: ${(e as Error).message}`);
    }
    // The metadata URI is derivable from the mint, so it still answers after the mint is closed.
    try {
      const res = await fetch(rec.uri!, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const j = (await res.json()) as { name?: string; symbol?: string; description?: string; image?: string };
        rec = { ...rec, label: rec.label ?? j.name ?? null, symbol: rec.symbol ?? j.symbol ?? null,
          description: j.description ?? null, image: j.image ?? null,
          source: rec.source === "chain+uri" ? "chain+uri" : "uri_only" };
      }
    } catch { /* keep what we have */ }
    rec.side = sideFromLabel(rec.label);
    const spec = parseSettlement(rec.description);
    // History mode skips getAccountInfo. For non-up/down markets whose creation we haven't seen (created before the
    // fetched window), read the mint's first transaction: its initializeMint names the market account (~2 credits).
    if (!spec && !rec.authority) rec.authority = await this.authorityFromCreation(mint);
    rec.marketId = spec ? updownId(spec) : rec.authority ?? `mint:${mint}`;
    await this.save(rec);
    return rec;
  }

  private async authorityFromCreation(mint: string): Promise<string | null> {
    try {
      const sigs = await this.rpc.call<Array<{ signature: string }>>("getSignaturesForAddress", [mint, { limit: 1000 }]);
      const oldest = sigs[sigs.length - 1]?.signature;
      if (!oldest || sigs.length === 1000) return null; // very busy mints: leave to reconciliation
      const tx = await this.rpc.call<RpcTransaction | null>("getTransaction", [oldest, GET_TRANSACTION_CONFIG]);
      return tx ? decodeTransaction(tx).mintAuthorities[mint] ?? null : null;
    } catch (e) {
      console.warn(`registry: creation lookup failed for ${mint}: ${(e as Error).message}`);
      return null;
    }
  }

  private async save(rec: OutcomeMint): Promise<void> {
    await this.db.query(
      `INSERT INTO outcome_mints (mint, market_id, authority, label, symbol, side, decimals, uri, description, image, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (mint) DO UPDATE SET market_id = EXCLUDED.market_id,
         authority = COALESCE(EXCLUDED.authority, outcome_mints.authority),
         label = COALESCE(EXCLUDED.label, outcome_mints.label), symbol = COALESCE(EXCLUDED.symbol, outcome_mints.symbol),
         side = EXCLUDED.side, decimals = COALESCE(EXCLUDED.decimals, outcome_mints.decimals),
         description = COALESCE(EXCLUDED.description, outcome_mints.description),
         image = COALESCE(EXCLUDED.image, outcome_mints.image), source = EXCLUDED.source, updated_at = now()`,
      [rec.mint, rec.marketId, rec.authority, rec.label, rec.symbol, rec.side, rec.decimals, rec.uri, rec.description, rec.image, rec.source],
    );
    this.cache.set(rec.mint, rec);
    if (rec.authority && rec.marketId) this.byAuthority.set(rec.authority, rec.marketId);
    if (rec.marketId && !rec.marketId.startsWith("mint:")) await this.upsertMarket(rec);
  }

  private async upsertMarket(rec: OutcomeMint): Promise<void> {
    const spec = parseSettlement(rec.description);
    // For yes/no markets only the YES side's text is the market's rule; up/down text is shared.
    const useText = spec || rec.side !== "NO";
    const question = useText ? questionFrom(spec, rec.description, rec.label) : null;
    await this.db.query(
      `INSERT INTO markets (id, venue, question, rules, category, ends_at, status, yes_mint, no_mint, series,
                            settlement_spec, settlement_source, meta_source, onchain_id)
       VALUES ($1,'world',$2,$3,$4,$5,'open',$6,$7,$8,$9,$10,'onchain',$11)
       ON CONFLICT (id) DO UPDATE SET
         question = COALESCE(markets.question, EXCLUDED.question),
         rules = COALESCE(markets.rules, EXCLUDED.rules),
         category = COALESCE(markets.category, EXCLUDED.category),
         ends_at = COALESCE(markets.ends_at, EXCLUDED.ends_at),
         yes_mint = COALESCE(EXCLUDED.yes_mint, markets.yes_mint),
         no_mint = COALESCE(EXCLUDED.no_mint, markets.no_mint),
         series = COALESCE(markets.series, EXCLUDED.series),
         settlement_spec = COALESCE(markets.settlement_spec, EXCLUDED.settlement_spec),
         settlement_source = COALESCE(markets.settlement_source, EXCLUDED.settlement_source),
         onchain_id = COALESCE(markets.onchain_id, EXCLUDED.onchain_id),
         updated_at = now()`,
      [rec.marketId, question, useText ? rec.description : null, categoryFrom(spec, rec.description ?? rec.label),
       spec?.end ?? null, rec.side === "YES" ? rec.mint : null, rec.side === "NO" ? rec.mint : null, seriesOf(spec),
       spec ? JSON.stringify(spec) : null, spec ? `pyth:${spec.asset}/${spec.quote}` : null, rec.authority],
    );
  }
}
