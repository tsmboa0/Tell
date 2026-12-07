// Ledger self-test against a database you can write to (never production): inserts a throwaway signal, commits it
// to the configured cluster, verifies it on-chain, then removes the throwaway rows.
//   LEDGER_KEYPAIR_PATH=... DATABASE_URL=... tsx scripts/ledger-selftest.ts
import pg from "pg";
import { Ledger } from "../src/ledger.js";

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL || "postgres://tell:tell@localhost:5432/tell" });
const id = `S-SELFTEST${Date.now().toString(36).toUpperCase()}`;
try {
  await db.query("INSERT INTO markets (id, venue, question, status) VALUES ('test:ledger', 'test', 'Ledger self-test', 'open') ON CONFLICT DO NOTHING");
  await db.query(`INSERT INTO signals (id, type, fired_at, market_id, venue, score, reasons, sentence, payload_hash)
    VALUES ($1, 'selftest', now(), 'test:ledger', 'test', 0, '{}', 'Ledger self-test', encode(sha256(convert_to($2, 'UTF8')), 'hex'))`, [id, id]);
  const l = new Ledger(db);
  console.log(`ledger ${l.address} on ${l.cluster}`);
  const b = await l.commitPending();
  console.log("committed:", b);
  console.log("verified:", JSON.stringify(await l.verify(id)));
} finally {
  await db.query("DELETE FROM ledger_proofs WHERE signal_id = $1", [id]);
  await db.query("DELETE FROM signals WHERE id = $1", [id]);
  await db.query("DELETE FROM markets WHERE id = 'test:ledger' AND NOT EXISTS (SELECT 1 FROM signals WHERE market_id = 'test:ledger')");
  await db.end();
}
