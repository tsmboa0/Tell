// Perps market page: what the price is doing and who is moving it (header, Perps Read), the traders map with the
// market as the hub (long = blue, short = rose, red ring = near liquidation), positions closest to liquidation and the
// liquidation ladder, post-mortems of the biggest moves, skilled vs crowd, price with liquidations, big trades.
// Signed out: the header only (public market stats), every section locked.
import { earlyFetch } from "../lib/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Clock, Flame, Gauge as GaugeIcon, Layers, ScanSearch, Share2, Star, Target, Users, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Empty, ErrorState, Skeleton } from "../components/ui";
import { useAuth } from "../lib/auth";
import { ago, int, short, usd } from "../lib/format";
import { Gauge, ModelPill, PhoenixButton } from "./bits";
import { FlowGraph, type FlowNode } from "./FlowGraph";
import { SmartCrowdLines } from "./IntelCharts";
import { FakeLines, FakeRows, HeaderAction, LockedPanel, Panel, Pill, signedUsd, topText, useWatch } from "./MarketIntel";
import { fmtPx, LiqLadder, LiqRuler, PriceLiqChart, RISK } from "./PerpCharts";
import { ReadPipeline, type ReadStep } from "./ReadPipeline";
import { CONF } from "./TellRead";
import { base, coinImg, CoinIcon, SidePill, VENUE } from "./WalletPerps";

const BASE = import.meta.env.BASE_URL;
const preview = () => new URLSearchParams(window.location.search).get("preview");

interface PerpPosition { side: "long" | "short"; size: number; entry: number | null; leverage: number | null; liq_price: number | null; liq_distance: number | null; risk: "high" | "medium" | "low" | null; upnl: number }
interface Trader {
  who: string; side: "long" | "short"; net: number; gross: number; trades: number; venues: string[]; liquidations: number; importance: number;
  skill_pct: number | null; pnl_all: number | null; win_rate: number | null; closes: number; fresh: boolean; position: PerpPosition | null;
}
interface Comp { key: string; label: string; dir: number; strength: number; evidence: string }
interface PerpIntelData {
  market: string; venues: string[]; price: number; change_24h: number | null; vol_24h: number; trades_24h: number; traders_24h: number; liq_24h: number;
  buy_24h: number; sell_24h: number; volume: number; trades: number; since: string | null; venue_split: Array<{ venue: string; vol: number; trades: number }>;
  signed_in: boolean; locked: boolean;
  // the cascade-risk model (ml/cascade; signed in only): the chance the next hour brings a liquidation wave
  cascade?: { model: string; p: number; vs_normal: number; level: "high" | "elevated" | "normal"; step: string; liquidated_last_hour: number;
    fuel: { longs_within_2pct: number; longs_within_5pct: number; shorts_within_2pct: number; shorts_within_5pct: number };
    tested: { wave_rate_high: number; wave_rate_elevated: number; base_rate: number; waves_caught_top5: number } } | null;
  read?: { score: number; dir: "long" | "short" | null; confidence: "high" | "medium" | "low"; components: Comp[]; sentence: string };
  nodes?: Trader[]; lines?: Array<{ d: string; skilled: number | null; crowd: number | null; liq_long: number; liq_short: number }>;
  price_series?: Array<{ t: string; p: number; vol: number; liq_long: number; liq_short: number }>;
  ladder?: Array<{ lo: number; hi: number; long: number; short: number }>; near_liq?: { long: number; short: number };
  postmortems?: Array<{ day: string; move: number; skilled_net_before: number; crowd_net_before: number; liq_long: number; liq_short: number; winners: Array<{ who: string; pnl: number; skill_pct: number | null }>; sentence: string }>;
  liquidations?: Array<{ t: string; venue: string; who: string; side: "long" | "short"; usd: number; price: number; pnl: number }>;
  tape?: Array<{ t: string; venue: string; who: string; kind: string; side: "long" | "short"; usd: number; price: number; leverage: number | null; skill_pct: number | null }>;
  funding?: { venue: string; hourly: number; apr: number; at: string } | null; open_interest_est?: number;
  at_risk?: Array<PerpPosition & { who: string; opened_at: string | null; skill_pct: number | null }>;
}

