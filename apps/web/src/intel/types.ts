// Shape of GET /intel/market/:id (apps/api/src/intel.ts).
import type { WorldLinkT } from "./bits";
export type Cls = "top" | "skilled" | "fresh" | "crowd";

export interface ReadComponent { key: "signals" | "skilled" | "outsized" | "fresh"; label: string; dir: number; strength: number; evidence: string }
export interface Read { score: number; dir: "YES" | "NO" | null; confidence: "high" | "medium" | "low"; components: ReadComponent[]; sentence: string }

export interface Outcome {
  id: string; name: string; image: string | null; question: string | null; status: string; resolved_outcome: string | null; price: number; change_24h: number | null;
  volume: number; volume_24h: number; trades: number; wallets: number; p90: number; last_trade: string | null;
  skilled_share?: number | null; crowd_share?: number | null; n_skilled: number; skilled_usd: number; signals: number; trade_signals?: number; read?: Read; world?: WorldLinkT | null;
}

export interface IntelSignal {
  id: string; type: string; fired_at: string; market_id: string; outcome: string | null; wallet: string | null; score: number; direction: "YES" | "NO" | null;
  price_at_fire: number | null; sentence: string; batch_id: number | null; grade: { won: boolean; edge: number | null } | null;
}
export interface Bubble {
  wallet: string; side: "YES" | "NO"; shares: number; value: number; bought: number; sold: number; pnl: number; entry: number | null;
  first: string | null; last: string | null; trades: number; skill_pct: number | null; skill_markets: number | null; edge: number | null;
  age_days: number | null; fresh: boolean; early: boolean; signal: boolean; importance: number; group: number | null;
}
export interface MapLink { source: string; target: string; reason: string }
export interface TapeRow { market_id: string; outcome: string | null; wallet: string; side: string; outcome_side: string; price: number; usd: number; t: string; skill_pct: number | null }
export interface LinePoint { d: string; skilled: number | null; crowd: number | null; price: number | null }
export interface Moment { t: string; kind: "signal" | "skilled" | "move"; label: string; side?: string }
export interface ModelRow {
  code: string; name: string; version: string; status: "live" | "training" | "building" | "planned"; result: string; result_label: string;
  validation: { kind: "backtest" | "coverage" | "none"; label: string; value: number | null; display: string; detail: string };
}

export interface MarketIntel {
  event: { id: string; title: string; image: string | null; venue: "world" | "polymarket"; category: string | null; ends_at: string | null; status: string; multi: boolean; volume: number; volume_24h: number; trades: number };
  outcomes: Outcome[]; headline: string; focus: string;
  // the anomaly model (ml/anom; signed in only): is this market behaving abnormally in its latest active hour?
  anomaly?: { model: string; level: "high" | "elevated" | "normal"; score: number; hour: string; drivers: string[]; lean: "YES" | "NO" | null;
    tested: { p_big_move_high: number; p_big_move_elevated: number; base_rate: number } } | null;
  tiles: { signals_14d: number; outsized_7d: number; fresh_7d: number | null; skilled_wallets: number };
  signed_in: boolean; locked: boolean; _timing?: Record<string, Record<string, number>>;
  bubbles?: { caption: string; nodes: Bubble[]; links: MapLink[]; funders: string[] };
  lines?: LinePoint[];
  price?: Array<{ t: string; p: number }>;
  moments?: Moment[];
  concentration?: Array<{ side: "YES" | "NO"; top10: number; total: number; holders: number }>;
  models?: ModelRow[];
  signals?: IntelSignal[];
  skilled?: Bubble[];
  tape?: TapeRow[];
  resolution?: { status: string; ends_at: string | null; winner: string | null; graded: number; right: number; pending: number };
  rules?: string | null;
}

/** Group colours for linked wallets on the bubble map (the rest are grey glass). */
export const GROUP_HUES = [318, 268, 190, 48, 150, 24, 210, 338];

export const CLS_LABEL: Record<Cls, string> = { top: "Top 10% wallet", skilled: "Skilled wallet", fresh: "New wallet (<24h)", crowd: "Everyone else" };
export const CLS_COLOR: Record<Cls, string> = { top: "var(--accent)", skilled: "color-mix(in oklab, var(--accent) 55%, var(--fg-3))", fresh: "var(--heat-2)", crowd: "var(--ctx)" };
