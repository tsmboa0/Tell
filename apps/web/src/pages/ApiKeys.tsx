// API keys: create and revoke the keys people use to read Tell's data from their own tools. A key is shown once, at
// creation (only its fingerprint is stored). Keys read what a signed-in user sees; managing keys needs a browser session.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Copy, KeyRound, Plus, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import { Skeleton } from "../components/ui";
import { useAuth } from "../lib/auth";
import { ago, utc } from "../lib/format";

const BASE = import.meta.env.BASE_URL;
interface ApiKey { id: string; name: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null }

async function call<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${BASE}api${path}`, { method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Request failed (${r.status})`);
  return j as T;
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400); } catch { /* blocked */ } }}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 text-[12px] text-fg-2 transition hover:text-fg">
      {done ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}{done ? "Copied" : label}
    </button>
  );
}

function RevokeButton({ onRevoke, busy }: { onRevoke: () => void; busy: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t); }, [armed]);
  return (
    <button disabled={busy} onClick={() => (armed ? onRevoke() : setArmed(true))}
      className={`h-7 rounded-lg px-2.5 text-[11.5px] font-medium transition ${armed ? "bg-crit/15 text-crit ring-1 ring-crit/40" : "text-fg-3 hover:bg-white/[0.04] hover:text-crit"}`}>
      {busy ? "Revoking…" : armed ? "Confirm revoke" : "Revoke"}
    </button>
  );
}

