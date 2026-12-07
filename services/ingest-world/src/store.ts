import { createClient, type ClickHouseClient } from "@clickhouse/client";
import pg from "pg";
import { config } from "./config.js";

export interface Stores {
  ch: ClickHouseClient;
  pg: pg.Pool;
  close(): Promise<void>;
}

export function openStores(): Stores {
  const ch = createClient({
    url: config.clickhouse.url,
    username: config.clickhouse.username,
    password: config.clickhouse.password,
    database: config.clickhouse.database,
    clickhouse_settings: { date_time_input_format: "best_effort" },
  });
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 8 });
  return { ch, pg: pool, async close() { await ch.close(); await pool.end(); } };
}

/** ClickHouse errors that clear on their own: memory pressure, too many parts, timeouts, the server restarting. */
export function transientClickHouse(e: unknown): boolean {
  const err = e as { code?: string; type?: string; message?: string; name?: string };
  return ["241", "252", "159", "209", "210", "202"].includes(String(err.code ?? "")) || err.name === "TypeError"
    || /MEMORY_LIMIT_EXCEEDED|TOO_MANY_PARTS|TIMEOUT|ECONNREFUSED|ECONNRESET|socket hang up/i.test(`${err.type ?? ""} ${err.message ?? ""}`);
}

/** Insert, waiting out transient ClickHouse errors (never drops rows; a long outage just pauses ingestion). */
export async function insertRows(ch: ClickHouseClient, table: string, rows: object[]): Promise<void> {
  if (rows.length === 0) return;
  for (let attempt = 1; ; attempt++) {
    try { await ch.insert({ table, values: rows, format: "JSONEachRow" }); return; }
    catch (e) {
      if (!transientClickHouse(e)) throw e;
      const wait = Math.min(60_000, 2000 * attempt);
      if (attempt === 1 || attempt % 10 === 0) console.warn(`clickhouse busy (${(e as Error).message.slice(0, 80)}); retrying ${table} insert in ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

export async function getCursor(ch: ClickHouseClient, source: string): Promise<string | null> {
  const rs = await ch.query({
    query: "SELECT argMax(cursor, updated_at) AS c FROM ingest_cursors WHERE source = {source:String}",
    query_params: { source }, format: "JSONEachRow",
  });
  const rows = (await rs.json()) as Array<{ c: string }>;
  return rows[0]?.c || null;
}

export async function setCursor(ch: ClickHouseClient, source: string, cursor: string): Promise<void> {
  await insertRows(ch, "ingest_cursors", [{ source, cursor }]);
}
