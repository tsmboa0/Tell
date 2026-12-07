// Helius JSON-RPC client with a token-bucket rate limit, retries and a credit meter.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Credits per call (Helius docs: standard calls 1, getProgramAccounts 10). WebSockets: 2 credits per 0.1 MB. */
const CREDIT_COST: Record<string, number> = { getProgramAccounts: 10 };
export const WS_CREDITS_PER_BYTE = 2 / 100_000;

class RetryableError extends Error {}

export class Rpc {
  private tokens: number;
  private last = Date.now();
  private usage = new Map<string, { calls: number; credits: number }>();
  wsBytes = 0;
  totalCredits = 0;

  constructor(private readonly url: string, private readonly rps: number) {
    this.tokens = rps;
  }

  private async take(): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.tokens = Math.min(this.rps, this.tokens + ((now - this.last) / 1000) * this.rps);
      this.last = now;
      if (this.tokens >= 1) { this.tokens -= 1; return; }
      await sleep(15);
    }
  }

  private meter(method: string): void {
    const c = CREDIT_COST[method] ?? 1;
    const u = this.usage.get(method) ?? { calls: 0, credits: 0 };
    u.calls += 1; u.credits += c;
    this.usage.set(method, u);
    this.totalCredits += c;
  }

  async call<T>(method: string, params: unknown[], attempts = 6): Promise<T> {
    for (let i = 0; ; i++) {
      await this.take();
      this.meter(method);
      try {
        const res = await fetch(this.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
        if (res.status === 429 || res.status >= 500) throw new RetryableError(`HTTP ${res.status}`);
        const body = (await res.json()) as { result?: T; error?: { code: number; message: string } };
        if (body.error) {
          // -32005 node behind, -32007/-32009 slot skipped/missing in long-term storage, -32014 block not available
          if ([-32005, -32014, -32004].includes(body.error.code)) throw new RetryableError(body.error.message);
          throw new Error(`${method}: ${body.error.code} ${body.error.message}`);
        }
        return body.result as T;
      } catch (e) {
        const retry = e instanceof RetryableError || (e as Error).name === "TypeError"; // network errors surface as TypeError
        if (!retry || i >= attempts - 1) throw e;
        await sleep(Math.min(8000, 250 * 2 ** i) + Math.random() * 200);
      }
    }
  }

  /** Usage since the last drain, plus WebSocket bytes converted to credits. */
  drainUsage(): Array<{ method: string; calls: number; credits: number }> {
    const rows = [...this.usage.entries()].map(([method, u]) => ({ method, ...u }));
    if (this.wsBytes > 0) {
      const credits = Math.ceil(this.wsBytes * WS_CREDITS_PER_BYTE);
      rows.push({ method: "websocket", calls: 0, credits });
      this.totalCredits += credits;
      this.wsBytes = 0;
    }
    this.usage.clear();
    return rows;
  }
}
