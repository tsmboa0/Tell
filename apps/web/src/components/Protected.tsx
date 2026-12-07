// Pages that need a signed-in user. A direct link while signed out shows a gate (a glass card over a blurred preview of
// the app) and opens sign-in straight away; after signing in, the visitor lands on the page they asked for.
// Public on purpose: the homepage, search, market / wallet / perps pages (they have their own signed-out view), the
// Ledger and individual signals (anyone must be able to verify the record).
import { Lock, LogIn } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { useLocation } from "react-router";
import { useAuth } from "../lib/auth";
import { Skeleton } from "./ui";

function Glimpse() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 select-none space-y-4 p-6 opacity-90 blur-[6px]">
      <div className="grid grid-cols-4 gap-3">{[0, 1, 2, 3].map((k) => <div key={k} className="h-28 rounded-2xl border border-white/[0.06] bg-surface p-4"><div className="h-3 w-20 rounded bg-white/10" /><div className="mt-3 h-6 w-28 rounded bg-white/15" /><div className="mt-4 flex h-6 items-end gap-1">{Array.from({ length: 14 }, (_, i) => <span key={i} className="flex-1 rounded-sm bg-accent/40" style={{ height: `${30 + ((i * 37) % 70)}%` }} />)}</div></div>)}</div>
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2 h-[340px] rounded-2xl border border-white/[0.06] bg-surface p-5">
          <svg viewBox="0 0 600 300" className="h-full w-full">{Array.from({ length: 9 }, (_, i) => <path key={i} d={`M60,${60 + (i % 4) * 60} C300,${40 + i * 25} 300,${30 + i * 28} 540,${30 + i * 28}`} fill="none" stroke={i % 3 ? "var(--yes)" : "var(--no)"} strokeOpacity={0.45} strokeWidth={6 + (i % 3) * 5} />)}</svg>
        </div>
        <div className="h-[340px] space-y-3 rounded-2xl border border-white/[0.06] bg-surface p-5">{[0, 1, 2, 3, 4, 5].map((k) => <div key={k} className="h-10 rounded-lg bg-white/[0.05]" />)}</div>
      </div>
    </div>
  );
}

export function Protected({ title, children }: { title: string; children: ReactNode }) {
  const user = useAuth((s) => s.user); const ready = useAuth((s) => s.ready); const openSignIn = useAuth((s) => s.openSignIn);
  const loc = useLocation(); const here = `${loc.pathname}${loc.search}`;
  useEffect(() => { if (ready && !user) openSignIn(here); }, [ready, user]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return <div className="space-y-4"><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-[420px] rounded-2xl" /></div>;
  if (user) return <>{children}</>;
  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/[0.06] bg-bg" style={{ minHeight: "calc(100vh - 160px)" }}>
      <Glimpse />
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(11,15,20,0.3),rgba(11,15,20,0.82)_75%)]" />
      <div className="relative flex items-center justify-center px-6 py-16" style={{ minHeight: "calc(100vh - 160px)" }}>
        <div className="w-full max-w-[380px] rounded-2xl border border-white/[0.09] bg-[#0c1219]/80 p-6 text-center shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95),0_0_0_1px_rgba(45,212,191,0.06)] backdrop-blur-xl">
          <span className="mx-auto grid size-10 place-items-center rounded-xl border border-accent/30 bg-accent/10 text-accent"><Lock className="size-[18px]" /></span>
          <h1 className="mt-3 font-display text-[20px] font-semibold tracking-tight text-fg">Sign in to open {title}</h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-fg-3">Free with a wallet or Google. You'll land right back here.</p>
          <button onClick={() => openSignIn(here)} className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[13.5px] font-medium text-bg shadow-[0_10px_30px_-12px_rgba(45,212,191,0.7)] transition hover:brightness-110">
            <LogIn className="size-4" />Sign in
          </button>
        </div>
      </div>
    </div>
  );
}
