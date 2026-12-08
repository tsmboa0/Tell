// Wallet intel page: who this wallet is (header, Wallet Read), what it holds and held (flow map with the wallet as the
// hub), how good it is (lifetime PnL, where it wins, skill by category), and what surrounds it (signals, funding,
// perps, linked wallets). Same visual language as the market page. Signed out: identity and public activity only.
import { earlyFetch } from "../lib/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, BadgeCheck, CheckCircle2, Clock, ExternalLink, Fingerprint, Flame, Gauge as GaugeIcon, ScanSearch, Share2, ShieldCheck, Sparkles, Star, Target, XCircle, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Glyph } from "../components/Addr";
import { Empty, ErrorState, Skeleton } from "../components/ui";
import { useAuth } from "../lib/auth";
import { ago, cents, int, short, TYPE_LABEL, usd, utc } from "../lib/format";
import { Gauge, ModelPill, RemoteImg, WorldButton, type WorldLinkT } from "./bits";
import { FlowGraph, type FlowNode } from "./FlowGraph";
import { Calibration, PnlCurve } from "./IntelCharts";
import { FakeLines, FakeRows, HeaderAction, LockedPanel, Panel, Pill, SIGNAL_ICON, signedUsd, topText, useWatch } from "./MarketIntel";
import { ReadPipeline, type ReadStep } from "./ReadPipeline";
import { perpsRead, PerpsReadResult, useWalletPerps, WalletPerpsTab, type WalletPerps } from "./WalletPerps";

const BASE = import.meta.env.BASE_URL;
const preview = () => new URLSearchParams(window.location.search).get("preview");

interface Pos {
  market_id: string; side: "YES" | "NO"; net: number; bought: number; sold: number; entry: number | null; first: string | null; last: string | null; trades: number;
  status: "open" | "resolved" | "closed"; won: boolean | null; price: number | null; value: number; pnl: number;
  question: string | null; outcome: string | null; event: string | null; image: string | null; category: string | null; ends_at: string | null; world?: WorldLinkT | null;
}
interface MapNodeW { id: string; market_id: string; label: string; tip: string; side: "YES" | "NO"; value: number; importance: number; trades: number; image: string | null; place: "right" | "left";
  ring: "good" | "bad" | null; pnl: number; entry: number | null; price: number | null; status: string; question: string | null; outcome: string | null; event: string | null; world?: WorldLinkT | null }
interface WalletIntel {
  address: string; chain: "Polygon" | "Solana"; venues: string[]; label: string | null; entity: { id: string; kind: string; size: number } | null;
  activity: { markets: number; trades: number; volume: number; first: string | null; last: string | null; open: number; perp_volume: number; perp_markets: number };
  signed_in: boolean; locked: boolean;
  pnl?: { realized: number; unrealized: number; total: number; scored: number | null };
  read?: { skill_pct: number | null; scored_markets: number; edge: number | null; win_rate: number | null; resolved: number; sentence: string;
    style: { labels: string[]; model?: string | null; avg_entry: number; median_stake: number; top_category: { name: string; share: number } | null; trades_per_market: number } };
  map?: { nodes: MapNodeW[] };
  pnl_series?: Array<{ d: string; pnl: number }>;
  calibration?: Array<{ lo: number; hi: number; n: number; win_rate: number | null; avg_entry: number | null }>;
  categories?: Array<{ name: string; markets: number; skill_pct: number | null; edge: number | null; pnl: number; volume: number }>;
  positions?: Pos[]; history?: Pos[];
  signals?: Array<{ id: string; type: string; fired_at: string; market_id: string; question: string | null; score: number; direction: string | null; sentence: string; batch_id: number | null; grade: { won: boolean } | null }>;
  perps?: Array<{ venue: string; market: string; trades: number; volume: number; pnl: number; liquidations: number; last: string | null; long_usd: number; short_usd: number }>;
  funding?: Array<{ dir: "in" | "out"; other: string; asset: string; amount: number; at: string; name: string | null; category: string | null }>;
  entities?: Array<{ id: string; kind: string; name: string | null; size: number; confidence: number | null }>;
}

async function fetchWallet(address: string): Promise<WalletIntel> {
  const r = await earlyFetch(`${BASE}api/intel/wallet/${address}${preview() ? `?preview=${preview()}` : ""}`, { credentials: "same-origin" });
  if (!r.ok) throw new Error(r.status === 400 ? "That isn't a wallet address we recognise." : `Couldn't load this wallet (${r.status})`);
  return r.json();
}

