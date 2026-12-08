// Pulse: the landing dashboard. Read it (Live Brief), see it (The Current, Market Heat), prove it (receipts).
import { DashboardTour } from "../components/Tour";
import { useQuery } from "@tanstack/react-query";
import { HeroSearch, type Trending } from "../home/HeroSearch";
import { get } from "../lib/api";
import { type ReactNode, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Addr } from "../components/Addr";
import { SignalItem } from "../components/SignalItem";
import { Card, CardHead, Empty, ErrorState, MarketLink, ScoreBadge, Segmented, SideTag, Skeleton, SkeletonRows, VenueChip } from "../components/ui";
import { type Batch, type Pulse as PulseData, type Signal, useFlows, useLedgerStats, usePulse } from "../lib/api";
import { ago, cents, int, marketTitle, move, TYPE_LABEL, usd, VENUE_LABEL } from "../lib/format";
import { Current, CurrentTable } from "../viz/Current";
import { Bars, TugOfWar } from "../viz/small";
import { Zap, Bitcoin, ChartLine, ChartSpline, CheckCircle2, Clapperboard, CloudSun, Cpu, ExternalLink, Flame, FlaskConical, Landmark, Radio, ShieldCheck, Table2, Trophy, XCircle } from "lucide-react";
import { PhoenixButton, WorldButton } from "../intel/bits";
import { CoinIcon } from "../intel/WalletPerps";
import { GradeChip, usePerpSignals, usePerpVenues } from "../intel/PerpsPanels";
import { type HeatMode, Treemap } from "../viz/Treemap";

const CAT_ICON: Record<string, typeof Flame> = { sports: Trophy, politics: Landmark, economics: ChartLine, crypto: Bitcoin, finance: ChartLine, culture: Clapperboard, entertainment: Clapperboard, weather: CloudSun, science: FlaskConical, tech: Cpu };

function VenueStrip({ data }: { data: PulseData }) {
  const venues = (["world", "polymarket"] as const).filter((v) => data.venues[v]);
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {venues.map((v) => {
        const s = data.venues[v]!;
        const hourly = data.hourly.filter((h) => h.venue === v).slice(-24).map((h) => h.volume);
        return (
          <Card key={v} className="p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[13px] font-medium text-fg"><img src={`${import.meta.env.BASE_URL}brand/sources/${v}.png`} alt="" className="size-6 rounded-full ring-1 ring-white/10" />{VENUE_LABEL[v]}</span>
              <span className="text-[11px] text-fg-3">last 24h</span>
            </div>
            <div className="num mt-2 font-display text-2xl font-semibold text-fg">{usd(s.volume_24h)}</div>
            <div className="num mt-0.5 text-xs text-fg-3">{int(s.trades_24h)} trades · {int(s.wallets_24h)} wallets · {int(s.markets_24h)} markets</div>
            <div className="mt-3"><Bars values={hourly} label={`${VENUE_LABEL[v]} hourly volume, last 24 hours`} color={v === "world" ? "var(--accent)" : "var(--fg-3)"} /></div>
          </Card>
        );
      })}
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-[13px] font-medium text-fg"><span className="grid size-6 place-items-center rounded-full bg-accent/15 text-accent ring-1 ring-accent/30"><Radio className="size-3.5" /></span>Signals</span>
          <span className="text-[11px] text-fg-3">last 24h</span>
        </div>
        <div className="num mt-2 font-display text-2xl font-semibold text-fg">{data.signals.filter((s) => Date.now() - +new Date(s.fired_at) < 86400_000).length}</div>
        <div className="mt-0.5 text-xs text-fg-3">Each one committed to Solana within a minute</div>
        <Link to="/signals" className="mt-3 inline-block text-xs text-accent hover:underline">All signals →</Link>
      </Card>
      <Card className="p-4">
        {(() => {
          const byCat = new Map<string, number>();
          for (const c of data.categories) if (c.category !== "crypto") byCat.set(c.category, (byCat.get(c.category) ?? 0) + c.volume);
          const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
          const Icon = CAT_ICON[top?.[0] ?? ""] ?? Flame;
          return <>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[13px] font-medium text-fg"><span className="grid size-6 place-items-center rounded-full bg-heat-2/15 text-heat-2 ring-1 ring-heat-2/30"><Icon className="size-3.5" /></span>Top category</span>
              <span className="text-[11px] text-fg-3">today</span>
            </div>
            {top ? <>
            <div className="mt-2 font-display text-2xl font-semibold capitalize text-fg">{top[0]}</div>
            <div className="num mt-0.5 text-xs text-fg-3">{usd(top[1])} across both venues, excluding crypto price markets</div>
          </> : <div className="mt-2 text-sm text-fg-3">No event-market volume yet</div>}</>;
        })()}
      </Card>
    </div>
  );
}

