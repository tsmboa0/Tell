// Signal Ledger (PLAN.md §16): every minute, commit a Merkle root of new signals' payload hashes to Solana in a memo
// transaction, store each signal's proof, and let anyone verify a signal against the chain.
// Cluster: devnet for now (LEDGER_CLUSTER / LEDGER_RPC_URL); the keypair only ever holds fee money.
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import type pg from "pg";
import { buildTree, memoText, rootFromProof } from "./merkle.js";

const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export class Ledger {
  private conn: Connection;
  private payer: Keypair;
  readonly cluster: string;

  constructor(private readonly db: pg.Pool) {
    this.cluster = process.env.LEDGER_CLUSTER || "devnet";
    this.conn = new Connection(process.env.LEDGER_RPC_URL || "https://api.devnet.solana.com", "confirmed");
    const path = process.env.LEDGER_KEYPAIR_PATH;
    if (!path) throw new Error("LEDGER_KEYPAIR_PATH is not set");
    this.payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]));
  }

  get address(): string { return this.payer.publicKey.toBase58(); }

  /** Commit all uncommitted signals (up to 500) in one batch. Returns the batch id, or null if nothing to commit. */
  async commitPending(): Promise<{ batchId: number; n: number; signature: string } | null> {
    const { rows } = await this.db.query<{ id: string; payload_hash: string }>(
      "SELECT id, payload_hash FROM signals WHERE batch_id IS NULL ORDER BY fired_at, id LIMIT 500");
    if (!rows.length) return null;
    const { root, proofs } = buildTree(rows.map((r) => r.payload_hash));
    const { rows: b } = await this.db.query<{ id: string }>(
      `INSERT INTO ledger_batches (cluster, window_start, window_end, merkle_root, n_leaves)
       SELECT $1, min(fired_at), max(fired_at), $2, $3 FROM signals WHERE id = ANY($4) RETURNING id`,
      [this.cluster, root, rows.length, rows.map((r) => r.id)]);
    const batchId = Number(b[0]!.id);
    const memo = memoText(batchId, root, rows.length);
    const tx = new Transaction().add(new TransactionInstruction({ keys: [], programId: MEMO_PROGRAM, data: Buffer.from(memo, "utf8") }));
    const signature = await sendAndConfirmTransaction(this.conn, tx, [this.payer], { commitment: "confirmed" });
    const st = await this.conn.getSignatureStatus(signature);
    await this.db.query("BEGIN");
    await this.db.query("UPDATE ledger_batches SET tx_signature = $2, slot = $3, committed_at = now() WHERE id = $1",
      [batchId, signature, st.value?.slot ?? null]);
    await this.db.query(
      `INSERT INTO ledger_proofs (signal_id, batch_id, leaf_index, proof)
       SELECT * FROM unnest($1::text[], $2::bigint[], $3::int[], $4::jsonb[]) ON CONFLICT (signal_id) DO NOTHING`,
      [rows.map((r) => r.id), rows.map(() => batchId), rows.map((_, i) => i), proofs.map((p) => JSON.stringify(p))]);
    await this.db.query("UPDATE signals SET batch_id = $1 WHERE id = ANY($2)", [batchId, rows.map((r) => r.id)]);
    await this.db.query("COMMIT");
    return { batchId, n: rows.length, signature };
  }

  /** Verify one signal: payload hash -> proof -> root, and the root is in the memo of the committed transaction. */
  async verify(signalId: string): Promise<{ ok: boolean; details: Record<string, unknown> }> {
    const { rows } = await this.db.query(
      `SELECT s.payload_hash, s.fired_at, p.proof, b.id AS batch_id, b.merkle_root, b.tx_signature, b.slot, b.n_leaves, b.cluster
       FROM signals s JOIN ledger_proofs p ON p.signal_id = s.id JOIN ledger_batches b ON b.id = p.batch_id WHERE s.id = $1`, [signalId]);
    const r = rows[0];
    if (!r) return { ok: false, details: { error: "signal not committed yet" } };
    const root = rootFromProof(r.payload_hash, r.proof as string[]);
    const tx = await this.conn.getTransaction(r.tx_signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    const logs = tx?.meta?.logMessages ?? [];
    const expected = memoText(Number(r.batch_id), root, Number(r.n_leaves));
    const onChain = logs.some((l) => l.includes(expected));
    return {
      ok: root === r.merkle_root && onChain,
      details: { cluster: r.cluster, tx: r.tx_signature, slot: r.slot, root, proof_matches_root: root === r.merkle_root,
        memo_on_chain: onChain, fired_at: r.fired_at, block_time: tx?.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null },
    };
  }
}
