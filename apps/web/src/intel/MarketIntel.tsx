// Market (event) intel page. Order of reading: what this is (title, stat strip) -> Tell's read and the outcomes ->
// who is positioned (bubble field + skilled wallets) -> how it formed (smart vs crowd, signals, key moments) ->
// supporting detail (concentration, models, large trades, resolution).
// Signed out: title, stats and outcome prices only; every intel section is blurred with its own small sign-in pill
// (the API doesn't send gated data).
import { earlyFetch } from "../lib/api";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Radar, AlertTriangle, ArrowLeftRight, ArrowUpRight, Award, ChartLine, Flame, History, Layers, ListOrdered, ScrollText, Ruler, ChartPie, CheckCircle2, Clock, Copy, Cpu, ExternalLink, Flag, Gavel, Link2, Lock, Network, Radio, Scale, Share2, ShieldCheck, Star, Target, Trophy, UserPlus, Waves, X, XCircle, Zap } from "lucide-react";
import { useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { Glyph } from "../components/Addr";
import { CategoryChip, Empty, ErrorState, Skeleton, VenueChip } from "../components/ui";
import { useAuth } from "../lib/auth";
import { ago, cents, int, move, short, TYPE_LABEL, until, usd, utc } from "../lib/format";
import { ModelPill, RemoteImg, WorldButton, type WorldLinkT } from "./bits";
import { FlowGraph, type FlowNode } from "./FlowGraph";
import { TellRead } from "./TellRead";
import { Concentration, MomentsStrip, SmartCrowdLines } from "./IntelCharts";
import type { Bubble, MarketIntel as Intel, ModelRow, Outcome, Read } from "./types";

const preview = () => new URLSearchParams(window.location.search).get("preview");   // ops-only token (design review without a session)

async function fetchIntel(id: string, focus: string | null): Promise<Intel> {
  const qs = new URLSearchParams();
  if (focus) qs.set("focus", focus);
  if (preview()) qs.set("preview", preview()!);
  const r = await earlyFetch(`${import.meta.env.BASE_URL}api/intel/market/${encodeURIComponent(id)}${qs.size ? `?${qs}` : ""}`, { credentials: "same-origin" });
  if (!r.ok) throw new Error(r.status === 404 ? "We don't index this market yet." : `Couldn't load this market (${r.status})`);
  return r.json();
}

// ---------- shells ----------
/** Each section's icon, keyed by its kicker, so every panel (and its locked twin) carries the same mark. */
export const KICKER_ICON: Record<string, ComponentType<{ className?: string; strokeWidth?: number }>> = {
  "Flow map": Network, "Track record": Award, "Over time": ChartLine, "How the price got here": Flag, "Every model, on this market": Cpu,
  "Who controls each side": ChartPie, "Last 30 days": ArrowLeftRight, "Fired live, committed on-chain": Radio, Resolution: Gavel, Resolved: Gavel,
  "Positions map": Network, "Lifetime PnL": ChartLine, "Where it wins": Target, "Skill by category": Award, "Open positions": ArrowLeftRight,
  "Finished positions": Gavel, "Signals on this wallet": Radio, "Funding trail": Link2, "Perps": Zap, "Linked wallets": Network,
  "Traders map": Network, "Near liquidation": AlertTriangle, "Liquidation map": Ruler, "Post-mortems": ScrollText, "Skilled vs crowd": ChartLine,
  "Price and liquidations": Activity, "Big trades": ListOrdered, Liquidations: Flame, Venues: Layers, "Open perps positions": Layers, "Perps PnL": ChartLine,
  "By market": ChartPie, "Recent perps trades": History,
};

export function Panel({ title, kicker, right, children, className = "", pad = true, accent = false }: { title: ReactNode; kicker?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean; accent?: boolean }) {
  const Icon = typeof kicker === "string" ? KICKER_ICON[kicker] : undefined;
  return (
    <section className={`relative min-w-0 overflow-hidden rounded-2xl border ${accent ? "border-accent/25 bg-[#0c1219] shadow-[0_0_40px_-20px_rgba(45,212,191,0.5)]" : "border-white/[0.06] bg-gradient-to-b from-surface to-surface/70"} shadow-[0_1px_0_0_rgba(255,255,255,0.03)_inset] ${className}`}>
      {accent && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_at_top_left,rgba(45,212,191,0.14),transparent_70%)]" />}
      <header className="relative flex items-start justify-between gap-3 px-5 pb-3 pt-4">
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <span className={`grid size-9 shrink-0 place-items-center rounded-xl border ${accent ? "border-accent/40 bg-accent/15 text-accent shadow-[0_0_18px_-4px_rgba(45,212,191,0.7)]" : "border-white/[0.08] bg-white/[0.03] text-accent/90"}`}>
              <Icon className="size-[17px]" strokeWidth={1.9} />
            </span>
          )}
          <div className="min-w-0">
            {kicker && <div className="mb-0.5 text-[10.5px] font-medium uppercase tracking-[0.16em] text-fg-3">{kicker}</div>}
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-fg">{title}</h2>
          </div>
        </div>
        {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
      </header>
      <div className={`relative ${pad ? "px-5 pb-5" : ""}`}>{children}</div>
    </section>
  );
}

/** A locked section: its own frame, a blurred stand-in, and a small sign-in pill on top. */
export function LockedPanel({ title, kicker, pill, children, className = "" }: { title: string; kicker?: string; pill: string; children: ReactNode; className?: string }) {
  const openSignIn = useAuth((s) => s.openSignIn);
  const loc = useLocation();   // router path (without the /tell base), so sign-in returns here
  return (
    <Panel title={title} kicker={kicker} className={className}>
      <div className="relative">
        <div aria-hidden className="pointer-events-none select-none opacity-70 blur-[7px] saturate-[0.6]">{children}</div>
        <div className="absolute inset-0 grid place-items-center">
          <button onClick={() => openSignIn(`${loc.pathname}${loc.search}`)}
            className="group inline-flex h-9 items-center gap-2 rounded-full border border-white/10 bg-[#0d131c] pl-3 pr-4 text-[12.5px] font-medium text-fg shadow-[0_8px_30px_-8px_rgba(0,0,0,0.6)] transition hover:border-accent/50">
            <Lock className="size-3.5 text-accent" aria-hidden />{pill}
            <ArrowUpRight className="size-3.5 text-fg-3 transition group-hover:text-accent" aria-hidden />
          </button>
        </div>
      </div>
    </Panel>
  );
}