function TheCurrent() {
  const [hours, setHours] = useState<"1" | "6" | "24">("1");
  const [venue, setVenue] = useState<"all" | "world" | "polymarket">("all");
  const [table, setTable] = useState(false);   // the chart is the default view
  const narrow = typeof window !== "undefined" && window.innerWidth < 640;   // the river needs room; phones get the table
  const { data, isLoading, error, refetch } = useFlows(Number(hours), false, venue);   // 5-minute crypto price bets stay out: they'd flood the view
  const headline = useMemo(() => {
    if (!data) return "Live flows";
    const top = data.markets.find((m) => m.id !== "other");
    const smart = data.tiers.filter((t) => t.id === "top" || t.id === "skilled").reduce((a, t) => a + t.usd, 0);
    return top ? `${marketTitle(top.question, top.id).slice(0, 60)} is taking the most${smart > 0 ? `; skilled wallets put in ${usd(smart)}` : ""}` : "Live flows";
  }, [data]);
  const freshNote = data && Object.entries(data.fresh_available).filter(([, ok]) => !ok).map(([v]) => VENUE_LABEL[v]).join(", ");
  return (
    <Card>
      <div className="border-b border-line px-4 pb-3 pt-4">
        <div className="flex items-center justify-between gap-3">
          <h2 data-tour="flows" className="whitespace-nowrap font-display text-[19px] font-bold tracking-tight text-fg">🔥 Where the money is going right now</h2>
          <div role="tablist" aria-label="View" className="inline-flex items-center gap-0.5 rounded-lg border border-accent/30 bg-accent/[0.06] p-0.5 shadow-[0_0_18px_-8px_rgba(45,212,191,0.6)]">
            {([[true, "Table", Table2], [false, "Chart", ChartSpline]] as const).map(([v, label, Icon]) => (
              <button key={label} role="tab" aria-selected={table === v} onClick={() => setTable(v)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition ${table === v ? "bg-accent text-bg" : "text-accent/80 hover:text-accent"}`}>
                <Icon className="size-3.5" />{label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[12.5px] leading-relaxed text-fg-3">
              {table
                ? <>Who is buying what, live: each row is a group of wallets (top-skill, skilled, new or everyone else), the market and side they bought (<span className="text-yes">YES</span> / <span className="text-no">NO</span>), and how much.</>
                : <>Who is buying what, live: money from top-skill, skilled, new and everyday wallets flowing into each market. Stream width = money in, moving dots = the last 5 minutes (<span className="text-yes">YES</span> / <span className="text-no">NO</span>). Teal = a market with a signal.</>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
          <Segmented label="Window" value={hours} onChange={setHours} options={[{ value: "1", label: "1h" }, { value: "6", label: "6h" }, { value: "24", label: "24h" }]} />
          <Segmented label="Venue" value={venue} onChange={setVenue} options={[{ value: "all", label: "All" }, { value: "world", label: "World" }, { value: "polymarket", label: "Polymarket" }]} />
          </div>
        </div>
      </div>
      {isLoading ? <div className="p-4"><Skeleton className="h-[400px]" /></div>
        : error ? <ErrorState error={error} retry={refetch} />
        : !data || !data.links.length ? <Empty title="No buying in this window yet">Try a longer window, or include crypto price markets.</Empty>
        : table || narrow ? <CurrentTable data={data} /> : <div className="px-2 py-3"><Current data={data} /></div>}
      {freshNote && <p className="border-t border-line px-4 py-2 text-[11px] text-fg-3">“Fresh wallets” switches on for {freshNote} after 7 days of history, so wallets we only just started watching aren't mislabelled as new.</p>}
    </Card>
  );
}

/** One signal row, the same shape for prediction markets and perps: score, type, sentence, market, where to act. */
function BriefRow({ to, score, type, when, side, sentence, market, logo, action }: {
  to: string; score: number; type: string; when: string; side: ReactNode; sentence: string; market: ReactNode; logo: ReactNode; action: ReactNode;
}) {
  const nav = useNavigate();
  return (
    <li role="link" tabIndex={0} onClick={() => nav(to)} onKeyDown={(e) => { if (e.key === "Enter") nav(to); }}
      className="flex cursor-pointer gap-3 px-4 py-3 transition-colors hover:bg-white/[0.025]">
      <ScoreBadge score={score} size={34} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[10.5px]">
          <span className="font-medium text-accent">{type}</span>{side}
          <span className="ml-auto shrink-0 text-fg-3">{when}</span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-fg">{sentence}</p>
        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-fg-3">
          {logo}<span className="min-w-0 flex-1 truncate">{market}</span>{action}
        </div>
      </div>
    </li>
  );
}

function BriefCard({ logos, title, sub, count, children, tour }: { logos: string[]; title: string; sub: string; count: number; children: ReactNode; tour?: string }) {
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-surface">
      <header data-tour={tour} className="flex items-center gap-2.5 border-b border-white/[0.05] px-4 py-3">
        <span className="flex shrink-0">{logos.map((l, k) => <img key={l} src={`${import.meta.env.BASE_URL}brand/sources/${l}.png`} alt="" className={`size-[22px] ring-2 ring-surface ${l === "phoenix" ? "rounded-[5px]" : "rounded-full"} ${k ? "-ml-1.5" : ""}`} />)}</span>
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">{title}
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-[0.1em] text-accent"><span className="size-1.5 animate-pulse rounded-full bg-accent" />live</span></div>
          <div className="truncate text-[11px] text-fg-3">{sub}</div>
        </div>
        <span className="num ml-auto rounded-full bg-white/[0.05] px-2 py-0.5 text-[11px] text-fg-2">{count}</span>
        <Link to="/signals" className="shrink-0 text-[11.5px] text-accent hover:underline">View all</Link>
      </header>
      <ul className="min-h-0 flex-1 divide-y divide-white/[0.04] overflow-y-auto">{children}</ul>
    </section>
  );
}

const PTYPE_LABEL: Record<string, string> = { perp_skilled_open: "Skilled trader", perp_high_leverage: "High leverage", perp_liquidation_wave: "Liquidation wave" };
const SideMini = ({ side, label }: { side: "YES" | "NO" | "long" | "short"; label?: string }) => (
  <span className={`rounded px-1 text-[9.5px] font-semibold uppercase ${side === "YES" || side === "long" ? "bg-yes/12 text-yes" : "bg-no/12 text-no"}`}>{label ?? side}</span>
);

function LiveBrief({ data }: { data: PulseData }) {
  const perps = usePerpSignals(); const venues = usePerpVenues();
  const pm = data.signals.filter((s) => s.status !== "void");
  const BASE = import.meta.env.BASE_URL;
  return (
    <div className="flex h-full flex-col gap-4">
      <BriefCard tour="pm-signals" logos={["world", "polymarket"]} title="Prediction market signals" sub="Committed to Solana · graded on resolution" count={pm.length}>
        {pm.length ? pm.map((x) => (
          <BriefRow key={x.id} to={`/signals/${x.id}`} score={x.score} type={TYPE_LABEL[x.type] ?? x.type} when={ago(x.fired_at)}
            side={x.direction ? <SideMini side={x.direction} label={`${x.direction} ${cents(x.price_at_fire)}`} /> : null} sentence={x.sentence}
            logo={<img src={`${BASE}brand/sources/${x.venue === "world" ? "world" : "polymarket"}.png`} alt="" className="size-3.5 shrink-0 rounded-full" />}
            market={marketTitle(x.question, x.market_id)}
            action={x.world && x.world.status !== "none" ? <WorldButton link={x.world} size="chip" /> : null} />
        )) : <li><Empty title="No signals yet">Every trade on World and Polymarket is scored as it happens.</Empty></li>}
      </BriefCard>
      <BriefCard tour="perp-signals" logos={["jupiter", "phoenix"]} title="Perps signals" count={perps.data?.signals.length ?? 0}
        sub={(() => { const b = perps.data?.scoreboard?.all.h4; return b?.hit != null ? `Right ${Math.round(b.hit * 100)}% of the time at 4h · last 7 days · not yet on-chain` : "Live rules over 48h · not yet on-chain"; })()}>
        {perps.isLoading ? <li className="p-3"><SkeletonRows n={3} /></li> : perps.data?.signals.length ? perps.data.signals.slice(0, 40).map((x) => (
          <BriefRow key={x.id} to={`/p/${x.market}`} score={x.score} type={PTYPE_LABEL[x.type] ?? x.type} when={ago(x.fired_at)}
            side={<SideMini side={x.side} />} sentence={x.sentence}
            logo={<CoinIcon market={x.market} className="size-3.5" />} market={<span className="inline-flex items-center gap-1.5">{x.market}{x.leverage ? ` · ${Math.round(x.leverage)}x` : ""}<GradeChip g={x.grade} /></span>}
            action={<PhoenixButton market={x.market} venues={venues.get(x.market) ?? x.venues} size="chip" />} />
        )) : <li><Empty title="No perps signals in the last 48 hours" /></li>}
      </BriefCard>
    </div>
  );
}

function Heat({ data }: { data: PulseData }) {
  const [mode, setMode] = useState<HeatMode>("move");
  const [scope, setScope] = useState<"events" | "all">("events");
  const items = data.heat.filter((h) => scope === "all" || h.category !== "crypto").slice(0, 60);
  const biggest = [...items].sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
  return (
    <Card>
      <CardHead title={biggest ? `Where the action is: ${marketTitle(biggest.question, biggest.market_id).slice(0, 50)} moved ${move(biggest.change)}` : "Where the action is"}
        hint={mode === "move" ? "Size = 24h volume. Colour = YES price move (blue up, red down)." : "Size = 24h volume. Amber = share of volume in trades 5x+ the market's median."}
        right={<>
          <Segmented label="Colour" value={mode} onChange={setMode} options={[{ value: "move", label: "Price move" }, { value: "big", label: "Big trades" }]} />
          <Segmented label="Markets" value={scope} onChange={setScope} options={[{ value: "events", label: "Events" }, { value: "all", label: "+ Crypto" }]} />
        </>} />
      <div className="p-2">{items.length ? <Treemap items={items} mode={mode} /> : <Empty title="No volume in the last 24 hours" />}</div>
    </Card>
  );
}

function Movers({ data }: { data: PulseData }) {
  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <CardHead title="Biggest price moves, 24h" hint="Event markets with $2k+ volume, still trading between 3¢ and 97¢ (not just settling)" />
      {data.movers.length ? (
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
          {data.movers.map((m) => (
            <li key={m.market_id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <MarketLink id={m.market_id} className="line-clamp-1 text-[13px] text-fg">{marketTitle(m.question, m.market_id)}</MarketLink>
                <div className="num mt-0.5 text-[11px] text-fg-3">{cents(m.p_open)} → {cents(m.p_now)} · {usd(m.volume)}</div>
              </div>
              <span className={`num text-sm font-semibold ${m.change >= 0 ? "text-yes" : "text-no"}`}>{move(m.change)}</span>
            </li>
          ))}
        </ul>
      ) : <Empty title="No big moves yet today" />}
    </Card>
  );
}

/** The track record, graded in public: how often signals were right, at what edge, the latest results, the chain. */
function ReceiptsPanel({ pending }: { pending: number }) {
  const stats = useLedgerStats();
  const graded = useQuery({ queryKey: ["signals-graded"], staleTime: 120_000, queryFn: () => get<{ signals: Signal[] }>("/signals?graded=1&limit=40") });
  const batch = useQuery({ queryKey: ["ledger-latest"], staleTime: 60_000, queryFn: () => get<{ batches: Batch[] }>("/ledger/batches?limit=1") });
  const rows = stats.data?.by_type ?? [];
  const n = rows.reduce((a, r) => a + Number(r.graded), 0);
  const right = rows.reduce((a, r) => a + Number(r.graded) * Number(r.win_rate ?? 0), 0);
  const edgeN = rows.filter((r) => r.edge != null).reduce((a, r) => a + Number(r.graded), 0);
  const edge = edgeN ? rows.reduce((a, r) => a + (r.edge != null ? Number(r.graded) * Number(r.edge) : 0), 0) / edgeN : null;
  const list = graded.data?.signals ?? [];
  const form = [...list].reverse();   // oldest -> newest
  const last = batch.data?.batches[0];
  const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))}¢`;
  return (
    <Card className="flex h-full flex-col">
      <CardHead title="Receipts" hint="Every signal is graded in public when its market resolves." right={<Link to="/ledger" className="text-xs text-accent hover:underline">Ledger →</Link>} />
      <div className="grid grid-cols-3 gap-px border-b border-line bg-line">
        {([
          [n ? `${Math.round((right / n) * 100)}%` : "–", "called right", n ? `${Math.round(right)} of ${n} graded` : "grading as markets resolve", "text-good"],
          [edge != null ? signed(edge) : "–", "edge per $1", "vs the price when it fired", edge != null && edge >= 0 ? "text-good" : "text-crit"],
          [String(pending), "waiting to resolve", "each already on Solana", "text-fg"],
        ] as Array<[string, string, string, string]>).map(([v, l, sub, tone]) => (
          <div key={l} className="bg-surface px-4 py-3.5">
            <div className={`num text-[24px] font-semibold leading-none tracking-tight ${tone}`}>{v}</div>
            <div className="mt-1.5 text-[12px] text-fg-2">{l}</div>
            <div className="mt-0.5 text-[11px] text-fg-3">{sub}</div>
          </div>
        ))}
      </div>
      {form.length > 0 && (
        <div className="border-b border-line px-4 py-3">
          <div className="mb-1.5 flex items-center justify-between text-[10.5px] uppercase tracking-[0.12em] text-fg-3"><span>Recent form</span><span className="normal-case tracking-normal">last {form.length} graded, oldest → newest</span></div>
          <div className="flex h-5 items-stretch gap-[3px]">
            {form.map((x) => <Link key={x.id} to={`/signals/${x.id}`} title={`${x.grade?.won ? "Called it" : "Missed"} · ${x.sentence}`} className={`flex-1 rounded-[2px] transition hover:opacity-100 ${x.grade?.won ? "bg-good/70" : "bg-crit/60"} opacity-85`} />)}
          </div>
        </div>
      )}
      <div className="px-2 pb-1 pt-2 text-[10.5px] uppercase tracking-[0.12em] text-fg-3"><span className="px-2">Latest results</span></div>
      <ul className="flex-1 overflow-y-auto px-2" style={{ maxHeight: 300 }}>
        {graded.isLoading ? <li className="p-2"><SkeletonRows n={5} /></li> : !list.length ? <li className="px-2 py-6 text-center text-[13px] text-fg-3">The first results land as markets resolve.</li> : list.slice(0, 12).map((x) => (
          <li key={x.id}>
            <Link to={`/signals/${x.id}`} className="grid grid-cols-[22px_minmax(0,1fr)_auto_52px_44px] items-center gap-2.5 rounded-lg px-2 py-2 text-[12.5px] hover:bg-surface-2/60">
              {x.grade?.won ? <CheckCircle2 className="size-4 text-good" aria-label="Called it" /> : <XCircle className="size-4 text-crit" aria-label="Missed" />}
              <span className="min-w-0"><span className="block truncate text-fg">{marketTitle(x.question, x.market_id)}</span>
                <span className="block truncate text-[11px] text-fg-3">{TYPE_LABEL[x.type] ?? x.type} · score {x.score}</span></span>
              <span className="num whitespace-nowrap text-[11.5px] text-fg-2"><span className={x.direction === "YES" ? "text-yes" : "text-no"}>{x.direction}</span> @ {cents(x.price_at_fire)} → <span className={x.resolved_outcome === "YES" ? "text-yes" : "text-no"}>{x.resolved_outcome}</span></span>
              <span className={`num text-right text-[12px] font-semibold ${x.grade?.won ? "text-good" : "text-crit"}`}>{x.grade?.edge != null ? signed(x.grade.edge) : "–"}</span>
              <span className="text-right text-[11px] text-fg-3">{ago(x.fired_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-[11.5px] text-fg-3">
        <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-accent" />{last ? <>Latest batch <span className="num text-fg-2">#{last.id}</span> on Solana · {ago(last.committed_at)}</> : "Committed to Solana within a minute of firing"}</span>
        {last && <a href={last.explorer} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-accent">View tx <ExternalLink className="size-3" /></a>}
      </div>
    </Card>
  );
}

export default function Pulse() {
  const { data, isLoading, error, refetch } = usePulse();
  const { data: home } = useQuery({ queryKey: ["home"], queryFn: () => get<{ trending: Trending }>("/home"), staleTime: 110_000 });
  if (error && !data) return <Card><ErrorState error={error} retry={refetch} /></Card>;
  return (
    <div className="space-y-4">
      <DashboardTour />
      {/* the dashboard opens on search: the same box as the homepage hero */}
      <div className="relative flex flex-col items-center pb-6 pt-4">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-6 h-48 bg-[radial-gradient(ellipse_at_50%_0%,rgba(45,212,191,0.08),transparent_65%)]" />
        <h1 className="relative mb-7 text-center font-display text-[clamp(22px,2.07vw,29px)] font-normal leading-[1.1] tracking-[-0.025em] text-fg">
          Find the <span className="text-accent">tell</span> in any market, perp or wallet.
        </h1>
        <div className="relative w-full max-w-[680px] px-4"><HeroSearch trending={home?.trending} /></div>
      </div>
      {isLoading || !data ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div> : <VenueStrip data={data} />}
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8"><TheCurrent /></div>
        <div className="relative min-h-[640px] xl:col-span-4 xl:min-h-0"><div className="h-full xl:absolute xl:inset-0">{data ? <LiveBrief data={data} /> : <Card><SkeletonRows n={8} /></Card>}</div></div>
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">{data ? <Heat data={data} /> : <Card><Skeleton className="m-4 h-[360px]" /></Card>}</div>
        <div className="relative min-h-[480px] xl:col-span-4 xl:min-h-0"><div className="h-full xl:absolute xl:inset-0">{data ? <Movers data={data} /> : <Card><SkeletonRows n={8} /></Card>}</div></div>
      </div>
      {data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHead title="Where smart money disagrees with the price" hint="Grey = market price. Teal = where skilled wallets' money sits. Longer rope = bigger disagreement." />
            {data.divergence.length ? <TugOfWar rows={data.divergence} /> : <Empty title="No strong disagreements right now">Shows open markets where 3+ skilled wallets hold positions that imply a price 10¢+ away from the market's.</Empty>}
          </Card>
          <ReceiptsPanel pending={data.signals.filter((x) => !x.grade && x.status !== "void").length} />
        </div>
      )}
    </div>
  );
}
