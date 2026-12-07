// Dev helper: run one SQL statement against Postgres (pg:) or ClickHouse (ch:) through the tunnel.
import { chRows, pgRows, db, ch } from "../src/db.js";
const [kind, ...rest] = process.argv.slice(2); const sql = rest.join(" ");
console.table(kind === "pg" ? await pgRows(sql) : await chRows(sql));
await db.end(); await ch.close();
