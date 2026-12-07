// Applies packages/db/{postgres,clickhouse}/*.sql in order, once each. Safe to run from every service at start:
// a Postgres advisory lock serialises concurrent runs, and applied files are recorded in schema_migrations.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@clickhouse/client";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => console.log(`migrate: ${s}`);

async function waitFor(what: string, fn: () => Promise<unknown>) {
  for (let i = 0; ; i++) {
    try { await fn(); return; } catch (e) {
      if (i >= 60) throw new Error(`${what} not reachable: ${(e as Error).message}`);
      if (i % 5 === 0) log(`waiting for ${what}...`);
      await sleep(2000);
    }
  }
}

/** Split a ClickHouse script into statements (no semicolons inside our string literals). */
export function splitStatements(sql: string): string[] {
  return sql.split(/;\s*(?:\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean);
}

async function main() {
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL || "postgres://tell:tell@localhost:5432/tell", max: 2 });
  const ch = createClient({
    url: process.env.CLICKHOUSE_URL || "http://localhost:8123", username: process.env.CLICKHOUSE_USER || "tell",
    password: process.env.CLICKHOUSE_PASSWORD || "tell", database: process.env.CLICKHOUSE_DB || "tell",
  });
  await waitFor("Postgres", () => db.query("SELECT 1"));
  await waitFor("ClickHouse", async () => { const r = await ch.ping(); if (!r.success) throw r.error; });
  await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const client = await db.connect();
  try {
    await client.query("SELECT pg_advisory_lock(7357001)");
    const done = new Set((await client.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    let applied = 0;
    for (const kind of ["postgres", "clickhouse"] as const) {
      const files = readdirSync(join(here, kind)).filter((f) => f.endsWith(".sql")).sort();
      for (const f of files) {
        const name = `${kind}/${f}`;
        if (done.has(name)) continue;
        const sql = readFileSync(join(here, kind, f), "utf8");
        if (kind === "postgres") await client.query(sql);
        else for (const stmt of splitStatements(sql)) await ch.command({ query: stmt });
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
        log(`applied ${name}`); applied++;
      }
    }
    log(applied ? `${applied} migrations applied` : "up to date");
  } finally {
    await client.query("SELECT pg_advisory_unlock(7357001)").catch(() => {});
    client.release();
    await db.end(); await ch.close();
  }
}

main().catch((e) => { console.error(`migrate failed: ${(e as Error).message}`); process.exit(1); });
