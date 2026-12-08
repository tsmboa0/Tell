// API client: typed responses and React Query hooks. All data is read-only.
import { keepPreviousData, useQuery } from "@tanstack/react-query";

export type Venue = "world" | "polymarket";
export type Side = "YES" | "NO";

export interface Reason { key: string; label: string; points: number; value: string }
export interface Signal {
  id: string; type: string; fired_at: string; market_id: string; wallet: string | null; entity_id: string | null; venue: Venue;
  score: number; model_prob: number | null; direction: Side | null; price_at_fire: number | null;
  reasons: Reason[] | Record<string, number | null>; sentence: string; payload_hash: string; batch_id: number | null;
  public_at: string | null; status: string; question: string | null; category: string | null; market_status: string | null;
  resolved_outcome: string | null; ends_at: string | null; grade: { won: boolean; edge: number | null } | null;
  world?: import("../intel/bits").WorldLinkT | null;
}
export interface Trade {
  venue: Venue; id: string; market_id: string; wallet: string; side: "BUY" | "SELL"; outcome_side: Side | "OTHER"; outcome: string;
  price: number; implied_yes: number; usd: number; qty: number; t: string; tx: string; skill_pct?: number | null; question?: string | null;
  x_median?: number;
}
export interface Status {
  venues: Record<Venue, { last_trade: string | null; trades: number; markets: number }>;
  signals: number; scored_wallets: number; ledger: { cluster: string; batches: number; last_commit: string | null }; server_time: string;
}
export interface Pulse {
  venues: Partial<Record<Venue, { volume_24h: number; trades_24h: number; wallets_24h: number; markets_24h: number }>>;
  hourly: Array<{ venue: Venue; hour: string; volume: number; trades: number }>;
  categories: Array<{ venue: Venue; category: string; volume: number; trades: number }>;
  movers: Array<{ market_id: string; venue: Venue; p_open: number; p_now: number; change: number; volume: number; trades: number; question: string | null; category: string | null }>;
  tape: Array<Trade & { world?: import("../intel/bits").WorldLinkT | null }>;
  signals: Signal[];
  divergence: Array<{ market_id: string; question: string; venue: Venue; category: string; crowd_yes: number; lean_yes: number; disagreement: number; n_skilled: number; skilled_exposure_usd: number }>;
  heat: Array<{ market_id: string; venue: Venue; category: string; volume: number; trades: number; change: number; p_now: number; big_share: number; question: string | null }>;
}
export type Tier = "top" | "skilled" | "fresh" | "crowd";
export interface Flows {
  hours: number; events_only: boolean; fresh_available: Partial<Record<Venue, boolean>>;
  tiers: Array<{ id: Tier; usd: number; wallets: number }>;
  markets: Array<{ id: string; usd: number; question: string; category: string | null; venue: Venue | null; flagged: boolean }>;
  links: Array<{ tier: Tier; market: string; side: Side; usd: number; usd_recent: number; wallets: number; trades: number }>;
}
export interface MarketRow {
  id: string; question: string | null; category: string | null; status: string; ends_at: string | null; resolved_outcome: string | null;
  lean_yes: number | null; n_skilled: number | null; disagreement: number | null; venue: Venue; volume_24h: number; trades_24h: number;
  wallets_24h: number; price: number; change_24h: number | null; last_trade: string;
  world?: import("../intel/bits").WorldLinkT | null;
}
export interface MarketDetail {
  market: MarketRow & { rules: string | null; crowd_yes: number | null; skilled_exposure_usd: number | null; onchain_id: string | null; yes_mint: string | null; no_mint: string | null };
  stats: { trades: number; volume: number; wallets: number; first: string; last: string; price: number; volume_24h: number; p90_usd: number } | null;
  signals: Signal[];
}
export interface Candle { ts: string; open: number; high: number; low: number; close: number; volume: number; trades: number; yes_flow: number; no_flow: number }
export interface Holder { wallet: string; outcome_side: Side; outcome: string; net_qty: number; bought_usd: number; sold_usd: number; trades: number; avg_entry: number; first: string; last: string; skill_pct: number | null }
export interface WalletScore { category: string; n_markets: number; n_trades: number; volume_usd: number; pnl_usd: number; roi: number; edge: number; skill: number; skill_pct: number | null; avg_lead_minutes: number | null }
export interface WalletSummary {
  address: string; venue: Venue; scores: WalletScore[];
  profile: { first_tx_at: string | null; tx_count_est: number | null; established: boolean; first_world_at: string | null } | null;
  funding: Array<{ funder: string; asset: string; amount: number; block_time: string; minutes_before_first_world: number | null; funder_name: string | null; funder_category: string | null; funder_role: string | null }>;
  entities: Array<{ id: string; kind: string; display_name: string | null; size: number | null; confidence: number | null; role: string }>;
  stats: { trades: number; volume: number; markets: number; first: string | null; last: string | null } | null;
}
export interface WalletDetail extends WalletSummary {
  recent: Trade[];
  positions: Array<{ market_id: string; outcome_side: Side; question: string | null; category: string | null; net_qty: number; buy_paid: number; sell_received: number; entry_price: number; resolved: number; won: number | null; settle_value?: number; pnl?: number; first_entry: string; last_trade: string; n_trades: number }>;
  signals: Signal[];
  daily: Array<{ d: string; bought: number; sold: number; trades: number }>;
}
export interface SignalDetail {
  signal: Signal & { payload: Record<string, unknown> | null; rules: string | null };
  ledger: null | { leaf_index: number; proof: string[]; batch_id: number; cluster: string; merkle_root: string; n_leaves: number; tx_signature: string; slot: number; committed_at: string; explorer: string };
  price_path: Array<{ ts: string; p: number; volume: number }>;
  wallet: WalletSummary | null;
  related: Signal[];
}
export interface Batch { id: number; cluster: string; window_start: string; window_end: string; merkle_root: string; n_leaves: number; tx_signature: string; slot: number; committed_at: string; explorer: string }
export interface LeaderRow { address: string; n_markets: number; n_trades: number; volume_usd: number; pnl_usd: number; roi: number; edge: number; skill: number; skill_pct: number; avg_lead_minutes: number | null }

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

