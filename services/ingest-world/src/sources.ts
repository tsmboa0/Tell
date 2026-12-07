// Where signatures come from: a live WebSocket, a gap-filling sweep, and a historical backfill.

import { config } from "./config.js";
import type { Pipeline } from "./pipeline.js";
import type { Rpc } from "./rpc.js";
import { getCursor, setCursor, type Stores } from "./store.js";

type SigInfo = { signature: string; slot: number; blockTime: number | null; err: unknown };

/** Live: logsSubscribe mentioning the World program. Fast but can drop messages; the sweep catches gaps. */
export function startLive(rpc: Rpc, pipeline: Pipeline, onStatus: (s: string) => void): () => void {
  let ws: WebSocket | null = null;
  let stopped = false;
  let retry = 0;
  let ping: ReturnType<typeof setInterval> | null = null;

  const connect = () => {
    ws = new WebSocket(config.wsUrl);
    ws.addEventListener("open", () => {
      retry = 0;
      onStatus("live: connected");
      ws!.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "logsSubscribe",
        params: [{ mentions: [config.worldProgram] }, { commitment: "confirmed" }] }));
      // Helius drops idle sockets after ~10 minutes; ping keeps it alive.
      ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" })), 30_000);
    });
    ws.addEventListener("message", (ev) => {
      const text = typeof ev.data === "string" ? ev.data : "";
      rpc.wsBytes += text.length;
      try {
        const msg = JSON.parse(text) as { method?: string; params?: { result?: { value?: { signature: string; err: unknown } } } };
        const v = msg.params?.result?.value;
        if (msg.method === "logsNotification" && v && !v.err) pipeline.enqueue(v.signature);
      } catch { /* ignore non-JSON */ }
    });
    const reconnect = (why: string) => {
      if (ping) clearInterval(ping);
      if (stopped) return;
      const wait = Math.min(30_000, 1000 * 2 ** retry++);
      onStatus(`live: ${why}, reconnecting in ${wait / 1000}s`);
      setTimeout(connect, wait);
    };
    ws.addEventListener("close", () => reconnect("closed"));
    ws.addEventListener("error", () => { /* close follows */ });
  };
  connect();
  return () => { stopped = true; if (ping) clearInterval(ping); ws?.close(); };
}

/** Sweep: page getSignaturesForAddress forward from the stored head, so nothing is ever missed. */
export async function sweepOnce(rpc: Rpc, stores: Stores, pipeline: Pipeline): Promise<number> {
  const head = await getCursor(stores.ch, "world:head");
  if (!head) {
    // First run: just mark where live coverage starts. History is the backfill's job.
    const latest = await rpc.call<SigInfo[]>("getSignaturesForAddress", [config.worldProgram, { limit: 1, commitment: "confirmed" }]);
    if (latest[0]) await setCursor(stores.ch, "world:head", latest[0].signature);
    return 0;
  }
  let before: string | undefined;
  let newest: string | null = null;
  let added = 0;
  for (let page = 0; page < 20; page++) {
    const opts: Record<string, unknown> = { limit: 1000, commitment: "confirmed" };
    if (head) opts.until = head;
    if (before) opts.before = before;
    const sigs = await rpc.call<SigInfo[]>("getSignaturesForAddress", [config.worldProgram, opts]);
    if (!sigs.length) break;
    newest ??= sigs[0]!.signature;
    for (const s of sigs) if (!s.err && pipeline.enqueue(s.signature)) added++;
    if (!head || sigs.length < 1000) break; // first run: start from now; otherwise stop when caught up
    before = sigs[sigs.length - 1]!.signature;
  }
  if (newest) await setCursor(stores.ch, "world:head", newest);
  return added;
}

/** Backfill: walk backwards from the oldest signature we have (or now) until `sinceUnix`. */
export async function backfill(rpc: Rpc, stores: Stores, pipeline: Pipeline, sinceUnix: number, log: (s: string) => void): Promise<void> {
  let before = (await getCursor(stores.ch, "world:backfill_oldest")) ?? undefined;
  let total = 0;
  for (;;) {
    const opts: Record<string, unknown> = { limit: 1000, commitment: "confirmed" };
    if (before) opts.before = before;
    const sigs = await rpc.call<SigInfo[]>("getSignaturesForAddress", [config.worldProgram, opts]);
    if (!sigs.length) { log("backfill: reached the beginning of history"); break; }
    let reached = false;
    for (const s of sigs) {
      if (s.blockTime && s.blockTime < sinceUnix) { reached = true; break; }
      if (!s.err) { pipeline.enqueue(s.signature); total++; }
    }
    before = sigs[sigs.length - 1]!.signature;
    // Keep the queue bounded so memory stays flat on long backfills.
    while (pipeline.backlog > 3000) await new Promise((r) => setTimeout(r, 250));
    await setCursor(stores.ch, "world:backfill_oldest", before);
    const t = sigs[sigs.length - 1]!.blockTime;
    log(`backfill: queued ${total} so far, now at ${t ? new Date(t * 1000).toISOString() : "?"}`);
    if (reached) break;
  }
  await pipeline.drain();
}