// decorative stand-ins for locked sections (never real data)
export function FakeLines() {
  return (
    <svg viewBox="0 0 760 240" className="block h-[240px] w-full">
      <path d="M20 170 C 140 160, 220 120, 330 110 S 520 60, 740 50" fill="none" stroke="var(--accent)" strokeWidth="3" />
      <path d="M20 180 C 160 175, 260 165, 380 150 S 560 140, 740 120" fill="none" stroke="var(--fg-3)" strokeWidth="2.5" />
    </svg>
  );
}
export function FakeRows({ n = 6 }: { n?: number }) {
  return <div className="space-y-3">{Array.from({ length: n }, (_, i) => <div key={i} className="flex items-center gap-3"><span className="size-5 rounded-full bg-surface-3" /><span className="h-3 flex-1 rounded bg-surface-3" style={{ maxWidth: `${50 + ((i * 37) % 40)}%` }} /><span className="h-3 w-12 rounded bg-surface-3" /></div>)}</div>;
}
const FAKE_BUBBLES: Bubble[] = Array.from({ length: 160 }, (_, i) => {
  const imp = Math.max(0.02, Math.pow(1 - i / 160, 3)); const g = i < 18 ? (i % 4) : null;
  return { wallet: `fake${i}`, side: i % 3 ? "NO" : "YES", shares: 0, value: 1000 * imp, bought: 0, sold: 0, pnl: 0, entry: null, first: null, last: null, trades: 0,
    skill_pct: null, skill_markets: null, edge: null, age_days: null, fresh: false, early: false, signal: false, importance: imp, group: g };
});

/** Wallet bubbles as flow-map nodes (address label, side, value, badges, linked-group ring). */
function walletNodes(bs: Bubble[]): FlowNode[] {
  return bs.map((b) => ({ id: b.wallet, label: b.wallet, tip: `${b.wallet.slice(0, 6)}…${b.wallet.slice(-4)}`, side: b.side, value: b.value, importance: b.importance,
    trades: b.trades, group: b.group, badges: { top: (b.skill_pct ?? 0) >= 0.9, fresh: b.fresh, signal: b.signal } }));
}
const FAKE_NODES = walletNodes(FAKE_BUBBLES);

/** The compact card a clicked wallet opens on the flow map. */
function WalletNodeCard({ b, world }: { b: Bubble; world?: WorldLinkT | null }) {
  const nav = useNavigate();
  return (
    <div>
      <div className="flex items-center gap-2 pr-5">
        <span className={`size-1.5 rounded-full ${b.side === "YES" ? "bg-yes" : "bg-no"}`} />
        <span className="num text-[12px] font-medium text-fg">{b.wallet.slice(0, 6)}…{b.wallet.slice(-4)}</span>
        <span className={`text-[10px] font-semibold ${b.side === "YES" ? "text-yes" : "text-no"}`}>{b.side}</span>
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-x-2 gap-y-2.5">
        {([
          ["Position", usd(b.value), ""],
          ["Est. PnL", `${b.pnl >= 0 ? "+" : "−"}${usd(Math.abs(b.pnl))}`, b.pnl >= 0 ? "text-good" : "text-crit"],
          ["Entry", cents(b.entry), ""],
          ["Skill", topText(b.skill_pct), (b.skill_pct ?? 0) >= 0.9 ? "text-accent" : ""],
          ["Age", b.age_days == null ? "–" : b.age_days < 1 ? "<1d" : `${Math.round(b.age_days)}d`, b.fresh ? "text-heat-2" : ""],
          ["Trades", String(b.trades), ""],
        ] as Array<[string, string, string]>).map(([k, v, tone]) => (
          <div key={k} data-demo={`node-${k.toLowerCase().replace(/[^a-z]+/g, "")}`}><div className="text-[9.5px] uppercase tracking-[0.12em] text-fg-3">{k}</div><div className={`num mt-0.5 text-[12px] font-semibold text-fg ${tone}`}>{v}</div></div>
        ))}
      </div>
      {(b.signal || b.early || b.group != null) && (
        <div className="mt-2.5 flex flex-wrap gap-1 text-[10px]">
          {b.signal && <span className="rounded bg-accent-soft px-1.5 py-0.5 text-accent">signal</span>}
          {b.early && <span className="rounded bg-white/5 px-1.5 py-0.5 text-fg-2">early entry</span>}
          {b.group != null && <span className="rounded bg-white/5 px-1.5 py-0.5 text-fg-2">linked group</span>}
        </div>
      )}
      <div className={`mt-3 grid gap-1.5 ${world ? "grid-cols-2" : ""}`}>
        <button onClick={() => nav(`/w/${b.wallet}`)} className="inline-flex h-7 w-full items-center justify-center gap-1 rounded-lg bg-white/[0.06] text-[11.5px] font-medium text-fg hover:bg-accent hover:text-bg">
          Analyze <ArrowUpRight className="size-3" />
        </button>
        {world && <WorldButton link={world} size="sm" label={world.status === "none" ? undefined : "On World"} className="w-full" />}
      </div>
    </div>
  );
}

// ---------- top ----------
const BASE = import.meta.env.BASE_URL;


/** Event avatar: the market's own image with a small venue badge (or the venue logo when there is no image). */
function VenueLogo({ venue, image, title }: { venue: "world" | "polymarket" | "both"; image?: string | null; title: string }) {
  const logo = (v: "world" | "polymarket", cls = "") => <img src={`${BASE}brand/sources/${v}.png`} alt={v === "world" ? "World" : "Polymarket"} className={`rounded-full ring-4 ring-bg ${cls}`} />;
  const venueOnly = venue === "both" ? <div className="flex items-center">{logo("world", "size-10")}{logo("polymarket", "-ml-3 size-10")}</div> : logo(venue, "size-12");
  return (
    <div className="relative size-[76px] shrink-0">
      <div className="grid size-full place-items-center overflow-hidden rounded-full bg-gradient-to-br from-surface-2 to-surface shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_12px_40px_-12px_rgba(45,212,191,0.25)]">
        <RemoteImg src={image} alt={title} className="size-full rounded-full" fallback={venueOnly} />
      </div>
      {image && (
        <span className="absolute -bottom-0.5 -right-0.5 flex">
          {venue === "both" ? <>{logo("world", "size-5 ring-2")}{logo("polymarket", "-ml-1.5 size-5 ring-2")}</> : logo(venue, "size-6 ring-2")}
        </span>
      )}
    </div>
  );
}

