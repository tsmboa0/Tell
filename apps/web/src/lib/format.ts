// Number and time formatting (PLAN.md §20.4). Every number on screen goes through here.

export function cents(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return "–";
  const c = p * 100;
  const half = Math.round(c * 2) / 2;   // 0.5¢ resolution near the ends (PLAN.md §20.4)
  if ((c > 0 && c < 1) || (c > 99 && c < 100)) return half <= 0 ? "0¢" : half >= 100 ? "100¢" : `${half.toFixed(1)}¢`;
  return `${Math.round(c)}¢`;
}

export function usd(x: number | null | undefined, opts: { exact?: boolean } = {}): string {
  if (x == null || !Number.isFinite(x)) return "–";
  const a = Math.abs(x); const s = x < 0 ? "−" : "";
  if (!opts.exact) {
    if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(1)}B`;
    if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)}M`;
    if (a >= 1e4) return `${s}$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  }
  if (a < 10 && a > 0) return `${s}$${a.toFixed(2)}`;
  return `${s}$${Math.round(a).toLocaleString("en-US")}`;
}

export function int(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return "–";
  if (Math.abs(x) >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
  if (Math.abs(x) >= 1e4) return `${(x / 1e3).toFixed(0)}k`;
  return Math.round(x).toLocaleString("en-US");
}

export function pct(x: number | null | undefined, signed = false): string {
  if (x == null || !Number.isFinite(x)) return "–";
  const v = x * 100; const a = Math.abs(v);
  const body = a < 10 ? a.toFixed(1) : Math.round(a).toString();
  return `${v < 0 ? "−" : signed && v > 0 ? "+" : ""}${body}%`;
}

/** Signed price move in cents: +12¢ / −3¢. */
export function move(d: number | null | undefined): string {
  if (d == null || !Number.isFinite(d)) return "–";
  const c = Math.round(d * 100);
  return c === 0 ? "0¢" : `${c > 0 ? "+" : "−"}${Math.abs(c)}¢`;
}

export function short(addr: string | null | undefined, n = 4): string {
  if (!addr) return "–";
  return addr.length <= n * 2 + 1 ? addr : `${addr.slice(0, n)}…${addr.slice(-n)}`;
}

export function ago(t: string | number | Date | null | undefined): string {
  if (!t) return "–";
  const s = (Date.now() - new Date(t).getTime()) / 1000;
  if (s < 0) return "just now";
  if (s < 60) return `${Math.max(1, Math.round(s))}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 60) return `${Math.round(s / 86400)}d ago`;
  return new Date(t).toISOString().slice(0, 10);
}

export function until(t: string | number | Date | null | undefined): string {
  if (!t) return "–";
  const s = (new Date(t).getTime() - Date.now()) / 1000;
  if (s <= 0) return "ended";
  if (s < 3600) return `in ${Math.round(s / 60)}m`;
  if (s < 86400 * 2) return `in ${Math.round(s / 3600)}h`;
  return `in ${Math.round(s / 86400)}d`;
}

export function utc(t: string | number | Date | null | undefined): string {
  if (!t) return "–";
  return new Date(t).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

/** Title shown for a market id when the question is missing. */
export function marketTitle(question: string | null | undefined, id: string): string {
  if (question) return question;
  const m = /^updown:([A-Z]+):(\d+):(\d+)$/.exec(id);
  if (m) return `${m[1]} up or down, ${new Date(Number(m[2]) * 1000).toISOString().slice(11, 16)}–${new Date(Number(m[3]) * 1000).toISOString().slice(11, 16)} UTC`;
  return short(id, 6);
}

export const VENUE_LABEL: Record<string, string> = { world: "World", polymarket: "Polymarket" };

export const TYPE_LABEL: Record<string, string> = {
  unusual_flow: "Unusual flow",
  fresh_wallet_large_bet: "Fresh wallet, large bet",
  cluster_accumulation: "Linked wallets accumulating",
  smart_money_move: "Smart-money move",
  smart_crowd_divergence: "Smart money vs crowd",
};

export const CATEGORY_LABEL: Record<string, string> = {
  sports: "Sports", politics: "Politics", crypto: "Crypto", economics: "Economics", awards: "Awards", other: "Other",
};
