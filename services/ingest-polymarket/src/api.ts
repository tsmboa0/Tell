// Polymarket public APIs (no keys). Verified against docs.polymarket.com on 2026-12-06 (docs/polymarket.md).
//   Gamma:    https://gamma-api.polymarket.com   /events/keyset, /markets/keyset, /markets   (keyset pagination, limit <= 100)
//   Data v2:  https://data-api.polymarket.com    /v2/trades (cursor, limit <= 1000), /v2/resolutions
// Data API v1 was retired on 2026-11-02. Default user agents from some HTTP libraries get 403; send our own.

const GAMMA = "https://gamma-api.polymarket.com";
const DATA = "https://data-api.polymarket.com";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Simple per-host token bucket: Data /v2/trades allows 300 req/10s; Gamma /events and /markets 500 and 300. */
class Bucket {
  private tokens: number; private last = Date.now();
  constructor(private readonly perSec: number) { this.tokens = perSec; }
  async take() {
    for (;;) {
      const now = Date.now();
      this.tokens = Math.min(this.perSec, this.tokens + ((now - this.last) / 1000) * this.perSec);
      this.last = now;
      if (this.tokens >= 1) { this.tokens -= 1; return; }
      await sleep(20);
    }
  }
}
const gammaBucket = new Bucket(20);
const dataBucket = new Bucket(20);
export let requests = 0;

export async function getJson<T>(url: string, bucket = url.startsWith(GAMMA) ? gammaBucket : dataBucket): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await bucket.take();
    requests++;
    try {
      const res = await fetch(url, { headers: { "user-agent": "tell-ingest/0.1", accept: "application/json" } });
      if (res.status === 429 || res.status >= 500) {
        const wait = Number(res.headers.get("retry-after") ?? 0) * 1000 || Math.min(60_000, 1000 * 2 ** attempt);
        if (attempt % 3 === 0) console.warn(`polymarket: HTTP ${res.status}, retrying in ${wait / 1000}s`);
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url.replace(/\?.*/, "")}`);
      return (await res.json()) as T;
    } catch (e) {
      const msg = (e as Error).message;
      if (/^HTTP 4\d\d/.test(msg)) throw e;
      // network trouble: never give up, wait and retry (nothing is skipped)
      const wait = Math.min(60_000, 2000 * 2 ** Math.min(attempt, 5));
      if (attempt % 5 === 0) console.warn(`polymarket: connection problem (${msg}); retrying in ${wait / 1000}s`);
      await sleep(wait);
    }
  }
}

export interface GammaMarket {
  id: string; question: string; slug?: string; conditionId: string; description?: string;
  outcomes?: string; outcomePrices?: string; clobTokenIds?: string;
  closed?: boolean; active?: boolean; endDate?: string; closedTime?: string;
  volumeNum?: number; category?: string | null; umaResolutionStatus?: string | null; negRisk?: boolean;
  events?: Array<{ slug?: string; title?: string; image?: string; icon?: string }>; groupItemTitle?: string; image?: string; icon?: string;
}
export interface GammaEvent {
  id: string; title: string; slug?: string; image?: string; icon?: string; category?: string | null; endDate?: string; closed?: boolean;
  tags?: Array<{ id: string; label: string; slug: string }>; markets?: GammaMarket[];
}
export interface PolyTrade {
  proxy_wallet: string; side: "BUY" | "SELL"; token_id: string; condition_id: string; size: number; price: number;
  timestamp: number; outcome?: string; outcome_index?: number; transaction_hash?: string; event_slug?: string; title?: string;
}

export async function* eventsKeyset(params: Record<string, string>): AsyncGenerator<GammaEvent[]> {
  let cursor: string | undefined;
  for (;;) {
    const q = new URLSearchParams({ limit: "100", ...params, ...(cursor ? { after_cursor: cursor } : {}) });
    const page = await getJson<{ events?: GammaEvent[]; next_cursor?: string }>(`${GAMMA}/events/keyset?${q}`);
    if (page.events?.length) yield page.events;
    if (!page.next_cursor || !page.events?.length) return;
    cursor = page.next_cursor;
  }
}

export async function marketsByCondition(conditionIds: string[]): Promise<GammaMarket[]> {
  const out: GammaMarket[] = [];
  for (let i = 0; i < conditionIds.length; i += 50) {
    const q = new URLSearchParams({ closed: "any", limit: "100" });
    for (const c of conditionIds.slice(i, i + 50)) q.append("condition_ids", c);
    const page = await getJson<{ markets?: GammaMarket[] } | GammaMarket[]>(`${GAMMA}/markets/keyset?${q}`);
    out.push(...(Array.isArray(page) ? page : page.markets ?? []));
  }
  return out;
}

/** All taker trades of one market, page by page (cursor resumable). */
export async function tradesPage(conditionId: string, cursor?: string | null, minUsd = 0): Promise<{ data: PolyTrade[]; next: string | null }> {
  const q = new URLSearchParams({ condition: conditionId, limit: "1000" });
  if (minUsd > 0) { q.set("filter_type", "CASH"); q.set("filter_amount", String(minUsd)); }  // server-side size floor
  if (cursor) q.set("cursor", cursor);
  const r = await getJson<{ data?: PolyTrade[]; pagination?: { next_cursor?: string | null } }>(`${DATA}/v2/trades?${q}`);
  return { data: r.data ?? [], next: r.pagination?.next_cursor ?? null };
}

/** Newest trades across all markets (global feed). */
export async function latestTrades(limit = 1000): Promise<PolyTrade[]> {
  const r = await getJson<{ data?: PolyTrade[] }>(`${DATA}/v2/trades?limit=${limit}`);
  return r.data ?? [];
}

/** Gamma encodes some arrays as JSON strings ("[\"Yes\", \"No\"]"); accept either. */
export function parseList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v !== "string" || !v.trim()) return [];
  try { const p = JSON.parse(v); return Array.isArray(p) ? p.map(String) : []; } catch { return []; }
}
