// Hero search, after Arkham's: a real search box whose placeholder types itself, cycling a prediction-market question,
// a perps pair, then a wallet address (Solana and Polygon in turn), above a short "Trending" list (a market, a perp,
// a wallet). The card sits in a faint outer frame and fades out at the bottom, under the logo row.
// Typing searches live; Enter or a click opens the result (through sign-in when needed).
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "../components/Addr";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { get } from "../lib/api";
import { useRequireAuth } from "../lib/auth";

const BASE = import.meta.env.BASE_URL;

export interface Trending { market: { id: string; question: string } | null; polygon_wallet: string | null; solana_wallet: string | null }

/** Typewriter over a list: type a prompt, hold it, clear it, pause, next. */
function usePromptCycle(prompts: string[], paused: boolean) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (paused || !prompts.length) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setText(prompts[0]!); return; }
    let i = 0, n = 0, timer = 0; let alive = true;
    const step = () => {
      if (!alive) return;
      const p = prompts[i % prompts.length]!;
      if (n < p.length) { n++; setText(p.slice(0, n)); timer = window.setTimeout(step, p.length > 30 ? 32 : 70); }       // typing (addresses type faster)
      else timer = window.setTimeout(() => { setText(""); n = 0; i++; timer = window.setTimeout(step, 450); }, 2600); // hold, clear, pause
    };
    timer = window.setTimeout(step, 600);
    return () => { alive = false; clearTimeout(timer); };
  }, [prompts, paused]);
  return text;
}

type Row = { kind: "market" | "perp" | "wallet" | "signal"; id: string; label: string; meta: string; icon: React.ReactNode };

// prediction markets: World and Polymarket side by side (World in front)
const MarketIcon = () => (
  <span className="flex items-center">
    <img src={`${BASE}brand/sources/world.png`} alt="" className="relative z-10 size-[18px] rounded-full ring-2 ring-surface" />
    <img src={`${BASE}brand/sources/polymarket.png`} alt="" className="-ml-[6px] size-[18px] rounded-full ring-2 ring-surface" />
  </span>
);
const PerpIcon = () => (
  <span className="relative flex size-[18px] items-center justify-center rounded-full bg-[#14151a] ring-1 ring-white/10">
    <svg viewBox="0 0 24 24" className="size-3" aria-hidden><defs><linearGradient id="sol-p" x1="0" x2="1" y1="1" y2="0"><stop offset="0" stopColor="#9945FF" /><stop offset="1" stopColor="#14F195" /></linearGradient></defs>
      <path fill="url(#sol-p)" d="M4.2 17.3a.7.7 0 0 1 .5-.2h17.2c.3 0 .5.4.3.6l-3.4 3.4a.7.7 0 0 1-.5.2H1.1c-.3 0-.5-.4-.3-.6zm0-12.8a.7.7 0 0 1 .5-.2h17.2c.3 0 .5.4.3.6l-3.4 3.4a.7.7 0 0 1-.5.2H1.1c-.3 0-.5-.4-.3-.6zm14.6 6.3a.7.7 0 0 0-.5-.2H1.1c-.3 0-.5.4-.3.6l3.4 3.4c.1.1.3.2.5.2h17.2c.3 0 .5-.4.3-.6z" /></svg>
  </span>
);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

interface Suggest {
  markets: Array<{ id: string; focus: string | null; title: string; outcome: string | null; image: string | null; venue: string; category: string | null; status: string; outcomes: number; volume: number; on_world?: boolean }>;
  perps: Array<{ market: string; venues: string[]; vol24: number; trades: number }>;
  wallets: Array<{ address: string; chain: string; venues: string[]; skill_pct: number | null; markets: number | null; pnl: number | null }>;
  perps_first?: boolean;
}
type Pick = { kind: "market"; m: Suggest["markets"][number] } | { kind: "perp"; p: Suggest["perps"][number] } | { kind: "wallet"; w: Suggest["wallets"][number] };

