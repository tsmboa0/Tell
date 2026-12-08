// App shell: navigation, ⌘K search, data freshness. Tell is dark-only.
import { useAuth } from "../lib/auth";
import { BetaBanner } from "./BetaBanner";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { useSearch, useStatus } from "../lib/api";
import { AccountMenu } from "./AccountMenu";
import { SignInModal } from "./SignInModal";
import { PublicHeader } from "./PublicHeader";
import { ago } from "../lib/format";
import { CategoryChip, VenueChip } from "./ui";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} aria-label="Tell">
      <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
        <path d="M14 5.5h13v5h-8v17h-5z" fill="var(--fg)" />
        <circle cx="7.5" cy="8" r="3.5" fill="var(--accent)" />
      </svg>
      <span className="font-display text-xl font-semibold tracking-[-0.02em] text-fg">tell</span>
    </span>
  );
}

const NAV = [
  { to: "/pulse", label: "Pulse", end: true },
  { to: "/signals", label: "Signals" },
  { to: "/markets", label: "Markets" },
  { to: "/leaderboard", label: "Leaderboard" },
  { to: "/portfolio", label: "Portfolio" },
  { to: "/ledger", label: "Ledger" },
];

function Freshness() {
  const { data, isError, dataUpdatedAt } = useStatus();
  // offline only when nothing has worked for a minute (a deploy restart takes a few seconds)
  if (isError && (!data || Date.now() - dataUpdatedAt > 60_000)) return <span className="inline-flex items-center gap-1.5 text-xs text-crit"><span className="size-2 rounded-full bg-crit" aria-hidden />API offline</span>;
  if (!data) return null;
  const lags = Object.values(data.venues).map((v) => (v.last_trade ? (Date.now() - new Date(v.last_trade).getTime()) / 1000 : Infinity));
  const worst = Math.max(...lags);
  const ok = worst < 600;
  return (
    <span className="hidden items-center gap-1.5 text-xs text-fg-3 md:inline-flex" title={Object.entries(data.venues).map(([k, v]) => `${k}: last trade ${ago(v.last_trade)}`).join("\n")}>
      <span aria-hidden className={`size-2 rounded-full ${ok ? "bg-good" : "bg-warn"}`} />
      {ok ? "Live" : "Delayed"}
    </span>
  );
}


function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  const { data, isFetching } = useSearch(q);
  const results = q.trim().length >= 2 ? data?.results ?? [] : [];
  useEffect(() => { if (open) { setQ(""); setActive(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => setActive(0), [q]);
  if (!open) return null;
  const go = (r: (typeof results)[number]) => {
    onClose();
    nav(r.kind === "wallet" ? `/w/${r.id}` : r.kind === "signal" ? `/signals/${r.id}` : `/m/${encodeURIComponent(r.id)}`);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Search" className="w-full max-w-xl overflow-hidden rounded-xl border border-line-2 bg-surface shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="size-4 text-fg-3" aria-hidden />
          <label htmlFor="search-input" className="sr-only">Search markets, wallets or signal ids</label>
          <input id="search-input" ref={input} value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" spellCheck={false}
            placeholder="Search markets, paste a wallet address or a signal id"
            className="h-12 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3"
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
              if (e.key === "Enter" && results[active]) go(results[active]!);
            }} />
          <kbd className="rounded border border-line px-1.5 text-[10px] text-fg-3">Esc</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto py-1" role="listbox" aria-label="Results">
          {q.trim().length < 2 && <li className="px-4 py-6 text-center text-sm text-fg-3">Type at least 2 characters.</li>}
          {q.trim().length >= 2 && !isFetching && results.length === 0 && <li className="px-4 py-6 text-center text-sm text-fg-3">No matches for “{q}”.</li>}
          {results.map((r, i) => (
            <li key={`${r.kind}:${r.id}`} role="option" aria-selected={i === active}>
              <button onMouseEnter={() => setActive(i)} onClick={() => go(r)} className={`flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm ${i === active ? "bg-surface-2" : ""}`}>
                <span className="w-14 shrink-0 text-[11px] uppercase tracking-wide text-fg-3">{r.kind}</span>
                <span className="min-w-0 flex-1 truncate text-fg">{r.label}</span>
                <VenueChip venue={r.venue} /><CategoryChip category={r.category} />
                {r.status && r.status !== "open" && <span className="text-[11px] text-fg-3">{r.status}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function Layout() {
  const [searchOpen, setSearchOpen] = useState(false);
  const user = useAuth((s) => s.user);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen((o) => !o); }
      if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">Skip to content</a>
      <BetaBanner />
      {user ? (
      <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-4 px-4">
          <Link to="/" className="shrink-0 rounded-md"><Logo /></Link>
          <nav aria-label="Main" data-tour="nav" className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}
                className={({ isActive }) => `whitespace-nowrap rounded-md px-2.5 py-2 text-sm transition-colors ${isActive ? "bg-surface-2 text-fg" : "text-fg-3 hover:text-fg"}`}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Freshness />
            <button onClick={() => setSearchOpen(true)} className="flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm text-fg-3 hover:border-line-2 hover:text-fg-2" aria-label="Search (Command K)">
              <Search className="size-4" aria-hidden /><span className="hidden lg:inline">Search</span>
              <kbd className="hidden rounded border border-line px-1 text-[10px] lg:inline">⌘K</kbd>
            </button>
            <AccountMenu compact />
          </div>
        </div>
      </header>
      ) : <PublicHeader onSearch={() => setSearchOpen(true)} />}
      <main id="main" className="mx-auto max-w-[1440px] overflow-x-clip px-4 py-6">
        <Outlet />
      </main>
      <footer className="mx-auto max-w-[1440px] px-4 pb-8 pt-4 text-xs text-fg-3">
        Every market has a <span className="text-accent">tell.</span> Intelligence only: Tell never trades, holds funds or gives financial advice.
      </footer>
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
      <SignInModal />
    </div>
  );
}