async function fetchPerp(market: string): Promise<PerpIntelData> {
  const r = await earlyFetch(`${BASE}api/intel/perp/${market}${preview() ? `?preview=${preview()}` : ""}`, { credentials: "same-origin" });
  if (!r.ok) throw new Error(r.status === 404 ? "We don't index that perp market yet." : `Couldn't load this market (${r.status})`);
  return r.json();
}

const KIND: Record<string, string> = { increase: "Open / add", decrease: "Reduce / close", liquidation: "Liquidated", fill: "Fill" };
const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dirWord = (dir: number) => (dir > 0 ? "Buying" : dir < 0 ? "Selling" : "Flat");
const velocityOnly = (venues: string[]) => venues.length === 1 && venues[0] === "velocity";

// ---------- header ----------
function PerpHeader({ d }: { d: PerpIntelData }) {
  const [watching, toggleWatch] = useWatch(`perp:${d.market}`);
  const share = async () => { try { await navigator.clipboard.writeText(window.location.href.replace(/([?&])preview=[^&]+&?/, "$1").replace(/[?&]$/, "")); } catch { /* blocked */ } };
  const buyShare = d.buy_24h + d.sell_24h > 0 ? d.buy_24h / (d.buy_24h + d.sell_24h) : null;
  const up = (d.change_24h ?? 0) >= 0;
  return (
    <header className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-gradient-to-br from-surface via-surface to-accent/[0.05] px-6 py-6">
      <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 size-72 rounded-full bg-accent/[0.06] blur-3xl" />
      <div className="relative flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="relative size-[76px] shrink-0">
          <div className="grid size-full place-items-center rounded-full bg-gradient-to-br from-surface-2 to-surface shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_12px_40px_-12px_rgba(45,212,191,0.25)]">
            <CoinIcon market={d.market} className="size-[60px]" />
          </div>
          <img src={`${BASE}brand/sources/solana.svg`} alt="Solana" className="absolute -bottom-0.5 -right-0.5 size-6 rounded-full bg-[#0c1219] p-1 ring-2 ring-bg" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] font-semibold leading-tight tracking-tight text-fg">{base(d.market)} <span className="text-fg-3">Perp</span></h1>
            {d.venues.map((v) => <span key={v} className="inline-flex h-6 items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-fg-3">{VENUE[v] ?? v}</span>)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3">
            <span className="num text-[30px] font-semibold leading-none tracking-tight text-fg">{fmtPx(d.price)}</span>
            {d.change_24h != null && <span className={`num inline-flex items-center text-[14px] font-semibold ${up ? "text-good" : "text-crit"}`}>{up ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}{Math.abs(d.change_24h * 100).toFixed(2)}%</span>}
            <span className="text-[13px] text-fg-3">{usd(d.vol_24h)} traded in 24h · {int(d.trades_24h)} trades · {usd(d.volume)} all time</span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Pill><Users className="size-3.5" /><span className="num text-fg">{int(d.traders_24h)}</span> traders 24h</Pill>
            <Pill title="Positions force-closed in the last 24 hours"><Flame className="size-3.5 text-crit" /><span className="num text-fg">{usd(d.liq_24h)}</span> liquidated 24h</Pill>
            {buyShare != null && (
              <Pill title="Share of 24h directional money that was buying (opening longs, closing shorts)">
                <span className="relative h-1.5 w-14 overflow-hidden rounded-full bg-no/60"><span className="absolute inset-y-0 left-0 bg-yes" style={{ width: `${buyShare * 100}%` }} /></span>
                <span className="num text-fg">{Math.round(buyShare * 100)}%</span> buying
              </Pill>
            )}
            {d.cascade && (
              <ModelPill icon={<Activity className="size-3.5" />} label="Cascade risk · 1h" level={d.cascade.level} model={d.cascade.model}
                value={d.cascade.level === "normal" ? "Normal" : `${d.cascade.level === "high" ? "High" : "Elevated"} · ${d.cascade.vs_normal >= 10 ? Math.round(d.cascade.vs_normal) : d.cascade.vs_normal.toFixed(1)}× normal`}
                tested={`On weeks it never saw, the riskiest 5% of moments held ${Math.round(d.cascade.tested.waves_caught_top5 * 100)}% of all liquidation waves. A wave: the next hour's liquidations reach 5× this market's usual hour and $100k.`}>
                {`${(d.cascade.p * 100).toFixed(d.cascade.p < 0.01 ? 2 : 1)}% chance the next hour brings a liquidation wave (normal: ${(d.cascade.tested.base_rate * 100).toFixed(1)}%). `}
                {`Leverage opened in the last 48 hours with a liquidation price within 2% of here: ${usd(d.cascade.fuel.longs_within_2pct)} long, ${usd(d.cascade.fuel.shorts_within_2pct)} short (some since closed). Liquidated in the last hour: ${usd(d.cascade.liquidated_last_hour)}.`}
              </ModelPill>
            )}
            {d.funding && <Pill title={`${VENUE[d.funding.venue] ?? d.funding.venue} funding: ${(d.funding.hourly * 100).toFixed(4)}% per hour. Positive: longs pay shorts.`}>Funding <span className={`num ${d.funding.apr >= 0 ? "text-yes" : "text-no"}`}>{d.funding.apr >= 0 ? "+" : ""}{(d.funding.apr * 100).toFixed(1)}%</span> APR</Pill>}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <PhoenixButton market={d.market} venues={d.venues} size="md" label={`Trade ${d.market.replace(/-PERP$/, "")} on Phoenix`} />
          <div className="flex items-center gap-1">
            <HeaderAction icon={<Share2 className="size-4" />} onClick={share}>Share</HeaderAction>
            <HeaderAction icon={<Star className={`size-4 ${watching ? "fill-accent" : ""}`} />} onClick={toggleWatch} active={watching}>{watching ? "Watching" : "Watch"}</HeaderAction>
          </div>
          {d.since && <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-3"><Clock className="size-3.5" />Indexed since {fmtDay(d.since.slice(0, 10))}</span>}
        </div>
      </div>
    </header>
  );
}

/** The card a clicked trader opens on the map: who they are, and their open position's liquidation level. */
function TraderCard({ n, price, market, venues }: { n: Trader; price: number; market: string; venues: string[] }) {
  const nav = useNavigate(); const p = n.position;
  return (
    <div>
      <div className="flex items-center gap-2 pr-5">
        <span className="num text-[12.5px] font-semibold text-fg">{short(n.who, 5)}</span>
        {n.skill_pct != null && <span className={`rounded-full px-1.5 text-[10px] font-medium ${n.skill_pct >= 0.9 ? "bg-accent/12 text-accent" : "bg-white/[0.05] text-fg-3"}`}>{topText(n.skill_pct)}</span>}
      </div>
      <div className="mt-0.5 text-[10.5px] text-fg-3">{n.venues.map((v) => VENUE[v] ?? v).join(" · ")} · {n.trades} trades in 7 days</div>
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        <div><div className="text-[9.5px] uppercase tracking-[0.12em] text-fg-3">Net 7d</div><div className={`num mt-0.5 text-[12px] font-semibold ${n.net >= 0 ? "text-yes" : "text-no"}`}>{n.net >= 0 ? "+" : "−"}{usd(Math.abs(n.net))}</div></div>
        <div><div className="text-[9.5px] uppercase tracking-[0.12em] text-fg-3">Realized</div><div className={`num mt-0.5 text-[12px] font-semibold ${n.pnl_all == null ? "text-fg-3" : n.pnl_all >= 0 ? "text-good" : "text-crit"}`}>{n.pnl_all == null ? "–" : signedUsd(n.pnl_all)}</div></div>
        <div><div className="text-[9.5px] uppercase tracking-[0.12em] text-fg-3">Win rate</div><div className="num mt-0.5 text-[12px] font-semibold text-fg">{n.win_rate == null ? "–" : `${Math.round(n.win_rate * 100)}%`}</div></div>
      </div>
      {p ? (
        <div className="mt-3 rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
          <div className="flex items-center gap-1.5 text-[10.5px]"><SidePill side={p.side} /><span className="num font-semibold text-fg">{usd(p.size)}</span>{p.leverage && <span className="num text-fg-3">{p.leverage.toFixed(1)}x</span>}
            {p.risk && <span className={`ml-auto rounded-full px-1.5 py-px text-[9.5px] font-semibold ring-1 ${RISK[p.risk].cls}`}>{RISK[p.risk].label}</span>}</div>
          <div className="mt-2"><LiqRuler side={p.side} entry={p.entry} liq={p.liq_price} price={price} /></div>
        </div>
      ) : <div className="mt-3 text-[10.5px] text-fg-3">No open Jupiter position we can see{n.liquidations ? ` · liquidated ${n.liquidations}× this week` : ""}.</div>}
      <div className={`mt-3 grid gap-1.5 ${venues.includes("phoenix") ? "grid-cols-2" : ""}`}>
        {velocityOnly(n.venues) ? <div className="grid h-7 place-items-center text-[10.5px] text-fg-3">Owner not resolved</div> : (
          <button onClick={() => nav(`/w/${n.who}?tab=perps`)} className="inline-flex h-7 w-full items-center justify-center gap-1 rounded-lg bg-white/[0.06] text-[11.5px] font-medium text-fg hover:bg-accent hover:text-bg">
            Analyze <ArrowUpRight className="size-3" />
          </button>
        )}
        <PhoenixButton market={market} venues={venues} size="sm" label="Phoenix" className="w-full" />
      </div>
    </div>
  );
}

function PostMortemCard({ pm, n }: { pm: NonNullable<PerpIntelData["postmortems"]>[number]; n: number }) {
  const up = pm.move >= 0; const called = Math.abs(pm.skilled_net_before) > 1000 && Math.sign(pm.skilled_net_before) === Math.sign(pm.move);
  const caught = Math.abs(pm.skilled_net_before) > 1000 && !called; const liq = up ? pm.liq_short : pm.liq_long;
  return (
    <div className="flex flex-col rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
      <div className="flex items-center gap-2">
        <span className="grid size-6 place-items-center rounded-full border border-accent/50 text-[10.5px] font-semibold text-accent">{n}</span>
        <span className="text-[12px] text-fg-3">{fmtDay(pm.day)}</span>
        <span className={`num ml-auto inline-flex items-center text-[20px] font-semibold leading-none ${up ? "text-good" : "text-crit"}`}>{up ? <ArrowUpRight className="size-5" /> : <ArrowDownRight className="size-5" />}{Math.abs(pm.move * 100).toFixed(1)}%</span>
      </div>
      <p className="mt-3 flex-1 text-[12.5px] leading-relaxed text-fg-2">{pm.sentence}</p>
      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.05] pt-2.5">
        {([["Skilled, day before", pm.skilled_net_before], ["Crowd, day before", pm.crowd_net_before]] as Array<[string, number]>).map(([k, v]) => (
          <div key={k}><div className="text-[9.5px] uppercase tracking-[0.1em] text-fg-3">{k}</div><div className={`num mt-0.5 text-[12px] font-semibold ${v >= 0 ? "text-yes" : "text-no"}`}>{v >= 0 ? "buy " : "sell "}{usd(Math.abs(v))}</div></div>
        ))}
        <div><div className="text-[9.5px] uppercase tracking-[0.1em] text-fg-3">{up ? "Shorts" : "Longs"} liquidated</div><div className="num mt-0.5 text-[12px] font-semibold text-crit">{usd(liq)}</div></div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {called ? <span className="inline-flex items-center gap-1 rounded-full bg-good/10 px-2 py-0.5 text-[10.5px] font-semibold text-good ring-1 ring-good/30"><CheckCircle2 className="size-3" />Skilled money called it</span>
          : caught ? <span className="inline-flex items-center gap-1 rounded-full bg-crit/10 px-2 py-0.5 text-[10.5px] font-semibold text-crit ring-1 ring-crit/30"><XCircle className="size-3" />Skilled money was caught</span>
          : <span className="rounded-full bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-fg-3">Skilled money sat out</span>}
        {pm.winners.slice(0, 2).map((w) => <Link key={w.who} to={`/w/${w.who}?tab=perps`} className="num rounded-full bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-fg-2 hover:text-accent">{short(w.who, 3)} <span className="text-good">{signedUsd(w.pnl)}</span></Link>)}
      </div>
    </div>
  );
}