const pct = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const cents1 = (x: number | null | undefined) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))}¢`);
const explorer = (a: string, chain: string) => (chain === "Polygon" ? `https://polygonscan.com/address/${a}` : `https://solscan.io/account/${a}`);
const VENUE_PM: Record<string, string> = { polymarket: "Polymarket", world: "World", perps: "Perps", jupiter: "Jupiter", phoenix: "Phoenix", velocity: "Velocity" };

// ---------- header ----------
function WalletHeader({ d, tab, perps }: { d: WalletIntel; tab: Tab; perps?: WalletPerps }) {
  const [copied, setCopied] = useState(false); const [watching, toggleWatch] = useWatch(`wallet:${d.address}`);
  const copy = async () => { try { await navigator.clipboard.writeText(d.address); setCopied(true); setTimeout(() => setCopied(false), 1300); } catch { /* blocked */ } };
  const share = async () => { try { await navigator.clipboard.writeText(window.location.href.replace(/([?&])preview=[^&]+&?/, "$1").replace(/[?&]$/, "")); } catch { /* blocked */ } };
  const onPerps = tab === "perps";
  const pnlVal = onPerps ? (perps ? perps.totals.pnl : null) : d.pnl ? d.pnl.total : null;
  const bigText = pnlVal != null ? signedUsd(pnlVal) : `$${Math.round(onPerps ? d.activity.perp_volume : d.activity.volume).toLocaleString("en-US")}`;
  const caption = onPerps
    ? (perps ? `perps PnL · ${int(perps.totals.trades)} trades · ${perps.markets.length} market${perps.markets.length === 1 ? "" : "s"}` : `perps volume · ${d.activity.perp_markets} market${d.activity.perp_markets === 1 ? "" : "s"}`)
    : `${d.pnl ? "lifetime PnL" : "traded"} · ${int(d.activity.trades)} trades · ${int(d.activity.markets)} markets${d.activity.first ? ` · since ${utc(d.activity.first).slice(0, 10)}` : ""}`;
  const psk = perps?.skill; const nearLiq = perps?.open.filter((x) => x.risk === "high").length ?? 0;
  return (
    <header className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-gradient-to-br from-surface via-surface to-accent/[0.05] px-6 py-6">
      <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 size-72 rounded-full bg-accent/[0.06] blur-3xl" />
      <div className="relative flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="relative size-[76px] shrink-0">
          <div className="grid size-full place-items-center rounded-full bg-gradient-to-br from-surface-2 to-surface shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_12px_40px_-12px_rgba(45,212,191,0.25)]">
            <Glyph address={d.address} skill={d.read?.skill_pct ?? null} size={56} />
          </div>
          <img src={`${BASE}brand/sources/${d.chain === "Polygon" ? "polymarket" : "solana"}.${d.chain === "Polygon" ? "png" : "svg"}`} alt={d.chain}
            className="absolute -bottom-0.5 -right-0.5 size-6 rounded-full bg-[#0c1219] p-0.5 ring-2 ring-bg" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="num text-[24px] font-semibold leading-tight tracking-tight text-fg">{d.label ?? short(d.address, 6)}</h1>
            <button onClick={copy} className="inline-flex h-6 items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-fg-3 hover:text-fg">{copied ? "Copied" : "Copy"}</button>
            <span className="inline-flex h-6 items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-fg-3">{d.chain}</span>
            {d.venues.map((v) => <span key={v} className="inline-flex h-6 items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-fg-3">{VENUE_PM[v] ?? v}</span>)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3">
            <span data-demo="wallet-pnl" className={`num text-[30px] font-semibold leading-none tracking-tight ${pnlVal != null ? (pnlVal >= 0 ? "text-good" : "text-crit") : "text-fg"}`}>{bigText}</span>
            <span className="text-[13px] text-fg-3">{caption}</span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {onPerps ? (
              <>
                {psk && <Pill tone="accent"><BadgeCheck className="size-3.5" /><span className="font-medium">{topText(psk.pct)}</span> perps trader</Pill>}
                {psk?.win_rate != null && <Pill title="Share of closing trades that were in profit"><span className="num text-fg">{Math.round(psk.win_rate * 100)}%</span> of {int(psk.closes)} closes won</Pill>}
                {perps && <Pill><Flame className="size-3.5 text-crit" /><span className="num text-fg">{perps.totals.liquidations}</span> liquidation{perps.totals.liquidations === 1 ? "" : "s"}</Pill>}
                {perps && <Pill><span className="num text-fg">{usd(perps.totals.open_size)}</span> open{nearLiq ? <span className="ml-1 inline-flex items-center gap-0.5 text-crit"><AlertTriangle className="size-3" />{nearLiq} near liq.</span> : null}</Pill>}
                {!perps && <Pill><span className="num text-fg">{usd(d.activity.perp_volume)}</span> perps volume</Pill>}
              </>
            ) : (
              <>
            {d.read?.skill_pct != null && <Pill tone="accent"><BadgeCheck className="size-3.5" /><span className="font-medium">{topText(d.read.skill_pct)}</span> trader</Pill>}
            {d.read?.win_rate != null && <Pill demo="wallet-won" title="Share of resolved positions that won"><span className="num text-fg">{pct(d.read.win_rate)}</span> won · {d.read.resolved} resolved</Pill>}
            {d.read?.edge != null && <Pill demo="wallet-edge" title="Average edge per dollar: the share that won minus the price paid"><span className="num text-fg">{cents1(d.read.edge)}</span> avg edge</Pill>}
            <Pill><span className="num text-fg">{d.activity.open}</span> open position{d.activity.open === 1 ? "" : "s"}</Pill>
            {d.read?.style.model && (
              <ModelPill icon={<Sparkles className="size-3.5" />} label="Style" value={d.read.style.model} level="normal" model="style-v1"
                tested="Five styles found across 298k Polymarket wallets with 20+ trades, by how they trade (prices, size, pace, selling, categories, timing). The groups hold when re-fit on resampled data (stability 0.77). A description, not a forecast.">
                {STYLE_ABOUT[d.read.style.model] ?? "How this wallet trades, compared with 298k others."}
              </ModelPill>
            )}
            {d.activity.perp_markets > 0 && <Pill><span className="num text-fg">{usd(d.activity.perp_volume)}</span> perps volume</Pill>}
            {d.entity && <Pill demo="wallet-linked" tone="accent" title="Wallets we believe share an owner"><span className="num">{d.entity.size}</span> linked wallets</Pill>}
              </>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-1">
            <HeaderAction icon={<Share2 className="size-4" />} onClick={share}>Share</HeaderAction>
            <HeaderAction icon={<Star className={`size-4 ${watching ? "fill-accent" : ""}`} />} onClick={toggleWatch} active={watching}>{watching ? "Watching" : "Watch"}</HeaderAction>
            <HeaderAction icon={<ExternalLink className="size-4" />} href={explorer(d.address, d.chain)}>{d.chain === "Polygon" ? "Polygonscan" : "Solscan"}</HeaderAction>
          </div>
          {d.activity.last && <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-3"><Clock className="size-3.5" />Last trade {ago(d.activity.last)}</span>}
        </div>
      </div>
    </header>
  );
}

// ---------- the Wallet Read (prediction markets) ----------
type Tab = "pm" | "perps";
// the style model's five styles (ml/style), short enough for the read's step; the header pill gives the full name
const STYLE_SHORT: Record<string, string> = { "Favourite buyer": "Favourite", "Late, near-resolution trader": "Last-day", "Politics specialist": "Politics",
  "Flipper": "Flipper", "Long-shot hunter": "Long-shot" };
const STYLE_ABOUT: Record<string, string> = {
  "Favourite buyer": "Mostly buys outcomes priced 80¢ and up, and holds them.",
  "Late, near-resolution trader": "Trades a lot in the last 24 hours before markets settle.",
  "Politics specialist": "Most of its trading is in political markets.",
  "Flipper": "Sells a large share of what it buys, trading in and out of the same markets.",
  "Long-shot hunter": "Mostly buys outcomes priced under 20¢.",
};
function pmSteps(d: WalletIntel, locked: boolean): ReadStep[] {
  const r = d.read; const a = d.activity;
  return [
    { icon: ScanSearch, title: "Trades", value: a.trades, fmt: (v) => int(v), sub: `${usd(a.volume)} · ${a.markets} markets`, open: true },
    { icon: CheckCircle2, title: "Resolved", value: r?.resolved ?? 0, fmt: (v) => int(v), sub: r?.win_rate != null ? `${pct(r.win_rate)} won` : "positions", open: !locked },
    { icon: Fingerprint, title: "Skill", value: 1, fmt: () => (r?.skill_pct != null ? topText(r.skill_pct) : "–"), sub: r ? `${r.scored_markets} scored markets` : "", open: !locked },
    { icon: GaugeIcon, title: "Edge", value: Math.abs((r?.edge ?? 0) * 100), fmt: (v) => (r?.edge == null ? "–" : `${(r.edge ?? 0) >= 0 ? "+" : "−"}${Math.round(v)}¢`), sub: "avg per $1", open: !locked },
    { icon: Sparkles, title: "Style", value: 1, fmt: () => (r?.style.model ? STYLE_SHORT[r.style.model] ?? r.style.model : r?.style.labels[0] ?? "–"),
      sub: r?.style.model ? `Style model · ${r.style.labels.slice(0, 2).join(" · ") || `avg entry ${cents(r.style.avg_entry)}`}` : r?.style.labels.slice(1).join(" · ") || `avg entry ${cents(r?.style.avg_entry ?? null)}`, open: !locked },
  ];
}
function PmReadResult({ d, ease }: { d: WalletIntel; ease: number }) {
  const r = d.read; const score = r?.skill_pct != null ? Math.round(r.skill_pct * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <Gauge score={Math.round(score * ease)} size={64} muted={r?.skill_pct == null || r.skill_pct < 0.75} />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-fg-3">Skill percentile</div>
        <div className="mt-0.5 truncate text-[14px] font-semibold text-fg">{r?.skill_pct == null ? "Not scored yet" : r.skill_pct >= 0.9 ? `Top ${Math.max(1, Math.round((1 - r.skill_pct) * 100))}% trader` : r.skill_pct >= 0.75 ? "Skilled trader" : "Average or below"}</div>
        {d.pnl && <span className={`num mt-1 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${d.pnl.total >= 0 ? "bg-good/10 text-good ring-good/30" : "bg-crit/10 text-crit ring-crit/30"}`}>{signedUsd(d.pnl.total)} lifetime</span>}
      </div>
    </div>
  );
}

function WalletTabs({ tab, setTab, d }: { tab: Tab; setTab: (t: Tab) => void; d: WalletIntel }) {
  const items: Array<{ key: Tab; label: string; icon: typeof Target; count: string; disabled: boolean; title?: string }> = [
    { key: "pm", label: "Prediction markets", icon: Target, count: `${int(d.activity.markets)}`, disabled: false },
    { key: "perps", label: "Perps", icon: Zap, count: d.chain === "Solana" ? `${d.activity.perp_markets}` : "–", disabled: d.chain !== "Solana", title: d.chain !== "Solana" ? "Perps live on Solana; this is a Polygon wallet" : undefined },
  ];
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div role="tablist" className="inline-flex items-center gap-1 rounded-xl border border-white/[0.07] bg-surface p-1">
        {items.map((it) => {
          const on = tab === it.key;
          return (
            <button key={it.key} role="tab" aria-selected={on} disabled={it.disabled} title={it.title} onClick={() => setTab(it.key)}
              className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition ${on ? "bg-accent/15 text-accent shadow-[0_0_18px_-6px_rgba(45,212,191,0.6)] ring-1 ring-accent/40" : it.disabled ? "cursor-not-allowed text-fg-3/45" : "text-fg-2 hover:bg-white/[0.04] hover:text-fg"}`}>
              <it.icon className="size-4" />{it.label}
              <span className={`num rounded-md px-1.5 text-[10.5px] ${on ? "bg-accent/15 text-accent" : "bg-white/[0.05] text-fg-3"}`}>{it.count}</span>
            </button>
          );
        })}
      </div>
      <span className="text-[11.5px] text-fg-3">{tab === "pm" ? "Polymarket and World positions, rebuilt from its own trades" : "Jupiter Perps, Phoenix and Velocity: positions, liquidation levels and post-mortems"}</span>
    </div>
  );
}

/** The card a clicked market opens on the flow map. */
function MarketNodeCard({ n }: { n: MapNodeW }) {
  const nav = useNavigate();
  return (
    <div>
      <div className="flex items-start gap-2 pr-5">
        <RemoteImg src={n.image} alt={n.outcome ?? n.question ?? ""} className="size-8 shrink-0 rounded-lg" />
        <div className="min-w-0"><div className="line-clamp-2 text-[12px] font-medium leading-snug text-fg">{n.outcome ? `${n.outcome}` : n.question}</div>
          {n.outcome && n.event && <div className="truncate text-[10.5px] text-fg-3">{n.event}</div>}</div>
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-x-2 gap-y-2.5">
        {([
          ["Side", n.side, n.side === "YES" ? "text-yes" : "text-no"],
          ["Status", n.status === "resolved" ? (n.ring === "good" ? "Won" : "Lost") : n.status === "closed" ? "Exited" : "Open", n.ring === "good" ? "text-good" : n.ring === "bad" ? "text-crit" : ""],
          ["PnL", signedUsd(n.pnl), n.pnl >= 0 ? "text-good" : "text-crit"],
          ["Entry", cents(n.entry), ""], ["Now", n.status === "open" ? cents(n.price) : "–", ""], ["Size", usd(n.value), ""],
        ] as Array<[string, string, string]>).map(([k, v, tone]) => (
          <div key={k}><div className="text-[9.5px] uppercase tracking-[0.12em] text-fg-3">{k}</div><div className={`num mt-0.5 text-[12px] font-semibold text-fg ${tone}`}>{v}</div></div>
        ))}
      </div>
      <div className={`mt-3 grid gap-1.5 ${n.world ? "grid-cols-2" : ""}`}>
        <button onClick={() => nav(`/m/${encodeURIComponent(n.market_id)}`)} className="inline-flex h-7 w-full items-center justify-center gap-1 rounded-lg bg-white/[0.06] text-[11.5px] font-medium text-fg hover:bg-accent hover:text-bg">
          Open market <ArrowUpRight className="size-3" />
        </button>
        {n.world && <WorldButton link={n.world} size="sm" label={n.world.status === "none" ? undefined : "On World"} className="w-full" />}
      </div>
    </div>
  );
}

function PositionRow({ p }: { p: Pos }) {
  const nav = useNavigate(); const open = p.status === "open"; const go = () => nav(`/m/${encodeURIComponent(p.market_id)}`);
  return (
    <div role="link" tabIndex={0} onClick={go} onKeyDown={(e) => { if (e.key === "Enter") go(); }}
      className={`grid cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-[12.5px] hover:bg-white/[0.03] ${open ? OPEN_COLS : DONE_COLS}`}>
      <span className="flex min-w-0 items-center gap-2.5"><RemoteImg src={p.image} alt={p.outcome ?? (p.question ?? "").replace(/^(will|who will|what will|when will|how many)\s+(the\s+)?/i, "")} className="size-7 shrink-0 rounded-lg" />
        <span className="min-w-0"><span className="block truncate text-fg">{p.outcome ?? p.question}</span>{p.outcome && <span className="block truncate text-[10.5px] text-fg-3">{p.event ?? p.question}</span>}</span></span>
      <span className={`text-[11px] font-semibold ${p.side === "YES" ? "text-yes" : "text-no"}`}>{p.side}</span>
      <span className="num text-right text-fg">{usd(open ? p.value : p.bought)}</span>
      <span className="num text-right text-fg-3">{cents(p.entry)}{open ? ` → ${cents(p.price)}` : ""}</span>
      <span className={`num text-right font-semibold ${p.pnl >= 0 ? "text-good" : "text-crit"}`}>{signedUsd(p.pnl)}</span>
      {open && <span className="flex justify-end">{p.world && p.world.status !== "none" ? <WorldButton link={p.world} size="xs" /> : <span className="text-[10.5px] text-fg-3" title="Not listed on World">–</span>}</span>}
    </div>
  );
}
const OPEN_COLS = "grid-cols-[minmax(0,1fr)_40px_64px_90px_72px_70px]";
const DONE_COLS = "grid-cols-[minmax(0,1fr)_48px_76px_96px_84px]";

const FAKE: FlowNode[] = Array.from({ length: 40 }, (_, i) => ({ id: `f${i}`, label: "market", side: i % 3 ? "NO" : "YES", value: 100 - i, importance: 1 - i / 40, trades: 3, place: i < 26 ? "right" : "left" }));

// ---------- page ----------
export default function WalletIntelPage() {
  const { address = "" } = useParams();
  return <WalletPage key={address} address={address} />;
}

/** The whole wallet page for one address: search results and the signed-in user's Portfolio both use it. */
export function WalletPage({ address }: { address: string }) {
  const user = useAuth((s) => s.user);
  const q = useQuery({ queryKey: ["wallet-intel", address, user?.id ?? null], queryFn: () => fetchWallet(address), placeholderData: keepPreviousData });
  const nodes = useMemo<FlowNode[]>(() => (q.data?.map?.nodes ?? []).map((n) => ({ id: n.id, label: n.label, tip: n.tip, side: n.side, value: n.value, importance: n.importance,
    trades: n.trades, image: n.image, place: n.place, ring: n.ring })), [q.data?.map]);
  const [hl, setHl] = useState<string | null>(null);
  const [sp, setSp] = useSearchParams();
  const w = q.data;
  const asked = sp.get("tab");
  const tab: Tab = w?.chain !== "Solana" ? "pm" : asked === "perps" || asked === "pm" ? asked : w && w.activity.markets === 0 && w.activity.perp_markets > 0 ? "perps" : "pm";
  const setTab = (t: Tab) => setSp((prev) => { const n = new URLSearchParams(prev); n.set("tab", t); return n; }, { replace: true });
  const pq = useWalletPerps(address, !!w && w.chain === "Solana" && !w.locked && (w.activity.perp_markets > 0 || tab === "perps"));

  if (q.isLoading) return <div className="space-y-5"><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-[560px] rounded-2xl" /></div>;
  if (q.error || !q.data) return <div className="rounded-2xl border border-line bg-surface"><ErrorState error={q.error} retry={() => q.refetch()} /></div>;
  const d = q.data; const locked = d.locked;
  const byId = new Map((d.map?.nodes ?? []).map((n) => [n.id, n]));
  const hub = { name: short(d.address, 4), big: d.pnl ? signedUsd(d.pnl.total) : usd(d.activity.volume), caption: d.pnl ? "lifetime PnL" : "traded" };

  return (
    <div className="space-y-5 pb-12">
      <WalletHeader d={d} tab={tab} perps={pq.data} />
      {tab === "pm" ? (
        <ReadPipeline key={`${d.address}:pm`} kicker="Wallet Read" title="Who is this wallet?" locked={locked} lockedLabel="Skill" lockedSentence="Sign in to see its track record."
          working={`Reading ${int(d.activity.trades)} trades…`} sentence={d.read?.sentence ?? ""} steps={pmSteps(d, locked)} result={(ease) => <PmReadResult d={d} ease={ease} />} />
      ) : (() => { const pr = perpsRead(pq.data); return (
        <ReadPipeline key={`${d.address}:perps:${pq.data ? 1 : 0}`} kicker="Perps Read" title="How does it trade?" locked={locked} lockedLabel="Perps skill" lockedSentence="Sign in to see its perps track record."
          working="Reading its perps trades…" sentence={pr.sentence} steps={pr.steps} result={(ease) => (pq.data ? <PerpsReadResult p={pq.data} ease={ease} /> : null)} />
      ); })()}
      <WalletTabs tab={tab} setTab={setTab} d={d} />

      {tab === "pm" ? (<>
      {/* positions */}
      <div className="grid gap-5 lg:grid-cols-12">
        {locked || !d.map ? (
          <LockedPanel className="lg:col-span-8" title="What this wallet holds and held" kicker="Positions map" pill="Sign in to see its positions"><FlowGraph nodes={FAKE} links={[]} hub={hub} height={520} animate={false} /></LockedPanel>
        ) : (
          <Panel className="lg:col-span-8" kicker="Positions map" title="What this wallet holds and held" pad={false}>
            <p className="px-5 text-[13.5px] leading-relaxed text-fg-2">
              {d.activity.open ? <>{d.activity.open} open position{d.activity.open === 1 ? "" : "s"} on the right; </> : <>No open positions; </>}
              its biggest finished ones on the left, ringed <span className="text-good">green</span> where they won and <span className="text-crit">red</span> where they lost.
            </p>
            {nodes.length ? <FlowGraph nodes={nodes} links={[]} hub={hub} height={520} highlight={hl} onHover={setHl} renderCard={(n) => { const m = byId.get(n.id); return m ? <MarketNodeCard n={m} /> : null; }} />
              : <div className="grid h-[520px] place-items-center"><Empty title="No prediction-market positions yet" /></div>}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.05] px-5 py-3 text-[11px] text-fg-3">
              <span><span className="mr-1.5 inline-block h-0.5 w-4 rounded bg-yes align-middle" />YES position</span>
              <span><span className="mr-1.5 inline-block h-0.5 w-4 rounded bg-no align-middle" />NO position</span>
              <span><span className="mr-1.5 inline-block size-2.5 rounded-full border-2 border-good align-middle" />won</span>
              <span><span className="mr-1.5 inline-block size-2.5 rounded-full border-2 border-crit align-middle" />lost</span>
              <span className="ml-auto">Right: open now · left: biggest finished · click a market for details</span>
            </div>
          </Panel>
        )}
        <div className="flex flex-col gap-5 lg:col-span-4">
          {locked || !d.categories ? <LockedPanel title="Skill by category" kicker="Skill by category" pill="Sign in to see where it's good"><FakeRows n={4} /></LockedPanel> : (
            <Panel kicker="Skill by category" title="Where it's good">
              {!d.categories.length ? <Empty title="Not enough resolved markets yet" /> : (
                <ul className="space-y-3">
                  {d.categories.slice(0, 6).map((c) => (
                    <li key={c.name}>
                      <div className="flex items-baseline justify-between text-[12.5px]"><span className="capitalize text-fg">{c.name}</span>
                        <span className="text-fg-3"><span className={(c.skill_pct ?? 0) >= 0.9 ? "text-accent" : "text-fg-2"}>{c.skill_pct == null ? "unscored" : topText(c.skill_pct)}</span> · {c.markets} mkts · <span className={c.pnl >= 0 ? "text-good" : "text-crit"}>{signedUsd(c.pnl)}</span></span></div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-gradient-to-r from-accent/40 to-accent" style={{ width: `${(c.skill_pct ?? 0) * 100}%` }} /></div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
          {locked || !d.signals ? <LockedPanel title="Signals" kicker="Signals on this wallet" pill="Sign in to see its signals"><FakeRows n={3} /></LockedPanel> : (
            <Panel accent kicker="Signals on this wallet" title={d.signals.length ? `${d.signals.length} signal${d.signals.length === 1 ? "" : "s"}` : "No signals yet"}>
              {!d.signals.length ? <p className="text-[12.5px] text-fg-3">Tell hasn't flagged a trade from this wallet. Every trade it makes is scored live.</p> : (
                <ul className="-mx-1 max-h-[230px] space-y-1 overflow-y-auto">
                  {d.signals.map((s) => { const Icon = SIGNAL_ICON[s.type] ?? ShieldCheck; return (
                    <li key={s.id}><Link to={`/signals/${s.id}`} className="flex gap-2.5 rounded-xl px-2 py-2 hover:bg-white/[0.03]">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-accent/25 bg-accent/10 text-accent"><Icon className="size-3.5" /></span>
                      <span className="min-w-0 flex-1"><span className="block text-[11px] font-semibold text-fg">{TYPE_LABEL[s.type] ?? s.type} · <span className="num">{s.score}</span></span>
                        <span className="line-clamp-2 text-[12px] leading-snug text-fg-2">{s.sentence}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-fg-3">{ago(s.fired_at)}{s.grade ? (s.grade.won ? <span className="inline-flex items-center gap-0.5 text-good"><CheckCircle2 className="size-3" />called it</span> : <span className="inline-flex items-center gap-0.5 text-crit"><XCircle className="size-3" />missed</span>) : s.batch_id ? <span className="inline-flex items-center gap-0.5"><ShieldCheck className="size-3 text-accent" />on-chain</span> : null}</span></span>
                    </Link></li>
                  ); })}
                </ul>
              )}
            </Panel>
          )}
        </div>
      </div>

      {/* track record */}
      <div className="grid gap-5 lg:grid-cols-2">
        {locked || !d.pnl_series ? <LockedPanel title="Lifetime PnL" kicker="Lifetime PnL" pill="Sign in to see its PnL"><FakeLines /></LockedPanel>
          : <Panel kicker="Lifetime PnL" title={d.pnl ? `${signedUsd(d.pnl.realized)} realized · ${signedUsd(d.pnl.unrealized)} open` : "Realized PnL"}><PnlCurve points={d.pnl_series} /></Panel>}
        {locked || !d.calibration ? <LockedPanel title="Where it wins" kicker="Where it wins" pill="Sign in to see where it wins"><FakeLines /></LockedPanel>
          : <Panel kicker="Where it wins" title="Win rate by the price it paid"><Calibration buckets={d.calibration} /></Panel>}
      </div>

      {/* positions tables */}
      {!locked && d.positions && d.history && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel kicker="Open positions" title={`${d.positions.length} open`} pad={false}>
            <div className={`grid gap-3 px-6 pb-1 text-[10px] uppercase tracking-[0.12em] text-fg-3 ${OPEN_COLS}`}><span>Market</span><span>Side</span><span className="text-right">Value</span><span className="text-right">Entry → now</span><span className="text-right">PnL</span><span className="text-right">Trade</span></div>
            {!d.positions.length ? <div className="px-5 pb-5"><Empty title="No open positions" /></div> : <div className="max-h-[320px] overflow-y-auto px-2 pb-2">{d.positions.map((p) => <PositionRow key={p.market_id + p.side} p={p} />)}</div>}
          </Panel>
          <Panel kicker="Finished positions" title="Biggest wins and losses" pad={false}>
            <div className="grid grid-cols-[minmax(0,1fr)_48px_76px_96px_84px] gap-3 px-6 pb-1 text-[10px] uppercase tracking-[0.12em] text-fg-3"><span>Market</span><span>Side</span><span className="text-right">Stake</span><span className="text-right">Entry</span><span className="text-right">PnL</span></div>
            {!d.history.length ? <div className="px-5 pb-5"><Empty title="Nothing finished yet" /></div> : <div className="max-h-[320px] overflow-y-auto px-2 pb-2">{d.history.map((p) => <PositionRow key={p.market_id + p.side} p={p} />)}</div>}
          </Panel>
        </div>
      )}

      </>) : <WalletPerpsTab q={pq} chain={d.chain} locked={locked} />}

      {/* around it */}
      {!locked && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel kicker="Funding trail" title={d.chain === "Polygon" ? "Funding trail" : `${d.funding?.length ?? 0} transfers`}>
            {d.chain === "Polygon" ? <p className="text-[12.5px] leading-relaxed text-fg-3">Polygon funding trails are being built. Tell traces Solana wallets' funding today.</p>
              : !d.funding?.length ? <p className="text-[12.5px] text-fg-3">No funding transfers traced for this wallet yet.</p> : (
                <ul className="-mx-1 max-h-[240px] space-y-0.5 overflow-y-auto">
                  {d.funding.map((f, i) => (
                    <li key={i} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] hover:bg-white/[0.03]">
                      {f.dir === "in" ? <ArrowDownLeft className="size-3.5 shrink-0 text-good" /> : <ArrowUpRight className="size-3.5 shrink-0 text-heat-2" />}
                      <Link to={`/w/${f.other}`} className="num min-w-0 truncate text-fg-2 hover:text-accent">{f.name ?? short(f.other, 5)}</Link>
                      <span className="num ml-auto shrink-0 text-fg">{f.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} {f.asset}</span>
                      <span className="w-14 shrink-0 text-right text-[10.5px] text-fg-3">{ago(f.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
          </Panel>
          <Panel kicker="Linked wallets" title={d.entities?.length ? "Same owner, we believe" : "Linked wallets"}>
            {!d.entities?.length ? <p className="text-[12.5px] text-fg-3">No linked wallets found. Links come from funding trails and wallets trading in lockstep.</p> : (
              <ul className="space-y-2">
                {d.entities.map((e) => (
                  <li key={e.id} className="flex items-center justify-between rounded-lg bg-white/[0.02] px-3 py-2 text-[12.5px]">
                    <span className="text-fg">{e.name ?? (e.kind === "family" ? "Funding family" : "Wallet cluster")}</span>
                    <span className="text-fg-3"><span className="num text-fg">{e.size}</span> wallets{e.confidence != null ? ` · ${Math.round(e.confidence * 100)}% sure` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
      {tab === "pm" && <p className="flex items-center gap-1.5 text-[11px] text-fg-3"><Target className="size-3" />Intelligence only. Positions are rebuilt from this wallet's own trades and valued at the resolved outcome or the latest price; skill is shrunk toward zero until luck is ruled out.</p>}
    </div>
  );
}
