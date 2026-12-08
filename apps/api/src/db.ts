// Database access for the read-only API: one Postgres pool, one ClickHouse client, and a small TTL cache so a busy
// page (Pulse) costs one query per interval no matter how many people have it open.
import { createClient } from "@clickhouse/client";
import pg from "pg";

pg.types.setTypeParser(1700, (v) => Number(v));   // numeric -> number (amounts here never exceed float precision needs)
pg.types.setTypeParser(20, (v) => Number(v));     // bigint ids/counts -> number

export const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL || "postgres://tell:tell@localhost:5432/tell",
  max: Number(process.env.API_PG_POOL || 6),
  statement_timeout: 15_000,
});

export const ch = createClient({
  url: process.env.CLICKHOUSE_URL || "http://localhost:8123",
  username: process.env.CLICKHOUSE_USER || "tell",
  password: process.env.CLICKHOUSE_PASSWORD || "tell",
  database: process.env.CLICKHOUSE_DB || "tell",
  request_timeout: 30_000,
  clickhouse_settings: { max_execution_time: 20, max_memory_usage: "800000000", output_format_json_quote_64bit_integers: 0 },
});

export async function pgRows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}

export async function chRows<T = Record<string, unknown>>(query: string, params: Record<string, unknown> = {}): Promise<T[]> {
  const rs = await ch.query({ query, query_params: params, format: "JSONEachRow" });
  return (await rs.json()) as T[];
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>();

/** Memoise an async computation for ttl seconds. Failures are not cached. */
/**
 * Like cached, but nobody waits once a value exists: a stale value is served immediately while one refresh runs in
 * the background (at most one per ttl, and only when someone asks). Only the very first call waits.
 */
const warmed = new Map<string, { at: number; value: unknown; refreshing: boolean }>();
const WARM_MAX = 2500;
const firstBuild = new Map<string, Promise<unknown>>();
export async function warm<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
  const hit = warmed.get(key);
  if (hit) {
    if (Date.now() - hit.at > ttlSeconds * 1000 && !hit.refreshing) {
      hit.refreshing = true;
      fn().then((value) => { warmed.delete(key); warmed.set(key, { at: Date.now(), value, refreshing: false }); }).catch(() => { hit.refreshing = false; });
    }
    return hit.value as T;
  }
  let p = firstBuild.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fn().then((value) => {
      warmed.set(key, { at: Date.now(), value, refreshing: false });
      // bounded: detail pages are kept per market, so drop the least recently refreshed beyond WARM_MAX
      if (warmed.size > WARM_MAX) { let drop = warmed.size - WARM_MAX + 200; for (const k of warmed.keys()) { if (drop-- <= 0) break; warmed.delete(k); } }
      return value;
    }).finally(() => firstBuild.delete(key));
    firstBuild.set(key, p);
  }
  return p;
}

export function cached<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlSeconds * 1000) return hit.value as Promise<T>;
  const value = fn().catch((e) => { cache.delete(key); throw e; });
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 2000) for (const [k, v] of cache) if (Date.now() - v.at > 600_000) cache.delete(k);
  return value;
}
