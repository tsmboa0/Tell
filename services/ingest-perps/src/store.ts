// ClickHouse access for perps ingestion: inserts that wait out transient errors, and resumable cursors.
import { type ClickHouseClient, createClient } from "@clickhouse/client";

export function clickhouse(): ClickHouseClient {
  return createClient({
    url: process.env.CLICKHOUSE_URL || "http://localhost:8123", username: process.env.CLICKHOUSE_USER || "tell",
    password: process.env.CLICKHOUSE_PASSWORD || "tell", database: process.env.CLICKHOUSE_DB || "tell", request_timeout: 300_000,
  });
}

export const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function transient(e: unknown): boolean {
  const err = e as { code?: string; type?: string; message?: string; name?: string };
  return ["241", "252", "159", "209", "210", "202"].includes(String(err.code ?? "")) || err.name === "TypeError"
    || /MEMORY_LIMIT_EXCEEDED|TOO_MANY_PARTS|TIMEOUT|ECONNREFUSED|ECONNRESET|socket hang up/i.test(`${err.type ?? ""} ${err.message ?? ""}`);
}

/** Insert rows; transient ClickHouse errors are retried until they clear (rows are never dropped). */
export async function insert(ch: ClickHouseClient, table: string, rows: object[]): Promise<void> {
  if (!rows.length) return;
  for (let attempt = 1; ; attempt++) {
    try { await ch.insert({ table, values: rows, format: "JSONEachRow" }); return; }
    catch (e) {
      if (!transient(e)) throw e;
      const wait = Math.min(60_000, 2000 * attempt);
      if (attempt === 1 || attempt % 10 === 0) log(`clickhouse busy; retrying ${table} insert in ${wait / 1000}s`);
      await sleep(wait);
    }
  }
}

export async function getCursor(ch: ClickHouseClient, source: string): Promise<string | null> {
  const rs = await ch.query({ query: "SELECT argMax(cursor, updated_at) AS c FROM ingest_cursors WHERE source = {s:String}", query_params: { s: source }, format: "JSONEachRow" });
  const c = ((await rs.json()) as Array<{ c: string }>)[0]?.c;
  return c ? c : null;
}

export async function setCursor(ch: ClickHouseClient, source: string, cursor: string): Promise<void> {
  await insert(ch, "ingest_cursors", [{ source, cursor, updated_at: new Date().toISOString().replace("T", " ").replace("Z", "") }]);
}

/** fetch with retries on network errors and 429/5xx (exponential backoff, capped). */
export async function fetchRetry(url: string, init: RequestInit = {}, attempts = 8): Promise<Response> {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { ...init, headers: { "user-agent": "tell-ingest/0.1", "accept-encoding": "gzip", ...(init.headers ?? {}) } });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      return r;
    } catch (e) {
      if (i >= attempts) throw e;
      await sleep(Math.min(30_000, 1000 * 2 ** i));
    }
  }
}