const money = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x)}`);
const VENUE_NAME: Record<string, string> = { jupiter: "Jupiter", phoenix: "Phoenix", velocity: "Velocity", polymarket: "Polymarket", world: "World" };

/** Debounce a value: the panel queries once typing pauses, so it feels instant without flickering per keystroke. */
function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

function EventThumb({ src, venue }: { src: string | null; venue: string }) {
  const [bad, setBad] = useState(false);
  return (
    <span className="relative size-9 shrink-0">
      {src && !bad ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} className="size-9 rounded-[10px] object-cover ring-1 ring-white/10" />
        : <span className="grid size-9 place-items-center rounded-[10px] bg-white/[0.04] ring-1 ring-white/10"><MarketIcon /></span>}
      <img src={`${BASE}brand/sources/${venue === "world" ? "world" : "polymarket"}.png`} alt="" className="absolute -bottom-1 -right-1 size-4 rounded-full ring-2 ring-[#0c1219]" />
    </span>
  );
}

/** Bold the parts of a title that match what was typed (words and simple stems). */
function Hi({ text, q }: { text: string; q: string }) {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length >= 2).flatMap((w) => [w, w.replace(/(ies|es|s)$/, "")]).filter((w) => w.length >= 2);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${[...new Set(words)].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded-sm bg-transparent font-semibold text-accent">{part}</mark> : <span key={i}>{part}</span>))}</>;
}

export function HeroSearch({ trending }: { trending: Trending | undefined }) {
  const [q, setQ] = useState("");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const requireAuth = useRequireAuth();
  const nav = useNavigate();

  const market = trending?.market?.question ?? "Will the Fed cut rates in January?";
  const sol = trending?.solana_wallet ?? null, poly = trending?.polygon_wallet ?? null;
  // cycle: market question -> perps pair -> wallet (alternating Solana / Polygon on each pass)
  const prompts = useMemo(() => {
    const wallets = [sol, poly].filter(Boolean) as string[];
    if (!wallets.length) return [market, "SOL-PERP"];
    return wallets.flatMap((w) => [market, "SOL-PERP", w]);
  }, [market, sol, poly]);
  const typed = usePromptCycle(prompts, focused || q.length > 0);

  const trendingRows: Row[] = [
    trending?.market ? { kind: "market", id: trending.market.id, label: trending.market.question, meta: "Market", icon: <MarketIcon /> }
      : { kind: "market", id: "", label: market, meta: "Market", icon: <MarketIcon /> },
    { kind: "perp", id: "SOL-PERP", label: "SOL-PERP", meta: "Perp", icon: <PerpIcon /> },
    ...(sol || poly ? [{ kind: "wallet" as const, id: (sol ?? poly)!, label: short((sol ?? poly)!), meta: "Wallet", icon: <Glyph address={(sol ?? poly)!} size={18} /> }] : []),
  ];

  // suggestions: grouped, flattened for keyboard navigation (markets, then perps, then wallets)
  const dq = useDebounced(q.trim(), 180);
  const search = useQuery({
    queryKey: ["suggest", dq], enabled: dq.length >= 2, staleTime: 60_000, placeholderData: (prev) => prev,
    queryFn: () => get<Suggest>(`/intel/search?q=${encodeURIComponent(dq)}`),
  });
  const typing = q.trim().length >= 2;
  const sug = search.data;
  const mk = sug?.markets.map((m) => ({ kind: "market" as const, m })) ?? []; const pp = sug?.perps.map((p) => ({ kind: "perp" as const, p })) ?? [];
  const picks: Pick[] = typing && sug ? [...sug.wallets.map((w) => ({ kind: "wallet" as const, w })), ...(sug.perps_first ? [...pp, ...mk] : [...mk, ...pp])] : [];
  const panelOpen = typing && focused;
  useEffect(() => setActive(0), [dq]);
  const wrap = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ left: number; top?: number; bottom?: number; width: number; maxH: number; attached: boolean } | null>(null);
  useEffect(() => {
    if (!panelOpen || !wrap.current) { setRect(null); return; }
    // never move the page: the results attach under the input, over the Trending list (the box seems to grow);
    // only when there's almost no room below do they open above it
    const place = () => {
      const r = wrap.current!.getBoundingClientRect(); const top = r.top + 59; const below = window.innerHeight - top - 10;
      setRect(below >= 200 ? { left: r.left, top, width: r.width, maxH: below, attached: true } : { left: r.left, bottom: window.innerHeight - r.top + 8, width: r.width, maxH: r.top - 20, attached: false });
    };
    place();
    window.addEventListener("scroll", place, { passive: true }); window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", place); window.removeEventListener("resize", place); };
  }, [panelOpen]);
  // the nav search bar and the "/" key focus this box
  useEffect(() => {
    const focus = () => { window.scrollTo({ top: 0, behavior: "smooth" }); setTimeout(() => input.current?.focus(), 250); };
    const key = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); focus(); } };
    window.addEventListener("tell:focus-search", focus); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("tell:focus-search", focus); window.removeEventListener("keydown", key); };
  }, []);

  // market pages have their own signed-out view, so they open directly; wallet pages ask to sign in first
  const openPick = (x: Pick) => {
    if (x.kind === "market") nav(`/m/${encodeURIComponent(x.m.id)}${x.m.focus ? `?focus=${encodeURIComponent(x.m.focus)}` : ""}`);
    else if (x.kind === "wallet") nav(`/w/${x.w.address}`);   // wallet pages have their own signed-out view too
    else nav(`/p/${x.p.market}`);
  };
  const openRow = (r: Row) => {
    if (r.kind === "market" && r.id) nav(`/m/${encodeURIComponent(r.id)}`);
    else if (r.kind === "wallet") nav(`/w/${r.id}`);
    else if (r.kind === "perp") nav(`/p/${r.id}`);
    else requireAuth("/pulse");
  };

  const groupTitle = (k: Pick["kind"]) => (k === "market" ? "Markets" : k === "perp" ? "Perps" : "Wallets");

  return (
    <div ref={wrap} data-quiet className={`relative mx-auto w-full max-w-[680px] ${panelOpen ? "z-50" : ""}`}>
      {/* faint outer frame, as on Arkham */}
      <div aria-hidden className="pointer-events-none absolute -inset-x-4 -top-4 bottom-0 rounded-[26px] border border-accent/40 bg-accent/[0.03] shadow-[0_0_44px_-10px_rgba(45,212,191,0.45),inset_0_0_24px_-12px_rgba(45,212,191,0.35)]"
        style={{ maskImage: "linear-gradient(to bottom, #000 40%, transparent 100%)", WebkitMaskImage: "linear-gradient(to bottom, #000 40%, transparent 100%)" }} />
      <div className="relative overflow-hidden rounded-[18px] border border-white/[0.08] bg-[color-mix(in_oklab,var(--surface)_72%,transparent)] backdrop-blur-xl"
        style={{ maskImage: "linear-gradient(to bottom, #000 58%, rgba(0,0,0,0.22) 84%, transparent 100%)", WebkitMaskImage: "linear-gradient(to bottom, #000 58%, rgba(0,0,0,0.22) 84%, transparent 100%)" }}>
        <label data-tour="search" className="flex h-[58px] cursor-text items-center gap-3 px-5" onClick={() => input.current?.focus()}>
          <Search className="size-4 shrink-0 text-fg-3" aria-hidden />
          <span className="relative flex min-w-0 flex-1 items-center">
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              aria-label="Search markets, perps and wallets" autoComplete="off" spellCheck={false} role="combobox" aria-expanded={panelOpen} aria-controls="hero-suggest"
              onKeyDown={(e) => {
                const n = panelOpen ? picks.length : trendingRows.length;
                if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(n - 1, a + 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
                if (e.key === "Enter") { if (panelOpen) { if (picks[active]) openPick(picks[active]!); } else if (trendingRows[active]) openRow(trendingRows[active]!); }
                if (e.key === "Escape") { setQ(""); input.current?.blur(); }
              }}
              className="w-full bg-transparent text-[15px] text-fg caret-fg outline-none focus:outline-none focus-visible:outline-none" />
            {!q && (
              <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 flex max-w-full items-center text-[15px] text-fg-3">
                {!focused && <span className="mr-px inline-block h-[17px] w-px animate-[blink_1.05s_steps(2,start)_infinite] bg-fg/80" />}
                <span className="truncate">{focused ? "Search markets, perps and wallets" : typed}</span>
              </span>
            )}
            {typing && search.isFetching && <span className="absolute right-0 size-3.5 animate-spin rounded-full border-[1.5px] border-accent/25 border-t-accent" aria-hidden />}
          </span>
        </label>
        <div className="h-px bg-white/[0.06]" />
        <div className="px-5 pb-2 pt-5 text-left font-mono text-[10.5px] uppercase tracking-[0.12em] text-fg-3">Trending</div>
        <ul className="px-2.5 pb-11" role="listbox" aria-label="Trending">
          {trendingRows.map((r, i) => (
            <li key={`${r.kind}:${r.id}:${i}`} role="option" aria-selected={!panelOpen && i === active}>
              <button onClick={() => openRow(r)} onMouseEnter={() => setActive(i)}
                className={`flex h-[48px] w-full items-center gap-3 rounded-[9px] px-2.5 text-left transition-colors ${!panelOpen && i === active ? "bg-white/[0.045]" : ""}`}>
                <span className="flex w-[30px] shrink-0 items-center">{r.icon}</span>
                <span className={`min-w-0 flex-1 truncate text-[14px] ${!panelOpen && i === active ? "text-fg" : "text-fg/85"}`}>{r.label}</span>
                <span className="shrink-0 text-[13px] text-fg-3">{r.meta}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* suggestions: open under the input while typing */}
      {panelOpen && rect && createPortal(
        <div id="hero-suggest" role="listbox" aria-label="Suggestions" onMouseDown={(e) => e.preventDefault()}
          style={{ position: "fixed", left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width }}
          className={`z-[70] overflow-hidden border border-white/10 bg-[#0c1219] text-left shadow-[0_24px_70px_-20px_rgba(0,0,0,0.85)] ${rect.attached ? "rounded-b-[18px] border-t-white/[0.06]" : "slide-in rounded-2xl"}`}>
          {/* still searching (the debounce hasn't fired yet, or the request is in flight): never "No matches" before an answer */}
          {!picks.length && (dq !== q.trim() || search.isFetching) ? (
            <div className="space-y-2 p-3">{[0, 1, 2].map((i) => <div key={i} className="flex items-center gap-3 p-1.5"><span className="skeleton size-9 rounded-[10px]" /><span className="skeleton h-3.5 flex-1 rounded" /></div>)}</div>
          ) : !picks.length ? (
            <div className="px-5 py-6 text-[13.5px] text-fg-3">No matches for “{q.trim()}”. Try a market question, a ticker like <span className="text-fg-2">SOL</span>, or paste a wallet address.</div>
          ) : (
            <ul className="overflow-y-auto p-2" style={{ maxHeight: Math.max(150, Math.min(440, rect.maxH - (rect.maxH >= 320 ? 36 : 2))) }}>
              {picks.map((x, i) => {
                const first = i === 0 || picks[i - 1]!.kind !== x.kind; const on = i === active;
                return (
                  <li key={i} role="option" aria-selected={on}>
                    {first && <div className="px-3 pb-1 pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-3">{groupTitle(x.kind)}</div>}
                    <button onClick={() => openPick(x)} onMouseEnter={() => setActive(i)}
                      className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${on ? "bg-white/[0.05]" : ""}`}>
                      {x.kind === "market" ? (
                        <>
                          <EventThumb src={x.m.image} venue={x.m.venue} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13.5px] text-fg"><Hi text={x.m.title} q={dq} /></span>
                            <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-fg-3">
                              {x.m.outcome && <span className="truncate rounded-full bg-accent/10 px-1.5 text-accent">{x.m.outcome}</span>}
                              <span>{VENUE_NAME[x.m.venue] ?? x.m.venue}</span>
                              {x.m.outcomes > 1 && <span>· {x.m.outcomes} outcomes</span>}
                              {x.m.volume > 0 && <span>· {money(x.m.volume)}</span>}
                              {x.m.on_world && x.m.venue !== "world" && <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-1.5 text-[10.5px] text-fg-2"><img src={`${BASE}brand/sources/world.png`} alt="" className="size-3 rounded-full" />On World</span>}
                              {x.m.status !== "open" && <span className="rounded bg-white/[0.06] px-1 text-[10px] uppercase tracking-wide">{x.m.status}</span>}
                            </span>
                          </span>
                        </>
                      ) : x.kind === "perp" ? (
                        <>
                          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-white/[0.04] ring-1 ring-white/10"><PerpIcon /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13.5px] text-fg">{x.p.market}</span>
                            <span className="mt-0.5 block truncate text-[11.5px] text-fg-3">{x.p.venues.map((v) => VENUE_NAME[v] ?? v).join(" · ")}{x.p.vol24 > 0 ? ` · ${money(x.p.vol24)} 24h` : ""}</span>
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-white/[0.04] ring-1 ring-white/10"><Glyph address={x.w.address} skill={x.w.skill_pct} size={22} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="num block truncate text-[13.5px] text-fg">{short(x.w.address)}</span>
                            <span className="mt-0.5 block truncate text-[11.5px] text-fg-3">{x.w.chain} wallet · {x.w.skill_pct != null ? `top ${Math.max(1, Math.round((1 - x.w.skill_pct) * 100))}% · ${x.w.markets} resolved markets` : "no track record yet"}</span>
                          </span>
                        </>
                      )}
                      <span className={`shrink-0 text-[11.5px] ${on ? "text-accent" : "text-fg-3"}`}>{on ? "↵ Open" : x.kind === "market" ? "Market" : x.kind === "perp" ? "Perp" : "Wallet"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className={`items-center gap-3 border-t border-white/[0.06] px-4 py-2 text-[10.5px] text-fg-3 ${rect.maxH >= 320 ? "flex" : "hidden"}`}>
            <span><kbd className="rounded border border-white/10 px-1">↑</kbd> <kbd className="rounded border border-white/10 px-1">↓</kbd> navigate</span>
            <span><kbd className="rounded border border-white/10 px-1">↵</kbd> open</span>
            <span><kbd className="rounded border border-white/10 px-1">esc</kbd> close</span>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