/** A request index.html already started for this page (same URL), or a fresh one. Each early response is used once. */
export function earlyFetch(url: string, init?: RequestInit): Promise<Response> {
  const early = (window as unknown as { __tellEarly?: Record<string, Promise<Response>> }).__tellEarly;
  const p = early?.[url];
  if (p) { delete early![url]; return p.catch(() => fetch(url, init)); }
  return fetch(url, init);
}

export async function get<T>(path: string): Promise<T> {
  const r = await earlyFetch(`${import.meta.env.BASE_URL}api${path}`);
  if (!r.ok) throw new ApiError(r.status, r.status === 404 ? "Not found" : `Request failed (${r.status})`);
  return r.json() as Promise<T>;
}

const qs = (o: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "" && v !== "all") p.set(k, String(v));
  const s = p.toString(); return s ? `?${s}` : "";
};

const live = { refetchInterval: 30_000, placeholderData: keepPreviousData } as const;

export const useStatus = () => useQuery({ queryKey: ["status"], queryFn: () => get<Status>("/status"), refetchInterval: 20_000, retry: 4, retryDelay: 2500 });
export const usePulse = () => useQuery({ queryKey: ["pulse"], queryFn: () => get<Pulse>("/pulse"), ...live });
export const useFlows = (hours: number, crypto: boolean, venue: "all" | "world" | "polymarket" = "all") =>
  useQuery({ queryKey: ["flows", hours, crypto, venue], queryFn: () => get<Flows>(`/flows${qs({ hours, crypto: crypto ? 1 : undefined, venue: venue === "all" ? undefined : venue })}`), ...live, refetchInterval: 20_000 });
export const useSignals = (f: { venue?: string; type?: string; min_score?: number; market?: string; wallet?: string; limit?: number }) =>
  useQuery({ queryKey: ["signals", f], queryFn: () => get<{ signals: Signal[] }>(`/signals${qs(f)}`), ...live });
export const useSignal = (id: string) => useQuery({ queryKey: ["signal", id], queryFn: () => get<SignalDetail>(`/signals/${id}`) });
export const useMarkets = (f: { venue?: string; status?: string; category?: string; q?: string; limit?: number }) =>
  useQuery({ queryKey: ["markets", f], queryFn: () => get<{ markets: MarketRow[] }>(`/markets${qs(f)}`), ...live });
export const useMarket = (id: string) => useQuery({ queryKey: ["market", id], queryFn: () => get<MarketDetail>(`/markets/${encodeURIComponent(id)}`), refetchInterval: 30_000 });
export const useCandles = (id: string, interval?: string) =>
  useQuery({ queryKey: ["candles", id, interval], queryFn: () => get<{ interval: string; candles: Candle[] }>(`/markets/${encodeURIComponent(id)}/candles${qs({ interval })}`), refetchInterval: 30_000, placeholderData: keepPreviousData });
export const useMarketTrades = (id: string, minUsd = 0, limit = 500) =>
  useQuery({ queryKey: ["mtrades", id, minUsd, limit], queryFn: () => get<{ trades: Trade[] }>(`/markets/${encodeURIComponent(id)}/trades${qs({ min_usd: minUsd, limit })}`), refetchInterval: 30_000 });
export const useHolders = (id: string) => useQuery({ queryKey: ["holders", id], queryFn: () => get<{ holders: Holder[] }>(`/markets/${encodeURIComponent(id)}/holders`), refetchInterval: 60_000 });
export const useWallet = (a: string) => useQuery({ queryKey: ["wallet", a], queryFn: () => get<WalletDetail>(`/wallets/${a}`) });
export const useLeaderboard = (segment: string) => useQuery({ queryKey: ["leader", segment], queryFn: () => get<{ wallets: LeaderRow[] }>(`/leaderboard${qs({ segment, limit: 100 })}`) });
export const useBatches = () => useQuery({ queryKey: ["batches"], queryFn: () => get<{ batches: Batch[] }>("/ledger/batches?limit=100"), refetchInterval: 60_000 });
export const useLedgerStats = () => useQuery({ queryKey: ["ledger-stats"], queryFn: () => get<{ by_type: Array<{ type: string; venue: Venue; fired: number; graded: number; win_rate: number | null; avg_price: number | null; edge: number | null }> }>("/ledger/stats"), refetchInterval: 60_000 });
export const useSearch = (q: string) => useQuery({ queryKey: ["search", q], queryFn: () => get<{ results: Array<{ kind: string; id: string; label: string; venue?: Venue; status?: string; category?: string }> }>(`/search${qs({ q })}`), enabled: q.trim().length >= 2, placeholderData: keepPreviousData });

/** Reasons arrive as an array (trade signals) or an object (divergence); normalise to an array. */
export function reasonsOf(s: Pick<Signal, "reasons">): Reason[] {
  if (Array.isArray(s.reasons)) return s.reasons;
  return Object.entries(s.reasons ?? {}).map(([key, v]) => ({ key, label: key.replace(/_/g, " "), points: 0, value: String(v) }));
}