const FAKE: FlowNode[] = Array.from({ length: 48 }, (_, i) => ({ id: `f${i}`, label: "trader", side: i % 3 ? "NO" : "YES", value: 100 - i, importance: 1 - i / 48, trades: 3 }));

// ---------- page ----------
export default function PerpIntelPage() {
  const { market = "" } = useParams(); const mk = market.toUpperCase();
  const user = useAuth((s) => s.user);
  const q = useQuery({ queryKey: ["perp-intel", mk, user?.id ?? null], queryFn: () => fetchPerp(mk), placeholderData: keepPreviousData });
  const [hl, setHl] = useState<string | null>(null);
  const nodes = useMemo<FlowNode[]>(() => (q.data?.nodes ?? []).map((n) => ({
    id: n.who, label: `${n.who.slice(0, 4)}…`, tip: `${short(n.who, 4)}${n.skill_pct != null ? ` · ${topText(n.skill_pct)}` : ""}`, side: n.side === "long" ? "YES" : "NO",
    value: Math.abs(n.net), importance: n.importance, trades: Math.min(6, Math.max(1, Math.round(Math.log2(1 + n.trades)))),
    ring: n.position?.risk === "high" ? "bad" : null, badges: { top: (n.skill_pct ?? 0) >= 0.9, fresh: n.fresh },
  })), [q.data?.nodes]);

  if (q.isLoading) return <div className="space-y-5"><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-[560px] rounded-2xl" /></div>;
  if (q.error || !q.data) return <div className="rounded-2xl border border-line bg-surface"><ErrorState error={q.error} retry={() => q.refetch()} /></div>;
  const d = q.data; const locked = d.locked; const r = d.read;
  const byWho = new Map((d.nodes ?? []).map((n) => [n.who, n]));
  const hub = { name: d.market, big: fmtPx(d.price), caption: "last price", image: coinImg(d.market) };
  const comp = (k: string) => r?.components.find((c) => c.key === k);
  const steps: ReadStep[] = [
    { icon: ScanSearch, title: "Trades 24h", value: d.trades_24h, fmt: (v) => int(v), sub: `${usd(d.vol_24h)} · ${int(d.traders_24h)} traders`, open: true },
    { icon: Target, title: "Skilled", value: 1, fmt: () => dirWord(comp("skilled")?.dir ?? 0), sub: comp("skilled")?.evidence.match(/(\d+)% buying/) ? `${comp("skilled")!.evidence.match(/(\d+)% buying/)![1]}% of $ buying` : "top-10% traders", open: !!r },
    { icon: GaugeIcon, title: "Flow", value: 1, fmt: () => dirWord(comp("flow")?.dir ?? 0), sub: (comp("flow")?.evidence ?? "").replace(/ of .*$/, "").replace("net buying", "net buy").replace("net selling", "net sell"), open: !!r },
    { icon: AlertTriangle, title: "Leverage", value: (d.near_liq?.long ?? 0) + (d.near_liq?.short ?? 0), fmt: (v) => usd(v), sub: "within 5% of liq.", open: !!r },
    { icon: Layers, title: "Venues", value: d.venue_split.length, fmt: (v) => String(Math.round(v)), sub: d.venue_split[0] ? `${VENUE[d.venue_split[0].venue] ?? d.venue_split[0].venue} ${Math.round((d.venue_split[0].vol / Math.max(1, d.vol_24h)) * 100)}%` : "", open: true },
  ];
  const conf = r ? CONF[r.confidence] : null;
  const marks = (d.postmortems ?? []).map((p, i) => ({ day: p.day, n: i + 1 }));

  return (
    <div className="space-y-5 pb-12">
      <PerpHeader d={d} />
      <ReadPipeline key={d.market} kicker="Perps Read" title="Here's the tell" locked={locked} lockedLabel="Tell's read" lockedSentence="Sign in to see which side the skilled money is on."
        working={`Reading ${int(d.trades_24h)} trades…`} sentence={r?.sentence ?? ""} steps={steps}
        result={(ease) => r && (
          <div className="flex items-center gap-3">
            <Gauge score={Math.round(r.score * ease)} size={64} muted={r.score < 35} />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-fg-3">Signal strength</div>
              <div className={`mt-0.5 truncate text-[14px] font-semibold ${r.dir === "long" ? "text-yes" : r.dir === "short" ? "text-no" : "text-fg"}`}>{r.dir ? `Leaning ${r.dir}` : "No clear side"}</div>
              {conf && <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${conf.cls}`}><conf.icon className="size-3" />{conf.label}</span>}
            </div>
          </div>
        )} />

      {/* traders map + liquidation risk */}
      <div className="grid gap-5 lg:grid-cols-12">
        {locked || !d.nodes ? (
          <LockedPanel className="lg:col-span-8" title="Who is moving this market" kicker="Traders map" pill="Sign in to see the traders"><FlowGraph nodes={FAKE} links={[]} hub={hub} height={560} animate={false} /></LockedPanel>
        ) : (
          <Panel className="lg:col-span-8" kicker="Traders map" title="Who is moving this market" pad={false}>
            <p className="px-5 text-[13.5px] leading-relaxed text-fg-2">The {nodes.length} traders with the biggest net position this week. <span className="text-yes">Blue</span> is net long, <span className="text-no">rose</span> net short; a <span className="text-crit">red ring</span> means their open position is close to liquidation. Click one for its liquidation level.</p>
            {nodes.length ? <FlowGraph nodes={nodes} links={[]} hub={hub} height={560} highlight={hl} onHover={setHl} sideLabels={{ YES: "long", NO: "short" }}
              renderCard={(n) => { const t = byWho.get(n.id); return t ? <TraderCard n={t} price={d.price} market={d.market} venues={d.venues} /> : null; }} />
              : <div className="grid h-[560px] place-items-center"><Empty title="No trades this week" /></div>}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.05] px-5 py-3 text-[11px] text-fg-3">
              <span><span className="mr-1.5 inline-block h-0.5 w-4 rounded bg-yes align-middle" />net long</span>
              <span><span className="mr-1.5 inline-block h-0.5 w-4 rounded bg-no align-middle" />net short</span>
              <span><span className="mr-1.5 inline-block size-2 rounded-full bg-accent align-middle" />top-10% trader</span>
              <span><span className="mr-1.5 inline-block size-2 rounded-full bg-[#f2b13c] align-middle" />new this week</span>
              <span><span className="mr-1.5 inline-block size-2.5 rounded-full border-2 border-crit align-middle" />near liquidation</span>
              <span className="ml-auto">Size: net dollars over 7 days, all venues</span>
            </div>
          </Panel>
        )}
        <div className="flex flex-col gap-5 lg:col-span-4">
          {locked || !d.at_risk ? <LockedPanel title="Near liquidation" kicker="Near liquidation" pill="Sign in to see positions at risk"><FakeRows n={5} /></LockedPanel> : (
            <Panel accent kicker="Near liquidation" title={`${usd((d.near_liq?.long ?? 0) + (d.near_liq?.short ?? 0))} within 5%`}>
              {!d.at_risk.length ? <p className="text-[12.5px] text-fg-3">No open Jupiter positions we can see near their liquidation level.</p> : (
                <ul className="-mx-1 max-h-[300px] space-y-0.5 overflow-y-auto">
                  {d.at_risk.map((p) => (
                    <li key={p.who + p.side} onMouseEnter={() => setHl(p.who)} onMouseLeave={() => setHl(null)}>
                      <Link to={`/w/${p.who}?tab=perps`} className="block rounded-lg px-2 py-2 hover:bg-white/[0.03]">
                        <div className="flex items-center gap-2 text-[12px]">
                          <SidePill side={p.side} /><span className="num text-fg">{short(p.who, 4)}</span>
                          {p.skill_pct != null && p.skill_pct >= 0.9 && <span className="rounded-full bg-accent/12 px-1.5 text-[9.5px] text-accent">{topText(p.skill_pct)}</span>}
                          <span className="num ml-auto font-semibold text-fg">{usd(p.size)}</span><span className="num w-11 text-right text-fg-3">{p.leverage ? `${p.leverage.toFixed(0)}x` : ""}</span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="flex-1"><LiqRuler side={p.side} entry={p.entry} liq={p.liq_price} price={d.price} size="sm" /></div>
                          <span className={`num w-24 text-right text-[10.5px] ${p.risk === "high" ? "text-crit" : p.risk === "medium" ? "text-heat-2" : "text-fg-3"}`}>{((p.liq_distance ?? 0) * 100).toFixed(1)}% · {fmtPx(p.liq_price)}</span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
          {locked || !d.ladder ? <LockedPanel title="Liquidation map" kicker="Liquidation map" pill="Sign in to see where leverage sits"><FakeLines /></LockedPanel> : (
            <Panel kicker="Liquidation map" title="Where leverage gets wiped out"><LiqLadder rows={d.ladder} price={d.price} /></Panel>
          )}
        </div>
      </div>

      {/* post-mortems */}
      {locked || !d.postmortems ? <LockedPanel title="Why it moved" kicker="Post-mortems" pill="Sign in to see why it moved"><FakeRows n={3} /></LockedPanel> : (
        <Panel kicker="Post-mortems" title="Why it moved" right={<span className="text-[11px] text-fg-3">The biggest daily moves in the last 45 days, and who saw them coming</span>}>
          {!d.postmortems.length ? <p className="text-[12.5px] text-fg-3">No big moves to explain yet.</p> : (
            <div className="grid gap-3 lg:grid-cols-3">{d.postmortems.map((p, i) => <PostMortemCard key={p.day} pm={p} n={i + 1} />)}</div>
          )}
        </Panel>
      )}

      {/* over time */}
      <div className="grid gap-5 lg:grid-cols-2">
        {locked || !d.lines ? <LockedPanel title="Skilled traders vs everyone else" kicker="Skilled vs crowd" pill="Sign in to see skilled money"><FakeLines /></LockedPanel>
          : <Panel kicker="Skilled vs crowd" title="Skilled traders vs everyone else"><SmartCrowdLines points={d.lines.map((l) => ({ d: l.d, skilled: l.skilled, crowd: l.crowd, price: null }))} mode="long" /></Panel>}
        {locked || !d.price_series ? <LockedPanel title="Price and liquidations" kicker="Price and liquidations" pill="Sign in to see liquidations"><FakeLines /></LockedPanel>
          : <Panel kicker="Price and liquidations" title="Last 14 days, hourly"><PriceLiqChart points={d.price_series} marks={marks} />
              <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-fg-3"><span><span className="mr-1.5 inline-block h-0.5 w-4 bg-accent align-middle" />price</span><span><span className="mr-1.5 inline-block size-2 bg-yes align-middle" />longs liquidated</span><span><span className="mr-1.5 inline-block size-2 bg-no align-middle" />shorts liquidated</span>{marks.length > 0 && <span className="ml-auto">Numbers match the post-mortems</span>}</div>
            </Panel>}
      </div>

      {/* tape */}
      <div className="grid gap-5 lg:grid-cols-12">
        {locked || !d.tape ? <LockedPanel className="lg:col-span-5" title="Biggest trades, 24h" kicker="Big trades" pill="Sign in to see the big trades"><FakeRows n={6} /></LockedPanel> : (
          <Panel className="lg:col-span-5" kicker="Big trades" title="Biggest trades, 24h" pad={false}>
            <div className="max-h-[340px] overflow-y-auto px-2 pb-3">
              {d.tape.map((t, i) => (
                <div key={i} className="grid grid-cols-[54px_minmax(0,1fr)_92px_74px] items-center gap-2 rounded-lg px-3 py-1.5 text-[12px] hover:bg-white/[0.03]">
                  <SidePill side={t.side} />
                  <span className="min-w-0 truncate">{velocityOnly([t.venue]) ? <span className="num text-fg-2">{short(t.who, 4)}</span> : <Link to={`/w/${t.who}?tab=perps`} className="num text-fg-2 hover:text-accent">{short(t.who, 4)}</Link>}
                    {t.skill_pct != null && t.skill_pct >= 0.9 && <span className="ml-1.5 rounded-full bg-accent/12 px-1.5 text-[9.5px] text-accent">{topText(t.skill_pct)}</span>}
                    <span className="ml-1.5 text-[10.5px] text-fg-3">{KIND[t.kind] ?? t.kind} · {VENUE[t.venue] ?? t.venue}</span></span>
                  <span className="num text-right font-semibold text-fg">{usd(t.usd)}{t.leverage ? <span className="ml-1 text-[10px] font-normal text-fg-3">{t.leverage.toFixed(0)}x</span> : null}</span>
                  <span className="text-right text-[11px] text-fg-3">{ago(t.t)}</span>
                </div>
              ))}
            </div>
          </Panel>
        )}
        {locked || !d.liquidations ? <LockedPanel className="lg:col-span-4" title="Latest liquidations" kicker="Liquidations" pill="Sign in to see liquidations"><FakeRows n={6} /></LockedPanel> : (
          <Panel className="lg:col-span-4" kicker="Liquidations" title="Latest liquidations" pad={false}>
            <div className="max-h-[340px] overflow-y-auto px-2 pb-3">
              {!d.liquidations.length ? <div className="px-3 text-[12.5px] text-fg-3">None recorded.</div> : d.liquidations.map((l, i) => (
                <div key={i} className="grid grid-cols-[54px_minmax(0,1fr)_80px_56px] items-center gap-2 rounded-lg px-3 py-1.5 text-[12px] hover:bg-white/[0.03]">
                  <SidePill side={l.side} />
                  <span className="min-w-0 truncate">{velocityOnly([l.venue]) ? <span className="num text-fg-2">{short(l.who, 4)}</span> : <Link to={`/w/${l.who}?tab=perps`} className="num text-fg-2 hover:text-accent">{short(l.who, 4)}</Link>}<span className="ml-1.5 text-[10.5px] text-fg-3">at {fmtPx(l.price)}</span></span>
                  <span className="num text-right font-semibold text-crit">{usd(l.usd)}</span>
                  <span className="text-right text-[11px] text-fg-3">{ago(l.t)}</span>
                </div>
              ))}
            </div>
          </Panel>
        )}
        <Panel className="lg:col-span-3" kicker="Venues" title="Where it trades">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2">
            {d.venue_split.map((v, i) => <span key={v.venue} style={{ width: `${(v.vol / Math.max(1, d.vol_24h)) * 100}%`, opacity: 1 - i * 0.28 }} className="h-full bg-accent first:rounded-l-full last:rounded-r-full" />)}
          </div>
          <ul className="mt-3 space-y-2">
            {d.venue_split.map((v) => (
              <li key={v.venue} className="flex items-baseline justify-between text-[12.5px]"><span className="text-fg">{VENUE[v.venue] ?? v.venue}</span><span className="text-fg-3"><span className="num text-fg">{usd(v.vol)}</span> · {Math.round((v.vol / Math.max(1, d.vol_24h)) * 100)}%</span></li>
            ))}
          </ul>
          {!locked && d.open_interest_est != null && (
            <div className="mt-4 border-t border-white/[0.05] pt-3 text-[12px]">
              <div className="flex justify-between"><span className="text-fg-3">Open interest (Jupiter, est.)</span><span className="num text-fg">{usd(d.open_interest_est)}</span></div>
              <div className="mt-1.5 flex justify-between"><span className="text-fg-3">Longs near liquidation</span><span className="num text-yes">{usd(d.near_liq?.long ?? 0)}</span></div>
              <div className="mt-1.5 flex justify-between"><span className="text-fg-3">Shorts near liquidation</span><span className="num text-no">{usd(d.near_liq?.short ?? 0)}</span></div>
            </div>
          )}
        </Panel>
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-fg-3"><Target className="size-3" />Intelligence only. Trades from Jupiter Perps, Phoenix and Velocity. Liquidation levels are estimates from entry and leverage (Jupiter, which publishes leverage per position); skill ranks PnL per dollar traded, shrunk for luck, among traders with 10+ closes.</p>
    </div>
  );
}
