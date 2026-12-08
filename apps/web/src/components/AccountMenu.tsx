// Nav account area: Sign up / Sign in when signed out; an account menu (identities, connect wallet, sign out) when in.
import { Briefcase, Check, Compass, KeyRound, LayoutDashboard, LogOut, Wallet } from "lucide-react";
import { startTour, TOUR_KEY } from "./Tour";
import { Link, useLocation, useNavigate } from "react-router";
import { useEffect, useRef, useState } from "react";
import { userLabel, useAuth } from "../lib/auth";
import { Glyph } from "./Addr";

export function AccountMenu({ compact = false }: { compact?: boolean }) {
  const { user, ready, openSignIn, signOut } = useAuth();
  const loc = useLocation(); const nav = useNavigate(); const onDashboard = loc.pathname.startsWith("/pulse");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!ready) return <span className="h-8 w-[150px]" aria-hidden />;
  if (!user) return (
    <>
      {!compact && <button onClick={() => openSignIn(null, "signup")} className="rounded-md px-3 py-2 text-[13.5px] text-fg-3 transition-colors hover:text-fg">Sign up</button>}
      <button onClick={() => openSignIn(null)} className="h-8 rounded-md bg-accent px-3.5 text-[13px] font-medium text-bg transition hover:brightness-110">Sign in</button>
    </>
  );

  const google = user.identities.find((i) => i.kind === "google");
  const wallets = user.identities.filter((i) => i.kind !== "google");
  return (
    <div ref={ref} className="relative flex items-center gap-2">
      {!onDashboard && (
        <Link to="/pulse" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-[13px] font-medium text-bg transition hover:brightness-110">
          <LayoutDashboard className="size-3.5" aria-hidden />Dashboard
        </Link>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Account"
        className="flex h-8 items-center gap-2 rounded-md border border-line-2/80 bg-surface/50 pl-1 pr-2.5 text-[13px] text-fg backdrop-blur transition hover:border-fg-3">
        {user.avatar_url ? <img src={user.avatar_url} alt="" referrerPolicy="no-referrer" className="size-6 rounded-[5px]" />
          : <span className="grid size-6 place-items-center"><Glyph address={wallets[0]?.subject ?? user.id} size={20} /></span>}
        <span className="max-w-[140px] truncate">{userLabel(user)}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-line-2 bg-surface p-2 text-[13px] shadow-2xl" role="menu">
          <div className="px-2.5 py-2">
            <div className="truncate text-fg">{userLabel(user)}</div>
            <div className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-3">{user.plan} plan</div>
          </div>
          <div className="my-1 h-px bg-line" />
          <div className="space-y-0.5 px-1 py-1">
            <div className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-fg-2">
              <span className="w-16 text-[11px] text-fg-3">Google</span>
              {google ? <><span className="flex-1 truncate">{user.email ?? "Connected"}</span><Check className="size-3.5 text-good" aria-hidden /></> : <span className="flex-1 text-fg-3">Not connected</span>}
            </div>
            {wallets.map((w) => (
              <div key={w.subject} className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-fg-2">
                <span className="w-16 text-[11px] text-fg-3">{w.kind === "solana" ? "Solana" : "EVM"}</span>
                <span className="num flex-1 truncate text-[12px]">{w.subject.slice(0, 6)}…{w.subject.slice(-4)}</span><Check className="size-3.5 text-good" aria-hidden />
              </div>
            ))}
          </div>
          <div className="my-1 h-px bg-line" />
          <Link role="menuitem" to="/portfolio" onClick={() => setOpen(false)} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-fg-2 hover:bg-surface-2 hover:text-fg">
            <Briefcase className="size-4" aria-hidden />Portfolio
          </Link>
          <button role="menuitem" onClick={() => { setOpen(false); try { localStorage.removeItem(TOUR_KEY); } catch { /* private mode */ } if (loc.pathname.startsWith("/pulse")) startTour(); else nav("/pulse"); }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-fg-2 hover:bg-surface-2 hover:text-fg">
            <Compass className="size-4" aria-hidden />Take the tour
          </button>
          <Link role="menuitem" to="/api-keys" onClick={() => setOpen(false)} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-fg-2 hover:bg-surface-2 hover:text-fg">
            <KeyRound className="size-4" aria-hidden />API keys
          </Link>
          <button role="menuitem" onClick={() => { setOpen(false); openSignIn(`${loc.pathname}${loc.search}`); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-fg-2 hover:bg-surface-2 hover:text-fg">
            <Wallet className="size-4" aria-hidden />{wallets.length ? "Connect another wallet" : "Connect a wallet"}
          </button>
          <button role="menuitem" onClick={() => { setOpen(false); void signOut(); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-fg-2 hover:bg-surface-2 hover:text-fg">
            <LogOut className="size-4" aria-hidden />Sign out
          </button>
        </div>
      )}
    </div>
  );
}