export function Pill({ children, onClick, tone = "default", title, demo }: { children: ReactNode; onClick?: () => void; tone?: "default" | "accent"; title?: string; demo?: string }) {
  const cls = `inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition ${tone === "accent"
    ? "border-accent/40 bg-accent/10 text-accent hover:bg-accent/20" : "border-white/[0.08] bg-white/[0.03] text-fg-2"}`;
  return onClick ? <button onClick={onClick} title={title} data-demo={demo} className={`${cls} cursor-pointer`}>{children}</button> : <span title={title} data-demo={demo} className={cls}>{children}</span>;
}

export function HeaderAction({ icon, children, onClick, href, active }: { icon: ReactNode; children: ReactNode; onClick?: () => void; href?: string; active?: boolean }) {
  const cls = `inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] transition ${active ? "text-accent" : "text-fg-2 hover:bg-white/[0.04] hover:text-fg"}`;
  return href ? <a href={href} target="_blank" rel="noreferrer" className={cls}>{icon}{children}</a> : <button onClick={onClick} className={cls}>{icon}{children}</button>;
}

const WATCH_KEY = "tell-watchlist";
export function useWatch(id: string) {
  const read = () => { try { return (JSON.parse(localStorage.getItem(WATCH_KEY) ?? "[]") as string[]).includes(id); } catch { return false; } };
  const [on, setOn] = useState(read);
  const toggle = () => {
    try {
      const list = new Set(JSON.parse(localStorage.getItem(WATCH_KEY) ?? "[]") as string[]);
      if (list.has(id)) list.delete(id); else list.add(id);
      localStorage.setItem(WATCH_KEY, JSON.stringify([...list])); setOn(list.has(id));
    } catch { /* private mode */ }
  };
  return [on, toggle] as const;
}