export default function ApiKeys() {
  const user = useAuth((s) => s.user); const ready = useAuth((s) => s.ready); const openSignIn = useAuth((s) => s.openSignIn);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["api-keys", user?.id ?? null], enabled: !!user, queryFn: () => call<{ keys: ApiKey[]; max_active: number }>("GET", "/me/api-keys") });
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ key: string; name: string } | null>(null);
  const create = useMutation({
    mutationFn: (n: string) => call<{ key: string; record: ApiKey }>("POST", "/me/api-keys", { name: n }),
    onSuccess: (r) => { setFresh({ key: r.key, name: r.record.name }); setName(""); void qc.invalidateQueries({ queryKey: ["api-keys"] }); },
  });
  const revoke = useMutation({ mutationFn: (id: string) => call("DELETE", `/me/api-keys/${id}`), onSuccess: () => void qc.invalidateQueries({ queryKey: ["api-keys"] }) });
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const apiBase = `${origin}${BASE}api`;
  const example = `curl -H "Authorization: Bearer ${fresh?.key ?? "tell_your_key"}" \\\n  "${apiBase}/intel/search?q=fed"`;

  if (!ready) return <div className="space-y-5"><Skeleton className="h-20 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>;
  if (!user) return (
    <div className="mx-auto mt-10 max-w-[520px] rounded-2xl border border-accent/25 bg-[#0c1219] px-8 py-10 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-accent/40 bg-accent/10 text-accent"><KeyRound className="size-5" /></span>
      <h1 className="mt-4 font-display text-[24px] tracking-[-0.02em] text-fg">API keys</h1>
      <p className="mt-2 text-[13.5px] text-fg-2">Sign in to create keys for Tell's API.</p>
      <button onClick={() => openSignIn("/api-keys")} className="mt-6 inline-flex h-10 items-center rounded-lg bg-accent px-5 text-[13.5px] font-medium text-bg hover:brightness-110">Sign in</button>
    </div>
  );
  const keys = q.data?.keys ?? []; const active = keys.filter((k) => !k.revoked_at).length; const max = q.data?.max_active ?? 10;
  return (
    <div className="mx-auto max-w-[980px] space-y-5 pb-12">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-fg-3"><KeyRound className="size-3 text-accent" />Account</div>
        <h1 className="mt-1 font-display text-[26px] leading-tight tracking-[-0.02em] text-fg">API keys</h1>
        <p className="mt-1.5 max-w-[640px] text-[13.5px] leading-relaxed text-fg-2">Read Tell's data from your own tools. A key sees what you see signed in: markets, wallets, perps, signals and the leaderboard. It can't change your account.</p>
      </div>

      {fresh && (
        <section className="relative overflow-hidden rounded-2xl border border-accent/30 bg-[#0c1219] p-5 shadow-[0_0_44px_-22px_rgba(45,212,191,0.7)]">
          <div className="flex items-center gap-2 text-[13px] font-medium text-fg"><Check className="size-4 text-accent" />“{fresh.name}” is ready</div>
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2.5">
            <code className="num min-w-0 flex-1 select-all truncate text-[13px] text-accent">{fresh.key}</code><CopyButton text={fresh.key} />
          </div>
          <p className="mt-3 flex items-start gap-2 text-[12px] leading-relaxed text-heat-2"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />Copy it now: Tell keeps only a fingerprint, so this key can't be shown again. If you lose it, revoke it and create another.</p>
          <button onClick={() => setFresh(null)} className="mt-3 text-[12px] text-fg-3 hover:text-fg">Done, I've saved it</button>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-white/[0.06] bg-surface">
        <form className="flex flex-wrap items-center gap-3 border-b border-white/[0.05] px-5 py-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(name.trim()); }}>
          <div className="mr-auto">
            <div className="text-[14px] font-medium text-fg">Your keys</div>
            <div className="text-[12px] text-fg-3"><span className="num">{active}</span> of {max} active</div>
          </div>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name, e.g. trading bot" aria-label="Key name"
            className="h-9 w-64 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-[13px] text-fg outline-none placeholder:text-fg-3 focus:border-accent/50" />
          <button type="submit" disabled={!name.trim() || create.isPending || active >= max}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-medium text-bg transition hover:brightness-110 disabled:opacity-40">
            <Plus className="size-4" />{create.isPending ? "Creating…" : "Create key"}
          </button>
          {create.error && <p className="w-full text-[12px] text-crit">{(create.error as Error).message}</p>}
        </form>
        {q.isLoading ? <div className="p-5"><Skeleton className="h-24 rounded-xl" /></div> : !keys.length ? (
          <div className="px-5 py-10 text-center text-[13px] text-fg-3">No keys yet. Name one above to create it.</div>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="text-left text-[10px] uppercase tracking-[0.12em] text-fg-3">
              <tr><th className="py-2.5 pl-5 font-medium">Name</th><th className="font-medium">Key</th><th className="font-medium">Created</th><th className="font-medium">Last used</th><th className="font-medium">Status</th><th /></tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className={`border-t border-white/[0.04] ${k.revoked_at ? "opacity-50" : ""}`}>
                  <td className="py-3 pl-5 text-fg">{k.name}</td>
                  <td><code className="num text-[12px] text-fg-2">{k.prefix}…</code></td>
                  <td className="text-fg-3" title={utc(k.created_at)}>{ago(k.created_at)}</td>
                  <td className="text-fg-3">{k.last_used_at ? ago(k.last_used_at) : "never"}</td>
                  <td>{k.revoked_at ? <span className="text-[11.5px] text-fg-3">Revoked {ago(k.revoked_at)}</span>
                    : <span className="inline-flex items-center gap-1.5 text-[11.5px] text-good"><span className="size-1.5 rounded-full bg-good" />Active</span>}</td>
                  <td className="pr-4 text-right">{!k.revoked_at && <RevokeButton busy={revoke.isPending && revoke.variables === k.id} onRevoke={() => revoke.mutate(k.id)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded-2xl border border-white/[0.06] bg-surface p-5">
        <div className="flex items-center gap-2 text-[14px] font-medium text-fg"><Terminal className="size-4 text-accent" />Quick start</div>
        <p className="mt-1.5 text-[12.5px] text-fg-3">Send the key as a bearer token. Every endpoint returns JSON.</p>
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-white/[0.08] bg-black/30 px-4 py-3">
          <pre className="num min-w-0 flex-1 overflow-x-auto whitespace-pre text-[12px] leading-relaxed text-fg-2">{example}</pre><CopyButton text={example.replace("\\\n  ", "")} />
        </div>
        <ul className="mt-4 grid gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-2">
          {([
            ["/intel/search?q={query}", "markets, perps and wallets matching a query"],
            ["/intel/market/{id}", "a market: the read, flow map, signals, models"],
            ["/intel/wallet/{address}", "a wallet: PnL, skill, positions, signals"],
            ["/intel/wallet-perps/{address}", "a wallet's perps: positions, liquidation levels"],
            ["/intel/perp/{market}", "a perp market, e.g. SOL-PERP"],
            ["/leaderboard · /leaderboard/perps", "the most skilled wallets"],
          ] as const).map(([path, what]) => (
            <li key={path} className="flex min-w-0 flex-col"><code className="num truncate text-fg"><span className="text-accent">GET</span> {path}</code><span className="text-fg-3">{what}</span></li>
          ))}
        </ul>
        <p className="mt-4 text-[11.5px] text-fg-3">Base URL <code className="num text-fg-2">{apiBase}</code>. Treat keys like passwords: keep them out of code you share, and revoke any you think leaked.</p>
      </section>
    </div>
  );
}