/** Arkham-style header: venue logo, title, volume, pills that carry the headline numbers, actions on the right. */
function EventHeader({ d, onOutcomes }: { d: Intel; onOutcomes: () => void }) {
  const e = d.event; const [copied, setCopied] = useState(false); const [watching, toggleWatch] = useWatch(e.id);
  const share = async () => { try { await navigator.clipboard.writeText(window.location.href.replace(/([?&])preview=[^&]+&?/, "$1").replace(/[?&]$/, "")); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* blocked */ } };
  const source = e.venue === "polymarket" && e.multi !== undefined && !e.id.startsWith("pm:") ? `https://polymarket.com/event/${e.id}` : null;
  return (
    <header className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-gradient-to-br from-surface via-surface to-accent/[0.05] px-6 py-6">
      <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 size-72 rounded-full bg-accent/[0.06] blur-3xl" />
      <div className="relative flex flex-wrap items-start gap-x-6 gap-y-4">
        <VenueLogo venue={e.venue} image={e.image} title={e.title} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-[26px] font-semibold leading-tight tracking-tight text-fg">{e.title}</h1>
            <span className="inline-flex h-6 items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-fg-3">{e.venue === "world" ? "World" : "Polymarket"}</span>
            {e.category && <span className="inline-flex h-6 items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-fg-3">{e.category}</span>}
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3">
            <span className="num text-[30px] font-semibold leading-none tracking-tight text-fg">${Math.round(e.volume).toLocaleString("en-US")}</span>
            <span className="text-[13px] text-fg-3">volume · {int(e.trades)} trades · {e.status === "open" ? `resolves ${until(e.ends_at)}` : e.status}</span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {e.multi && <Pill tone="accent" onClick={onOutcomes}><span className="font-medium">Outcomes</span><span className="num rounded-full bg-accent/20 px-1.5 text-[11px]">{d.outcomes.length}</span></Pill>}
            <Pill title="Signals fired on this event in the last 14 days, each committed on-chain"><ShieldCheck className="size-3.5 text-accent" /><span className="num text-fg">{d.tiles.signals_14d}</span> signals · 14d</Pill>
            <Pill title="Money in trades at least 3x this market's usual large trade"><span className="num text-fg">{usd(d.tiles.outsized_7d)}</span> outsized · 7d</Pill>
            <Pill title="Positions held by wallets in the top 25% by track record, across outcomes"><span className="num text-fg">{int(d.tiles.skilled_wallets)}</span> skilled positions</Pill>
            {d.tiles.fresh_7d != null && <Pill title="Money from wallets under a day old"><span className="num text-fg">{usd(d.tiles.fresh_7d)}</span> new-wallet · 7d</Pill>}
            {d.anomaly && (
              <ModelPill icon={<Radar className="size-3.5" />} label="Activity" level={d.anomaly.level} model={d.anomaly.model}
                value={d.anomaly.level === "high" ? "Highly unusual" : d.anomaly.level === "elevated" ? "Unusual" : "Normal"}
                tested={`On months it never saw, the hours it flagged most strongly were followed by a 5¢+ price move within 6 hours ${Math.round(d.anomaly.tested.p_big_move_high * 100)}% of the time, against ${Math.round(d.anomaly.tested.base_rate * 100)}% for an ordinary hour. It warns that something is happening; it doesn't say which way.`}>
                {d.anomaly.level === "normal" ? "This market's last active hour looked like its usual hours." : `In the hour from ${new Date(d.anomaly.hour).toUTCString().slice(17, 22)} UTC: ${d.anomaly.drivers.length ? d.anomaly.drivers.join("; ") : "an unusual mix of money, wallets and price movement"}${d.anomaly.lean ? `, mostly toward ${d.anomaly.lean}` : ""}.`}
              </ModelPill>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <WorldButton link={(d.outcomes.find((o) => o.id === d.focus) ?? d.outcomes[0])?.world} size="md" label={e.multi ? `Predict ${(d.outcomes.find((o) => o.id === d.focus) ?? d.outcomes[0])?.name ?? ""} on World` : undefined} className="max-w-[300px]" />
          <div className="flex items-center gap-1">
            <HeaderAction icon={<Share2 className="size-4" />} onClick={share}>{copied ? "Link copied" : "Share"}</HeaderAction>
            <HeaderAction icon={<Star className={`size-4 ${watching ? "fill-accent" : ""}`} />} onClick={toggleWatch} active={watching}>{watching ? "Watching" : "Watch"}</HeaderAction>
            {source && <HeaderAction icon={<ExternalLink className="size-4" />} href={source}>Polymarket</HeaderAction>}
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-3"><Clock className="size-3.5" />{e.ends_at ? `Ends ${utc(e.ends_at).slice(0, 10)}` : "No end date"}</span>
        </div>
      </div>
    </header>
  );
}

/** All outcomes in a modal: search, price, 24h move, and the read when signed in. Clicking one focuses the page. */
function OutcomesModal({ outcomes, focus, onFocus, onClose, locked, pick }: { outcomes: Outcome[]; focus: string; onFocus: (id: string) => void; onClose: () => void; locked: boolean; pick: { id: string; label: string } }) {
  const [q, setQ] = useState("");
  const list = outcomes.filter((o) => !q || o.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose} onKeyDown={(ev) => ev.key === "Escape" && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Outcomes" onMouseDown={(ev) => ev.stopPropagation()}
        className="slide-in flex max-h-[72vh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0c1219] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)]">
        <div className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-4">
          <div><div className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-fg-3">Outcomes</div><div className="font-display text-[15px] font-semibold text-fg">{outcomes.length} ways this can resolve</div></div>
          <button onClick={onClose} className="ml-auto grid size-8 place-items-center rounded-lg text-fg-3 hover:bg-white/5 hover:text-fg" aria-label="Close"><X className="size-4" /></button>
        </div>
        <input autoFocus value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search outcomes" aria-label="Search outcomes"
          className="h-11 border-b border-white/[0.06] bg-transparent px-5 text-[13px] text-fg outline-none placeholder:text-fg-3" />
        <div className="grid grid-cols-[1fr_56px_48px_64px] gap-2 px-6 pb-1 pt-3 text-[10.5px] uppercase tracking-[0.12em] text-fg-3"><span>Outcome</span><span className="text-right">Price</span><span className="text-right">24h</span><span className="text-right">Read</span></div>
        <ul className="overflow-y-auto px-2 pb-3">
          {list.map((o) => {
            const on = o.id === focus; const r = o.read;
            return (
              <li key={o.id}>
                <button onClick={() => { onFocus(o.id); onClose(); }} aria-pressed={on}
                  className={`grid w-full grid-cols-[1fr_56px_48px_64px] items-center gap-2 rounded-xl px-4 py-2 text-left text-[13px] transition-colors ${on ? "bg-accent-soft/60" : "hover:bg-white/[0.04]"}`}>
                  <span className="flex min-w-0 items-center gap-2.5"><RemoteImg src={o.image} alt={o.name} className="size-7 shrink-0 rounded-full" /><span className={`truncate ${on ? "font-medium text-fg" : "text-fg-2"}`}>{o.name}</span>
                    {o.world && o.world.status !== "none" && <img src={`${BASE}brand/sources/world.png`} alt="On World" title="On World" className="size-3.5 shrink-0 rounded-full" />}
                    {o.id === pick.id && <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-[0.1em] text-accent"><Target className="size-2.5" />{pick.label === "Tell's pick" ? "pick" : "leader"}</span>}</span>
                  <span className="num text-right font-semibold text-fg">{cents(o.price)}</span>
                  <span className={`num text-right text-xs ${(o.change_24h ?? 0) > 0.005 ? "text-good" : (o.change_24h ?? 0) < -0.005 ? "text-crit" : "text-fg-3"}`}>{move(o.change_24h)}</span>
                  <span className="text-right">{locked || !r ? <Lock className="ml-auto size-3 text-fg-3" aria-label="Sign in to see the read" />
                    : <span className={`num inline-flex min-w-10 justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${r.score >= 35 && r.confidence !== "low" ? "bg-accent-soft text-accent" : "text-fg-3"}`}>{r.score}{r.dir ? (r.dir === "YES" ? " ↑" : " ↓") : ""}</span>}</span>
                </button>
              </li>
            );
          })}
          {!list.length && <li className="px-4 py-8 text-center text-sm text-fg-3">No outcome matches “{q}”</li>}
        </ul>
      </div>
    </div>
  );
}



const STATUS: Record<string, string> = { live: "bg-good", training: "bg-heat-2", building: "bg-fg-3", planned: "bg-surface-3" };




/**
 * "Here's the tell": the read's real pipeline, revealed in order. Every number shown is the server's actual result for
 * this outcome (trades analysed, wallets scored, the flow, signals, the model); the animation only paces the reveal.
 */

/** Model results, presented like an evaluation: each model's result on this market, how it's validated, its status. */
function ModelResults({ rows }: { rows: ModelRow[] }) {
  const cols = "grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.5fr)_88px] items-center gap-4";
  return (
    <div className="px-2 pb-3">
      <div className={`${cols} px-3 pb-2 text-[10px] font-medium uppercase tracking-[0.14em] text-fg-3`}><span>Model</span><span>Result on this market</span><span>Validation</span><span className="text-right">Status</span></div>
      {rows.map((m) => (
        <div key={m.code} className={`${cols} rounded-xl border-t border-white/[0.04] px-3 py-3 transition-colors hover:bg-white/[0.02]`}>
          <div className="min-w-0"><div className="truncate text-[13px] font-medium text-fg">{m.name}</div><div className="num text-[10.5px] text-fg-3">{m.version}</div></div>
          <div className="min-w-0"><div className={`num text-[18px] font-semibold leading-none ${m.result === "–" ? "text-fg-3" : "text-fg"}`}>{m.result}</div><div className="mt-1 truncate text-[11px] text-fg-3">{m.result_label}</div></div>
          <div className="min-w-0">
            {m.validation.kind === "backtest" ? (
              <>
                <div className="flex items-baseline gap-2"><span className="num text-[15px] font-semibold text-good">{m.validation.display}</span><span className="truncate text-[11px] text-fg-3">{m.validation.label}</span></div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-gradient-to-r from-good/60 to-good" style={{ width: `${Math.min(1, (m.validation.value ?? 0) / 0.15) * 100}%` }} /></div>
                <div className="mt-1 truncate text-[10.5px] text-fg-3">{m.validation.detail}</div>
              </>
            ) : m.validation.kind === "coverage" ? (
              <><div className="flex items-baseline gap-2"><span className="num text-[15px] font-semibold text-fg">{m.validation.display}</span><span className="truncate text-[11px] text-fg-3">{m.validation.label}</span></div><div className="mt-1 truncate text-[10.5px] text-fg-3">{m.validation.detail}</div></>
            ) : (
              <><div className="flex items-baseline gap-2">{m.validation.display !== "–" && <span className="num text-[15px] font-semibold text-fg-2">{m.validation.display}</span>}<span className="text-[11.5px] text-fg-3">{m.validation.label}</span></div><div className="mt-1 truncate text-[10.5px] text-fg-3/80">{m.validation.detail}</div></>
            )}
          </div>
          <div className="text-right">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium capitalize ${m.status === "live" ? "border-good/30 text-good" : m.status === "training" ? "border-heat-2/30 text-heat-2" : "border-white/10 text-fg-3"}`}>
              <span className={`size-1.5 rounded-full ${STATUS[m.status]}`} />{m.status}</span>
          </div>
        </div>
      ))}
      <p className="px-3 pt-2 text-[10.5px] leading-relaxed text-fg-3">Backtests replay every Polymarket trade using only what was known at the time (run bt-pm-202612062151); edge = the share that won minus the price paid. Models without a backtest say so.</p>
    </div>
  );
}

/** Pick which outcome the flow map (and the sections below) focus on. */
function OutcomeSwitcher({ outcomes, focus, onFocus, onPrefetch, pick }: { outcomes: Outcome[]; focus: string; onFocus: (id: string) => void; onPrefetch: (id: string) => void; pick: { id: string; label: string } }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const cur = outcomes.find((o) => o.id === focus);
  const idx = outcomes.findIndex((o) => o.id === focus);
  const list = outcomes.filter((o) => !q || o.name.toLowerCase().includes(q.toLowerCase()));
  const step = (d: number) => { const n = outcomes[(idx + d + outcomes.length) % outcomes.length]; if (n) onFocus(n.id); };
  return (
    <div ref={ref} className="relative flex items-center gap-1"
      onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      {focus !== pick.id && (
        <button onClick={() => onFocus(pick.id)} onMouseEnter={() => onPrefetch(pick.id)}
          className="mr-1 inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium text-fg-3 transition hover:bg-white/[0.04] hover:text-accent">
          <Target className="size-3.5" />Back to {pick.label === "Tell's pick" ? "Tell's pick" : "the leader"}
        </button>
      )}
      <button onClick={() => step(-1)} onMouseEnter={() => { const n = outcomes[(idx - 1 + outcomes.length) % outcomes.length]; if (n) onPrefetch(n.id); }} aria-label="Previous outcome"
        className="grid size-8 place-items-center rounded-full border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20">‹</button>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="listbox"
        className="flex h-8 min-w-[200px] items-center gap-2 rounded-full border border-accent/50 bg-accent/15 px-3.5 text-[12.5px] font-medium text-accent shadow-[0_0_20px_-6px_rgba(45,212,191,0.5)] hover:bg-accent/25">
        {cur?.image ? <RemoteImg src={cur.image} alt={cur.name} className="-ml-1.5 size-5 rounded-full ring-1 ring-accent/50" /> : <span className="text-[10px] uppercase tracking-[0.14em] text-accent/70">Outcome</span>}
        <span className="max-w-[130px] truncate text-fg">{cur?.name}</span><span className="num ml-auto text-accent/80">{cents(cur?.price)}</span><span className="text-accent/70">▾</span>
      </button>
      <button onClick={() => step(1)} onMouseEnter={() => { const n = outcomes[(idx + 1) % outcomes.length]; if (n) onPrefetch(n.id); }} aria-label="Next outcome"
        className="grid size-8 place-items-center rounded-full border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20">›</button>
      {open && (
        <div className="slide-in absolute right-0 top-10 z-30 w-72 overflow-hidden rounded-xl border border-white/10 bg-[#0c1219] shadow-2xl">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${outcomes.length} outcomes`} aria-label="Search outcomes"
            className="h-9 w-full border-b border-white/[0.06] bg-transparent px-3 text-[12.5px] text-fg outline-none placeholder:text-fg-3" />
          <ul role="listbox" className="max-h-72 overflow-y-auto p-1">
            {list.map((o) => (
              <li key={o.id}>
                <button role="option" aria-selected={o.id === focus} onMouseEnter={() => onPrefetch(o.id)} onClick={() => { onFocus(o.id); setOpen(false); setQ(""); }}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] ${o.id === focus ? "bg-accent-soft/60 text-fg" : "text-fg-2 hover:bg-white/[0.04]"}`}>
                  <RemoteImg src={o.image} alt={o.name} className="size-5 shrink-0 rounded-full" /><span className="truncate">{o.name}</span>
                  {o.id === pick.id && <Target className="size-3 shrink-0 text-accent" aria-label={pick.label} />}<span className="num ml-auto text-fg-3">{cents(o.price)}</span>
                </button>
              </li>
            ))}
            {!list.length && <li className="px-3 py-4 text-center text-xs text-fg-3">No outcome matches</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---------- wallets ----------
interface WalletCardData { address: string; skill_pct: number | null; markets: number | null; volume: number | null; pnl: number | null; roi: number | null; edge: number | null; best_category: { name: string; skill_pct: number } | null; first_seen: string | null }

function useWalletCard(address: string | null) {
  return useQuery({
    queryKey: ["wallet-card", address], enabled: !!address, staleTime: 120_000,
    queryFn: async (): Promise<WalletCardData> => {
      const r = await fetch(`${import.meta.env.BASE_URL}api/intel/wallet-card/${address}${preview() ? `?preview=${preview()}` : ""}`, { credentials: "same-origin" });
      if (!r.ok) throw new Error("unavailable"); return r.json();
    },
  });
}

export const topText = (p: number | null | undefined) => (p == null ? "–" : `top ${Math.max(1, Math.round((1 - p) * 100))}%`);
export const signedUsd = (x: number | null | undefined) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${usd(Math.abs(x))}`);

function Cell({ label, value, tone }: { label: string; value: ReactNode; tone?: "good" | "bad" | "accent" }) {
  return (
    <div className="rounded-lg bg-white/[0.03] px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-[0.12em] text-fg-3">{label}</div>
      <div className={`num mt-0.5 text-[13px] font-semibold ${tone === "good" ? "text-good" : tone === "bad" ? "text-crit" : tone === "accent" ? "text-accent" : "text-fg"}`}>{value}</div>
    </div>
  );
}

/** Address with a hover summary card (track record across every market) and an Analyze button. */
export function WalletHover({ address, skill }: { address: string; skill: number | null }) {
  const [open, setOpen] = useState(false); const timer = useRef<number | undefined>(undefined);
  const card = useWalletCard(open ? address : null); const nav = useNavigate();
  return (
    <span className="relative inline-flex" onMouseEnter={() => { timer.current = window.setTimeout(() => setOpen(true), 220); }}
      onMouseLeave={() => { window.clearTimeout(timer.current); setOpen(false); }}>
      <button onClick={() => nav(`/w/${address}`)} className="inline-flex items-center gap-1.5 rounded-md text-fg-2 hover:text-fg" aria-label={`Wallet ${address}`}>
        <Glyph address={address} skill={skill} /><span className="num text-[13px]">{short(address)}</span>
      </button>
      {open && (
        <div className="slide-in absolute left-0 top-7 z-30 w-72 rounded-xl border border-white/10 bg-[#0d131c]/95 p-3 shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-2"><Glyph address={address} skill={skill} size={22} /><span className="num text-[13px] text-fg">{short(address, 6)}</span>
            <button onClick={() => void navigator.clipboard.writeText(address)} className="ml-auto text-fg-3 hover:text-fg" aria-label="Copy address"><Copy className="size-3.5" /></button></div>
          {card.isLoading ? <div className="mt-3 grid grid-cols-2 gap-1.5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
            : card.data ? (
              <div className="mt-3 grid grid-cols-2 gap-1.5">
                <Cell label="Skill" value={topText(card.data.skill_pct)} tone={(card.data.skill_pct ?? 0) >= 0.9 ? "accent" : undefined} />
                <Cell label="PnL" value={signedUsd(card.data.pnl)} tone={(card.data.pnl ?? 0) >= 0 ? "good" : "bad"} />
                <Cell label="Resolved markets" value={card.data.markets ?? "–"} />
                <Cell label="Avg edge" value={card.data.edge == null ? "–" : `${card.data.edge >= 0 ? "+" : "−"}${Math.abs(Math.round(card.data.edge * 100))}¢`} />
                <Cell label="Volume" value={usd(card.data.volume)} />
                <Cell label="Best at" value={card.data.best_category ? card.data.best_category.name : "–"} />
              </div>
            ) : <p className="mt-3 text-xs text-fg-3">No track record yet.</p>}
          <button onClick={() => nav(`/w/${address}`)} className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-accent text-[12.5px] font-semibold text-bg hover:brightness-110">Analyze wallet <ArrowUpRight className="size-3.5" /></button>
        </div>
      )}
    </span>
  );
}

export const SIGNAL_ICON: Record<string, ComponentType<{ className?: string; strokeWidth?: number }>> = {
  unusual_flow: Waves, fresh_wallet_large_bet: UserPlus, smart_crowd_divergence: Scale, smart_money_move: Trophy, cluster_accumulation: Link2,
};

function SignalTimeline({ d, multi, maxH = 330 }: { d: Intel; multi: boolean; maxH?: number }) {
  const s = d.signals ?? [];
  if (!s.length) return <Empty title="No signals on this event yet">Tell scores every trade here as it happens.</Empty>;
  return (
    <ol className="-mx-1 space-y-1.5 overflow-y-auto pr-1" style={{ maxHeight: maxH }}>
      {s.map((x) => {
        const Icon = SIGNAL_ICON[x.type] ?? Zap;
        const tone = x.score >= 70 ? "border-accent/50 text-accent bg-accent/10" : x.score >= 50 ? "border-heat-2/40 text-heat-2 bg-heat-2/10" : "border-white/10 text-fg-2 bg-white/[0.03]";
        return (
          <li key={x.id} className="relative">
            <Link to={`/signals/${x.id}`} className="flex gap-3 rounded-xl border border-transparent px-2.5 py-2.5 transition-colors hover:border-white/[0.06] hover:bg-white/[0.03]">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-accent/25 bg-gradient-to-br from-accent/20 to-accent/[0.04] text-accent"><Icon className="size-4" strokeWidth={2} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-fg">{TYPE_LABEL[x.type] ?? x.type}</span>
                  {x.direction && <span className={`rounded px-1 text-[10px] font-semibold ${x.direction === "YES" ? "bg-yes/15 text-yes" : "bg-no/15 text-no"}`}>{x.direction}</span>}
                  {multi && x.outcome && <span className="truncate text-fg-3">· {x.outcome}</span>}
                </div>
                <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-fg-2">{x.sentence}</p>
                <div className="mt-1 flex items-center gap-2 text-[10.5px] text-fg-3">
                  <span>{ago(x.fired_at)}</span>
                  {x.grade ? (x.grade.won ? <span className="inline-flex items-center gap-1 text-good"><CheckCircle2 className="size-3" />called it</span> : <span className="inline-flex items-center gap-1 text-crit"><XCircle className="size-3" />missed</span>)
                    : x.batch_id ? <span className="inline-flex items-center gap-1"><ShieldCheck className="size-3 text-accent" />on-chain · batch {x.batch_id}</span> : <span>committing…</span>}
                </div>
              </div>
              <span className={`num grid size-9 shrink-0 place-items-center rounded-full border text-[12px] font-semibold ${tone}`} title="Signal score">{x.score}</span>
            </Link>
            {(() => { const w = d.outcomes.find((o) => o.id === x.market_id)?.world; return w && w.status !== "none" ? <WorldButton link={w} size="chip" className="absolute bottom-[11px] right-[54px]" /> : null; })()}
          </li>
        );
      })}
    </ol>
  );
}


// ---------- page ----------
export default function MarketIntel() {
  const { id: raw = "" } = useParams();
  const id = decodeURIComponent(raw);
  const [params, setParams] = useSearchParams();
  const focusParam = params.get("focus");
  const user = useAuth((s) => s.user);
  const q = useQuery({ queryKey: ["intel", id, focusParam, user?.id ?? null], queryFn: () => fetchIntel(id, focusParam), placeholderData: keepPreviousData });
  const qc = useQueryClient();
  const prefetch = (fid: string) => void qc.prefetchQuery({ queryKey: ["intel", id, fid, user?.id ?? null], queryFn: () => fetchIntel(id, fid), staleTime: 45_000 });

  if (q.isLoading) return (
    <div className="space-y-5"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-28 rounded-2xl" />
      <div className="grid gap-5 lg:grid-cols-12"><Skeleton className="h-72 rounded-2xl lg:col-span-5" /><Skeleton className="h-72 rounded-2xl lg:col-span-7" /></div><Skeleton className="h-[600px] rounded-2xl" /></div>
  );
  if (q.error || !q.data) return <div className="rounded-2xl border border-line bg-surface"><ErrorState error={q.error} retry={() => q.refetch()} /></div>;
  return (
    <MarketView d={q.data} locked={q.data.locked || params.get("as") === "guest"} onPrefetch={prefetch}
      setFocus={(fid) => setParams((p) => { p.set("focus", fid); return p; }, { replace: true })}
      switchingTo={q.isPlaceholderData && q.isFetching ? q.data.outcomes.find((o) => o.id === focusParam)?.name ?? "outcome" : null} />
  );
}

/** The whole market page for one response. The homepage demo renders it with illustrative data. */
export function MarketView({ d, locked, setFocus, onPrefetch = () => {}, switchingTo = null }: {
  d: Intel; locked: boolean; setFocus: (id: string) => void; onPrefetch?: (id: string) => void; switchingTo?: string | null;
}) {
  const [hl, setHl] = useState<string | null>(null);
  const flowNodes = useMemo(() => walletNodes(d.bubbles?.nodes ?? []), [d.bubbles]);
  const [showOutcomes, setShowOutcomes] = useState(false);
  const e = d.event;
  const focus = d.outcomes.find((o) => o.id === d.focus) ?? d.outcomes[0]!;
  const name = e.multi ? focus.name : "this market";
  const pickO = d.outcomes.find((o) => o.id === d.headline);
  const pickStrong = !!pickO?.read && !!pickO.read.dir && pickO.read.score >= 35 && pickO.read.confidence !== "low";
  const pick = { id: d.headline, label: pickStrong ? "Tell's pick" : "Leading outcome" };
  const switching = !!switchingTo;

  return (
    <div className="space-y-5 pb-12">
      <EventHeader d={d} onOutcomes={() => setShowOutcomes(true)} />
      {showOutcomes && <OutcomesModal outcomes={d.outcomes} focus={focus.id} onFocus={setFocus} onClose={() => setShowOutcomes(false)} locked={locked} pick={pick} />}

      <TellRead key={e.id} d={d} focus={focus.id} onFocus={setFocus} locked={locked} />

      {/* who is positioned */}
      <div className="grid gap-5 lg:grid-cols-12">
        {locked || !d.bubbles ? (
          <LockedPanel className="lg:col-span-8" title={`Who's positioned on ${name}`} kicker="Flow map" pill="Sign in to see who's behind the money">
            <FlowGraph nodes={FAKE_NODES} links={[]} hub={{ name: "Market", big: "50¢", caption: "YES price" }} height={540} animate={false} />
          </LockedPanel>
        ) : (
          <Panel className="lg:col-span-8" kicker="Flow map" pad={false}
            title={<span className="inline-flex items-center gap-2">Who's positioned on {name}
              {e.multi && focus.id === pick.id && <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-accent"><Target className="size-3" />{pick.label}</span>}</span>}
            right={e.multi ? <OutcomeSwitcher outcomes={d.outcomes} focus={focus.id} onFocus={setFocus} onPrefetch={onPrefetch} pick={pick} /> : undefined}>
            <p className="px-5 text-[13.5px] leading-relaxed text-fg-2">{d.bubbles.caption}</p>
            <div className="relative mt-1">
              {switching && (
                <div className="absolute inset-0 z-20 grid place-items-center bg-[#0b0f14]/55">
                  <div className="flex items-center gap-2.5 rounded-full border border-white/10 bg-[#0c1219] px-4 py-2 text-[12.5px] text-fg-2 shadow-xl">
                    <span className="size-4 animate-spin rounded-full border-2 border-accent/25 border-t-accent" aria-hidden />Loading {switchingTo}…
                  </div>
                </div>
              )}
              {d.bubbles.nodes.length
                ? <FlowGraph nodes={flowNodes} links={d.bubbles.links} hub={{ name: e.multi ? focus.name : "YES", big: cents(focus.price), caption: "YES price", image: focus.image ?? e.image }} height={540} highlight={hl} onHover={setHl}
                    renderCard={(n) => { const b = d.bubbles!.nodes.find((x) => x.wallet === n.id); return b ? <WalletNodeCard b={b} world={focus.world} /> : null; }} />
                : <div className="grid h-[540px] place-items-center"><Empty title="No open positions yet" /></div>}
            </div>
            <div data-demo="flow-legend" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.05] px-5 py-3 text-[11px] text-fg-3">
              <span><span className="mr-1.5 inline-block h-0.5 w-4 rounded bg-yes align-middle" />money on YES</span>
              <span><span className="mr-1.5 inline-block h-0.5 w-4 rounded bg-no align-middle" />money on NO</span>
              <span><span className="mr-1.5 inline-block size-2 rounded-full bg-accent align-middle" />top-10% trader</span>
              <span><span className="mr-1.5 inline-block size-2 rounded-full bg-heat-2 align-middle" />new wallet</span>
              <span><span className="mr-1.5 inline-block size-2.5 rounded-full border-2 border-[hsl(318_72%_62%)] align-middle" />linked wallets</span>
              <span className="ml-auto">Right: the 40 most important wallets · left: the next 24 · click a wallet for details</span>
            </div>
          </Panel>
        )}
        <div className="flex flex-col gap-5 lg:col-span-4">
          {locked || !d.signals
            ? <LockedPanel title="Signals" kicker="Fired live, committed on-chain" pill="Sign in to see the signals"><FakeRows n={5} /></LockedPanel>
            : <Panel accent kicker="Fired live, committed on-chain" title={`${d.signals.length} signal${d.signals.length === 1 ? "" : "s"} on this market`}
                right={<span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-accent"><span className="relative flex size-1.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-accent/70" /><span className="relative inline-flex size-1.5 rounded-full bg-accent" /></span>Live</span>}>
                <SignalTimeline d={d} multi={e.multi} maxH={236} /></Panel>}
          {locked || !d.skilled ? (
            <LockedPanel title="Skilled wallets holding" kicker="Track record" pill="Sign in to see the skilled wallets"><FakeRows n={5} /></LockedPanel>
          ) : (
            <Panel kicker="Track record" title={`${d.skilled.length} skilled wallet${d.skilled.length === 1 ? "" : "s"} holding`} pad={false}>
              {!d.skilled.length ? <div className="px-5 pb-5"><Empty title="No skilled wallets hold this yet">Nobody with a proven record has taken a side.</Empty></div> : (
                <ul className="max-h-[262px] overflow-y-auto px-2 pb-2">
                  {d.skilled.map((h) => (
                    <li key={h.wallet + h.side} onMouseEnter={() => setHl(h.wallet)} onMouseLeave={() => setHl(null)}
                      className={`rounded-xl px-3 py-2 transition-colors ${hl === h.wallet ? "bg-white/[0.04]" : ""}`}>
                      <div className="flex items-center justify-between gap-2">
                        <WalletHover address={h.wallet} skill={h.skill_pct} />
                        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${h.side === "YES" ? "bg-yes/12 text-yes" : "bg-no/12 text-no"}`}>{h.side}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11.5px]">
                        <span className="text-fg-3"><span className={(h.skill_pct ?? 0) >= 0.9 ? "text-accent" : "text-fg-2"}>{topText(h.skill_pct)}</span>{h.skill_markets ? ` · ${h.skill_markets} mkts` : ""}</span>
                        <span className="num text-fg">{usd(h.value)} <span className="text-fg-3">@ {cents(h.entry)}</span></span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>
      </div>

      {/* how it formed */}
      <div className="grid gap-5 lg:grid-cols-2">
        {locked || !d.lines ? <LockedPanel title="Smart money vs the crowd" kicker="Over time" pill="Sign in to compare smart money with the crowd"><FakeLines /></LockedPanel>
          : <Panel kicker="Over time" title="Smart money vs the crowd"><SmartCrowdLines points={d.lines} /></Panel>}
        {locked || !d.price ? <LockedPanel title="Key moments" kicker="How the price got here" pill="Sign in to see the key moments"><FakeLines /></LockedPanel>
          : <Panel kicker="How the price got here" title={`Key moments on ${name}`}><MomentsStrip price={d.price} moments={d.moments ?? []} /></Panel>}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {locked || !d.models ? <LockedPanel className="lg:col-span-8" title="Model results" kicker="Every model, on this market" pill="Sign in to see the model results"><FakeRows n={6} /></LockedPanel>
          : <Panel className="lg:col-span-8" kicker="Every model, on this market" title="Model results" pad={false}><ModelResults rows={d.models} /></Panel>}
        {locked || !d.concentration ? <LockedPanel className="lg:col-span-4" title="Whale concentration" kicker="Who controls each side" pill="Sign in to see concentration"><FakeRows n={3} /></LockedPanel>
          : <Panel className="lg:col-span-4" kicker="Who controls each side" title="Whale concentration"><Concentration rows={d.concentration} /></Panel>}
      </div>

      {!locked && d.tape && d.resolution && (
        <div className="grid gap-5 lg:grid-cols-12">
          <Panel className="lg:col-span-7" kicker="Last 30 days" title="Large trades" pad={false}>
            {!d.tape.length ? <div className="px-5 pb-5"><Empty title="No large trades in the last 30 days" /></div> : (
              <ul className="max-h-[300px] overflow-y-auto px-2 pb-2">
                {d.tape.map((t, i) => (
                  <li key={i} className="grid grid-cols-[64px_150px_1fr_52px_72px] items-center gap-2 rounded-lg px-3 py-1.5 text-[12.5px] hover:bg-white/[0.03]">
                    <span className="num text-[11px] text-fg-3" title={utc(t.t)}>{ago(t.t)}</span>
                    <WalletHover address={t.wallet} skill={t.skill_pct} />
                    <span className="truncate text-fg-3">{t.side === "BUY" ? "bought" : "sold"} <span className={t.outcome_side === "YES" ? "font-medium text-yes" : "font-medium text-no"}>{t.outcome_side}</span>{e.multi && t.outcome ? ` · ${t.outcome}` : ""}</span>
                    <span className="num text-right text-fg-3">{cents(t.price)}</span>
                    <span className="num text-right font-semibold text-fg">{usd(t.usd)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel className="lg:col-span-5" kicker={d.resolution.status === "open" ? "Resolution" : "Resolved"} title={d.resolution.status === "open" ? `Resolves ${until(d.resolution.ends_at)}` : (d.resolution.winner ?? "Settled")}>
            <p className="text-[13px] leading-relaxed text-fg-2">{d.resolution.status === "open"
              ? "Every signal here is already on-chain. When the market settles, each one is graded publicly: right or wrong, with the edge at the price it fired."
              : d.resolution.graded ? `Tell called ${d.resolution.right} of ${d.resolution.graded} signals right.` : "No signals fired on this event."}</p>
            {d.rules && <p className="mt-3 line-clamp-4 whitespace-pre-line border-t border-white/[0.06] pt-3 text-[12px] leading-relaxed text-fg-3">{d.rules}</p>}
          </Panel>
        </div>
      )}
      <p className="text-[11px] text-fg-3">Intelligence only: Tell never trades or gives financial advice. The Read combines four parts (trade signals, skilled money, outsized flow, new-wallet money), each 0–25; the unusual-flow and new-wallet rules are backtested, the combined read is not yet.</p>
    </div>
  );
}
